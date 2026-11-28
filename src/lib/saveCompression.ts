/** Same logical payload limit as the desktop transfer protocol. */
export const MAX_SAVE_LOGICAL_BYTES = 96 * 1024 * 1024;

async function transform(
  input: Uint8Array,
  codec: CompressionStream | DecompressionStream,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(limit) || limit < 1 || input.byteLength > MAX_SAVE_LOGICAL_BYTES) {
    throw new Error("Save data exceeds the supported byte limit.");
  }
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(input.buffer instanceof ArrayBuffer
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : Uint8Array.from(input));
      controller.close();
    },
  });
  const reader = source.pipeThrough(codec).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel("Save data exceeds the supported byte limit.");
        throw new Error("Save data exceeds the supported byte limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function nodeCodec(input: Uint8Array, limit: number, decompress: boolean): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof process === "undefined" || !process.versions?.node) throw new Error("This runtime does not support gzip saves.");
  if (input.byteLength > MAX_SAVE_LOGICAL_BYTES || !Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Save data exceeds the supported byte limit.");
  }
  const codecs = await import(/* webpackIgnore: true */ "node:zlib");
  const codec = decompress ? codecs.gunzip : codecs.gzip;
  return new Promise((resolve, reject) => {
    codec(input, { maxOutputLength: limit }, (error, result) => {
      if (error) reject(error);
      else resolve(Uint8Array.from(result));
    });
  });
}

export function gzipBytes(input: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return typeof CompressionStream === "function"
    ? transform(input, new CompressionStream("gzip"), MAX_SAVE_LOGICAL_BYTES)
    : nodeCodec(input, MAX_SAVE_LOGICAL_BYTES, false);
}

export function gunzipBytes(input: Uint8Array, maxOutputBytes = MAX_SAVE_LOGICAL_BYTES): Promise<Uint8Array<ArrayBuffer>> {
  const limit = Math.min(maxOutputBytes, MAX_SAVE_LOGICAL_BYTES);
  return typeof DecompressionStream === "function"
    ? transform(input, new DecompressionStream("gzip"), limit)
    : nodeCodec(input, limit, true);
}
