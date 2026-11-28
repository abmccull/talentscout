/**
 * Static world data for the Argentine football pyramid.
 *
 * All club names are clearly fictional but inspired by Argentine football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. División Federal Argentina clubs are 35-78; Segunda Federal Argentina 12-33.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';
import { REGIONAL_NAME_POOLS, regionalNameColumns } from '@/data/regionalNames';

// ---------------------------------------------------------------------------
// División Federal Argentina (20 clubs, reputation 35-78)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-river-plate-reds',
    name: 'Deportivo del Bajo Sauce',
    shortName: 'BAJ',
    reputation: 78,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 18,
    budget: 40_000_000,
  },
  {
    id: 'club-boca-blues',
    name: 'Unión de la Ribera Sur',
    shortName: 'RIB',
    reputation: 76,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 16,
    budget: 38_000_000,
  },
  {
    id: 'club-racing-whites',
    name: 'Atlético del Pasaje Azul',
    shortName: 'PAS',
    reputation: 68,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 20_000_000,
  },
  {
    id: 'club-independiente-reds',
    name: 'Ferroviario del Puente Chico',
    shortName: 'FPC',
    reputation: 65,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 18_000_000,
  },
  {
    id: 'club-san-lorenzo-crows',
    name: 'Deportivo de los Adoquines',
    shortName: 'LOS',
    reputation: 64,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 17_000_000,
  },
  {
    id: 'club-huracan-balloon',
    name: 'Círculo del Parque Sur',
    shortName: 'CPS',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 12,
    budget: 10_000_000,
  },
  {
    id: 'club-lanus-pomegranates',
    name: 'Unión de los Hornos Altos',
    shortName: 'LHA',
    reputation: 60,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 12,
    budget: 12_000_000,
  },
  {
    id: 'club-estudiantes-pinchas',
    name: 'Atlético del Arroyo Pérez',
    shortName: 'ARR',
    reputation: 62,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 15_000_000,
  },
  {
    id: 'club-banfield-greens',
    name: 'Club del Camino Verde',
    shortName: 'CAM',
    reputation: 56,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 9_000_000,
  },
  {
    id: 'club-arsenal-sarandi-reds',
    name: 'Social del Muelle Nuevo',
    shortName: 'SMN',
    reputation: 52,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 7_000_000,
  },
  {
    id: 'club-godoy-cruz-tombinos',
    name: 'Deportivo del Viñedo Alto',
    shortName: 'VIN',
    reputation: 55,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 8_000_000,
  },
  {
    id: 'club-talleres-cordoba-talleres',
    name: 'Unión de las Sierras Bajas',
    shortName: 'LSB',
    reputation: 59,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 12,
    budget: 11_000_000,
  },
  {
    id: 'club-atletico-tucuman-decano',
    name: 'Atlético del Ingenio Norte',
    shortName: 'ING',
    reputation: 54,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 7_500_000,
  },
  {
    id: 'club-belgrano-pirates',
    name: 'Club del Molino Serrano',
    shortName: 'MOL',
    reputation: 50,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 6_000_000,
  },
  {
    id: 'club-velez-sarsfield-whites',
    name: 'Deportivo del Andén Oeste',
    shortName: 'AND',
    reputation: 63,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 16_000_000,
  },
  {
    id: 'club-colon-santa-fe-sabaleros',
    name: 'Atlético de la Isla Verde',
    shortName: 'ISL',
    reputation: 48,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 5_500_000,
  },
  {
    id: 'club-union-santa-fe-tatengues',
    name: 'Unión del Puerto Seco',
    shortName: 'PUE',
    reputation: 46,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 5_000_000,
  },
  {
    id: 'club-central-cordoba-ferroviarios',
    name: 'Ferroviario del Salitral',
    shortName: 'FER',
    reputation: 42,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 4_000_000,
  },
  {
    id: 'club-platense-calamares',
    name: 'Círculo de la Barranca',
    shortName: 'CIR',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-tigre-matadores',
    name: 'Unión de los Juncales',
    shortName: 'LOJ',
    reputation: 35,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
];

// ---------------------------------------------------------------------------
// Segunda Federal Argentina (24 clubs, reputation 12-33)
// ---------------------------------------------------------------------------

const SECOND_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-chacarita-juniors-funebres',
    name: 'Deportivo del Tablón Rojo',
    shortName: 'TAB',
    reputation: 33,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-atlanta-bohemians',
    name: 'Social del Pasaje Ancho',
    shortName: 'SPA',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-all-boys-albos',
    name: 'Atlético de las Quintas',
    shortName: 'LAS',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_700_000,
  },
  {
    id: 'club-almagro-tricolores',
    name: 'Club del Patio Grande',
    shortName: 'PAT',
    reputation: 26,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_200_000,
  },
  {
    id: 'club-san-martin-tucuman-santos',
    name: 'Unión de los Lapachos',
    shortName: 'LOL',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_100_000,
  },
  {
    id: 'club-deportivo-riestra-whites',
    name: 'Deportivo de la Curtiembre',
    shortName: 'CUR',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 700_000,
  },
  {
    id: 'club-san-martin-san-juan-verdes',
    name: 'Atlético de la Acequia Sur',
    shortName: 'ACE',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 850_000,
  },
  {
    id: 'club-instituto-cordoba-gloria',
    name: 'Club de la Cañada Chica',
    shortName: 'CAN',
    reputation: 27,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_300_000,
  },
  {
    id: 'club-deportivo-madryn-patagonia',
    name: 'Deportivo del Golfo Azul',
    shortName: 'GOL',
    reputation: 14,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 400_000,
  },
  {
    id: 'club-santamarina-tandil-springs',
    name: 'Atlético de la Piedra Mansa',
    shortName: 'PIE',
    reputation: 16,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 500_000,
  },
  {
    id: 'club-ferro-carril-oeste-greens',
    name: 'Unión del Taller Viejo',
    shortName: 'TAL',
    reputation: 29,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_600_000,
  },
  {
    id: 'club-brown-adrogue-bears',
    name: 'Social del Ombú Alto',
    shortName: 'SOA',
    reputation: 18,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 600_000,
  },
  {
    id: 'club-chaco-for-ever-tropics',
    name: 'Club de la Tierra Colorada',
    shortName: 'TIE',
    reputation: 19,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 650_000,
  },
  {
    id: 'club-gimnasia-mendoza-blues',
    name: 'Deportivo de las Jarillas',
    shortName: 'LAJ',
    reputation: 21,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 800_000,
  },
  {
    id: 'club-los-andes-blues',
    name: 'Unión del Camino Real',
    shortName: 'CAR',
    reputation: 24,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-quilmes-cerveceros',
    name: 'Atlético del Mástil Blanco',
    shortName: 'MAS',
    reputation: 30,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_800_000,
  },
  {
    id: 'club-flandria-canarios',
    name: 'Club del Telar Viejo',
    shortName: 'TEL',
    reputation: 13,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 380_000,
  },
  {
    id: 'club-villa-dalmine-greens',
    name: 'Deportivo de la Campana Sur',
    shortName: 'CAS',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 450_000,
  },
  {
    id: 'club-guarani-del-port',
    name: 'Unión del Alto Paraná',
    shortName: 'ALT',
    reputation: 12,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 350_000,
  },
  {
    id: 'club-sp-de-belgrano-pioneers',
    name: 'Atlético de los Talares',
    shortName: 'LOT',
    reputation: 17,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 550_000,
  },
  {
    id: 'club-deportivo-armenio-reds',
    name: 'Social del Prado Chico',
    shortName: 'SPC',
    reputation: 13,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 380_000,
  },
  {
    id: 'club-union-sunchales-greens',
    name: 'Deportivo de la Cañada Honda',
    shortName: 'CAH',
    reputation: 14,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 400_000,
  },
  {
    id: 'club-deportivo-morron-blacks',
    name: 'Club del Sauce Moreno',
    shortName: 'SAU',
    reputation: 16,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 480_000,
  },
  {
    id: 'club-guemes-santiago',
    name: 'Atlético de la Banda Vieja',
    shortName: 'BAN',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 420_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const ARGENTINA_LEAGUES: LeagueData[] = [
  {
    id: 'league-primera-division',
    name: 'División Federal Argentina',
    shortName: 'DFA',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
  {
    id: 'league-nacional-b',
    name: 'Segunda Federal Argentina',
    shortName: 'SFA',
    tier: 2,
    clubs: SECOND_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const ARGENTINE_FIRST_NAMES = REGIONAL_NAME_POOLS.Argentine.firstNames;

export const ARGENTINE_LAST_NAMES = REGIONAL_NAME_POOLS.Argentine.lastNames;

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const {
  firstNames: ARGENTINE_FOREIGN_FIRST_NAMES,
  lastNames: ARGENTINE_FOREIGN_LAST_NAMES,
} = regionalNameColumns([
  'Brazilian', 'Uruguayan', 'Colombian', 'Paraguayan', 'Chilean', 'Spanish',
]);

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const ARGENTINA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Argentine', weight: 82 },
    { nationality: 'Brazilian', weight: 5 },
    { nationality: 'Uruguayan', weight: 4 },
    { nationality: 'Colombian', weight: 3 },
    { nationality: 'Paraguayan', weight: 3 },
    { nationality: 'Chilean', weight: 2 },
    { nationality: 'Spanish', weight: 1 },
  ],
  2: [
    { nationality: 'Argentine', weight: 90 },
    { nationality: 'Uruguayan', weight: 4 },
    { nationality: 'Brazilian', weight: 2 },
    { nationality: 'Paraguayan', weight: 2 },
    { nationality: 'Colombian', weight: 1 },
    { nationality: 'Chilean', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const ARGENTINA_DATA: CountryData = {
  key: 'argentina',
  name: 'Argentina',
  nativeNationality: 'Argentine',
  leagues: ARGENTINA_LEAGUES,
  nativeNamePool: {
    firstNames: ARGENTINE_FIRST_NAMES,
    lastNames: ARGENTINE_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(ARGENTINE_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: ARGENTINE_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: ARGENTINA_NATIONALITIES_BY_TIER,
};
