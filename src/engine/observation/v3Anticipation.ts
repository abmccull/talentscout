import type { EyeTestClipV2, FilmEvent } from "./touchlineFilmTypes";
import { rounded, trackPosition, within } from "./touchlineMotion";

/** A glance at another shirt in the recorded scene. Bearings are measured from pitch +X. */
export function lookAtShirt(clip: EyeTestClipV2, observer: string, subject: string, at: number, span: number): FilmEvent {
  const track = clip.tracks[observer];
  const [x, z] = trackPosition(track, at);
  const [nextX, nextZ] = trackPosition(track, at + 0.05);
  const [prevX, prevZ] = trackPosition(track, at - 0.05);
  const [targetX, targetZ] = trackPosition(clip.tracks[subject], at);
  const teamHeading = clip.actors.find(actor => actor.id === observer)?.side === "light" ? Math.PI : 0;
  const heading = Math.hypot(nextX - prevX, nextZ - prevZ) > 0.015
    ? Math.atan2(nextZ - prevZ, nextX - prevX) : teamHeading;
  const bearing = Math.atan2(targetZ - z, targetX - x) - heading;
  const turn = rounded(within(Math.atan2(Math.sin(bearing), Math.cos(bearing)), -1.3, 1.3));
  return {
    actorId: observer, kind: "scan", at: rounded(at), span, turn,
    description: Math.abs(turn) < 0.3 ? "looks ahead toward the other shirt."
      : turn > 0 ? "looks over the right shoulder toward the other shirt." : "looks over the left shoulder toward the other shirt.",
    classifications: ["preReceiveDecision", "offBallMovement"],
  };
}

/** Only compile new films. Saved body movement and the fixture's chosen football outcome are authoritative. */
export function recordAnticipation(clip: EyeTestClipV2): EyeTestClipV2 {
  if (clip.performanceRevision === 2 && clip.events.some(event => event.lookAtId)) return clip;
  let glance: FilmEvent;
  const pressure = clip.pressureReception;
  if (pressure) {
    // On the loose touch the player keeps looking at the feed, then discovers the presser late.
    // End the glance before the receiving animation takes control of the upper body.
    const late = pressure.outcome === "heavy";
    glance = lookAtShirt(clip, pressure.receiverId, pressure.markerId, pressure.at - (late ? 0.64 : 1.21), late ? 0.38 : 0.62);
  } else if (clip.family === "decoyRun") {
    const marker = clip.actors.find(actor => actor.role === "marker");
    const runner = clip.actors.find(actor => actor.role === "runner");
    const outlet = clip.actors.find(actor => actor.role === "outlet");
    const pass = clip.ballTravel[0];
    if (!marker || !runner || !outlet || !pass) return clip;
    // The existing paired runs have the same opening. A marker drawn inside checks the runner.
    // When holding the lane, the marker keeps the passer in view instead.
    const subject = pass.toId === outlet.id ? runner.id : pass.fromId;
    glance = lookAtShirt(clip, marker.id, subject, pass.start - 0.46, 0.5);
  } else if (clip.family === "pressEscape") {
    // The two pressing paths can be mirrored onto either flank.
    return { ...clip, events: clip.events.map(e => e.kind === "jockey" ?
      { ...e, description: "closes on the ball carrier as a second shirt approaches." } : e) };
  } else return clip;
  const events = clip.events.filter(event =>
    !(event.actorId === glance.actorId && event.kind === "scan" && event.at < (pressure?.at ?? glance.at)))
    .map(event => {
      // At this adjustment the receiver is still shielding. The later return is not yet evidence.
      if (pressure?.outcome === "protect" && event.actorId === pressure.markerId && event.kind === "jockey" &&
          event.at >= pressure.at && event.at < clip.ballTravel[1].start) {
        return { ...event, description: "stays close behind the receiver." };
      }
      return event;
    });
  return { ...clip, events: [...events, glance].sort((a, b) => a.at - b.at) };
}
