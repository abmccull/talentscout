import { expect, it } from "vitest";
import type { GameState, ScoutReport } from "@/engine/core/types";
import type { ProspectBackingCase } from "@/engine/core/types/prospectBacking";
import { backingRegistrationTiming, seniorReferralDeadline } from "@/engine/reports/backingRegistrationTiming";

const date = (season: number, week: number) => ({ season, week });
const item = { id: "original", ownerClubId: "seller" } as ProspectBackingCase;
const state = (week: number, report?: Partial<ScoutReport>) => ({
  currentSeason: 1, currentWeek: week, fixtures: { last: { season: 1, week: 46 } },
  reports: report ? { filed: report } : {},
}) as unknown as GameState;

it("holds a new second referral through two real registration weeks across a 46-week season", () => {
  const s = state(24);
  expect(seniorReferralDeadline(s)).toEqual(date(1, 40));
  expect(backingRegistrationTiming(s, item)).toEqual({
    status: "waiting", opens: date(2, 1), closes: date(2, 8), deadline: date(2, 2), firstPossible: date(2, 1),
  });
  expect(backingRegistrationTiming(state(9), item)).toEqual({
    status: "waiting", opens: date(1, 20), closes: date(1, 23), deadline: date(1, 25), firstPossible: date(1, 20),
  });
  expect(backingRegistrationTiming(state(23), item)?.status).toBe("open");
  expect(backingRegistrationTiming(s, { ...item, ownerClubId: undefined })).toBeUndefined();
});

it("honors a hard report deadline, including the first available day, and preserves an existing signed-off expiry", () => {
  expect(backingRegistrationTiming(state(24, { decisionDeadlineSeason: 1, decisionDeadlineWeek: 45 }), item, "filed"))
    .toMatchObject({ status: "outOfTime", deadline: date(1, 45) });
  expect(backingRegistrationTiming(state(24, { decisionDeadlineSeason: 2, decisionDeadlineWeek: 1 }), item, "filed"))
    .toMatchObject({ status: "waiting", deadline: date(2, 1) });
  const s = { ...state(24), seniorIntroductions: { sent: { pathway: "transfer", backingCaseId: "original", expires: date(1, 40) } } } as unknown as GameState;
  expect(backingRegistrationTiming(s, { ...item, referralId: "sent" })).toMatchObject({ status: "outOfTime", deadline: date(1, 40) });
});
