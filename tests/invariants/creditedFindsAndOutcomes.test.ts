import { expect, it } from "vitest";
import type { GameState, Scout, ScoutReport, FinancialRecord, AlumniRecord, PlacementReport } from "@/engine/core/types";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import type { SimulatedFixture } from "@/engine/core/weekly/types";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";
import { settleSuccessfulFinds } from "@/engine/scout/successfulFinds";
import { validVerifiedScoutFinds } from "@/engine/core/types/discovery";
import { industryAwardProgress, processAnnualAwards } from "@/engine/finance/awards";
import { initializeFinances } from "@/engine/finance";
import { createRNG } from "@/engine/rng";
import {
  applyScoutAccountability,
  classifyOutcome,
  hasDeliveredTransferReport,
  createTransferRecord,
} from "@/engine/firstTeam/transferTracker";

const home = "abstract-a",
  opponent = "abstract-b",
  playerId = home + "-8";
function world(youth = false) {
  const w = buildAbstractCompetitionHarness();
  const scout = {
    id: "scout",
    careerTier: 5,
    independentTier: 5,
    careerPath: "independent",
    primarySpecialization: youth ? "youth" : "firstTeam",
    reputation: 50,
    npcScoutIds: [],
    specializationReputation: 10,
    successfulFinds: 0,
    countryReputations: {},
  } as unknown as Scout;
  const state = minimalGameState({
    ...w,
    scout,
    finances: initializeFinances(scout, "independent", "normal"),
    currentWeek: 1,
    currentSeason: 3,
    fixtures: {},
    matchRatings: {},
    inbox: [],
    discoveryRecords: [
      {
        playerId,
        discoveredWeek: 1,
        discoveredSeason: 2,
        discoveryCountry: "Spain",
        initialCA: 10,
        wasWonderkid: false,
        careerSnapshots: [],
      },
    ],
    observations: {},
    reports: {
      report: {
        id: "report",
        playerId,
        scoutId: "scout",
        caseId: "case",
        submittedWeek: 8,
        submittedSeason: 2,
      } as ScoutReport,
    },
    playerMovementHistory: [
      {
        id: "transfer",
        playerId,
        type: youth ? "youthSigning" : "permanentTransfer",
        week: 1,
        season: 3,
        toClubId: home,
        fromClubId: "other",
      },
    ],
  });
  if (youth) {
    state.placementReports = {
      pitch: {
        id: "pitch",
        unsignedYouthId: "unsigned-" + playerId,
        conviction: "recommend",
        qualityScore: 75,
        caseId: "case",
        reportId: "report",
        scoutId: "scout",
        targetClubId: home,
        clubResponse: "accepted",
        season: 2,
        week: 9,
      } satisfies PlacementReport,
    };
    state.alumniRecords = [
      {
        id: "alum",
        playerId,
        caseId: "case",
        placementReportId: "pitch",
        originatingReportId: "report",
        placedClubId: home,
        placedWeek: 1,
        placedSeason: 3,
      } as AlumniRecord,
    ];
  } else {
    state.seniorIntroductions = {
      intro: {
        id: "intro",
        playerId,
        clubId: home,
        scoutId: "scout",
        movementId: "transfer",
        resolved: { week: 1, season: 3 },
        source: { id: "report", kind: "report" },
        status: "registered",
      } as SeniorIntroduction,
    };
  }
  return state;
}

function match(s: GameState, week: number, minutes = 90, side: "home" | "away" = "home", rating = 7.5, after = s) {
  const date = { ...s, currentWeek: week };
  const id = "fixture-s" + s.currentSeason + "-w" + week;
  const fixture: SimulatedFixture = {
    id,
    season: s.currentSeason,
    week,
    leagueId: "league-abstract",
    homeClubId: home,
    awayClubId: opponent,
    played: true,
    attendance: 100,
    weather: "clear",
    homeGoals: 1,
    awayGoals: 1,
    playerRatings: {
      [playerId]: {
        fixtureId: id,
        playerId,
        fixtureSide: side,
        minutesPlayed: minutes,
        rating,
        eventCount: 1,
        source: "simulated",
        stats: {},
      },
    },
  };
  return settleSuccessfulFinds(date, { ...after, currentWeek: week }, [fixture]);
}

