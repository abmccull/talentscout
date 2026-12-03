import { describe, expect, it } from "vitest";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { sawWatchQuestion, WATCH_QUESTIONS } from "@/engine/observation/footballCase";
import type { WatchHypothesis } from "@/engine/core/types";
import { trackPosition } from "@/engine/observation/touchlineMotion";
import { createRNG } from "@/engine/rng";
import { createSession } from "@/engine/observation/session";
import {
  TOUCHLINE_FAMILIES,
  captureEyeTestClip,
  createTrainingFilm,
  eyeTestFrameAt,
  getEyeTestPossession,
  isPlayableEyeTestClip,
  canRenderGroundRecipe,
  recordOfficialHighlights,
  playEyeTestClip,
  recordEyeTestFilm,
  resolveEyeTestFact,
  sampleTouchlineFilm,
} from "@/engine/observation/eyeTestPossessions";
import type { EyeTestClipV2 } from "@/engine/observation/eyeTestPossessions";
import type { SessionPlayer } from "@/engine/observation/types";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import type { GroundSetting } from "@/engine/world/observationGroundTypes";
import { buildOfficialFilmSheet, officialPassageAt } from "@/engine/observation/officialFilmSheet";
import type { Fixture, PlayerMatchRating } from "@/engine/core/types";

const settings: GroundSetting[] = ["academy", "tournament", "training", "street", "park", "grassroots", "futsal"];
const ground = (setting: GroundSetting) =>
  resolveGroundBooking({
    setting,
    country: "england",
    subRegionName: "London",
    seed: "cup",
    season: 2,
    week: 7,
    day: 2,
  });
const makePlayer = (id: string, position: string, clubId: string): SessionPlayer => ({
  playerId: id,
  position,
  clubId,
  name: "Player " + id,
  isFocused: false,
  focusedPhases: [],
  focusHistory: [],
  receivingCraft: 14,
});
const players = [
  makePlayer("lee", "CM", "a"),
  makePlayer("lo", "LW", "a"),
  makePlayer("kay", "GK", "b"),
  makePlayer("moss", "CB", "b"),
];

describe("weekly agency fieldwork", () => {
  it.each([2, 3] as const)("keeps the named subject on the pitch for ordinary v%i referral, client and return bookings", version => {
    const pitch = ground("futsal");
    const roster = Array.from({ length: 34 }, (_, i) => makePlayer("invite-" + i, "LW", "unsigned"));
    const config = { activityType: "followUpSession" as const, specialization: "youth" as const,
      playerPool: roster, seed: "busy-hall", week: 7, season: 3 };
    const ordinary = createSession({ ...config, activityType: "schoolMatch" }, createRNG(config.seed));
    const source = "community-hall-week-7";
    const ordinaryClip = recordEyeTestFilm({ ...ordinary, watchSourceId: source }, pitch, roster, [], undefined, version).recordedFilm![0];
    const subject = roster.find(player => !ordinaryClip.actors.some(shirt => shirt.id === player.playerId))!;
    expect(subject).toBeDefined();
    for (const booking of [
      { staffReferralWatch: true as const },
      { commissionVisitId: "client-second-watch" },
      { fieldVisitReturn: { sourceSessionId: "previous-fixture", match: "smallSided" as const } },
    ]) {
      const session = createSession({ ...config, ...booking, targetPlayerId: subject.playerId }, createRNG(config.seed));
      const films = recordEyeTestFilm({ ...session, watchSourceId: source }, pitch, roster, [], undefined, version).recordedFilm!;
      for (const clip of films) {
        expect(clip.actors).toHaveLength(2 * pitch.playersPerSide);
        expect(clip.actors.find(shirt => shirt.id === subject.playerId)).toMatchObject({ name: subject.name, position: "LW" });
      }
    }
  });

  it.each(["smallSided", "fullPitch"] as const)("varies the opening and next passage on the same %s booking format", localMatch => {
    const opener = new Set<string>(), companion = new Set<string>();
    const venue = ground("academy");
    for (let fixture = 0; fixture < 100; fixture++) {
      const input = { sourceId: "unseen-local-fixture-" + fixture, openingLead: "lee", opponentPress: 12,
        players, ground: venue, localMatch, minute: 10, phaseIndex: 0 };
      const first = recordPassage(input, 3);
      const second = recordPassage({ ...input, phaseIndex: 1, minute: 51 }, 3);
      opener.add(first.family);
      companion.add(second.family);
      expect(second.family).not.toBe(first.family);
      if (fixture === 0) expect(recordPassage(input, 3)).toEqual(first);
    }
    expect(opener.size).toBeGreaterThanOrEqual(3);
    expect(companion.size).toBeGreaterThanOrEqual(3);
  });

  it("supplies a time-bounded witnessed question across every football family", () => {
    const questions = Object.keys(WATCH_QUESTIONS) as WatchHypothesis["question"][];
    const witnessed = new Set<string>();
    for (const [index, family] of TOUCHLINE_FAMILIES.entries()) {
      const film = createTrainingFilm("unseen-agency-questions", index, 3);
      const available = new Set<string>();
      for (const actor of film.actors) {
        const mark = { clipId: film.id, playerId: actor.id, frameIndex: 0, atSeconds: 0 };
        for (const question of questions) {
          expect(sawWatchQuestion(question, film, mark)).toBe(false);
          if (sawWatchQuestion(question, film, { ...mark, atSeconds: 8 })) {
            available.add(question);
            witnessed.add(question);
          }
        }
      }
      expect(available.size, family).toBeGreaterThan(0);
    }
    expect([...witnessed].sort()).toEqual([...questions].sort());
  });
});

