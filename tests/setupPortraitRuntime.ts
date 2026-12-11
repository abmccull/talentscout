import { installPortraitRuntime } from "@/engine/players/portraits/portraitRuntime";
import { revealGamePortraits, revealLoadedGamePortraits } from "@/engine/players/portraits/gameIntegration";
import { filmPortraitAppearance } from "@/engine/observation/filmPortraitAppearance";

installPortraitRuntime({
  revealGamePortraits,
  revealLoadedGamePortraits,
  filmPortraitAppearance,
});
