import { describe, expect, it } from "vitest";
import { dossierMarketValue } from "@/components/game/player-profile/playerProfileFormatting";
import { calculateMarketValue } from "@/engine/players/generation";

import {
  evidenceOpportunityLabel,
  selectMostRelevantScoutingCase,
  summarizeUnknownAttributes,
} from "@/components/game/player-profile/playerProfilePresentation";

describe("playerProfilePresentation", () => {
  it("keeps latent potential out of youth dossier values across signed and unsigned prospects", () => {
    const prices = [65, 195].map(pa => calculateMarketValue(60, pa, 16, "CM", 50));
    expect(prices[1]).toBeGreaterThan(prices[0]);
    for (const price of prices) {
      expect(dossierMarketValue(16, false, price)).toBe("Unvalued");
      expect(dossierMarketValue(21, false, price)).toBe("Unvalued");
      expect(dossierMarketValue(19, true, price)).toBe("Unvalued");
    }
    expect(dossierMarketValue(24, false, 750_000)).toBe("£750K");
  });

  it("prefers the scouting case with the strongest active professional trail", () => {
    const selected = selectMostRelevantScoutingCase({
      scoutingCases: {
        early: {
          id: "early",
          playerId: "p1",
          scoutId: "s1",
          status: "open",
          reportIds: ["r1"],
          listingIds: [],
          deliveryIds: [],
          decisionIds: [],
          placementReportIds: [],
        },
        active: {
          id: "active",
          playerId: "p1",
          scoutId: "s1",
          status: "reported",
          reportIds: ["r2", "r3"],
          listingIds: [],
          deliveryIds: [],
          decisionIds: ["d1"],
          placementReportIds: [],
          reviewIds: ["review-1"],
          activeReportId: "r3",
          professionalContext: {
            title: "Academy placement",
            centralQuestion: "Can he handle the move?",
            stakeholderRefs: [],
            judgmentDecisionIds: [],
          },
        },
      },
    } as never, "p1");

    expect(selected?.id).toBe("active");
  });

  it("counts repetitive unknown attributes so the UI can collapse them by default", () => {
    const summary = summarizeUnknownAttributes([
      ["Finishing", { value: 12 }],
      ["Crossing", undefined],
      ["Vision", undefined],
    ]);

    expect(summary.visibleCount).toBe(1);
    expect(summary.hiddenCount).toBe(2);
    expect(summary.hiddenLabels).toEqual(["Crossing", "Vision"]);
  });

  it("shows evidence value as a judgment band rather than an optimizer score", () => {
    expect(evidenceOpportunityLabel("high")).toBe("Strong evidence fit");
    expect(evidenceOpportunityLabel("medium")).toBe("Useful evidence fit");
    expect(evidenceOpportunityLabel("low")).toBe("Exploratory evidence");
  });
});
