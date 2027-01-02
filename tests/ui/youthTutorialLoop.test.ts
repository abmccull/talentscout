import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { getYouthGuidedMilestones } from "@/components/game/tutorial/guidedSession";
import {
  createEmptyGuidedMilestones,
  getDiscoveryHookMilestoneOrder,
  useTutorialStore,
} from "@/stores/tutorialStore";

const YOUTH_SCREEN_SOURCES: Record<string, string[]> = {
  observation: [
    "src/components/game/ObservationScreen.tsx",
    "src/components/game/ReflectionScreen.tsx",
    "src/components/game/observation/ObservationPitch.tsx",
    "src/components/game/observation/FieldVisitReader.tsx",
  ],
  openingDiscovery: ["src/components/game/OpeningDiscoveryScreen.tsx"],
  reportWriter: [
    "src/components/game/ReportWriter.tsx",
    "src/components/game/report-writer/ReportFinalReview.tsx",
  ],
  calendar: ["src/components/game/CalendarScreen.tsx"],
};

function sourceMentionsTutorialId(files: string[], target: string): boolean {
  return files.some((file) => {
    const contents = readFileSync(join(process.cwd(), file), "utf8");
    return contents.includes(`"${target}"`) || contents.includes(`\`${target}\``);
  });
}

beforeEach(() => {
  useTutorialStore.setState({
    dismissed: false,
    guidedSessionActive: false,
    guidedSessionForcedReplay: false,
    guidedSessionCompleted: false,
    guidedSessionKind: "discoveryHook",
    guidedMilestones: createEmptyGuidedMilestones(),
    currentGuidedTask: null,
  });
});

describe("youth day-to-day guided loop", () => {
  it("encodes Watch, discovery, first assessment, then Planner from a fresh start", () => {
    const order = getDiscoveryHookMilestoneOrder();
    expect(order).toEqual([
      "attendedMatch",
      "focusedPlayer",
      "flaggedBreakthrough",
      "completedMatch",
      "resolvedOpeningDiscovery",
      "wroteReport",
      "submittedReport",
      "advancedWeek",
    ]);

    expect(getYouthGuidedMilestones().map(({ id }) => id)).toEqual(order);
    useTutorialStore.getState().startGuidedSession(false, "discoveryHook");

    for (const milestone of order) {
      expect(useTutorialStore.getState().currentGuidedTask).toBe(milestone);
      useTutorialStore.getState().completeMilestone(milestone);
    }

    expect(useTutorialStore.getState().currentGuidedTask).toBeNull();
    expect(useTutorialStore.getState().guidedSessionActive).toBe(false);
    expect(useTutorialStore.getState().guidedSessionCompleted).toBe(true);
  });

  it("points every youth highlight at a real control and drops retired film instructions", () => {
    const milestones = getYouthGuidedMilestones();
    expect(milestones.length).toBeGreaterThan(0);
    const youthCopy = milestones
      .map((milestone) => `${milestone.mentorText} ${milestone.mentorTextFreelance}`)
      .join("\n");
    expect(youthCopy).not.toMatch(/step through|frame transcript|Mark this frame|write the name down|File the name/i);

    for (const milestone of milestones) {
      const targets = typeof milestone.target === "string"
        ? [milestone.target]
        : [...milestone.target];
      expect(targets.length).toBeGreaterThan(0);
      const files = YOUTH_SCREEN_SOURCES[milestone.screen];
      expect(files, `${milestone.id} claims unknown screen ${milestone.screen}`).toBeDefined();
      const missing = targets.filter((target) => !sourceMentionsTutorialId(files, target));
      expect(missing, `${milestone.id} missing ${missing.join(", ")} on ${milestone.screen}`).toEqual([]);
    }
  });
});
