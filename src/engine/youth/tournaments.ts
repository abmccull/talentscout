/**
 * Youth tournament system — named domestic tournaments, international events,
 * grassroots discoveries, and agency showcases.
 *
 * Transforms tournaments from always-available generic activities into
 * named, scheduled, discoverable events that create meaningful choices.
 *
 * All functions are pure: no side effects, no mutation.
 */

import { bookTournamentEdition } from "./tournamentGround";
import type { RNG } from "@/engine/rng";
import type {
  Scout,
  Contact,
  SubRegion,
  TournamentEvent,
  TournamentCategory,
  TournamentPrestige,
} from "@/engine/core/types";
import { getScoutHomeCountry, getTravelCost } from "@/engine/world/travel";
import { getContactCoverageCountry } from "@/engine/network/contacts";
import {
  getCountryDisplayName,
  normalizeCountryKey,
} from "@/lib/country";

// =============================================================================
// TOURNAMENT TEMPLATE
// =============================================================================

interface TournamentTemplate {
  name: string;
  country?: string;
  prestige: TournamentPrestige;
  venueType: "grassrootsTournament" | "youthFestival";
  startWeek: number;
  endWeek: number;
  poolSizeMultiplier: number;
  observationBonus: number;
  extraAttributes: number;
  autoDiscoverTier?: number;
  subRegionName?: string;
  hostCountry?: string;
  estimatedCost?: number;
  frequency?: "annual" | "biennial";
  phaseOffset?: 0 | 1;
  ageGroup?: number;
  confederation?: string;
}

// =============================================================================
// DOMESTIC TOURNAMENT TEMPLATES
// =============================================================================

