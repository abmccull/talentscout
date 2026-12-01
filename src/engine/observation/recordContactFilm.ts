import { oppositeSide } from "./filmSides";
import type { EyeTestClipV2, EyeTestClipV3, FilmEvent, RecordedContact } from "./touchlineFilmTypes";
import { trackPosition, rounded, within } from "./touchlineMotion";
import { prepareBallPerformance, recordBallSegments, type KeeperOutcome } from "./ballPhysicsV3";
import { recordAnticipation } from "./v3Anticipation";
import { recordLooseBallRuns } from "./looseBallRuns";

type Action = Pick<RecordedContact, "motion" | "take" | "surface" | "outcome">;

function eventAction(clip: EyeTestClipV2, event: FilmEvent): Action | undefined {
  const incoming = clip.ballTravel.find(journey => journey.end === event.at && journey.toId === event.actorId);
  const outgoing = clip.ballTravel.find(journey => journey.start === event.at && journey.fromId === event.actorId);
  if (event.capture === "pickup") return { motion:"collect",take:"pickup",surface:"hand",outcome:"control" };
  if (event.kind === "catch" || event.kind === "dive") {
    const take = event.handling ?? (event.capture === "saveAttempt" ? "miss" : outgoing ? "parry" : "catch");
    return { motion: "save", take, surface: "glove", outcome: take === "drop" ? "loose" : take };
  }
  if (event.kind === "throw") return { motion: "throw", take: "throw", surface: clip.performanceRevision===2 && clip.restart?.takerId===event.actorId ? "hand" : "glove", outcome: "release" };
  if (event.kind === "header") return { motion: "header", take: "header", surface: "head", outcome: outgoing ? "release" : "loose" };
  if (event.kind === "kick") {
    if (event.capture === "shoot") return { motion: "shoot", take: "shot", surface: "instep", outcome: "release" };
    const speed = outgoing ? Math.hypot(outgoing.to[0] - outgoing.from[0], outgoing.to[1] - outgoing.from[1]) /
      Math.max(.001, outgoing.end - outgoing.start) * (1 + outgoing.drag) : 0;
    const pressure = clip.pressureReception;
    const protectedReturn = pressure?.outcome === "protect" && pressure.receiverId === event.actorId &&
      outgoing && event.at > pressure.at && event.at - pressure.at < .85 && outgoing.toId === clip.ballTravel[0]?.fromId;
    const take = protectedReturn ? "disguised" : clip.family === "cutbackFinish" && outgoing === clip.ballTravel[1] ? "cutback" : speed > 14 ? "driven" : "push";
    return { motion: "pass", take, surface: take === "driven" ? "instep" : "inside", outcome: "release" };
  }
  if (event.kind !== "receive") return;
  const pressure = clip.pressureReception;
  const outcome = pressure?.receiverId === event.actorId && pressure.at === event.at ? pressure.outcome : undefined;
  const loose = outcome === "heavy" || (outgoing && (!incoming || outgoing.toId !== event.actorId));
  const take = loose ? "heavy" : outcome === "turn" ? "acrossBody" : outcome === "protect" ? "protect" : "cushion";
  return { motion: "receive", take, surface: loose ? "toe" : "instep", outcome: loose ? "loose" : "control" };
}

