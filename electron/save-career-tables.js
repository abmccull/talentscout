"use strict";

// Both tables contain many identical shapes and football identifiers in large multi-season careers.
// Table dictionaries belong to the file. Restoring them does not depend on current game content.
const FORMAT = "TSCT1";
const MAX_SCHEMA_WIDTH = 64;
const MAX_DEPTH = 128;
const ownObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const marked = value => Array.isArray(value) && value[0] === FORMAT;
const compactFields = ["players", "matchRatings"];

function invalid() { throw new Error("Invalid compressed career table."); }
function visit(value, depth, onString, onKeys) {
  if (depth > MAX_DEPTH) invalid();
  if (typeof value === "string") onString(value);
  else if (Array.isArray(value)) {
    for (const entry of value) visit(entry, depth + 1, onString, onKeys);
  } else if (ownObject(value)) {
    const keys = Object.keys(value);
    if (keys.length && keys.length <= MAX_SCHEMA_WIDTH) onKeys(JSON.stringify(keys));
    for (const key of keys) visit(value[key], depth + 1, onString, onKeys);
  }
}

function repeated(counts, width) {
  // Longer and more frequent entries receive the shortest dictionary references.
  return [...counts].filter(([, count]) => count > 1)
    .map(([value, count]) => ({ value, gain: (width(value) - 5) * count - width(value) - 1 }))
    .filter(item => item.gain > 0).sort((a, b) => b.gain - a.gain).map(item => item.value);
}

function packTable(raw) {
  // Use the canonical JSON view, including native handling of omitted optional fields and array holes.
  const original = JSON.stringify(raw);
  const data = JSON.parse(original);
  const shapes = new Map(), texts = new Map();
  visit(data, 0, text => {
    if (text.length >= 4) texts.set(text, (texts.get(text) ?? 0) + 1);
  }, shape => shapes.set(shape, (shapes.get(shape) ?? 0) + 1));
  const schemas = repeated(shapes, shape => shape.length);
  const strings = repeated(texts, text => JSON.stringify(text).length);
  const schemaIds = new Map(schemas.map((s, i) => [s, "*" + i.toString(36)]));
  const stringIds = new Map(strings.map((s, i) => [s, "@" + i.toString(36)]));

  function encode(value) {
    if (typeof value === "string") return stringIds.get(value) ?? (value.startsWith("@") ? "@" + value : value);
    if (Array.isArray(value)) {
      const entries = value.map(encode);
      return typeof entries[0] === "string" && entries[0].startsWith("*") ? ["**", ...entries] : entries;
    }
    if (!ownObject(value)) return value;
    const keys = Object.keys(value);
    const id = keys.length <= MAX_SCHEMA_WIDTH && schemaIds.get(JSON.stringify(keys));
    return id ? [id, ...keys.map(key => encode(value[key]))]
      : Object.fromEntries(keys.map(key => [key, encode(value[key])]));
  }
  const packed = [FORMAT, schemas.map(shape => JSON.parse(shape)), strings, encode(data)];
  return JSON.stringify(packed).length < original.length ? packed : raw;
}

function dictionaryIndex(code, dictionary) {
  if (!/^[0-9a-z]{1,8}$/.test(code)) invalid();
  const id = parseInt(code, 36);
  if (id.toString(36) !== code || id >= dictionary.length) invalid();
  return id;
}

function unpackTable(value, charge, copies) {
  if (value.length !== 4) invalid();
  const [, schemas, strings, data] = value;
  if (!Array.isArray(schemas) || !Array.isArray(strings)) invalid();
  charge(schemas.length + strings.length, 0);
  if (!strings.every(s => typeof s === "string") || new Set(strings).size !== strings.length) invalid();
  const widths = schemas.map(keys => {
    if (!Array.isArray(keys) || !keys.length || keys.length > MAX_SCHEMA_WIDTH ||
      !keys.every(key => typeof key === "string") || new Set(keys).size !== keys.length) invalid();
    const width = keys.reduce((sum, key) => sum + key.length, 0);
    charge(keys.length, width);
    return width;
  });

  function decode(node, depth) {
    if (depth > MAX_DEPTH) invalid();
    if (typeof node === "string" && node.startsWith("@")) {
      if (node.startsWith("@@")) return node.slice(1);
      const text = strings[dictionaryIndex(node.slice(1), strings)];
      charge(0, text.length * copies);
      return text;
    }
    if (Array.isArray(node)) {
      const tag = node[0];
      if (typeof tag === "string" && tag.startsWith("*")) {
        if (tag === "**") {
          if (typeof node[1] !== "string" || !node[1].startsWith("*")) invalid();
          return node.slice(1).map(entry => decode(entry, depth + 1));
        }
        const id = dictionaryIndex(tag.slice(1), schemas), keys = schemas[id];
        if (keys.length !== node.length - 1) invalid();
        charge(keys.length * copies, widths[id] * copies);
        return Object.fromEntries(keys.map((key, i) => [key, decode(node[i + 1], depth + 1)]));
      }
      return node.map(entry => decode(entry, depth + 1));
    }
    return ownObject(node) ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, decode(v, depth + 1)])) : node;
  }
  return decode(data, 0);
}

function ratingStateSchemaVersion(state) {
  return ownObject(state) && compactFields.some(key => marked(state[key])) ? 7 : 6;
}

function packCareerTables(state) {
  const packed = { ...state };
  for (const key of compactFields) {
    if (ownObject(state[key]) || (key === "matchRatings" && Array.isArray(state[key]) && state[key][0] === "TSMR1")) {
      packed[key] = packTable(state[key]);
    }
  }
  return ratingStateSchemaVersion(packed) === 7 ? packed : state;
}

function unpackCareerTables(state, charge) {
  if (ratingStateSchemaVersion(state) !== 7) return state;
  const restored = { ...state };
  for (const key of compactFields) {
    if (!marked(state[key])) continue;
    // A ratings table can also supply a fixture mirror. Bound both materializations.
    const table = unpackTable(state[key], charge, key === "matchRatings" ? 2 : 1);
    if (!ownObject(table) && !(key === "matchRatings" && Array.isArray(table) && table[0] === "TSMR1")) invalid();
    restored[key] = table;
  }
  return restored;
}

module.exports = { packCareerTables, unpackCareerTables, ratingStateSchemaVersion };
