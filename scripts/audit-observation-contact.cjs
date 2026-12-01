// Run from the game root: node scripts/audit-observation-contact.cjs <comparison-set.json> <output.json>
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Module = require("node:module");
const ts = require("typescript");
const { execFileSync } = require("node:child_process");
const { Vector3, Triangle, Quaternion } = require("three");
const { GLTFLoader } = require("three/examples/jsm/loaders/GLTFLoader.js");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...args) {
  return originalResolve.call(this, id.startsWith("@/") ? path.resolve("src", id.slice(2)) : id, ...args);
};
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpile(fs.readFileSync(filename, "utf8"), {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, resolveJsonModule: true,
}), filename);
const { createFilmPoseSampler } = require("../src/components/game/observation/touchline/filmFootballer.ts");
const { createRecordedFootballer } = require("../src/components/game/observation/touchline/touchlineScene.ts");
const { rigSideForFilm } = require("../src/engine/observation/filmSides.ts");
const { loadFootballerModel } = require("../src/components/game/observation/touchline/footballer.ts");
const { bootMarkers } = require("../src/components/game/observation/touchline/bootMarkers.ts");
const { contactPerformance } = require("../src/components/game/observation/touchline/contactPerformance.ts");
const { recordPassage } = require("../src/engine/observation/recordTouchlineFilm.ts");
const { compileContactFilm } = require("../src/engine/observation/recordContactFilm.ts");
const { resolveGroundBooking } = require("../src/engine/world/observationGrounds.ts");
const { playEyeTestClip, sampleTouchlineFilm, TOUCHLINE_FAMILIES } = require("../src/engine/observation/eyeTestPossessions.ts");
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const round = n => Math.round(n * 10000) / 10000;
const lookup = new Map();

// Use the actual animated triangles on the named limb. Looking at the closest boot of either leg
// can accidentally give credit to an incorrect striking side.
function surfaceGap(mesh, boneNames, ball, radius) {
  const key = mesh.geometry.uuid + ":" + boneNames.join();
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  if (!lookup.has(key)) {
    const ids = new Set(boneNames.map(name => mesh.skeleton.bones.findIndex(b => b.name === name)));
    const vertexBone = Array.from({ length: skinIndex.count }, (_, i) => {
      let largest = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, largest)) largest = k;
      return skinIndex.getComponent(i, largest);
    });
    const index = mesh.geometry.index?.array ?? vertexBone.map((_, i) => i);
    const faces = [];
    for (let i = 0; i < index.length; i += 3) {
      const face = [index[i], index[i + 1], index[i + 2]];
      if (face.every(v => ids.has(vertexBone[v]))) faces.push(face);
    }
    if (!faces.length) throw Error("No deformed mesh triangles found for " + boneNames);
    lookup.set(key, faces);
  }
  const vertices = new Map(), triangle = new Triangle(), nearest = new Vector3();
  function vertex(i) {
    if (!vertices.has(i)) vertices.set(i, mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
    return vertices.get(i);
  }
  let squared = Infinity;
  for (const [a, b, c] of lookup.get(key)) {
    triangle.set(vertex(a), vertex(b), vertex(c));
    squared = Math.min(squared, triangle.closestPointToPoint(ball, nearest).distanceToSquared(ball));
  }
  return round(100 * (Math.sqrt(squared) - radius));
}

