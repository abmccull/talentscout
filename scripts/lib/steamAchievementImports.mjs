import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_ROOT = path.resolve(moduleDir, "..", "..");

export const STEAM_ACHIEVEMENT_IMPORT_PATHS = {
  achievementsSource: "src/lib/achievements.ts",
  steamMapSource: "src/lib/steam/achievementMap.ts",
  screenScopeSource: "src/stores/gameScreenScope.ts",
  fullGameImportVdf: "docs/achievements_import.vdf",
  youthEarlyAccessImportVdf: "docs/achievements_import_youth_early_access.vdf",
  youthEarlyAccessManifest: "docs/steam_achievement_scope_youth_early_access.json",
};

function readProjectFile(root, relativePath) {
  return readFileSync(path.resolve(root, relativePath), "utf8");
}

function extractBracketBlock(source, token, openChar, closeChar) {
  const tokenIndex = source.indexOf(token);
  if (tokenIndex === -1) {
    throw new Error(`Could not find token: ${token}`);
  }

  const startIndex = source.indexOf(openChar, tokenIndex + token.length);
  if (startIndex === -1) {
    throw new Error(`Could not find opening ${openChar} for ${token}`);
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = startIndex; index < source.length; index += 1) {
    const char = source[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === openChar) {
      depth += 1;
      continue;
    }

    if (char === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIndex, index + 1);
      }
    }
  }

  throw new Error(`Could not find closing ${closeChar} for ${token}`);
}

function extractTopLevelObjects(arraySource) {
  const objects = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectStart = -1;

  for (let index = 0; index < arraySource.length; index += 1) {
    const char = arraySource[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === "{") {
      if (depth === 0) {
        objectStart = index;
      }
      depth += 1;
      continue;
    }

    if (char === "}") {
      depth -= 1;
      if (depth === 0 && objectStart !== -1) {
        objects.push(arraySource.slice(objectStart, index + 1));
        objectStart = -1;
      }
    }
  }

  return objects;
}

function readQuotedField(block, fieldName) {
  const match = block.match(new RegExp(`\\b${fieldName}:\\s*"([^"]+)"`));
  if (!match) {
    throw new Error(`Missing ${fieldName} in achievement definition block`);
  }
  return match[1];
}

function parseAchievementDefinitions(source) {
  const achievementArray = extractBracketBlock(
    source,
    "export const ACHIEVEMENTS: AchievementDef[] =",
    "[",
    "]",
  );
  const definitions = new Map();

  for (const block of extractTopLevelObjects(achievementArray)) {
    const id = readQuotedField(block, "id");
    if (definitions.has(id)) throw new Error(`Duplicate runtime achievement ID: ${id}`);
    definitions.set(id, {
      id,
      name: readQuotedField(block, "name"),
      description: readQuotedField(block, "description"),
      hidden: /\bhidden:\s*true\b/.test(block),
    });
  }

  return definitions;
}

function parseSteamAchievementMap(source) {
  const mapBlock = extractBracketBlock(
    source,
    "export const STEAM_ACHIEVEMENT_MAP: Record<string, string> =",
    "{",
    "}",
  );
  const map = new Map();

  for (const match of mapBlock.matchAll(/"([^"]+)":\s*"([^"]+)"/g)) {
    if (map.has(match[1])) throw new Error(`Duplicate Steam mapping for achievement: ${match[1]}`);
    map.set(match[1], match[2]);
  }

  return map;
}

