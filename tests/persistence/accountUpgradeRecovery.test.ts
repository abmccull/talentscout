import { beforeEach, expect, it, vi } from "vitest";
import { SupabaseCloudSaveProvider } from "@/lib/supabaseCloudSave";
import { CURRENT_SAVE_SCHEMA_VERSION } from "@/lib/saveEnvelope";
import golden from "../fixtures/saves/v5-save-record.json";

const fake = vi.hoisted(() => ({
  select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(),
  getUser: vi.fn(async () => ({ data: { user: { id: "owner" } }, error: null })),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {
  auth: { getUser: fake.getUser }, from: () => fake,
} }));
const backup = (schemaVersion: number, name: string) => ({ user_id: "owner", slot: golden.slot, name, saved_at: golden.savedAt,
  scout_name: golden.scoutName, season: golden.season, week: golden.week, specialization: golden.specialization,
  reputation: golden.reputation, state: { ...golden, schemaVersion } });
beforeEach(() => { fake.select.mockReturnValue(fake); fake.eq.mockReturnValue(fake); });

it("recovers the newest valid, owner-matched upgrade source without bypassing a future version", async () => {
  const cloud = new SupabaseCloudSaveProvider("owner"), early = backup(5, "Before fieldwork"), later = backup(6, "Before large save");
  const read = (large: unknown, first: unknown, archive?: unknown, worldHistory?: unknown, loanReport?: unknown) => {
    fake.maybeSingle.mockResolvedValueOnce({ data: { large_save_previous: large, fieldwork_previous: first,
      archive_save_previous: archive, world_history_save_previous: worldHistory, loan_report_save_previous: loanReport }, error: null });
    return cloud.readFieldworkBackup(golden.slot);
  };
  expect((await read(later, early))?.name).toBe(later.name);
  expect((await read(later, early, backup(7, "Before career archive")))?.name).toBe("Before career archive");
  expect((await read(later, early, backup(7, "Before career archive"), backup(8, "Before world history")))?.name).toBe("Before world history");
  expect((await read(later, early, backup(7, "Before career archive"), backup(8, "Before world history"),
    backup(9, "Before loan and report archive")))?.name).toBe("Before loan and report archive");
  expect((await read({ ...later, saved_at: 0 }, early))?.name).toBe(early.name);
  expect((await read({ ...later, user_id: "other" }, early))?.name).toBe(early.name);
  await expect(read({ ...later, state: { ...later.state, schemaVersion: CURRENT_SAVE_SCHEMA_VERSION + 1 } }, early)).rejects.toMatchObject({ code: "FUTURE_VERSION" });
  await expect(read({ ...later, saved_at: 0 }, { ...early, user_id: "other" })).rejects.toMatchObject({ code: "CORRUPT_SAVE" });
});

it("finds the v7 recovery field on the existing v8 database schema", async () => {
  const provider = new SupabaseCloudSaveProvider("owner");
  const source = backup(7, "Before career archive");
  fake.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "42703" } })
    .mockResolvedValueOnce({ data: null, error: { code: "PGRST204" } })
    .mockResolvedValueOnce({ data: { archive_save_previous: source }, error: null });
  await expect(provider.readFieldworkBackup(golden.slot)).resolves.toMatchObject({ name: source.name });
  expect(fake.select).toHaveBeenLastCalledWith("archive_save_previous,large_save_previous,fieldwork_previous");
});
