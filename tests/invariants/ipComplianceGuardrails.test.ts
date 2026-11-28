import "fake-indexeddb/auto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { getAvailableCountries, loadCountries } from "@/data";
import {
  ensureFictionalPlayerName,
  FICTIONAL_FALLBACK_NAMES,
  FORBIDDEN_PLAYER_FULL_NAMES,
  FORBIDDEN_TRADEMARK_PATTERNS,
  isForbiddenPlayerFullName,
  normalizeFootballName,
} from "@/data/ipBlocklist";
import footballIdentities from "@/data/footballIdentityExclusions";
import type { Club } from "@/engine/core/types";
import { generatePlayer, generateSquad } from "@/engine/players/generation";
import { createRNG } from "@/engine/rng";
import { generateAcademyIntake, generateRegionalYouth } from "@/engine/youth/generation";

const SOURCE_ROOT = join(process.cwd(), "src");
const BASE_CONFIG = {
  ageRange: [17, 25], abilityRange: [40, 130], clubId: "club-test", nationality: "English", position: "CM",
} as const;

// Normalization leaves only letters, digits and spaces. Match complete words so
// an incidental fragment of a common surname does not suppress a line of copy.
const namedPlayersInCopy = new RegExp(
  `(?:^| )(${[...FORBIDDEN_PLAYER_FULL_NAMES].filter(name => name.includes(" ")).join("|")})(?= |$)`,
  "u",
);

