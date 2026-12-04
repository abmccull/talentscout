import { fileRoleReturn } from "./returnReceiptHarness";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { accountedScoutingWeek } from "@/engine/core/weeklyScoutingWork";
import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import type { GameState, Observation, ScoutReport } from "@/engine/core/types";
import { academyTrialAlternatives } from "@/engine/finance/academyTrialNominations";
import { deriveRecruitmentOpportunities } from "@/engine/recruitment/recruitmentOpportunities";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import {
  getGoalkeeperMandate,
  resolveGoalkeeperMandateChoice,
  getMandateChoiceRestriction,
} from "@/engine/finance/goalkeeperMandate";
import { settleGoalkeeperMandateWeek } from "@/engine/finance/goalkeeperMandateWeek";
import { getMandateCashEvents } from "@/engine/finance/goalkeeperMandateCash";
import { getReportMarketAudience } from "@/engine/reports/reportAudience";
import { clientFieldworkOffers } from "@/engine/finance/clientFieldwork";
import { useGameStore } from "@/stores/gameStore";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

let initial: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Morgan",
    scoutLastName: "Hope",
    scoutAge: 30,
    specialization: "youth",
    startingCountry: "england",
    selectedCountries: ["england"],
    difficulty: "normal",
    worldSeed: "opening-room-check",
    openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  initial = useGameStore.getState().gameState!;
});
function finish(s: GameState) {
  return settleGoalkeeperMandateWeek(s, {
    ...s,
    currentWeek: s.currentWeek + 1,
    schedule: createWeekSchedule(s.currentWeek + 1, s.currentSeason),
  });
}
function twoPaidVisits() {
  let s = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  for (const week of [2, 4]) {
    while (s.currentWeek < week) s = finish(s);
    const visit = getGoalkeeperMandate(s)!.visits.find((v) => v.week === week && v.funded)!;
    s = resolveGoalkeeperMandateChoice(s, { kind: "book", visitId: visit.id, cover: "associate" });
    s = finish(s);
  }
  return s;
}

