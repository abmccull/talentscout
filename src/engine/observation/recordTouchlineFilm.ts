import { oppositeSide } from "./filmSides";
import { filmBodyFrame } from "./filmBodyFrame";
import { pickUpRunner } from "./returningOutsideRun";
import { ability, brakingTurn, controlInterval, defendingRun, deliveryError, intendedPassPace, placedPoint, reachableInterception, recoverTouch, resolveDelivery,
  recordFootballLooks, releaseDelay, rollingPoint, selectPerformanceBranch, sharedApproach, stepToBall } from "./footballPerformance";
import { createRNG } from "../rng";
import type { GroundSnapshot } from "../world/observationGroundTypes";
import type { EyeTestActor } from "./legacyEyeTestFilm";
import type { SessionPlayer } from "./types";
import type { ActionFamily, BodyPose, EyeTestClipV2, FilmRole, GroundPoint, RunTrack } from "./touchlineFilmTypes";
import { getPassage, TOUCHLINE_FAMILIES } from "./touchlinePassages";
import { recordPressureShapeReaction } from "./pressureReceptionSupport";
import { planLowCross, resolveKeeperRead } from "./keeperRead";
import { planGlancingHeader, type HeaderDelivery } from "./planGlancingHeader";
import { rollingDeceleration } from "./ballPhysicsV3";
import { contactPoint, recordGroundCarries, rounded, trackPosition, within } from "./touchlineMotion";
import type { OfficialAppearance, OfficialFilmSheet } from "./officialFilmSheet";

const positionPreferences = {
  passer: ["CM", "CDM", "CAM", "RB", "LB"],
  runner: ["ST", "CAM", "LW", "RW", "CM"],
  outlet: ["LW", "RW", "LB", "RB", "ST"],
  marker: ["CB", "CDM", "RB", "LB"],
  cover: ["CB", "LB", "RB", "CDM"],
};
const roles = ["keeper", "passer", "runner", "outlet", "marker", "cover"] as const;
const receivingOutcomes = ["turn", "protect", "heavy"] as const;
const firstTouchNotes = {
  turn: "takes the ball across their body into the lane outside the closing defender.",
  protect: "cushions the ball on the side away from the defender and keeps their body between the two.",
  heavy: "meets the pass with their boot and the ball skips out toward the defender.",
};
type Side = EyeTestActor["side"];
type Cast = Partial<Record<FilmRole, EyeTestActor>>;
const opposite = (side: Side): Side => (side === "dark" ? "light" : "dark");
function mapTrack(track: RunTrack, transform: (point: GroundPoint) => GroundPoint): RunTrack {
  const first = [transform(track[0]), transform(track[1]), transform(track[2]), transform(track[3]), transform(track[4])] as const;
  return track.length === 5 ? first : [...first,...track.slice(5).map(transform)];
}

function teamSheet(players: readonly SessionPlayer[], source: string, ground: GroundSnapshot, opponentClubId?: string, namedLead?: string) {
  const unique = [...new Map(players.map((p) => [p.playerId, p])).values()].sort((a, b) =>
    a.playerId.localeCompare(b.playerId),
  );
  const clubs = [...new Set(unique.map((p) => p.clubId).filter((id): id is string => Boolean(id)))].sort();
  const officialGame =
    ground.setting === "academy" || ground.setting === "grassroots" || ground.setting === "tournament";
  const fixed =
    unique.every((player) => player.clubId && !["unsigned", "free-agent", "none"].includes(player.clubId)) &&
    (clubs.length === 2 || (officialGame && clubs.length === 1 && unique.length <= ground.playersPerSide));
  const shuffled = createRNG(source + "/team-sheet").shuffle(unique);
  const perSide = ground.playersPerSide;
  const counts = { dark: 0, light: 0 };
  const actors: EyeTestActor[] = [];
  const keepers = (ground.setting !== "street" && perSide >= 4) || ground.indoor;
  const keeperSides = new Set<Side>();
  const append = (side: Side, player?: SessionPlayer, goalkeeper = false) => {
    const shirt = ++counts[side];
    const id = player?.playerId ?? "bib:" + source + "/" + side + "/" + shirt;
    actors.push({
      id,
      name: player?.name ?? (side === "dark" ? "Dark" : "Light") + " shirt " + shirt,
      bodyFrame: filmBodyFrame(id, player?.age),
      ...(player ? { age: player.age } : { contextual: true as const }),
      position: goalkeeper ? "GK" : player?.position === "GK" ? "" : (player?.position ?? ""),
      side,
      shirt,
      stride: 0,
    });
    if (goalkeeper) keeperSides.add(side);
  };
  // Goalkeepers occupy a place within the side's playing format, including the two indoor keepers.
  // Prioritize known goalkeepers when the supplied matchday pool has more players than fit on the pitch.
  const ordered = shuffled.sort((a, b) => Number(b.position === "GK") - Number(a.position === "GK"));
  for (const player of ordered) {
    let side: Side = opponentClubId ? (player.clubId === opponentClubId ? "light" : "dark") : fixed
      ? player.clubId === clubs[0]
        ? "dark"
        : "light"
      : counts.dark <= counts.light
        ? "dark"
        : "light";
    if (!opponentClubId && !fixed && player.position === "GK" && keeperSides.has(side)) side = opposite(side);
    if (player.position === "GK" && keepers && keeperSides.has(side)) continue;
    const reserveKeeper = keepers && !keeperSides.has(side) && player.position !== "GK";
    if (counts[side] >= perSide - (reserveKeeper ? 1 : 0)) continue;
    append(side, player, keepers && player.position === "GK");
  }
  for (const side of ["dark", "light"] as const) {
    if (keepers && !keeperSides.has(side)) append(side, undefined, true);
    while (counts[side] < perSide) append(side);
  }
  // A booked subject can otherwise disappear when a matchday pool is larger than a small-sided pitch.
  // Keep the shirt allocations of every already-selected subject and never add an extra player.
  const lead=unique.find(p=>p.playerId===namedLead);
  if (lead && !actors.some(a=>a.id===lead.playerId)) {
    const side=opponentClubId ? (lead.clubId===opponentClubId ? "light" : "dark") :
      fixed ? (lead.clubId===clubs[0] ? "dark" : "light") : undefined;
    const keeper=keepers && lead.position==="GK";
    const slot=actors.slice().reverse().find(a=>(!side||a.side===side) && (a.position==="GK")===keeper);
    if(slot) {
      slot.id=lead.playerId; slot.name=lead.name; slot.bodyFrame=filmBodyFrame(lead.playerId,lead.age);
      slot.position=keeper ? "GK" : lead.position==="GK" ? "" : lead.position;
      slot.age=lead.age; delete slot.contextual;
    }
  }
  return actors;
}