it.each([false, true])(
  "uses a later competitive match after a genuine placement, once per athlete and original country (academy=%s)",
  (youth) => {
    const start = world(youth);
    for (const early of [
      match(start, 1),
      match(start, 2, 0),
      match(start, 2, 90, "away"),
      match({ ...start, playerMovementHistory: [] }, 2),
    ])
      expect(early.scout.successfulFinds).toBe(0);
    const found = match(start, 2);
    expect(found.scout.successfulFinds).toBe(1);
    expect(found.scout.specializationReputation).toBe(11);
    expect(found.scout.reputation).toBe(50);
    expect(found.scout.countryReputations.spain.successfulFinds).toBe(1);
    expect(found.scout.verifiedFinds![playerId]).toMatchObject({
      clubId: home,
      registrationId: "transfer",
      firstAppearance: { week: 2, fixtureId: "fixture-s3-w2" },
    });
    expect(found.inbox[0].relatedId).toBe(playerId);
    const loaded = JSON.parse(JSON.stringify(found)) as GameState;
    const replay = match(loaded, 2);
    expect(replay.scout).toBe(loaded.scout);
    expect(replay.inbox).toEqual(loaded.inbox);
    expect(validVerifiedScoutFinds(replay.scout.verifiedFinds, "scout")).toBe(true);
    expect(validVerifiedScoutFinds(replay.scout.verifiedFinds, "wrong-scout")).toBe(false);
  },
);

it.each(["loanReturn", "loanRecall"] as const)(
  "resumes an original placement after %s and ignores the borrower's matches",
  (endType) => {
    const s = world(),
      transfer = s.playerMovementHistory[0];
    const loan = {
      id: "loan",
      type: "loanStart" as const,
      playerId,
      fromClubId: home,
      toClubId: opponent,
      contractClubId: home,
      season: 3,
      week: 2,
      loanDealId: "temporary",
    };
    const away = {
      ...s,
      playerMovementHistory: [transfer, loan],
      players: {
        ...s.players,
        [playerId]: {
          ...s.players[playerId],
          onLoan: true,
          loanParentClubId: home,
          clubId: opponent,
          contractClubId: home,
        },
      },
    };
    expect(match(away, 3, 90, "away").scout.verifiedFinds).toBeUndefined();
    const returned = {
      id: "home-again",
      type: endType,
      playerId,
      fromClubId: opponent,
      toClubId: home,
      contractClubId: home,
      season: 3,
      week: 4,
      loanDealId: "temporary",
    };
    const back = { ...s, playerMovementHistory: [transfer, loan, returned] };
    const found = match(back, 4);
    expect(found.scout.verifiedFinds?.[playerId]).toMatchObject({
      registrationId: transfer.id,
      firstAppearance: { week: 4 },
    });
    expect(match(JSON.parse(JSON.stringify(found)), 4).scout.successfulFinds).toBe(1);
    const prior = match(s, 2);
    const established = { ...back, scout: prior.scout };
    expect(match(established, 4).scout.verifiedFinds?.[playerId].seasonForm.appearances).toBe(2);
  },
);

it.each(["permanentTransfer", "loanBuyOption", "release", "footballExit", "retirement"] as const)(
  "never reattaches the original placement after %s even if the player appears there again",
  (type) => {
    const s = world(),
      transfer = s.playerMovementHistory[0];
    const left = { id: "departed", type, playerId, fromClubId: home, toClubId: opponent, season: 3, week: 1 };
    const boughtBack = { ...transfer, id: "new-registration", week: 3, fromClubId: opponent };
    const s2 = { ...s, playerMovementHistory: [transfer, left, boughtBack] };
    expect(match(s2, 4).scout.verifiedFinds).toBeUndefined();
    const renewed = { ...left, id: "renew", type: "contractRenewal" as const, toClubId: home };
    expect(match({ ...s, playerMovementHistory: [left, transfer, renewed] }, 4).scout.successfulFinds).toBe(1);
  },
);

it("keeps an opening-weekend team sheet earned before a later sale settled on the same weekly tick", () => {
  const s = world(),
    departure = { ...s.playerMovementHistory[0], id: "after-match", week: 3, fromClubId: home, toClubId: opponent };
  const after = {
    ...s,
    playerMovementHistory: [...s.playerMovementHistory, departure],
    players: { ...s.players, [playerId]: { ...s.players[playerId], clubId: opponent, contractClubId: opponent } },
  };
  expect(match(s, 3, 90, "home", 7, after).scout.verifiedFinds?.[playerId].clubId).toBe(home);
  expect(match(after, 4).scout.verifiedFinds).toBeUndefined();
});

