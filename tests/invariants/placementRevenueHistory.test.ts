import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FinancialRecord, GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement, AgencyPlacementClause } from "@/engine/core/types/agencyPlacement";
import { PlacementRevenueHistory, selectPlacementRevenueHistory } from "@/components/game/agency/PlacementRevenueHistory";

const date = { season: 1, week: 4 };
const regId = "agency-payment:move-1:reg:6750";
const saleId = "agency-payment:move-1:sale:1000";

function term(id: string, kind: AgencyPlacementClause["kind"], paid: number, earned: number, receiptId: string): AgencyPlacementClause {
  return {
    id, kind, amount: kind === "firstResale" ? 15_000 : 6_750, windowSeasons: 3, progress: 1,
    status: earned > paid ? "earned" : "paid", evidenceIds: ["source"], earnedAmount: earned, paidAmount: paid, earnedDate: date,
    ...(paid ? { paidDate: date, payments: [{ referenceId: receiptId, date, amount: paid }] } : {}),
  };
}
function career(): GameState {
  const agreement: AgencyPlacementAgreement = {
    id: "deal-1", playerId: "player1", clubId: "host", movementId: "move-1", sourceId: "pitch", quoteId: "quote",
    choice: "upside", quoted: date, signed: date, pathway: "academy", label: "Performance offer",
    clauses: [term("reg", "registration", 6_750, 6_750, regId), term("sale", "firstResale", 1_000, 1_500, saleId)],
  };
  const finances = {
    placementFeeRevenue: 7_050, sellOnRevenue: 1_050, agencyPlacementAgreements: [agreement],
    placementFeeRecords: [{ id: "pf_old", playerId: "other", clubId: "host", transferFee: 20_000,
      earnedFee: 300, hasSellOnClause: true, sellOnPercentage: 0.005, ...date }],
    transactions: [
      { referenceId: regId, ...date, category: "placement", amount: 6_750, counterpartyId: "host" },
      { referenceId: saleId, ...date, category: "placement", amount: 1_000, counterpartyId: "host" },
      { referenceId: "old", ...date, category: "placement", amount: 300, counterpartyId: "host" },
      { referenceId: "sell-on:pf_old:other:host:away:s1w4", ...date, amount: 50 },
    ],
  } as FinancialRecord;
  return { finances, players: {}, retiredPlayers: { player1: { firstName: "Dario", lastName: "Paz" } },
    unsignedYouth: { other: { player: { id: "p2", firstName: "Alex", lastName: "Fox" } } },
    clubs: { host: { name: "Mill Town" } } } as unknown as GameState;
}
describe("placement revenue history", () => {
  it("renders registered and legacy players, exact cash and an outstanding sell-on without double counting", () => {
    const state = career();
    const view = selectPlacementRevenueHistory(state);
    expect(view).toMatchObject({ placed: 7_050, sales: 1_050, owed: 500, unassignedPlacement: 0, unassignedSales: 0 });
    const contracted = view.rows.find(row => row.agreement);
    expect(contracted?.receipts).toHaveLength(2);
    expect(view.rows.find(row => row.legacy)?.receipts.map(row => row.referenceId)).toContain("sell-on:pf_old:other:host:away:s1w4");
    const html = renderToStaticMarkup(createElement(PlacementRevenueHistory, { state }));
    expect(html).toContain("Dario Paz at Mill Town");
    expect(html).toContain("Alex Fox at Mill Town");
    expect(html).toContain("£6,750");
    expect(html).toContain("Registration fee");
    expect(html).toContain("First permanent resale");
    expect(html).toContain("£500 unpaid");
    expect(html.split(regId)).toHaveLength(2);
    expect(html).not.toContain("No individual placement records");
  });
  it("preserves exact modern payment references after rolling history loss and does not misattribute missing legacy records", () => {
    const state = career();
    const finances = state.finances!;
    const before = selectPlacementRevenueHistory(state);
    finances.transactions = [];
    finances.agencyPlacementAgreements!.push(structuredClone(finances.agencyPlacementAgreements![0]));
    const history = selectPlacementRevenueHistory(state);
    expect(history.rows).toHaveLength(2);
    expect(history).toMatchObject({ placed: 7_050, sales: 1_050, owed: 500, unassignedSales: 50 });
    const signed = history.rows.find(row => row.agreement)!;
    expect(signed.receipts).toEqual(before.rows.find(row => row.agreement)?.receipts);
    expect(history.rows.find(row => row.legacy)?.receipts).toMatchObject([{ referenceId: "old", amount: 300, source: "feeRecord" }]);
  });
  it("distinguishes a signed unpaid fee from an agency with no records or collected cash", () => {
    const state = career();
    const finances = state.finances!;
    finances.placementFeeRecords = [];
    finances.transactions = [];
    finances.placementFeeRevenue = 0;
    finances.sellOnRevenue = 0;
    finances.agencyPlacementAgreements![0].clauses = [term("reg", "registration", 0, 6_750, regId)];
    const html = renderToStaticMarkup(createElement(PlacementRevenueHistory, { state }));
    expect(html).toContain("£6,750 unpaid");
    expect(html).not.toContain("Payment receipts");
    expect(selectPlacementRevenueHistory(state)).toMatchObject({ placed: 0, owed: 6_750 });
    finances.agencyPlacementAgreements = [];
    expect(renderToStaticMarkup(createElement(PlacementRevenueHistory, { state }))).toContain("No individual placement records");
  });
});
