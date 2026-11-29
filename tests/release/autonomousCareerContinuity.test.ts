import { afterEach, describe, expect, it, vi } from "vitest";
import { openCareerSetback } from "@/engine/career/recovery";
import type { GameState, ReportListing, ScoutReport } from "@/engine/core/types";
import { migrateSaveState } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";
import golden from "../fixtures/saves/v5-save-record.json";
import {
  createAutonomousCareerTelemetry, driveAutonomousYouthCareerWeek,
  hasVerifiedOpeningTierProgression, listFreshReports,
} from "./autonomousYouthCareerDriver";

const initialStore = useGameStore.getState();
afterEach(() => {
  useGameStore.setState(initialStore, true);
  vi.restoreAllMocks();
});

function snapshot(): GameState {
  return migrateSaveState(structuredClone(golden.state));
}

describe("release career progression", () => {
  it("rejects an unqualified career and accepts earned Tier 2 after a recorded bankruptcy", () => {
    const state = snapshot();
    state.scout.careerTier = 1;
    state.careerChronology!.peakTier = 2;
    const qualified = [{ season: 11, careerTier: 2 }, { season: 12, careerTier: 1 }];
    expect(hasVerifiedOpeningTierProgression(state, qualified)).toBe(false);
    state.finances!.transactions.push({ season: 10, week: 1, amount: 5_400,
      description: "Discharge", referenceId: "distress_bankruptcy_1_10" });
    expect(hasVerifiedOpeningTierProgression(state, qualified)).toBe(false);
    state.finances!.transactions.push({ season: 11, week: 7, amount: 5_400,
      description: "Discharge", referenceId: "distress_bankruptcy_7_11" });
    expect(hasVerifiedOpeningTierProgression(state, qualified)).toBe(true);
    state.careerChronology!.peakTier = 1;
    expect(hasVerifiedOpeningTierProgression(state, [{ season: 11, careerTier: 1 }])).toBe(false);
  });

  it("requires a new bankruptcy after a scout requalifies", () => {
    const state = snapshot();
    state.scout.careerTier = 1;
    state.careerChronology!.peakTier = 2;
    const formerSetback = openCareerSetback({ ...state, currentSeason: 4, currentWeek: 16 },
      { kind: "bankruptcy", previousTier: 2 }).careerRecovery!.current!;
    state.careerRecovery = { version: 1, history: [formerSetback] };
    const seen = [{ season: 11, careerTier: 2 }, { season: 12, careerTier: 1 }];
    expect(hasVerifiedOpeningTierProgression(state, seen)).toBe(false);
    state.careerRecovery.current = { ...formerSetback, triggeredSeason: 11, triggeredWeek: 6 };
    expect(hasVerifiedOpeningTierProgression(state, seen)).toBe(true);

    // A dated promotion inside the same season supersedes its week-one snapshot.
    state.careerChronology!.tierReachedAt[2] = { season: 11, week: 8 };
    expect(hasVerifiedOpeningTierProgression(state, seen)).toBe(false);
    state.careerRecovery.current = { ...formerSetback, triggeredSeason: 11, triggeredWeek: 9 };
    expect(hasVerifiedOpeningTierProgression(state, seen)).toBe(true);
  });

  it("fills fresh listing slots after old nonexclusive sales and records only actual listings", () => {
    const state = snapshot();
    state.scout.careerPath = "independent";
    const report = (id: string) => ({ id, playerId: id, scoutId: state.scout.id,
      qualityScore: 65, submittedSeason: 2, submittedWeek: 7 } as ScoutReport);
    state.reports = Object.fromEntries(["sold", "refused", "fresh", "second"].map((id) => [id, report(id)]));
    state.finances!.reportListings = [{ id: "old", reportId: "sold", isExclusive: false,
      status: "sold", bids: [{ status: "accepted", clubId: "buyer" }] } as ReportListing];
    useGameStore.setState({ gameState: state });
    const act = useGameStore.getState().listReportForSale;
    const submit = vi.fn<typeof act>((...args) => { if (args[0] !== "refused") act(...args); });
    useGameStore.setState({ listReportForSale: submit });
    const telemetry = createAutonomousCareerTelemetry();
    listFreshReports(telemetry);
    expect(submit.mock.calls.map(([id]) => id)).toEqual(["refused", "fresh", "second"]);
    expect(useGameStore.getState().gameState!.finances!.reportListings.map((item) => item.reportId))
      .toEqual(["sold", "fresh", "second"]);
    expect(telemetry.listedReports).toBe(2);
  });

  it("chooses recovery through the Career panel and earns all four quiet weeks", async () => {
    const state = snapshot();
    state.scout.careerTier = 1;
    state.scout.careerPath = "independent";
    const episode = openCareerSetback(state, { kind: "bankruptcy", previousTier: 2 });
    useGameStore.setState({ gameState: episode });
    const telemetry = createAutonomousCareerTelemetry();
    await driveAutonomousYouthCareerWeek(telemetry);
    const current = useGameStore.getState().gameState!.careerRecovery!.current!;
    expect(current).toMatchObject({ status: "active", planId: "stepBack", progress: 1 });
    expect(useGameStore.getState().gameState!.consequenceState.decisions[current.decisionId].selectionKind)
      .toBe("player");
    for (let weeks = 1; weeks < current.target; weeks++) {
      await driveAutonomousYouthCareerWeek(telemetry);
    }
    expect(useGameStore.getState().gameState!.careerRecovery!.current)
      .toMatchObject({ status: "completed", progress: 4, target: 4 });
  });
});
