import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OtherPlayerApproaches, ReserveDeadlines } from "@/components/game/agency/OtherPlayerApproaches";
import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";

const playerId = "mason";
const row = { id: "delivered-1", clubId: "kingsmead", clubName: "Kingsmead",
  sent: { season: 1, week: 23 }, expires: { season: 1, week: 28 } };
const quote: AgencyPlacementQuote = {
  id: "written-1", sourceId: row.id, clubId: row.clubId, playerId, quoted: row.sent,
  pathway: "firstTeam", choice: "upside", label: "Breakthrough upside",
  clauses: [
    { id: "fee", kind: "registration", amount: 9000, windowSeasons: 1 },
    { id: "later-sale", kind: "firstResale", amount: 20000, rate: .025, cap: 20000, windowSeasons: 3 },
  ],
};

function render(quoted?: AgencyPlacementQuote) {
  return renderToStaticMarkup(createElement(OtherPlayerApproaches, {
    playerId, playerName: "Mason", approaches: [{ ...row, quoted }],
  }));
}

describe("Other open player approaches", () => {
  it("shows the recorded fee and dates separately from the conditional resale", () => {
    const html = render(quote);
    expect(html).toContain("Kingsmead");
    expect(html).toContain("£9,000 on registration");
    expect(html).toContain("S1 W23");
    expect(html).toContain("S1 W28");
    expect(html).toMatch(/<details>.*Contingent fees.*2\.5%.*£20,000.*3 seasons.*<\/details>/);
    expect(html).not.toContain("£29,000");
  });

  it("leaves money undisclosed when the original quote is missing or belongs to a different delivery", () => {
    for (const issued of [undefined, { ...quote, sourceId: "another-delivery" }, { ...quote, playerId: "someone-else" },
      { ...quote, clubId: "other-club" }]) {
      const html = render(issued);
      expect(html).toContain("Registration fee undisclosed");
      expect(html).toContain("Contingent fees undisclosed");
      expect(html).not.toContain("£");
    }
  });
});


describe("Reserve deadlines", () => {
  const primary = { clubName: "Kingsmead", expires: { season: 1, week: 23 } };
  it("warns when the original office can outlast the second club's case", () => {
    const html = renderToStaticMarkup(createElement(ReserveDeadlines, {
      primary, secondClub: "Cherwell Meadow", caseEnds: { season: 1, week: 14 },
    }));
    expect(html).toContain("case for Cherwell Meadow");
    expect(html).toContain("S1 W14");
    expect(html).toContain("Kingsmead can take until S1 W23");
    expect(html).toContain("Waiting could cost you");
  });

  it("uses the earliest binding report or call and omits a clash if the first office is due earlier", () => {
    const props = { primary, secondClub: "Cherwell Meadow", caseEnds: { season: 2, week: 4 },
      reportEnds: { season: 2, week: 2 }, sourceEnds: { season: 1, week: 31 } };
    const fromSource = renderToStaticMarkup(createElement(ReserveDeadlines, props));
    expect(fromSource).toContain("trial call for Cherwell Meadow");
    expect(fromSource).toContain("S1 W31");
    expect(fromSource).not.toContain("Waiting could cost you");
    const fromReport = renderToStaticMarkup(createElement(ReserveDeadlines, { ...props, reportEnds: { season: 1, week: 13 } }));
    expect(fromReport).toContain("report for Cherwell Meadow");
    expect(fromReport).toContain("S1 W13");
    expect(fromReport).toContain("Waiting could cost you");
  });
});