const DOMESTIC_TEMPLATES: TournamentTemplate[] = [
  // --- England ---
  { name: "English Youth Cup", country: "england", prestige: "national", venueType: "youthFestival", startWeek: 8, endWeek: 10, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Trent Valley Youth Trophy", country: "england", prestige: "regional", venueType: "grassrootsTournament", startWeek: 5, endWeek: 7, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "Midlands" },
  { name: "Capital Schools Challenge", country: "england", prestige: "regional", venueType: "grassrootsTournament", startWeek: 20, endWeek: 22, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "London" },
  { name: "Pennine Foothills Festival", country: "england", prestige: "regional", venueType: "grassrootsTournament", startWeek: 25, endWeek: 27, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "North West" },
  { name: "Solent Harbour Development Cup", country: "england", prestige: "local", venueType: "grassrootsTournament", startWeek: 30, endWeek: 32, poolSizeMultiplier: 1.0, observationBonus: 0, extraAttributes: 0 },
  { name: "National Academy Showcase", country: "england", prestige: "national", venueType: "youthFestival", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.6, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 2 },
  { name: "Tyne Valley Youth Shield", country: "england", prestige: "regional", venueType: "grassrootsTournament", startWeek: 34, endWeek: 36, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "North East" },
  { name: "County Academies Invitation Cup", country: "england", prestige: "national", venueType: "youthFestival", startWeek: 12, endWeek: 14, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },

  // --- Brazil ---
  { name: "Taça dos Bairros Paulistas", country: "brazil", prestige: "national", venueType: "youthFestival", startWeek: 2, endWeek: 5, poolSizeMultiplier: 1.8, observationBonus: 3, extraAttributes: 2, autoDiscoverTier: 2 },
  { name: "Festival das Escolas do Vale", country: "brazil", prestige: "regional", venueType: "grassrootsTournament", startWeek: 18, endWeek: 20, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Taça das Dunas do Nordeste", country: "brazil", prestige: "regional", venueType: "grassrootsTournament", startWeek: 10, endWeek: 12, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "Nordeste" },
  { name: "Taça da Serra Azul", country: "brazil", prestige: "national", venueType: "youthFestival", startWeek: 24, endWeek: 26, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Encontro Juvenil dos Pampas", country: "brazil", prestige: "regional", venueType: "grassrootsTournament", startWeek: 30, endWeek: 32, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Sul" },
  { name: "Taça dos Campos da Guanabara", country: "brazil", prestige: "regional", venueType: "grassrootsTournament", startWeek: 14, endWeek: 16, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "Sudeste" },
  { name: "Troféu das Academias do Interior", country: "brazil", prestige: "national", venueType: "youthFestival", startWeek: 34, endWeek: 36, poolSizeMultiplier: 1.6, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },

  // --- Spain ---
  { name: "Copa Canteras de Iberia", country: "spain", prestige: "national", venueType: "youthFestival", startWeek: 12, endWeek: 14, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 2 },
  { name: "Trofeo de las Academias del Centro", country: "spain", prestige: "national", venueType: "youthFestival", startWeek: 28, endWeek: 30, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Encuentro Alevín de la Meseta", country: "spain", prestige: "regional", venueType: "grassrootsTournament", startWeek: 6, endWeek: 8, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "Madrid" },
  { name: "Copa Juvenil del Olivar", country: "spain", prestige: "regional", venueType: "grassrootsTournament", startWeek: 18, endWeek: 20, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "Andalucía" },
  { name: "Trobada de Planters del Vallès", country: "spain", prestige: "regional", venueType: "grassrootsTournament", startWeek: 32, endWeek: 34, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "Cataluña" },
  { name: "Trofeo Juvenil de los Alisios", country: "spain", prestige: "regional", venueType: "grassrootsTournament", startWeek: 22, endWeek: 24, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0 },

  // --- Germany ---
  { name: "Nachwuchspokal der Regionen", country: "germany", prestige: "national", venueType: "youthFestival", startWeek: 6, endWeek: 9, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 2 },
  { name: "U18-Turnier der Leistungszentren", country: "germany", prestige: "national", venueType: "youthFestival", startWeek: 20, endWeek: 22, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Isartaler Jugendtreffen", country: "germany", prestige: "regional", venueType: "grassrootsTournament", startWeek: 14, endWeek: 16, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0, subRegionName: "Bayern" },
  { name: "Jugendpokal am Niederrhein", country: "germany", prestige: "regional", venueType: "grassrootsTournament", startWeek: 28, endWeek: 30, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "Nordrhein-Westfalen" },
  { name: "Jugendturnier der Heidekreise", country: "germany", prestige: "regional", venueType: "grassrootsTournament", startWeek: 34, endWeek: 36, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Niedersachsen" },

  // --- France ---
  { name: "Coupe des jeunes des provinces", country: "france", prestige: "national", venueType: "youthFestival", startWeek: 10, endWeek: 14, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 2 },
  { name: "Rencontres nationales des espoirs", country: "france", prestige: "national", venueType: "youthFestival", startWeek: 24, endWeek: 26, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Défi des écoles de la Marne", country: "france", prestige: "regional", venueType: "grassrootsTournament", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "Île-de-France" },
  { name: "Tournoi des jeunes des Calanques", country: "france", prestige: "regional", venueType: "grassrootsTournament", startWeek: 30, endWeek: 32, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Trophée des Rives d’Armor", country: "france", prestige: "regional", venueType: "grassrootsTournament", startWeek: 6, endWeek: 8, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Bretagne" },

  // --- Argentina ---
  { name: "Copa Federal de las Canteras", country: "argentina", prestige: "national", venueType: "youthFestival", startWeek: 3, endWeek: 7, poolSizeMultiplier: 1.5, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 2 },
  { name: "Trofeo Juvenil de los Barrios", country: "argentina", prestige: "national", venueType: "youthFestival", startWeek: 22, endWeek: 24, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Encuentro Sub-17 de las Provincias", country: "argentina", prestige: "regional", venueType: "grassrootsTournament", startWeek: 14, endWeek: 16, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Copa Juvenil de las Dársenas", country: "argentina", prestige: "regional", venueType: "grassrootsTournament", startWeek: 30, endWeek: 32, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0, subRegionName: "Buenos Aires" },
  { name: "Encuentro Juvenil de las Sierras", country: "argentina", prestige: "regional", venueType: "grassrootsTournament", startWeek: 10, endWeek: 12, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Córdoba" },

  // --- USA ---
  { name: "Interstate Academy Invitational", country: "usa", prestige: "national", venueType: "youthFestival", startWeek: 10, endWeek: 12, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Prairie Schools Playoffs", country: "usa", prestige: "national", venueType: "youthFestival", startWeek: 28, endWeek: 30, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 1 },
  { name: "North Texas Crossroads Cup", country: "usa", prestige: "regional", venueType: "grassrootsTournament", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0 },
  { name: "Pacific Breakers Youth Invitational", country: "usa", prestige: "regional", venueType: "grassrootsTournament", startWeek: 34, endWeek: 36, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },

  // --- Mexico ---
  { name: "Copa Juvenil de los Altos", country: "mexico", prestige: "national", venueType: "youthFestival", startWeek: 8, endWeek: 10, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Encuentro Nacional de Canteras Sub-17", country: "mexico", prestige: "national", venueType: "youthFestival", startWeek: 24, endWeek: 26, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1 },
  { name: "Copa Juvenil del Valle de Atemajac", country: "mexico", prestige: "regional", venueType: "grassrootsTournament", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0 },
  { name: "Desafío Juvenil del Bajío", country: "mexico", prestige: "regional", venueType: "grassrootsTournament", startWeek: 32, endWeek: 34, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },

  // --- Nigeria ---
  { name: "West African U-15 Schools Cup", country: "nigeria", prestige: "national", venueType: "youthFestival", startWeek: 12, endWeek: 14, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1 },
  { name: "River Towns Junior Trophy", country: "nigeria", prestige: "national", venueType: "grassrootsTournament", startWeek: 26, endWeek: 28, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Lagos Lagoon Youth Finals", country: "nigeria", prestige: "regional", venueType: "grassrootsTournament", startWeek: 34, endWeek: 36, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Lagos" },

  // --- Ghana ---
  { name: "Ghana Schools and Academies Shield", country: "ghana", prestige: "national", venueType: "youthFestival", startWeek: 10, endWeek: 12, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Volta Valley Youth Invitational", country: "ghana", prestige: "regional", venueType: "grassrootsTournament", startWeek: 24, endWeek: 26, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1 },

  // --- Japan ---
  { name: "Island Academies Youth Trophy", country: "japan", prestige: "national", venueType: "youthFestival", startWeek: 14, endWeek: 16, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1, autoDiscoverTier: 3 },
  { name: "Seto Inland Sea Junior Cup", country: "japan", prestige: "national", venueType: "youthFestival", startWeek: 28, endWeek: 30, poolSizeMultiplier: 1.4, observationBonus: 2, extraAttributes: 1 },
  { name: "Kantō River Schools Festival", country: "japan", prestige: "regional", venueType: "grassrootsTournament", startWeek: 6, endWeek: 8, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0, subRegionName: "Kantō" },

  // --- South Korea ---
  { name: "Korean Academy Challenge", country: "southkorea", prestige: "national", venueType: "youthFestival", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1 },
  { name: "Han River Youth Trophy", country: "southkorea", prestige: "regional", venueType: "grassrootsTournament", startWeek: 30, endWeek: 32, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0 },

  // --- Egypt ---
  { name: "Nile Valley Academy Cup", country: "egypt", prestige: "national", venueType: "youthFestival", startWeek: 12, endWeek: 14, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Cairo District Schools Shield", country: "egypt", prestige: "regional", venueType: "grassrootsTournament", startWeek: 26, endWeek: 28, poolSizeMultiplier: 1.1, observationBonus: 1, extraAttributes: 0 },

  // --- Other secondary countries (lighter coverage) ---
  { name: "Canadian Interprovincial Youth Trophy", country: "canada", prestige: "national", venueType: "youthFestival", startWeek: 18, endWeek: 20, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Highveld U-17 Showcase", country: "southafrica", prestige: "national", venueType: "youthFestival", startWeek: 14, endWeek: 16, poolSizeMultiplier: 1.3, observationBonus: 2, extraAttributes: 1 },
  { name: "Coupe des jeunes des Lagunes", country: "ivorycoast", prestige: "national", venueType: "youthFestival", startWeek: 10, endWeek: 12, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Tournoi des quartiers du Cap-Vert", country: "senegal", prestige: "national", venueType: "grassrootsTournament", startWeek: 20, endWeek: 22, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Coupe des jeunes des Hauts-Plateaux", country: "cameroon", prestige: "national", venueType: "youthFestival", startWeek: 24, endWeek: 26, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Oasis Academies Youth Finals", country: "saudiarabia", prestige: "national", venueType: "youthFestival", startWeek: 16, endWeek: 18, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "River Provinces Academy Cup", country: "china", prestige: "national", venueType: "youthFestival", startWeek: 22, endWeek: 24, poolSizeMultiplier: 1.3, observationBonus: 1, extraAttributes: 0 },
  { name: "Southern Districts Youth Invitational", country: "australia", prestige: "national", venueType: "youthFestival", startWeek: 12, endWeek: 14, poolSizeMultiplier: 1.2, observationBonus: 1, extraAttributes: 0 },
  { name: "Harbour Schools Youth Cup", country: "newzealand", prestige: "regional", venueType: "grassrootsTournament", startWeek: 18, endWeek: 20, poolSizeMultiplier: 1.0, observationBonus: 0, extraAttributes: 0 },
];

// =============================================================================
// INTERNATIONAL TOURNAMENT TEMPLATES
// =============================================================================

/** Maps confederation to potential host countries (from available game countries). */
const CONFEDERATION_HOSTS: Record<string, string[]> = {
  World: ["england", "france", "brazil", "japan", "usa", "mexico", "nigeria", "saudiarabia", "argentina", "germany", "spain"],
  Europe: ["england", "france", "germany", "spain"],
  "South America": ["brazil", "argentina"],
  Africa: ["nigeria", "ghana", "egypt", "southafrica", "senegal", "cameroon", "ivorycoast"],
  "Asia-Pacific": ["japan", "southkorea", "saudiarabia", "china", "australia"],
  "North America": ["usa", "mexico", "canada"],
  Open: ["france"], // The coastal invitational is hosted in France.
};

/** Maps country keys to their confederation for auto-discovery. */
const COUNTRY_CONFEDERATION: Record<string, string> = {
  england: "Europe", france: "Europe", germany: "Europe", spain: "Europe",
  brazil: "South America", argentina: "South America",
  usa: "North America", mexico: "North America", canada: "North America",
  nigeria: "Africa", ghana: "Africa", ivorycoast: "Africa", egypt: "Africa",
  southafrica: "Africa", senegal: "Africa", cameroon: "Africa",
  japan: "Asia-Pacific", southkorea: "Asia-Pacific", saudiarabia: "Asia-Pacific", china: "Asia-Pacific",
  australia: "Asia-Pacific", newzealand: "Asia-Pacific",
};

function getParticipantCountriesForConfederation(confederation?: string): string[] {
  const allCountries = Object.keys(COUNTRY_CONFEDERATION);
  if (!confederation || confederation === "World" || confederation === "Open") {
    return allCountries;
  }

  return allCountries.filter(
    (country) => COUNTRY_CONFEDERATION[country] === confederation,
  );
}

/** International youth events owned by the live tournament system. */
const INTERNATIONAL_TEMPLATES: TournamentTemplate[] = [
  {
    name: "World U-17 Cup",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 8,
    endWeek: 11,
    poolSizeMultiplier: 2.5,
    observationBonus: 4,
    extraAttributes: 2,
    autoDiscoverTier: 3,
    frequency: "biennial",
    phaseOffset: 0,
    ageGroup: 17,
    confederation: "World",
  },
  {
    name: "World U-20 Cup",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 12,
    endWeek: 15,
    poolSizeMultiplier: 2.5,
    observationBonus: 4,
    extraAttributes: 2,
    autoDiscoverTier: 3,
    frequency: "biennial",
    phaseOffset: 1,
    ageGroup: 20,
    confederation: "World",
  },
  {
    name: "European U-17 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 20,
    endWeek: 21,
    poolSizeMultiplier: 2,
    observationBonus: 3,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 0,
    ageGroup: 17,
    confederation: "Europe",
  },
  {
    name: "European U-19 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 22,
    endWeek: 23,
    poolSizeMultiplier: 2,
    observationBonus: 3,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 1,
    ageGroup: 19,
    confederation: "Europe",
  },
  {
    name: "Provençal Coast Invitational",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 26,
    endWeek: 27,
    poolSizeMultiplier: 1.8,
    observationBonus: 3,
    extraAttributes: 1,
    frequency: "annual",
    phaseOffset: 0,
    ageGroup: 21,
    confederation: "Open",
  },
  // Additional continental championships
  {
    name: "South American U-17 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 16,
    endWeek: 18,
    poolSizeMultiplier: 1.8,
    observationBonus: 3,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 1,
    ageGroup: 17,
    confederation: "South America",
  },
  {
    name: "African U-17 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 14,
    endWeek: 16,
    poolSizeMultiplier: 1.6,
    observationBonus: 2,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 0,
    ageGroup: 17,
    confederation: "Africa",
  },
  {
    name: "Asia-Pacific U-17 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 24,
    endWeek: 26,
    poolSizeMultiplier: 1.6,
    observationBonus: 2,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 0,
    ageGroup: 17,
    confederation: "Asia-Pacific",
  },
  {
    name: "North American U-17 Youth Trophy",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 18,
    endWeek: 20,
    poolSizeMultiplier: 1.5,
    observationBonus: 2,
    extraAttributes: 1,
    frequency: "biennial",
    phaseOffset: 1,
    ageGroup: 17,
    confederation: "North America",
  },
  {
    name: "European Harbour Cities Invitational",
    prestige: "international",
    venueType: "youthFestival",
    startWeek: 34,
    endWeek: 36,
    poolSizeMultiplier: 1.6,
    observationBonus: 2,
    extraAttributes: 1,
    frequency: "annual",
    phaseOffset: 0,
    ageGroup: 17,
    confederation: "Europe",
  },
];

// =============================================================================
// GRASSROOTS NAME POOLS
// =============================================================================

/** Generic grassroots tournament name patterns, used with region/city substitution. */
const GRASSROOTS_PREFIXES = [
  "Street Tournament", "Youth Kickabout", "Community Cup",
  "Local League Finals", "Neighbourhood Challenge", "Youth Showcase",
  "Park Tournament", "School Holiday Cup", "Junior Challenge",
  "Summer Festival", "Youth Open", "District Grounds Trophy",
];

function normalizeCountryIdentity(country?: string): string | undefined {
  const trimmed = country?.trim();
  if (!trimmed) return undefined;
  return normalizeCountryKey(trimmed) ?? trimmed.toLowerCase();
}

// =============================================================================
// CORE FUNCTIONS
// =============================================================================

/**
 * Generate all tournaments for a season. Called at season start.
 * Creates named domestic events for all active countries and
 * international events based on biennial schedule.
 */
export function generateSeasonTournaments(
  rng: RNG,
  season: number,
  countries: string[],
  scout: Scout,
): Record<string, TournamentEvent> {
  const tournaments: Record<string, TournamentEvent> = {};
  const scoutCountry = normalizeCountryIdentity(getScoutHomeCountry(scout)) ?? "england";
  const countrySet = new Set(
    countries
      .map((country) => normalizeCountryIdentity(country))
      .filter((country): country is string => !!country),
  );

  // 1. Domestic tournaments for all active countries
  for (const tmpl of DOMESTIC_TEMPLATES) {
    if (!tmpl.country || !countrySet.has(tmpl.country)) continue;

    const id = `dom-${tmpl.country}-${tmpl.name.replace(/\s+/g, "-").toLowerCase()}-s${season}`;
    const autoDiscover =
      (tmpl.autoDiscoverTier != null && scout.careerTier >= tmpl.autoDiscoverTier) ||
      (tmpl.prestige === "national" && scout.careerTier >= 4 && tmpl.country === scoutCountry);

    tournaments[id] = {
      id,
      name: tmpl.name,
      groundAssignment: bookTournamentEdition({ id, country: tmpl.country, season, startWeek: tmpl.startWeek }, tmpl.subRegionName),
      country: tmpl.country,
      countryKey: tmpl.country,
      participantCountries: [tmpl.country],
      category: "named",
      prestige: tmpl.prestige,
      startWeek: tmpl.startWeek,
      endWeek: tmpl.endWeek,
      season,
      discovered: autoDiscover,
      discoverySource: autoDiscover ? "reputation" : undefined,
      discoveryWeek: autoDiscover ? 1 : undefined,
      attended: false,
      poolSizeMultiplier: tmpl.poolSizeMultiplier,
      observationBonus: tmpl.observationBonus,
      extraAttributes: tmpl.extraAttributes,
    };
  }

  // 2. International tournaments (biennial filtering)
  for (const tmpl of INTERNATIONAL_TEMPLATES) {
    if (tmpl.frequency === "biennial" && season % 2 !== tmpl.phaseOffset) continue;

    const hostCandidates = CONFEDERATION_HOSTS[tmpl.confederation ?? "World"] ?? CONFEDERATION_HOSTS.World;
    const hostCountry = hostCandidates[rng.nextInt(0, hostCandidates.length - 1)];
    const nameSlug = tmpl.name.replace(/\s+/g, "-").toLowerCase();
    const id = `intl-${nameSlug}-s${season}`;

    const duration = tmpl.endWeek - tmpl.startWeek + 1;
    const travelCost = getTravelCost(scoutCountry, hostCountry) + (duration * 500);

    // Auto-discover: World events at tier 3+, continental if scout is from same confederation
    const scoutConfed = COUNTRY_CONFEDERATION[scoutCountry];
    const autoDiscover =
      (tmpl.autoDiscoverTier != null && scout.careerTier >= tmpl.autoDiscoverTier) ||
      (tmpl.confederation === scoutConfed && scout.careerTier >= 2);

    tournaments[id] = {
      id,
      name: tmpl.name,
      groundAssignment: bookTournamentEdition({ id, country: hostCountry, season, startWeek: tmpl.startWeek }),
      country: hostCountry,
      countryKey: hostCountry,
      participantCountries: getParticipantCountriesForConfederation(tmpl.confederation),
      category: "international",
      prestige: "international",
      startWeek: tmpl.startWeek,
      endWeek: tmpl.endWeek,
      season,
      discovered: autoDiscover,
      discoverySource: autoDiscover ? "reputation" : undefined,
      discoveryWeek: autoDiscover ? 1 : undefined,
      attended: false,
      poolSizeMultiplier: tmpl.poolSizeMultiplier,
      observationBonus: tmpl.observationBonus,
      extraAttributes: tmpl.extraAttributes,
      confederation: tmpl.confederation,
      ageGroup: tmpl.ageGroup,
      travelCost,
    };
  }

  return tournaments;
}

/**
 * Passive discovery of tournaments via regional familiarity.
 * Called each week during advanceWeek. Only discovers tournaments
 * starting within the next 4 weeks.
 */
export function discoverTournamentsPassive(
  rng: RNG,
  tournaments: Record<string, TournamentEvent>,
  subRegions: Record<string, SubRegion>,
  currentWeek: number,
  scoutCountry: string,
): { updatedTournaments: Record<string, TournamentEvent>; discovered: TournamentEvent[] } {
  const updated = { ...tournaments };
  const discovered: TournamentEvent[] = [];
  const scoutCountryKey = normalizeCountryIdentity(scoutCountry);
  if (!scoutCountryKey) {
    return { updatedTournaments: updated, discovered };
  }

  // Average familiarity across all sub-regions in scout's country
  const regionEntries = Object.values(subRegions).filter(
    (sr) => normalizeCountryIdentity(sr.country) === scoutCountryKey,
  );
  const avgFamiliarity = regionEntries.length > 0
    ? regionEntries.reduce((sum, sr) => sum + sr.familiarity, 0) / regionEntries.length
    : 0;

  for (const [id, t] of Object.entries(updated)) {
    if (t.discovered || t.attended) continue;
    // Only discover tournaments starting within 4 weeks
    if (t.startWeek > currentWeek + 4 || t.endWeek < currentWeek) continue;

    let chance = 0;

    if (t.category === "named") {
      // Domestic: familiarity-based discovery
      if (normalizeCountryIdentity(t.country) === scoutCountryKey) {
        chance = Math.min(0.45, 0.05 + avgFamiliarity * 0.004);
      }
    } else if (t.category === "international") {
      // International: lower base chance, reputation helps
      chance = Math.min(0.30, 0.02 + avgFamiliarity * 0.003);
    }

    if (chance > 0 && rng.next() < chance) {
      const found: TournamentEvent = {
        ...t,
        discovered: true,
        discoverySource: "familiarity",
        discoveryWeek: currentWeek,
      };
      updated[id] = found;
      discovered.push(found);
    }
  }

  return { updatedTournaments: updated, discovered };
}

/**
 * Generate a grassroots tournament discovered dynamically mid-season.
 * Typically triggered by a contact tip or high familiarity.
 */
export function generateGrassrootsTournament(
  rng: RNG,
  country: string,
  subRegionId: string | undefined,
  subRegionName: string | undefined,
  currentWeek: number,
  season: number,
  source: "contact" | "familiarity",
  contactId?: string,
): TournamentEvent {
  const prefix = GRASSROOTS_PREFIXES[rng.nextInt(0, GRASSROOTS_PREFIXES.length - 1)];
  const countryKey = normalizeCountryIdentity(country) ?? country;
  const regionLabel = subRegionName ?? getCountryDisplayName(countryKey);
  const name = `${regionLabel} ${prefix}`;
  const startOffset = rng.nextInt(1, 3);
  const duration = rng.nextInt(1, 2);
  const startWeek = currentWeek + startOffset;
  const id = `grass-${countryKey}-w${startWeek}-s${season}-${rng.nextInt(1000, 9999)}`;

  return {
    id,
    name,
    groundAssignment: bookTournamentEdition({ id, country: countryKey, season, startWeek }, subRegionName),
    country: countryKey,
    countryKey,
    participantCountries: [countryKey],
    subRegionId,
    category: "grassroots",
    prestige: rng.next() < 0.3 ? "regional" : "local",
    startWeek,
    endWeek: startWeek + duration - 1,
    season,
    discovered: true,
    discoverySource: source,
    discoveryContactId: contactId,
    discoveryWeek: currentWeek,
    attended: false,
    poolSizeMultiplier: 1.0 + rng.next() * 0.3, // 1.0-1.3
    observationBonus: rng.nextInt(0, 1),
    extraAttributes: 0,
  };
}

/** Contact types eligible to provide tournament tips. */
const TIP_CONTACT_TYPES = new Set(["grassrootsOrganizer", "localScout", "schoolCoach", "academyCoach"]);

/**
 * Process a contact meeting for potential tournament discovery.
 * Returns a newly discovered or generated tournament, or null.
 */
export function processContactTournamentTip(
  rng: RNG,
  contact: Contact,
  tournaments: Record<string, TournamentEvent>,
  subRegions: Record<string, SubRegion>,
  currentWeek: number,
  season: number,
): TournamentEvent | null {
  if (!TIP_CONTACT_TYPES.has(contact.type)) return null;
  const contactCountry = getContactCoverageCountry(contact);
  if (!contactCountry) return null;

  const chance = Math.min(0.50, 0.15 + contact.relationship * 0.003);
  if (rng.next() >= chance) return null;

  // 60%: discover an existing undiscovered tournament
  const undiscovered = Object.values(tournaments).filter(
    (t) => !t.discovered && !t.attended &&
    t.startWeek >= currentWeek && t.startWeek <= currentWeek + 6 &&
    normalizeCountryIdentity(t.country) === contactCountry,
  );

  if (undiscovered.length > 0 && rng.next() < 0.6) {
    const target = undiscovered[rng.nextInt(0, undiscovered.length - 1)];
    return {
      ...target,
      discovered: true,
      discoverySource: "contact",
      discoveryContactId: contact.id,
      discoveryWeek: currentWeek,
    };
  }

  // 40%: generate a new grassroots event
  const matchingRegions = Object.values(subRegions).filter(
    (sr) => normalizeCountryIdentity(sr.country) === contactCountry,
  );
  const region = matchingRegions.length > 0
    ? matchingRegions[rng.nextInt(0, matchingRegions.length - 1)]
    : undefined;

  return generateGrassrootsTournament(
    rng, contactCountry, region?.id, region?.name,
    currentWeek, season, "contact", contact.id,
  );
}

/**
 * Get tournaments that are active (week in range), discovered, and unattended.
 */
export function getActiveTournaments(
  tournaments: Record<string, TournamentEvent>,
  currentWeek: number,
): TournamentEvent[] {
  return Object.values(tournaments).filter(
    t => t.discovered && !t.attended && t.startWeek <= currentWeek && t.endWeek >= currentWeek,
  );
}

/**
 * Split active tournaments into grassroots (local/regional) and festivals
 * (national/international) matching the existing activity types.
 */
export function getTournamentActivities(
  tournaments: Record<string, TournamentEvent>,
  currentWeek: number,
): { grassroots: TournamentEvent[]; festivals: TournamentEvent[] } {
  const active = getActiveTournaments(tournaments, currentWeek);
  return {
    grassroots: active.filter(t => t.prestige === "local" || t.prestige === "regional"),
    festivals: active.filter(t => t.prestige === "national" || t.prestige === "international"),
  };
}

/**
 * Create an agency showcase tournament.
 * Requires professional/hq office, 3+ employees, and 5000+ balance.
 * Costs 3000 to organize.
 */
export function createAgencyShowcase(
  rng: RNG,
  finances: { balance: number; office: { tier: string }; employees: { id: string }[] },
  currentWeek: number,
  season: number,
  scoutCountry: string,
): { tournament: TournamentEvent; cost: number } | null {
  const validOffice = finances.office.tier === "professional" || finances.office.tier === "hq";
  if (!validOffice) return null;
  if (finances.employees.length < 3) return null;
  if (finances.balance < 5000) return null;

  const cost = 3000;
  const startWeek = currentWeek + 2;
  const id = `showcase-s${season}-w${startWeek}-${rng.nextInt(1000, 9999)}`;

  const tournament: TournamentEvent = {
    id,
    name: "Agency Youth Showcase",
    groundAssignment: bookTournamentEdition({ id, country: scoutCountry, season, startWeek }),
    country: scoutCountry,
    countryKey: scoutCountry,
    participantCountries: [scoutCountry],
    category: "agencyShowcase",
    prestige: "national",
    startWeek,
    endWeek: startWeek + 1,
    season,
    discovered: true,
    discoverySource: "agency",
    discoveryWeek: currentWeek,
    attended: false,
    poolSizeMultiplier: 2.0,
    observationBonus: 3,
    extraAttributes: 2,
    organizationCost: cost,
  };

  return { tournament, cost };
}

/**
 * Estimate the total cost of attending a tournament.
 */
export function estimateTournamentCost(
  tournament: TournamentEvent,
  scoutCountry: string,
): number {
  if (tournament.organizationCost) return tournament.organizationCost;
  if (tournament.travelCost) return tournament.travelCost;
  if (tournament.category === "international") {
    const duration = tournament.endWeek - tournament.startWeek + 1;
    return getTravelCost(scoutCountry, tournament.country) + (duration * 500);
  }
  return 0;
}