function castPassage(
  team: EyeTestActor[],
  family: ActionFamily,
  attack: Side,
  seed: string,
  feature?: string,
  featureRole: FilmRole = "runner",
): Cast {
  const cast: Cast = {};
  const used = new Set<string>();
  const shuffled = createRNG(seed + "/roles").shuffle(team);
  const priority = feature ? [featureRole, ...roles.filter(role=>role!==featureRole)] : roles;
  for (const role of priority) {
    const defending =
      role === "marker" || role === "cover" || (role === "keeper" && family !== "keeperDistribution");
    const side = defending ? opposite(attack) : attack;
    const candidates = shuffled.filter(
      (p) => p.side === side && !used.has(p.id) && (role === "keeper" ? p.position === "GK" : p.position !== "GK"),
    );
    const score = (player: EyeTestActor) => {
      if (player.id === feature && (role === "keeper" || role === featureRole)) return 99;
      const prefs = role === "keeper" ? [] : positionPreferences[role];
      const i = prefs.indexOf(player.position);
      return (player.contextual ? 0 : 10) + (i === -1 ? 0 : prefs.length - i);
    };
    candidates.sort((a, b) => score(b) - score(a));
    const actor = candidates[0];
    if (!actor) continue;
    if (role !== "keeper") actor.role = role;
    cast[role] = actor;
    used.add(actor.id);
  }
  return cast;
}

function alternativeFamily(ground: GroundSnapshot, family: ActionFamily) {
  if ((ground.indoor || ground.lengthM < 55) && (family === "aerialDuel" || family === "farPostCover"))
    return false;
  if ((ground.setting === "street" || ground.playersPerSide < 4) && family.startsWith("keeper")) return false;
  if ((ground.setting === "street" || ground.playersPerSide < 4) && family === "cutbackFinish") return false;
  return true;
}

export interface FilmRecordingInput {
  sourceId: string;
  ground: GroundSnapshot;
  players: readonly SessionPlayer[];
  phaseIndex: number;
  /** For a returning run the team repeats the previous approach under closer marking. */
  repeatRunAt?: number;
  minute: number;
  /** The named participant in the short opening event, independent of the scout's focus. */
  openingLead?: string;
  /** A booked invitation guarantees the named player's place in the physical team sheet. */
  bookedPlayerId?: string;
  /** Local coach's booked format. The scout's private question is never a recording input. */
  localMatch?: "opening" | "smallSided" | "fullPitch";
  /** Training alone selects its curriculum. The live scout cannot request an incident or outcome. */
  practiceFamily?: ActionFamily;
  opponentPress?: number;
  opponentClubId?: string;
  official?: { sheet: OfficialFilmSheet; appearances: OfficialAppearance[] };
}

const outletTrack: RunTrack = [
  [2, 9],
  [6, 10],
  [12, 9],
  [17, 7],
  [21, 6],
];
const coverTrack: RunTrack = [
  [9, -6],
  [8, -4],
  [10, -3],
  [14, -3],
  [18, -4],
];
function activeTrack(role: FilmRole, origin: "centre" | "attackingGoal" | "ownGoal"): RunTrack {
  const track = role === "cover" || role === "marker" ? coverTrack : outletTrack;
  if (origin === "attackingGoal") return mapTrack(track, ([x, z]) => [-x, z]);
  return track;
}
function supportingTrack(actor: EyeTestActor, ground: GroundSnapshot, attack: Side): RunTrack {
  const dir = actor.side === "dark" ? 1 : -1;
  const goalkeeper = actor.position === "GK";
  // Shirts outside the local passage keep width or drop as cover; the far keeper remains in their own box.
  const x = goalkeeper
    ? -dir * (ground.lengthM / 2 - 1.5)
    : ground.lengthM * dir * ((actor.shirt % 4) * 0.15 - 0.38);
  const z = goalkeeper ? 0 : ground.widthM * (((actor.shirt * 7) % 13) / 14 - 0.42);
  if (goalkeeper) return [[x, z], [x + dir * 0.3, z + 0.9], [x + dir * 0.55, z + 1.15],
    [x + dir * 0.7, z + 0.3], [x + dir * 0.5, z - 0.45]];
  // A nearby shirt offers a diagonal, a wide shirt checks back and a deeper shirt covers.
  // Different timings prevent the supporting line from sliding together as one unit.
  const inside = z >= 0 ? -1 : 1;
  const support: RunTrack[] = [
    [[0,0], [2,0.8], [7,2.4], [10.5,2.7], [12,2.7]],
    [[0,0], [-1.8,0.5], [-2.6,2.2], [1,4], [5.5,4]],
    [[0,0], [0.3,0.5], [1,2], [1.3,4.1], [3.4,4.3]],
  ];
  const advance = attack === "dark" ? 1 : -1;
  return mapTrack(support[actor.shirt % support.length], ([forward, across]) =>
    [within(x + forward * advance, 0.8 - ground.lengthM / 2, ground.lengthM / 2 - 0.8),
      within(z + across * inside, 0.8 - ground.widthM / 2, ground.widthM / 2 - 0.8)]);
}
function activeFamily(seed: string, ground: GroundSnapshot, phase: number) {
  const candidates = TOUCHLINE_FAMILIES.filter((family) => alternativeFamily(ground, family));
  const rotation = createRNG(seed + "/action-order").shuffle(candidates);
  return rotation[phase % rotation.length];
}

/** The booked game determines the action for every observer, including a scout on their first visit. */
function localMatchFamily(input: FilmRecordingInput, position: string): ActionFamily {
  const rng = createRNG(input.sourceId + "/local-match-situations");
  if (position === "GK") {
    const goalkeeperPlays: ActionFamily[] = ["keeperDistribution", "keeperLowCross"];
    return rng.shuffle(goalkeeperPlays)[input.phaseIndex % goalkeeperPlays.length];
  }
  const tight = input.localMatch === "smallSided";
  const primary: ActionFamily = tight ? "receiveUnderPressure" : "decoyRun";
  const choices: ActionFamily[] = tight
    ? ["receiveUnderPressure", "supportAngle", "pressEscape", "delayTwoOnOne", "looseBallRecovery"]
    : ["decoyRun", "recoveryRun", "supportAngle", "farPostCover", "looseBallRecovery", "aerialDuel"];
  if ((input.opponentPress ?? 10) >= 13 && !tight) choices.push("receiveUnderPressure", "pressEscape");
  const available = choices.filter(family => alternativeFamily(input.ground, family));
  const opener = rng.chance(0.5) ? primary : rng.pick(available);
  const remaining = rng.shuffle(available.filter(family => family !== opener));
  return [opener, ...remaining][input.phaseIndex % available.length];
}

