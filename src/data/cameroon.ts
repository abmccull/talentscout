/**
 * Static world data for the Cameroonian football pyramid.
 *
 * All club names are clearly fictional but inspired by Cameroonian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 10-25.
 * Secondary country: generates clubs and players but does not simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Cameroonian National Division (10 clubs, reputation 10-25)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-coton-sport-garoua',
    name: 'Rive de la Bénoué',
    shortName: 'RBE',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-canon-yaounde',
    name: 'Étoile de Mfoundi',
    shortName: 'EMF',
    reputation: 23,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 6,
    budget: 1_600_000,
  },
  {
    id: 'club-union-douala',
    name: 'Douala des Chantiers',
    shortName: 'DCH',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_400_000,
  },
  {
    id: 'club-tonnerre-yaounde',
    name: 'Collines du Centre',
    shortName: 'CCE',
    reputation: 20,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-pwd-bamenda',
    name: 'Bamenda Ridge',
    shortName: 'BRI',
    reputation: 18,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 750_000,
  },
  {
    id: 'club-fovu-baham',
    name: 'Baham des Plateaux',
    shortName: 'BPL',
    reputation: 17,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 600_000,
  },
  {
    id: 'club-bamboutos-fc',
    name: 'Union du Noun',
    shortName: 'NON',
    reputation: 15,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 4,
    budget: 450_000,
  },
  {
    id: 'club-les-astres-douala',
    name: 'Port du Wouri',
    shortName: 'PWO',
    reputation: 14,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 3,
    budget: 300_000,
  },
  {
    id: 'club-eding-sport',
    name: 'Lékié des Sources',
    shortName: 'LSO',
    reputation: 12,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 200_000,
  },
  {
    id: 'club-stade-renard',
    name: 'Loum des Vergers',
    shortName: 'LVE',
    reputation: 10,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 100_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const CAMEROON_LEAGUES: LeagueData[] = [
  {
    id: 'league-elite-one',
    name: 'Cameroonian National Division',
    shortName: 'CMD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const CAMEROONIAN_FIRST_NAMES: string[] = [
  'Abanda', 'Alain', 'Aloys', 'Anselme', 'Arnaud', 'Armel', 'Arsène', 'Auguste', 'Aurèle',
  'Basile', 'Bertrand', 'Boris', 'Calvin', 'Cédric', 'Célestin', 'Clément', 'Constant',
  'Cyrille', 'Denis', 'Désiré', 'Dieudonné', 'Donatien', 'Émile', 'Emmanuel', 'Fabien',
  'Fernand', 'Firmin', 'Florent', 'Gaëtan', 'Gérard', 'Ghislain', 'Hervé', 'Joachim', 'Jonas',
  'Josué', 'Landry', 'Lazare', 'Léandre', 'Léon', 'Lionel', 'Loïc', 'Marcel', 'Martial',
  'Maxime', 'Modeste', 'Narcisse', 'Olivier', 'Parfait', 'Prosper', 'René', 'Rodrigue',
  'Serge', 'Simplice', 'Sylvain', 'Théophile', 'Victorien', 'Yves',
];

export const CAMEROONIAN_LAST_NAMES: string[] = [
  'Abanda', 'Abessolo', 'Abomo', 'Akamba', 'Akono', 'Akwa', 'Ambassa', 'Amougou', 'Ango',
  'Atangana', 'Ateba', 'Awana', 'Ayinda', 'Banadzem', 'Bebey', 'Belinga', 'Biloa', 'Bitang',
  'Diboundje', 'Djoumessi', 'Ebanda', 'Ebéné', 'Ekani', 'Ekobo', 'Ekoua', 'Essama', 'Essomba',
  'Eyango', 'Fobasso', 'Fokam', 'Fotso', 'Gwet', 'Kamdem', 'Kamga', 'Kamsu', 'Kenfack',
  'Ketchankeu', 'Kouam', 'Kuitche', 'Libong', 'Likeng', 'Lissouck', 'Mballa', 'Mbassi',
  'Mbelek', 'Mbida', 'Mebenga', 'Mefire', 'Mengue', 'Metou', 'Ndongo', 'Ngassam', 'Ngassa',
  'Ngono', 'Nguemé', 'Tchinda', 'Tchouake', 'Wamba', 'Zang',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const CAMEROONIAN_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Nigerian: [
    'Adelaja', 'Ademide', 'Adetola', 'Ajibola', 'Akintayo', 'Ayobami', 'Ayodele', 'Ayomide',
    'Babajide', 'Babatunde', 'Bolaji', 'Chibuzo', 'Chidubem', 'Chiemeka', 'Chigozie',
    'Chijioke', 'Chinedu', 'Chinonso',
  ],
  Chadian: [
    'Issa', 'Khamis', 'Madjinan', 'Mahamat', 'Moussa', 'Ousman', 'Saleh', 'Abakar', 'Adoum',
    'Ahmat', 'Alhadji', 'Brahim', 'Djimadoum', 'Haroun',
  ],
  Gabonese: [
    'Élie', 'Fabrice', 'Gildas', 'Ghislain', 'Jules', 'Landry', 'Lucien', 'Martial', 'Sylvain',
    'Achille', 'Aimé', 'Alain', 'Armand', 'Brice', 'Clément', 'Désiré',
  ],
  'Central African': [
    'Denis', 'Désiré', 'Firmin', 'Gervais', 'Landry', 'Marcel', 'Nestor', 'Prosper', 'Serge',
    'Aimé', 'André', 'Augustin', 'Basile', 'Benoît', 'Brice', 'Cyrille',
  ],
};

export const CAMEROONIAN_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Nigerian: [
    'Adelodun', 'Adeniji', 'Adeoye', 'Adepegba', 'Adetunji', 'Adewole', 'Ajayi', 'Akindapo',
    'Akintade', 'Akintayo', 'Akinsipe', 'Akinwumi', 'Alabi', 'Arowolo', 'Awolowo', 'Balewa',
    'Chukwudi', 'Daramola',
  ],
  Chadian: [
    'Doka', 'Garba', 'Hassan', 'Khamis', 'Mahamoud', 'Mbaïna', 'Moussaï', 'Salamat', 'Younous',
    'Abdallah', 'Adji', 'Alifa', 'Arabi', 'Barka', 'Bechir', 'Djarma',
  ],
  Gabonese: [
    'Makaya', 'Mbadinga', 'Mbaïe', 'Mboundou', 'Moukagni', 'Ndinga', 'Ngoua', 'Nzamba',
    'Obame', 'Anguile', 'Badinga', 'Bekale', 'Boussougou', 'Engonga', 'Ibinga', 'Iguela',
  ],
  'Central African': [
    'Koyagbélé', 'Madji', 'Mandaba', 'Mbayé', 'Mokopi', 'Nabia', 'Ngatoua', 'Wanga', 'Zongo',
    'Balekouzou', 'Bangué', 'Banza', 'Danga', 'Gbanga', 'Gouandjika', 'Kogui',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const CAMEROON_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Cameroonian', weight: 90 },
    { nationality: 'Nigerian', weight: 4 },
    { nationality: 'Chadian', weight: 3 },
    { nationality: 'Gabonese', weight: 2 },
    { nationality: 'Central African', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const CAMEROON_DATA: CountryData = {
  key: 'cameroon',
  name: 'Cameroon',
  nativeNationality: 'Cameroonian',
  leagues: CAMEROON_LEAGUES,
  nativeNamePool: {
    firstNames: CAMEROONIAN_FIRST_NAMES,
    lastNames: CAMEROONIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(CAMEROONIAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: CAMEROONIAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: CAMEROON_NATIONALITIES_BY_TIER,
  secondary: true,
};
