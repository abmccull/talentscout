/**
 * Static world data for the French football pyramid.
 *
 * All club names are clearly fictional but inspired by French football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. Division Nationale Française clubs are 45-90; Division Fédérale Française 20-42.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';
import { REGIONAL_NAME_POOLS, regionalNameColumns } from '@/data/regionalNames';

// ---------------------------------------------------------------------------
// Division Nationale Française (20 clubs, reputation 45-90)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-paris-sg-fc',
    name: 'Cercle du Canal Saint-Martin',
    shortName: 'CSM',
    reputation: 90,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 18,
    budget: 300_000_000,
  },
  {
    id: 'club-marseille-blues',
    name: 'Union de la Pointe-Rouge',
    shortName: 'POI',
    reputation: 82,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 14,
    budget: 70_000_000,
  },
  {
    id: 'club-lyon-lions',
    name: 'Rhône Confluence',
    shortName: 'RHO',
    reputation: 80,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 18,
    budget: 60_000_000,
  },
  {
    id: 'club-monaco-princes',
    name: 'Cercle du Rocher Blanc',
    shortName: 'ROC',
    reputation: 78,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 16,
    budget: 75_000_000,
  },
  {
    id: 'club-lille-dogues',
    name: 'Entente des Flandres',
    shortName: 'ENT',
    reputation: 76,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 15,
    budget: 50_000_000,
  },
  {
    id: 'club-nice-eagles',
    name: 'AS du Paillon',
    shortName: 'PAI',
    reputation: 72,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 40_000_000,
  },
  {
    id: 'club-lens-miners',
    name: 'Union du Bassin Noir',
    shortName: 'BAS',
    reputation: 70,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 13,
    budget: 35_000_000,
  },
  {
    id: 'club-rennes-bretons',
    name: 'Armorique des Landes',
    shortName: 'ARM',
    reputation: 71,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 38_000_000,
  },
  {
    id: 'club-strasbourg-storks',
    name: 'Cercle du Rhin Vert',
    shortName: 'RHI',
    reputation: 63,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 22_000_000,
  },
  {
    id: 'club-nantes-canaries',
    name: 'Sporting des Deux Rives',
    shortName: 'DEU',
    reputation: 62,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 12,
    budget: 20_000_000,
  },
  {
    id: 'club-bordeaux-girondins',
    name: 'Gironde des Coteaux',
    shortName: 'GIR',
    reputation: 65,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 25_000_000,
  },
  {
    id: 'club-montpellier-paillade',
    name: 'Union des Garrigues',
    shortName: 'GAR',
    reputation: 60,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 18_000_000,
  },
  {
    id: 'club-toulouse-violets',
    name: 'Cercle de la Garonnette',
    shortName: 'GAO',
    reputation: 58,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 15_000_000,
  },
  {
    id: 'club-brest-pirates',
    name: 'AS de la Rade Ouest',
    shortName: 'RAD',
    reputation: 61,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 20_000_000,
  },
  {
    id: 'club-reims-champagne',
    name: 'Marne des Vignes',
    shortName: 'MAR',
    reputation: 59,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 16_000_000,
  },
  {
    id: 'club-lorient-merlus',
    name: 'Entente des Courreaux',
    shortName: 'ENC',
    reputation: 55,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 12_000_000,
  },
  {
    id: 'club-troyes-cotton',
    name: 'Union du Fil Bleu',
    shortName: 'FIL',
    reputation: 50,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 8,
    budget: 10_000_000,
  },
  {
    id: 'club-clermont-volcanoes',
    name: 'Cercle du Puy Clair',
    shortName: 'PUY',
    reputation: 48,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 8_000_000,
  },
  {
    id: 'club-metz-moselle',
    name: 'Moselle des Écluses',
    shortName: 'MOS',
    reputation: 52,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 11_000_000,
  },
  {
    id: 'club-auxerre-abbey',
    name: 'AS des Quais Bas',
    shortName: 'QUA',
    reputation: 45,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 8_000_000,
  },
];

// ---------------------------------------------------------------------------
// Division Fédérale Française (20 clubs, reputation 20-42)
// ---------------------------------------------------------------------------

const SECOND_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-saint-etienne-greens',
    name: 'Forez des Ateliers',
    shortName: 'FOR',
    reputation: 42,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 5_000_000,
  },
  {
    id: 'club-guingamp-bretons',
    name: 'Cercle du Trieux',
    shortName: 'TRI',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_000_000,
  },
  {
    id: 'club-caen-normans',
    name: 'Union du Bocage Nord',
    shortName: 'BOC',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
  {
    id: 'club-grenoble-mountains',
    name: 'Belledonne Vallée',
    shortName: 'BEL',
    reputation: 32,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-angers-black-whites',
    name: 'Entente des Ardoisières',
    shortName: 'ENA',
    reputation: 40,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 4_000_000,
  },
  {
    id: 'club-dijon-mustards',
    name: 'Cercle des Clos Rouges',
    shortName: 'CLO',
    reputation: 34,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_800_000,
  },
  {
    id: 'club-pau-bears',
    name: 'Pau des Gaves',
    shortName: 'PAU',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-bastia-islanders',
    name: 'Union des Hauts-Maquis',
    shortName: 'HAU',
    reputation: 35,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-quevilly-rouen-shore',
    name: 'Estuaire de la Bouille',
    shortName: 'EST',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_200_000,
  },
  {
    id: 'club-valenciennes-miners',
    name: 'Hainaut des Forges',
    shortName: 'HAI',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-laval-rouge',
    name: 'Mayenne des Moulins',
    shortName: 'MAY',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-amiens-white-black',
    name: 'Somme du Belvédère',
    shortName: 'SOM',
    reputation: 37,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 3_200_000,
  },
  {
    id: 'club-ajaccio-corsicans',
    name: 'Cercle du Golfe Sud',
    shortName: 'GOL',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
  {
    id: 'club-niort-champagne',
    name: 'AS du Marais Clair',
    shortName: 'MAC',
    reputation: 23,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-dunkerque-harbour',
    name: 'Côte des Dunes Grises',
    shortName: 'CDG',
    reputation: 26,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_300_000,
  },
  {
    id: 'club-concarneau-sardines',
    name: 'Cornouaille des Ports',
    shortName: 'COR',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 800_000,
  },
  {
    id: 'club-rodez-aveyron',
    name: 'Rouergue des Plateaux',
    shortName: 'ROU',
    reputation: 24,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_100_000,
  },
  {
    id: 'club-paris-fc-reds',
    name: 'Union de la Villette',
    shortName: 'VIL',
    reputation: 40,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 8,
    budget: 4_000_000,
  },
  {
    id: 'club-lyon-b-stars',
    name: 'Saône des Tanneurs',
    shortName: 'SAO',
    reputation: 29,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 1_600_000,
  },
  {
    id: 'club-sochaux-lions',
    name: 'Cercle du Pays des Étangs',
    shortName: 'PAY',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const FRANCE_LEAGUES: LeagueData[] = [
  {
    id: 'league-ligue-1',
    name: 'Division Nationale Française',
    shortName: 'DNF',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
  {
    id: 'league-ligue-2',
    name: 'Division Fédérale Française',
    shortName: 'DFF',
    tier: 2,
    clubs: SECOND_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const FRENCH_FIRST_NAMES = REGIONAL_NAME_POOLS.French.firstNames;

export const FRENCH_LAST_NAMES = REGIONAL_NAME_POOLS.French.lastNames;

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const {
  firstNames: FRENCH_FOREIGN_FIRST_NAMES,
  lastNames: FRENCH_FOREIGN_LAST_NAMES,
} = regionalNameColumns([
  'Senegalese', 'Ivorian', 'Cameroonian', 'Brazilian', 'Argentine', 'Spanish', 'Portuguese', 'English', 'German', 'Dutch',
]);

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const FRANCE_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'French', weight: 50 },
    { nationality: 'Senegalese', weight: 7 },
    { nationality: 'Ivorian', weight: 4 },
    { nationality: 'Cameroonian', weight: 4 },
    { nationality: 'Brazilian', weight: 8 },
    { nationality: 'Argentine', weight: 6 },
    { nationality: 'Spanish', weight: 6 },
    { nationality: 'Portuguese', weight: 5 },
    { nationality: 'English', weight: 4 },
    { nationality: 'German', weight: 3 },
    { nationality: 'Dutch', weight: 3 },
  ],
  2: [
    { nationality: 'French', weight: 68 },
    { nationality: 'Senegalese', weight: 5 },
    { nationality: 'Ivorian', weight: 4 },
    { nationality: 'Cameroonian', weight: 3 },
    { nationality: 'Brazilian', weight: 5 },
    { nationality: 'Spanish', weight: 5 },
    { nationality: 'Portuguese', weight: 4 },
    { nationality: 'Argentine', weight: 3 },
    { nationality: 'English', weight: 2 },
    { nationality: 'German', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const FRANCE_DATA: CountryData = {
  key: 'france',
  name: 'France',
  nativeNationality: 'French',
  leagues: FRANCE_LEAGUES,
  nativeNamePool: {
    firstNames: FRENCH_FIRST_NAMES,
    lastNames: FRENCH_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(FRENCH_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: FRENCH_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: FRANCE_NATIONALITIES_BY_TIER,
};
