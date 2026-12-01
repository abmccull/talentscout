import type { FilmBodyFrame } from "./filmBodyFrame";
import type { EvidenceClassificationId } from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import type { ObservationSession, SessionPlayer } from "./types";

type Point = readonly [number, number];
type Track = readonly [Point, Point, Point, Point, Point];
type Role = "passer" | "runner" | "outlet" | "marker" | "cover";
type Side = "dark" | "light";
interface PassageResponse {
  defending: "press" | "followRunner" | "guardLane";
  support: "wide" | "inside";
  ending: "original" | "runner" | "outlet" | "intercepted" | "held" | "keeper";
}
export const EYE_TEST_PATTERNS = [
  "decoyRun", "supportAngle", "recoveryRun", "pressEscape", "lateCover", "looseTouch",
] as const;
export type EyeTestPattern = typeof EYE_TEST_PATTERNS[number];
const ROLES: readonly Role[] = ["passer", "runner", "outlet", "marker", "cover"];
const FRAME_TIMES = [0, 2, 4, 6, 8] as const;

interface Pattern {
  /** These passages show the receiver adjusting their passing angle before release. */
  preparingReceiver?: Role;
  tracks: Record<Role, Track>;
  /** The ball follows a shirt or travels independently during a pass or loose touch. */
  ball: readonly [Role | Point, Role | Point, Role | Point, Role | Point, Role | Point];
}

const PATTERNS: Record<EyeTestPattern, Pattern> = {
  decoyRun: {
    tracks: {
      passer: [[32,58],[37,55],[41,52],[43,51],[46,49]],
      runner: [[58,69],[61,60],[62,50],[65,38],[68,33]],
      outlet: [[44,77],[49,77],[56,75],[65,72],[76,70]],
      marker: [[64,69],[65,62],[65,55],[68,45],[70,40]],
      cover: [[74,46],[74,48],[75,51],[76,55],[78,61]],
    },
    ball: ["passer","passer","passer",[53,63],"outlet"],
  },
  supportAngle: {
    preparingReceiver: "runner",
    tracks: {
      passer: [[34,62],[38,65],[40,69],[44,69],[48,62]],
      runner: [[46,53],[45,50],[43,47],[45,42],[51,39]],
      outlet: [[49,72],[54,73],[61,73],[66,69],[70,63]],
      marker: [[47,61],[43,64],[43,67],[48,66],[53,63]],
      cover: [[59,57],[60,58],[61,58],[64,58],[66,55]],
    },
    ball: ["passer","passer",[41,57],"runner","runner"],
  },
  recoveryRun: {
    tracks: {
      passer: [[44,40],[48,40],[53,41],[55,44],[57,49]],
      runner: [[49,54],[55,53],[64,52],[72,51],[74,54]],
      outlet: [[60,70],[64,69],[68,67],[73,64],[75,62]],
      marker: [[43,58],[48,57],[57,55],[66,54],[74,58]],
      cover: [[68,47],[70,48],[73,49],[75,51],[77,52]],
    },
    ball: ["passer",[51,45],"runner","runner",[75,59]],
  },
  pressEscape: {
    tracks: {
      passer: [[38,51],[39,50],[39,46],[44,42],[48,43]],
      runner: [[54,62],[51,60],[49,56],[51,54],[57,50]],
      outlet: [[43,28],[47,28],[52,29],[57,29],[63,31]],
      marker: [[48,46],[44,46],[41,46],[44,49],[47,50]],
      cover: [[47,62],[43,59],[41,53],[45,53],[50,50]],
    },
    ball: ["passer","passer",[43,51],"runner",[60,38]],
  },
  lateCover: {
    preparingReceiver: "outlet",
    tracks: {
      passer: [[40,38],[44,39],[48,42],[52,43],[55,44]],
      runner: [[54,49],[60,51],[65,55],[68,60],[70,62]],
      outlet: [[54,75],[60,71],[67,65],[72,59],[76,55]],
      marker: [[60,46],[63,48],[67,51],[69,54],[72,56]],
      cover: [[75,28],[76,34],[76,41],[76,50],[77,55]],
    },
    ball: ["passer","passer",[58,53],"outlet",[78,56]],
  },
  looseTouch: {
    tracks: {
      passer: [[37,54],[41,51],[44,50],[47,50],[50,49]],
      runner: [[52,48],[57,47],[60,49],[61,51],[65,54]],
      outlet: [[50,69],[55,66],[59,63],[62,60],[65,57]],
      marker: [[61,39],[61,41],[61,45],[63,48],[66,52]],
      cover: [[72,53],[69,55],[67,57],[66,56],[65,54]],
    },
    ball: ["passer",[49,50],"runner",[66,57],[67,55]],
  },
};

