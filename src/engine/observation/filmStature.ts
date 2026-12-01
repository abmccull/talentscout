import type { FilmBodyFrame } from "./filmBodyFrame";

export function athleteIdentityHash(identity: string) {
  return Array.from(identity).reduce((hash, c) => Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
}

/** Keep the recorder's reach and the skinned athlete on the same saved dimensions. */
export function appearanceDraws(identity: number) {
  let state = identity >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let value = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
  };
}

export const bodyMaturity = (frame: FilmBodyFrame) => frame === "slight" ? .14 : frame === "filledOut" ? 1 : .62;
export const statureScale = (firstDraw: number, maturity: number) => .949 + firstDraw * .112 - .086 * (1 - maturity);
