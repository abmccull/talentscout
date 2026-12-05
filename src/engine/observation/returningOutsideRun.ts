import { createRNG } from "../rng";
import type { EyeTestClipV2, PhysicalEyeTestClip, RunTrack } from "./touchlineFilmTypes";
import { rounded, sampledTrack, smooth, trackPosition, within } from "./touchlineTracks";
import { lookAtShirt } from "./v3Anticipation";

/** After a free run down the channel, an opponent can pick up the same runner next time. */
export function returningRunReception(watches: PhysicalEyeTestClip[]) {
  const [first, previous] = watches;
  if (watches.length !== 2 || !first.family.startsWith("keeper") || previous.v !== 3 ||
      previous.watchRevision !== 1 || previous.officialFixture || previous.family !== "decoyRun") return;
  const feed = previous.ballTravel[0];
  const runner = previous.actors.find(actor => actor.role === "runner");
  const marker = previous.actors.find(actor => actor.role === "marker");
  if (!runner || !marker || !feed || feed.toId !== runner.id || feed.end < 2.7 ||
      previous.ballTravel.some(path => path.fromId === marker.id || path.toId === marker.id)) return;
  const receiver = trackPosition(previous.tracks[runner.id], feed.end);
  const defender = trackPosition(previous.tracks[marker.id], feed.end);
  if (Math.hypot(receiver[0]-defender[0], receiver[1]-defender[1]) < 6 ||
      !createRNG(previous.sourceId + "/repeat-run").chance(.60)) return;
  return feed.end;
}

export function pickUpRunner(original: RunTrack, runner: RunTrack, at: number): RunTrack {
  const a = trackPosition(original, at), b = trackPosition(runner, at);
  const dx = a[0]-b[0], dz = a[1]-b[1], distance = Math.hypot(dx, dz);
  // Approach from the existing station, then turn back into the outside lane after the return.
  const close = Math.max(0, 1-1.55/Math.max(.01, distance));
  return sampledTrack(81, t => {
    const p = trackPosition(original,t);
    const amount = smooth(within((t-.16)/(at-.35),0,1)) * (1-smooth(within((t-at-.42)/3.5,0,1)));
    return [rounded(p[0]-dx*close*amount),rounded(p[1]-dz*close*amount)];
  });
}

/** Read the actual closing distance. Set the eyes earlier when the lane is open. */
export function receivingCheck(clip: EyeTestClipV2, receiver: string, marker: string, at: number) {
  const a = trackPosition(clip.tracks[receiver],at), b = trackPosition(clip.tracks[marker],at);
  const distance = Math.hypot(b[0]-a[0],b[1]-a[1]);
  const room = smooth(within((distance-2)/6,0,1));
  const span = rounded(.48+.42*room);
  const event = lookAtShirt(clip,receiver,marker,Math.max(span/2,at-.54-.79*room),span);
  // A shirt already directly ahead is visible without an over-the-shoulder check.
  if (Math.abs(event.turn ?? 0) < .32) return;
  return {...event,lookAtId:marker};
}
