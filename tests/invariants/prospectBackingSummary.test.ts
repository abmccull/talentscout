import { expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import type { ProspectBackingCase } from "@/engine/core/types/prospectBacking";
import { prospectBackingSummary } from "@/engine/reports/prospectBackingSummary";

const date = (week: number) => ({ season: 1, week });
const source = { id: "original", playerId: "p", clubId: "first", opened: date(2), movementId: "registration", referralId: "second",
  reportId: "report", destination: { clubId: "new" } } as ProspectBackingCase;
const receipt = { referenceId: "agency-payment:registration:registration:80", amount: 80, date: date(5) };
function career(): GameState {
  return { currentSeason: 1, currentWeek: 6, scout: { id: "owner" }, clubs: { new: { name: "New Club" } },
    finances: { transactions: [{ ...date(5), amount: 80, referenceId: receipt.referenceId, category: "placement", counterpartyId: "new" }],
      agencyPlacementAgreements: [{ sourceId: "second", movementId: "registration", clubId: "new", playerId: "p", signed: date(4),
        clauses: [{ id: "registration", paidAmount: 990, payments: [receipt,{ ...receipt },{ ...receipt, referenceId: "agency-payment:registration:registration:81", date: date(7) }] }] }] },
    reports: { report: { id: "report", scoutId: "owner", playerId: "p", summary: "Wait for a clearer role.", submittedSeason: 1, submittedWeek: 2 } },
    placementFollowThrough: { recommendations: { original: { id: "original", clubId: "first", playerId: "p", sent: date(1),
      judgment: { date: date(1), reason: "Back him with cover on the outside." }, witness: { date: date(1), sourceId: "seen", name: "Robin Hill" } } } },
    fixtures: {}, matchRatings: {} } as unknown as GameState;
}
it("credits only unique dated, paid receipts for the owner's specific referral; another route receives zero", () => {
  const s = career();
  expect(prospectBackingSummary(s,source)).toMatchObject({ totalPaid: 80, payment: receipt, judgment: { reason: "Back him with cover on the outside." }, witness: { name: "Robin Hill" } });
  expect(prospectBackingSummary(s,{ ...source, referralId: "someone-else" }).totalPaid).toBe(0);
  expect(prospectBackingSummary(s,{ ...source, movementId: "other" }).totalPaid).toBe(0);
  s.finances!.transactions[0].counterpartyId = "wrong-club";
  expect(prospectBackingSummary(s,source).totalPaid).toBe(0);
  s.finances!.transactions = [];
  expect(prospectBackingSummary(s,source).totalPaid).toBe(80);
});
it("can report a closed player's subsequent minutes without attributing agency income or guessing missed games", () => {
  const s = career();
  for (const [id, week, mins, side] of [["before",1,90,"home"],["same-week",2,7,"away"],["after",3,28,"home"],["unverified",4,20,""],
      ["future",7,50,"home"],["bench",6,0,"home"]] as const) {
    s.fixtures[id] = { id, season: 1, week, played: true, leagueId: "league", homeClubId: "new", awayClubId: "other" };
    s.matchRatings[id] = { p: { fixtureId: id, playerId: "p", fixtureSide: side || undefined, started: false, minutesPlayed: mins,
      source: "simulated", stats: {}, rating: 6, eventCount: 0 } };
  }
  const { minutes, appearances, lastAppearance, totalPaid } = prospectBackingSummary(s,{ ...source,status:"closed",referralId:undefined });
  expect({minutes,appearances,lastAppearance,totalPaid}).toEqual({ minutes:28, appearances:1, totalPaid:0,lastAppearance:{season:1,week:3,club:"New Club",minutes:28} });
});
