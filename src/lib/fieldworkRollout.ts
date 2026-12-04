/** Compile-time switch for creating new fieldwork records. Existing observations always use their saved format. */
export function fieldworkWritesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_FIELDWORK_WRITES !== "false";
}
