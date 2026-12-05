import { expect, it } from "vitest";
import type { GameState, Scout, ScoutReport, Observation } from "@/engine/core/types";
import { createWeekSchedule } from "@/engine/core/calendar";
import { initializeFinances } from "@/engine/finance";
import {
  seniorIntroductionRecipients,
  seniorIntroductionQuotes,
  sendSeniorIntroduction,
} from "@/engine/reports/seniorIntroductions";
import { settleSeniorVacancyTrial } from "@/engine/reports/seniorVacancyTrial";
import { settleSeniorIntroductions } from "@/engine/reports/seniorRegistration";
import { selectOpportunityDrivenTransfers } from "@/engine/core/gameLoop";
import { createRNG } from "@/engine/rng";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import {
  applyProspectBackingDecision as decide,
  backingOpenApproaches,
  backingReservePrimaries,
  prospectBackingCases,
  prospectBackingOptions as options,
  settleProspectBacking,
  validProspectBacking,
} from "@/engine/reports/prospectBacking";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";
import { bookBackingVisit } from "@/engine/finance/backingWatchFixtures";
import { backingCircularPayroll } from "@/engine/reports/backingCircularPayroll";
import { assessClubAffordability } from "@/engine/finance/clubEconomics";

const owner = "abstract-a",
  first = "abstract-b",
  alternative = "abstract-c",
  pId = owner + "-8";
function career() {
  const w = buildAbstractCompetitionHarness();
  const scout = {
    id: "owner",
    careerPath: "independent",
    careerTier: 2,
    reputation: 45,
    firstName: "Alex",
    lastName: "Smith",
  } as Scout;
  const finances = initializeFinances(scout, "independent", "normal");
  const reserve = { ...w.players[pId], id: "reserve" };
  w.players[reserve.id] = reserve;
  w.clubs[owner].playerIds.push(reserve.id);
  w.players[pId].attributes.dribbling = 20;
  w.players[pId].attributes.strength = 16;
  w.players[first + "-8"].attributes.dribbling = 8;
  w.players[first + "-8"].attributes.strength = 9;
  for (const id of [first, alternative])
    Object.assign(w.clubs[id], { budget: 20_000_000, scoutingBudget: 90_000, weeklyWageBudget: 2_000_000 });
  finances.seniorScoutingCall = {
    id: "opening",
    kind: "openVacancy",
    position: "LW",
    sourceClubId: owner,
    playerId: pId,
    clubId: first,
    playersAtPosition: [first + "-8"],
    fixtureIds: ["shared-ground"],
    reason: "Cover on the wing",
    opened: { season: 3, week: 1 },
    expires: { season: 3, week: 9 },
  };
  const watch: Observation = {
    id: "watch",
    context: "liveMatch",
    matchId: "shared-ground",
    playerId: pId,
    scoutId: scout.id,
    week: 1,
    season: 3,
    attributeReadings: [],
    flaggedMoments: [],
    notes: [],
  };
  const report: ScoutReport = {
    id: "wing-report",
    playerId: pId,
    scoutId: scout.id,
    submittedSeason: 3,
    submittedWeek: 1,
    conviction: "recommend",
    summary: "Makes time against an isolated defender.",
    evidenceObservationIds: [watch.id],
    estimatedValue: 200_000,
    qualityScore: 70,
    strengths: [],
    weaknesses: [],
    attributeAssessments: [],
  };
  const s = minimalGameState({
    ...w,
    managerProfiles: { ...w.managerProfiles, [alternative]: { ...w.managerProfiles[alternative], preferredFormation: "4-4-2" } },
    scout,
    finances,
    seed: "backing",
    currentSeason: 3,
    currentWeek: 2,
    observations: { watch },
    reports: { [report.id]: report },
    playerMovementHistory: [],
    inbox: [],
    scoutingCases: {},
    reportDeliveries: {},
    contacts: {},
    schedule: createWeekSchedule(2, 3),
    freeAgentPool: {
      agents: [],
      lastRefreshSeason: 3,
      totalReleasedThisSeason: 0,
      totalSignedThisSeason: 0,
      totalRetiredThisSeason: 0,
    },
    fixtures: {
      "shared-ground": {
        id: "shared-ground",
        homeClubId: owner,
        awayClubId: alternative,
        leagueId: w.clubs[owner].leagueId,
        played: true,
        season: 3,
        week: 1,
      },
    },
  });
  const original = seniorIntroductionRecipients(s, pId, report.id).find((r) => r.club.id === first)!;
  const quote = seniorIntroductionQuotes(s, original)[0];
  const sent = sendSeniorIntroduction(s, pId, first, quote.choice, quote.id, report.id);
  const due = {
    ...sent,
    currentWeek: 3,
    schedule: createWeekSchedule(3, 3),
    clubs: { ...sent.clubs, [first]: { ...sent.clubs[first], budget: 0, weeklyWageBudget: 0 } },
  };
  const state = settleSeniorVacancyTrial(due, sent.seniorIntroductions![original.introduction.id]);
  return { state, id: original.introduction.id, report };
}