export function recordPassage(input: FilmRecordingInput, recordingVersion: 2 | 3 = 2): EyeTestClipV2 {
  const { ground, sourceId, openingLead } = input;
  const phaseIndex = input.official ? input.minute : input.phaseIndex - (input.repeatRunAt === undefined ? 0 : 1);
  const slot = input.official ? "m" + input.minute : phaseIndex;
  const seed = sourceId + "/passage/" + slot;
  const rng = createRNG(seed);
  const physical = recordingVersion === 3 && !input.official;
  const guaranteedShirt = input.official ? undefined : input.bookedPlayerId ?? (physical ? openingLead : undefined);
  let actors = teamSheet(input.players, sourceId, ground, physical ? input.opponentClubId : undefined, guaranteedShirt);
  if (input.official) {
    const byId = new Map(input.players.map((p) => [p.playerId, p]));
    const registered = input.official.appearances.map((entry) => {
      const player = byId.get(entry.playerId);
      return {
        id: entry.playerId,
        bodyFrame: entry.bodyFrame ?? filmBodyFrame(entry.playerId),
        name: player?.name ?? (entry.side === "dark" ? "Dark" : "Light") + " shirt " + entry.shirt,
        ...(player ? { age: player.age } : { contextual: true as const }),
        side: entry.side,
        shirt: entry.shirt,
        stride: 0,
        position: entry.position ?? player?.position ?? "",
      };
    });
    // Only model an unidentified shirt if its team sheet is incomplete. A dismissal reduces the actual side.
    for (const side of ["dark", "light"] as const) {
      const sideActors = registered.filter((a) => a.side === side);
      const totalAtKickoff = input.official.sheet.appearances.filter(
        (a) => a.side === side && a.entered === 0,
      ).length;
      const needed =
        totalAtKickoff === 0
          ? ground.playersPerSide
          : Math.max(0, 3 - sideActors.filter((p) => p.position !== "GK").length);
      for (let i = 0; i < needed; i++) {
        const shirt = 32 + i;
        const id = "bib:" + sourceId + "/" + side + "/" + shirt;
        registered.push({
          id,
          bodyFrame: filmBodyFrame(id),
          name: (side === "dark" ? "Dark" : "Light") + " shirt " + shirt,
          side,
          shirt,
          position: "",
          stride: 0,
          contextual: true as const,
        });
      }
    }
    actors = registered;
  }
  const lead = actors.find((a) => a.id === openingLead);
  const naturalFamily = activeFamily(sourceId, ground, phaseIndex);
  let localFamily: ActionFamily | undefined;
  if (physical && lead && input.localMatch && !input.practiceFamily && !input.official) {
    if (input.localMatch === "opening") {
      if (lead.position !== "GK" && phaseIndex > 0 && (naturalFamily === "decoyRun" || naturalFamily === "looseBallRecovery")) localFamily = naturalFamily;
    } else {
      localFamily = localMatchFamily(input, lead.position);
    }
  }
  const featured = (phaseIndex === 0 || localFamily !== undefined) && lead;
  const freshProblem = physical && featured && !localFamily && !input.opponentClubId && !input.practiceFamily;
  const defenderLead = freshProblem && ["CB","RB","LB","CDM"].includes(featured.position);
  const wideLead = freshProblem && ["LW","RW","LM","RM"].includes(featured.position);
  const markingLead = defenderLead || localFamily === "decoyRun" || localFamily === "delayTwoOnOne"
    || localFamily === "farPostCover" || localFamily === "recoveryRun";
  const defendingLead = markingLead || localFamily === "keeperLowCross";
  const attack: Side = featured ? (defendingLead ? opposite(featured.side) : featured.side) : phaseIndex % 2 === 0 ? "dark" : "light";
  let family =
    input.practiceFamily ?? localFamily ??
    (featured
      ? featured.position === "GK"
        ? "keeperDistribution"
        : defenderLead ? (createRNG(seed+"/opening-run").chance(.5) ? "recoveryRun" : "pressEscape")
        : wideLead ? (createRNG(seed+"/opening-run").chance(.5) ? "supportAngle" : "decoyRun")
        : "receiveUnderPressure"
      : naturalFamily);
  if (input.official) {
    // The aggregate match record contains no off-ball paths or type of finish. Depict only ordinary
    // non-scoring possession and never invent a save, attempt, header, assist or goal for a named player.
    const ordinary: ActionFamily[] = [
      "receiveUnderPressure",
      "decoyRun",
      "delayTwoOnOne",
      "supportAngle",
      "pressEscape",
      "recoveryRun",
      "looseBallRecovery",
    ];
    family = createRNG(sourceId + "/non-scoring").shuffle(ordinary)[phaseIndex % ordinary.length];
  }
  const leadRole: FilmRole = localFamily === "farPostCover" ? "cover" : localFamily?.startsWith("keeper") ? "keeper"
    : markingLead ? "marker" : localFamily === "pressEscape" ? "passer" : "runner";
  const cast = castPassage(actors, family, attack, seed, featured ? featured.id : undefined, leadRole);
  const participantById = new Map(input.players.map((p) => [p.playerId, p]));
  const decisionMaker = family.startsWith("keeper") ? cast.keeper : cast.runner;
  const participant = decisionMaker && participantById.get(decisionMaker.id);
  const technique = participant?.receivingCraft;
  const defending =
    input.opponentPress ??
    (cast.marker && participantById.get(cast.marker.id)?.clubStyle?.pressingIntensity) ??
    10;
  const difficulty =
    (ground.condition === "soft" ? 0.055 : 0) +
    (ground.playersPerSide <= 5 ? 0.035 : 0) +
    (defending - 10) * 0.009;
  const draw =
    rng.next() +
    difficulty -
    (physical ? 0 : ((technique ?? 10) - 10) * 0.014) -
    within(participant?.matchForm ?? 0, -3, 3) * 0.012;
  const markerProfile = cast.marker && participantById.get(cast.marker.id);
  const selection = physical ? selectPerformanceBranch(draw, family, participant, markerProfile, defending)
    : draw < 0.38 ? 0 : draw < 0.71 ? 1 : 2;
  // The cutback has two authored shooting lines. Preserve the performer's original choice
  // of near or far post; finishing then determines the actual strike from that line.
  const placementRead=draw-((technique??10)-10)*.014;
  const branch=physical && family==="cutbackFinish" && selection!==2 ? (placementRead<.38 ? 0 : 1) : selection;
  const receivingOutcome = family === "receiveUnderPressure" ? receivingOutcomes[branch] : undefined;
  const script = getPassage(family, branch);
  const sideline = family === "looseBallRecovery" && branch === 2;
  const mirrored = rng.chance(0.5);
  const dir = attack === "dark" ? 1 : -1;
  const origin =
    script.origin === "attackingGoal" ? ground.lengthM / 2 : script.origin === "ownGoal" ? -ground.lengthM / 2 : 0;
  const longitudinal = within(ground.lengthM / 72, 0.5, 1);
  const lateral = within(ground.widthM / 46, 0.48, 1);
  const jitter = script.origin === "centre" ? rng.nextFloat(-0.07, 0.07) * ground.lengthM : 0;
  // Keep each decision possible in each lane. Layout uses its own seed, independent of the outcome.
  const pressureLayout = family === "receiveUnderPressure" ? createRNG(seed + "/receiving-lane") : undefined;
  const laneOffset = pressureLayout ? pressureLayout.nextFloat(-0.17, 0.17) * ground.widthM : 0;
  const passAngle = pressureLayout?.nextFloat(-0.27, 0.27) ?? 0;
  const cosAngle = Math.cos(passAngle), sinAngle = Math.sin(passAngle);
  const approachOffset = pressureLayout?.nextFloat(-2.2, 2.2) ?? 0;
  const receivingTime = pressureLayout?.nextFloat(1.94, 2.04);
  const toWorld = ([x, z]: GroundPoint): GroundPoint => [
    rounded(
      within((origin + jitter + (x * cosAngle - z * sinAngle) * longitudinal) * dir, -ground.lengthM / 2 + 0.1, ground.lengthM / 2 - 0.1),
    ),
    rounded(
      within(
        ((z * cosAngle + x * sinAngle) * lateral + laneOffset + (sideline ? ground.widthM / 2 - 4 : 0)) * (mirrored ? -1 : 1),
        -ground.widthM / 2 + 0.1,
        ground.widthM / 2 - 0.1,
      ),
    ),
  ];
  const tracks: Record<string, RunTrack> = {};
  const commonDuel=physical && pressureLayout ? getPassage("receiveUnderPressure",0).tracks : undefined;
  for (const actor of actors)
    tracks[actor.id] = mapTrack(supportingTrack(actor, ground, attack), ([x, z]) => [rounded(x), rounded(z)]);
  for (const role of roles) {
    const actor = cast[role];
    if (!actor) continue;
    const authored = script.tracks[role];
    if (!authored && role === "keeper") continue;
    const startingRun = authored ?? activeTrack(role, script.origin);
    const opening=commonDuel && (role==="marker" || role==="runner") && commonDuel[role];
    const run=opening ? sharedApproach(startingRun,opening) : startingRun;
    const pace = within(participantById.get(actor.id)?.runningPace ?? 10, 1, 20);
    // Short runs carry a modest, visible difference in ground covered before ball contact.
    const effort = 1 + (pace - 10) * 0.009;
    // Anchor the duel at the point of contact. Different sprint speeds can change a player's approach
    // and recovery distance without moving them out of the actual challenge.
    const inDuel = pressureLayout && (role === "runner" || role === "marker");
    const anchor = inDuel ? trackPosition(run,2) : run[0];
    tracks[actor.id] = mapTrack(run, ([x, z]) => {
      const closingAngle = inDuel && role === "marker" ? within((x - anchor[0]) / 8.5, 0, 1) * approachOffset : 0;
      return toWorld([anchor[0] + (x - anchor[0]) * effort, anchor[1] + (z - anchor[1]) * effort + closingAngle]);
    });
  }
  if (physical && cast.marker && cast.runner) {
    tracks[cast.marker.id] = defendingRun(tracks[cast.marker.id], tracks[cast.runner.id], defending, markerProfile);
    if (input.repeatRunAt !== undefined) {
      tracks[cast.marker.id] = pickUpRunner(tracks[cast.marker.id], tracks[cast.runner.id], input.repeatRunAt);
      // Release sooner when the return pass is still open. Normal interception and touch resolution follow.
      if (script.passes[1]?.from === "runner") script.passes[1].at = rounded(script.passes[1].at-.22);
    }
    if (family === "receiveUnderPressure" && branch === 0)
      tracks[cast.runner.id] = brakingTurn(tracks[cast.runner.id], script.passes[1].at);
  }
  const firstRole = script.passes[0].from;
  const clip: EyeTestClipV2 = {
    v: 2,
    ...(recordingVersion === 3 && { performanceRevision: 2 as const, observationRevision: 3 as const, watchRevision: 1 as const, sidelineRevision: 1 as const }),
    id: sourceId + "/film/2/" + (input.official ? slot : input.phaseIndex),
    sourceId,
    ...(input.official && {
      officialFixture: {
        id: input.official.sheet.fixtureId,
        homeClubId: input.official.sheet.homeClubId,
        awayClubId: input.official.sheet.awayClubId,
        minute: input.minute,
        basis: input.official.sheet.played ? "matchSheet" : "kickoffSheet",
      },
    }),
    minute: input.minute,
    family,
    pattern: family,
    duration: 8,
    attackingSide: attack,
    mirrored,
    actors,
    ground: { ...ground },
    tracks,
    venue: ground.playersPerSide <= 7 ? "smallSided" : "fullPitch",
    firstOwner: (cast[firstRole] ?? actors[0]).id,
    initialBallHeight: script.passes[0].flight === "throw" ? 0.94 : 0.11,
    contactFeet: Object.fromEntries(
      Object.values(cast).map((actor) => {
        const foot = participantById.get(actor.id)?.playingFoot;
        // The authored paths still use the legacy rig's lateral axis. Select the socket that
        // actually belongs to a known player's preferred foot before the ball paths are built.
        const socket = foot === "left" || foot === "right" ? (recordingVersion === 3 ? oppositeSide(foot) : foot)
          : rng.chance(0.5) ? "right" : "left";
        return [actor.id, socket];
      }),
    ),
    ballTravel: [],
    events: [],
    groundCarries: [],
  };
  function actorFor(role: FilmRole) {
    const actor = cast[role];
    if (!actor) throw Error("Missing " + role + " for " + family + " in " + ground.layout);
    return actor;
  }
  function add(
    at: number,
    actor: EyeTestActor,
    kind: BodyPose,
    description: string,
    span: number,
    tags = ["technicalExecution"] as import("../core/types").EvidenceClassificationId[],
  ) {
    clip.events.push({
      at: rounded(at),
      actorId: actor.id,
      kind,
      description,
      span,
      classifications: tags,
      ...(kind === "scan"
        ? { turn: mirrored ? -1.05 : 1.05 }
        : kind === "open"
          ? { turn: mirrored ? -0.48 : 0.48 }
          : {}),
    });
  }
  for (const beat of script.beats)
    add(beat.at, actorFor(beat.role), beat.pose, beat.note, beat.pose === "run" ? 1.5 : 1.1, beat.evidence);
  const touchlineZ = ((mirrored ? -1 : 1) * ground.widthM) / 2;
  const lineSpot: GroundPoint = [toWorld([4, 0])[0], touchlineZ];
  if (sideline) {
    const marker = actorFor("marker");
    const track = tracks[marker.id];
    const throwingIn = physical && ground.boundary!=="boards" && !ground.indoor && ground.setting!=="street";
    const beside: GroundPoint = [lineSpot[0] - 0.18 * dir, touchlineZ + (mirrored ? -1 : 1) * (throwingIn ? .23 : -.16)];
    tracks[marker.id] = [track[0], track[1], track[2], beside, beside];
  }
  const drag =
    ground.condition === "soft"
      ? 0.42
      : ground.surface === "grass"
        ? 0.28
        : ground.ball === "lowBounce"
          ? 0.17
          : 0.12;
  let heldHeight = clip.initialBallHeight;
  let headerDelivery: HeaderDelivery | undefined;
  let redirectedOwner: EyeTestActor | undefined;
  for (const [i, pass] of script.passes.entries()) {
    const from = redirectedOwner ?? actorFor(pass.from);
    redirectedOwner = undefined;
    if (sideline && i === 1) {
      const before = contactPoint(clip, from, pass.at, 0.11);
      const board = ground.boundary === "boards";
      const rollOut = physical && !board;
      const end: GroundPoint = [lineSpot[0], rounded(touchlineZ + (mirrored ? -1 : 1) * (board ? -0.11 : rollOut ? .15 : .36))];
      const rollDistance = Math.hypot(before[0] - end[0], before[1] - end[1]);
      // A weak loose touch rolls just over the stripe. Booked turf determines when it stops.
      const impact = rollOut ? rounded(Math.min(5.85, pass.at + Math.sqrt(2*rollDistance/rollingDeceleration(ground))))
        : rounded(pass.at + Math.max(0.34, rollDistance / 5));
      clip.ballTravel.push({
        start: pass.at,
        end: impact,
        fromId: from.id,
        from: before,
        to: end,
        startHeight: 0.11,
        endHeight: 0.11,
        lift: 0.04,
        drag,
        landing: "free",
      });
      add(pass.at, from, "receive", "touches the ball away toward the sideline.", 0.78);
      const marker = actorFor("marker"),
        cover = actorFor("cover");
      if (board) {
        const arrival = impact + 0.65;
        clip.ballTravel.push({
          start: impact,
          end: arrival,
          fromId: from.id,
          toId: marker.id,
          from: end,
          to: contactPoint(clip, marker, arrival, 0.11),
          startHeight: 0.11,
          endHeight: 0.11,
          lift: 0.04,
          drag: 0.12,
          landing: "boot",
        });
        add(arrival, marker, "receive", "takes the rebound off the court boards.", 0.72);
        // The board keeps the ball live. Play back inside while the original carrier is still chasing.
        const release = rounded(arrival + 0.83);
        const releaseSpot = contactPoint(clip, marker, release, 0.11);
        const target = contactPoint(clip, cover, release, 0.11);
        const insideAt = rounded(release + within(Math.hypot(releaseSpot[0] - target[0], releaseSpot[1] - target[1]) / 11.8, 0.2, 1.2));
        clip.ballTravel.push({ start: release, end: insideAt, fromId: marker.id, toId: cover.id, from: releaseSpot, to: contactPoint(clip, cover, insideAt, 0.11),
          startHeight: 0.11, endHeight: 0.11, lift: 0.014, drag, landing: "boot" });
        add(release, marker, "kick", "plays the rebound back inside the court.", 0.74);
        add(insideAt, cover, "receive", "takes the returning ball inside the line.", 0.78);
      } else {
        const takenAt = 6.3,
          arrival = 7.45;
        const kickIn = ground.indoor || ground.setting === "street";
        clip.restart = {
          kind: kickIn ? "kickIn" : "throwIn",
          takerId: marker.id,
          outAt: impact,
          readyAt: 5.85,
          takenAt,
          spot: lineSpot,
        };
        if (rollOut) clip.restart.rollEndsAt=impact;
        clip.ballTravel.push({
          start: takenAt,
          end: arrival,
          fromId: marker.id,
          toId: cover.id,
          from: lineSpot,
          to: contactPoint(clip, cover, arrival, 0.11),
          startHeight: kickIn ? 0.11 : 1.72,
          endHeight: 0.11,
          lift: kickIn ? 0.015 : 0.55,
          drag: kickIn ? 0.17 : 0,
          landing: "boot",
        });
        add(
          5.85,
          marker,
          kickIn ? "idle" : "catch",
          kickIn ? "sets the stationary ball on the touchline." : "takes the ball in both hands at the touchline.",
          0.6,
          [],
        );
        if (physical && !kickIn) clip.events[clip.events.length-1].capture="pickup";
        add(
          takenAt,
          marker,
          kickIn ? "kick" : "throw",
          kickIn ? "restarts from the touchline with a kick." : "throws the ball in from the touchline.",
          0.74,
        );
        add(arrival, cover, "receive", "takes the first touch after the restart.", 0.76);
      }
      break;
    }
    const glancing = pass.flight === "header" ? headerDelivery : undefined;
    let scriptedReceiver = glancing?.outlet ?? (typeof pass.to === "string" ? actorFor(pass.to) : undefined);
    if (scriptedReceiver?.id === from.id && i > 1 && script.passes[i - 1].flight === "header" && headerDelivery)
      scriptedReceiver = actorFor(script.passes[i - 1].from);
    let receiver = scriptedReceiver;
    const qualifyPass = physical && receiver && !pass.flight && !pass.catch &&
      !(family === "receiveUnderPressure" && (i === 0 || (i === 1 && receivingOutcome === "protect")));
    if (qualifyPass && receiver && receiver.side !== from.side) {
      // The earlier script picked an opposing shirt as the destination of a poor choice. Aim at a
      // teammate instead, and let a defender who actually occupies the lane interrupt that pass.
      const location = trackPosition(tracks[receiver.id],pass.at+.7);
      const distanceToLane = (a: EyeTestActor) => {
        const point=trackPosition(tracks[a.id],pass.at+.7);
        return Math.hypot(point[0]-location[0],point[1]-location[1]);
      };
      receiver = Object.values(cast).filter(a=>a.side===from.side && a.id!==from.id && a.position!=="GK")
        .sort((a,b)=>distanceToLane(a)-distanceToLane(b))[0] ?? receiver;
    }
    const intended=receiver;
    const prev = clip.ballTravel.at(-1);
    const airborne = pass.flight === "high" || pass.flight === "header";
    const heading = pass.flight === "header";
    const hands = pass.flight === "throw" || (from.position === "GK" && prev?.landing === "hands");
    // A redirect takes place exactly at the contact with the incoming ball.
    const parry = from.position === "GK" && prev?.landing === "hands" && pass.flight === "spill";
    const looseFirstTouch = receivingOutcome === "heavy" && i === 1;
    const delay = physical && !pass.flight && i>0 && !(family==="receiveUnderPressure" && i===1 && branch===0)
      ? releaseDelay(participantById.get(from.id),defending) : 0;
    const plannedAt=Math.max(pass.at+delay,(prev?.end ?? -1)+.14);
    const at = prev && ((heading && prev.landing === "head") || parry || looseFirstTouch) ? prev.end : physical ? rounded(plannedAt) : plannedAt;
    if (i === 0 && hands) heldHeight = 0.94;
    const startHeight = glancing?.height ?? (heading ? 1.73 : hands && pass.flight !== "spill" ? 0.94 : heldHeight);
    const fromPoint = glancing?.centre ?? contactPoint(clip, from, at, startHeight);
    const lowCross = physical && pass.flight === "lowCross" && pass.catch === "hands"
      ? planLowCross(clip,from.id,fromPoint,at) : undefined;
    let endHeight =
      pass.catch === "hands" ? (pass.flight === "lowCross" ? lowCross?.height ?? 0.34 : 0.96) : pass.catch === "head" ? 1.73 : 0.11;
    const fixed = typeof pass.to !== "string" ? toWorld(pass.to) : undefined;
    const speed =
      pass.flight === "shot"
        ? 22
        : pass.flight === "spill"
          ? 5.7
          : airborne
            ? 13.6
            : pass.flight === "lowCross"
              ? lowCross?.pace ?? 15.4
              : 13.1;
    const executionSeed=seed+"/delivery/"+i;
    const intendedPace=qualifyPass && intended ? intendedPassPace(clip,intended,fromPoint,at,prev?.fromId===intended.id) : speed;
    const basePace = intendedPace * (ground.condition === "soft" ? 0.83 : ground.condition === "damp" ? 1.06 : 1);
    const pace = qualifyPass || (physical && pass.flight==="shot") ? basePace * deliveryError(executionSeed,
      participantById.get(from.id),12,defending,pass.flight==="shot").weight : basePace;
    let end = at + 1.05;
    let toPoint: GroundPoint = fromPoint;
    for (let iteration = 0; iteration < 3; iteration++) {
      toPoint = receiver ? contactPoint(clip, receiver, end, endHeight) : fixed!;
      const dist = Math.hypot(toPoint[0] - fromPoint[0], toPoint[1] - fromPoint[1]);
      end = rounded(
        Math.min(
          7.95,
          at + within(dist / pace + (airborne ? 0.34 : 0.035), pass.flight === "spill" ? 0.55 : 0.18, 2.35),
        ),
      );
    }
    // Pace this feed for the pressing player's arrival. On a short court the passer uses less weight.
    if (i === 0 && receivingTime !== undefined) end = rounded(receivingTime);
    if (looseFirstTouch) end = rounded(at + 0.62);
    toPoint = receiver ? contactPoint(clip, receiver, end, endHeight) : fixed!;
    const next = script.passes[i + 1];
    const planHeader = physical && clip.watchRevision === 1 && pass.catch === "head" && next?.flight === "header";
    let missedHeaderAim: GroundPoint | undefined;
    if (planHeader && receiver && typeof next.to === "string") {
      headerDelivery = planGlancingHeader(clip, receiver, actorFor(next.to), fromPoint, at, end, pace, next.catch === "hands");
      const target = headerDelivery?.centre ?? toPoint;
      const crossLength = Math.hypot(target[0] - fromPoint[0], target[1] - fromPoint[1]);
      const error = deliveryError(executionSeed, participantById.get(from.id), crossLength, defending, false);
      // A runner who reads the cross earlier has a larger useful adjustment
      // before taking off. A service wide of that corridor passes untouched.
      const timeToAdjust = within(end - at - .45, 0, 1.8);
      const corridor = .64 + .52 * timeToAdjust + .024 * ability(participantById.get(receiver.id), "anticipation");
      if (Math.abs(error.side) > corridor) {
        missedHeaderAim = target;
        toPoint = placedPoint(fromPoint, target, error);
        endHeight = headerDelivery?.height ?? 1.73;
        headerDelivery = undefined;
        receiver = undefined;
      } else if (headerDelivery) {
        const outletId = headerDelivery.outlet.id;
        const foot = participantById.get(outletId)?.playingFoot;
        // An alternate outlet can be a registered player outside the original six roles.
        if (clip.contactFeet && clip.contactFeet[outletId] === undefined && (foot === "left" || foot === "right"))
          clip.contactFeet[outletId] = oppositeSide(foot);
        toPoint = headerDelivery.centre;
        endHeight = headerDelivery.height;
      } else {
        // The service sails beyond the intended runner; no header, possession
        // transfer or scripted subsequent kick is awarded at the missed reach.
        const dx = toPoint[0] - fromPoint[0], dz = toPoint[1] - fromPoint[1];
        const length = Math.max(.1, Math.hypot(dx, dz));
        toPoint = [rounded(toPoint[0] - .78 * dz / length), rounded(toPoint[1] + .78 * dx / length)];
        endHeight = 2.28;
        receiver = undefined;
      }
    }
    const aim = toPoint;
    if (lowCross) {
      const dx=toPoint[0]-fromPoint[0],dz=toPoint[1]-fromPoint[1],length=Math.max(.01,Math.hypot(dx,dz));
      toPoint=[rounded(toPoint[0]-dz/length*lowCross.lateral),rounded(toPoint[1]+dx/length*lowCross.lateral)];
    }
    let unopposed: {to:GroundPoint;end:number} | undefined;
    if (physical && looseFirstTouch && receiver && prev) {
      const incomingLength=Math.max(.1,Math.hypot(prev.to[0]-prev.from[0],prev.to[1]-prev.from[1]));
      const incomingSpeed=incomingLength/(prev.end-prev.start);
      const overrun=1.25+.14*incomingSpeed+(20-ability(participantById.get(from.id),"firstTouch"))*.08;
      // The mishandled feed continues in its own direction. It cannot acquire the opponent as a target.
      const loose:GroundPoint=[rounded(prev.to[0]+overrun*(prev.to[0]-prev.from[0])/incomingLength),
        rounded(prev.to[1]+overrun*(prev.to[1]-prev.from[1])/incomingLength)];
      const hit=reachableInterception(clip,receiver,prev.to,loose,at,end,participantById.get(receiver.id));
      if (hit) {
        unopposed={end,to:loose};
        tracks[receiver.id]=stepToBall(tracks[receiver.id],at,hit.at,hit.point[0]-hit.boot[0],hit.point[1]-hit.boot[1]);
        end=hit.at; toPoint=hit.point;
      } else { receiver=undefined; toPoint=loose; }
    } else if (qualifyPass && intended) {
      const delivery=resolveDelivery(clip,executionSeed,from,intended,fromPoint,aim,at,end,defending,participantById);
      receiver=delivery.receiver;
      end=delivery.end;
      toPoint=delivery.point;
      unopposed=delivery.unopposed;
    } else if (physical && pass.flight==="shot") {
      toPoint=placedPoint(fromPoint,aim,deliveryError(executionSeed,participantById.get(from.id),
        Math.hypot(aim[0]-fromPoint[0],aim[1]-fromPoint[1]),defending,true));
      if(receiver) {
        const error=Math.hypot(toPoint[0]-aim[0],toPoint[1]-aim[1]);
        const reach=.38+(end-at)*.48+.022*ability(participantById.get(receiver.id),"agility");
        if(error>reach) receiver=undefined;
        else tracks[receiver.id]=stepToBall(tracks[receiver.id],at,end,toPoint[0]-aim[0],toPoint[1]-aim[1]);
      }
    }
    const lift =
      pass.flight === "high"
        ? ground.ball === "lowBounce"
          ? 0.9
          : 1.9
        : heading
          ? 0.42
          : pass.flight === "throw"
            ? 0.42
            : pass.flight === "shot"
              ? 0.18
              : pass.flight === "spill"
                ? physical && looseFirstTouch ? .025 : ground.ball === "lowBounce"
                  ? 0.035
                  : 0.15
                : 0.016;
    const settleTime=physical && receiver && endHeight===.11 && pass.flight!=="spill" && !(i===0 && receivingOutcome==="heavy")
      ? controlInterval(participantById.get(receiver.id),Math.hypot(toPoint[0]-fromPoint[0],toPoint[1]-fromPoint[1])/Math.max(.1,end-at),
        defending,ground.condition==="soft"?.05:0) : undefined;
    if (receiver && settleTime!==undefined) {
      const l=Math.max(.1,Math.hypot(toPoint[0]-fromPoint[0],toPoint[1]-fromPoint[1]));
      tracks[receiver.id]=recoverTouch(tracks[receiver.id],end,settleTime,script.passes[i+1]?.at??8,
        [(toPoint[0]-fromPoint[0])/l,(toPoint[1]-fromPoint[1])/l],participantById.get(receiver.id));
    }
    clip.ballTravel.push({
      start: rounded(at),
      end,
      fromId: from.id,
      toId: receiver?.id,
      from: fromPoint,
      to: toPoint,
      startHeight,
      endHeight,
      lift,
      drag: airborne || hands ? 0 : drag,
      landing: receiver ? pass.catch ?? "boot" : "free",
      ...(missedHeaderAim && {aimPoint: missedHeaderAim, intendedToId: intended?.id}),
      ...((lowCross || qualifyPass || (physical && pass.flight==="shot")) && {aimPoint:aim,intendedToId:intended?.id}),
      ...(settleTime!==undefined && {settleTime}),
      ...(unopposed && {unopposed}),
    });
    const kind: BodyPose = heading ? "header" : hands ? "throw" : pass.flight === "spill" ? "receive" : "kick";
    const text = heading
      ? "meets the dropping ball with their forehead."
      : hands
        ? pass.flight === "spill"
          ? "pushes the ball away with their hands."
          : "releases the ball by hand."
        : pass.flight === "spill"
          ? "touches the ball ahead and loses contact with it."
          : pass.flight === "shot"
            ? "strikes the ball toward the goal."
            : pass.flight === "high"
              ? "lifts the ball into the air."
              : pass.flight === "lowCross"
                ? "sends a low ball back across the goal area."
                : "plays the ball along the ground.";
    if (!parry && !looseFirstTouch) add(at, from, kind, text, 0.74);
    if (glancing) {
      clip.events[clip.events.length - 1].header = glancing.take;
      redirectedOwner = receiver;
    }
    if (planHeader && !receiver && intended) {
      clip.events = clip.events.filter(e => e.at < end);
      add(end, intended, "run", "continues their run as the cross carries beyond their reach.", .88, ["offBallMovement"]);
      break;
    }
    if (pass.flight === "shot") clip.events[clip.events.length - 1].capture = "shoot";
    if (receiver && !(pass.catch === "head" && script.passes[i + 1]?.flight === "header")) {
      const intercepted = receiver.side !== from.side && receiver.position !== "GK";
      const action: BodyPose = pass.catch === "hands" ? "catch" : pass.catch === "head" ? "header" : "receive";
      const pressureContact = i === 0 ? receivingOutcome : undefined;
      const description = pressureContact
        ? firstTouchNotes[pressureContact]
        : looseFirstTouch
          ? "collects the loose touch ahead of the receiver and carries the ball away."
        : pass.catch === "hands"
          ? script.passes[i + 1]?.flight === "spill"
            ? "meets the ball with a glove and knocks it back into play."
            : "reaches the ball and gathers it in."
          : pass.catch === "head"
            ? "makes head contact with the dropping ball."
            : intercepted
              ? "steps onto an opponent's ball and changes possession."
              : "meets the ball with a boot.";
      const reaching = receiver.position === "GK" && (pass.flight === "shot" || pass.flight === "lowCross");
      add(end, receiver, reaching ? "dive" : action, description,
        reaching ? within((end - at - 0.06) * 2, 0.16, 1.1) : 0.78,
        pressureContact ? ["pressureResponse", "technicalExecution"] : undefined);
      if (pressureContact) {
        clip.pressureReception = {
          outcome: pressureContact,
          receiverId: receiver.id, markerId: actorFor("marker").id, at: end,
        };
      }
      if (reaching) clip.events[clip.events.length - 1].capture = "save";
    }
    if (!receiver && pass.flight === "shot" && cast.keeper) {
      const keeper = cast.keeper;
      add(end, keeper, "dive", "pushes off and reaches across the line of the shot; the ball passes beyond their hands.",
        within((end - at - 0.06) * 2, 0.16, 1.1), ["physicalExecution"]);
      const attempt = clip.events[clip.events.length - 1];
      attempt.capture = "saveAttempt";
      attempt.facing = rounded(Math.atan2(fromPoint[1] - toPoint[1], fromPoint[0] - toPoint[0]));
      const base = trackPosition(tracks[keeper.id], at);
      const lateralStep = -(toPoint[0] - base[0]) * Math.sin(attempt.facing) + (toPoint[1] - base[1]) * Math.cos(attempt.facing);
      attempt.reachSide = lateralStep < 0 ? "right" : "left";
    }
    heldHeight = pass.catch === "hands" ? endHeight : 0.11;
    if ((qualifyPass || (physical && (looseFirstTouch || pass.flight==="shot"))) && receiver?.id !== scriptedReceiver?.id) {
      // Do not continue with the former owner's scripted next kick after an interception or a miss.
      clip.events=clip.events.filter(e=>e.at<=end+.001);
      script.passes.splice(i+1);
      if (!receiver) {
        if(intended && pass.flight!=="shot") add(end,intended,"run","turns after the pass as it runs beyond their first step.",1.1,["offBallMovement"]);
        break;
      }
      const recovery=clip.actors.find(a=>a.side===receiver.side && a.role && a.id!==receiver.id);
      if (receiver.role && recovery?.role && end<6.15)
        script.passes.push({at:rounded(end+.96),from:receiver.role,to:recovery.role});
    }
  }
  if (clip.pressureReception) recordPressureShapeReaction(clip);
  if (physical) recordFootballLooks(clip,participantById,defending,family === "decoyRun" && branch === 0);
  clip.events.sort((a, b) => a.at - b.at);
  orientContacts(clip);
  if (physical && cast.keeper) {
    const keeper=participantById.get(cast.keeper.id);
    resolveKeeperRead(clip,{anticipation:ability(keeper,"anticipation"),decisionMaking:ability(keeper,"decisionMaking"),
      agility:ability(keeper,"agility"),handling:ability(keeper,"firstTouch")});
  }
  clip.groundCarries = recordGroundCarries(clip);
  return clip;
}