export interface EyeTestActor {
  id: string;
  name: string;
  position: string;
  shirt: number;
  side: Side;
  role?: Role;
  /** A contextual bib has no verified player profile to add to a dossier. */
  contextual?: true;
  age?: number;
  /** Saved before this observer identifies or anonymises the shirt. */
  bodyFrame?: FilmBodyFrame;
  /** Frozen visible portrait colours and hair on a newly recognised internal film. */
  appearance?: import("./filmPortraitAppearance").FilmPortraitAppearance;
  /** A small displacement in the witnessed run, retained for faithful replay. */
  stride: number;
}

/** Persist this recipe only when the scout keeps a mark. Frames are reconstructed. */
export interface EyeTestClip {
  v: 1;
  id: string;
  minute: number;
  pattern: EyeTestPattern;
  mirrored: boolean;
  attackingSide?: Side;
  actors: EyeTestActor[];
  /** Archived v1 passages without a response keep their original choreography. */
  response?: PassageResponse;
  venue?: "smallSided" | "fullPitch";
  viewpoint?: "touchline" | "goalEnd";
}

export interface EyeTestFact {
  id: string;
  contextual?: true;
  description: string;
  classifications: EvidenceClassificationId[];
}

export interface EyeTestFrame {
  seconds: number;
  positions: Record<string, Point>;
  ball: Point;
  ownerId?: string;
  facts: Record<string, EyeTestFact>;
}

export interface EyeTestPossession {
  clip: EyeTestClip;
  frames: EyeTestFrame[];
}

export function projectEyeTestPoint([x,y]: readonly number[], viewpoint?: EyeTestClip["viewpoint"]): Point {
  return viewpoint === "goalEnd" ? [y,100 - x] : [x,y];
}

/** Old filed stills have positions but no record of who was attacking. */
export function pitchOrientationLabel(viewpoint: EyeTestClip["viewpoint"], side?: Side): string {
  const goalEnd = viewpoint === "goalEnd";
  const position = goalEnd ? "Behind the goal" : "Touchline";
  if (!side) return position;
  const direction = side === "light" ? (goalEnd ? "down ↓" : "left ←") : (goalEnd ? "up ↑" : "right →");
  return `${position} · ${side === "dark" ? "Dark" : "Light"} shirts attack ${direction}`;
}

const PREFERRED_POSITIONS: Record<Role, readonly string[]> = {
  passer: ["CM", "CDM", "CAM", "CB"],
  runner: ["CAM", "CM", "ST", "LW", "RW"],
  outlet: ["LW", "RW", "ST", "LB", "RB"],
  marker: ["CDM", "CB", "LB", "RB", "CM"],
  cover: ["CB", "LB", "RB", "CDM"],
};

function belongsTo(role: Role, attackingSide: Side): Side {
  if (role === "marker" || role === "cover") return attackingSide === "dark" ? "light" : "dark";
  return attackingSide;
}

/** A club match keeps club-mates together. Mixed youth venue pools use two bibs. */
function assignSides(players: SessionPlayer[], seed: string): Map<string, Side> {
  const clubs = new Set(players.map(p => p.clubId).filter(Boolean));
  const fixedTeams = clubs.size === 2 && players.every(p => p.clubId);
  const oneClub = clubs.size === 1 && players.every(p => p.clubId);
  const firstClub = players[0]?.clubId;
  const sides = new Map<string, Side>();
  const shuffled = createRNG(seed).shuffle(players);
  for (const [index, player] of shuffled.entries()) {
    let side: Side;
    if (fixedTeams || oneClub) side = player.clubId === firstClub ? "dark" : "light";
    else side = index < Math.ceil(shuffled.length / 2) ? "dark" : "light";
    sides.set(player.playerId, side);
  }
  return sides;
}