it("continues only the owner's verified, commercially declined trial, including recordings from before this feature", () => {
  const { state: s, id } = career(),
    intro = s.seniorIntroductions![id];
  expect(s.prospectBacking![id]).toMatchObject({ blocker: "budget", status: "open" });
  const old = {
    ...s,
    prospectBacking: undefined,
    seniorIntroductions: { [id]: { ...intro, vacancyTrial: { ...intro.vacancyTrial!, commercialBlock: undefined } } },
  };
  expect(prospectBackingCases(old).map((c) => c.id)).toEqual([id]);
  expect(prospectBackingCases({ ...old, reportDeliveries: {} })).toEqual([]);
  expect(
    prospectBackingCases({
      ...old,
      seniorIntroductions: { [id]: { ...intro, vacancyTrial: { ...intro.vacancyTrial!, status: "declined" } } },
    }),
  ).toEqual([]);
  const forged = { ...s, seniorIntroductions: {} };
  expect(decide(forged, id, { kind: "close" })).toBe(forged);
  expect(validProspectBacking(s.prospectBacking)).toBe(true);
  for (const change of [
    { status: "investigating" },
    { due: false },
    { status: "revisit" },
    { status: "registered" },
    { referralId: 42 },
  ]) {
    expect(validProspectBacking({ [id]: { ...s.prospectBacking![id], ...change } })).toBe(false);
  }
});

it("keeps a selected client tied to the original case during its reminder and after it becomes due", () => {
  const { state, id, report } = career();
  const clients = [alternative, "abstract-d"].map((clubId) => ({
    clubId, satisfaction: 70, totalReportsDelivered: 1, totalRevenue: 0, tenureWeeks: 4, preferences: [],
    status: "active" as const, lastInteractionWeek: 1, lastInteractionSeason: 3,
  }));
  const reachable = { ...state, finances: { ...state.finances!, clientRelationships: clients } };
  const available = (s: GameState) => seniorIntroductionRecipients(s, pId, report.id).map((row) => row.club.id);
  expect(available(reachable)).toEqual(expect.arrayContaining([alternative, "abstract-d"]));
  const selected = decide(reachable, id, { kind: "chooseClub", clubId: alternative });
  const paused = decide(selected, id, { kind: "revisit", weeks: 1 });
  const reminded = settleProspectBacking({ ...paused, currentWeek: paused.currentWeek + 1 });
  for (const current of [selected, paused, reminded]) {
    expect(available(current)).not.toContain(alternative);
    expect(available(current)).toContain("abstract-d");
  }
  expect(available(decide(reminded, id, { kind: "close" }))).toContain(alternative);
});