it("uses the scout's evidenced alternative in the only academy trial without billing for unworked visits", () => {
  const accepted = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  const mandate = getGoalkeeperMandate(accepted)!;
  const original = accepted.unsignedYouth[mandate.keeper.youthId];
  const playerId = "independent-goalkeeper", youthId = "unsigned-independent-goalkeeper";
  const alternative = { ...original, id: youthId, discoveredBy: [accepted.scout.id],
    player: { ...original.player, id: playerId, firstName: "Ellis", lastName: "Banks" } };
  const observation: Observation = { id: "earlier-watch", watchSourceId: "school-cup", season: 1, week: 1,
    context: "schoolMatch", scoutId: accepted.scout.id, playerId, attributeReadings: [], notes: [],
    flaggedMoments: [{ phase: 1, description: "Claimed the cross under pressure.", positive: true, attribute: "composure" }] };
  const filed = { id: "independent-report", scoutId: accepted.scout.id, playerId, submittedWeek: 1, submittedSeason: 1,
    evidenceObservationIds: [observation.id], recommendedAction: "inviteForTrial", conviction: "recommend",
    summary: "Claimed the cross under pressure." } as ScoutReport;
  const state = { ...accepted, unsignedYouth: { ...accepted.unsignedYouth, [youthId]: alternative },
    reports: { [filed.id]: filed }, observations: { [observation.id]: observation } };
  const nominate = { kind: "nominate", reportId: filed.id } as const;
  expect(academyTrialAlternatives(state, mandate).map(row => row.reportId)).toEqual([filed.id]);
  // The earlier report now fills a real vacancy without occupying a new diary slot.
  const later = { ...state, currentWeek: 3, schedule: createWeekSchedule(3, state.currentSeason) };

  const watched = fileRoleReturn(later, playerId, mandate.keeper.position ?? "GK", "independent-return");
  const returned = resolveGoalkeeperMandateChoice(watched, nominate);
  const receipt = returned.placementFollowThrough?.recommendations?.[mandate.id]?.returnEvidence;
  expect(receipt).toMatchObject({ nominee: { id: playerId }, after: { id: playerId },
    evidence: [{ playerId, playerName: "Ellis Banks", sourceId: "independent-return" }] });
  expect(getGoalkeeperMandate(returned)!.visits.filter(v => v.purpose === "trial").map(v => v.playerId)).toEqual([playerId]);
  expect(resolveGoalkeeperMandateChoice(returned, nominate)).toBe(returned);
  expect(migrateSaveState(JSON.parse(JSON.stringify(returned))).placementFollowThrough?.recommendations?.[mandate.id]?.returnEvidence).toEqual(receipt);

  const nominated = resolveGoalkeeperMandateChoice(later, nominate);
  expect(accountedScoutingWeek(later, 0)).toBe(false);
  expect(accountedScoutingWeek(nominated, 0)).toBe(true);
  expect(resolveGoalkeeperMandateChoice(nominated, nominate)).toBe(nominated);
  expect(accountedScoutingWeek({ ...nominated, currentWeek: 4 }, 0)).toBe(false);
  expect(accountedScoutingWeek({ ...nominated, currentSeason: state.currentSeason + 1 }, 0)).toBe(false);
  let next = resolveGoalkeeperMandateChoice(state, nominate);
  const decision = getGoalkeeperMandate(next)!;
  const trial = decision.visits.filter(item => item.purpose === "trial");
  expect(trial).toHaveLength(1);
  expect(trial[0].playerId).toBe(playerId);
  expect(trial[0].roster[0]).toBe(playerId);
  expect(trial[0].roster).not.toContain(mandate.keeper.playerId);
  expect(decision.advice?.alternative?.observationIds).toEqual([observation.id]);
  expect(resolveGoalkeeperMandateChoice(next, nominate)).toBe(next);
  expect(next.finances!.balance).toBe(state.finances!.balance);
  expect(getMandateCashEvents(next).some(item => item.amount === mandate.assessmentFee)).toBe(false);
  expect(Object.values(next.reportDeliveries).some(row => row.channel === "academyTrialNomination" && row.reportId === filed.id)).toBe(true);
  expect(deriveRecruitmentOpportunities(next).some(row => row.reportId === filed.id)).toBe(false);
  while (next.currentWeek < trial[0].week) next = finish(next);
  next = resolveGoalkeeperMandateChoice(next, { kind: "book", visitId: trial[0].id, cover: "owner" });
  expect(next.schedule.activities[5]).toMatchObject({ targetId: playerId, description: expect.stringContaining("Ellis Banks") });
  const beforeTrial = { ...next, completedInteractiveSessions: [getInteractiveActivityCompletionKey(next.schedule.activities[5]!, 5)] };
  expect(getGoalkeeperMandate(beforeTrial)!.visits.find(v => v.id === trial[0].id)?.footballVerdict).toBeUndefined();
  const afterTrial = finish(beforeTrial);
  const assessment = getGoalkeeperMandate(afterTrial)!.visits.find(v => v.id === trial[0].id)!.footballVerdict!;
  expect(assessment.detail).toMatch(/coaching exercise, Ellis/);
  expect(afterTrial.inbox.filter(message => message.id === trial[0].id + "/coaches")).toHaveLength(1);
  expect(settleGoalkeeperMandateWeek(beforeTrial, afterTrial).inbox).toEqual(afterTrial.inbox);
  expect(afterTrial.unsignedYouth[youthId].placed).toBeFalsy();
  expect(next.finances!.transactions.some(tx => tx.referenceId === mandate.id + "/assessment")).toBe(false);
  const blocked = [
    { ...state, observations: {} },
    { ...state, reports: { [filed.id]: { ...filed, intendedClubId: "another-academy" } } },
    { ...state, reports: { [filed.id]: { ...filed, recommendedAction: "pass" as const } } },
    { ...state, unsignedYouth: { ...state.unsignedYouth, [youthId]: { ...alternative, placed: true } } },
    { ...state, currentWeek: mandate.deadlineWeek + 1 },
    ...(["pending", "rejected"] as const).map(clubResponse => ({ ...state, placementReports: {
      prior: { id: "prior", unsignedYouthId: youthId, targetClubId: mandate.clubId, clubResponse,
        scoutId: accepted.scout.id, conviction: filed.conviction, qualityScore: 60,
        week: accepted.currentWeek, season: accepted.currentSeason,
        reportId: clubResponse === "pending" ? "another-report" : filed.id },
    } satisfies GameState["placementReports"] })),
  ];
  for (const invalid of blocked) expect(resolveGoalkeeperMandateChoice(invalid, nominate)).toBe(invalid);
});
it("reserves one owner's Saturday, independent of the club's decision, and restores it on cancellation", () => {
  const m = getGoalkeeperMandate(initial)!;
  const first = m.visits.filter((v) => v.week === 2);
  expect(first.map((v) => v.role)).toEqual(["keeper", "winger"]);
  for (const visit of first) expect(visit.roster).toContain(visit.playerId);
  expect(first[0].roster).not.toContain(first[1].playerId);
  expect(first[0].ground.groundId).not.toBe(first[1].ground.groundId);
  let s = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  expect(s.finances!.balance).toBe(initial.finances!.balance);
  const client = initial.clubs[m.clubId];
  expect(client.budget - s.clubs[client.id].budget).toBe(90 + m.assessmentFee);
  const impecunious = {
    ...initial,
    clubs: { ...initial.clubs, [client.id]: { ...client, budget: 0, scoutingBudget: 999 } },
  };
  expect(resolveGoalkeeperMandateChoice(impecunious, { kind: "accept" })).toBe(impecunious);
  s = resolveGoalkeeperMandateChoice(s, { kind: "book", visitId: first[1].id, cover: "owner" });
  expect(getMandateChoiceRestriction(s, { kind: "book", visitId: first[0].id, cover: "owner" })).toMatch(/same time/);
  s = finish(s);
  expect(s.schedule.activities[5]?.targetId).toBe(m.winger.playerId);
  expect(Object.keys(s.observations)).toEqual(Object.keys(initial.observations));
  s = resolveGoalkeeperMandateChoice(s, { kind: "cancel", visitId: first[1].id });
  expect(s.schedule.activities[5]).toBeNull();
  const declined = resolveGoalkeeperMandateChoice(initial, { kind: "decline" });
  expect(
    getMandateChoiceRestriction(declined, { kind: "book", visitId: first[1].id, cover: "owner" }),
  ).toBeUndefined();
  expect(getMandateChoiceRestriction(declined, { kind: "book", visitId: first[0].id, cover: "owner" })).toMatch(
    /Accept/,
  );
});
it("earns and posts a two-source fee once, with dated costs, an actionable callback and no forged owner reading", () => {
  const accepted = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  expect(getMandateChoiceRestriction(accepted, { kind: "advise", verdict: "pass" })).toMatch(/two dated/);
  const covered = twoPaidVisits(),
    m = getGoalkeeperMandate(covered)!;
  expect(m.visits.filter((v) => v.status === "attended" && v.evidenceId)).toHaveLength(2);
  expect(covered.finances!.staffWorkProducts.filter((p) => p.fixtureVisit)).toHaveLength(2);
  expect(Object.keys(covered.observations)).toEqual(Object.keys(initial.observations));
  let s = resolveGoalkeeperMandateChoice(covered, { kind: "advise", verdict: "pass" });
  expect(accountedScoutingWeek(covered, 0)).toBe(false);
  expect(accountedScoutingWeek(s, 0)).toBe(true);
  expect(resolveGoalkeeperMandateChoice(s, { kind: "advise", verdict: "pass" })).toBe(s);
  expect(accountedScoutingWeek({ ...s, currentSeason: s.currentSeason + 1 }, 0)).toBe(false);
  expect(getMandateCashEvents(s)).toContainEqual(
    expect.objectContaining({ date: { season: 1, week: 8 }, amount: m.assessmentFee }),
  );
  expect(clientFieldworkOffers(s).some((o) => o.id === m.id + "/callback")).toBe(true);
  while (s.currentWeek < 7) s = finish(s);
  const paid = finish(s);
  expect(accountedScoutingWeek(paid, 0)).toBe(false);
  expect(paid.finances!.balance - s.finances!.balance).toBe(m.assessmentFee);
  expect(settleGoalkeeperMandateWeek(s, paid).finances!.balance).toBe(paid.finances!.balance);
  const rows = paid.finances!.transactions.filter((t) => t.referenceId?.startsWith(m.id));
  expect(rows.filter((t) => t.referenceId?.endsWith("/trip")).map((t) => t.amount)).toEqual([-45, -45]);
  expect(rows.filter((t) => t.referenceId?.endsWith("/expenses-received")).map((t) => t.amount)).toEqual([45, 45]);
  const trial = resolveGoalkeeperMandateChoice(covered, { kind: "advise", verdict: "recommend" });
  expect(getGoalkeeperMandate(trial)!.visits.find((v) => v.purpose === "trial")).toMatchObject({
    week: 8,
    playerId: m.keeper.playerId,
  });
});
it("enforces first call for goalkeepers and closes a live vacancy when an internal keeper reaches the first team", () => {
  let s = resolveGoalkeeperMandateChoice(initial, { kind: "accept" }),
    m = getGoalkeeperMandate(s)!;
  const other = Object.keys(s.clubs).find((id) => id !== m.clubId)!;
  const keeper = { id: "report", playerId: m.keeper.playerId } as ScoutReport;
  expect(getReportMarketAudience(s, keeper, other, false).restriction).toBeTruthy();
  expect(
    getReportMarketAudience(s, { ...keeper, playerId: m.winger.playerId }, other, false).restriction,
  ).toBeFalsy();
  const club = s.clubs[m.clubId],
    person = s.unsignedYouth[m.keeper.youthId].player;
  const promoted = { ...person, id: "promoted-academy-goalkeeper", clubId: club.id };
  m = { ...m, academyKeeperIds: [...m.academyKeeperIds, promoted.id] };
  s = {
    ...s,
    finances: { ...s.finances!, goalkeeperMandate: m },
    players: { ...s.players, [promoted.id]: promoted },
  };
  const moved = {
    ...s,
    currentWeek: 2,
    schedule: createWeekSchedule(2, 1),
    clubs: { ...s.clubs, [club.id]: { ...club, playerIds: [...club.playerIds, promoted.id] } },
  };
  const resolved = settleGoalkeeperMandateWeek(s, moved);
  expect(getGoalkeeperMandate(resolved)).toMatchObject({
    status: "closed",
    vacancy: "filled",
    outcome: expect.stringContaining("promoted"),
  });
  expect(getReportMarketAudience(resolved, keeper, other, false).restriction).toBeFalsy();
});
it("retires a finished instruction into history when a real domestic keeper sale opens another", () => {
  const old = getGoalkeeperMandate(initial)!,
    club = initial.clubs[old.clubId];
  const before = {
    ...initial,
    currentWeek: 18,
    schedule: createWeekSchedule(18, 1),
    finances: { ...initial.finances!, goalkeeperMandate: { ...old, status: "closed" as const } },
  };
  const after = {
    ...before,
    currentWeek: 19,
    schedule: createWeekSchedule(19, 1),
    clubs: {
      ...before.clubs,
      [club.id]: { ...club, playerIds: club.playerIds.filter((id) => id !== old.incumbent!.playerId) },
    },
    playerMovementHistory: [
      {
        id: "sale",
        type: "permanentTransfer" as const,
        season: 1,
        week: 18,
        playerId: old.incumbent!.playerId,
        fromClubId: club.id,
        toClubId: "other",
      },
    ],
  };
  const next = settleGoalkeeperMandateWeek(before, after);
  expect(settleGoalkeeperMandateWeek(before, next)).toEqual(next);
  expect(next.finances!.goalkeeperMandateHistory?.at(-1)?.id).toBe(old.id);
  expect(next.finances!.goalkeeperMandate).toMatchObject({
    openingWeek: 19,
    deadlineWeek: 25,
    closingWeek: 30,
    vacancy: "departed",
  });
  const seasonEnd = getSeasonLength(initial.fixtures,1)-1;
  const lateBefore = { ...before, currentWeek: seasonEnd };
  const late = settleGoalkeeperMandateWeek(lateBefore, {
    ...after,
    currentWeek: seasonEnd + 1,
    playerMovementHistory: after.playerMovementHistory.map((e) => ({ ...e, week: seasonEnd })),
  });
  expect(late.finances!.pendingGoalkeeperVacancy?.movementId).toBe("sale");
  const nextSeason = settleGoalkeeperMandateWeek(late, {
    ...late,
    currentSeason: 2,
    currentWeek: 1,
    schedule: createWeekSchedule(1, 2),
  });
  expect(nextSeason.finances!.goalkeeperMandate).toMatchObject({ openingWeek: 1, season: 2, vacancy: "departed" });
  expect(nextSeason.finances!.pendingGoalkeeperVacancy).toBeUndefined();
});

