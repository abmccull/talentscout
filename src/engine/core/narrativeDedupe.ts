/** Start from the seeded choice, then prefer an unused or least recently printed line. */
export function pickFreshNarrative(lines: readonly string[], recent: readonly string[], start: number): string {
  let choice = lines[start % lines.length];
  let oldest = recent.lastIndexOf(choice);
  for (let offset = 1; oldest >= 0 && offset < lines.length; offset++) {
    const candidate = lines[(start + offset) % lines.length];
    const last = recent.lastIndexOf(candidate);
    if (last < oldest) {
      choice = candidate;
      oldest = last;
    }
  }
  return choice;
}
