/**
 * Static world data for the Senegalese football pyramid.
 *
 * All club names are clearly fictional but inspired by Senegalese football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 10-25.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Division du Littoral Sénégalais (10 clubs, reputation 10-25)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-asc-jaraaf',
    name: 'Médina des Terrasses',
    shortName: 'MTE',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 2_000_000,
  },
  {
    id: 'club-casa-sport-ziguinchor',
    name: 'Rive de Casamance',
    shortName: 'RCA',
    reputation: 23,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 1_500_000,
  },
  {
    id: 'club-teungueth-fc',
    name: 'Rufisque des Quais',
    shortName: 'RQU',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 1_200_000,
  },
  {
    id: 'club-generation-foot',
    name: 'Thiès du Rail',
    shortName: 'TRA',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 1_300_000,
  },
  {
    id: 'club-diambars-fc',
    name: 'Saly des Dunes',
    shortName: 'SAD',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 1_000_000,
  },
  {
    id: 'club-us-goree',
    name: 'Gorée du Phare',
    shortName: 'GOP',
    reputation: 18,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 700_000,
  },
  {
    id: 'club-as-douanes',
    name: 'Dakar des Entrepôts',
    shortName: 'DEN',
    reputation: 17,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 600_000,
  },
  {
    id: 'club-dakar-sacre-coeur',
    name: 'Ouakam des Hauteurs',
    shortName: 'OHA',
    reputation: 16,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 500_000,
  },
  {
    id: 'club-mbour-pc',
    name: 'Mbour des Pirogues',
    shortName: 'MPI',
    reputation: 13,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 200_000,
  },
  {
    id: 'club-niary-tally',
    name: 'Grand Yoff des Jardins',
    shortName: 'GYJ',
    reputation: 10,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 100_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const SENEGAL_LEAGUES: LeagueData[] = [
  {
    id: 'league-ligue1-senegal',
    name: 'Division du Littoral Sénégalais',
    shortName: 'DLS',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const SENEGALESE_FIRST_NAMES: string[] = [
  'Abdou', 'Abdoulaye', 'Abdourahmane', 'Abibou', 'Aboubacar', 'Adama', 'Alioune', 'Alphonse',
  'Amadou', 'Amath', 'Ameth', 'Amadou-Moustapha', 'Assane', 'Babacar', 'Bamba', 'Bara',
  'Bocar', 'Boucar', 'Boubacar', 'Cheikh', 'Daouda', 'Demba', 'Djibril', 'Elhadj', 'Fallou',
  'Faly', 'Gora', 'Hamady', 'Ibra', 'Lamine', 'Latyr', 'Laye', 'Mademba', 'Malal', 'Malick',
  'Mamadou', 'Mamour', 'Massamba', 'Mbagnick', 'Mbacké', 'Modou', 'Mouhamadou', 'Moustapha',
  'Oumar', 'Pape', 'Samba', 'Serigne', 'Sidath', 'Sidy', 'Souleymane', 'Tafsir', 'Thierno',
  'Waly', 'Youssouf',
];

export const SENEGALESE_LAST_NAMES: string[] = [
  'Bakhoum', 'Ballo', 'Bèye', 'Boccoum', 'Bodian', 'Ciss', 'Cissokho', 'Coundoul', 'Dabo',
  'Dacosta', 'Daïra', 'Dandé', 'Dème', 'Dembel', 'Diadhiou', 'Diagne', 'Diakhaté', 'Diamanka',
  'Diandy', 'Diassy', 'Dièye', 'Dione', 'Diongue', 'Diopou', 'Dossou', 'Dramé', 'Fadiga',
  'Fofaya', 'Gassama', 'Goudiaby', 'Kandé', 'Kassé', 'Kayré', 'Kébé', 'Kéita-Lô', 'Kounta',
  'Lakh', 'Lèye', 'Lô', 'Ly', 'Manga', 'Mangara', 'Mbengue', 'Mbow', 'Ndaw', 'Ndiongue',
  'Ndir', 'Nguirane', 'Niabaly', 'Niangadou', 'Niokhor', 'Ntab', 'Ndiobène', 'Sadio', 'Samb',
  'Sambou', 'Sanokho', 'Sarré', 'Savané', 'Tounkara',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const SENEGAL_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Guinean: [
    'Mohamed', 'Naby', 'Ousmane', 'Sékou', 'Sidiki', 'Souleymane', 'Abdoul', 'Aboubacar',
    'Aly', 'Amadou', 'Ansoumane', 'Boubacar', 'Daouda', 'Fodé', 'Ibrahima', 'Kandia',
    'Lansana', 'Mamadou',
  ],
  Malian: [
    'Mamadou', 'Modibo', 'Oumar', 'Salif', 'Seydou', 'Tidiane', 'Abdoulaye', 'Aboubacar',
    'Adama', 'Aly', 'Amadou', 'Bakary', 'Boubacar', 'Cheick', 'Daouda', 'Habib', 'Ibrahima',
    'Kalifa',
  ],
  Gambian: [
    'Muhammed', 'Musa', 'Ousman', 'Pa', 'Sanna', 'Yusupha', 'Abdou', 'Alieu', 'Amadou',
    'Baboucarr', 'Buba', 'Demba', 'Ebrima', 'Haruna', 'Ibrahim', 'Lamin', 'Malick', 'Momodou',
  ],
  Mauritanian: [
    'Mohamed', 'Moktar', 'Moussa', 'Oumar', 'Sidi', 'Yahya', 'Ahmed', 'Alassane', 'Amadou',
    'Boubacar', 'Cheikh', 'Dah', 'Habib', 'Hamed', 'Hamoud', 'Ismail', 'Lemine', 'Mamadou',
  ],
};

export const SENEGAL_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Guinean: [
    'Magassouba', 'Sangban', 'Sidibé', 'Soumah', 'Sylla', 'Yansané', 'Bangoura', 'Camara',
    'Conté', 'Daffé', 'Danfakha', 'Diawara', 'Doumbouya', 'Fadiga', 'Kaba', 'Kébé', 'Kéïra',
    'Kourouma',
  ],
  Malian: [
    'Kéïta', 'Maiga', 'Sangaré', 'Soumaoro', 'Tangara', 'Traoré', 'Ballo', 'Bathily',
    'Bengaly', 'Berthe', 'Cissé', 'Cissouma', 'Dagnoko', 'Diabate', 'Diakité', 'Fane',
    'Fofana', 'Kassogué',
  ],
  Gambian: [
    'Kinteh', 'Manjang', 'Saidy', 'Sanneh', 'Sanyang', 'Touray', 'Bah', 'Bajinka', 'Bojang',
    'Ceesay', 'Colley', 'Conteh', 'Darboe', 'Demba', 'Drammeh', 'Jallow', 'Jarju', 'Jawara',
  ],
  Mauritanian: [
    'Wane', 'Ba', 'Bah', 'Cissé', 'Diallo', 'Faye', 'Lô', 'Niang', 'Ould-Abdalla',
    'Ould-Ahmed', 'Ould-Bakar', 'Ould-Bilal', 'Ould-Dah', 'Ould-Hacen', 'Ould-Lemine',
    'Ould-Salem', 'Sy',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const SENEGAL_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Senegalese', weight: 90 },
    { nationality: 'Guinean', weight: 4 },
    { nationality: 'Malian', weight: 3 },
    { nationality: 'Gambian', weight: 2 },
    { nationality: 'Mauritanian', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const SENEGAL_DATA: CountryData = {
  key: 'senegal',
  name: 'Senegal',
  nativeNationality: 'Senegalese',
  leagues: SENEGAL_LEAGUES,
  nativeNamePool: {
    firstNames: SENEGALESE_FIRST_NAMES,
    lastNames: SENEGALESE_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(SENEGAL_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: SENEGAL_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: SENEGAL_NATIONALITIES_BY_TIER,
  secondary: true,
};
