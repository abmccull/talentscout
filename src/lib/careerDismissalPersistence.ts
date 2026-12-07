import { isCareerDismissal, type CareerDismissal } from "@/engine/career/careerAttempt";
import { getSteam, isSteamRuntimeConfigured } from "@/lib/steam/steamInterface";

let pendingSync: Promise<void> | undefined;

async function activeSteamAccount(): Promise<string | null> {
  if (!isSteamRuntimeConfigured()) return null;
  const steam = getSteam();
  await steam.waitUntilReady?.();
  return await steam.getCloudAccount?.() ?? null;
}

/** A failed remote mirror leaves a durable receipt and retry intent locally. */
export async function retrySteamCareerDismissals(): Promise<void> {
  if (!isSteamRuntimeConfigured()) return;
  if (pendingSync) return pendingSync;
  pendingSync = (async () => {
    const account = await activeSteamAccount().catch(() => null);
    const steam = getSteam();
    if (!account || !steam.isAvailable() || !steam.writeCareerDismissal) return;
    const { getPendingSteamCareerDismissals, acknowledgeSteamCareerDismissal } = await import("@/lib/db");
    for (const receipt of await getPendingSteamCareerDismissals(account)) {
      try {
        const verified = await steam.writeCareerDismissal(receipt, account);
        if (isCareerDismissal(verified) && verified.attemptId === receipt.attemptId) {
          await acknowledgeSteamCareerDismissal(receipt.attemptId, account);
        }
      } catch (error) {
        console.warn("Steam Ironman receipt remains queued:", error);
      }
    }
  })();
  try {
    await pendingSync;
  } finally {
    pendingSync = undefined;
  }
}

/** A dismissal takes effect after the local durable write, even when offline. */
export async function persistCareerDismissal(receipt: CareerDismissal): Promise<CareerDismissal> {
  const { recordLocalCareerDismissal } = await import("@/lib/db");
  const committed = await recordLocalCareerDismissal(receipt);
  if (isSteamRuntimeConfigured()) {
    // If a menu sync was already in flight, run again so it cannot miss this new receipt.
    const previous = pendingSync;
    void (async () => {
      await previous?.catch(() => {});
      await retrySteamCareerDismissals();
    })().catch(error => console.warn("Steam Ironman receipt retry could not start:", error));
  }
  return committed;
}

export async function readCareerDismissal(attemptId: string): Promise<CareerDismissal | null> {
  const { getLocalCareerDismissal, recordLocalCareerDismissal } = await import("@/lib/db");
  const local = await getLocalCareerDismissal(attemptId);
  if (local) return local;
  const account = await activeSteamAccount();
  const steam = getSteam();
  if (!account || !steam.isAvailable() || !steam.readCareerDismissal) return null;
  const remote = await steam.readCareerDismissal(attemptId, account);
  if (!remote) return null;
  if (!isCareerDismissal(remote) || remote.attemptId !== attemptId) {
    throw new Error("Steam returned an invalid Ironman dismissal receipt.");
  }
  return recordLocalCareerDismissal(remote, account);
}
