import type { FieldVisitAccount } from "./account";

import { isFieldArea, openingFieldArea } from "./areas";

/** Lightweight envelope check. Opening the save chooser must not load the football catalogue. */
export function isFieldVisitAccount(value: unknown): value is FieldVisitAccount {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<FieldVisitAccount>;
  if (
    v.version !== 1 ||
    (v.catalogueVersion !== undefined && (!Number.isSafeInteger(v.catalogueVersion) || v.catalogueVersion < 1)) ||
    typeof v.sourceId !== "string" ||
    !v.sourceId ||
    !Array.isArray(v.participants) ||
    !Array.isArray(v.spells) ||
    !Array.isArray(v.witnessed)
  )
    return false;
  const { participants, spells, witnessed } = v;
  if (
    !participants.every(
      (p, i) =>
        p &&
        p.alias === i + 1 &&
        typeof p.label === "string" &&
        (p.side === "Home" || p.side === "Away") &&
        Number.isInteger(p.shirt) &&
        p.shirt > 0 &&
        (p.playerId === undefined || typeof p.playerId === "string"),
    )
  )
    return false;
  const shirt = (alias: unknown) =>
    Number.isInteger(alias) ? participants.find((p) => p.alias === alias) : undefined;
  if (v.nextArea !== undefined && (!isFieldArea(v.nextArea) || v.nextFocus !== null)) return false;
  if (v.nextFocus !== null && !shirt(v.nextFocus)) return false;
  if (
    v.source &&
    (typeof v.source.country !== "string" ||
      (v.source.publishedSheet !== undefined && typeof v.source.publishedSheet !== "string"))
  )
    return false;
  if (
    v.fieldIdentityIndex &&
    !Object.entries(v.fieldIdentityIndex).every(([alias, id]) => shirt(Number(alias)) && typeof id === "string")
  )
    return false;
  if (
    !spells.every(
      (s) =>
        s &&
        Number.isInteger(s.minute) &&
        s.minute >= 0 &&
        Array.isArray(s.incidents) &&
        s.incidents.every(
          (i) =>
            i &&
            i.version === 1 &&
            typeof i.problemId === "string" &&
            [i.actorId, i.partnerId, i.opponentId].every((id) => typeof id === "string" && shirt(Number(id))) &&
            new Set([i.actorId, i.partnerId, i.opponentId]).size === 3 &&
            (i.resolution === 0 || i.resolution === 1),
        ) &&
        (!s.times ||
          (Array.isArray(s.times) &&
            s.times.length === s.incidents.length &&
            s.times.every((t) => Number.isInteger(t) && t >= 0))),
    )
  )
    return false;
  const windows = new Set<number>();
  for (const w of witnessed) {
    if (
      !w ||
      !Number.isInteger(w.phaseIndex) ||
      !spells[w.phaseIndex] ||
      windows.has(w.phaseIndex) ||
      (w.area !== undefined && (!isFieldArea(w.area) || w.focus !== null)) ||
      (w.focus !== null && !shirt(w.focus)) ||
      !Array.isArray(w.facts) ||
      !w.facts.length
    )
      return false;
    windows.add(w.phaseIndex);
    const spell = spells[w.phaseIndex];
    for (const f of w.facts) {
      if (
        !f ||
        f.sourceId !== v.sourceId ||
        f.phaseIndex !== w.phaseIndex ||
        !Number.isInteger(f.minute) ||
        !(f.minute === spell.minute || spell.times?.includes(f.minute)) ||
        typeof f.text !== "string" ||
        typeof f.factId !== "string" ||
        !f.factId.startsWith(`field:${v.sourceId}:${w.phaseIndex}:`)
      )
        return false;
      if (f.subject) {
        const p = shirt(f.subject.alias);
        if (w.focus === null ? f.vantage !== "wide" : w.focus !== f.subject.alias || f.vantage === "wide")
          return false;
        if (
          !p ||
          p.playerId !== f.subject.playerId ||
          p.label !== f.subject.label ||
          !f.problemId ||
          (w.area !== undefined && openingFieldArea(f.problemId) !== w.area) ||
          !["actor", "partner", "opponent", "wide"].includes(f.vantage ?? "")
        )
          return false;
        if (
          !spell.incidents.some(
            (i) =>
              i.problemId === f.problemId &&
              (f.vantage === "wide" || f.vantage === "actor"
                ? i.actorId
                : f.vantage === "partner"
                  ? i.partnerId
                  : i.opponentId) === String(p.alias),
          )
        )
          return false;
      } else if (f.problemId || f.vantage || !f.factId.endsWith(":quiet")) return false;
      if (f.others && (!Array.isArray(f.others) || !f.others.every((o) => o && shirt(o.alias)?.label === o.label &&
        (o.part === undefined || ["Main action", "Supporting player", "Opponent"].includes(o.part)))))
        return false;
    }
  }
  return true;
}
