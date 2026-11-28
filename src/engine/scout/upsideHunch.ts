import type { Player, WonderkidTier } from "@/engine/core/types";
import type { RNG } from "@/engine/rng";

/** Produce a fallible opinion. Only the perceived tier leaves the scouting model. */
export function readUpsideHunch(
  rng: RNG,
  player: Pick<Player, "potentialAbility" | "developmentProfile">,
  reliability: number,
  visibleSignal: number,
): WonderkidTier {
  const latentSignal = Math.max(0, Math.min(100, (player.potentialAbility - 60) * 100 / 130));
  const impression = Math.max(0, Math.min(100, visibleSignal));
  const profileSignal = player.developmentProfile === "earlyBloomer" ? 6
    : player.developmentProfile === "lateBloomer" ? 4 : 0;
  const uncertainty = (1 - reliability) * (player.developmentProfile === "volatile" ? 43 : 36);
  const error = (rng.next() * 2 - 1) * uncertainty;
  const flashy = impression >= 60 || player.developmentProfile === "earlyBloomer";
  const falsePositiveRoll = rng.next();
  const falsePositive = flashy && player.potentialAbility < 110 && falsePositiveRoll < (1 - reliability) * 0.18;
  const read = latentSignal * 0.85 + impression * 0.15 + profileSignal + error + (falsePositive ? 28 : 0);
  if (read >= 78) return "generational";
  if (read >= 58) return "worldClass";
  if (read >= 34) return "qualityPro";
  return "journeyman";
}
