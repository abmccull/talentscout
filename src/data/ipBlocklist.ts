import { createRNG } from "@/engine/rng";
import type { NamePool } from "./types";
import footballIdentities from "./footballIdentityExclusions";

const combiningMarks = new RegExp("\\p{M}", "gu");
const wordSeparators = new RegExp("[^\\p{L}\\p{N}]+", "gu");

/** Normalize spellings for comparison only. The displayed name keeps its original script and accents. */
export function normalizeFootballName(value: string): string {
  return value.normalize("NFKD").toLowerCase()
    .replace(combiningMarks, "")
    .replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ|ð/g, "d")
    .replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ß/g, "ss").replace(/ı/g, "i")
    .replace(/['’‘ʼ`]/gu, "")
    .replace(wordSeparators, " ").trim();
}

export const FORBIDDEN_PLAYER_FULL_NAMES: ReadonlySet<string> = new Set(
  footballIdentities.flatMap(line => line.split("|").map(normalizeFootballName)),
);

// Compound names can be hyphenated, joined or spaced differently across locales.
const joinedNames = new Set([...FORBIDDEN_PLAYER_FULL_NAMES].map(name => name.replaceAll(" ", "")));

export function isForbiddenPlayerFullName(firstName: string, lastName: string): boolean {
  const key = normalizeFootballName(`${firstName} ${lastName}`).replaceAll(" ", "");
  return !key || joinedNames.has(key);
}

// JavaScript \b uses ASCII word boundaries even with /u. A brand embedded
// in an accented name (e.g. Milošević) is still part of that word.
const wholeWord = (pattern: RegExp) => new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}_])(?:${pattern.source})(?![\\p{L}\\p{M}\\p{N}_])`, "iu",
);

export const FORBIDDEN_TRADEMARK_PATTERNS: readonly RegExp[] = [
  wholeWord(/(?:football manager|champions league|premier league|la\s?liga|bundesliga|ligue [12]|major league soccer|efl championship|brasileir[aã]o|liga mx|j[123] league|k league [12]|a-league (?:men|women)|chinese super league|saudi pro league|ballon d['’]or)/u),
  wholeWord(/(?:dstv|hyundai|samsung|adidas|nike|chevrolet|rakuten|unicef|opta|la masia|clairefontaine|moneyball)/u),
  wholeWord(/(?:fifa|uefa|conmebol|concacaf|fa youth cup|dfb-junioren-pokal|fa level [1-5]|(?:caf|afc) u-?(?:15|17|18|19|20|21|23)|generation adidas|coupe gambardella)/u),
  wholeWord(/(?:mino raiola|jorge mendes|pini zahavi|jonathan barnett|marco silva|the athletic|sky sports|bbc sport|l['’][ée]quipe|gazzetta|espn|caa sports?|wasserman|stellar group|base soccer)/u),
  wholeWord(/(?:kicker|marca|milo)/u),
  wholeWord(/(?:ponte preta macaques|guarani indians|paris saint[- ]germain|bayer(?: 04)? leverkusen|supersport united|ulsan hd(?: fc)?|southern arsenal|spire hotspur)/u),
];

/**
 * Keep name repair outside the simulation RNG stream. On a collision,
 * search each column of its regional pool once from a seeded offset. A one-name mod
 * can contain nothing but the forbidden pair, so it needs a finite independent fallback.
 */
export function ensureFictionalPlayerName(
  playerId: string,
  firstName: string,
  lastName: string,
  pool: NamePool,
): { firstName: string; lastName: string } {
  if (!isForbiddenPlayerFullName(firstName, lastName)) return { firstName, lastName };
  const rng = createRNG(`fictional-name:${playerId}`);
  if (pool.lastNames.length) {
    const start = rng.nextInt(0, pool.lastNames.length - 1);
    for (let i = 0; i < pool.lastNames.length; i++) {
      const candidate = pool.lastNames[(start + i) % pool.lastNames.length];
      if (!isForbiddenPlayerFullName(firstName, candidate)) return { firstName, lastName: candidate };
    }
  }
  if (pool.firstNames.length) {
    const start = rng.nextInt(0, pool.firstNames.length - 1);
    for (let i = 0; i < pool.firstNames.length; i++) {
      const candidate = pool.firstNames[(start + i) % pool.firstNames.length];
      if (!isForbiddenPlayerFullName(candidate, lastName)) return { firstName: candidate, lastName };
    }
  }
  return { ...rng.pick(FICTIONAL_FALLBACK_NAMES) };
}

export const FICTIONAL_FALLBACK_NAMES = [
  { firstName: "Arlen", lastName: "Weyford" },
  { firstName: "Emil", lastName: "Vardal" },
  { firstName: "Tomás", lastName: "Valeira" },
  { firstName: "Karim", lastName: "Belhadi" },
  { firstName: "Ivo", lastName: "Kralen" },
  { firstName: "Luan", lastName: "Maravel" },
] as const;