it("requires an identifiable discovery and preserves geographic uncertainty", () => {
  const start = world(),
    noFind = match({ ...start, discoveryRecords: [] }, 2);
  expect(noFind.scout.successfulFinds).toBe(0);
  const elsewhere = match(
    { ...start, discoveryRecords: start.discoveryRecords.map((d) => ({ ...d, discoveryCountry: undefined })) },
    2,
  );
  expect(elsewhere.scout.successfulFinds).toBe(1);
  expect(elsewhere.scout.countryReputations).toEqual({});
});

it("credits the named employee and the original territory on a staff-sourced academy registration", () => {
  const s = world(true);
  const staff = {
    id: "report-from-staff",
    employeeId: "local-scout",
    playerId,
    employeeName: "Inés Cano",
    coverageCountry: "Brazil",
    youthRegistration: { movementId: "transfer" },
  } as FinancialRecord["staffWorkProducts"][number];
  const booked = { ...s, discoveryRecords: [], finances: { ...s.finances!, staffWorkProducts: [staff] } };
  const settled = match(booked, 2);
  expect(settled.scout.verifiedFinds?.[playerId]).toMatchObject({ employeeName: "Inés Cano", country: "brazil" });
  expect(settled.inbox[0].body).toContain("Inés Cano sourced the player");
  expect(
    match({ ...booked, finances: { ...booked.finances, staffWorkProducts: [{ ...staff, playerId: "other" }] } }, 2).scout
      .successfulFinds,
  ).toBe(0);
  const otherOwner = match({ ...s, discoveryRecords: s.discoveryRecords.map((d) => ({ ...d, scoutId: "other-scout" })) }, 2);
  expect(otherOwner.scout.successfulFinds).toBe(0);
});

it("names a player for sustained senior results and pays the award once", () => {
  let state = world();
  const starting = state.finances!;
  function awards(f: FinancialRecord, season = 3) {
    return processAnnualAwards(createRNG("prize"), f, state.scout, season, 38);
  }
  expect(awards(starting).wonAwards.some((a) => a.type === "discoveryOfYear")).toBe(false);
  for (let i = 2; i <= 5; i++) state = match(state, i);
  expect(awards(starting).wonAwards.some((a) => a.type === "discoveryOfYear")).toBe(false);
  state = match(state, 6);
  expect(validVerifiedScoutFinds(state.scout.verifiedFinds)).toBe(true);
  const earned = awards(starting);
  expect(earned.wonAwards).toContainEqual(
    expect.objectContaining({
      type: "discoveryOfYear",
      playerId,
      clubId: home,
      fixtureId: "fixture-s3-w6",
      cashBonus: 5000,
      reputationBonus: 3,
    }),
  );
  expect(earned.finances.balance - starting.balance).toBe(5000);
  expect(awards(earned.finances).wonAwards).toEqual([]);
  expect(awards(starting, 4).wonAwards).toEqual([]);
  const bad = {
    ...state.scout.verifiedFinds![playerId],
    seasonForm: { ...state.scout.verifiedFinds![playerId].seasonForm, minutes: 9999 },
  };
  expect(validVerifiedScoutFinds({ [playerId]: bad })).toBe(false);
});

it("requires a fresh qualifying spell after promotion and retires a winner from future ballots", () => {
  let state = world();
  state.scout = { ...state.scout, independentTier: 4 };
  for (let week = 2; week <= 6; week++) state = match(state, week, 90, "home", 7.2);
  const settle = (s: GameState) => processAnnualAwards(createRNG("annual"), s.finances!, s.scout, s.currentSeason, 38);
  expect(settle(state).wonAwards).toHaveLength(0);
  state = match(state, 7, 90, "home", 5);
  expect(validVerifiedScoutFinds(state.scout.verifiedFinds)).toBe(true);
  expect(state.scout.verifiedFinds![playerId].awardEvidence?.week).toBe(6);
  state = { ...JSON.parse(JSON.stringify(state)), currentSeason: 4, scout: { ...state.scout, independentTier: 5 } };
  expect(settle(state).wonAwards).toHaveLength(0);
  for (let week = 1; week <= 4; week++) state = match(state, week);
  expect(state.scout.verifiedFinds![playerId].awardEvidence).toBeUndefined();
  expect(settle(state).wonAwards).toHaveLength(0);
  state = match(state, 5);
  expect(match(state, 5)).toEqual(state);
  const earned = settle(state);
  expect(earned.wonAwards).toMatchObject([{ season: 4, type: "discoveryOfYear", playerId, fixtureId: "fixture-s4-w5" }]);
  const replay = { ...state, finances: earned.finances };
  expect(settle(replay).finances).toBe(earned.finances);
  state = { ...replay, currentSeason: 5 };
  for (let week = 1; week <= 8; week++) state = match(state, week);
  expect(settle(state).wonAwards).toEqual([]);
  expect(state.scout.successfulFinds).toBe(1);
});

