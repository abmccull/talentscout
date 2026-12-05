import type { GroundEnclosure, GroundStand, GroundSurface, PitchLayout } from "./observationGroundTypes";

function pitch(
  id: string, pitchName: string, surface: GroundSurface, lengthM: number, widthM: number,
  playersPerSide: number, goalWidthM: number, goalHeightM: number,
  stand: GroundStand, enclosure: GroundEnclosure, boardsInPlay = false,
): PitchLayout {
  return {
    id, pitchName, surface, lengthM, widthM, playersPerSide, goalWidthM, goalHeightM,
    stand, enclosure, boundary: boardsInPlay ? "boards" : "touchline", indoor: enclosure === "hall",
  };
}

/** Coordinates in metres. Fences, boundary walls and indoor walls stay outside the playing area unless boards are explicitly in play. */
export const GROUND_LAYOUTS = {
  stadium: [
    pitch("stadium-touchline", "First-team pitch", "grass", 100, 64, 11, 7.32, 2.44, "terrace", "open"),
    pitch("stadium-stands", "Main stadium pitch", "grass", 102, 66, 11, 7.32, 2.44, "covered", "open"),
    pitch("stadium-bowl", "Main stadium pitch", "grass", 105, 68, 11, 7.32, 2.44, "covered", "open"),
  ],
  academy: [
    pitch("academy-bowl", "Main pitch", "grass", 100, 64, 11, 7.32, 2.44, "covered", "open"),
    pitch("academy-terrace", "Terrace pitch", "artificial", 92, 60, 11, 7.32, 2.44, "terrace", "mesh"),
    pitch("academy-rail", "Rail pitch", "grass", 74, 48, 9, 6.4, 2.13, "rail", "open"),
  ],
  training: [
    pitch("training-grid", "Grid field", "grass", 62, 42, 7, 4.88, 1.83, "none", "open"),
    pitch("training-lane", "Pressing lane", "artificial", 48, 28, 5, 3.66, 1.83, "rail", "mesh"),
    pitch("training-bank", "Bank field", "grass", 84, 52, 9, 6.4, 2.13, "rail", "open"),
  ],
  festival: [
    pitch("festival-corridor", "Group field A", "grass", 62, 41, 7, 4.88, 1.83, "rail", "open"),
    pitch("festival-overflow", "Group field B", "artificial", 78, 50, 9, 6.4, 2.13, "none", "mesh"),
    pitch("festival-final", "Show field", "grass", 98, 62, 11, 7.32, 2.44, "terrace", "open"),
  ],
  street: [
    pitch("street-cage", "Cage court", "asphalt", 28, 17, 4, 2.4, 1.6, "none", "boards", true),
    pitch("street-square", "Marked square", "concrete", 34, 21, 5, 3, 2, "terrace", "walled"),
    pitch("street-lane", "Long court", "asphalt", 39, 16, 4, 2.8, 1.8, "rail", "mesh"),
  ],
  park: [
    pitch("park-meadow", "Upper meadow", "grass", 55, 38, 7, 4.88, 1.83, "none", "open"),
    pitch("park-crossfield", "Cross field", "grass", 44, 29, 5, 3.66, 1.83, "none", "open"),
    pitch("park-oval", "Oval end", "grass", 72, 47, 9, 6.4, 2.13, "rail", "open"),
  ],
  grassroots: [
    pitch("grassroots-rope", "Roped field", "grass", 83, 50, 9, 6.4, 2.13, "rail", "open"),
    pitch("grassroots-bank", "Bank pitch", "grass", 94, 56, 11, 7.32, 2.44, "terrace", "open"),
    pitch("grassroots-yard", "Community field", "artificial", 64, 43, 7, 4.88, 1.83, "covered", "mesh"),
  ],
  futsal: [
    pitch("futsal-balcony", "Gallery court", "wood", 40, 20, 5, 3, 2, "gallery", "hall"),
    pitch("futsal-truss", "Span court", "resin", 36, 19, 5, 3, 2, "rail", "hall"),
    pitch("futsal-school", "School court", "wood", 30, 17, 5, 3, 2, "none", "hall"),
  ],
} as const;
