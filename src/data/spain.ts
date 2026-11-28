/**
 * Static world data for the Spanish football pyramid.
 *
 * All club names are clearly fictional but inspired by Spanish football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. Iberian Primera clubs are 55-95; Segunda 25-50.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';
import { REGIONAL_NAME_POOLS, regionalNameColumns } from '@/data/regionalNames';

// ---------------------------------------------------------------------------
// Iberian Primera (20 clubs, reputation 55-95)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-royal-madrid-fc',
    name: 'Unión del Manzanares',
    shortName: 'MAN',
    reputation: 95,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 17,
    budget: 300_000_000,
  },
  {
    id: 'club-barcelona-eagles',
    name: 'Esportiu Ponent Blau',
    shortName: 'PON',
    reputation: 93,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 19,
    budget: 250_000_000,
  },
  {
    id: 'club-atletico-reds',
    name: 'Deportivo de las Vistillas',
    shortName: 'LAS',
    reputation: 88,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 14,
    budget: 120_000_000,
  },
  {
    id: 'club-sevilla-toreros',
    name: 'Círculo del Aljarafe',
    shortName: 'CIR',
    reputation: 82,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 15,
    budget: 70_000_000,
  },
  {
    id: 'club-valencia-bats',
    name: 'Unió de la Séquia',
    shortName: 'UNI',
    reputation: 79,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 13,
    budget: 50_000_000,
  },
  {
    id: 'club-real-sociedad-north',
    name: 'Itsasargi Kirol Elkartea',
    shortName: 'IKE',
    reputation: 75,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 16,
    budget: 40_000_000,
  },
  {
    id: 'club-bilbao-lions',
    name: 'Ibaizabal Ibai Kluba',
    shortName: 'IIK',
    reputation: 74,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 17,
    budget: 38_000_000,
  },
  {
    id: 'club-betis-greens',
    name: 'Atlético de la Vega Sur',
    shortName: 'VEG',
    reputation: 72,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 12,
    budget: 35_000_000,
  },
  {
    id: 'club-villarreal-yellows',
    name: 'Club del Azahar Alto',
    shortName: 'AZA',
    reputation: 76,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 14,
    budget: 45_000_000,
  },
  {
    id: 'club-osasuna-reds',
    name: 'Unión del Arga',
    shortName: 'ARG',
    reputation: 62,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 18_000_000,
  },
  {
    id: 'club-celta-vigo-blues',
    name: 'Atlético da Ría Clara',
    shortName: 'RIA',
    reputation: 65,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 22_000_000,
  },
  {
    id: 'club-granada-pomegranates',
    name: 'Deportivo del Genil',
    shortName: 'GEN',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 12_000_000,
  },
  {
    id: 'club-getafe-blues',
    name: 'Unión del Cerro Bajo',
    shortName: 'CER',
    reputation: 60,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 15_000_000,
  },
  {
    id: 'club-mallorca-islands',
    name: 'Esportiu Tramuntana',
    shortName: 'TRA',
    reputation: 57,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 10_000_000,
  },
  {
    id: 'club-alaves-cats',
    name: 'Araba Mendialdea',
    shortName: 'ARA',
    reputation: 55,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 9_000_000,
  },
  {
    id: 'club-rayo-vallecano-rays',
    name: 'Unión del Arroyo Seco',
    shortName: 'ARR',
    reputation: 61,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 14_000_000,
  },
  {
    id: 'club-almeria-reds',
    name: 'Club del Poniente Salino',
    shortName: 'POS',
    reputation: 56,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 8,
    budget: 11_000_000,
  },
  {
    id: 'club-cadiz-yellows',
    name: 'Atlético de los Esteros',
    shortName: 'LOS',
    reputation: 55,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 8_000_000,
  },
  {
    id: 'club-girona-reds',
    name: 'Esportiu de la Gavarresa',
    shortName: 'GAV',
    reputation: 68,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 25_000_000,
  },
  {
    id: 'club-las-palmas-canaries',
    name: 'Unión de los Alisios',
    shortName: 'LOA',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 12_000_000,
  },
];

// ---------------------------------------------------------------------------
// Iberian Segunda (22 clubs, reputation 25-50)
// ---------------------------------------------------------------------------

const SECOND_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-zaragoza-kings',
    name: 'Club del Galacho',
    shortName: 'GAL',
    reputation: 50,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 7_000_000,
  },
  {
    id: 'club-sporting-gijon-miners',
    name: 'Deportivo del Nalón Bajo',
    shortName: 'NAL',
    reputation: 48,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 6_000_000,
  },
  {
    id: 'club-racing-santander-anchors',
    name: 'Unión de la Bahía Verde',
    shortName: 'BAH',
    reputation: 46,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 5_500_000,
  },
  {
    id: 'club-valladolid-purples',
    name: 'Atlético del Pisuerga Alto',
    shortName: 'PIS',
    reputation: 47,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 6_000_000,
  },
  {
    id: 'club-tenerife-blues',
    name: 'Club de la Caldera Norte',
    shortName: 'CAL',
    reputation: 44,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 4_500_000,
  },
  {
    id: 'club-leganes-cucumbers',
    name: 'Unión del Carrascal',
    shortName: 'CAR',
    reputation: 45,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 5_000_000,
  },
  {
    id: 'club-mirandes-red-whites',
    name: 'Atlético del Desfiladero',
    shortName: 'DES',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-burgos-whites',
    name: 'Círculo del Arlanzón',
    shortName: 'CIA',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_800_000,
  },
  {
    id: 'club-eldense-greens',
    name: 'Esportiu del Calçat',
    shortName: 'CAC',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-huesca-mountains',
    name: 'Club de la Hoya Alta',
    shortName: 'HOY',
    reputation: 40,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
  {
    id: 'club-eibar-hammers',
    name: 'Deba Errota Kirola',
    shortName: 'DEK',
    reputation: 43,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 4_000_000,
  },
  {
    id: 'club-levante-frogs',
    name: 'Unió del Grau Est',
    shortName: 'UGE',
    reputation: 46,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 5_500_000,
  },
  {
    id: 'club-cordoba-caliphs',
    name: 'Club de la Campiña Clara',
    shortName: 'CAM',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-andorra-eagles',
    name: 'Esportiu de la Vall Fosca',
    shortName: 'VAL',
    reputation: 25,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-malaga-suns',
    name: 'Unión del Palo Alto',
    shortName: 'PAL',
    reputation: 45,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 5_000_000,
  },
  {
    id: 'club-ferrol-sailors',
    name: 'Atlético das Fragas',
    shortName: 'FRA',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_800_000,
  },
  {
    id: 'club-oviedo-blues',
    name: 'Club del Naranco Norte',
    shortName: 'NAR',
    reputation: 42,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 4_000_000,
  },
  {
    id: 'club-sestao-river',
    name: 'Nerbioi Ibar Kluba',
    shortName: 'NIK',
    reputation: 27,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_200_000,
  },
  {
    id: 'club-alcorcon-blues',
    name: 'Unión de los Olmos',
    shortName: 'LOO',
    reputation: 32,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-cartagena-navy',
    name: 'Club del Muelle Viejo',
    shortName: 'MUE',
    reputation: 35,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-ponferradina-miners',
    name: 'Atlético de los Castaños',
    shortName: 'LOC',
    reputation: 29,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_600_000,
  },
  {
    id: 'club-lugo-romans',
    name: 'Deportivo da Ponte Vella',
    shortName: 'POV',
    reputation: 26,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_100_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const SPAIN_LEAGUES: LeagueData[] = [
  {
    id: 'league-la-liga',
    name: 'Iberian Primera',
    shortName: 'IPR',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
  {
    id: 'league-segunda',
    name: 'Iberian Segunda',
    shortName: 'ISE',
    tier: 2,
    clubs: SECOND_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const SPANISH_FIRST_NAMES = REGIONAL_NAME_POOLS.Spanish.firstNames;

export const SPANISH_LAST_NAMES = REGIONAL_NAME_POOLS.Spanish.lastNames;

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const {
  firstNames: SPANISH_FOREIGN_FIRST_NAMES,
  lastNames: SPANISH_FOREIGN_LAST_NAMES,
} = regionalNameColumns([
  'Brazilian', 'Argentine', 'French', 'Portuguese', 'Moroccan', 'Senegalese', 'German', 'English',
]);

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const SPAIN_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Spanish', weight: 55 },
    { nationality: 'Brazilian', weight: 12 },
    { nationality: 'Argentine', weight: 10 },
    { nationality: 'French', weight: 7 },
    { nationality: 'Portuguese', weight: 6 },
    { nationality: 'Moroccan', weight: 3 },
    { nationality: 'Senegalese', weight: 2 },
    { nationality: 'German', weight: 3 },
    { nationality: 'English', weight: 2 },
  ],
  2: [
    { nationality: 'Spanish', weight: 75 },
    { nationality: 'Brazilian', weight: 6 },
    { nationality: 'Argentine', weight: 5 },
    { nationality: 'French', weight: 5 },
    { nationality: 'Portuguese', weight: 4 },
    { nationality: 'Moroccan', weight: 2 },
    { nationality: 'Senegalese', weight: 1 },
    { nationality: 'English', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const SPAIN_DATA: CountryData = {
  key: 'spain',
  name: 'Spain',
  nativeNationality: 'Spanish',
  leagues: SPAIN_LEAGUES,
  nativeNamePool: {
    firstNames: SPANISH_FIRST_NAMES,
    lastNames: SPANISH_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(SPANISH_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: SPANISH_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: SPAIN_NATIONALITIES_BY_TIER,
};