it("remembers a striker sale during a live instruction and scopes the later first call and club response to strikers", () => {
  const opening = getGoalkeeperMandate(initial)!;
  const club = initial.clubs[opening.clubId];
  const sold = club.playerIds.map(id => initial.players[id]).find(p => p?.position === "ST")!;
  const before = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  let state = settleGoalkeeperMandateWeek(before, { ...before, currentWeek: 2, schedule: createWeekSchedule(2, 1),
    clubs: { ...before.clubs, [club.id]: { ...before.clubs[club.id], playerIds: club.playerIds.filter(id => id !== sold.id) } },
    playerMovementHistory: [{ id: "striker-sale", type: "permanentTransfer", season: 1, week: 1,
      playerId: sold.id, fromClubId: club.id, toClubId: "destination" }] });
  expect(getGoalkeeperMandate(state)?.id).toBe(opening.id);
  expect(state.finances?.pendingMandateVacancies).toEqual([expect.objectContaining({ movementId: "striker-sale", position: "ST" })]);
  while (state.currentWeek < opening.closingWeek + 4) state = finish(state);
  const replacement = getGoalkeeperMandate(state)!;
  expect(replacement).toMatchObject({ clubId: club.id, incumbent: { playerId: sold.id }, vacancy: "departed", keeper: { position: "ST" } });
  state = resolveGoalkeeperMandateChoice(state, { kind: "accept" });
  const other = Object.keys(state.clubs).find(id => id !== club.id)!;
  const target = { id: "report", playerId: replacement.keeper.playerId } as ScoutReport;
  expect(getReportMarketAudience(state, target, other, false).restriction).toBeTruthy();
  expect(getReportMarketAudience(state, { ...target, playerId: opening.keeper.playerId }, other, false).restriction).toBeFalsy();
  const promoted = { ...sold, id: "academy-forward" };
  const m = state.finances!.goalkeeperMandate!;
  state = { ...state, finances: { ...state.finances!, goalkeeperMandate: { ...m, academyKeeperIds: [...m.academyKeeperIds, promoted.id] } } };
  const next = settleGoalkeeperMandateWeek(state, { ...state, currentWeek: state.currentWeek + 1,
    players: { ...state.players, [promoted.id]: promoted }, clubs: { ...state.clubs,
      [club.id]: { ...state.clubs[club.id], playerIds: [...state.clubs[club.id].playerIds, promoted.id] } } });
  expect(next.finances!.goalkeeperMandate).toMatchObject({ vacancy: "filled", outcome: expect.stringContaining("promoted") });
});