describe("physical touchline recordings", () => {
  it("keeps the new performance on fresh v3 film and reuses archived v3 film after rollback", () => {
    const venue = ground("academy");
    const session = createSession({ activityType: "schoolMatch", observationGround: venue, specialization: "youth",
      playerPool: players, seed: "recording-revision", week: 4, season: 1 }, createRNG("recording-revision"));
    const fresh = recordEyeTestFilm(session, venue, players, [], undefined, 3).recordedFilm![0];
    if (fresh.v !== 3) throw new Error("Expected a new v3 recording");
    expect(fresh.observationRevision).toBe(3);
    expect(fresh.watchRevision).toBe(1);
    expect(isPlayableEyeTestClip(fresh)).toBe(true);
    expect(fresh.sidelineRevision).toBe(1);
    for (const sidelineRevision of [0, 2, "1", null]) expect(isPlayableEyeTestClip({ ...fresh, sidelineRevision })).toBe(false);
    expect(isPlayableEyeTestClip({ ...fresh, watchRevision: undefined })).toBe(false);
    const previousStaging = { ...fresh, sidelineRevision: undefined };
    expect(isPlayableEyeTestClip(previousStaging)).toBe(true);
    expect(recordEyeTestFilm(session, venue, players, [previousStaging]).recordedFilm![0]).toEqual(previousStaging);
    const previousWatch = { ...previousStaging, watchRevision: undefined };
    expect(isPlayableEyeTestClip(previousWatch)).toBe(true);
    expect(recordEyeTestFilm(session, venue, players, [previousWatch]).recordedFilm![0]).toEqual(previousWatch);
    const archived = { ...previousWatch, observationRevision: undefined };
    expect(isPlayableEyeTestClip(archived)).toBe(true);
    expect(recordEyeTestFilm(session, venue, players, [archived]).recordedFilm![0]).toEqual(archived);
    expect(recordEyeTestFilm(session, venue, players, [fresh]).recordedFilm![0]).toEqual(fresh);
    expect(recordEyeTestFilm(session, venue).recordedFilm![0]).not.toHaveProperty("observationRevision");
    expect(recordEyeTestFilm(session, venue).recordedFilm![0]).not.toHaveProperty("watchRevision");
    expect(isPlayableEyeTestClip({ ...fresh, watchRevision: 2 })).toBe(false);
    expect(isPlayableEyeTestClip({ ...archived, watchRevision: 1 })).toBe(false);
    expect(isPlayableEyeTestClip({ ...fresh, performanceRevision: undefined })).toBe(false);
    expect(isPlayableEyeTestClip({ ...fresh, observationRevision: 4 })).toBe(false);
    expect(isPlayableEyeTestClip({ ...createTrainingFilm("old-format", 0), observationRevision: 3 })).toBe(false);
  });
  it("uses the same forty-minute futsal clock in the booked session, recording and replay",()=>{
    const hall=ground("futsal");
    const session=createSession({activityType:"schoolMatch",observationGround:hall,specialization:"youth",playerPool:players,
      seed:"court-clock",week:4,season:1},createRNG("court-clock"));
    const recorded=recordEyeTestFilm(session,hall);
    expect(recorded.phases.find(p=>p.isHalfTime)?.minute).toBe(20);
    expect(recorded.phases.at(-1)?.minute).toBe(40);
    expect(recorded.recordedFilm!.map(c=>c.minute)).toEqual(session.phases.map(p=>p.minute));
    expect(playEyeTestClip(recorded.recordedFilm!.at(-1)!).clip.minute).toBe(40);
  });
  it("preserves a written receipt when a future format or incomplete archived film cannot be decoded", () => {
    const good = createTrainingFilm("stable", 0);
    expect(isPlayableEyeTestClip(good)).toBe(true);
    const future = { ...good, v: 99 };
    expect(isPlayableEyeTestClip(future)).toBe(false);
    const incomplete = { ...good, tracks: {} };
    expect(isPlayableEyeTestClip(incomplete)).toBe(false);
    expect(playEyeTestClip(incomplete).frames).toEqual([]);
    expect(isPlayableEyeTestClip({ ...good, events: [{}] })).toBe(false);
    expect(canRenderGroundRecipe(good.ground)).toBe(true);
    const futureScenery = { ...good, ground: { ...good.ground, version: 9 } };
    expect(isPlayableEyeTestClip(futureScenery)).toBe(true);
    expect(canRenderGroundRecipe(futureScenery.ground)).toBe(false);
  });
  it.each([2, 3] as const)("reconstructs only eligible shirts and official goals in recording v%i, even after a transfer", version => {
    const fixture: Fixture = {
      id: "cup-32",
      homeClubId: "east",
      awayClubId: "west",
      leagueId: "l",
      week: 4,
      played: true,
      scorers: [{ minute: 49, playerId: "h8", assistId: "h4" }],
    };
    const cast: SessionPlayer[] = [];
    const ratings: Record<string, PlayerMatchRating & { fixtureSide: "home" | "away"; enteredMinute?: number }> =
      {};
    for (const side of ["home", "away"] as const)
      for (let i = 0; i < (side === "home" ? 12 : 11); i++) {
        const id = (side === "home" ? "h" : "a") + i;
        cast.push(
          makePlayer(id, i === 0 ? "GK" : "CM", side === "home" ? "transferred-away" : "transferred-home"),
        );
        ratings[id] = {
          fixtureSide: side,
          fixtureId: fixture.id,
          playerId: id,
          started: i < 11,
          minutesPlayed: i === 10 && side === "home" ? 51 : i === 11 ? 39 : 90,
          rating: 6.5,
          eventCount: 0,
          stats: {},
          source: "simulated",
          ...(i === 11 ? { enteredMinute: 51 } : {}),
        };
      }
    const sheet = buildOfficialFilmSheet(fixture, ratings, [], []);
    expect(officialPassageAt(sheet, 0, 49).minute).not.toBe(49);
    const highlights = recordOfficialHighlights(
      sheet,
      ground("academy"),
      cast,
      new Set(cast.map((p) => p.playerId)),
      version,
    );
    expect(highlights).toHaveLength(3);
    for (const clip of highlights) {
      expect(clip.v).toBe(version);
      expect(isPlayableEyeTestClip(clip)).toBe(true);
      expect(clip.actors.find((a) => a.id === "h5")?.side).toBe("dark");
      expect(clip.actors.some((a) => a.id === "h11")).toBe(clip.minute >= 51);
      expect(clip.actors.some((a) => a.id === "h10")).toBe(clip.minute < 51);
      expect(clip.actors).toHaveLength(22);
      expect(["cutbackFinish", "keeperLowCross", "aerialDuel"]).not.toContain(clip.family);
      expect(clip.officialFixture?.id).toBe(fixture.id);
    }
    expect(highlights.find((c) => c.officialFixture?.goalContext)?.officialFixture?.goalContext).toEqual({
      minute: 49,
      scorerId: "h8",
      assistId: "h4",
    });
    const filmedDecisions = new Set<string>();
    for (let minute = 2; minute < 89; minute++) {
      const clip = recordPassage({ sourceId: "fixture:" + sheet.fixtureId, players: cast, ground: ground("academy"),
        phaseIndex: 0, minute, official: { sheet, appearances: sheet.appearances.filter(a => a.entered <= minute && a.left > minute) } });
      if (!clip.pressureReception) continue;
      const { receiverId, markerId, outcome } = clip.pressureReception;
      filmedDecisions.add(outcome);
      expect(clip.officialFixture?.minute).toBe(minute);
      for (const id of [receiverId, markerId])
        expect(sheet.appearances.some(a => a.playerId === id && a.entered <= minute && a.left > minute)).toBe(true);
    }
    expect(filmedDecisions.size).toBe(3);
    expect(buildOfficialFilmSheet(fixture, undefined, [], []).appearances).toHaveLength(0);
  });
  it("uses the same physical team sheet while limiting new and archived names to the scout's recognized subjects", () => {
    const base = createSession(
      {
        activityType: "schoolMatch",
        specialization: "youth",
        playerPool: players,
        seed: "scout-A",
        week: 1,
        season: 1,
      },
      createRNG("program"),
    );
    const session = { ...base, watchSourceId: "fixture:shared", players: [players[0]] };
    const first = recordEyeTestFilm(session, ground("academy"), players);
    const film = getEyeTestPossession(first, 0)!;
    const named = film.clip.actors.filter((a) => !a.contextual);
    expect(named.map((a) => a.id)).toEqual([players[0].playerId]);
    const unknown = film.clip.actors.find((a) => a.id === players[1].playerId)!;
    expect(unknown.name).toMatch(/^(Dark|Light) shirt \d+$/);
    expect(unknown.age).toBeUndefined();
    expect(film.frames[3].facts[unknown.id].contextual).toBe(true);
    expect(JSON.stringify(film.frames)).not.toContain(players[1].name);
    const second = recordEyeTestFilm(
      { ...session, id: "scout-B", players: [players[1]] },
      ground("academy"),
      players,
      first.recordedFilm,
    );
    const replay = getEyeTestPossession(second, 0)!;
    expect(replay.clip.actors.filter((a) => !a.contextual).map((a) => a.id)).toEqual([players[1].playerId]);
    expect(replay.frames.map((f) => [f.positions, f.ownerId, f.ball])).toEqual(
      film.frames.map((f) => [f.positions, f.ownerId, f.ball]),
    );
    expect(replay.clip.id).toBe(film.clip.id);
    expect(JSON.stringify(replay.frames)).not.toContain(players[0].name);
  });
  it("keeps three different football outcomes for each of the twelve action families", () => {
    for (const [i, family] of TOUCHLINE_FAMILIES.entries()) {
      const endings = new Set<string>();
      for (let j = 0; j < 96 && endings.size < 3; j++) {
        const clip = createTrainingFilm("course-" + j, i);
        expect(clip.family).toBe(family);
        const key = (id?: string) => {
          const actor = clip.actors.find((p) => p.id === id);
          return actor?.role ?? actor?.position ?? "free";
        };
        const travels = clip.ballTravel.map((j) => [
          key(j.fromId),
          key(j.toId),
          j.landing,
          Math.round(j.lift * 10),
        ]);
        endings.add(JSON.stringify(travels));
      }
      expect(endings.size, family).toBeGreaterThanOrEqual(3);
    }
  });
  it("opens with a checking run, a timely pass and an ensuing exchange at the prospect's actual running speed", () => {
    const clip = recordPassage({sourceId: "opening:tempo", openingLead: "lee", phaseIndex: 0,
      minute: 4, players, ground: ground("grassroots")});
    const film = playEyeTestClip(clip);
    const marker = clip.actors.find(actor => actor.role === "marker")!;
    const openingPass = clip.ballTravel[0], firstDecision = clip.ballTravel[1];
    expect(openingPass.toId).toBe("lee");
    expect(openingPass.start).toBeLessThan(1.1);
    expect(clip.ballTravel).toHaveLength(4);
    if (clip.pressureReception?.outcome === "heavy") {
      expect(firstDecision.start).toBe(openingPass.end);
      expect(firstDecision.from).toEqual(openingPass.to);
    } else {
      expect(firstDecision.start - openingPass.end).toBeGreaterThan(0.15);
    }
    expect(firstDecision.start - openingPass.end).toBeLessThan(1.9);
    const closingDistance = (time: number) => {
      const poses = sampleTouchlineFilm(film, time).actors;
      return Math.hypot(poses.lee.x - poses[marker.id].x, poses.lee.z - poses[marker.id].z);
    };
    expect(closingDistance(0) - closingDistance(openingPass.end)).toBeGreaterThan(2);
    const poses = Array.from({ length: 80 }, (_, i) => sampleTouchlineFilm(film, i / 10).actors);
    expect(Math.max(...poses.map(frame => frame.lee.speed))).toBeGreaterThan(2.5);
    expect(Math.max(...poses.map(frame => frame[marker.id].speed))).toBeGreaterThan(2.5);
    // One real clock for walking, sprinting and changes of possession. Evidence and replay use the same samples.
    const replay = playEyeTestClip(JSON.parse(JSON.stringify(clip)));
    expect(sampleTouchlineFilm(replay, 4.36)).toEqual(sampleTouchlineFilm(film, 4.36));
  });
  it("keeps every new ball contact in order and in bounds across venue formats", () => {
    for (const setting of settings) {
      const pitch = ground(setting);
      for (let index = 0; index < 40; index++) {
        const clip = recordPassage({sourceId: "venue-tempo-" + index % 7, players, phaseIndex: index,
          minute: 2 * index, ground: pitch});
        expect(isPlayableEyeTestClip(clip)).toBe(true);
        let previousEnd = 0;
        for (const leg of clip.ballTravel) {
          expect(leg.start, clip.family).toBeGreaterThanOrEqual(previousEnd);
          expect(leg.end, clip.family).toBeGreaterThan(leg.start);
          expect(leg.end).toBeLessThanOrEqual(clip.duration);
          previousEnd = leg.end;
        }
        for (const run of Object.values(clip.tracks)) {
          for (const [x,z] of run) {
            expect(Math.abs(x)).toBeLessThanOrEqual(pitch.lengthM / 2);
            expect(Math.abs(z)).toBeLessThanOrEqual(pitch.widthM / 2);
          }
        }
      }
    }
  });
  it("films three different first touches from the same playable situation across both feet and pitch lanes", () => {
    const variants = new Set<string>(), lanes = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const foot = i % 2 === 0 ? "left" : "right";
      const setting = settings[i % settings.length];
      const clip = recordPassage({ sourceId: "receiving-feet-" + i, phaseIndex: 0, minute: 4,
        openingLead: "lee", players: players.map(player => ({ ...player, playingFoot: foot })), ground: ground(setting) });
      const pressure = clip.pressureReception!;
      variants.add([pressure.outcome, clip.mirrored, clip.contactFeet![pressure.receiverId]].join("/"));
      const [feed, release, next] = clip.ballTravel;
      const pair = playEyeTestClip(clip);
      expect(pressure.receiverId).toBe("lee");
      expect(clip.contactFeet!.lee).toBe(foot);
      expect(pressure.at).toBe(feed.end);
      const challenger = trackPosition(clip.tracks[pressure.markerId], pressure.at);
      const receiver = trackPosition(clip.tracks.lee, pressure.at);
      lanes.add(Math.sign(receiver[1]));
      const gap = Math.hypot(receiver[0] - challenger[0], receiver[1] - challenger[1]);
      expect(gap).toBeGreaterThan(0.55);
      expect(gap).toBeLessThan(2.1);
      const contact = clip.events.find(event => event.at === pressure.at && event.actorId === "lee")!;
      expect(contact.classifications).toContain("pressureResponse");
      expect(eyeTestFrameAt(pair, pressure.at - 0.15).facts.lee.description).not.toContain(contact.description);
      expect(eyeTestFrameAt(pair, pressure.at + 0.1).facts.lee.description).toContain(contact.description);
      expect(sampleTouchlineFilm(pair, pressure.at).actors.lee.motion?.kind).toBe("receive");
      if (pressure.outcome === "heavy") {
        expect(release.start).toBe(feed.end);
        expect(release.from).toEqual(feed.to);
        expect(release.toId).toBe(pressure.markerId);
        expect(next.fromId).toBe(pressure.markerId);
        expect(sampleTouchlineFilm(pair, (release.start + release.end) / 2).ownerId).toBeUndefined();
        expect(sampleTouchlineFilm(pair, release.end + 0.2).ownerId).toBe(pressure.markerId);
      } else {
        expect(sampleTouchlineFilm(pair, pressure.at + 0.35).ownerId).toBe("lee");
        const distance = Math.hypot(release.from[0] - feed.to[0], release.from[1] - feed.to[1]);
        if (pressure.outcome === "protect") {
          expect(release.toId).toBe(feed.fromId);
          expect(distance).toBeLessThan(1.5);
        } else {
          expect(clip.actors.find(actor => actor.id === release.toId)?.role).toBe("outlet");
          expect(distance).toBeGreaterThan(1.6);
        }
      }
    }
    expect(variants.size).toBe(12);
    expect(lanes).toEqual(new Set([-1, 1]));
  });
  it("keeps earlier recordings intact and rejects a receiving performance that references the wrong match event", () => {
    const groundVisit = ground("park");
    const session = createSession({ activityType: "schoolMatch", observationGround: groundVisit, specialization: "youth",
      playerPool: players, seed: "saved-reception", week: 3, season: 1 }, createRNG("saved-reception"));
    const opening = { ...session, activityInstanceId: "opening-discovery-pressure", targetPlayerId: "lee" };
    const filmed = recordEyeTestFilm(opening, groundVisit);
    const clip = filmed.recordedFilm![0] as EyeTestClipV2;
    expect(clip.pressureReception?.receiverId).toBe("lee");
    expect(isPlayableEyeTestClip(JSON.parse(JSON.stringify(clip)))).toBe(true);
    expect(isPlayableEyeTestClip({ ...clip, pressureReception: { ...clip.pressureReception, at: 3.4 } })).toBe(false);
    const archive = { ...clip };
    delete archive.pressureReception;
    expect(isPlayableEyeTestClip(archive)).toBe(true);
    expect(recordEyeTestFilm(opening, groundVisit, players, [archive]).recordedFilm![0]).toEqual(archive);
  });
  it("can turn, shield or lose the same pass without changing the approach, clock, or feed", () => {
    const surface = ground("academy");
    for (let i = 0; i < 128; i++) {
      const counterfactual = (skill: number, pressing: number) => recordPassage({ sourceId: "same-pass-" + i,
        openingLead: "lee", ground: surface, players: players.map(player => ({ ...player, receivingCraft: skill })),
        phaseIndex: 0, minute: 2, opponentPress: pressing });
      const takes = [counterfactual(20, 1), counterfactual(10, 10), counterfactual(1, 20)];
      if (new Set(takes.map(take => take.pressureReception?.outcome)).size !== 3) continue;
      const first = takes[0];
      for (const take of takes.slice(1)) {
        // A slightly different incoming boot angle nudges the passer's strike bearing by millimetres.
        const release = take.ballTravel[0].from, reference = first.ballTravel[0].from;
        expect(Math.hypot(release[0] - reference[0], release[1] - reference[1])).toBeLessThan(0.02);
        expect(take.ballTravel[0].start).toBe(first.ballTravel[0].start);
        expect(take.pressureReception!.at).toBe(first.pressureReception!.at);
        expect(take.contactFeet).toEqual(first.contactFeet);
        for (const actor of take.actors)
          expect(trackPosition(take.tracks[actor.id], 0.88)).toEqual(trackPosition(first.tracks[actor.id], 0.88));
      }
      return;
    }
    throw Error("No seeded passage admitted the three physical responses to the same pass");
  });
  it("uses legal teams for every venue and no standing goalkeeper in an informal street game", () => {
    for (const setting of settings) {
      const g = ground(setting);
      for (let index = 0; index < 14; index++) {
        const clip = recordPassage({
          ground: g,
          players,
          sourceId: "fixture:mix",
          phaseIndex: index,
          minute: index * 5,
        });
        for (const side of ["dark", "light"]) {
          const team = clip.actors.filter((a) => a.side === side);
          expect(team).toHaveLength(g.playersPerSide);
          expect(new Set(team.map((a) => a.shirt)).size).toBe(team.length);
        }
        if (g.indoor) {
          expect(clip.actors.filter((a) => a.position === "GK")).toHaveLength(2);
          expect(["farPostCover", "aerialDuel"]).not.toContain(clip.family);
          expect(clip.actors).toHaveLength(10);
        }
        if (setting === "street") expect(clip.family).not.toMatch(/keeper|cutbackFinish/);
        expect(JSON.stringify(clip)).not.toMatch(
          /potentialAbility|receivingCraft|classifications.*potentialAssessment|performanceOffsets/,
        );
      }
    }
  });
  it("places actions, physical ball contacts, frame facts and exact-time marks on the same timeline", () => {
    const clip = createTrainingFilm("under-a-press", 0);
    const film = playEyeTestClip(clip);
    for (const j of clip.ballTravel) {
      const release = sampleTouchlineFilm(film, j.start);
      expect(Math.hypot(release.ball.x - j.from[0], release.ball.z - j.from[1])).toBeLessThan(0.002);
      const end = sampleTouchlineFilm(film, j.end);
      expect(Math.hypot(end.ball.x - j.to[0], end.ball.z - j.to[1])).toBeLessThan(0.002);
      if (j.toId)
        expect(Math.hypot(end.ball.x - end.actors[j.toId].x, end.ball.z - end.actors[j.toId].z)).toBeLessThan(
          0.55,
        );
    }
    const scan = clip.events.find((e) => e.kind === "scan")!;
    const observed = sampleTouchlineFilm(film, scan.at);
    expect(Math.abs(observed.actors[scan.actorId].headTurn)).toBeGreaterThan(0.8);
    expect(eyeTestFrameAt(film, scan.at + 0.01).facts[scan.actorId].description).toContain("turns their head");
    expect(eyeTestFrameAt(film, scan.at - 0.15).facts[scan.actorId].description).not.toContain("turns their head");
    const still = eyeTestFrameAt(film, scan.at);
    expect(still.seconds).toBe(scan.at);
    expect(still.positions[scan.actorId][0]).toBeCloseTo(
      50 + (observed.actors[scan.actorId].x * 100) / clip.ground.lengthM,
      2,
    );
    const preview = { clip, frames: film.frames.slice(0, 2) };
    expect(sampleTouchlineFilm(preview, 8)).toEqual(sampleTouchlineFilm(film, 2));
    expect(eyeTestFrameAt(preview, 8)).toEqual(eyeTestFrameAt(film, 2));
  });
  it("uses actual out-of-play, stationary kick-ins on futsal courts and in-play rebounds on boarded street courts", () => {
    const hall = ground("futsal"),
      cage = { ...ground("street"), boundary: "boards" as const };
    let restart: EyeTestClipV2 | undefined, rebound: EyeTestClipV2 | undefined;
    for (let i = 0; i < 60 && !(restart && rebound); i++) {
      for (const surface of [hall, cage]) {
        const clip = recordPassage({
          sourceId: "practice:" + i,
          players,
          ground: surface,
          minute: 1,
          phaseIndex: 0,
          practiceFamily: "looseBallRecovery",
        });
        if (clip.restart) restart = clip;
        if (clip.events.some((e) => e.description.includes("rebound off"))) rebound = clip;
      }
    }
    expect(restart?.restart?.kind).toBe("kickIn");
    const r = restart!.restart!,
      film = playEyeTestClip(restart!);
    expect(sampleTouchlineFilm(film, r.readyAt + 0.1).ball).toEqual(
      sampleTouchlineFilm(film, r.takenAt - 0.1).ball,
    );
    expect(Math.abs(r.spot[1])).toBe(hall.widthM / 2);
    expect(Math.abs(sampleTouchlineFilm(film, r.outAt).ball.z)).toBeGreaterThan(hall.widthM / 2);
    expect(restart!.actors.find((a) => a.id === restart!.ballTravel[1].fromId)!.side).not.toBe(
      restart!.actors.find((a) => a.id === r.takerId)!.side,
    );
    expect(rebound).toBeDefined();
    expect(rebound!.restart).toBeUndefined();
    expect(rebound!.ballTravel.every((j) => Math.abs(j.to[1]) <= cage.widthM / 2)).toBe(true);
  });
  it("records a touch, a rolling ball between touches, and a reproducible strike in the opening watch", () => {
    const clip = recordPassage({ sourceId: "opening:motion", minute: 3, phaseIndex: 0,
      openingLead: "lee", players, ground: ground("academy") });
    expect(clip.family).toBe("receiveUnderPressure");
    const film = playEyeTestClip(clip);
    const openingPass = clip.ballTravel[0];
    expect(openingPass.toId).toBe("lee");
    for (const [at, id, kind] of [[openingPass.start, openingPass.fromId, "pass"], [openingPass.end, "lee", "receive"]] as const) {
      const pose = sampleTouchlineFilm(film, at).actors[id];
      expect(pose.motion).toMatchObject({ kind, phase: 0.5, weight: 1, contactAt: at });
      expect(pose.gaitPhase).toBeGreaterThanOrEqual(0);
    }
    const carry = clip.groundCarries!.find(c => c.touches.length >= 3)!;
    expect(carry).toBeDefined();
    const [depart, touch] = carry.touches;
    const impact = sampleTouchlineFilm(film, touch.at);
    expect([impact.ball.x, impact.ball.z]).toEqual(touch.point);
    expect(impact.actors[carry.actorId].motion).toMatchObject({ kind: "dribble", phase: 0.5, contactAt: touch.at, weight: 1 });
    // A tight last prep touch still makes physical contact before the next passing swing begins.
    for (const possession of clip.groundCarries!) {
      for (const touch of possession.touches.slice(1, -1)) {
        const frame = sampleTouchlineFilm(film, touch.at);
        expect(frame.actors[possession.actorId].motion).toMatchObject({ kind: "dribble", contactAt: touch.at, weight: 1 });
      }
    }
    const middle = sampleTouchlineFilm(film, (depart.at + touch.at) / 2);
    for (const offset of [-0.001, 0, 0.001]) {
      const seam = sampleTouchlineFilm(film, (depart.at + touch.at) / 2 + offset).actors[carry.actorId];
      expect(seam.motion?.weight ?? 0).toBeLessThan(0.002);
    }
    const leg = Math.hypot(touch.point[0] - depart.point[0], touch.point[1] - depart.point[1]);
    expect(Math.hypot(middle.ball.x - depart.point[0], middle.ball.z - depart.point[1])).toBeGreaterThan(leg * 0.55);
    const copy = playEyeTestClip(JSON.parse(JSON.stringify(clip)));
    for (const time of [8, 3.13, openingPass.start, touch.at, 0, openingPass.end]) {
      expect(sampleTouchlineFilm(copy, time)).toEqual(sampleTouchlineFilm(film, time));
    }
    const archived = { ...clip, groundCarries: undefined };
    expect(isPlayableEyeTestClip(archived)).toBe(true);
    expect(sampleTouchlineFilm(playEyeTestClip(archived), touch.at).actors[carry.actorId].motion).toBeUndefined();
    expect(isPlayableEyeTestClip({ ...clip, groundCarries: [{ actorId: "lee", touches: [] }] })).toBe(false);
    for (const malformed of [{ span: 0 }, { capture: "unknown" }, { reachSide: "central" }]) {
      expect(isPlayableEyeTestClip({ ...clip, events: [{ ...clip.events[0], ...malformed }] })).toBe(false);
    }
  });
  it("turns continuously through pressure, changes of possession and the keeper's reach on a seekable clock", () => {
    for (const [seed, family] of [["review2", "supportAngle"], ["review1", "decoyRun"], ["review0", "farPostCover"], ["review1", "cutbackFinish"]] as const) {
      const film = playEyeTestClip(createTrainingFilm(seed, TOUCHLINE_FAMILIES.indexOf(family)));
      let previous = sampleTouchlineFilm(film, 0);
      let maxTurn = 0;
      for (let frame = 1; frame <= 240; frame++) {
        const current = sampleTouchlineFilm(film, frame / 30);
        for (const [id, pose] of Object.entries(current.actors)) {
          const delta = pose.heading - previous.actors[id].heading;
          maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))));
        }
        previous = current;
      }
      expect(maxTurn, family).toBeLessThan(Math.PI / 3);
    }
  });
  it("blends a guarding or carrying stance through the authored action at each ball contact", () => {
    let transitions = 0;
    for (const [seed, index] of [["review0", 11], ["review2", 6], ["review0", 10], ["review1", 4]] as const) {
      const clip = createTrainingFilm(seed, index), film = playEyeTestClip(clip);
      for (const event of clip.events) {
        for (const boundary of [event.at - event.span / 2, event.at + event.span / 2]) {
          const before = sampleTouchlineFilm(film, boundary - 0.001).actors[event.actorId];
          const after = sampleTouchlineFilm(film, boundary + 0.001).actors[event.actorId];
          if (before.motion?.kind === after.motion?.kind) continue;
          expect(before.motion?.weight ?? 0).toBeLessThan(0.01);
          expect(after.motion?.weight ?? 0).toBeLessThan(0.01);
          transitions++;
        }
      }
    }
    expect(transitions).toBeGreaterThan(8);
    const press = playEyeTestClip(createTrainingFilm("review1", 4));
    const through = [4.12, 4.14, 4.16].map(t => sampleTouchlineFilm(press, t));
    const nearest = press.clip.actors.filter(a => a.role === "cover" || a.role === "marker")
      .sort((a, b) => {
        const distance = (id: string) => Math.hypot(through[1].ball.x - through[1].actors[id].x, through[1].ball.z - through[1].actors[id].z);
        return distance(a.id) - distance(b.id);
      })[0];
    expect(through.map(s => s.actors[nearest.id].motion?.kind)).toEqual(["defend", "defend", "defend"]);
    const delayClip = createTrainingFilm("review3", 2);
    const delay = playEyeTestClip(delayClip);
    const pressing = delayClip.actors.find(actor => actor.shirt === 5 && actor.side === "light")!;
    const receive = delayClip.events.find(event => event.actorId === pressing.id && event.kind === "receive")!;
    const entering = [-0.21, -0.208].map(offset => sampleTouchlineFilm(delay, receive.at + offset).actors[pressing.id]);
    expect(entering.map(p => p.motion?.kind)).toEqual(["receive", "receive"]);
    expect(Math.abs(entering[0].motion!.weight - entering[1].motion!.weight)).toBeLessThan(0.05);
  });
  it("times a keeper's push-off to the shot and assigns glove contact only when the keeper reaches the ball", () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 64 && outcomes.size < 2; seed++) {
      const clip = createTrainingFilm("keepers-" + seed, TOUCHLINE_FAMILIES.indexOf("cutbackFinish"));
      const strike = clip.events.find(e => e.capture === "shoot");
      if (!strike) continue;
      const shot = clip.ballTravel.find(j => j.start === strike.at)!;
      const save = clip.events.find(e => e.capture === "save" || e.capture === "saveAttempt")!;
      const film = playEyeTestClip(clip);
      expect(save.at).toBe(shot.end);
      expect(save.at - save.span / 2).toBeGreaterThanOrEqual(strike.at);
      const catchMoment = sampleTouchlineFilm(film, save.at);
      const keeper = catchMoment.actors[save.actorId];
      expect(keeper.motion).toMatchObject({ kind: "save", phase: 0.5, weight: 1 });
      expect(keeper.foot).toBe(save.reachSide);
      if (shot.toId) {
        outcomes.add("caught");
        expect(keeper.motion!.contactAt).toBe(save.at);
        expect(catchMoment.ownerId).toBe(save.actorId);
        expect([catchMoment.ball.x, catchMoment.ball.z]).toEqual(shot.to);
      } else {
        outcomes.add("missed");
        expect(keeper.motion!.contactAt).toBeUndefined();
        expect(catchMoment.ownerId).toBeUndefined();
      }
    }
    expect(outcomes.size).toBe(2);
  });
  it("deflects low crosses straight from the glove and gathers a clean save up to chest height", () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 50 && outcomes.size < 2; seed++) {
      const clip = createTrainingFilm("crosses-" + seed, TOUCHLINE_FAMILIES.indexOf("keeperLowCross"));
      const [incoming, deflection] = clip.ballTravel;
      const film = playEyeTestClip(clip);
      if (deflection.start === incoming.end) {
        outcomes.add("parry");
        expect(deflection.start).toBe(incoming.end);
        expect(deflection.from).toEqual(incoming.to);
        expect(deflection.startHeight).toBe(incoming.endHeight);
        expect(sampleTouchlineFilm(film, deflection.start + 0.015).ownerId).toBeUndefined();
      } else {
        outcomes.add("gather");
        expect(sampleTouchlineFilm(film, incoming.end + 0.7).ball.y).toBeCloseTo(0.94);
        expect(deflection.fromId).toBe(incoming.toId);
        expect(clip.events.find(event => event.actorId === deflection.fromId && event.at === deflection.start)?.kind).toBe("throw");
      }
    }
    expect(outcomes.size).toBe(2);
  });
  it("reconstructs the exact same place, players, evidence and source on reload, despite later changes in skill, camera and ground", () => {
    const base = createSession(
      {
        activityType: "schoolMatch",
        specialization: "youth",
        playerPool: players.map((p) => ({ playerId: p.playerId, name: p.name, position: p.position })),
        seed: "witness",
        countryId: "england",
        week: 2,
        season: 1,
      },
      createRNG("witness"),
    );
    const session = { ...base, players, watchSourceId: "fixture:match-617" };
    const recorded = recordEyeTestFilm(session, ground("academy"));
    const first = getEyeTestPossession(recorded, 0)!;
    expect(first.clip.v).toBe(2);
    const inverted = recordEyeTestFilm(
      {
        ...session,
        id: "different-observer",
        players: [...players].reverse().map((p) => ({ ...p, receivingCraft: 1 })),
        scoutingQuestionId: "projection",
      },
      ground("futsal"),
      undefined,
      JSON.parse(JSON.stringify(recorded.recordedFilm)),
    );
    expect(getEyeTestPossession(inverted, 0)).toEqual(first);
    expect(resolveEyeTestFact(inverted, 0, 1, players[0].playerId, 2.65)).toEqual(
      eyeTestFrameAt(first, 2.65).facts[players[0].playerId],
    );
    expect(resolveEyeTestFact(inverted, 0, 0, players[0].playerId, 2.65)).toBeUndefined();
    expect(captureEyeTestClip(session, 0)?.v).toBe(1);
    const fresh = recordEyeTestFilm(
      { ...session, id: "camera-B", players: [...players].reverse() },
      ground("academy"),
    );
    expect(fresh.recordedFilm).toEqual(recorded.recordedFilm);
  });
});