function twoBuyers() {
  const { state, id, report } = career();
  const buyer = "abstract-d", club = state.clubs[alternative];
  const opening = { ...state,
    clubs: { ...state.clubs, [alternative]: { ...club, playerIds: club.playerIds.filter(pid => state.players[pid].position !== "LW") } },
    finances: { ...state.finances!, seniorScoutingCall: { ...state.finances!.seniorScoutingCall!,
      id: "incoming-vacancy", clubId: buyer, opened: { season: 3, week: 3 }, nominationId: undefined,
      closed: undefined, playersAtPosition: [buyer + "-8"] } } };
  const primary = seniorIntroductionRecipients(opening, pId, report.id).find(row => row.club.id === buyer)!;
  const firstQuote = seniorIntroductionQuotes(opening, primary)[0];
  const disclosed = sendSeniorIntroduction(opening, pId, buyer, firstQuote.choice, firstQuote.id, report.id);
  const approached = decide(disclosed, id, { kind: "chooseClub", clubId: alternative });
  const option = options(approached, id).find(row => row.clubId === alternative)!;
  const quote = option.quotes[0];
  const filing = { reportId: report.id, clubId: alternative, choice: quote.choice, quoteId: quote.id, acceptUncertainty: true };
  const hold = { kind: "reserve" as const, primaryReferralId: primary.introduction.id, ...filing };
  const held = decide(approached, id, hold);
  expect(held.prospectBacking![id].reserve).toMatchObject({ primaryReferralId: hold.primaryReferralId, clubId: alternative,
    held: { season: 3, week: 3 }, quoteId: quote.id });
  return { disclosed, approached, held, hold, filing, id, primaryId: hold.primaryReferralId, buyer };
}

it("distinguishes a dated ordinary approach from verified registration terms even before the second call", () => {
  const { disclosed, approached, held, id, hold, primaryId } = twoBuyers();
  const c = disclosed.prospectBacking![id], original = disclosed.seniorIntroductions![primaryId];
  expect(c.destination).toBeUndefined();
  expect(backingReservePrimaries(disclosed, c)).toMatchObject([{ id: primaryId, quoted: original.quoted }]);
  const corruptTerms = { ...original.quoted, clauses: original.quoted.clauses.map(clause => ({ ...clause, amount: 7_000_000 })) };
  for (const quoted of [undefined, corruptTerms]) {
    const legacy = { ...disclosed, seniorIntroductions: { ...disclosed.seniorIntroductions,
      [primaryId]: { ...original, quoted: quoted! } } };
    expect(backingOpenApproaches(legacy, c)).toMatchObject([{ id: primaryId, quoted: undefined }]);
    expect(backingReservePrimaries(legacy, c)).toEqual([]);
  }
  const legacy = { ...disclosed, seniorIntroductions: { ...disclosed.seniorIntroductions,
    [primaryId]: { ...original, quoted: undefined!, vacancyTrial: undefined } } };
  const late = { ...legacy, currentWeek: original.expires.week + 1 };
  expect(settleSeniorIntroductions(legacy, late).seniorIntroductions![primaryId].status).toBe("expired");
  expect(backingOpenApproaches({ ...disclosed, reportDeliveries: {} }, c)).toEqual([]);
  expect(backingOpenApproaches({ ...disclosed, seniorIntroductions: { ...disclosed.seniorIntroductions,
    [primaryId]: { ...original, source: { kind: "observation", id: "watch" } } } }, c)).toEqual([]);
  expect(held.finances).toBe(approached.finances);
  expect(held.seniorIntroductions).toBe(approached.seniorIntroductions);
  expect(held.reportDeliveries).toBe(approached.reportDeliveries);
  expect(decide(held, id, hold)).toBe(held);
  const cancelled = decide(held, id, { kind: "cancelReserve" });
  expect(cancelled.prospectBacking![id].reserve).toBeUndefined();
  expect(decide(cancelled, id, hold).prospectBacking![id].history.filter(h => h.kind === "reserve")).toHaveLength(1);
});

