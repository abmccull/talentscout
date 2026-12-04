import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { savedTrialPair } from "@/engine/finance/independentTrialReceipt";
import type { TrialVacancy } from "@/engine/finance/trialComparisons";
import { TrialReturnRead } from "@/components/game/calendar/TrialReturnRead";
import { TrialReturnReceiptNote } from "@/components/game/calendar/TrialReturnReceipt";
import type { GameState, Observation } from "@/engine/core/types";
import type { FollowUpReading } from "@/engine/observation/watchQuestionDefinitions";

const candidates = [{ id: "left", name: "Marin Vale" }, { id: "right", name: "Dani Rowan" }];
const question = "trial-RB";
const detail = "The runner got goal-side before the far-post delivery.";
const reading: FollowUpReading = {
  season: 1, week: 3, sourceId: "field-visit", footballSourceId: "new-match", evidenceId: "witness",
  observer: "Fran North", place: "Alder Green", detail, direction: "concerns",
};
const first = {
  id: "first", playerId: "left", scoutId: "owner", season: 1, week: 1, context: "liveMatch", matchId: "original",
  flaggedMoments: [{ attribute: "marking", positive: true, description: "Stayed with the runner." }],
} as Observation;
function render(read: FollowUpReading) {
  const state = { scout: {id:"owner"}, players: {}, unsignedYouth: {}, currentSeason: 1, currentWeek: 3,
    observations: { first }, followUpWatchHistory: { left: { [question]: [read] } } } as unknown as GameState;
  return renderToStaticMarkup(createElement(TrialReturnRead, {
    state, position: "RB", deadline: {season: 1, week: 4}, candidates, onReview() {}, onDefer() {},
  }));
}

describe("return evidence at the nomination", () => {
  it("uses the saved pair in the live shortlist and receipt until eligibility or an explicit nominee changes the field", () => {
    const outsider = { id: "third", name: "Jamie Grey" };
    const vacancy: TrialVacancy = { id: "vacancy", kind: "senior", position: "RB", clubId: "home", candidates: [outsider, ...candidates] };
    const state = { currentSeason: 1, currentWeek: 3, scout: { id: "owner" },
      trialComparisons: { vacancy: { reviewerId: "owner", position: "RB", clubId: "home", season: 1, week: 2, candidateIds: ["left", "right"] } } } as unknown as GameState;
    expect(savedTrialPair(state, vacancy)).toEqual(candidates);
    expect(savedTrialPair(state, vacancy, "left")).toEqual(candidates);
    expect(savedTrialPair(state, vacancy, outsider.id)).toBeUndefined();
    expect(savedTrialPair(state, {...vacancy, candidates: [outsider, candidates[0]]})).toBeUndefined();
  });

  it("names both candidates, the witnessed change, its source and the option to leave a trial open", () => {
    const html = render(reading);
    expect(html).toContain("Marin Vale no longer has a clear lead");
    expect(html).toContain("Review Marin Vale");
    expect(html).toContain("Review Dani Rowan");
    expect(html).toContain("Fran North · S1 W3 · Alder Green");
    expect(html.split(detail)).toHaveLength(2);
    expect(html).toContain("Club decision due S1 W4.");
    expect(html).toContain("Keep the trial open and return to the desk");
  });

  it("reports a quiet visit without reversing the first judgment", () => {
    const html = render({...reading, direction: undefined, evidenceId: undefined, detail: "No cross reached the far post."});
    expect(html).toContain("Marin Vale still has the strongest case");
    expect(html).toContain("No cross reached the far post.");
  });

  it("preserves the difference between the evidence leader and the owner's actual nominee in an archived choice", () => {
    const receipt = { nominee: candidates[0], before: candidates[0], after: candidates[1],
      evidence: [{ ...reading, playerId: "right", playerName: "Dani Rowan", detail: "Reached the cross before the runner." }] };
    const html = renderToStaticMarkup(createElement(TrialReturnReceiptNote, {receipt}));
    expect(html).toContain("Evidence when you chose Marin Vale");
    expect(html).toContain("Marin Vale led on the available evidence.");
    expect(html).toContain("Dani Rowan led on the available evidence.");
    expect(html).toContain("Fran North · S1 W3");
    expect(renderToStaticMarkup(createElement(TrialReturnReceiptNote))).toBe("");
  });
});