function examine(name, set, clip) {
  const film = playEyeTestClip(clip), pose = createFilmPoseSampler(film);
  const models = new Map(), contacts = [];
  const radius = clip.ground.ball === "lowBounce" ? .10 : .11;
  const anatomy = { legSamples: 0, reverseBends: 0, maxSegmentLengthDeltaCm: 0 };
  const referenceLengths = new Map();
  const checkAnatomy = (mesh, id, t) => {
    for (const side of ["L", "R"]) {
      const bone = name => mesh.skeleton.getBoneByName(name);
      const [hip, knee, ankle] = ["hip", "knee", "ankle"].map(name => bone(name + side).getWorldPosition(new Vector3()));
      const inverse = bone("pelvis").getWorldQuaternion(new Quaternion()).invert();
      const up = knee.sub(hip).applyQuaternion(inverse);
      const down = ankle.sub(bone("knee" + side).getWorldPosition(new Vector3())).applyQuaternion(inverse);
      const axis = up.clone().add(down).normalize();
      const pole = up.clone().addScaledVector(axis, -up.dot(axis));
      if (up.angleTo(down) > 22 * Math.PI / 180 && pole.z < -.025) {
        anatomy.reverseBends++;
        anatomy.firstReverse ??= { id, side, t };
      }
      const key = id + side, lengths = [up.length(), down.length()];
      if (!referenceLengths.has(key)) referenceLengths.set(key, lengths);
      const initial = referenceLengths.get(key);
      for (let i = 0; i < 2; i++) anatomy.maxSegmentLengthDeltaCm = Math.max(anatomy.maxSegmentLengthDeltaCm, 100 * Math.abs(lengths[i] - initial[i]));
      anatomy.legSamples++;
    }
  };
  for (const c of clip.contacts) {
    const actor = clip.actors.find(s => s.id === c.actorId);
    if (!models.has(actor.id)) models.set(actor.id, createRecordedFootballer(actor, true));
    const model = models.get(actor.id);
    const mesh = model.root.getObjectByName("matchKit");
    const suffix = rigSideForFilm(clip, c.foot) === "right" ? "R" : "L";
    const boneNames = c.surface === "glove" ? ["hand" + suffix] : c.surface === "head" ? ["head"] : ["ankle" + suffix];
    const ankle = mesh.skeleton.getBoneByName("ankle" + (rigSideForFilm(clip, c.supportFoot) === "left" ? "L" : "R"));
    const sample = t => {
      const state = sampleTouchlineFilm(film, t);
      pose(model, actor.id, state.actors[actor.id], t, state);
      model.root.updateMatrixWorld(true);
      return state;
    };
    const trace = [];
    for (const frames of [-2, -1, 0, 1, 2]) {
      const state = sample(Math.max(0, Math.min(8, c.at + frames / 60)));
      const { x, y, z } = state.ball;
      trace.push(surfaceGap(mesh, boneNames, new Vector3(x, y, z), radius));
    }
    const row = { name, set, take: c.take, outcome: c.outcome, actor: actor.id, frame: actor.bodyFrame, foot: c.foot,
      ground: clip.ground.surface, at: c.at, approachMps: c.approachSpeed, signedGapCm: trace[2], gapCmAt60Hz: trace };
    const soles = [], allSoles = [];
    const ankleIndex = mesh.skeleton.bones.indexOf(ankle), attributes = mesh.geometry.attributes;
    const supportVertices = [];
    if (c.motion === "pass" || c.motion === "shoot") {
      for (let i = 0; i < attributes.position.count; i++) {
        if (attributes.skinIndex.getX(i) === ankleIndex && attributes.skinWeight.getX(i) >= .9 &&
          attributes.position.getY(i) < .16) supportVertices.push(i);
      }
    }
    const vertex = new Vector3();
    const count = Math.max(1, Math.ceil((c.recoveryAt - c.plantAt) * 120));
    for (let i = 0; i <= count; i++) {
      const t = c.plantAt + (c.recoveryAt - c.plantAt) * i / count;
      sample(t);
      checkAnatomy(mesh, actor.id, t);
      if (c.motion === "pass" || c.motion === "shoot") {
        const point = ankle.localToWorld(bootMarkers.sole.clone());
        allSoles.push(point);
        const load = contactPerformance(c, t, 0).load;
        if (load >= .95) soles.push(point);
        if (t > c.at && load < .95) {
          row.recoverySamples = (row.recoverySamples ?? 0) + 1;
          for (const v of supportVertices) {
            const y = mesh.getVertexPosition(v, vertex).applyMatrix4(mesh.matrixWorld).y;
            row.maxRecoveryPenetrationCm = Math.max(row.maxRecoveryPenetrationCm ?? 0, -100 * y);
          }
        }
      }
    }
    if (soles.length > 1) {
      row.loadedSamples = soles.length;
      row.maxLoadedDisplacementCm = round(100 * Math.max(...soles.map(v => v.distanceTo(soles[0]))));
      row.fullActionSupportTravelCm = round(100 * Math.max(...allSoles.map(v => v.distanceTo(allSoles[0]))));
    }
    if (row.maxRecoveryPenetrationCm !== undefined) row.maxRecoveryPenetrationCm = round(row.maxRecoveryPenetrationCm);
    contacts.push(row);
  }
  anatomy.maxSegmentLengthDeltaCm = round(anatomy.maxSegmentLengthDeltaCm);
  return { name, set, family: clip.family, setting: clip.ground.setting, light: clip.ground.light, anatomy, contacts };
}

