import type { PhysicalEyeTestClip } from "./touchlineFilmTypes";

export type FootballSide = "left" | "right";

/** In this +Z-facing asset, the socket suffixed R is on the athlete's anatomical left. */
export const oppositeSide = (side: FootballSide): FootballSide => side === "right" ? "left" : "right";

/** Translate a saved side to the socket convention shared by the rig and the original pitch authoring tools. */
export function rigSideForFilm(clip: PhysicalEyeTestClip, side: FootballSide): FootballSide {
  return clip.v === 3 && clip.sideConvention === "anatomical" ? oppositeSide(side) : side;
}

/** Preserve the side of uncatalogued background shirts even on a new, anatomically labelled recording. */
export function actorContactSide(clip: PhysicalEyeTestClip, actor: { id: string; shirt: number }): FootballSide {
  const legacy = actor.shirt % 2 ? "right" : "left";
  return clip.contactFeet?.[actor.id] ?? rigSideForFilm(clip, legacy);
}