function parseUnavailableAchievementIds(source) {
  const setBlock = extractBracketBlock(
    source,
    "export const YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS",
    "[",
    "]",
  );
  return [...setBlock.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

function parseVdfAchievementApiNames(source) {
  return [...source.matchAll(/"name"\s+"([^"]+)"/g)].map((match) => match[1]);
}

function countDuplicates(values) {
  const seen = new Set();
  const duplicates = [];

  for (const value of values) {
    if (seen.has(value) && !duplicates.includes(value)) {
      duplicates.push(value);
      continue;
    }
    seen.add(value);
  }

  return duplicates;
}

function diffAchievementApiNames(expectedApiNames, currentSource) {
  if (currentSource === null) {
    return {
      currentCount: 0,
      expectedCount: expectedApiNames.length,
      currentApiNames: [],
      missing: [...expectedApiNames],
      extra: [],
      duplicates: [],
    };
  }

  const currentApiNames = parseVdfAchievementApiNames(currentSource);
  const duplicates = countDuplicates(currentApiNames);
  const missing = expectedApiNames.filter((apiName) => !currentApiNames.includes(apiName));
  const extra = currentApiNames.filter((apiName) => !expectedApiNames.includes(apiName));

  return {
    currentCount: currentApiNames.length,
    expectedCount: expectedApiNames.length,
    currentApiNames,
    missing,
    extra,
    duplicates,
  };
}

function validateUniqueIds(ids, label, failures) {
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) {
      failures.push(`${label} contains duplicate achievement ID: ${id}`);
      continue;
    }
    seen.add(id);
  }
}

function buildEntries(ids, definitions, steamMap, failures, label) {
  return ids.flatMap((id) => {
    const definition = definitions.get(id);
    if (!definition) {
      failures.push(`${label} references missing achievement definition: ${id}`);
      return [];
    }

    const steamApiName = steamMap.get(id);
    if (!steamApiName) {
      failures.push(`${label} references missing Steam mapping: ${id}`);
      return [];
    }

    return [{
      id,
      steamApiName,
      name: definition.name,
      description: definition.description,
      hidden: definition.hidden,
    }];
  });
}

export function renderSteamAchievementImportVdf(entries) {
  const lines = ["\"achievements\"", "{"];

  entries.forEach((entry, index) => {
    lines.push(`\t"${index + 1}"`);
    lines.push("\t{");
    lines.push(`\t\t"name"\t\t"${entry.steamApiName}"`);
    lines.push('\t\t"display"');
    lines.push("\t\t{");
    lines.push('\t\t\t"name"');
    lines.push("\t\t\t{");
    lines.push(`\t\t\t\t"english"\t\t"${entry.name}"`);
    lines.push("\t\t\t}");
    lines.push('\t\t\t"desc"');
    lines.push("\t\t\t{");
    lines.push(`\t\t\t\t"english"\t\t"${entry.description}"`);
    lines.push("\t\t\t}");
    lines.push("\t\t}");
    lines.push(`\t\t"hidden"\t\t"${entry.hidden ? "1" : "0"}"`);
    lines.push("\t}");
  });

  lines.push("}");
  return `${lines.join("\n")}\n`;
}

