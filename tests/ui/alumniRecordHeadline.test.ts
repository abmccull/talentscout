import { describe, expect, it } from "vitest";
import type { AlumniCareerUpdate, AlumniMilestone } from "@/engine/core/types";
import { alumniRecordHeadline } from "@/components/game/alumniRecordHeadline";

const injury: AlumniCareerUpdate = {
  type: "injury", season: 17, week: 27, description: "Picked up an injury. Expected 2 weeks out.",
};
const goal: AlumniMilestone = {
  type: "firstGoal", sourceId: "first-goal-match", season: 7, week: 3, description: "First tracked senior goal.", notified: true,
};

describe("alumni card headlines", () => {
  it("dates a retired player's historical injury while retaining its original wording", () => {
    const record = { careerUpdates: [injury], milestones: [goal] };
    expect(alumniRecordHeadline({ ...record, currentStatus: "retired" })).toBe(
      "Archived update · Season 17, Week 27 · Legacy entry (source unavailable): Picked up an injury. Expected 2 weeks out.",
    );
    expect(alumniRecordHeadline({ ...record, currentStatus: "firstTeam" })).toBe(
      "Latest update · Season 17, Week 27 · Legacy entry (source unavailable): Picked up an injury. Expected 2 weeks out.",
    );
  });

  it("uses a later milestone's own date when it follows the most recent career update", () => {
    expect(alumniRecordHeadline({
      currentStatus: "retired", careerUpdates: [injury], milestones: [{ ...goal, season: 18 }],
    })).toBe("Archived update · Season 18, Week 3 · First tracked senior goal.");
  });

  it("labels an undated historical update without borrowing the milestone date", () => {
    const undated = { type: "injury", description: injury.description } as AlumniCareerUpdate;
    expect(alumniRecordHeadline({
      currentStatus: "retired", careerUpdates: [undated], milestones: [goal],
    })).toBe("Archived update · Date unknown · Legacy entry (source unavailable): Picked up an injury. Expected 2 weeks out.");
    expect(alumniRecordHeadline({ currentStatus: "retired", careerUpdates: [], milestones: [] })).toBeNull();
  });
});