function stageContact(clip: EyeTestClipV2, actorId: string, at: number, action: Action, event?: FilmEvent): RecordedContact {
  const actor = clip.actors.find(shirt => shirt.id === actorId)!;
  const foot = event?.reachSide ?? clip.contactFeet?.[actorId] ?? (actor.shirt % 2 ? "right" : "left");
  const track = clip.tracks[actorId];
  const start = Math.max(0, at - .15);
  const earlier = trackPosition(track, start);
  const here = trackPosition(track, at);
  const approachSpeed = rounded(Math.hypot(here[0] - earlier[0], here[1] - earlier[1]) / Math.max(.001, at - start));
  const release = action.outcome === "release" && clip.ballTravel.find(journey => journey.fromId === actorId && journey.start === at);
  const heading = release ? Math.atan2(release.to[1] - release.from[1], release.to[0] - release.from[0]) :
    event?.facing ?? Math.atan2(here[1] - earlier[1], here[0] - earlier[0]);
  const load = action.take === "disguised" ? .16 : action.take === "shot" ? .39 : action.take === "driven" ? .33 :
    action.motion === "dribble" ? .13 : action.motion === "save" ? .43 : .24;
  const recovery = action.motion === "dribble" ? .15 : action.take === "shot" || action.motion === "save" ? .46 : .32;
  const before = load + Math.min(approachSpeed / 35, .13);
  return { actorId, ...action, foot, supportFoot: foot === "right" ? "left" : "right", at, approachSpeed,
    heading: rounded(heading), plantAt: rounded(Math.max(0, at - before)),
    backswingAt: rounded(Math.max(0, at - before * .45)),
    followThroughAt: rounded(Math.min(8, at + recovery * .42)), recoveryAt: rounded(Math.min(8, at + recovery)) };
}

function recordContacts(clip: EyeTestClipV2) {
  const contacts: RecordedContact[] = [];
  for (const event of clip.events) {
    const action = eventAction(clip, event);
    if (action) contacts.push(stageContact(clip, event.actorId, event.at, action, event));
  }
  for (const carry of clip.groundCarries ?? []) {
    for (const touch of carry.touches.slice(1, -1)) {
      contacts.push(stageContact(clip, carry.actorId, touch.at,
        { motion: "dribble", take: "carry", surface: "instep", outcome: "control" }));
    }
  }
  contacts.sort((a, b) => a.at - b.at);
  const lastByActor = new Map<string, RecordedContact>();
  for (const contact of contacts) {
    const earlier = lastByActor.get(contact.actorId);
    if (earlier && earlier.recoveryAt > contact.plantAt) {
      const between = rounded(within((earlier.recoveryAt + contact.plantAt) / 2, earlier.at, contact.at));
      earlier.recoveryAt = between;
      earlier.followThroughAt = Math.min(earlier.followThroughAt, between);
      contact.plantAt = between;
      contact.backswingAt = Math.max(contact.backswingAt, between);
    }
    lastByActor.set(contact.actorId, contact);
  }
  return contacts;
}

/** Record once. Loading, seeking and changing the recording switch never re-author a saved passage. */
export function compileContactFilm(input: EyeTestClipV2, keeperOutcome?: KeeperOutcome): EyeTestClipV3 {
  const clip = prepareBallPerformance(recordAnticipation(input), keeperOutcome);
  const contacts = recordContacts(clip);
  const slot = clip.id.slice(clip.sourceId.length + "/film/2/".length);
  const ballSegments = recordBallSegments(clip);
  const looseBallRuns = recordLooseBallRuns(clip, ballSegments);
  const receivesAtWaist = !clip.officialFixture && clip.performanceRevision === 2 && contacts.some(contact =>
    contact.take === "catch" && clip.ballTravel.some(path =>
      path.toId === contact.actorId && path.end === contact.at && path.endHeight >= .65));
  const recording: EyeTestClipV3 = {
    ...clip, v: 3, id: clip.sourceId + "/film/3/" + slot, sideConvention: "anatomical",
    ...(receivesAtWaist && { keeperStanceRevision: 1 }),
    // The prepared physical paths use rig coordinates. Store the anatomical sides of that
    // performance without moving a boot, glove or ball on an archived source passage.
    contactFeet: Object.fromEntries(Object.entries(clip.contactFeet ?? {}).map(([id, foot]) => [id, oppositeSide(foot)])),
    events: clip.events.map(e => e.reachSide ? { ...e, reachSide: oppositeSide(e.reachSide) } : e),
    contacts: contacts.map(c => ({ ...c, foot: oppositeSide(c.foot), supportFoot: oppositeSide(c.supportFoot) })),
    ballSegments,
    ...(looseBallRuns.length ? {looseBallRuns} : {}),
  };
  // Start live playback from the exact save representation, including canonical zeroes for bearings.
  return JSON.parse(JSON.stringify(recording)) as EyeTestClipV3;
}
