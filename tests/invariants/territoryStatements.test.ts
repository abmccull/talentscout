import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { openSatelliteOffice, closeSatelliteOffice } from "@/engine/finance/internationalExpansion";
import { settleWeeklyOperatingCash } from "@/engine/finance/expenses";
import { closeTerritoryPeriod } from "@/engine/finance/territoryStatements";
import { quoteAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { getGoalkeeperMandate } from "@/engine/finance/goalkeeperMandate";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import { recordDiscovery } from "@/engine/career/discoveryTracking";
import type { ClubDecision, ScoutingCase } from "@/engine/core/types";

it("posts the real office cost on payday and keeps subsequent placement cash with the original scouting territory", async () => {
  await useGameStore.getState().startNewGame({ scoutFirstName: "Jo", scoutLastName: "Wood", scoutAge: 27,
    specialization: "youth", difficulty: "normal", worldSeed: "office-statement", startingCountry: "england",
    selectedCountries: ["england", "germany"], skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const initial = useGameStore.getState().gameState!;
  const opened = openSatelliteOffice({ ...initial.finances!, balance: 20000 }, "germany", 1, 1)!;
  const paid = settleWeeklyOperatingCash(opened, initial.scout, 4, 1, 38, "normal", initial);
  const person = Object.values(initial.players)[0];
  const club = Object.values(initial.clubs)[0];
  const discovery = { ...recordDiscovery(person, initial.scout, 2, 1), discoveryCountry: "germany" };
  const decision = { id: "reply", clubId: club.id, caseId: "case", outcome: "trial", decidedWeek: 3, decidedSeason: 1 } as ClubDecision;
  const state = { ...initial, finances: paid, discoveryRecords: [discovery], clubDecisions: { reply: decision },
    scoutingCases: { case: { id: "case", playerId: person.id } as ScoutingCase } };
  const close = { week: 4, season: 1 };
  const statement = closeTerritoryPeriod(state, close, 38);
  const first = statement.finances!.territoryStatements!.find(r => r.country === "germany")!;
  expect(first).toMatchObject({ directCosts: 11200, placementReceipts: 0, callbacks: [{ id: club.id, name: club.name }],
    discoveries: [{ id: person.id, name: person.firstName + " " + person.lastName }] });
  expect(statement.finances!.balance).toBe(paid.balance);
  expect(closeTerritoryPeriod(statement, close, 38)).toBe(statement);

  const closed = closeSatelliteOffice(statement.finances!, opened.satelliteOffices[0].id, 5, 1);
  const receipt = { amount: 5400, season: 1, week: 6, category: "placement" as const,
    description: "Placement fee earned", counterpartyId: club.id, referenceId: "registration-ref" };
  const later = { ...statement, discoveryRecords: [], finances: { ...closed,
    transactions: [...closed.transactions, receipt], balance: closed.balance + receipt.amount,
    placementFeeRecords: [{ id: "pf_registration-ref", playerId: person.id, clubId: club.id, transferFee: 0, earnedFee: 5400,
      hasSellOnClause: false, sellOnPercentage: 0, week: 6, season: 1 }] } };
  const second = closeTerritoryPeriod(later, { week: 7, season: 1 }, 38).finances!.territoryStatements!.at(-1)!;
  expect(second).toMatchObject({ country: "germany", fromWeek: 5, directCosts: 1000, placementReceipts: 5400, discoveries: [], callbacks: [] });
  const noCash = { ...later, finances: { ...later.finances, transactions: closed.transactions } };
  expect(closeTerritoryPeriod(noCash, { week: 7, season: 1 }, 38).finances!.territoryStatements!.at(-1)!.placementReceipts).toBe(0);

  const resolved = { week: 6, season: 1 };
  const quoted = quoteAgencyPlacement(initial, { playerId: person.id, clubId: club.id, sourceId: "introduction", pathway: "firstTeam" })[0];
  expect(quoted).toBeDefined();
  const introduction: SeniorIntroduction = { id: "introduction", clubId: club.id, playerId: person.id, scoutId: initial.scout.id,
    quoted, status: "registered", resolved, sent: close, expires: resolved, priorMovementIds: [],
    pathway: "transfer", source: { kind: "report", id: "filed" }, movementId: "transfer" };
  const mandate = getGoalkeeperMandate(initial)!;
  const other = Object.values(initial.clubs).find(candidate => candidate.id !== club.id && candidate.id !== mandate.clubId)!;
  const answered = { ...later, seniorIntroductions: { signed: introduction, ignored: { ...introduction, status: "expired" as const, clubId: other.id } },
    finances: { ...later.finances, goalkeeperMandate: { ...mandate, callback: true,
      advice: { verdict: "pass" as const, week: 6, sourceIds: ["watch"] } } } };
  const responses = closeTerritoryPeriod(answered, { week: 7, season: 1 }, 38).finances!.territoryStatements!;
  expect(responses.find(r => r.week === 7 && r.country === "germany")!.callbacks).toEqual([{ id: club.id, name: club.name }]);
  expect(responses.find(r => r.week === 7 && r.country === mandate.country)!.callbacks).toEqual([{ id: mandate.clubId, name: initial.clubs[mandate.clubId].name }]);
});
