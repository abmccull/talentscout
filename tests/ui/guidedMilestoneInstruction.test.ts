import { describe, expect, it, vi } from "vitest";

import { getGuidedMilestoneInstruction } from "@/components/game/tutorial/guidedMilestoneInstruction";

vi.mock("@/stores/gameStore", () => ({
  useGameStore: { getState: () => ({ gameState: { scout: { primarySpecialization: "youth" } } }) },
}));

import { getCompletedCount, getTotalCount, getYouthGuidedMilestones } from "@/components/game/tutorial/guidedSession";

describe("guided milestone blocker copy", () => {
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

  it("invites an honest flag from the first phase", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "flaggedBreakthrough",
      currentScreen: "observation",
      observationState: "active",
      observationPhaseIndex: 0,
    })).toBe("Choose a shirt and frame to mark what you saw. You can also leave this passage open.");
  });

  it("keeps classification neutral in later phases", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "flaggedBreakthrough",
      currentScreen: "observation",
      observationState: "active",
      observationPhaseIndex: 1,
    })).toBe("Choose a shirt and frame to mark what you saw. You can also leave this passage open.");
  });

  it("names the exact reflection action when the session is blocked there", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "reflection",
    })).toBe("Select Complete Reflection to lock the read and the remaining doubt.");
  });

  it("names the mandatory half-time decision before phase advance", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "active",
      observationIsHalfTime: true,
      observationHalftimeApproach: null,
    })).toBe("Choose whether to confirm, challenge, or broaden your watch for the second half.");

    expect(getGuidedMilestoneInstruction({
      milestoneId: "completedMatch",
      currentScreen: "observation",
      observationState: "active",
      observationIsHalfTime: true,
      observationHalftimeApproach: "challenge",
    })).toBe("Continue to the next passage and look for something that could change your first impression.");
  });

  it("names the discovery call between Watch complete and the first report", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "resolvedOpeningDiscovery",
      currentScreen: "openingDiscovery",
      isYouthDiscoveryHook: true,
    })).toBe("Choose who hears the name: keep it private, call a club, or ask your source to verify.");
  });

  it("names File initial assessment on the youth first-report path", () => {
    expect(getGuidedMilestoneInstruction({
      milestoneId: "submittedReport",
      currentScreen: "reportWriter",
      isYouthDiscoveryHook: true,
    })).toBe("Select File initial assessment once the five decisions are ready.");

    expect(getGuidedMilestoneInstruction({
      milestoneId: "wroteReport",
      currentScreen: "reportWriter",
      isYouthDiscoveryHook: true,
    })).toMatch(/five assessment decisions/i);
  });
});
