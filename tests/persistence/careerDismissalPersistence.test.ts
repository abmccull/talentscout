import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createCareerAttemptId, type CareerDismissal } from "@/engine/career/careerAttempt";
import { createRunManifest } from "@/engine/run";
import { db, getPendingSteamCareerDismissals, migrateSaveState } from "@/lib/db";
import { persistCareerDismissal, readCareerDismissal, retrySteamCareerDismissals } from "@/lib/careerDismissalPersistence";
import { createSaveProvider } from "@/lib/saveProvider";

const steam = vi.hoisted(() => ({
  account: null as string | null,
  read: vi.fn<(attemptId: string, account: string) => Promise<CareerDismissal | null>>(),
  write: vi.fn<(receipt: CareerDismissal, account: string) => Promise<CareerDismissal>>(),
  list: vi.fn(() => Promise.resolve([] as { slot: number; digest: string }[])),
  load: vi.fn(() => Promise.resolve(null as string | null)),
}));

vi.mock("@/lib/steam/steamInterface", () => ({
  isSteamRuntimeConfigured: () => true,
  getSteam: () => ({
    isAvailable: () => Boolean(steam.account),
    getCloudAccount: async () => steam.account,
    readCareerDismissal: steam.read,
    writeCareerDismissal: steam.write,
    listCloudSaveMetadata: steam.list,
    setCloudSave: async () => "verified-revision",
    getCloudSave: steam.load,
  }),
}));

const fixture = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8"));

function ironmanState() {
  const state = migrateSaveState(fixture.state);
  return {
    ...state,
    careerAttemptId: createCareerAttemptId(),
    difficulty: "ironman" as const,
    runManifest: createRunManifest({ ...state.runManifest, difficulty: "ironman", integrity: "ironman" }),
  };
}

function dismissal(attemptId: string): CareerDismissal {
  return { attemptId, reason: "ironman-fired", scoutName: "Alex Vale", clubName: "Riverside", season: 2, week: 40 };
}

it("retries an offline dismissal of a Steam-backed attempt only with the verified account", async () => {
  const state = ironmanState();
  const provider = createSaveProvider();
  steam.account = "account-A";
  await provider.saveState("slot_1", state, "Mirrored career", { waitForCloud: true });
  steam.account = null;
  const receipt = dismissal(state.careerAttemptId);
  const localOnly = dismissal(createCareerAttemptId());
  await persistCareerDismissal(receipt);
  await persistCareerDismissal(localOnly);
  await retrySteamCareerDismissals();
  db.close();
  await db.open();
  expect(await getPendingSteamCareerDismissals("account-A")).toEqual([receipt]);
  expect(await readCareerDismissal(localOnly.attemptId)).toEqual(localOnly);

  steam.account = "account-B";
  await retrySteamCareerDismissals();
  expect(steam.write).not.toHaveBeenCalled();

  steam.account = "account-A";
  steam.write.mockRejectedValueOnce(new Error("Device lost its connection."));
  steam.write.mockResolvedValueOnce(receipt);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await retrySteamCareerDismissals();
    expect(await getPendingSteamCareerDismissals("account-A")).toEqual([receipt]);
    await retrySteamCareerDismissals();
    await retrySteamCareerDismissals();
    expect(await getPendingSteamCareerDismissals("account-A")).toEqual([]);
    expect(steam.write.mock.calls).toEqual([[receipt, "account-A"], [receipt, "account-A"]]);
  } finally {
    warn.mockRestore();
  }
});

it("links an accepted verified Steam read to the original account", async () => {
  const state = ironmanState();
  steam.account = "read-account";
  steam.list.mockResolvedValueOnce([{ slot: 2, digest: "verified-revision" }]);
  steam.load.mockResolvedValueOnce(JSON.stringify({ ...fixture, slot: 2, state }));
  const result = await createSaveProvider().loadFromSource("slot_2", "steam");
  expect(result?.source).toBe("steam");

  steam.account = null;
  const receipt = dismissal(state.careerAttemptId);
  await persistCareerDismissal(receipt);
  expect(await getPendingSteamCareerDismissals("read-account")).toEqual([receipt]);
});

it("surfaces a failed Steam receipt check when there is no local receipt", async () => {
  const attemptId = createCareerAttemptId();
  steam.account = "read-account";
  steam.read.mockRejectedValueOnce(new Error("The dismissal history could not be verified."));
  await expect(readCareerDismissal(attemptId)).rejects.toThrow("The dismissal history could not be verified.");
  steam.read.mockResolvedValueOnce(null);
  await expect(readCareerDismissal(attemptId)).resolves.toBeNull();
});