it("waits for a real first-club trial refusal and requires fresh owner authority, including after a reload", () => {
  const { held, filing, id, primaryId, buyer } = twoBuyers();
  const reload: GameState = JSON.parse(JSON.stringify(held));
  expect(validProspectBacking(reload.prospectBacking)).toBe(true);
  const manual = { ...filing, kind: "refer" as const };
  expect(decide(reload, id, manual)).toBe(reload);
  const c = reload.prospectBacking![id];
  const forged = { ...reload, prospectBacking: { ...reload.prospectBacking, [id]: { ...c,
    reserve: { ...c.reserve!, ready: c.reserve!.held } } } };
  expect(sendSeniorIntroduction(forged, pId, alternative, filing.choice, filing.quoteId, filing.reportId, id, true)).toBe(forged);
  const weekFour = { ...reload, currentWeek: 4, schedule: createWeekSchedule(4, 3),
    clubs: { ...reload.clubs, [buyer]: { ...reload.clubs[buyer], budget: 0, weeklyWageBudget: 0 } } };
  const refused = settleSeniorIntroductions(reload, weekFour);
  expect(refused.seniorIntroductions![primaryId]).toMatchObject({ status: "declined", resolved: { season: 3, week: 4 } });
  const locked = { ...refused, schedule: { ...refused.schedule, completed: true } };
  expect(settleProspectBacking(locked)).toBe(locked);
  const reminder = settleProspectBacking(refused);
  expect(reminder.prospectBacking![id].reserve?.ready).toEqual({ season: 3, week: 4 });
  expect(reminder.finances).toBe(refused.finances);
  expect(reminder.reportDeliveries).toBe(refused.reportDeliveries);
  expect(reminder.inbox.filter(m => m.relatedId === id && m.body.includes("current terms"))).toHaveLength(1);
  expect(settleProspectBacking(reminder)).toBe(reminder);
  const later = { ...reminder, currentWeek: 5, schedule: createWeekSchedule(5, 3) };
  expect(settleProspectBacking(later)).toBe(later);
  expect(decide(reminder, id, manual)).toBe(reminder);
  const current = options(reminder, id).find(row => row.clubId === alternative)!.quotes[0];
  const fresh = { ...manual, quoteId: current.id };
  expect(decide(reminder, id, { ...fresh, acceptUncertainty: false })).toBe(reminder);
  const confirmed = decide(reminder, id, fresh);
  expect(confirmed.prospectBacking![id].status).toBe("referred");
  expect(confirmed.prospectBacking![id].reserve).toBeUndefined();
  expect(confirmed.finances).toBe(reminder.finances);
  expect(confirmed.seniorIntroductions![primaryId].status).toBe("declined");
  expect(decide(confirmed, id, fresh)).toBe(confirmed);

  const noRights = { ...refused, reports: {} };
  expect(settleProspectBacking(noRights).prospectBacking![id].reserve).toBeUndefined();
  const expired = settleProspectBacking({ ...refused, currentWeek: c.expires.week + 1 });
  expect(expired.prospectBacking![id]).toMatchObject({ status: "expired", reserve: undefined });
  const movement = resolvePlayerMovements(getLifecycleWorld(weekFour), [{ playerId: pId, fromClubId: owner,
    toClubId: alternative, type: "permanentTransfer", fee: 0 }], 4, 3, 38);
  expect(movement.rejected).toEqual([]);
  const registeredElsewhere = settleProspectBacking(withLifecycleWorld(refused, movement.state));
  expect(registeredElsewhere.prospectBacking![id]).toMatchObject({ status: "closed", reserve: undefined });
  expect(registeredElsewhere.reportDeliveries).toBe(refused.reportDeliveries);
});

