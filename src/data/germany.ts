/**
 * Static world data for the German football pyramid.
 *
 * All club names are clearly fictional but inspired by German football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. Deutsche Erste Spielklasse clubs are 50-92; Deutsche Zweite Spielklasse 25-48.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';
import { REGIONAL_NAME_POOLS, regionalNameColumns } from '@/data/regionalNames';

// ---------------------------------------------------------------------------
// Deutsche Erste Spielklasse (18 clubs, reputation 50-92)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-munich-bayern-fc',
    name: 'Isarhöhe 04',
    shortName: 'ISA',
    reputation: 92,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 18,
    budget: 200_000_000,
  },
  {
    id: 'club-dortmund-bees',
    name: 'Hörder Hüttenelf',
    shortName: 'HOR',
    reputation: 86,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 17,
    budget: 110_000_000,
  },
  {
    id: 'club-leipzig-bulls',
    name: 'Auenwald Leipzig',
    shortName: 'AUE',
    reputation: 82,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 15,
    budget: 80_000_000,
  },
  {
    id: 'club-bayer-leverkusen-giants',
    name: 'Rheinufer Bergtal',
    shortName: 'RHE',
    reputation: 85,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 16,
    budget: 90_000_000,
  },
  {
    id: 'club-frankfurt-eagles',
    name: 'Mainbogen 08',
    shortName: 'MAI',
    reputation: 78,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 55_000_000,
  },
  {
    id: 'club-wolfsburg-wolves',
    name: 'Allerwiesen SV',
    shortName: 'ALL',
    reputation: 74,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 45_000_000,
  },
  {
    id: 'club-gladbach-foals',
    name: 'Niersbruch 06',
    shortName: 'NIE',
    reputation: 76,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 50_000_000,
  },
  {
    id: 'club-berlin-irons',
    name: 'Spreekai Ost',
    shortName: 'SPR',
    reputation: 70,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 11,
    budget: 35_000_000,
  },
  {
    id: 'club-berlin-old-town',
    name: 'Havelpark West',
    shortName: 'HAV',
    reputation: 67,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 28_000_000,
  },
  {
    id: 'club-freiburg-blacks',
    name: 'Dreisamwinkel',
    shortName: 'DRE',
    reputation: 72,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 38_000_000,
  },
  {
    id: 'club-mainz-carnies',
    name: 'Zollhafen SV',
    shortName: 'ZOL',
    reputation: 65,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 12,
    budget: 22_000_000,
  },
  {
    id: 'club-hoffenheim-hopes',
    name: 'Kraichgau Höhen',
    shortName: 'KRA',
    reputation: 66,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 13,
    budget: 25_000_000,
  },
  {
    id: 'club-bremen-anchors',
    name: 'Weserwerft Nord',
    shortName: 'WES',
    reputation: 68,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 13,
    budget: 30_000_000,
  },
  {
    id: 'club-augsburg-fuggars',
    name: 'Lechufer 12',
    shortName: 'LEC',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 14_000_000,
  },
  {
    id: 'club-koln-goats',
    name: 'Severinsbogen',
    shortName: 'SEV',
    reputation: 62,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 11,
    budget: 18_000_000,
  },
  {
    id: 'club-stuttgart-swans',
    name: 'Neckarstaffel SV',
    shortName: 'NEC',
    reputation: 71,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 40_000_000,
  },
  {
    id: 'club-heidenheim-cannons',
    name: 'Brenztalhöhe',
    shortName: 'BRE',
    reputation: 52,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 10_000_000,
  },
  {
    id: 'club-darmstadt-lilies',
    name: 'Odenwaldtor',
    shortName: 'ODE',
    reputation: 50,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 8_000_000,
  },
];

// ---------------------------------------------------------------------------
// Deutsche Zweite Spielklasse (18 clubs, reputation 25-48)
// ---------------------------------------------------------------------------

const SECOND_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-hamburg-harbour',
    name: 'Elbkran 09',
    shortName: 'ELB',
    reputation: 48,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 8_000_000,
  },
  {
    id: 'club-hannover-reds',
    name: 'Leinewiesen',
    shortName: 'LEI',
    reputation: 46,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 7_000_000,
  },
  {
    id: 'club-schalke-miners',
    name: 'Emscherbrücke',
    shortName: 'EMS',
    reputation: 47,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 7_500_000,
  },
  {
    id: 'club-nuremberg-emperors',
    name: 'Pegnitzgarten',
    shortName: 'PEG',
    reputation: 44,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 6_000_000,
  },
  {
    id: 'club-kaiserslautern-red-devils',
    name: 'Pfälzer Steinbach',
    shortName: 'PFA',
    reputation: 45,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 6_500_000,
  },
  {
    id: 'club-hertha-old-lady',
    name: 'Havelchaussee',
    shortName: 'HAE',
    reputation: 46,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 10,
    budget: 7_000_000,
  },
  {
    id: 'club-greuther-fuerth-clover',
    name: 'Kleebach Tal',
    shortName: 'KLE',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
  {
    id: 'club-magdeburg-knights',
    name: 'Elbterrassen SV',
    shortName: 'ELT',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-rostock-seafarers',
    name: 'Warnowreede',
    shortName: 'WAR',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-paderborn-stalions',
    name: 'Paderwinkel',
    shortName: 'PAD',
    reputation: 40,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 4_000_000,
  },
  {
    id: 'club-karlsruhe-fanatics',
    name: 'Fächerwald 07',
    shortName: 'FAC',
    reputation: 37,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-fortuna-dusseldorf-reds',
    name: 'Grafenberger Höhe',
    shortName: 'GRA',
    reputation: 43,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 5_000_000,
  },
  {
    id: 'club-braunschweig-lions',
    name: 'Okerfeld',
    shortName: 'OKE',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
  {
    id: 'club-osnabrueck-lila',
    name: 'Hasetor West',
    shortName: 'HAS',
    reputation: 27,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-aue-violets',
    name: 'Erzgrund SV',
    shortName: 'ERZ',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_600_000,
  },
  {
    id: 'club-elversberg-saar',
    name: 'Saarhecken',
    shortName: 'SAA',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_200_000,
  },
  {
    id: 'club-wiesbaden-swans',
    name: 'Taunusrand 14',
    shortName: 'TAU',
    reputation: 32,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 2_200_000,
  },
  {
    id: 'club-regensburg-jahn',
    name: 'Donauinsel',
    shortName: 'DON',
    reputation: 34,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const GERMANY_LEAGUES: LeagueData[] = [
  {
    id: 'league-bundesliga',
    name: 'Deutsche Erste Spielklasse',
    shortName: 'DES',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
  {
    id: 'league-zweite-bundesliga',
    name: 'Deutsche Zweite Spielklasse',
    shortName: 'DZS',
    tier: 2,
    clubs: SECOND_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const GERMAN_FIRST_NAMES = REGIONAL_NAME_POOLS.German.firstNames;

export const GERMAN_LAST_NAMES = REGIONAL_NAME_POOLS.German.lastNames;

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const {
  firstNames: GERMAN_FOREIGN_FIRST_NAMES,
  lastNames: GERMAN_FOREIGN_LAST_NAMES,
} = regionalNameColumns([
  'French', 'Austrian', 'Dutch', 'Polish', 'Turkish', 'Brazilian', 'Spanish', 'English', 'Argentine',
]);

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const GERMANY_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'German', weight: 60 },
    { nationality: 'French', weight: 8 },
    { nationality: 'Austrian', weight: 5 },
    { nationality: 'Dutch', weight: 5 },
    { nationality: 'Polish', weight: 5 },
    { nationality: 'Turkish', weight: 5 },
    { nationality: 'Brazilian', weight: 4 },
    { nationality: 'Spanish', weight: 3 },
    { nationality: 'English', weight: 3 },
    { nationality: 'Argentine', weight: 2 },
  ],
  2: [
    { nationality: 'German', weight: 72 },
    { nationality: 'Austrian', weight: 6 },
    { nationality: 'French', weight: 5 },
    { nationality: 'Polish', weight: 5 },
    { nationality: 'Turkish', weight: 5 },
    { nationality: 'Dutch', weight: 4 },
    { nationality: 'Brazilian', weight: 2 },
    { nationality: 'Spanish', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const GERMANY_DATA: CountryData = {
  key: 'germany',
  name: 'Germany',
  nativeNationality: 'German',
  leagues: GERMANY_LEAGUES,
  nativeNamePool: {
    firstNames: GERMAN_FIRST_NAMES,
    lastNames: GERMAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(GERMAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: GERMAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: GERMANY_NATIONALITIES_BY_TIER,
};
