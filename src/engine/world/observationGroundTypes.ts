import type { Weather } from "@/engine/core/types/world";
import type { FieldworkCatalogueVersion } from "../fieldwork/footballTypes";

/** What the scout is attending. A single civic ground may host several kinds of event. */
export type GroundSetting = "training" | "academy" | "tournament" | "street" | "park" | "grassroots" | "futsal";
export type GroundSurface = "grass" | "artificial" | "concrete" | "asphalt" | "clay" | "wood" | "resin";
export type LandmarkKind = "arches" | "bridge" | "tower" | "sheds" | "trees" | "flats" | "ridge" | "courtyard" | "pavilion" | "cranes" | "steps" | "louvres";
export type GroundStand = "none" | "rail" | "terrace" | "covered" | "gallery";
export type GroundEnclosure = "open" | "mesh" | "boards" | "walled" | "hall";
export type GroundPalette = "brick" | "slate" | "ochre" | "terracotta" | "teal" | "concrete" | "timber" | "sand";
export type GroundClimate = "maritime" | "continental" | "mediterranean" | "monsoon" | "savanna" | "desert" | "highland" | "humid";
export type PitchWeather = "clear" | "overcast" | "rain" | "snow";

export interface GroundBookingInput {
  country: string;
  setting: GroundSetting;
  seed: string | number;
  season: number;
  week: number;
  /** Zero-based calendar slot, Monday through Sunday. */
  day?: number;
  subRegionName?: string;
  clubId?: string;
  groundId?: string;
  pitchId?: string;
  stage?: "group" | "final";
  weather?: Weather;
  /** Registered club matches keep the competition's format and dated attendance. */
  format?: "elevenAside";
  seniorFixture?: boolean;
  attendance?: number;
}

/** Portable, versioned visual and physical recipe. Bookings and archives store this value. */
export interface GroundSnapshot {
  version: 1;
  /** Absent on local fixtures booked with the original football catalogue. */
  fieldworkCatalogueVersion?: FieldworkCatalogueVersion;
  groundId: string;
  pitchId: string;
  groundName: string;
  pitchName: string;
  country: string;
  subRegionId: string;
  subRegionName: string;
  locality: string;
  setting: GroundSetting;
  layout: string;
  landmark: string;
  landmarkKind: LandmarkKind;
  palette: GroundPalette;
  enclosure: GroundEnclosure;
  surface: GroundSurface;
  lengthM: number;
  widthM: number;
  playersPerSide: number;
  goalWidthM: number;
  goalHeightM: number;
  ball: "standard" | "lowBounce";
  boundary: "touchline" | "boards";
  indoor: boolean;
  stand: GroundStand;
  crowd: number;
  condition: "dry" | "damp" | "soft" | "frost";
  weather: PitchWeather;
  light: "daylight" | "floodlights" | "indoor";
  season: number;
  week: number;
  day: number;
}

/** An edition owns one host with multiple pitches, recorded once at generation. */
export interface TournamentGroundAssignment {
  version: 1;
  country: string;
  subRegionName: string;
  groundId: string;
  groupPitchIds: [string, string];
  finalPitchId: string;
}

export interface GroundDistrict {
  id: string;
  country: string;
  subRegionName: string;
  locality: string;
  campus: string;
  common: string;
  court: string;
  hall: string;
  landmarkKind: LandmarkKind;
  landmark: string;
  palette: GroundPalette;
  climate: GroundClimate;
  latitude: number;
}

export interface PitchLayout {
  id: string;
  pitchName: string;
  surface: GroundSurface;
  lengthM: number;
  widthM: number;
  playersPerSide: number;
  goalWidthM: number;
  goalHeightM: number;
  stand: GroundStand;
  enclosure: GroundEnclosure;
  boundary: "touchline" | "boards";
  indoor: boolean;
}
