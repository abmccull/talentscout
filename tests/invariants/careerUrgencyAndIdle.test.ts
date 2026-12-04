import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRNG } from "@/engine/rng";
import type { Activity, GameState, Observation, ScoutReport } from "@/engine/core/types";
import { accountedScoutingWeek } from "@/engine/core/weeklyScoutingWork";
import { createWeekSchedule } from "@/engine/core/calendar";
import { processWeeklyTick } from "@/engine/core/gameLoop";
import { generateReportContent } from "@/engine/reports/reporting";
import { observePlayerLight } from "@/engine/scout/perception";
import { deliverUrgentAssessment, updateUrgentAssessment } from "@/engine/reports/urgentAssessment";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";

vi.hoisted(() => vi.stubEnv("NEXT_PUBLIC_YOUTH_EARLY_ACCESS", "false"));
afterAll(() => vi.unstubAllEnvs());
vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined, clear: async () => undefined } },
}));

let base: GameState, known: Observation[], playerId: string;

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Morgan", scoutLastName: "Wells", scoutAge: 35, specialization: "firstTeam",
    difficulty: "normal", worldSeed: "urgent-career", startingCountry: "england", selectedCountries: ["england"],
    nationality: "English", skillAllocations: { playerJudgment: 3, technicalEye: 3, physicalAssessment: 2 },
  });
  const career = useGameStore.getState().gameState!;
  const player = Object.values(career.players).find(p => p.age >= 21 && career.clubs[p.clubId])!;
  playerId = player.id;
  known = [];
  for (let index = 0; index < 5; index++) {
    const visit = observePlayerLight(createRNG("visit-" + index), player, career.scout, "trainingGround", known);
    known.push({ ...visit, week: 1, season: career.currentSeason, watchSourceId: "fixture-" + index });
  }
  base = { ...career, currentWeek: 2, openingCase: undefined, scout: { ...career.scout, careerPath: "independent" },
    scoutingInfrastructure: { ...career.scoutingInfrastructure!, officeEquipment: "professional" },
    schedule: createWeekSchedule(2, career.currentSeason),
    observations: Object.fromEntries(known.map(o => [o.id, o])), reports: {}, inbox: [],
    transferWindow: { type: "summer", openWeek: 1, closeWeek: 8, isOpen: true, urgentRequestCount: 0 } };
});

function open() {
  const state = updateUrgentAssessment(base);
  expect(state.urgentAssessment?.status).toBe("open");
  return state;
}

describe("week-end recognition", () => {
  it("treats a healthy, empty and rest-only week equally; tired or forced recovery is legitimate", () => {
    const rest = { type: "rest", slots: 1 } as Activity;
    const diary = { ...base, schedule: { ...base.schedule, activities: [rest] } };
    expect(accountedScoutingWeek(base, 0)).toBe(false);
    expect(accountedScoutingWeek(diary, 0)).toBe(false);
    expect(accountedScoutingWeek({ ...base, finances: { ...base.finances!, bankruptcyRecoveryCooldown: 1 } }, 0)).toBe(true);
    expect(accountedScoutingWeek({ ...base, finances: { ...base.finances!, bankruptcyRecoveryCooldown: 0 } }, 0)).toBe(false);
    for (const fatigue of [70, 85, 96]) {
      expect(accountedScoutingWeek(base, fatigue)).toBe(true);
      expect(accountedScoutingWeek(diary, fatigue)).toBe(true);
    }
  });

  it("counts staff sign-off, explicit negative advice and accepted report delivery on their actual dates", () => {
    const date = { season: base.currentSeason, week: base.currentWeek };
    const decisions = (week: number) => [
      { finances: { ...base.finances, staffWorkProducts: [{ reviewerId: base.scout.id, reviewedSeason: date.season, reviewedWeek: week }] } },
      { reports: { r: { scoutId: base.scout.id, seniorPassDeliveries: [{ ...date, week }] } } },
      { finances: { ...base.finances, clientFieldwork: [{ reportId: "file", status: "delivered", closed: { ...date, week } }] } },
    ];
    for (const change of decisions(2)) expect(accountedScoutingWeek({ ...base, ...change } as GameState, 0)).toBe(true);
    for (const change of decisions(1)) expect(accountedScoutingWeek({ ...base, ...change } as GameState, 0)).toBe(false);
    const incoming = { ...base, finances: { ...base.finances, staffWorkProducts: [{ status: "awaitingReview", createdWeek: 2, createdSeason: date.season }],
      clientFieldwork: [{ status: "expired", closed: date }] } } as unknown as GameState;
    expect(accountedScoutingWeek(incoming, 0)).toBe(false);
  });

  it("credits personal dated follow-up but ignores automatic outcomes, reminders and stale decisions", () => {
    const date = { season: base.currentSeason, week: 2 };
    const sample = (kind: string, week = 2) => ({ ...base, prospectBacking: {
      c: { history: [{ kind, date: { ...date, week }, text: "case entry" }] },
    } } as unknown as GameState);
    for (const kind of ["approach", "refer", "reserve", "closedByOwner"]) {
      expect(accountedScoutingWeek(sample(kind), 0)).toBe(true);
      expect(accountedScoutingWeek(sample(kind, 1), 0)).toBe(false);
    }
    for (const kind of ["review", "outcome"]) expect(accountedScoutingWeek(sample(kind), 0)).toBe(false);
  });

  it.each([false, true])("weekly backing credit preserves world draws when prior quality-report credit is %s", (priorReport) => {
    const date = { season: base.currentSeason, week: base.currentWeek };
    const report: ScoutReport = { id: "rated-report", playerId, scoutId: base.scout.id,
      submittedSeason: date.season, submittedWeek: date.week - 1, conviction: "recommend", qualityScore: 80,
      summary: "Moves into space before the pass.", strengths: [], weaknesses: [], attributeAssessments: [], estimatedValue: 100_000 };
    const normal = { ...base, reports: priorReport ? { [report.id]: report } : {} };
    const backed = { ...normal, prospectBacking: { c: { history: [{ kind: "refer", date, text: "Owner sent a second referral." }] } } } as unknown as GameState;
    const ordinaryRng = createRNG("work-credit-" + priorReport), backingRng = createRNG("work-credit-" + priorReport);
    const routine = processWeeklyTick(normal, ordinaryRng, 0);
    const withReferral = processWeeklyTick(backed, backingRng, 0);
    expect(withReferral.reputationChange).toBe(routine.reputationChange + 1);
    const hasFeedback = (tick: typeof routine) => tick.newMessages.some(m => m.title === "Weekly scouting work");
    expect(hasFeedback(routine)).toBe(!priorReport);
    expect(hasFeedback(withReferral)).toBe(priorReport);
    expect(withReferral.freeAgentNPCSignings).toEqual(routine.freeAgentNPCSignings);
    expect(withReferral.midSeasonReleases).toEqual(routine.midSeasonReleases);
    expect(backingRng.next()).toBe(ordinaryRng.next());
  });
});

