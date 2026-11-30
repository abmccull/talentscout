import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FiledFrameCitation, ScoutingEvidenceCard } from "@/engine/core/types";
import { isSeparateComparisonWatch } from "@/engine/observation/frameComparison";
import { FiledFrameReview } from "@/components/game/observation/ReportFrameComparison";

const citation: FiledFrameCitation = {
  id: "mark", clipId: "clip", phaseIndex: 1, frameIndex: 2, playerId: "midfielder",
  description: "A square pass reaches the midfielder.", interpretation: "technicalExecution", confidence: "working",
  observedAt: { season: 2, week: 6, dayIndex: 0 },
  still: { viewpoint: "touchline", attackingSide: "dark", shirts: [], ball: [44,57] },
};

function withDate(dayIndex?: number) {
  return { season: 2, week: 6, dayIndex };
}

function formatFrames(original: FiledFrameCitation, challenge: FiledFrameCitation) {
  return renderToStaticMarkup(createElement(FiledFrameReview, { comparison: { original, challenge, verdict: "open" } }));
}

describe("stored frame fidelity", () => {
  it("gives a return passage its actual attacking team and directions on both viewpoints", () => {
    const challenge = { ...citation, id: "return", observedAt: withDate(4), still: { ...citation.still!, attackingSide: "light" as const } };
    expect(formatFrames(citation, challenge)).toContain("Light shirts attack left");
    const behindGoal = { ...challenge, still: { ...challenge.still, viewpoint: "goalEnd" as const } };
    const markup = formatFrames(citation, behindGoal);
    expect(markup).toContain("Dark shirts attack right");
    expect(markup).toContain("Light shirts attack down");
    expect(markup).toContain("Later watch");
    expect(markup).toContain("S2 W6 Fri");
  });

  it("leaves an older still's direction and undated visit order unknown", () => {
    const legacy = { ...citation, observedAt: withDate(), still: { ...citation.still!, attackingSide: undefined } };
    const markup = formatFrames(legacy, { ...legacy, id: "other" });
    expect(markup).toContain("Touchline");
    expect(markup).toContain("Another watch");
    expect(markup).toContain("Frame under review");
    expect(markup).not.toMatch(/shirts attack|Later watch|First impression/);
  });

  it("rejects Monday as a follow-up to Friday while allowing independent visits with unknown order", () => {
    const a = { playerId: "midfielder", watchSourceId: "return-game:a", observedAt: withDate(0) } as ScoutingEvidenceCard;
    const b = { ...a, watchSourceId: "fixture:b", observedAt: withDate(4) };
    expect(isSeparateComparisonWatch(a,b)).toBe(true);
    expect(isSeparateComparisonWatch(b,a)).toBe(false);
    expect(isSeparateComparisonWatch(b,{ ...a, observedAt: withDate() })).toBe(true);
    expect(isSeparateComparisonWatch(b,{ ...a, watchSourceId: b.watchSourceId })).toBe(false);
  });
});
