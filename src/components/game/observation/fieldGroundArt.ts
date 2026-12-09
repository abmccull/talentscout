import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

const ACTIVITY_ART = "/images/backgrounds/activities/";

/** Establish the type of venue without depicting the witnessed play. */
export function fieldGroundArt(ground?: Pick<GroundSnapshot, "setting" | "indoor" | "crowd">): string | undefined {
  if (!ground || ground.indoor) return;
  switch (ground.setting) {
    case "training": return ACTIVITY_ART + "training.png";
    case "academy": return ACTIVITY_ART + "academy.png";
    case "street": return ACTIVITY_ART + "street-football.png";
    case "tournament": return ACTIVITY_ART + (ground.crowd >= 60 ? "youth-festival.png" : "touchline-documentary.webp");
    case "park":
    case "grassroots": return ACTIVITY_ART + "touchline-documentary.webp";
  }
}