/** Opponents and teammates make their own decisions. A booked question never forces the desired incident. */
function chooseResponse(session: ObservationSession, actors: EyeTestActor[], pattern: EyeTestPattern, seed: string): PassageResponse {
  const rng = createRNG(seed + "/responses");
  const passer = actors.find(actor => actor.role === "passer");
  const marker = actors.find(actor => actor.role === "marker");
  const carrier = session.players.find(p => p.playerId === passer?.id);
  const defender = session.players.find(p => p.playerId === marker?.id);
  const venue = session.eyeTestFollowUp?.match;
  const sharedGame = session.watchSourceId?.startsWith("fixture:") || venue;
  const target = actors.find(actor => actor.id === session.eyeTestFollowUp?.playerId);
  const opponentPress = target && target.side === passer?.side ? session.eyeTestFollowUp?.opponent?.pressingIntensity : undefined;
  const knownPress = opponentPress ?? defender?.clubStyle?.pressingIntensity;
  const pressureChance = venue === "smallSided" ? 0.56 + (knownPress ?? 12) / 65 : venue === "fullPitch" ? 0.1 + (knownPress ?? 9) / 65
    : knownPress !== undefined ? 0.12 + knownPress / 30
    : !sharedGame && session.situation?.tacticalFrame === "pressing" ? 0.7 : 0.36;
  const defending = rng.chance(pressureChance) ? "press" : rng.chance(0.52) ? "followRunner" : "guardLane";
  const widthChance = venue === "smallSided" ? 0.25 : venue === "fullPitch" ? 0.76
    : 0.28 + (carrier?.clubStyle?.width ?? 10) / 40;
  const support = rng.chance(widthChance) ? "wide" : "inside";
  let ending: PassageResponse["ending"];
  if (defending === "press") {
    const releaseChance = 0.33 + (carrier?.receivingCraft ?? 10) * 0.025;
    ending = rng.chance(releaseChance) ? (support === "wide" ? "outlet" : "runner") : "intercepted";
  } else if (defending === "guardLane" && support === "inside") {
    ending = "held";
  } else if (defending === "followRunner" && pattern === "decoyRun") {
    ending = support === "wide" ? "outlet" : "held";
  } else {
    ending = "original";
  }
  if (ending === "held" && actors.some(actor => actor.position === "GK" && actor.side === passer?.side) && rng.chance(0.65)) {
    ending = "keeper";
  }
  return { defending, support, ending };
}

