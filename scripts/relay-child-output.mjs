import { StringDecoder } from "node:string_decoder";

// One session shares destination gates across all concurrent workers. It owns
// neither the children nor the caller's destinations. Failed sessions drain
// remaining pipe bytes for diagnostics without writing them to the console.
export function createWorkerOutputRelay({ stdout, stderr, tailCodeUnits = 32_768, maxOutputBytes }) {
  if (!Number.isSafeInteger(tailCodeUnits) || tailCodeUnits <= 0) {
    throw new TypeError("A positive diagnostic tail bound is required");
  }
  if (
    !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0
  ) {
    throw new TypeError("maxOutputBytes must be a positive safe integer");
  }
  let chargedBytes = 0;
  const gates = new Map();
  const tickets = new Set();
  let failure = null;
  let finishing = false;
  let completion;

  function assertHealthy() {
    if (failure) throw failure;
  }
  function fail(error) {
    failure ??= error instanceof Error ? error : new Error(String(error));
    for (const gate of gates.values()) gate.stop();
  }

  function admit(bytes) {
    if (failure) return false;
    if (bytes.length > maxOutputBytes - chargedBytes) {
      const error = new Error("Worker output exceeds cumulative byte allowance");
      error.code = "ERR_WORKER_OUTPUT_QUOTA";
      fail(error);
      return false;
    }
    chargedBytes += bytes.length;
    return true;
  }

  function destination(stream) {
    if (gates.has(stream)) return gates.get(stream);
    if (!stream || typeof stream.write !== "function") {
      throw new TypeError("Writable stdout/stderr destinations are required");
    }
    const queue = [];
    const idleWaiters = [];
    let current = null;
    let closed = stream.closed === true;
    let errorSeen = false;
    let cleaned = false;
    function idle() {
      if (!current && queue.length === 0) {
        for (const resolve of idleWaiters.splice(0)) resolve();
      }
    }
    function settle() {
      if (!current || !current.returned || !current.callbackDone) return;
      if (!failure && current.needsDrain && !current.drained) return;
      const request = current;
      current = null;
      request.resolve(request.status);
      pump();
    }
    function pump() {
      if (current) return;
      if (failure) {
        for (const request of queue.splice(0)) request.resolve("dropped");
        idle();
        return;
      }
      const request = queue.shift();
      if (!request) { idle(); return; }
      current = request;
      // Set the request before calling write: callbacks/throws may be immediate.
      try {
        request.needsDrain = !stream.write(request.bytes, error => {
          if (request.callbackDone) return;
          request.callbackDone = true;
          request.status = error ? "uncertain" : "handled";
          if (error) fail(error);
          settle();
        });
      } catch (error) {
        request.callbackDone = true;
        request.status = "uncertain";
        fail(error);
      }
      request.returned = true;
      settle();
    }
    function onDrain() {
      if (current) current.drained = true;
      settle();
    }
    function onError(error) {
      errorSeen = true;
      fail(error);
    }
    function onClose() {
      closed = true;
      fail(new Error("Worker output destination closed before relay completion"));
      if (current && !current.callbackDone) {
        current.callbackDone = true;
        current.status = "uncertain";
      }
      settle();
      if (finishing) cleanup();
    }
    function onFinish() {
      fail(new Error("Worker output destination ended before relay completion"));
    }
    function cleanup() {
      if (cleaned) return;
      // A failed Writable may emit its error/close after its write callback.
      // Keep its error guard until actual close; never destroy it to clean up.
      if (stream.errored && !closed && !errorSeen) return;
      cleaned = true;
      stream.off("drain", onDrain);
      stream.off("error", onError);
      stream.off("close", onClose);
      stream.off("finish", onFinish);
    }
    const gate = {
      write(bytes) {
        if (failure) return Promise.resolve("dropped");
        return new Promise(resolve => {
          queue.push({ bytes, resolve, returned: false, callbackDone: false,
            needsDrain: false, drained: false, status: "uncertain" });
          pump();
        });
      },
      stop() {
        for (const request of queue.splice(0)) request.resolve("dropped");
        settle();
        idle();
      },
      idle: () => !current && queue.length === 0
        ? Promise.resolve() : new Promise(resolve => idleWaiters.push(resolve)),
      cleanup,
    };
    gates.set(stream, gate);
    stream.on("drain", onDrain);
    stream.on("error", onError);
    stream.on("close", onClose);
    stream.on("finish", onFinish);
    if (closed || stream.destroyed || stream.writableEnded || stream.errored) {
      fail(stream.errored ?? new Error("Worker output destination is unavailable"));
    }
    return gate;
  }
  const channels = { stdout: destination(stdout), stderr: destination(stderr) };

  async function line(channel, text) {
    assertHealthy();
    if (finishing) throw new Error("Worker output relay is already finishing");
    if (!Object.hasOwn(channels, channel)) throw new TypeError("Unknown output channel");
    const bytes = Buffer.from(`${text}\n`, "utf8");
    if (admit(bytes)) await channels[channel].write(bytes);
    assertHealthy();
  }

  function watch(child, label) {
    const closed = new Promise(resolve => {
      child.once("error", fail);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    async function forward(channel) {
      const decoder = new StringDecoder("utf8");
      let tail = "";
      try {
        // Async iteration keeps at most one chunk per source waiting for a sink.
        for await (const bytes of child[channel]) {
          tail = (tail + decoder.write(bytes)).slice(-tailCodeUnits);
          if (admit(bytes)) await channels[channel].write(bytes);
        }
      } catch (error) {
        fail(error);
      }
      return (tail + decoder.end()).slice(-tailCodeUnits).replace(/^[\uDC00-\uDFFF]/u, "");
    }
    const done = Promise.all([closed, forward("stdout"), forward("stderr")])
      .then(([{ code, signal }, stdoutTail, stderrTail]) => {
        const tail = (stderrTail.trim() || stdoutTail.trim());
        if (failure || code !== 0) {
          const reason = failure?.message ?? signal ?? code;
          throw new Error(label + " failed (" + reason + ")" + (tail ? "\n" + tail : ""), { cause: failure });
        }
      });
    tickets.add(done);
    done.then(() => tickets.delete(done), () => tickets.delete(done));
    return done;
  }

  async function flush() {
    await Promise.allSettled(tickets);
    await Promise.all([...gates.values()].map(gate => gate.idle()));
    // Writable error emission may follow its callback on the next tick.
    await new Promise(resolve => setImmediate(resolve));
    assertHealthy();
  }

  function finish() {
    finishing = true;
    completion ??= flush().finally(() => {
      for (const gate of gates.values()) gate.cleanup();
    });
    return completion;
  }
  return { line, watch, flush, finish, get failure() { return failure; } };
}
