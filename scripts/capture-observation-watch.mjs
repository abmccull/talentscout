import { chromium, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createServer as createViteServer } from "vite";
import { bookFutsal, button, nextPassage, openWatch, readDisplayedClip } from "./lib/observation-watch-career.mjs";

const { values } = parseArgs({ options: {
  root: { type: "string", default: "." }, dir: { type: "string", default: "out" },
  output: { type: "string" }, corpus: { type: "string" }, port: { type: "string", default: "3847" },
  take: { type: "string" }, version: { type: "string", default: "3" },
  ffmpeg: { type: "string", default: "ffmpeg" }, views: { type: "string", default: "default,tracked,close" },
} });
if (!values.output || !values.corpus) throw Error("Supply --output and --corpus (the frozen take folders)");
const root = path.resolve(values.root), out = path.resolve(values.output);
const origin = "http://127.0.0.1:" + values.port;
const hash = b => createHash("sha256").update(b).digest("hex");
const checkoutCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const clean = !execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root, encoding: "utf8" }).trim();
const cases = [
  ["irwell-turn", "irwell-fixture-605", 1, "opening", "kick", 3.1],
  ["irwell-catch", "irwell-fixture-605", 2, "opening", "catch", 4.232],
  ["fen-common", "touchline-motion-check", 3, "opening", "run", 2.98],
  ["red-willow", "red-willow", 2, "opening", "kick", 4.52],
  ["lockhouse", "touchline-motion-check", 1, "futsal", "kick", 4.86],
  ["unseen-147031", "147031", 1, "opening", "kick", 3],
  ["irwell-parry", "irwell-fixture-605", 2, "opening", "catch", 4.232],
  ["irwell-drop", "irwell-fixture-605", 2, "opening", "catch", 4.232],
  ["irwell-miss", "irwell-fixture-605", 2, "opening", "catch", 4.232],
];
const keeperAlternatives = { "irwell-parry":"parry", "irwell-drop":"drop", "irwell-miss":"miss" };
const wanted = new Set(values.views.split(","));
const takes = values.take ? values.take.split(",") : cases.filter(([name]) => !keeperAlternatives[name] || values.version === "3").map(row => row[0]);
if (takes.some(id => !cases.some(([name]) => name === id))) throw Error("Unknown capture take");
const pairedStudy = takes.some(name => keeperAlternatives[name]);
if (pairedStudy && values.version !== "3") throw Error("Keeper alternatives require a v3 recording");
const statDir = path.resolve(root, values.dir);
const htmlSha = hash(await readFile(path.join(statDir, "play.html")));
const markerFile = path.join(statDir, ".e2e-bridge.json");
let build;
try { build = JSON.parse(await readFile(markerFile, "utf8")); }
catch (error) { if (error.code !== "ENOENT") throw error; }
if (build) {
  if (hash(JSON.stringify(build.files)) !== build.compiledRuntimeSha256) throw Error("Invalid E2E artifact manifest");
  for (const entry of build.files) {
    if (hash(await readFile(path.join(statDir, entry.path))) !== entry.sha256) throw Error("Compiled candidate drift: " + entry.path);
  }
}
const commit = build?.candidateCommitSha ?? checkoutCommit;
const server = spawn(process.execPath, ["scripts/serve-static.mjs", "--dir", statDir, "--port", values.port],
  { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
const exit = once(server, "exit").then(() => { throw Error("Local server exited before capture"); });
const ready = Promise.race([once(server.stdout, "data"), exit]);
let browser, keeperBasis, keeperRecordings;
try {
  await ready;
  browser = await chromium.launch({ channel: "chromium", args: ["--enable-gpu", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
  for (const [name, seed, phase, venue, eventKind, referenceTime] of cases.filter(([name]) => takes.includes(name))) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: "no-preference" });
    const folder = path.join(out, name);
    await mkdir(folder, { recursive: true });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    try {
      const pitch = await openWatch(page, origin, seed);
      if (venue === "futsal") await bookFutsal(page, pitch);
      // A paired counterfactual requires the same cast, opening and approach.
      // Install only that alternative phase in a fresh test career before it is
      // opened. Every other take, including the unseen seed, is recorded by play.
      let staged;
      const alternative = keeperAlternatives[name];
      if (pairedStudy && (name === "irwell-catch" || alternative) && !keeperBasis) {
        keeperBasis = await page.evaluate(phase => {
          const session=window.__GAME_STORE__.getState().activeSession;
          const catchFilm=session.recordedFilm[phase-1];
          return { session, catchFilm, input:{sourceId:session.watchSourceId, ground:catchFilm.ground, players:session.players,
            phaseIndex:phase-1, minute:session.phases[phase-1].minute,
            openingLead:session.activityInstanceId?.startsWith("opening-discovery")?session.targetPlayerId:session.eyeTestFollowUp?.playerId,
            opponentClubId:session.eyeTestFollowUp?.opponent?.clubId,
            opponentPress:session.eyeTestFollowUp?.opponent?.pressingIntensity} };
        },phase);
      }
      if (alternative && !keeperRecordings) {
        if (commit !== checkoutCommit || !clean) throw Error("Compile keeper alternatives from the exact clean checkout that produced this build");
        const fresh = keeperBasis;
        const dev = await createViteServer({ root, configFile:false, resolve:{ alias:{ "@":path.join(root,"src") } }, server:{ middlewareMode:true } });
        try {
          const { recordPassage } = await dev.ssrLoadModule("/src/engine/observation/recordTouchlineFilm.ts");
          const { compileContactFilm } = await dev.ssrLoadModule("/src/engine/observation/recordContactFilm.ts");
          const original = recordPassage(fresh.input, 3);
          const matchingCatch = compileContactFilm(original);
          for(const key of ["ground","tracks","contacts","ballTravel","ballSegments"]) {
            if (JSON.stringify(fresh.catchFilm[key])!==JSON.stringify(matchingCatch[key])) throw Error("Fresh keeper fixture mismatch in "+key);
          }
          const arrival=fresh.catchFilm.contacts.find(c=>c.take==="catch")?.at;
          if (arrival==null) throw Error("The ordinary Irwell watch no longer includes the comparison catch");
          const approach=film=>JSON.stringify(film.ballSegments.filter(s=>s.start<arrival));
          keeperRecordings = {};
          for (const take of Object.values(keeperAlternatives)) {
            const film={ ...compileContactFilm(original, take), actors:fresh.catchFilm.actors };
            if (approach(fresh.catchFilm)!==approach(film) || !film.contacts.some(c=>c.motion==="save" && c.at===arrival && c.take===take))
              throw Error("Paired approach or contact diverged for "+take);
            keeperRecordings[take]=film;
          }
        } finally { await dev.close(); }
      }
      if (alternative) {
        staged=keeperRecordings[alternative];
        await page.evaluate(({record,phase,session}) => {
          const store = window.__GAME_STORE__;
          if (!store?.setState) throw Error("Paired fixture requires an internal E2E export");
          const film = session.recordedFilm.slice();
          film[phase-1] = record;
          const activeSession={ ...session, recordedFilm:film };
          store.setState({ activeSession, gameState:{...store.getState().gameState,activeObservationSession:activeSession} });
        }, { record:staged, phase, session:keeperBasis.session });
      }
      for (let p = 1; p < phase; p++) await nextPassage(page, pitch);
      const canvas = pitch.getByTestId("touchline-film-canvas").first();
      await expect(canvas).toHaveAttribute("data-render-state", "ready", { timeout: 60000 });
      const clip = await readDisplayedClip(pitch);
      const unseen = name === "unseen-147031";
      const src = unseen ? null : await readFile(path.join(values.corpus, seed + "_" + venue + "_" + phase, "clip.json"));
      const frozen = src ? JSON.parse(src) : clip;
      if (staged && hash(JSON.stringify(staged)) !== hash(JSON.stringify(clip))) throw Error("Paired film differs from the staged fixture");
      const closest = events => events.sort((a,b) => Math.abs(a.at-referenceTime)-Math.abs(b.at-referenceTime))[0];
      const frozenEvent = closest(frozen.events.filter(e => e.kind === eventKind));
      const reportedKeeper = name === "irwell-catch" || Boolean(alternative);
      const event = reportedKeeper
        ? closest(clip.events.filter(e => e.capture === "save" || e.capture === "saveAttempt" || e.kind === eventKind))
        : closest(clip.events.filter(e => e.actorId === frozenEvent?.actorId && e.kind === eventKind));
      if (!event || clip.v !== Number(values.version) || clip.family !== frozen.family || clip.sourceId !== frozen.sourceId) {
        throw Error("Frozen take mismatch: " + JSON.stringify({ requested: name, captured: [clip.id,clip.v,clip.family], expected: [frozen.sourceId,values.version,frozen.family] }));
      }
      const actor = clip.actors.find(a => a.id === event.actorId);
      if (!actor) throw Error("The frozen action no longer has its participant");
      const receipt = { name, seed, venue, phase, commit, trackedFilesClean: clean, htmlSha256: htmlSha,
        compiledRuntimeSha256: build?.compiledRuntimeSha256, exportedTree: build?.candidateTreeSha, buildClean: build?.sourceTreeClean,
        capturedAt: new Date().toISOString(), clipId: clip.id, ground: clip.ground.groundName,
        frozenClipSha256: src ? hash(src) : null, fixtureBasis: staged ? "Matched "+alternative+" from the ordinary Irwell catch, staged before opening phase two" : unseen ? "Untuned seed in ordinary new career" : "Ordinary new career matched to the frozen source", renderedClipSha256: hash(JSON.stringify(clip)), sourceId: clip.sourceId, version: clip.v,
        actor: { id: actor.id, side: actor.side, shirt: actor.shirt }, frozenEvent, referenceEvent: event, views: {}, errors };
      if (reportedKeeper && clip.v === 3) {
        const contact = clip.contacts.find(c => c.motion==="save" && Math.abs(c.at-event.at)<.0001);
        if (!contact || contact.take !== (alternative??"catch")) throw Error("Recorded handling differs from requested take");
        receipt.keeperComparison = {atSeconds:contact.at,handling:contact.take,actorId:contact.actorId,
          sourceCatchSha256:hash(JSON.stringify(keeperBasis?.catchFilm ?? clip)),tracksSha256:hash(JSON.stringify(clip.tracks)),
          incomingSha256:hash(JSON.stringify(clip.ballSegments.filter(s=>s.start<contact.at)))};
      }
      await writeFile(path.join(folder,"clip.json"), JSON.stringify(clip,null,2));
      const half = button(pitch, "Half speed");
      await expect(half).toHaveAttribute("aria-pressed", "false");
      const follow = pitch.getByRole("button", { name: /^Follow play\b/i });
      if (wanted.has("default")) {
        if (await follow.count()) {
          // The normal v3 default must already frame play even if the last mark
          // selected the keeper. Clicking Follow play here could mask a regression.
          await expect(pitch.locator("[data-camera-target]").first()).toHaveAttribute("data-camera-target", "play");
        } else if (await pitch.locator("[data-observation-pitch-marker][aria-pressed=true]").count()) {
          // The audited UI persisted a note subject as the camera target. Resume the
          // same local career to get its unselected whole-play lens for comparison.
          await expect.poll(() => page.evaluate(async phaseIndex => {
            const database = await new Promise((resolve,reject) => {
              const request=indexedDB.open("TalentScoutDB");
              request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
            });
            try {
              const row=await new Promise((resolve,reject)=>{
                const request=database.transaction("saves").objectStore("saves").get(0);
                request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
              });
              if (!row?.compressedState) return false;
              const state=await new Response(new Blob([row.compressedState]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
              return state.activeObservationSession?.currentPhaseIndex === phaseIndex;
            } finally { database.close(); }
          }, phase-1), { timeout:15000 }).toBe(true);
          await page.reload({ waitUntil:"domcontentloaded" });
          await button(page,"Continue Career").click();
          await expect(pitch.locator("[data-clip-id]").first()).toHaveAttribute("data-clip-id",clip.id);
          await expect(canvas).toHaveAttribute("data-render-state","ready", { timeout:60000 });
          await expect(pitch.locator("[data-observation-pitch-marker][aria-pressed=true]")).toHaveCount(0);
          receipt.wholePlayAccess = "Resumed the same saved career to clear the legacy tracking target";
        }
        receipt.views.default = await filmLive(pitch, canvas, folder, "default");
      }
      const marker = pitch.getByRole("button", { name: new RegExp(actor.side + " shirt " + actor.shirt + "$") });
      await marker.click();
      if (wanted.has("tracked")) receipt.views.tracked = await filmLive(pitch, canvas, folder, "tracked");
      if (wanted.has("close")) receipt.views.close = await diagnostic(pitch, canvas, actor.id, folder);
      if (wanted.has("default") && values.version === "3") {
        await rewind(pitch);
        await follow.click();
        const atSeconds = Math.round(event.at*20)/20;
        await pitch.getByRole("slider",{name:"Passage frame"}).fill(String(atSeconds/2));
        await expect(pitch.locator("[data-film-seconds]").first()).toHaveAttribute("data-film-seconds",String(atSeconds));
        const still = await page.screenshot({path:path.join(folder,"career-screen.png")});
        receipt.careerScreen = { file:"career-screen.png", atSeconds, sha256:hash(still) };
      }
      await writeFile(path.join(folder,"receipt.json"), JSON.stringify(receipt,null,2) + "\n");
      console.log(JSON.stringify({ name, version: clip.v, views: Object.keys(receipt.views), errors }));
      if (errors.length) throw Error("Runtime errors in career film");
    } catch (error) {
      await page.screenshot({ path: path.join(folder, "capture-failure.png") }).catch(() => {});
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser?.close(); server.kill(); }

async function rewind(pitch) {
  const pause = button(pitch, "Pause passage");
  if (await pause.isVisible()) await pause.click();
  const slider = pitch.getByRole("slider",{name:"Passage frame"});
  const film = pitch.locator("[data-film-seconds]").first();
  // Wait for a real seek commit before requesting frame zero. Two quick keyboard
  // events can otherwise straddle React's last automatic playback update.
  await slider.fill("2");
  await expect(film).toHaveAttribute("data-film-seconds", "4");
  await slider.fill("0");
  await expect(film).toHaveAttribute("data-film-seconds", "0");
  await expect(button(pitch,"Play passage")).toBeVisible();
}

async function filmLive(pitch, canvas, folder, label) {
  await rewind(pitch);
  const selected = await pitch.locator("[data-observation-pitch-marker][aria-pressed=true]").first().getAttribute("aria-label", { timeout: 250 }).catch(() => null);
  const result = canvas.evaluate(node => new Promise((resolve, reject) => {
    const film = node.closest("[data-film-seconds]");
    const gl = node.getContext("webgl2"), extension = gl.getExtension("WEBGL_debug_renderer_info");
    const adapter = gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const stream = node.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType:"video/webm;codecs=vp8", videoBitsPerSecond:9000000 });
    const chunks = [];
    let started, wallMs;
    const timed = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    recorder.onerror = event => reject(event.error);
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      const reader = new FileReader();
      reader.onload = () => resolve({ width: node.width, height: node.height, adapter, timed, wallMs, video: reader.result.split(",")[1] });
      reader.readAsDataURL(new Blob([bytes]));
    };
    film.closest("[data-testid=observation-pitch]").querySelector('[aria-label="Play passage"]').addEventListener("click", () => {
      recorder.start(250);
      started = performance.now();
      function read() {
        wallMs = performance.now() - started;
        const at = Number(film.dataset.filmSeconds);
        if (!timed.length || timed.at(-1).at !== at) timed.push({ at, wallMs });
        if (at >= 8) { recorder.stop(); return; }
        if (wallMs > 12000) { recorder.stop(); reject(Error("Career clock stalled at " + at)); return; }
        requestAnimationFrame(read);
      }
      read();
    }, { capture:true, once:true });
    node.dataset.watchRecorder = "ready";
  }));
  await expect(canvas).toHaveAttribute("data-watch-recorder", "ready");
  await button(pitch, "Play passage").click();
  const { video, ...stats } = await result;
  await canvas.evaluate(node => delete node.dataset.watchRecorder);
  const raw = Buffer.from(video, "base64");
  const target = path.join(folder, label+".webm");
  // MediaRecorder's streaming container has no index. Remux the original packets
  // so the viewer can seek while preserving every recorded frame and timestamp.
  execFileSync(values.ffmpeg, ["-hide_banner","-loglevel","error","-y","-f","webm","-i","pipe:0","-map","0:v:0","-c","copy",target],
    { input:raw, windowsHide:true });
  const file = await readFile(target);
  const cameraTarget = await pitch.locator("[data-camera-target]").first().getAttribute("data-camera-target", { timeout:250 }).catch(() => null);
  return { ...stats, cameraTarget, file: label+".webm", mediaSha256: hash(file), noteSubject: selected, clockWithinOnePercent: Math.abs(8000-stats.wallMs) <= 80 };
}

async function diagnostic(pitch, canvas, actorId, folder) {
  await rewind(pitch);
  // Read the career's mounted scene from the existing React ref. This diagnostic never ships
  // in the game. Its times are exact samples and cannot measure live frame delivery.
  const handle = await canvas.evaluateHandle((node, actorId) => {
    const key = Object.keys(node).find(key => key.startsWith("__reactFiber$"));
    let scene;
    for (let f=node[key]; f && !scene; f=f.return) {
      for (let hook=f.memoizedState;hook && !scene;hook=hook.next) {
        const ref=hook.memoizedState?.current;
        if (typeof ref?.draw === "function" && typeof ref?.pick === "function") scene=ref;
      }
    }
    if (!scene) throw Error("Mounted touchline scene is unavailable");
    const rect = node.getBoundingClientRect(), width=rect.width, height=rect.height;
    const crop = document.createElement("canvas"); crop.width=640; crop.height=432;
    const ctx = crop.getContext("2d", { alpha:false });
    let last={ x:width/2, y:height/2 };
    return { capture(t) {
      scene.draw(t, actorId, "touchline");
      function locate(xMin,yMin,xMax,yMax,step) {
        let x=0,y=0,n=0;
        for (let i=Math.max(0,xMin);i<=Math.min(width,xMax);i+=step) {
          for (let j=Math.max(0,yMin);j<=Math.min(height,yMax);j+=step) {
            if (scene.pick(i,j)===actorId) { x+=i;y+=j;n++; }
          }
        }
        return n ? { x:x/n,y:y/n } : null;
      }
      const coarse=locate(last.x-110,last.y-120,last.x+110,last.y+120,12) ?? locate(0,0,width,height,16);
      if (coarse) last=locate(coarse.x-64,coarse.y-100,coarse.x+64,coarse.y+100,6) ?? coarse;
      const w=Math.min(width,350),h=w*432/640;
      const left=Math.max(0,Math.min(width-w,last.x-w/2)),top=Math.max(0,Math.min(height-h,last.y-h*.48));
      ctx.drawImage(node,left/width*node.width,top/height*node.height,w/width*node.width,h/height*node.height,0,0,640,432);
      return { t, left, top, width:w, height:h, actorLocated:Boolean(coarse), jpg:crop.toDataURL("image/jpeg",.96).split(",")[1] };
    }, restore() { scene.draw(0,actorId,"touchline"); } };
  }, actorId);
  const encoder = spawn(values.ffmpeg, ["-hide_banner","-loglevel","error","-y","-f","image2pipe","-framerate","60","-vcodec","mjpeg","-i","pipe:0","-an","-c:v","libx264","-threads","2","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",path.join(folder,"close.mp4")], { stdio:["pipe","ignore","inherit"],windowsHide:true });
  const finished=once(encoder,"exit");
  const frames=[];
  try {
    for(let i=0;i<480;i++) {
      const {jpg,...crop}=await handle.evaluate((h,t)=>h.capture(t),i/60);
      const bytes=Buffer.from(jpg,"base64");
      if(!encoder.stdin.write(bytes)) await once(encoder.stdin,"drain");
      frames.push(crop);
    }
    encoder.stdin.end();
    const [code]=await finished;
    if(code!==0) throw Error("Diagnostic video encoder exited " + code);
  } finally { encoder.kill(); await handle.evaluate(h=>h.restore()); await handle.dispose(); }
  return { file:"close.mp4", mediaSha256:hash(await readFile(path.join(folder,"close.mp4"))), fps:60,
    kind:"Exact indexed pose samples drawn on the career pitch; digital crop follows selected shirt", frames };
}