it("recognizes paid client advice using two named employees' visits and excludes travel reimbursements", () => {
  const s = world(), finances = s.finances!;
  const date = { week: 9, season: 3 };
  const jobs = ["Mara", "Ciro"].map((name, index) => {
    const playerId = "player-" + index, sourceId = "visit-" + index, employeeId = "employee-" + index;
    const citation = { id: "staff:" + sourceId + ":" + employeeId, sourceId, playerId, label: name };
    return {
      id: "job-" + index, kind: "brief" as const, fee: 150, clubId: home, playerId, opened: date, due: date, closed: date,
      status: "delivered" as const, staffNote: { employeeId, employeeName: name, subjectName: "Subject " + name, sourceId, date, readings: ["Passing"] },
      advice: { date, playerId, decision: "pass" as const, feePaid: 150, qualityScore: 80, nextStep: "seekAlternative" as const,
        observationIds: [citation.id], sourceIds: [sourceId], citations: [citation] },
    };
  });
  const tx = jobs.map(job => ({
    ...date, amount: 150, referenceId: "fieldwork:" + job.id, category: "clientRevenue" as const, counterpartyId: job.clubId,
    description: "Paid advice", employeeCredit: { employeeId: job.staffNote.employeeId, kind: "clientFee" as const },
  }));
  const reimbursement = { ...tx[0], referenceId: "goalkeeper-mandate/visit/expenses-received" };
  const ledger = { ...finances, clientFieldwork: jobs, transactions: [...tx, reimbursement] };
  const progress = industryAwardProgress(ledger, s.scout, date.season, date.week);
  expect(progress.paidClients).toHaveLength(2);
  expect(progress.staffPair.map(p => p.name)).toEqual(["Mara", "Ciro"]);
  expect(processAnnualAwards(createRNG("agency"), ledger, s.scout, 3, 38).wonAwards.map(award => award.type)).toEqual(["bestAgency"]);
  const unrelated = jobs.map(job => ({ ...job, advice: { ...job.advice, citations: [] } }));
  expect(industryAwardProgress({ ...ledger, clientFieldwork: unrelated }, s.scout, 3, 38).staffPair).toEqual([]);
  expect(industryAwardProgress(ledger, s.scout, date.season, date.week - 1).paidClients).toEqual([]);
});

