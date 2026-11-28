/**
 * Static world data for the Brazilian football pyramid.
 *
 * All club names are clearly fictional but inspired by Brazilian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. Divisão Nacional Brasileira clubs are 40-80; Segunda Nacional Brasileira 15-38.
 * Brazilian players commonly go by single names or short nicknames.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';
import { REGIONAL_NAME_POOLS, regionalNameColumns } from '@/data/regionalNames';

// ---------------------------------------------------------------------------
// Divisão Nacional Brasileira (20 clubs, reputation 40-80)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-flamengo-reds',
    name: 'Atlético do Cais Novo',
    shortName: 'CAI',
    reputation: 80,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 16,
    budget: 60_000_000,
  },
  {
    id: 'club-palmeiras-greens',
    name: 'Clube do Campo da Serra',
    shortName: 'CAM',
    reputation: 78,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 15,
    budget: 55_000_000,
  },
  {
    id: 'club-atletico-mineiro-roosters',
    name: 'União da Mata Alta',
    shortName: 'UMA',
    reputation: 76,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 14,
    budget: 45_000_000,
  },
  {
    id: 'club-sao-paulo-tricolor',
    name: 'Esporte Clube Ponte de Pedra',
    shortName: 'EPP',
    reputation: 74,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 16,
    budget: 40_000_000,
  },
  {
    id: 'club-corinthians-faithful',
    name: 'Associação do Vale do Sol',
    shortName: 'AVS',
    reputation: 73,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 14,
    budget: 38_000_000,
  },
  {
    id: 'club-santos-fish',
    name: 'Atlético da Enseada Verde',
    shortName: 'ENS',
    reputation: 68,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 17,
    budget: 25_000_000,
  },
  {
    id: 'club-fluminense-tricolor',
    name: 'Clube das Laranjeiras Altas',
    shortName: 'LAR',
    reputation: 70,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 30_000_000,
  },
  {
    id: 'club-internacional-colorados',
    name: 'União do Arroio Sul',
    shortName: 'UAS',
    reputation: 72,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 35_000_000,
  },
  {
    id: 'club-gremio-grizzlies',
    name: 'Esporte do Moinho Velho',
    shortName: 'EMV',
    reputation: 71,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 32_000_000,
  },
  {
    id: 'club-botafogo-star',
    name: 'Associação Morro do Farol',
    shortName: 'AMF',
    reputation: 66,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 12,
    budget: 22_000_000,
  },
  {
    id: 'club-vasco-crosses',
    name: 'Clube da Baía Serena',
    shortName: 'BAI',
    reputation: 64,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 20_000_000,
  },
  {
    id: 'club-cruzeiro-foxes',
    name: 'Atlético das Veredas',
    shortName: 'VER',
    reputation: 67,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 13,
    budget: 24_000_000,
  },
  {
    id: 'club-athletico-paranaense-hurricane',
    name: 'União dos Pinhais do Sul',
    shortName: 'UPS',
    reputation: 65,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 13,
    budget: 21_000_000,
  },
  {
    id: 'club-fortaleza-lions',
    name: 'Esporte Clube Duna Branca',
    shortName: 'EDB',
    reputation: 60,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 15_000_000,
  },
  {
    id: 'club-bahia-sailors',
    name: 'Atlético da Ribeira Nova',
    shortName: 'RIB',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 14_000_000,
  },
  {
    id: 'club-goias-esmeraldino',
    name: 'Clube do Cerrado Alto',
    shortName: 'CER',
    reputation: 52,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 9_000_000,
  },
  {
    id: 'club-sport-recife-lions',
    name: 'União das Pontes do Capibaribe',
    shortName: 'UPC',
    reputation: 50,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 8_000_000,
  },
  {
    id: 'club-cuiaba-golden',
    name: 'Esporte do Pantanal Norte',
    shortName: 'EPN',
    reputation: 45,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 6_000_000,
  },
  {
    id: 'club-ceara-sharks',
    name: 'Atlético da Lagoa Clara',
    shortName: 'LAG',
    reputation: 48,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 7_000_000,
  },
  {
    id: 'club-america-mineiro-rabbits',
    name: 'Clube das Pedreiras Altas',
    shortName: 'PED',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 5_000_000,
  },
];

// ---------------------------------------------------------------------------
// Segunda Nacional Brasileira (20 clubs, reputation 15-38)
// ---------------------------------------------------------------------------

const SECOND_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-santos-b-beach',
    name: 'Esporte da Ponta do Mar',
    shortName: 'EPM',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
  {
    id: 'club-ponte-preta-macaques',
    name: 'Atlético Campinas',
    shortName: 'CAP',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-guarani-indians',
    name: 'SC Guarani Paulista',
    shortName: 'GUA',
    reputation: 32,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-sampaio-correa-blues',
    name: 'União da Ilha do Vento',
    shortName: 'UIV',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_200_000,
  },
  {
    id: 'club-tombense-reds',
    name: 'Clube do Vale dos Ipês',
    shortName: 'VAL',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 800_000,
  },
  {
    id: 'club-coritiba-greens',
    name: 'Atlético das Araucárias Altas',
    shortName: 'ARA',
    reputation: 35,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 8,
    budget: 3_000_000,
  },
  {
    id: 'club-ituano-roosters',
    name: 'União do Salto Verde',
    shortName: 'USV',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 900_000,
  },
  {
    id: 'club-chapecoense-greens',
    name: 'Esporte do Oeste Serrano',
    shortName: 'EOS',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
  {
    id: 'club-operario-ferroviario-iron',
    name: 'Clube da Oficina Nova',
    shortName: 'OFI',
    reputation: 24,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-abc-troopers',
    name: 'Atlético da Ladeira do Sol',
    shortName: 'LAD',
    reputation: 18,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 600_000,
  },
  {
    id: 'club-paysandu-remo',
    name: 'União das Docas do Norte',
    shortName: 'UDN',
    reputation: 26,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_300_000,
  },
  {
    id: 'club-figueirense-sharks',
    name: 'Clube da Ponte Insular',
    shortName: 'PON',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-criciuma-tigers',
    name: 'Esporte do Vale do Carvão',
    shortName: 'EVC',
    reputation: 33,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-novorizontino-red',
    name: 'Atlético da Serra Dourada',
    shortName: 'SER',
    reputation: 21,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 850_000,
  },
  {
    id: 'club-vila-nova-tigers',
    name: 'Clube do Setor dos Buritis',
    shortName: 'SET',
    reputation: 23,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 950_000,
  },
  {
    id: 'club-londrina-tubarao',
    name: 'União do Bosque Roxo',
    shortName: 'UBR',
    reputation: 19,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 700_000,
  },
  {
    id: 'club-botafogo-sp-stars',
    name: 'Esporte Clube do Cafezal',
    shortName: 'ESP',
    reputation: 29,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_700_000,
  },
  {
    id: 'club-avai-seagulls',
    name: 'Clube da Lagoa do Sul',
    shortName: 'LAS',
    reputation: 27,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_400_000,
  },
  {
    id: 'club-nautico-sailors',
    name: 'Atlético do Cais das Pontes',
    shortName: 'CPO',
    reputation: 17,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 550_000,
  },
  {
    id: 'club-confianca-confidence',
    name: 'União da Colina do Rio',
    shortName: 'UCR',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 400_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const BRAZIL_LEAGUES: LeagueData[] = [
  {
    id: 'league-serie-a',
    name: 'Divisão Nacional Brasileira',
    shortName: 'DNB',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
  {
    id: 'league-serie-b',
    name: 'Segunda Nacional Brasileira',
    shortName: 'SNB',
    tier: 2,
    clubs: SECOND_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (Brazilian players often use single names or short nicknames)
// ---------------------------------------------------------------------------

export const BRAZILIAN_FIRST_NAMES = REGIONAL_NAME_POOLS.Brazilian.firstNames;

export const BRAZILIAN_LAST_NAMES = REGIONAL_NAME_POOLS.Brazilian.lastNames;

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const {
  firstNames: BRAZILIAN_FOREIGN_FIRST_NAMES,
  lastNames: BRAZILIAN_FOREIGN_LAST_NAMES,
} = regionalNameColumns([
  'Argentine', 'Colombian', 'Uruguayan', 'Chilean', 'Venezuelan', 'Portuguese',
]);

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const BRAZIL_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Brazilian', weight: 85 },
    { nationality: 'Argentine', weight: 5 },
    { nationality: 'Colombian', weight: 3 },
    { nationality: 'Uruguayan', weight: 3 },
    { nationality: 'Chilean', weight: 2 },
    { nationality: 'Venezuelan', weight: 1 },
    { nationality: 'Portuguese', weight: 1 },
  ],
  2: [
    { nationality: 'Brazilian', weight: 92 },
    { nationality: 'Argentine', weight: 3 },
    { nationality: 'Colombian', weight: 2 },
    { nationality: 'Uruguayan', weight: 2 },
    { nationality: 'Chilean', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const BRAZIL_DATA: CountryData = {
  key: 'brazil',
  name: 'Brazil',
  nativeNationality: 'Brazilian',
  leagues: BRAZIL_LEAGUES,
  nativeNamePool: {
    firstNames: BRAZILIAN_FIRST_NAMES,
    lastNames: BRAZILIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(BRAZILIAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: BRAZILIAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: BRAZIL_NATIONALITIES_BY_TIER,
};