async function main() {
  const [file, output] = process.argv.slice(2);
  const list = JSON.parse(fs.readFileSync(file));
  const bytes = fs.readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  GLTFLoader.prototype.loadAsync = async () => gltf;
  await loadFootballerModel();
  const rows = [];
  for (const anchor of list.clips) {
    const bytes = fs.readFileSync(path.resolve(path.dirname(file), "../..", anchor.path));
    if (sha(bytes) !== anchor.sha256) throw Error("Frozen input changed: " + anchor.path);
    rows.push(examine(path.basename(path.dirname(anchor.path)), "corpus", compileContactFilm(JSON.parse(bytes))));
  }
  const settings = ["training", "academy", "tournament", "street", "park", "grassroots", "futsal"];
  for (const [i, seed] of list.heldOutSeeds.entries()) {
    for (const [j, family] of TOUCHLINE_FAMILIES.entries()) {
      let ground = resolveGroundBooking({ country: ["england", "germany", "brazil"][(i+j)%3], setting: settings[(i+j)%7], seed, season: 1, week: 1 });
      // Follow the recorder's venue eligibility for a drill that needs a goalkeeper or a high cross.
      const needsKeeper = family.startsWith("keeper") || family === "cutbackFinish" || family === "farPostCover";
      if ((needsKeeper && (ground.setting === "street" || ground.playersPerSide < 4)) ||
          (["aerialDuel", "farPostCover"].includes(family) && (ground.indoor || ground.lengthM < 55))) {
        ground = resolveGroundBooking({ country: ground.country, setting: "academy", seed, season: 1, week: 1 });
      }
      const name = "holdout-" + seed + "-" + family;
      const clip = recordPassage({ sourceId: name, players: [], ground, phaseIndex: 0, minute: 0, practiceFamily: family });
      rows.push(examine(name, "holdout", compileContactFilm(clip)));
    }
    console.log("Measured held-out seed", seed);
  }
  const contacts = rows.flatMap(s => s.contacts);
  function summary(values) {
    values.sort((a, b) => a - b);
    return { n: values.length, median: values[Math.ceil(values.length / 2) - 1], p95: values[Math.ceil(values.length * .95) - 1], max: values.at(-1) };
  }
  const report = { commit: execFileSync("git", ["rev-parse", "HEAD"], {encoding: "utf8"}).trim(),
    modelSha256: sha(bytes), scopes: "Physics replay of frozen career inputs and preselected seeds. Anatomy sampled at 120 Hz across both legs during every contact action.",
    gaps: summary(contacts.filter(r => !["catch","parry","miss","throw","header","drop"].includes(r.take)).map(r => Math.abs(r.signedGapCm))),
    plants: summary(contacts.flatMap(r => r.maxLoadedDisplacementCm === undefined ? [] : [r.maxLoadedDisplacementCm])),
    supportRecoveryPenetrationCm: summary(contacts.flatMap(r =>
      r.maxRecoveryPenetrationCm === undefined ? [] : [r.maxRecoveryPenetrationCm])),
    reverseBends: rows.reduce((sum, r) => sum + r.anatomy.reverseBends, 0), rows };
  fs.writeFileSync(output, JSON.stringify(report));
  console.log(JSON.stringify({ gaps: report.gaps, plants: report.plants, reverseBends: report.reverseBends }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
