import { oppositeSide } from "./filmSides";
import { filmBodyFrame } from "./filmBodyFrame";
import { createRNG } from "../rng";
import type { GroundSnapshot } from "../world/observationGroundTypes";
import type { EyeTestActor } from "./legacyEyeTestFilm";
import type { SessionPlayer } from "./types";
import type { ActionFamily, BodyPose, EyeTestClipV2, FilmRole, GroundPoint, RunTrack } from "./touchlineFilmTypes";
import { getPassage, TOUCHLINE_FAMILIES } from "./touchlinePassages";
import { recordPressureShapeReaction } from "./pressureReceptionSupport";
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
  return track.length === 5 ? first : [...first, transform(track[5]), transform(track[6]), transform(track[7]), transform(track[8])];
}

function teamSheet(players: readonly SessionPlayer[], source: string, ground: GroundSnapshot) {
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
    let side: Side = fixed
      ? player.clubId === clubs[0]
        ? "dark"
        : "light"
      : counts.dark <= counts.light
        ? "dark"
        : "light";
    if (!fixed && player.position === "GK" && keeperSides.has(side)) side = opposite(side);
    if (player.position === "GK" && keepers && keeperSides.has(side)) continue;
    const reserveKeeper = keepers && !keeperSides.has(side) && player.position !== "GK";
    if (counts[side] >= perSide - (reserveKeeper ? 1 : 0)) continue;
    append(side, player, keepers && player.position === "GK");
  }
  for (const side of ["dark", "light"] as const) {
    if (keepers && !keeperSides.has(side)) append(side, undefined, true);
    while (counts[side] < perSide) append(side);
  }
  return actors;
}