it("a paid public office can ask for witnessed football; replay, cash, selection and the general profile respect that decision", () => {
  const { state: s, id, report } = career();
  const offer = options(s, id).find((o) => o.clubId === alternative)!;
  expect(offer).toMatchObject({ fee: 15, reportId: report.id, requiresRoleEvidence: true });
  const a = decide(s, id, { kind: "chooseClub", clubId: alternative });
  expect(a.finances!.balance).toBe(s.finances!.balance - 15);
  expect(decide(a, id, { kind: "chooseClub", clubId: alternative })).toBe(a);
  expect(seniorIntroductionRecipients(a, pId, report.id).some((r) => r.club.id === alternative)).toBe(false);
  const narrowed = options(a, id).find((o) => o.clubId === alternative)!;
  const quote = narrowed.quotes[0],
    decision = {
      kind: "refer",
      clubId: alternative,
      reportId: report.id,
      choice: quote.choice,
      quoteId: quote.id,
      acceptUncertainty: true,
    } as const;
  expect(decide(a, id, decision)).toBe(a);
  const watch: Observation = { ...a.observations.watch, id: "follow-up", week: 3, watchSourceId: "new-watch" };
  const withWatch = {
    ...a,
    observations: { ...a.observations, [watch.id]: watch },
    followUpQuestions: {
      [pId]: {
        question: narrowed.question,
        opened: { week: 3, season: 3 },
        latest: {
          week: 3,
          season: 3,
          sourceId: "new-watch",
          evidenceId: watch.id,
          observer: "Alex Smith",
          place: "league",
          detail: "Beat a covering defender.",
        },
      },
    },
  };
  const sent = decide(withWatch, id, decision);
  expect(sent.prospectBacking![id].status).toBe("referred");
  const missingDebit = { ...withWatch, finances: { ...withWatch.finances!, transactions: [] } };
  expect(decide(missingDebit, id, decision)).toBe(missingDebit);
  expect(sent.prospectBacking![id].history.at(-2)?.sourceId).toBe(watch.id);
  expect(sent.seniorIntroductions![id]).toEqual(s.seniorIntroductions![id]);
  expect(decide(sent, id, decision)).toBe(sent);
  expect(sent.finances!.balance).toBe(a.finances!.balance);
  expect(validProspectBacking(JSON.parse(JSON.stringify(sent.prospectBacking)))).toBe(true);
});

it("pays the second quote once only after world transfer selection and registration, retaining the original refusal", () => {
  const { state: s, id, report } = career();
  const club = s.clubs[alternative];
  const urgent = {
    ...s,
    clubs: {
      ...s.clubs,
      [alternative]: { ...club, playerIds: club.playerIds.filter((p) => s.players[p].position !== "LW") },
    },
  };
  const selected = decide(urgent, id, { kind: "chooseClub", clubId: alternative });
  const quote = options(selected, id).find((o) => o.clubId === alternative)!.quotes[0];
  const sent = sendSeniorIntroduction(selected, pId, alternative, quote.choice, quote.id, report.id, id, true);
  expect(sent.prospectBacking![id].status).toBe("referred");
  const following = settleProspectBacking({ ...sent, currentWeek: 4 });
  expect(following.prospectBacking![id].status).toBe("referred");
  const offer = Array.from(
    { length: 100 },
    (_, i) => selectOpportunityDrivenTransfers(following, createRNG("second-" + i))[0],
  ).find((v) => v?.playerId === pId && v.toClubId === alternative);
  expect(offer).toBeDefined();
  expect(offer!.backingReferralId).toBe(following.prospectBacking![id].referralId);
  const moved = resolvePlayerMovements(getLifecycleWorld(following), [{ ...offer!, type: "permanentTransfer" }], 4, 3, 38);
  expect(moved.rejected).toEqual([]);
  const paid = settleProspectBacking(settleSeniorIntroductions(following, withLifecycleWorld(following, moved.state)));
  const agreement = paid.finances!.agencyPlacementAgreements![0];
  expect(paid.prospectBacking![id]).toMatchObject({
    status: "registered",
    referralId: agreement.sourceId,
    movementId: agreement.movementId,
  });
  expect(paid.seniorIntroductions![id]).toEqual(s.seniorIntroductions![id]);
  expect(agreement.clubId).toBe(alternative);
  expect(paid.finances!.balance).toBeGreaterThan(following.finances!.balance);
  expect(settleProspectBacking(settleSeniorIntroductions(following, paid)).finances).toBe(paid.finances);
});

