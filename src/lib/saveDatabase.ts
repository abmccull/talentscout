export const SAVE_DATABASE_NAME = "TalentScoutDB";
export const AUTOSAVE_SLOT = 0;

/** Enumerating databases does not open or create a journal on a first visit. */
export async function hasNoLocalSaveDatabase(): Promise<boolean> {
  try {
    if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return false;
    const databases = await indexedDB.databases();
    return databases.every(({ name }) => typeof name === "string" && name !== SAVE_DATABASE_NAME);
  } catch {
    // Enumeration is optional. Let the regular provider handle restricted storage.
    return false;
  }
}
