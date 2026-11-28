import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportReviewScores } from "@/components/game/ReportHistory";

describe("individual report review", () => {
  it("shows both persisted grades for a youth report without any transfer record", () => {
    const markup = renderToStaticMarkup(createElement(ReportReviewScores, {
      report: { attributeAccuracyRating: 95, postTransferRating: 12 },
    }));
    expect(markup).toContain("Validated accuracy: 95/100");
    expect(markup).toContain("Career outcome: 12/100");
  });
  it("keeps a completed accuracy grade visible while the career evidence is pending", () => {
    const markup = renderToStaticMarkup(createElement(ReportReviewScores, {
      report: { attributeAccuracyRating: 100 },
    }));
    expect(markup).toContain("Validated accuracy: 100/100");
    expect(markup).toContain("Career outcome pending competitive evidence");
    expect(markup).not.toContain("Career outcome:");
  });
});