it("an urgent empty role hears a candid report, can decline the actual wages, and posts no placement fee", () => {
  const { state: s, id, report } = career();
  const club = s.clubs[alternative];
  const urgent = {
    ...s,
    clubs: {
      ...s.clubs,
      [alternative]: { ...club, playerIds: club.playerIds.filter((p) => s.players[p].position !== "LW") },
    },
  };
  const a = decide(urgent, id, { kind: "chooseClub", clubId: alternative });
  const offer = options(a, id).find((o) => o.clubId === alternative)!;
  expect(offer.requiresRoleEvidence).toBe(false);
  const q = offer.quotes[0],
    decision = { kind: "refer", clubId: alternative, reportId: report.id, choice: q.choice, quoteId: q.id } as const;
  expect(decide(a, id, decision)).toBe(a);
  const sent = decide(a, id, { ...decision, acceptUncertainty: true });
  expect(sent.prospectBacking![id].history.at(-1)?.text).toMatch(/untested/);
  const due = settleProspectBacking({
    ...sent,
    currentWeek: 4,
    clubs: { ...sent.clubs, [alternative]: { ...sent.clubs[alternative], budget: 0 } },
  });
  expect(due.prospectBacking![id].status).toBe("closed");
  expect(due.seniorIntroductions![due.prospectBacking![id].referralId!].status).toBe("declined");
  expect(due.finances!.balance).toBe(a.finances!.balance);
  expect(settleProspectBacking(due)).toBe(due);
});

it("persists one timed reminder and an independent later move even after walking away", () => {
  const { state: s, id } = career();
  const paused = decide(s, id, { kind: "revisit", weeks: 2 });
  expect(paused.prospectBacking![id].due).toEqual({ season: 3, week: 5 });
  expect(settleProspectBacking({ ...paused, currentWeek: 4 }).prospectBacking![id].status).toBe("revisit");
  const due = settleProspectBacking({ ...paused, currentWeek: 5 });
  expect(due.prospectBacking![id].status).toBe("open");
  expect(settleProspectBacking(due)).toBe(due);
  const closed = decide(due, id, { kind: "close" });
  const moved = settleProspectBacking({
    ...closed,
    currentWeek: 6,
    playerMovementHistory: [
      {
        id: "public-sale",
        type: "permanentTransfer",
        week: 6,
        season: 3,
        playerId: pId,
        fromClubId: owner,
        toClubId: "abstract-d",
      },
    ],
  });
  expect(moved.prospectBacking![id]).toMatchObject({ status: "closed", movementId: "public-sale" });
  expect(moved.finances!.agencyPlacementAgreements ?? []).toEqual([]);
  expect(settleProspectBacking(moved)).toBe(moved);
  expect(prospectBackingCases({ ...moved, scout: { ...moved.scout, careerPath: "club" } }).map((c) => c.id)).toContain(id);
});