export function captureEyeTestClip(session: ObservationSession, phaseIndex: number): EyeTestClip | undefined {
  const phase = session.phases[phaseIndex];
  if (!phase || !Number.isInteger(phaseIndex) || session.mode !== "fullObservation" || !session.players.length) return undefined;
  const fixedSeed = session.activityInstanceId ?? session.id;
  const fixture = session.watchSourceId?.startsWith("fixture:") || session.watchSourceId?.startsWith("return-game:")
    ? session.watchSourceId : undefined;
  const sessionSeed = fixture ?? `${session.id}/${fixedSeed}`;
  const start = createRNG(sessionSeed).nextInt(0, EYE_TEST_PATTERNS.length - 1);
  const rng = createRNG(`${sessionSeed}/phase/${phaseIndex}`);
  const ordered = [...session.players].sort((a,b) => a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
  const sides = assignSides(ordered, sessionSeed);
  // Keep shirts on their team as possession alternates. A defender can be seen
  // building an attack in one passage and protecting space in the next.
  const attackingSide = session.contextualFilm && phaseIndex % 2 ? "light" : "dark";
  const pool = rng.shuffle(ordered);
  // Live fixture geometry is shared by every observer of that play. Venue
  // watches can also draw on the underlying generated individual actions.
  const actions = new Map((fixture ? [] : phase.moments).map(moment => [moment.playerId, moment]));
  const roles = new Map<string, Role>();
  const assignments = ROLES.flatMap(role => {
    const preferences = PREFERRED_POSITIONS[role];
    return pool.filter(p => p.position !== "GK" && sides.get(p.playerId) === belongsTo(role, attackingSide)).map(p => {
      const rank = preferences.indexOf(p.position);
      const action = actions.get(p.playerId);
      const relevant = (role === "passer" && action?.momentType === "technicalAction")
        || (role === "runner" && action?.momentType === "tacticalDecision")
        || (role === "marker" && action?.momentType === "physicalTest");
      return { role, playerId: p.playerId, score: (rank === -1 ? 0 : preferences.length - rank) + (relevant ? 3 : 0) };
    });
  }).sort((a,b) => b.score - a.score);
  const assignedRoles = new Set<Role>();
  for (const { role, playerId } of assignments) {
    if (assignedRoles.has(role) || roles.has(playerId)) continue;
    roles.set(playerId, role);
    assignedRoles.add(role);
  }
  const actors: EyeTestActor[] = ordered.map((player, index) => {
    const observed = actions.get(player.playerId);
    return {
      id: player.playerId, name: player.name, position: player.position, age: player.age,
      shirt: index + 1, side: sides.get(player.playerId)!, role: roles.get(player.playerId),
      stride: fixture ? createRNG(`${fixture}/${phaseIndex}/${player.playerId}/stride`).nextInt(-1, 1)
        : observed ? Math.sign(Math.trunc((observed.quality - 5) / 2)) : 0,
    };
  });
  for (const role of ROLES) {
    if (actors.some(actor => actor.role === role)) continue;
    const side = belongsTo(role, attackingSide);
    const shirt = actors.length + 1;
    actors.push({ id: `bib:${fixture ?? session.id}/${phaseIndex}/${role}`, name: `${side === "dark" ? "Dark" : "Light"} shirt ${shirt}`, position: "", shirt, side, role, contextual: true, stride: 0 });
  }
  const pattern = EYE_TEST_PATTERNS[(start + phaseIndex) % EYE_TEST_PATTERNS.length];
  return { v: 1, id: `${session.id}/film/${phaseIndex}`, minute: phase.minute,
    pattern, mirrored: rng.chance(0.5), actors,
    ...(session.contextualFilm ? { attackingSide, response: chooseResponse(session, actors, pattern, sessionSeed + "/" + phaseIndex),
      venue: session.eyeTestFollowUp?.match, viewpoint: session.eyeTestFollowUp?.viewpoint } : {}) };
}

function supplementaryPosition(actor: EyeTestActor, frame: number): Point {
  const goalkeeper = actor.position === "GK";
  const x = goalkeeper ? (actor.side === "dark" ? 6 : 94) : (actor.side === "dark" ? 14 : 80) + actor.shirt % 7;
  const y = goalkeeper ? 48 : 14 + (actor.shirt * 17) % 72;
  return [x + frame * (goalkeeper ? 0.5 : 1.1), y + (actor.shirt % 2 ? 1 : -1) * frame];
}

function approach(point: Point, target: Point, amount: number): Point {
  return [point[0] + (target[0] - point[0]) * amount, point[1] + (target[1] - point[1]) * amount];
}

function tacticalPosition(clip: EyeTestClip, role: Role, frame: number): Point {
  const tracks = PATTERNS[clip.pattern].tracks;
  const point = tracks[role][frame];
  const response = clip.response;
  if (!response || frame === 0) return point;
  const runner = tracks.runner[frame];
  if (role === "outlet") {
    if (response.support === "inside") return approach(point, runner, Math.min(0.86, 0.24 * frame));
    const touchline = tracks.outlet[0][1] > tracks.runner[0][1] ? 87 : 13;
    return approach(point, [point[0], touchline], Math.min(0.7, 0.18 * frame));
  }
  if (role !== "marker") return point;
  const passer = tracks.passer[frame];
  if (response.defending === "followRunner") return approach(point, [runner[0] + 3, runner[1] + 2], Math.min(0.90, frame * 0.32));
  if (response.defending === "guardLane") return approach(point, approach(passer, runner, 0.7), Math.min(0.96, frame * 0.36));
  return approach(point, [passer[0] + 2, passer[1] - 2], Math.min(0.98, frame * 0.49));
}

function actorPosition(clip: EyeTestClip, actor: EyeTestActor, frame: number): Point {
  const point = actor.role ? tacticalPosition(clip, actor.role, frame) : supplementaryPosition(actor, frame);
  const prior = actor.role ? tacticalPosition(clip, actor.role, Math.max(0, frame - 1)) : point;
  const stride = frame > 0 && frame < 4 ? actor.stride * 0.22 : 0;
  const x = Math.round((point[0] + (point[0] - prior[0]) * stride) * 10) / 10;
  const y = Math.round((point[1] + (point[1] - prior[1]) * stride) * 10) / 10;
  const side = clip.mirrored ? 100 - y : y;
  return [clip.attackingSide === "light" && actor.role ? 100 - x : x, clip.venue === "smallSided" ? 50 + (side - 50) * 0.72 : side];
}

function zone([x,y]: Point, goalEnd: boolean): string {
  if (goalEnd) {
    const depth = x < 33 ? "near third" : x > 66 ? "far third" : "middle third";
    return `${depth}, ${y < 36 ? "left" : y > 64 ? "right" : "central"} channel`;
  }
  const length = x < 33 ? "left third" : x > 66 ? "right third" : "middle third";
  const lane = y < 36 ? "upper channel" : y > 64 ? "lower channel" : "central channel";
  return `${length}, ${lane}`;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0]-b[0], a[1]-b[1]);
}