/** Turn hips and plant toward the actual pass. A redirect begins at the incoming head or glove contact. */
function orientContacts(clip: EyeTestClipV2) {
  const shirts = new Map(clip.actors.map((a) => [a.id, a]));
  const eventsAt = (id: string, seconds: number) =>
    clip.events.find((e) => e.actorId === id && Math.abs(e.at - seconds) < 0.002);
  for (const [index, journey] of clip.ballTravel.entries()) {
    const destination=journey.unopposed?.to ?? journey.to;
    const outgoing = Math.atan2(destination[1] - journey.from[1], destination[0] - journey.from[0]);
    const start = eventsAt(journey.fromId, journey.start);
    const previous = clip.ballTravel[index - 1];
    const redirect = previous?.toId === journey.fromId && Math.abs(previous.end - journey.start) < 0.002;
    if (start) {
      if (start.header) start.facing = start.header.bearing;
      else if (!(redirect && (previous.landing === "hands" || clip.pressureReception?.at === journey.start))) start.facing = rounded(
        redirect && previous.landing === "head"
          ? Math.atan2(previous.from[1] - previous.to[1], previous.from[0] - previous.to[0])
          : outgoing,
      );
      if (redirect) journey.from = previous.to;
      else if (clip.restart?.takenAt !== journey.start)
        journey.from = contactPoint(
          clip,
          shirts.get(journey.fromId)!,
          journey.start,
          journey.startHeight,
          start.facing,
        );
    }
    if (!journey.toId) continue;
    const receive = eventsAt(journey.toId, journey.end);
    if (!receive) continue;
    if (receive.header) {
      receive.facing = receive.header.bearing;
      continue;
    }
    const incoming = Math.atan2(journey.from[1] - journey.to[1], journey.from[0] - journey.to[0]);
    let facing = incoming;
    // See the arriving pass over one shoulder while keeping the exit in view.
    // This bearing also sets the physical first-touch point used by the ball.
    if (receive.kind === "receive" && clip.family === "receiveUnderPressure" && index === 0) {
      const next = trackPosition(clip.tracks[journey.toId], Math.min(8, journey.end + 1));
      const centre = trackPosition(clip.tracks[journey.toId], journey.end);
      const exit = Math.atan2(next[1] - centre[1], next[0] - centre[0]);
      const hipOpening = clip.pressureReception?.outcome === "turn" ? 0.56 :
        clip.pressureReception?.outcome === "protect" ? 0.12 : 0.44;
      facing += Math.atan2(Math.sin(exit - incoming), Math.cos(exit - incoming)) * hipOpening;
    }
    receive.facing = rounded(facing);
    if(journey.unopposed){
      const line=rollingPoint(clip,journey.from,journey.unopposed.to,journey.start,journey.unopposed.end,journey.end);
      const actor=shirts.get(journey.toId)!;
      const point=contactPoint(clip,actor,journey.end,journey.endHeight,receive.facing);
      clip.tracks[actor.id]=stepToBall(clip.tracks[actor.id],journey.start,journey.end,line[0]-point[0],line[1]-point[1]);
    }
    if (receive.capture === "save") {
      const set = trackPosition(clip.tracks[journey.toId], journey.start);
      const lateral = -(journey.to[0] - set[0]) * Math.sin(facing) + (journey.to[1] - set[1]) * Math.cos(facing);
      receive.reachSide = lateral < 0 ? "right" : "left";
    }
    journey.to = contactPoint(clip, shirts.get(journey.toId)!, journey.end, journey.endHeight, receive.facing, receive.reachSide);
  }
}