it("opens a domestic advertised shortage from an existing report, with a real dated reply before the owner gives up a fixture", () => {
  const { state, id, report } = career();
  const clubId = "abstract-d";
  const stateWithFunds = { ...state, clubs: { ...state.clubs, [clubId]: {
    ...state.clubs[clubId], budget: 2_500_000, weeklyWageBudget: 1_000_000,
  } } };
  const publicOffer = options(stateWithFunds,id).find(o => o.clubId === clubId)!;
  expect(publicOffer.contact).toContain("recruitment circular");
  expect(publicOffer).toMatchObject({ requiresRoleEvidence: false, market: { signal: "withinRange", feeCeiling: 2_000_000 } });
  expect(publicOffer.market.reply).toBeUndefined();
  expect(seniorIntroductionRecipients(stateWithFunds, pId, report.id).some(o => o.club.id === clubId)).toBe(false);
  const known = { ...stateWithFunds, finances: { ...stateWithFunds.finances!, clientRelationships: [{
    clubId, satisfaction: 70, totalReportsDelivered: 1, totalRevenue: 0, tenureWeeks: 4, preferences: [],
    status: "active" as const, lastInteractionWeek: 1, lastInteractionSeason: 3,
  }] } };
  const warm = options(known,id).find(o => o.clubId === clubId)!;
  expect(warm.contact).toContain("Agency client");
  expect(warm.contact).toContain("recruitment circular");
  expect(warm).toMatchObject({fee: 0, requiresRoleEvidence: false});
  const differentAbility = { ...stateWithFunds, players: { ...stateWithFunds.players, [pId]: {
    ...stateWithFunds.players[pId], currentAbility: 190, potentialAbility: 200, marketValue: 60_000_000,
  } } };
  expect(options(differentAbility,id).find(o => o.clubId === clubId)?.market).toEqual(publicOffer.market);
  const approached = decide(stateWithFunds,id,{ kind: "chooseClub", clubId, reportId: report.id });
  const after = options(approached,id).find(o => o.clubId === clubId)!;
  expect(after.market.reply).toMatchObject({ status: "invite", date: { week: 3, season: 3 } });
  expect(approached.schedule).toBe(stateWithFunds.schedule);
  const quote = after.quotes[0];
  const referred = decide(approached,id,{ kind: "refer", clubId, reportId: report.id,
    choice: quote.choice, quoteId: quote.id, acceptUncertainty: true });
  expect(referred.prospectBacking![id].status).toBe("referred");
  expect(referred.finances!.balance).toBe(stateWithFunds.finances!.balance - publicOffer.fee);
  expect(referred.finances!.agencyPlacementAgreements ?? []).toEqual([]);
  expect(validProspectBacking(JSON.parse(JSON.stringify(referred.prospectBacking)))).toBe(true);
  const badFormation = { ...stateWithFunds, managerProfiles: { ...stateWithFunds.managerProfiles,
    [clubId]: { ...stateWithFunds.managerProfiles[clubId], preferredFormation: "4-4-2" } } };
  expect(options(badFormation,id).find(o => o.clubId === clubId)).toBeUndefined();
});

it("publishes broad payroll capacity from the circular, including live obligations, before a call costs anything", () => {
  const { state, id, report } = career();
  const clubId = "abstract-d";
  const club = state.clubs[clubId];
  const wages = assessClubAffordability({ club, players: state.players }).currentWeeklyCommitment;
  const obligation = { id: "loan-wages", playerId: clubId + "-8", type: "loanWageContribution" as const, status: "active" as const,
    weeklyAmount: 700, createdSeason: 3, createdWeek: 1 };
  function circular(room: number, estimate?: number) {
    const s = { ...state, clubs: { ...state.clubs, [clubId]: { ...club, budget: 2_500_000,
      weeklyWageBudget: wages + obligation.weeklyAmount + room, financialObligations: [obligation] } },
      reports: { ...state.reports, [report.id]: { ...report, estimatedWeeklyWage: estimate } } };
    const destinations = options(s, id);
    return backingCircularPayroll(s, destinations)[clubId];
  }
  expect(circular(-50, 250)).toMatchObject({ lower: 0, upperExclusive: 1, comparison: "noRoom" });
  expect(circular(0)).toEqual({ date: { season: 3, week: 3 }, lower: 0, upperExclusive: 1,
    estimate: undefined, comparison: "noRoom" });
  expect(circular(1, 499)).toMatchObject({ lower: 1, upperExclusive: 500, comparison: "uncertain" });
  expect(circular(499, 500)).toMatchObject({ lower: 1, upperExclusive: 500, comparison: "above" });
  expect(circular(500, 500)).toMatchObject({ lower: 500, upperExclusive: 2_000, comparison: "covered" });
  expect(circular(1_999, 2_000)).toMatchObject({ lower: 500, upperExclusive: 2_000, comparison: "above" });
  expect(circular(2_000)).toMatchObject({ lower: 2_000, upperExclusive: 5_000, comparison: "unknown" });
  expect(circular(250_000, 300_000)).toMatchObject({ lower: 250_000, upperExclusive: undefined, comparison: "uncertain" });
  expect(state.prospectBacking![id].history.some(h => h.kind === "approach")).toBe(false);
});

