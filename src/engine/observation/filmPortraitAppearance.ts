import { resolvePortrait } from "../players/portraits/allocation";
import { bundledPortraitCatalog } from "../players/portraits/bundledCatalog";
import type { PlayerPortraitState, VisualDNA } from "../players/portraits/types";

/** Indices into the existing touchline pigments and fitted hair meshes. */
export interface FilmPortraitAppearance { skin: number; hair: number; cut: number }

export const filmSkinPalette = [0xcf9a73, 0xad7755, 0x84553d, 0xdeae89, 0x73503f, 0xb58467] as const;
export const filmHairPalette = [0x33291f, 0x251e1c, 0x65503b, 0x734d35] as const;

const skin: Record<VisualDNA["skinTone"], number> = {
  veryLight: 3, light: 0, medium: 5, tan: 1, brown: 2, deep: 4,
};
const hair: Record<VisualDNA["hairColor"], number> = {
  black: 1, darkBrown: 0, brown: 2, auburn: 3, darkBlond: 2, blond: 2,
};
// Length and tied styles are absent from the photographic anchors. Choose the
// compact, swept or textured silhouette without inferring a bun or long cut.
const cuts: Record<VisualDNA["hairTexture"], number> = { straight: 0, wavy: 1, curly: 2, coily: 2 };

export function filmPortraitAppearance(ledger: PlayerPortraitState | undefined, playerId: string, age?: number): FilmPortraitAppearance | undefined {
  const reservation = ledger?.reservations["person:v1:" + playerId];
  const displayAge = age ?? reservation?.firstSeenAge;
  if (!reservation?.binding || displayAge === undefined) return undefined;
  const portrait = resolvePortrait(reservation.identity, displayAge, ledger, bundledPortraitCatalog);
  if (portrait.status !== "available") return undefined;
  const anchors = portrait.binding.anchors;
  return { skin: skin[anchors.skinTone], hair: hair[anchors.hairColor], cut: cuts[anchors.hairTexture] };
}