it("opens a real depth instruction after loading a mature independent save and plays the named prospect in the booked watch", () => {
  const legacy: GameState = { ...initial, currentSeason: 3, currentWeek: 5, schedule: createWeekSchedule(5, 3),
    scout: { ...initial.scout, primarySpecialization: "regional" }, youthRecruitmentBriefs: {},
    finances: { ...initial.finances!, goalkeeperMandate: undefined, goalkeeperMandateHistory: undefined } };
  const empty = finish({ ...legacy, unsignedYouth: {} });
  expect(empty.unsignedYouth).toEqual({});
  expect(empty.finances?.goalkeeperMandate).toBeUndefined();
  const club = initial.clubs[initial.finances!.goalkeeperMandate!.clubId];
  const noStrikers = Object.fromEntries(Object.entries(legacy.unsignedYouth).filter(([, y]) => y.player.position !== "ST"));
  const queued = { clubId: club.id, position: "ST" as const, movementId: "earlier-departure", season: 3,
    remainingKeeperIds: club.playerIds.filter(id => legacy.players[id]?.position === "ST") };
  const alternative = finish({ ...legacy, unsignedYouth: noStrikers, finances: { ...legacy.finances!, pendingMandateVacancies: [queued] } });
  expect(alternative.finances?.pendingMandateVacancies).toEqual([queued]);
  expect(alternative.finances?.goalkeeperMandate?.keeper.position).toBeDefined();
  expect(alternative.finances?.goalkeeperMandate?.keeper.position).not.toBe("ST");
  expect(alternative.unsignedYouth).toBe(noStrikers);
  let state = finish(legacy);
  expect(state.unsignedYouth).toBe(legacy.unsignedYouth);
  const m = getGoalkeeperMandate(state)!;
  expect(m).toMatchObject({ openingWeek: 6, season: 3, source: "depth" });
  expect(state.clubs[m.clubId].playerIds.map(id => state.players[id]).filter(p => p?.position === m.keeper.position)).toHaveLength(1);
  expect(m.winger.position).not.toBe(m.keeper.position);
  expect(state.unsignedYouth[m.keeper.youthId].player.position).toBe(m.keeper.position);
  expect(getGoalkeeperMandate(finish({ ...legacy, scout: { ...legacy.scout, careerPath: "club" } }))).toBeUndefined();
  const first = m.visits[0];
  state = resolveGoalkeeperMandateChoice(state, { kind: "accept" });
  state = resolveGoalkeeperMandateChoice(state, { kind: "book", visitId: first.id, cover: "owner" });
  state = finish(state);
  const booked = state.schedule.activities[first.day]!;
  expect(booked.fieldFixtureSourceId).toBe(first.sourceId);
  useGameStore.setState({ gameState: state, activeSession: null });
  useGameStore.getState().startObservationSession(booked.type,
    [{ playerId: m.keeper.playerId, name: m.keeper.name, position: m.keeper.position! }], first.playerId,
    { activityInstanceId: getInteractiveActivityCompletionKey(booked, first.day) });
  const account = useGameStore.getState().activeSession!.fieldAccount!;
  expect(account.sourceId).toBe(first.sourceId);
  expect(account.participants).toEqual(expect.arrayContaining([expect.objectContaining({playerId:first.playerId})]));
  expect(account.witnessed).toEqual([]);
  useGameStore.setState({ activeSession: null });
});

