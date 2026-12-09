"use strict";

// Pure JSON codec shared by the renderer and Electron. Per-match property order is
// retained so restoring a save reproduces its original JSON, including custom stats.
const { packCareerTables, unpackCareerTables, ratingStateSchemaVersion } = require("./save-career-tables");
const CURRENT_SAVE_SCHEMA_VERSION = 10;
const SUPPORTED_SAVE_SCHEMA_VERSIONS = Object.freeze([5, 6, 7, 8, 9, 10]);
// Desktop transport and local gzip both cap logical bytes at 96 MiB. Leave room for the enclosing slot header.
const MAX_LEGACY_BODY_BYTES = 96 * 1024 * 1024 - 64 * 1024;
// The envelope is additive. Older clip formats retain their own independent recording version.
const supportsSaveSchema = version => SUPPORTED_SAVE_SCHEMA_VERSIONS.includes(version);
const FORMAT = "TSMR1";
const PLAYER = -1;
const FIXTURE = -2;
const STATS = -3;
const MAX_RECONSTRUCTED_FIELDS = 8_000_000;
const MAX_REUSED_CHARACTERS = 128 * 1024 * 1024;
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function hasArchivedCareerFacts(state) {
  if (!isObject(state)) return false;
  if (state.archivedObservationText !== undefined) return true;
  if ([state.loanHistory, state.activeLoans].some(rows => Array.isArray(rows) &&
      rows.some(loan => loan?.archivedWageContribution !== undefined))) return true;
  for (const key of ["players", "retiredPlayers", "unsignedYouth"]) {
    const records = state[key];
    if (!isObject(records)) continue;
    for (const id in records) {
      if (!Object.hasOwn(records, id)) continue;
      const player = key === "unsignedYouth" ? records[id]?.player : records[id];
      if (Array.isArray(player?.seasonRatings) && player.seasonRatings.some(Array.isArray)) return true;
    }
  }
  return false;
}

/** Envelope floor for expanded data. Table packing has its own independent version. */
function saveStateSchemaVersion(state) {
  if (Array.isArray(state?.loanHistory) && state.loanHistory.some(Array.isArray)) return 10;
  const reports = state?.reports;
  if (isObject(reports)) {
    for (const id in reports) {
      if (Object.hasOwn(reports, id) && Object.hasOwn(reports[id]?.decisionReceipt ?? {}, "sharesReportObservationIds")) return 10;
    }
  }
  const seasons = state?.worldHistory?.seasons;
  if (Array.isArray(seasons) && seasons.some(year => [year?.clubs, year?.players].some(rows =>
    Array.isArray(rows) && rows.some(Array.isArray)))) return 9;
  return hasArchivedCareerFacts(state) ? 8 : ratingStateSchemaVersion(state);
}

function equalTable(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const keys = Object.keys(left);
  const other = Object.keys(right);
  return keys.length === other.length && keys.every((key, i) => key === other[i] && equalTable(left[key], right[key]));
}

function packLegacyRatings(state) {
  if (!isObject(state) || !isObject(state.matchRatings) || !isObject(state.fixtures)) return state;
  const tables = Object.entries(state.matchRatings);
  if (!tables.length || !tables.every(([, table]) => isObject(table))) return state;
  const players = new Map();
  const schemas = [];
  const schemaIds = new Map();
  function schemaId(keys) {
    const signature = JSON.stringify(keys);
    if (!schemaIds.has(signature)) {
      schemaIds.set(signature, schemas.length);
      schemas.push(keys);
    }
    return schemaIds.get(signature);
  }
  const packedTables = Object.fromEntries(tables.map(([fixtureId, table]) => {
    const rows = Object.entries(table).map(([playerId, rating]) => {
      if (!players.has(playerId)) players.set(playerId, players.size);
      const player = players.get(playerId);
      if (!isObject(rating)) return [player, -1, rating];
      const keys = [];
      const values = [];
      for (const [key, value] of Object.entries(rating)) {
        if (value === undefined) continue;
        if (key === "playerId" && value === playerId) keys.push(PLAYER);
        else if (key === "fixtureId" && value === fixtureId) keys.push(FIXTURE);
        else if (key === "stats" && isObject(value)) {
          keys.push(STATS);
          const stats = Object.keys(value).filter(stat => value[stat] !== undefined);
          values.push([schemaId(stats), ...stats.map(stat => value[stat])]);
        } else {
          keys.push(key);
          values.push(value);
        }
      }
      return [player, schemaId(keys), ...values];
    });
    return [fixtureId, rows];
  }));
  let fixtures = state.fixtures;
  for (const [id, table] of tables) {
    const fixture = fixtures[id];
    if (fixture && equalTable(fixture.playerRatings, table)) {
      if (fixtures === state.fixtures) fixtures = { ...fixtures };
      fixtures[id] = { ...fixture, playerRatings: FORMAT };
    }
  }
  return { ...state, fixtures, matchRatings: [FORMAT, [...players.keys()], schemas, packedTables] };
}

function prepareWireState(state) {
  const archiveSchema = saveStateSchemaVersion(state);
  let packed = packLegacyRatings(state);
  let text = JSON.stringify(packed);
  if (isObject(packed) && ratingStateSchemaVersion(packed) === 6 && text.length > MAX_LEGACY_BODY_BYTES / 3 &&
    (text.length > MAX_LEGACY_BODY_BYTES || new TextEncoder().encode(text).byteLength > MAX_LEGACY_BODY_BYTES)) {
    const extended = packCareerTables(packed);
    // The encoder must never replace a working slot with a career its own expansion guards reject.
    // This extra verification is confined to the oversized generation that actually uses dictionaries.
    if (extended !== packed) {
      unpackRatingState(extended);
      packed = extended;
      text = JSON.stringify(packed);
    }
  }
  return { packed, text, schemaVersion: Math.max(archiveSchema, ratingStateSchemaVersion(packed)) };
}