it("requires dated scouting judgments and paid staff work before awarding annual prestige", () => {
  const s = world(),
    owner = { ...s.scout, reputation: 99 };
  const cash = s.finances!;
  const reports = {
    report: { ...s.reports.report, accuracyReviewDate: { season: 3, week: 38 }, attributeAccuracyRating: 90 },
  };
  const registrations = ["Mara", "Ben"].map((playerName, i) => ({
    playerName,
    playerId: i === 0 ? playerId : "other",
    clubId: home,
    season: 3,
    week: 4,
    scoutId: owner.id,
    sourceId: "pitch-" + i,
    reportId: i === 0 ? "report" : "other-report",
    movementId: "move-" + i,
    delta: 1,
  }));
  const staff = registrations.map(
    (c, i) =>
      ({
        id: "signed-work-" + i,
        employeeId: "e" + i,
        employeeName: ["Terry", "Mina"][i],
        playerId: c.playerId,
        subjectName: c.playerName,
        reviewerId: owner.id,
        signedOffQualityScore: 84,
        status: "delivered",
      }) as FinancialRecord["staffWorkProducts"][number],
  );
  const tx = {
    season: 3,
    week: 7,
    amount: 500,
    counterpartyId: home,
    description: "Retainer payment received",
    category: "clientRevenue" as const,
    referenceId: "retainer-close:c:s3w7",
    employeeShares: staff.map((p) => ({ employeeId: p.employeeId, amount: 250, sources: [p.id], units: 1, totalUnits: 2 })),
  };
  const finances = { ...cash, staffWorkProducts: staff, transactions: [...cash.transactions, tx] };
  const qualify = (f = finances, credits = registrations, date = 3, seed = "red") =>
    processAnnualAwards(createRNG(seed), f, owner, date, 38, { registrations: credits, reports });
  expect(processAnnualAwards(createRNG("red"), cash, owner, 3, 38).wonAwards).toEqual([]);
  const earned = qualify();
  expect(earned.wonAwards.map((a) => [a.type, a.reputationBonus, a.cashBonus])).toEqual([
    ["scoutOfYear", 3, 10000],
    ["bestAgency", 2, 15000],
  ]);
  expect(earned.wonAwards[0].citation).toContain("90/100");
  expect(earned.wonAwards[1].citation).toContain("Mina on Ben");
  expect(qualify(finances, registrations, 3, "blue").wonAwards).toEqual(earned.wonAwards);
  expect(qualify(earned.finances).finances).toBe(earned.finances);
  expect(qualify(finances, registrations, 4).wonAwards).toEqual([]);
  expect(qualify({ ...finances, transactions: [] }, [registrations[0], registrations[0]]).wonAwards).toEqual([]);
  expect(
    qualify({ ...finances, staffWorkProducts: [staff[0], { ...staff[1], reviewerId: "unrelated" }] }, []).wonAwards,
  ).toEqual([]);
  const wrongDelivery = registrations.map((r) => ({ ...r, reportId: "private-version" }));
  expect(qualify(finances, wrongDelivery).wonAwards.map((a) => a.type)).toEqual(["bestAgency"]);
});

it("compares a private prediction without awarding the receiving club's referral credit", () => {
  const s = world(),
    rec = createTransferRecord(
      createRNG("transfer"),
      playerId,
      s.scout.id,
      opponent,
      home,
      1000,
      1,
      3,
      "tablePound",
      "report",
      40,
    );
  const record = { ...rec, outcome: "hit" as const, outcomeReason: "strongPerformance" as const };
  const settle = (r: typeof record) =>
    applyScoutAccountability([r], s.players, s.clubs, 3, 4, (r) => hasDeliveredTransferReport(s, r));
  const independent = settle(record);
  expect(independent.reputationDelta).toBe(0);
  expect(independent.messages[0].body).toMatch(/earlier assessment/);
  const publicOne = settle({
    ...record,
    deliveredReportId: "report",
    registrationMovementId: "transfer",
    recruitmentOpportunityId: "recruitment-opportunity:del",
  });
  expect(publicOne.reputationDelta).toBe(8);
  expect(publicOne.adjustments[0].record.toClubId).toBe(home);
  expect(applyScoutAccountability(publicOne.updatedRecords, s.players, s.clubs, 3, 4).adjustments).toEqual([]);
  const poor = {
    ...record,
    appearances: 5,
    avgMatchRating: 5.5,
    outcomeEvidenceLevel: "sufficient" as const,
    seasonParticipation: [
      {
        season: 3,
        seasonLength: 38,
        teamMatches: 20,
        coveredTeamMatches: 20,
        appearances: 5,
        starts: 5,
        minutesPlayed: 450,
        appearancesWithoutMinutes: 0,
        injuryIncidents: 0,
        recordedInjuryWeeks: 0,
        movementStatus: "atDestination" as const,
        evidenceLevel: "sufficient" as const,
      },
    ],
  };
  expect(classifyOutcome(poor, s.players[playerId])).toEqual({ outcome: "flop", outcomeReason: "underperformed" });
  const healthy = { ...poor.seasonParticipation[0], season: 4, teamMatches: 10, appearances: 5 };
  const injured = { ...poor.seasonParticipation[0], recordedInjuryWeeks: 8 };
  expect(classifyOutcome({ ...poor, seasonParticipation: [injured] }, s.players[playerId])).toEqual({
    outcome: undefined,
    outcomeReason: "injury",
  });
  expect(
    classifyOutcome({ ...poor, appearances: 10, seasonParticipation: [injured, healthy] }, s.players[playerId]),
  ).toEqual({ outcome: "flop", outcomeReason: "underperformed" });
  expect(classifyOutcome({ ...poor, appearances: 1 }, s.players[playerId])).toEqual({
    outcome: undefined,
    outcomeReason: "limitedOpportunity",
  });
});