function hasPassingLane(origin: Point, destination: Point, opponents: Point[]): boolean {
  const dx = destination[0] - origin[0];
  const dy = destination[1] - origin[1];
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 16 || lengthSquared > 42 * 42) return false;
  return opponents.every(point => {
    const fraction = Math.max(0, Math.min(1, ((point[0] - origin[0]) * dx + (point[1] - origin[1]) * dy) / lengthSquared));
    return distance(point, [origin[0] + fraction * dx, origin[1] + fraction * dy]) >= 3.5;
  });
}

function witnessedFact(clip: EyeTestClip, actor: EyeTestActor, frameIndex: number, frame: EyeTestFrame, history: EyeTestFrame[]): EyeTestFact {
  const previous = history.at(-1);
  const current = frame.positions[actor.id];
  const last = previous?.positions[actor.id];
  const hasBall = actor.id === frame.ownerId;
  const hadBall = actor.id === previous?.ownerId;
  const received = hasBall && !!previous && !hadBall;
  const moved = last ? distance(last, current) : 0;
  const categories = new Set<EvidenceClassificationId>();
  const goalEnd = clip.viewpoint === "goalEnd";
  const lower = goalEnd ? "right" : "lower";
  const upper = goalEnd ? "left" : "upper";
  let action: string;
  if (received) {
    action = "receives the ball";
    const before = history[0].positions[actor.id];
    const shift = previous.positions[actor.id][1] - before[1];
    if (actor.role && PATTERNS[clip.pattern].preparingReceiver === actor.role && Math.abs(shift) >= 4) {
      action = `moved toward the ${shift > 0 ? lower : upper} touchline before receiving the ball`;
      categories.add("preReceiveDecision");
      categories.add("offBallMovement");
    }
  } else if (hadBall && !hasBall) {
    action = "moves apart from the ball";
  } else if (hasBall) {
    action = moved >= 2 ? "carries the ball" : "has the ball";
    if (moved >= 2) categories.add("technicalExecution");
  } else {
    const lateral = last ? current[1] - last[1] : 0;
    const forward = last ? current[0] - last[0] : 0;
    if (!last) action = "starts off the ball";
    else if (Math.abs(lateral) >= 4 && Math.abs(lateral) >= Math.abs(forward)) action = `moves toward the ${lateral > 0 ? lower : upper} touchline`;
    else if (Math.abs(forward) >= 3) action = `runs toward the ${forward > 0 ? (goalEnd ? "far" : "right") : (goalEnd ? "near" : "left")} goal`;
    else action = "stays in the same area";
    if (moved >= 3) categories.add("offBallMovement");
    if (moved >= 4) categories.add("physicalExecution");
  }

  // Credit a pass only once its destination has been witnessed. A loose ball
  // and a starting position cannot establish which option the player chose.
  const release = previous?.ownerId !== frame.ownerId && frame.ownerId
    ? history.findLast(sample => sample.ownerId) : undefined;
  const receiver = clip.actors.find(other => other.id === frame.ownerId && other.side === actor.side);
  let context = "";
  if (release?.ownerId === actor.id && receiver && receiver.id !== actor.id) {
    categories.add("technicalExecution");
    context = ` The ball has reached ${receiver.name} from ${actor.name}.`;
    const defendingPositions = clip.actors.filter(other => other.side !== actor.side).map(other => release.positions[other.id]);
    const alternative = clip.actors.find(other => other.side === actor.side && other.id !== actor.id && other.id !== receiver.id
      && other.position !== "GK" && distance(release.positions[receiver.id], release.positions[other.id]) >= 8
      && hasPassingLane(release.positions[actor.id], release.positions[other.id], defendingPositions));
    if (alternative) {
      categories.add("decisionMaking");
      context += ` ${alternative.name} was also within passing range at release.`;
    }
  }
  const others = clip.actors.filter(other => other.side !== actor.side);
  const closest = others.reduce<EyeTestActor | undefined>((best, other) => !best || distance(frame.positions[other.id], current) < distance(frame.positions[best.id], current) ? other : best, undefined);
  const near = closest && distance(frame.positions[closest.id], current) < 10;
  if (near && previous && hasBall && (received || moved >= 2)) categories.add("pressureResponse");
  if (clip.response && received && release?.ownerId && clip.actors.find(a => a.id === release.ownerId)?.side !== actor.side) {
    context += " Possession has changed sides.";
    categories.add("technicalExecution");
  }
  if (clip.response && actor.role === "runner" && frameIndex === 4 && near && frame.ownerId !== actor.id) {
    const marker = clip.actors.find(a => a.role === "marker");
    if (marker && closest.id === marker.id && distance(current, history[0].positions[actor.id]) > 10
      && distance(frame.positions[marker.id], history[0].positions[marker.id]) > 10) {
      context += ` ${marker.name} has moved with the run while the ball stayed elsewhere.`;
      categories.add("offBallMovement");
    }
  }
  categories.add("noConclusion");
  return { id: `${clip.id}/${frameIndex}/${actor.id}`, ...(actor.contextual ? { contextual: true as const } : {}),
    description: `${actor.name} ${action} in the ${zone(current, goalEnd)}.${near ? ` ${closest.name} is within marking distance.` : ""}${context}`,
    classifications: [...categories] };
}

