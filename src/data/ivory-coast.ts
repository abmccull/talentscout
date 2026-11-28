/**
 * Static world data for the Ivorian football pyramid.
 *
 * All club names are clearly fictional but inspired by Ivorian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 10-30.
 * Secondary country: generates clubs and players but does not simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Division des Lagunes (10 clubs, reputation 10-30)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-asec-mimosas',
    name: 'Abidjan des Palmes',
    shortName: 'APA',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_000_000,
  },
  {
    id: 'club-africa-sports',
    name: 'Treichville des Quais',
    shortName: 'TQU',
    reputation: 28,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-stade-dabidjan',
    name: 'Banco des Sources',
    shortName: 'BSO',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_800_000,
  },
  {
    id: 'club-soa-bouake',
    name: 'Bouaké des Vergers',
    shortName: 'BVE',
    reputation: 23,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-sporting-club-gagnoa',
    name: 'Gagnoa des Collines',
    shortName: 'GCO',
    reputation: 21,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
  {
    id: 'club-racing-club-abidjan',
    name: 'Cocody des Rives',
    shortName: 'CRI',
    reputation: 19,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 5,
    budget: 750_000,
  },
  {
    id: 'club-stella-dadjame',
    name: 'Adjamé des Ateliers',
    shortName: 'AAT',
    reputation: 17,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 4,
    budget: 500_000,
  },
  {
    id: 'club-issia-wazi',
    name: 'Issia des Hauts',
    shortName: 'IHA',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 350_000,
  },
  {
    id: 'club-san-pedro-fc',
    name: 'San-Pédro des Dunes',
    shortName: 'SDU',
    reputation: 13,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 200_000,
  },
  {
    id: 'club-moossou-fc',
    name: 'Grand-Bassam du Phare',
    shortName: 'GPH',
    reputation: 10,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 100_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const IVORY_COAST_LEAGUES: LeagueData[] = [
  {
    id: 'league-ligue1-ivoire',
    name: 'Division des Lagunes',
    shortName: 'DLG',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const IVORIAN_FIRST_NAMES: string[] = [
  'Abel', 'Abdoul', 'Abraham', 'Adama', 'Alban', 'Amara', 'Ange', 'Aristide', 'Armand',
  'Arnaud', 'Arsène', 'Bakary', 'Basile', 'Benoît', 'Boris', 'Brice', 'Charles', 'Clément',
  'Clovis', 'Constant', 'Cyrille', 'Daouda', 'Davy', 'Désiré', 'Élie', 'Emmanuel', 'Fabrice',
  'Fernand', 'Firmin', 'Flavien', 'Gaston', 'Ghislain', 'Hervé', 'Hubert', 'Idriss', 'Ismaël',
  'Jean-Baptiste', 'Jules', 'Landry', 'Lazare', 'Léon', 'Loïc', 'Marcel', 'Martial',
  'Mathurin', 'Noé', 'Oumar', 'Pascal', 'Placide', 'Roland', 'Serge', 'Silvère', 'Souleymane',
  'Théodore', 'Valéry', 'Vincent', 'Wilfrid', 'Yves',
];

export const IVORIAN_LAST_NAMES: string[] = [
  'Abié', 'Adahi', 'Adiko', 'Adon', 'Ahoua', 'Ahoussou', 'Aka', 'Akassou', 'Aké', 'Akissi',
  'Akouan', 'Akpa', 'Allangba', 'Aman', 'Amichia', 'Anan', 'Andé', 'Ano', 'Assalé', 'Assi',
  'Atté', 'Amani', 'Ayao', 'Bahi', 'Bakassa', 'Bédié', 'Béké', 'Bohoussou', 'Bolou', 'Brou',
  'Dagbo', 'Dago', 'Dakouri', 'Diby', 'Djaha', 'Djedje', 'Djiho', 'Djouka', 'Doffou', 'Doua',
  'Gbakoua', 'Gnahoré', 'Gondo', 'Gooré', 'Kadjo', 'Kakou', 'Kassi', 'Kéhi', 'Koffi-Konan',
  'Kouadio', 'Kouamé', 'Koula', 'Kpan', 'Kpassé', 'Lidji', 'Nango', 'Niamien', 'Nguessan',
  'Seka', 'Soukou', 'Tano', 'Yadi', 'Yao-Kouassi', 'Zadi',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const IVORIAN_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Malian: [
    'Boubacar', 'Cheick', 'Daouda', 'Habib', 'Ibrahima', 'Kalifa', 'Mamadou', 'Modibo',
    'Oumar', 'Salif', 'Seydou', 'Tidiane', 'Abdoulaye', 'Aboubacar', 'Adama', 'Aly', 'Amadou',
    'Bakary',
  ],
  Burkinabe: [
    'Daouda', 'Idrissa', 'Issa', 'Kader', 'Lassané', 'Mahamadi', 'Mathias', 'Moussa', 'Oumar',
    'Salif', 'Seydou', 'Yacouba', 'Abdramane', 'Adama', 'Alain', 'Assane', 'Boubacar',
    'Clément',
  ],
  Ghanaian: [
    'Nana', 'Nathan', 'Nii', 'Ntim', 'Nuhu', 'Philip', 'Prince', 'Prosper', 'Richmond',
    'Selorm', 'Sena', 'Solomon', 'Tetteh', 'Wisdom', 'Yao', 'Yaw', 'Ato', 'Akwasi',
  ],
  Guinean: [
    'Daouda', 'Fodé', 'Ibrahima', 'Kandia', 'Lansana', 'Mamadou', 'Mohamed', 'Naby', 'Ousmane',
    'Sékou', 'Sidiki', 'Souleymane', 'Abdoul', 'Aboubacar', 'Aly', 'Amadou', 'Ansoumane',
    'Boubacar',
  ],
};

export const IVORIAN_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Malian: [
    'Dagnoko', 'Diabate', 'Diakité', 'Fane', 'Fofana', 'Kassogué', 'Kéïta', 'Maiga', 'Sangaré',
    'Soumaoro', 'Tangara', 'Traoré', 'Ballo', 'Bathily', 'Bengaly', 'Berthe', 'Cissé',
    'Cissouma',
  ],
  Burkinabe: [
    'Gansonré', 'Kaboré', 'Kafando', 'Kambiré', 'Kiemdé', 'Kinda', 'Nikièma', 'Ouédraogo',
    'Sawadogo', 'Sombié', 'Thiombiano', 'Zabré', 'Bazié', 'Bationo', 'Bayala', 'Béré',
    'Compaoré', 'Dabiré',
  ],
  Ghanaian: [
    'Eghan', 'Ewusi', 'Fiadzo', 'Ghartey', 'Hagan', 'Kankam', 'Koomson', 'Kpodo', 'Larbi',
    'Lartey', 'Ntiamoah', 'Nyalemegbe', 'Odamtten', 'Odartey', 'Osafo', 'Owusu-Ankomah',
    'Sakyi', 'Tsikata',
  ],
  Guinean: [
    'Doumbouya', 'Fadiga', 'Kaba', 'Kébé', 'Kéïra', 'Kourouma', 'Magassouba', 'Sangban',
    'Sidibé', 'Soumah', 'Sylla', 'Yansané', 'Bangoura', 'Camara', 'Conté', 'Daffé', 'Danfakha',
    'Diawara',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const IVORY_COAST_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Ivorian', weight: 88 },
    { nationality: 'Malian', weight: 4 },
    { nationality: 'Burkinabe', weight: 3 },
    { nationality: 'Ghanaian', weight: 3 },
    { nationality: 'Guinean', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const IVORY_COAST_DATA: CountryData = {
  key: 'ivorycoast',
  name: 'Ivory Coast',
  nativeNationality: 'Ivorian',
  leagues: IVORY_COAST_LEAGUES,
  nativeNamePool: {
    firstNames: IVORIAN_FIRST_NAMES,
    lastNames: IVORIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(IVORIAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: IVORIAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: IVORY_COAST_NATIONALITIES_BY_TIER,
  secondary: true,
};