function isStoredIdentifier(file: string, text: string, node: ts.Node, parent: ts.Node | undefined, source: ts.SourceFile): boolean {
  if (/^(?:club|league)-[a-z0-9-]+$/.test(text)) return true;
  if (!parent) return false;
  if (text === "moneyball-master" && file === "engine/core/seasonAwards.ts") {
    return ts.isVariableDeclaration(parent) && parent.initializer === node && parent.name.getText(source) === "VALUE_SCOUT_AWARD_ID";
  }
  if (text !== "moneyball" || !ts.isPropertyAssignment(parent) || parent.initializer !== node) return false;
  const key = parent.name.getText(source);
  return (file === "engine/scenarios/scenarioDefinitions.ts" && key === "id") ||
    (file === "engine/career/legacy.ts" && key === "scenarioId");
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.(?:test|spec|d)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("fictional football names and shipped text", () => {
  it("screens player-facing string literals and JSX across game data, engine and UI", () => {
    const violations = new Set<string>();
    for (const path of sourceFiles(SOURCE_ROOT)) {
      const file = relative(SOURCE_ROOT, path).replaceAll("\\", "/");
      if (["data/ipBlocklist.ts", "data/footballIdentityExclusions.ts"].includes(file)) continue;
      const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, false);
      function inspect(node: ts.Node, parent?: ts.Node) {
        if (ts.isStringLiteralLike(node) || ts.isJsxText(node) ||
          node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail) {
          const text = (node as ts.LiteralLikeNode).text.trim();
          // Durable internal IDs are keys used by existing saves. Check the text shown to players.
          if (!isStoredIdentifier(file, text, node, parent, source)) {
            for (const pattern of FORBIDDEN_TRADEMARK_PATTERNS) {
              const matched = text.match(pattern);
              if (matched) {
                const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
                violations.add(`${file}:${line + 1} · ${matched[0]}`);
              }
            }
            const player = /\s/.test(text) ? namedPlayersInCopy.exec(normalizeFootballName(text.replace(/['’]s\b/giu, "")))?.[1] : undefined;
            if (player) {
              const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
              violations.add(`${file}:${line + 1} · ${player}`);
            }
          }
        }
        ts.forEachChild(node, child => inspect(child, node));
      }
      inspect(source);
    }
    expect([...violations].sort()).toEqual([]);
  }, 30_000);

  it("matches standalone brands without treating accents as word boundaries", () => {
    const containsBrand = (text: string) => FORBIDDEN_TRADEMARK_PATTERNS.some(pattern => pattern.test(text));
    expect(containsBrand("Milošević")).toBe(false);
    expect(containsBrand("Milo" + "\u0301" + "sević")).toBe(false);
    expect(containsBrand("Milo U-15 Championship")).toBe(true);
    expect(containsBrand("Sponsored by MILO.")).toBe(true);
  });

  it("keeps each native and foreign pool distinct and free of the audited player-specific names", async () => {
    const countries = await loadCountries(getAvailableCountries());
    const excluded = new Set("Sterling|Saka|Bellingham|Rice|Alexander-Arnold|Sancho|Rooney|Gerrard|Lampard|Beckham|Kane|Rashford|Ødegaard|Odegaard|Timber|Havertz|Mbappé|Messi|Neymar|Ronaldo|Musiala|Pedri|Gavi|Vinicius|Endrick".split("|").map(normalizeFootballName));
    const violations = new Set<string>();
    for (const country of countries) {
      for (const [region, pool] of Object.entries({ native: country.nativeNamePool, ...country.foreignNamePools })) {
        for (const column of [pool.firstNames, pool.lastNames]) {
          const seen = new Set<string>();
          for (const name of column) {
            const key = normalizeFootballName(name);
            if (seen.has(key) || excluded.has(key)) violations.add(`${country.key}/${region} · ${name}`);
            seen.add(key);
          }
        }
      }
    }
    expect([...violations].sort()).toEqual([]);
  });

  it("recognizes distinct active and historic identities, aliases, accents, hyphens and native script", () => {
    expect(new Set(footballIdentities.map(line => normalizeFootballName(line.split("|")[0]))).size).toBeGreaterThanOrEqual(500);
    for (const [first, last] of [
      ["  Kylian", "Mbappe\u0301 "], ["Martin", "ØDEGAARD"], ["Trent", "AlexanderArnold"],
      ["Heung Min", "Son"], ["손", "흥민"], ["Lionel Andrés", "Messi"], ["Neymar", "Jr."],
      ["Edson Arantes", "do Nascimento"], ["N’Golo", "Kanté"], ["Raheem", "Sterling"],
    ]) expect(isForbiddenPlayerFullName(first, last)).toBe(true);
    expect(isForbiddenPlayerFullName("Declan", "Maravel")).toBe(false);
    for (const name of FICTIONAL_FALLBACK_NAMES) expect(isForbiddenPlayerFullName(name.firstName, name.lastName)).toBe(false);
  });

  it("prefers a regional alternative, can escape a forbidden singleton mod pool, and preserves deterministic replay", async () => {
    const collidingPool = { firstNames: ["Raheem"], lastNames: ["Sterling"] };
    const candidates = { firstNames: ["Raheem"], lastNames: ["Sterling", "Trevall"] };
    expect(ensureFictionalPlayerName("player-1", "Raheem", "Sterling", candidates)).toEqual({ firstName: "Raheem", lastName: "Trevall" });
    const config = { ...BASE_CONFIG, ageRange: [18, 18] as [number, number], abilityRange: [80, 80] as [number, number],
      firstName: "Raheem", lastName: "Sterling", namePool: collidingPool };
    const collisionStream = createRNG("direct");
    const cleanStream = createRNG("direct");
    const direct = generatePlayer(collisionStream, config);
    const safe = generatePlayer(cleanStream, { ...config, lastName: "Weyford" });
    expect([direct.id, direct.attributes, collisionStream.next()]).toEqual([safe.id, safe.attributes, cleanStream.next()]);
    expect(generatePlayer(createRNG("direct"), config)).toEqual(direct);
    const [england] = await loadCountries(["england"]);
    const country = { ...england, nativeNamePool: collidingPool };
    const club = country.leagues[0].clubs[0];
    const rng = createRNG("singleton-mod");
    const squad = generateSquad(rng, club, 1, [{ nationality: "English", weight: 1 }], "English", collidingPool);
    const academy = generateAcademyIntake(rng, { ...club, youthAcademyRating: 20 } as Club, country, 1);
    const unsigned = Array.from({ length: 24 }, (_, week) => generateRegionalYouth(rng, country, 1, week + 1, []))
      .flat().map(youth => youth.player);
    expect(academy.length).toBeGreaterThan(0);
    expect(unsigned.length).toBeGreaterThan(0);
    for (const player of [direct, ...squad, ...academy, ...unsigned]) {
      expect(isForbiddenPlayerFullName(player.firstName, player.lastName)).toBe(false);
    }
  });

  it("generates 5,000 senior players across ten seeds and every country's native and foreign pools", async () => {
    const countries = await loadCountries(getAvailableCountries());
    const collisions: string[] = [];
    let generated = 0;
    for (let seed = 0; seed < 10; seed++) {
      const rng = createRNG(`fictional-name-audit-${seed}`);
      for (let n = 0; n < 500; n++) {
        const country = countries[n % countries.length];
        const pools = [[country.nativeNationality, country.nativeNamePool] as const, ...Object.entries(country.foreignNamePools)];
        const [nationality, namePool] = pools[(seed + Math.floor(n / countries.length)) % pools.length];
        const player = generatePlayer(rng, {
          ...BASE_CONFIG, ageRange: [17, 25], abilityRange: [40, 130], namePool, nationality,
        });
        if (isForbiddenPlayerFullName(player.firstName, player.lastName)) collisions.push(`${player.firstName} ${player.lastName}`);
        generated++;
      }
    }
    expect(generated).toBe(5_000);
    expect(collisions).toEqual([]);
  }, 30_000);
});