export function playEyeTestClip(clip: EyeTestClip): EyeTestPossession {
  const pattern = PATTERNS[clip.pattern];
  const frames: EyeTestFrame[] = [];
  for (const [index, seconds] of FRAME_TIMES.entries()) {
    const positions = Object.fromEntries(clip.actors.map(actor => [actor.id, actorPosition(clip, actor, index)]));
    const ending = clip.response?.ending;
    let source: Role | Point = pattern.ball[index];
    let liveTravel: Point | undefined;
    let keeperId: string | undefined;
    if (ending && ending !== "original") {
      const keeper = ending === "keeper" ? clip.actors.find(actor => actor.position === "GK" && actor.side === clip.attackingSide) : undefined;
      const destination = ending === "intercepted" ? "marker" : ending === "held" || ending === "keeper" ? "passer" : ending;
      source = index < 4 || ending === "held" ? "passer" : destination;
      if (index === 4) keeperId = keeper?.id;
      if (index === 3 && ending !== "held") {
        const from = clip.actors.find(actor => actor.role === "passer")!;
        const to = keeper ?? clip.actors.find(actor => actor.role === destination)!;
        liveTravel = approach(frames[2].positions[from.id], positions[to.id], 0.55);
      }
    }
    const owner = !liveTravel && typeof source === "string" ? clip.actors.find(actor => keeperId ? actor.id === keeperId : actor.role === source) : undefined;
    let originalTravel: Point = [50,50];
    if (typeof source !== "string") {
      const side = clip.mirrored ? 100 - source[1] : source[1];
      originalTravel = [clip.attackingSide === "light" ? 100 - source[0] : source[0], clip.venue === "smallSided" ? 50 + (side - 50) * 0.72 : side];
    }
    const ball = liveTravel ?? (owner ? positions[owner.id] : originalTravel);
    const frame: EyeTestFrame = { seconds, positions, ball, ownerId: owner?.id, facts: {} };
    for (const actor of clip.actors) frame.facts[actor.id] = witnessedFact(clip, actor, index, frame, frames);
    frames.push(frame);
  }
  return { clip, frames };
}

export function getEyeTestPossession(session: ObservationSession, phaseIndex: number): EyeTestPossession | undefined {
  const clip = captureEyeTestClip(session, phaseIndex);
  return clip && playEyeTestClip(clip);
}

export function resolveEyeTestFact(session: ObservationSession, phaseIndex: number, frameIndex: number, playerId: string): EyeTestFact | undefined {
  if (!Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex >= FRAME_TIMES.length) return undefined;
  const possession = getEyeTestPossession(session, phaseIndex);
  if (!possession || !possession.clip.actors.some(actor => actor.id === playerId)) return;
  return possession.frames[frameIndex].facts[playerId];
}
