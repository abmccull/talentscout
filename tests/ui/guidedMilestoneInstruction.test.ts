import { describe, expect, it, vi } from "vitest";

import { getGuidedMilestoneInstruction } from "@/components/game/tutorial/guidedMilestoneInstruction";

vi.mock("@/stores/gameStore", () => ({
  useGameStore: { getState: () => ({ gameState: { scout: { primarySpecialization: "youth" } } }) },
}));

import { getCompletedCount, getTotalCount, getYouthGuidedMilestones } from "@/components/game/tutorial/guidedSession";

describe("guided milestone instructions", () => {
  it("counts only displayed Youth milestones when a saved guide also contains flags from other paths", () => {
    const shown = getYouthGuidedMilestones();
    const saved = JSON.parse(JSON.stringify({
      ...Object.fromEntries(shown.map((step, index) => [step.id, index !== 0])),
      legacyMilestone: true,
      anotherCareerPath: true,
    }));
    expect(getCompletedCount(saved)).toBe(shown.length - 1);
    expect(getTotalCount()).toBe(shown.length);
  });

  it("starts with a visit, gives youth scouts a wider view and ends with week advance", () => {
    const instruction = getGuidedMilestoneInstruction;
    expect(instruction({ milestoneId: "attendedMatch", currentScreen: "observation", isYouthDiscoveryHook: true }))
      .toMatch(/start.*visit/i);
    const focus = { milestoneId: "focusedPlayer", currentScreen: "observation" } as const;
    const youth = instruction({ ...focus, isYouthDiscoveryHook: true });
    expect(youth).toMatch(/follow/i);
    expect(youth).toMatch(/wider view/i);
    expect(instruction(focus)).not.toMatch(/wider view/i);
    expect(instruction({ milestoneId: "advancedWeek", currentScreen: "calendar", isYouthDiscoveryHook: true }))
      .toMatch(/advance.*week/i);
  });

  it.each([
    { phase: 0, youth: false },
    { phase: 1, youth: false },
    { phase: 1, youth: true },
  ])("offers a neutral choice in phase $phase (youth discovery $youth)", ({ phase, youth }) => {
    const guidance = getGuidedMilestoneInstruction({
      milestoneId: "flaggedBreakthrough",
      currentScreen: "observation",
      observationState: youth ? undefined : "active",
      observationPhaseIndex: phase,
      isYouthDiscoveryHook: youth,
    });
    expect(guidance).toMatch(/mark/i);
    expect(guidance).toMatch(/leave.*open/i);
    expect(guidance).not.toMatch(/promising|concerning/i);
  });

  it.each([false, true])("points to the reflection action on a blocked visit (youth discovery %s)", (youth) => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "reflection",
      isYouthDiscoveryHook: youth,
    })).toMatch(/Complete Reflection/i);
  });

  it("names the mandatory half-time decision before phase advance", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "active",
      observationIsHalfTime: true,
      observationHalftimeApproach: null,
    })).toMatch(/confirm.*challenge.*broaden/i);

    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "active",
      observationIsHalfTime: true,
      observationHalftimeApproach: "challenge",
    })).toMatch(/continue.*next passage/i);
  });

  it("names the discovery call between Watch complete and the first report", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "resolvedOpeningDiscovery",
      currentScreen: "openingDiscovery",
      isYouthDiscoveryHook: true,
    })).toMatch(/private.*club.*source.*verify/i);
  });

  it("names File initial assessment on the youth first-report path", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "submittedReport",
      currentScreen: "reportWriter",
      isYouthDiscoveryHook: true,
    })).toMatch(/File initial assessment/i);

    expect(getGuidedMilestoneInstruction({
      milestoneId: "wroteReport",
      currentScreen: "reportWriter",
      isYouthDiscoveryHook: true,
    })).toMatch(/evidence.*untested.*next test.*confidence/i);
  });
});