function castPassage(
  team: EyeTestActor[],
  family: ActionFamily,
  attack: Side,
  seed: string,
  feature?: string,
): Cast {
  const cast: Cast = {};
  const used = new Set<string>();
  const shuffled = createRNG(seed + "/roles").shuffle(team);
  const priority = feature ? (["runner", "keeper", "passer", "outlet", "marker", "cover"] as const) : roles;
  for (const role of priority) {
    const defending =
      role === "marker" || role === "cover" || (role === "keeper" && family !== "keeperDistribution");
    const side = defending ? opposite(attack) : attack;
    const candidates = shuffled.filter(
      (p) => p.side === side && !used.has(p.id) && (role === "keeper" ? p.position === "GK" : p.position !== "GK"),
    );
    const score = (player: EyeTestActor) => {
      if (player.id === feature && (role === "keeper" || role === "runner")) return 99;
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
  minute: number;
  /** The named participant in the short opening event, independent of the scout's focus. */
  openingLead?: string;
  /** Training alone selects its curriculum. The live scout cannot request an incident or outcome. */
  practiceFamily?: ActionFamily;
  opponentPress?: number;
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

export function recordPassage(input: FilmRecordingInput, recordingVersion: 2 | 3 = 2): EyeTestClipV2 {
  const { ground, sourceId, openingLead } = input;
  const phaseIndex = input.official ? input.minute : input.phaseIndex;
  const slot = input.official ? "m" + input.minute : phaseIndex;
  const seed = sourceId + "/passage/" + slot;
  const rng = createRNG(seed);
  let actors = teamSheet(input.players, sourceId, ground);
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
  const featured = phaseIndex === 0 && actors.find((a) => a.id === openingLead);
  const attack: Side = featured ? featured.side : phaseIndex % 2 === 0 ? "dark" : "light";
  let family =
    input.practiceFamily ??
    (featured
      ? featured.position === "GK"
        ? "keeperDistribution"
        : "receiveUnderPressure"
      : activeFamily(sourceId, ground, phaseIndex));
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
  const cast = castPassage(actors, family, attack, seed, featured ? featured.id : undefined);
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
    ((technique ?? 10) - 10) * 0.014 -
    within(participant?.matchForm ?? 0, -3, 3) * 0.012;
  const branch = draw < 0.38 ? 0 : draw < 0.71 ? 1 : 2;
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
  for (const actor of actors)
    tracks[actor.id] = mapTrack(supportingTrack(actor, ground, attack), ([x, z]) => [rounded(x), rounded(z)]);
  for (const role of roles) {
    const actor = cast[role];
    if (!actor) continue;
    const authored = script.tracks[role];
    if (!authored && role === "keeper") continue;
    const run = authored ?? activeTrack(role, script.origin);
    const pace = within(participantById.get(actor.id)?.runningPace ?? 10, 1, 20);
    // Short runs carry a modest, visible difference in ground covered before ball contact.
    const effort = 1 + (pace - 10) * 0.009;
    // Anchor the duel at the point of contact. Different sprint speeds can change a player's approach
    // and recovery distance without moving them out of the actual challenge.
    const inDuel = pressureLayout && (role === "runner" || role === "marker");
    const anchor = inDuel ? run[2] : run[0];
    tracks[actor.id] = mapTrack(run, ([x, z]) => {
      const closingAngle = inDuel && role === "marker" ? within((x - anchor[0]) / 8.5, 0, 1) * approachOffset : 0;
      return toWorld([anchor[0] + (x - anchor[0]) * effort, anchor[1] + (z - anchor[1]) * effort + closingAngle]);
    });
  }
  const firstRole = script.passes[0].from;
  const clip: EyeTestClipV2 = {
    v: 2,
    id: sourceId + "/film/2/" + slot,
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
    const beside: GroundPoint = [lineSpot[0] - 0.18 * dir, touchlineZ - (mirrored ? -1 : 1) * 0.16];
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
  for (const [i, pass] of script.passes.entries()) {
    const from = actorFor(pass.from);
    if (sideline && i === 1) {
      const before = contactPoint(clip, from, pass.at, 0.11);
      const board = ground.boundary === "boards";
      const end: GroundPoint = [lineSpot[0], rounded(touchlineZ + (mirrored ? -1 : 1) * (board ? -0.11 : 0.36))];
      const impact = rounded(pass.at + Math.max(0.34, Math.hypot(before[0] - end[0], before[1] - end[1]) / 5));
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
    const receiver = typeof pass.to === "string" ? actorFor(pass.to) : undefined;
    const prev = clip.ballTravel.at(-1);
    const airborne = pass.flight === "high" || pass.flight === "header";
    const heading = pass.flight === "header";
    const hands = pass.flight === "throw" || (from.position === "GK" && prev?.landing === "hands");
    // A redirect takes place exactly at the contact with the incoming ball.
    const parry = from.position === "GK" && prev?.landing === "hands" && pass.flight === "spill";
    const looseFirstTouch = receivingOutcome === "heavy" && i === 1;
    const at = prev && ((heading && prev.landing === "head") || parry || looseFirstTouch) ? prev.end : Math.max(pass.at, (prev?.end ?? -1) + 0.14);
    if (i === 0 && hands) heldHeight = 0.94;
    const startHeight = heading ? 1.73 : hands && pass.flight !== "spill" ? 0.94 : heldHeight;
    const fromPoint = contactPoint(clip, from, at, startHeight);
    const endHeight =
      pass.catch === "hands" ? (pass.flight === "lowCross" ? 0.34 : 0.96) : pass.catch === "head" ? 1.73 : 0.11;
    const fixed = typeof pass.to !== "string" ? toWorld(pass.to) : undefined;
    const speed =
      pass.flight === "shot"
        ? 22
        : pass.flight === "spill"
          ? 5.7
          : airborne
            ? 13.6
            : pass.flight === "lowCross"
              ? 15.4
              : 13.1;
    const pace = speed * (ground.condition === "soft" ? 0.83 : ground.condition === "damp" ? 1.06 : 1);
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
                ? ground.ball === "lowBounce"
                  ? 0.035
                  : 0.15
                : 0.016;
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
      landing: pass.catch ?? (receiver ? "boot" : "free"),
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
  }
  if (clip.pressureReception) recordPressureShapeReaction(clip);
  clip.events.sort((a, b) => a.at - b.at);
  orientContacts(clip);
  clip.groundCarries = recordGroundCarries(clip);
  return clip;
}

/** Turn hips and plant toward the actual pass. A redirect begins at the incoming head or glove contact. */
function orientContacts(clip: EyeTestClipV2) {
  const shirts = new Map(clip.actors.map((a) => [a.id, a]));
  const eventsAt = (id: string, seconds: number) =>
    clip.events.find((e) => e.actorId === id && Math.abs(e.at - seconds) < 0.002);
  for (const [index, journey] of clip.ballTravel.entries()) {
    const outgoing = Math.atan2(journey.to[1] - journey.from[1], journey.to[0] - journey.from[0]);
    const start = eventsAt(journey.fromId, journey.start);
    const previous = clip.ballTravel[index - 1];
    const redirect = previous?.toId === journey.fromId && Math.abs(previous.end - journey.start) < 0.002;
    if (start) {
      if (!(redirect && (previous.landing === "hands" || clip.pressureReception?.at === journey.start))) start.facing = rounded(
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
    if (receive.capture === "save") {
      const set = trackPosition(clip.tracks[journey.toId], journey.start);
      const lateral = -(journey.to[0] - set[0]) * Math.sin(facing) + (journey.to[1] - set[1]) * Math.cos(facing);
      receive.reachSide = lateral < 0 ? "right" : "left";
    }
    journey.to = contactPoint(clip, shirts.get(journey.toId)!, journey.end, journey.endHeight, receive.facing, receive.reachSide);
  }
}