it.each(["regional", "firstTeam", "data"] as const)("respects the edition and offers a funded instruction through full-game %s career setup", async specialization => {
  const starting = useGameStore.getState().startNewGame({
    scoutFirstName: "Robin", scoutLastName: "Mann", scoutAge: 32, specialization, difficulty: "normal",
    worldSeed: "mandate-" + specialization, openingMode: "desk", startingCountry: "germany", selectedCountries: ["germany"],
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  if (IS_YOUTH_EARLY_ACCESS) {
    await expect(starting).rejects.toThrow(/Choose Youth Scout/);
    return;
  }
  await starting;
  const state = useGameStore.getState().gameState!;
  const mandate = state.finances!.goalkeeperMandate!;
  expect(state.scout.primarySpecialization).toBe(specialization);
  expect(mandate).toMatchObject({ country: "germany", status: "offered", source: "depth" });
  expect(state.unsignedYouth[mandate.keeper.youthId].player.position).toBe(mandate.keeper.position);
  expect(getMandateChoiceRestriction(state, { kind: "accept" })).toBeUndefined();
  const booked = resolveGoalkeeperMandateChoice(resolveGoalkeeperMandateChoice(state, { kind: "accept" }),
    { kind: "book", visitId: mandate.visits[0].id, cover: "owner" });
  expect(finish(booked).schedule.activities[5]?.targetId).toBe(mandate.keeper.playerId);
});