function packRatingState(state) {
  if (ratingStateSchemaVersion(state) === 7) return state;
  return prepareWireState(state).packed;
}

function serializeRatingState(state) {
  const { text, schemaVersion } = prepareWireState(state);
  return { text, schemaVersion };
}

function invalid() {
  throw new Error("Invalid compressed match ratings.");
}

function packSaveRecord(record) {
  if (!isObject(record) || !supportsSaveSchema(record.schemaVersion)) return record;
  if (ratingStateSchemaVersion(record.state) === 7) {
    const schemaVersion = Math.max(record.schemaVersion, saveStateSchemaVersion(record.state));
    return schemaVersion === record.schemaVersion ? record : { ...record, schemaVersion };
  }
  const { packed: state, schemaVersion: requiredVersion } = prepareWireState(record.state);
  const schemaVersion = requiredVersion > 6 ? Math.max(requiredVersion, record.schemaVersion) : record.schemaVersion;
  return state === record.state && schemaVersion === record.schemaVersion ? record : { ...record, state, schemaVersion };
}

// The native file dialog also accepts arbitrary user JSON. Preserve those files verbatim.
function packSaveFileText(text) {
  let original;
  try {
    original = JSON.parse(text);
  } catch {
    return text;
  }
  const packed = packSaveRecord(original);
  return packed === original ? text : JSON.stringify(packed);
}

function unpackRatingState(state) {
  // The encoded byte ceiling also applies to raw values. Dictionary strings can
  // recur many times in a tiny file, so charge each reconstructed use separately.
  let fieldsRemaining = MAX_RECONSTRUCTED_FIELDS;
  let charactersRemaining = MAX_REUSED_CHARACTERS;
  const charge = (fields, characters) => {
    fieldsRemaining -= fields;
    charactersRemaining -= characters;
    if (fieldsRemaining < 0 || charactersRemaining < 0) invalid();
  };
  state = unpackCareerTables(state, charge);
  if (!isObject(state) || !Array.isArray(state.matchRatings) || state.matchRatings[0] !== FORMAT) return state;
  const [, players, schemas, tables] = state.matchRatings;
  if (!Array.isArray(players) || !players.every(id => typeof id === "string")
    || !Array.isArray(schemas) || !isObject(tables) || !isObject(state.fixtures)) invalid();
  const schemaCosts = schemas.map(keys => {
    if (!Array.isArray(keys)) invalid();
    charge(keys.length, 0);
    const names = keys.map(key => {
      if (key === PLAYER) return "playerId";
      if (key === FIXTURE) return "fixtureId";
      if (key === STATS) return "stats";
      if (typeof key !== "string") invalid();
      return key;
    });
    if (new Set(names).size !== names.length) invalid();
    const chars = names.reduce((total, key) => total + key.length, 0);
    charge(0, chars);
    return { chars, usesPlayer: keys.includes(PLAYER), usesFixture: keys.includes(FIXTURE) };
  });
  const schema = (id) => {
    if (!Number.isSafeInteger(id) || !Array.isArray(schemas[id])) invalid();
    return schemas[id];
  };
  const ratings = Object.fromEntries(Object.entries(tables).map(([fixtureId, rows]) => {
    if (!Array.isArray(rows)) invalid();
    const copies = state.fixtures[fixtureId]?.playerRatings === FORMAT ? 2 : 1;
    charge(rows.length * copies, fixtureId.length);
    const pairs = rows.map(row => {
      if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || typeof players[row[0]] !== "string") invalid();
      const id = players[row[0]];
      charge(1, id.length * copies);
      if (row[1] === -1 && row.length === 3) return [id, row[2]];
      let next = 2;
      const keys = schema(row[1]);
      // At most two ID values can be reconstructed without consuming row cells.
      if (keys.length > row.length || keys.length + 2 < row.length) invalid();
      const cost = schemaCosts[row[1]];
      charge(keys.length * copies, (cost.chars + (cost.usesPlayer ? id.length : 0)
        + (cost.usesFixture ? fixtureId.length : 0)) * copies);
      const fields = keys.map(key => {
        if (key === PLAYER) return ["playerId", id];
        if (key === FIXTURE) return ["fixtureId", fixtureId];
        const value = row[next++];
        if (key === STATS) {
          if (!Array.isArray(value)) invalid();
          const stats = schema(value[0]);
          charge(stats.length * copies, schemaCosts[value[0]].chars * copies);
          if (stats.length + 1 !== value.length || !stats.every(name => typeof name === "string")) invalid();
          return ["stats", Object.fromEntries(stats.map((name, i) => [name, value[i + 1]]))];
        }
        if (typeof key !== "string") invalid();
        return [key, value];
      });
      if (next !== row.length) invalid();
      return [id, Object.fromEntries(fields)];
    });
    const table = Object.fromEntries(pairs);
    if (Object.keys(table).length !== rows.length) invalid();
    return [fixtureId, table];
  }));
  const fixtures = Object.fromEntries(Object.entries(state.fixtures).map(([id, fixture]) => {
    if (fixture?.playerRatings !== FORMAT) return [id, fixture];
    if (!Object.hasOwn(ratings, id)) invalid();
    return [id, { ...fixture, playerRatings: ratings[id] }];
  }));
  return { ...state, fixtures, matchRatings: ratings };
}

module.exports = { CURRENT_SAVE_SCHEMA_VERSION, SUPPORTED_SAVE_SCHEMA_VERSIONS, supportsSaveSchema, packRatingState, packLegacyRatings, serializeRatingState, ratingStateSchemaVersion, saveStateSchemaVersion,
  unpackRatingState, packSaveRecord, packSaveFileText };