it("keeps private offices, player expectations and historical answers out of live circular estimates", () => {
  const { state, id, report } = career();
  const clubId = "abstract-d", baseClub = state.clubs[clubId];
  const s = { ...state, clubs: { ...state.clubs, [clubId]: { ...baseClub, weeklyWageBudget: undefined } } };
  const optionsBefore = options(s,id);
  const publicOption = optionsBefore.find(o => o.clubId === clubId)!;
  expect(publicOption.advertisedPosition).toBe(publicOption.position);
  const published = backingCircularPayroll(s, optionsBefore)[clubId];
  const actualRoom = assessClubAffordability({club:s.clubs[clubId],players:s.players}).remainingWeeklyHeadroom;
  expect(published.lower).toBeLessThanOrEqual(Math.max(0,actualRoom));
  if (published.upperExclusive !== undefined) expect(published.upperExclusive).toBeGreaterThan(actualRoom);
  expect(published.estimate).toBeUndefined();
  const privateState = { ...s, leagues: {} };
  expect(options(privateState,id).some(o => o.clubId === alternative)).toBe(true);
  expect(backingCircularPayroll(privateState, options(privateState,id))).toEqual({});
  const player = { ...s.players[pId], wage: 987_654, currentAbility: 200, potentialAbility: 200 };
  const hidden = { ...s, players: { ...s.players, [pId]: player } };
  expect(backingCircularPayroll(hidden, options(hidden,id))[clubId]).toEqual(published);
  const called = JSON.parse(JSON.stringify(decide(s,id,{kind:"chooseClub",clubId,reportId:report.id}))) as GameState;
  const after = options(called,id);
  expect(after.find(o => o.clubId === clubId)?.market.reply?.date).toEqual({ season: 3, week: 3 });
  expect(backingCircularPayroll(called,after)[clubId]).toBeUndefined();
});

it("preserves an office's dated wage refusal through reload, case closure and a later improvement in club cash", () => {
  const { state, id, report } = career();
  const constrained = { ...state, clubs: { ...state.clubs, [alternative]: {
    ...state.clubs[alternative], budget: 1_000_000, weeklyWageBudget: 1,
  } } };
  const called = decide(constrained,id,{ kind: "chooseClub", clubId: alternative });
  const restored: GameState = JSON.parse(JSON.stringify(called));
  const option = options(restored,id).find(o => o.clubId === alternative)!;
  expect(option.market.reply).toMatchObject({ status: "decline", date: { season: 3, week: 3 } });
  expect(option.market.reply?.detail).toContain("weekly wages");
  expect(option.quotes).toEqual([]);
  expect(decide(restored,id,{ kind: "chooseClub", clubId: alternative })).toBe(restored);
  expect(bookBackingVisit(restored,id,"unknown","owner", {
    teamSheet: () => { throw new Error("refused"); }, dateGrounds: () => { throw new Error("refused"); },
  })).toBe(restored);
  const other = options(restored,id).find(o => o.clubId === "abstract-d");
  expect(other?.restriction).toContain("week’s call");
  const closed = decide(restored,id,{ kind: "close" });
  const client = { clubId: alternative, satisfaction: 70, totalReportsDelivered: 1, totalRevenue: 0, tenureWeeks: 4,
    preferences: [], status: "active" as const, lastInteractionWeek: 1, lastInteractionSeason: 3 };
  const funded = { ...closed, clubs: state.clubs, finances: { ...closed.finances!, clientRelationships: [client] } };
  expect(seniorIntroductionRecipients(funded, pId, report.id).some(o => o.club.id === alternative)).toBe(false);
  expect(funded.finances.balance).toBe(state.finances!.balance - 15);
  const later = { ...funded, currentWeek: restored.prospectBacking![id].expires.week + 1 };
  expect(seniorIntroductionRecipients(later, pId, report.id).some(o => o.club.id === alternative)).toBe(true);
  const c = restored.prospectBacking![id];
  expect(validProspectBacking({ [id]: { ...c, history: [{ ...c.history[0], reply: { status: "offered", detail: "test" } }] } })).toBe(false);
});