export function auditSteamAchievementImports(root = DEFAULT_ROOT) {
  const failures = [];
  const manifest = JSON.parse(
    readProjectFile(root, STEAM_ACHIEVEMENT_IMPORT_PATHS.youthEarlyAccessManifest),
  );
  const achievementsSource = readProjectFile(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.achievementsSource,
  );
  const steamMapSource = readProjectFile(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.steamMapSource,
  );
  const screenScopeSource = readProjectFile(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.screenScopeSource,
  );
  const fullGameImportSource = readProjectFile(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.fullGameImportVdf,
  );
  const fullGameImportAbsolutePath = path.resolve(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.fullGameImportVdf,
  );
  const youthImportAbsolutePath = path.resolve(
    root,
    STEAM_ACHIEVEMENT_IMPORT_PATHS.youthEarlyAccessImportVdf,
  );
  const currentFullGameImportSource = existsSync(fullGameImportAbsolutePath)
    ? readFileSync(fullGameImportAbsolutePath, "utf8")
    : null;
  const currentYouthImportSource = existsSync(youthImportAbsolutePath)
    ? readFileSync(youthImportAbsolutePath, "utf8")
    : null;

  const definitions = parseAchievementDefinitions(achievementsSource);
  const steamMap = parseSteamAchievementMap(steamMapSource);
  const codeReservedIds = parseUnavailableAchievementIds(screenScopeSource);
  // Append new achievements to the import order. Previously configured rows
  // keep their numeric positions when the runtime catalog grows.
  const fullGameScopedIds = manifest.steamImportOrder ?? [];
  const manifestReservedIds = manifest.futureBuildOnlyAchievementIds ?? [];
  const reservedIds = new Set(manifestReservedIds);
  const manifestIncludedIds = fullGameScopedIds.filter((id) => !reservedIds.has(id));

  if (manifest.schemaVersion !== 2) {
    failures.push(`Unsupported manifest schemaVersion: ${manifest.schemaVersion}`);
  }

  validateUniqueIds(manifestIncludedIds, "Youth EA manifest", failures);
  validateUniqueIds(manifestReservedIds, "Future-build manifest", failures);
  validateUniqueIds(fullGameScopedIds, "Steam import order", failures);

  const totalAuditedIds = new Set(fullGameScopedIds);
  for (const id of manifestReservedIds) {
    if (!totalAuditedIds.has(id)) failures.push(`Reserved achievement missing from Steam import order: ${id}`);
  }
  for (const id of definitions.keys()) {
    if (!totalAuditedIds.has(id)) failures.push(`Runtime achievement absent from both manifest groups: ${id}`);
    if (!steamMap.has(id)) failures.push(`Runtime achievement missing its Steam API name: ${id}`);
  }
  for (const id of steamMap.keys()) {
    if (!definitions.has(id)) failures.push(`Steam API mapping has no runtime achievement: ${id}`);
  }
  validateUniqueIds([...steamMap.values()], "Steam API mapping", failures);

  const reservedFromCode = [...codeReservedIds].sort();
  const reservedFromManifest = [...manifestReservedIds].sort();
  if (JSON.stringify(reservedFromCode) !== JSON.stringify(reservedFromManifest)) {
    failures.push(
      "Future-build manifest does not match YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS",
    );
  }

  const youthEntries = buildEntries(
    manifestIncludedIds,
    definitions,
    steamMap,
    failures,
    "Youth EA manifest",
  );
  const reservedEntries = buildEntries(
    manifestReservedIds,
    definitions,
    steamMap,
    failures,
    "Future-build manifest",
  );
  const fullGameEntries = buildEntries(
    fullGameScopedIds,
    definitions,
    steamMap,
    failures,
    "Audited Steam scope",
  );

  const generatedFullGameImportVdf = renderSteamAchievementImportVdf(fullGameEntries);
  const generatedYouthImportVdf = renderSteamAchievementImportVdf(youthEntries);
  const fullGameImportAudit = diffAchievementApiNames(
    fullGameEntries.map((entry) => entry.steamApiName),
    currentFullGameImportSource ?? fullGameImportSource,
  );
  const youthImportAudit = diffAchievementApiNames(
    youthEntries.map((entry) => entry.steamApiName),
    currentYouthImportSource,
  );
  const youthImportApiNames = youthEntries.map((entry) => entry.steamApiName);

  return {
    failures,
    manifest: { ...manifest, youthEarlyAccessAchievementIds: manifestIncludedIds },
    fullGameEntries,
    youthEntries,
    reservedEntries,
    generatedFullGameImportVdf,
    generatedYouthImportVdf,
    currentFullGameImportSource,
    currentYouthImportSource,
    fullGameImportAudit,
    youthImportAudit,
    youthImportApiNames,
    codeReservedIds,
    counts: {
      youthEarlyAccess: manifestIncludedIds.length,
      futureBuildOnly: manifestReservedIds.length,
      auditedSteamScope: totalAuditedIds.size,
      fullGameImportVdf: fullGameScopedIds.length,
    },
  };
}
