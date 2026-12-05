import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { collectAgencyPlacementPayments, recordAgencyClauseEvidence } from "@/engine/finance/agencyPlacementAgreements";
import { loadGame, migrateSaveRecord, saveGame } from "@/lib/db";
import { finalizeWeeklyState } from "@/stores/actions/weeklyFinalizeState";
import golden from "../fixtures/saves/v5-save-record.json";
import { buildAbstractCompetitionHarness } from "../invariants/abstractCompetitionHarness";

function careerAtInboxCapacity(funded: boolean): GameState {
  const state = migrateSaveRecord(golden).state;
  const world = buildAbstractCompetitionHarness();
  const host = world.clubs["abstract-a"];
  const signed = { season: state.currentSeason, week: state.currentWeek - 1 };
  const agreement: AgencyPlacementAgreement = {
    id: "signed", quoteId: "quote", movementId: "registration", sourceId: "introduction",
    playerId: host.playerIds[0], clubId: host.id, pathway: "firstTeam", choice: "upside", label: "Debut",
    signed, quoted: signed, clauses: [{ id: "debut", kind: "debut", amount: 500, threshold: 1, windowSeasons: 2,
      progress: 0, evidenceIds: [], status: "contingent" }]
  };
  return {
    ...state, ...world,
    clubs: { ...world.clubs, [host.id]: { ...host, scoutingBudget: funded ? 1000 : 0 } },
    finances: { ...state.finances!, agencyPlacementAgreements: [agreement] },
    inbox: Array.from({ length: 200 }, (_, index) => ({
      id: "old-" + index, ...signed, type: "event", title: "Previous week", body: "Routine club news", read: false, actionRequired: false
    }))
  };
}

const notices = (s: GameState) => s.inbox.filter(m => m.relatedEntityType === "agencyAgreement");
const date = (s: GameState) => ({ season: s.currentSeason, week: s.currentWeek });
function earn(s: GameState) {
  return recordAgencyClauseEvidence(s, "signed", "debut", { sourceId: "league-debut", date: date(s) });
}
async function closeAndReload(before: GameState, after: GameState, slot: number) {
  const ended = finalizeWeeklyState(before, after);
  expect(ended.inbox).toHaveLength(200);
  await saveGame(slot, "Weekly placement notice", ended);
  return (await loadGame(slot))!;
}

describe("placement receipts in a full weekly inbox", () => {
  it("keeps one cash receipt when earned and paid on the same day, including after reload and replay", async () => {
    const start = careerAtInboxCapacity(true);
    const paid = collectAgencyPlacementPayments(earn(start), date(start));
    const restored = await closeAndReload(start, paid, 1);
    expect(notices(restored).map(m => m.title)).toEqual(["abstract-a FC paid £500"]);
    expect(restored.inbox.some(m => m.id === "old-0")).toBe(false);
    const repeat = collectAgencyPlacementPayments(earn(restored), date(restored));
    expect(notices(repeat)).toEqual(notices(restored));
    expect(repeat.finances!.balance).toBe(start.finances!.balance + 500);
    expect(repeat.finances!.transactions.filter(t => t.referenceId?.startsWith("agency-payment:"))).toHaveLength(1);
  });

  it("retains the dated unpaid notice and the later payment once each", async () => {
    const start = careerAtInboxCapacity(false);
    const first = await closeAndReload(start, collectAgencyPlacementPayments(earn(start), date(start)), 2);
    expect(notices(first).map(m => m.title)).toEqual(["abstract-a FC owes £500"]);
    const funded = { ...first, currentWeek: first.currentWeek + 1, clubs: {
      ...first.clubs, "abstract-a": { ...first.clubs["abstract-a"], scoutingBudget: 1000 }
    } };
    const restored = await closeAndReload(first, collectAgencyPlacementPayments(funded, date(funded)), 2);
    const messages = notices(collectAgencyPlacementPayments(restored, date(restored)));
    expect(messages.map(m => [m.title, m.week])).toEqual([
      ["abstract-a FC owes £500", first.currentWeek], ["abstract-a FC paid £500", funded.currentWeek]
    ]);
    expect(new Set(messages.map(m => m.id)).size).toBe(2);
    expect(restored.finances!.balance).toBe(start.finances!.balance + 500);
  });
});
