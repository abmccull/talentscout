import { describe, expect, it } from "vitest";
import { resolvePendingFeaturedActivity } from "@/components/game/calendar/pendingFocus";
import type { Activity, Player } from "@/engine/core/types";

describe("calendar pending focus", () => {
  it("places the chosen alternative video or study appointment for one day", () => {
    const footage: Activity = { type: "watchVideo", slots: 1, description: "Youth footage",
      targetPool: [{ id: "video-school", name: "School games" }] };
    const study: Activity = { type: "study", slots: 1, description: "Study" };
    expect(resolvePendingFeaturedActivity([footage, study], { type: "watchVideo", targetId: "video-school",
      label: "Scout a different player", excludeFromFootage: "original" })).toMatchObject({
        type: "watchVideo", slots: 1, targetId: "video-school", excludeFromFootage: "original", targetPool: undefined });
    expect(resolvePendingFeaturedActivity([footage, study], { type: "study", label: "Study" })).toEqual(study);
  });
  it("requires an exact type and target match for dashboard planner focus", () => {
    const activities: Activity[] = [
      {
        type: "trainingVisit",
        slots: 1,
        targetId: "player-1",
        description: "Visit training",
      },
      {
        type: "followUpSession",
        slots: 1,
        targetId: "player-1",
        description: "Follow up on the player",
      },
    ];

    expect(resolvePendingFeaturedActivity(activities, {
      type: "followUpSession",
      targetId: "player-1",
      label: "Review planner",
    })?.type).toBe("followUpSession");

    expect(resolvePendingFeaturedActivity(activities, {
      type: "networkMeeting",
      targetId: "player-1",
      label: "Review planner",
    })).toBeNull();
  });
  it("prefills the requested youth from the pool and follows a signed player from their dossier", () => {
    const pending = { type: "followUpSession", targetId: "p2", label: "Follow-up with Jae",
      eyeTestFollowUp: { markId: "watch-a:p2", condition: "underPressure" as const } };
    const pooled: Activity = { type: "followUpSession", slots: 1, description: "Follow up",
      targetPool: [{ id: "p1", name: "Ben" }, { id: "p2", name: "Jae" }] };
    expect(resolvePendingFeaturedActivity([pooled], pending)).toMatchObject({
      eyeTestFollowUp: pending.eyeTestFollowUp,
      targetId: "p2", targetPool: undefined, description: pending.label,
    });
    const players = { p2: { id: "p2" } as Player };
    const rest: Activity = { type: "rest", slots: 1, description: "Rest" };
    const study: Activity = { type: "study", slots: 1, description: "Study" };
    expect(resolvePendingFeaturedActivity([study, rest], pending, players)?.targetId).toBe("p2");
    expect(resolvePendingFeaturedActivity([study], pending, {})).toBeNull();
    expect(resolvePendingFeaturedActivity([rest], pending, players)).toBeNull();
  });
});
