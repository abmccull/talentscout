import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { openReputationJournal, recordReputationChange } from "@/engine/career/reputationJournal";
import { validReputationJournal } from "@/engine/career/reputationJournalValidation";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { generatePerformancePulse, applyPulseConsequences } from "@/engine/career/performancePulse";
import type { DiscoveryRecord } from "@/engine/core/types";
import career from "../fixtures/saves/v5-save-record.json";

const base = career.state as unknown as GameState;
const cause = { id: "placed", label: "Club signed the recommended player", week: 3, season: 1 };

describe("saved personal standing", () => {
  it("retains the effective change at the cap and rejects corrupt history on load", () => {
    const initial = openReputationJournal({ ...base.scout, reputation: 99.5 }, 1, true);
    const scout = recordReputationChange(initial, cause, 2);
    expect(scout.reputationJournal?.entries[0]).toMatchObject({ before: 99.5, after: 100, delta: 0.5 });
    expect(migrateSaveState({ ...base, scout }).scout.reputationJournal).toEqual(scout.reputationJournal);
    expect(recordReputationChange(scout, cause, -2)).toBe(scout);
    const broken = { ...scout.reputationJournal, balance: 95 };
    expect(() => migrateSaveState({ ...base, scout: { ...scout, reputationJournal: broken } })).toThrow(/reputation journal/);
  });

  it("credits a registration in the completed review period once and only to its owner", () => {
    const discovery: DiscoveryRecord = {
      scoutId: base.scout.id, playerId: "prospect", discoveredSeason: 1, discoveredWeek: 1,
      careerSnapshots: [], initialCA: 75, wasWonderkid: false, placementClubId: "academy",
      placementSeason: 2, placementWeek: 8,
    };
    const state = { ...base, currentSeason: 2, currentWeek: 8, discoveryRecords: [
      discovery, discovery, { ...discovery, playerId: "other-agency", scoutId: "another-scout" },
      { ...discovery, playerId: "not-yet-registered", placementWeek: 9 },
    ] };
    const scout = { ...state.scout, performancePulses: [] };
    const pulse = generatePerformancePulse(state, scout);
    expect(pulse.signingSuccess).toBe(1);
    const result = applyPulseConsequences(scout, pulse, 8, 2);
    expect(applyPulseConsequences(result.scout, pulse, 8, 2)).toEqual({ scout: result.scout, messages: [] });
  });

  it("keeps a continuous, bounded history after 200 changes and preserves earlier unknown seasons", () => {
    let scout = openReputationJournal({ ...base.scout, reputation: 25 }, 2, false);
    for (let i = 0; i < 200; i++) {
      scout = recordReputationChange(scout, { ...cause, season: 2, id: String(i) }, i % 2 ? -0.123 : 0.123);
    }
    const journal = scout.reputationJournal!;
    expect(journal.entries).toHaveLength(160);
    expect(journal.sequence).toBe(200);
    expect(journal.seasons).toEqual([{ season: 2 }]);
    expect(validReputationJournal(journal)).toBe(true);
    const entries = journal.entries.map((e, index) => index === 5 ? { ...e, id: journal.entries[0].id } : e);
    expect(validReputationJournal({ ...journal, entries })).toBe(false);
  });
});