describe("dated urgent assessments in the ordinary career", () => {
  it("requires a known senior, observes the employer, expires on the playable clock and issues once per window", () => {
    expect(updateUrgentAssessment({ ...base, observations: {} }).urgentAssessment).toBeUndefined();
    expect(updateUrgentAssessment({ ...base, scout: { ...base.scout, primarySpecialization: "youth" } }).urgentAssessment).toBeUndefined();
    const employer = base.players[playerId].clubId;
    const issued = updateUrgentAssessment({ ...base, currentWeek: 8, scout: { ...base.scout, careerPath: "club", currentClubId: employer } });
    expect(issued.urgentAssessment).toMatchObject({ ownerId: base.scout.id, clubId: employer, playerId, week: 8, dueWeek: 8 });
    expect(updateUrgentAssessment(issued)).toBe(issued);
    const expired = updateUrgentAssessment({ ...issued, currentWeek: 9 });
    expect(expired.scout.reputation).toBe(base.scout.reputation);
    expect(expired.inbox.find(m => m.id === issued.urgentAssessment!.id)?.actionRequired).toBe(false);
    expect(expired.urgentAssessment?.status).toBe("expired");
  });

  it("files via the ordinary report action, survives codec reload and closes once on an explicitly delivered pass", () => {
    const state = migrateSaveState(open()), request = state.urgentAssessment!;
    const draft = generateReportContent(state.players[playerId], known, state.scout);
    const file = (id?: string) => useGameStore.getState().submitReport("recommend",
      "The supporting runs and close control recur in five visits. Pass on this signing until the defensive work holds up against stronger opposition.",
      draft.suggestedStrengths.slice(0, 3), draft.suggestedWeaknesses.slice(0, 2), undefined, undefined, "pass", id);
    useGameStore.setState({ gameState: state, selectedPlayerId: playerId });
    file();
    const ordinary = useGameStore.getState().gameState!;
    const privateReport = Object.values(ordinary.reports)[0];
    expect(privateReport.qualityScore).toBeGreaterThanOrEqual(60);
    expect(ordinary.urgentAssessment?.status).toBe("open");
    useGameStore.setState({ gameState: state, selectedPlayerId: playerId });
    file(request.id);
    const delivered = useGameStore.getState().gameState!;
    expect(delivered.urgentAssessment).toMatchObject({ status: "delivered", reportId: privateReport.id });
    expect(delivered.reports[privateReport.id].urgentAssessmentDelivery?.clubId).toBe(request.clubId);
    expect(delivered.scout.reputation).toBe(ordinary.scout.reputation + 3);
    const loaded = migrateSaveState(delivered);
    useGameStore.setState({ gameState: loaded, selectedPlayerId: playerId });
    file(request.id);
    expect(useGameStore.getState().gameState!.scout.reputationJournal!.entries.filter(e => e.id === request.id)).toHaveLength(1);
    expect(useGameStore.getState().gameState!.scout.reputation).toBe(delivered.scout.reputation);
  });

  it("enforces the urgent recipient against exclusive listings, pending upgrades, and an earlier exclusive before a revision", () => {
    const issued = open(), request = issued.urgentAssessment!;
    const buyer = Object.values(issued.clubs).find(c => c.id !== request.clubId)!;
    const store = () => useGameStore.getState();
    const current = () => store().gameState!;
    const file = (consent?: string) => {
      const state = current();
      const draft = generateReportContent(state.players[playerId], Object.values(state.observations), state.scout);
      store().submitReport("recommend", "Repeat visits support a trial if the club can offer a competitive route into the side.",
        draft.suggestedStrengths.slice(0, 3), draft.suggestedWeaknesses.slice(0, 2), undefined, undefined, undefined, consent);
    };
    useGameStore.setState({ gameState: issued, selectedPlayerId: playerId });
    file(request.id);
    const delivered = current(), reportId = delivered.urgentAssessment!.reportId!;
    expect(delivered.reports[reportId]?.urgentAssessmentDelivery?.clubId).toBe(request.clubId);
    store().listReportForSale(reportId, 200, true, buyer.id);
    expect(current().finances!.reportListings).toHaveLength(0);
    store().listReportForSale(reportId, 200, false);
    const listed = current(), listing = listed.finances!.reportListings[0];
    expect(listing).toBeDefined();
    const bid = { id: "urgent-upgrade", listingId: listing.id, clubId: buyer.id, amount: 300,
      placedWeek: 2, placedSeason: issued.currentSeason, expiryWeek: 3, expirySeason: issued.currentSeason,
      status: "pending" as const, needMatchScore: 80, isExclusiveUpgrade: true };
    useGameStore.setState({ gameState: { ...listed, finances: { ...listed.finances!, reportListings: [{ ...listing, bids: [bid] }] } } });
    store().acceptExclusiveUpgradeBid(bid.id);
    expect(current().finances!.reportListings[0].bids[0].status).toBe("pending");
    expect(current().finances!.balance).toBe(listed.finances!.balance);

    useGameStore.setState({ gameState: issued, selectedPlayerId: playerId });
    file();
    store().listReportForSale(reportId, 200, true, buyer.id);
    const reserved = current();
    expect(reserved.finances!.reportListings[0].targetClubId).toBe(buyer.id);
    const extra = { ...observePlayerLight(createRNG("new-visit"), issued.players[playerId], issued.scout, "trainingGround", known),
      week: 2, season: issued.currentSeason, watchSourceId: "separate-visit" };
    useGameStore.setState({ gameState: { ...reserved, observations: { ...reserved.observations, [extra.id]: extra } }, selectedPlayerId: playerId });
    file(request.id);
    expect(Object.keys(current().reports)).toHaveLength(2);
    expect(current().urgentAssessment?.status).toBe("open");
    expect(current().inbox.some(m => m.title === "Urgent assessment still open" && m.body.includes("rights"))).toBe(true);
  });

  it("retires an older unsupported offer on load and rejects malformed new deadlines", () => {
    const message = { id: "urgent-ua_previous", title: "Urgent Assessment Request", type: "assignment" as const,
      week: 1, season: 1, read: false, actionRequired: true,
      body: "County needs a report on Alex by day 3. Reward: +3 reputation." };
    const restored = migrateSaveState({ ...base, inbox: [message] });
    expect(restored.inbox[0]).toMatchObject({ title: "Archived assessment enquiry", actionRequired: false });
    expect(restored.inbox[0].body).toContain("County needs a report on Alex");
    expect(restored.inbox[0].body).not.toContain("+3");
    const issued = open();
    expect(() => migrateSaveState({ ...issued, urgentAssessment: { ...issued.urgentAssessment, dueWeek: 1 } })).toThrow("invalid urgent assessment");
  });

  it("rejects mismatched authority, old filings, poor quality, secondhand evidence, and rights conflicts", () => {
    const state = open(), request = state.urgentAssessment!;
    const report = { id: "file", playerId, scoutId: state.scout.id, submittedSeason: state.currentSeason,
      submittedWeek: state.currentWeek, qualityScore: 60, evidenceObservationIds: [known[0].id] } as ScoutReport;
    const attempt = (patch: Partial<ScoutReport>, override: Partial<GameState> = {}) => {
      const r = { ...report, ...patch };
      return deliverUrgentAssessment({ ...state, ...override, reports: { file: r } }, request.id, r);
    };
    for (const result of [
      attempt({ qualityScore: 59 }), attempt({ scoutId: "someone-else" }), attempt({ evidenceObservationIds: [] }),
      attempt({ submittedWeek: 1 }), attempt({}, { currentWeek: 4 }), attempt({ intendedClubId: "someone-else" }),
      attempt({}, { scout: { ...state.scout, careerPath: "club", currentClubId: "someone-else" } }),
      attempt({}, { observations: { [known[0].id]: { ...known[0], context: "statsBriefing" } } }),
    ]) {
      expect(result.scout.reputation).toBe(state.scout.reputation);
      expect(result.urgentAssessment?.status).toBe("open");
    }
  });
});
