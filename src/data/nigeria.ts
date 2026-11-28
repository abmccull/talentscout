/**
 * Static world data for the Nigerian football pyramid.
 *
 * All club names are clearly fictional but inspired by Nigerian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 15-40.
 * Secondary country: generates clubs and players but does not simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Nigerian National Division (12 clubs, reputation 15-40)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-enyimba-warriors',
    name: 'Aba Weavers Athletic',
    shortName: 'AWA',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 5_000_000,
  },
  {
    id: 'club-kano-pillars',
    name: 'Kano Lanterns',
    shortName: 'KLA',
    reputation: 38,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 4_500_000,
  },
  {
    id: 'club-rangers-international',
    name: 'Enugu Hill Railway',
    shortName: 'EHR',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 3_500_000,
  },
  {
    id: 'club-plateau-united-fc',
    name: 'Jos Ridge Athletic',
    shortName: 'JRA',
    reputation: 33,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 2_800_000,
  },
  {
    id: 'club-rivers-dolphins',
    name: 'Port Harcourt Creekside',
    shortName: 'PHC',
    reputation: 32,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 2_500_000,
  },
  {
    id: 'club-shooting-stars',
    name: 'Ibadan Courtyard',
    shortName: 'ICO',
    reputation: 30,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-heartland-fc',
    name: 'Owerri Palmgrove',
    shortName: 'OPA',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 1_800_000,
  },
  {
    id: 'club-sunshine-stars',
    name: 'Akure Rockside',
    shortName: 'ARO',
    reputation: 26,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_400_000,
  },
  {
    id: 'club-kwara-united',
    name: 'Ilorin West Bank',
    shortName: 'IWB',
    reputation: 24,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_000_000,
  },
  {
    id: 'club-akwa-starlets',
    name: 'Uyo Orchard Athletic',
    shortName: 'UOA',
    reputation: 21,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 700_000,
  },
  {
    id: 'club-lobi-stars',
    name: 'Makurdi Ferry',
    shortName: 'MFE',
    reputation: 18,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 4,
    budget: 400_000,
  },
  {
    id: 'club-abia-warriors',
    name: 'Umuahia Market Road',
    shortName: 'UMR',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 200_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const NIGERIA_LEAGUES: LeagueData[] = [
  {
    id: 'league-npfl',
    name: 'Nigerian National Division',
    shortName: 'NND',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const NIGERIAN_FIRST_NAMES: string[] = [
  'Adebimpe', 'Adebisi', 'Adebola', 'Adeboye', 'Adefemi', 'Adegoke', 'Adekola', 'Adelaja',
  'Ademide', 'Adetola', 'Ajibola', 'Akintayo', 'Ayobami', 'Ayodele', 'Ayomide', 'Babajide',
  'Babatunde', 'Bolaji', 'Chibuzo', 'Chidubem', 'Chiemeka', 'Chigozie', 'Chijioke', 'Chinedu',
  'Chinonso', 'Chukwuka', 'Damilare', 'Damola', 'Dapo', 'Dayo', 'Ebuka', 'Ejike', 'Emeka',
  'Folarin', 'Foluso', 'Gbenga', 'Ifedayo', 'Ifeoluwa', 'Ikenna', 'Kayode', 'Kehinde',
  'Kenechi', 'Lanre', 'Nduka', 'Nkem', 'Obioma', 'Obinna', 'Okechukwu', 'Olabode', 'Oladipo',
  'Olumide', 'Omotayo', 'Rasaki', 'Rilwan', 'Seun', 'Seyi', 'Temidayo', 'Tunde',
];

export const NIGERIAN_LAST_NAMES: string[] = [
  'Abayomi', 'Abidoye', 'Adebisi', 'Adegbola', 'Adekola', 'Adelabu', 'Adelaja', 'Adelodun',
  'Adeniji', 'Adeoye', 'Adepegba', 'Adetunji', 'Adewole', 'Ajayi', 'Akindapo', 'Akintade',
  'Akintayo', 'Akinsipe', 'Akinwumi', 'Alabi', 'Arowolo', 'Awolowo', 'Balewa', 'Chukwudi',
  'Daramola', 'Dike', 'Edeh', 'Ekwutosi', 'Ekwunife', 'Ekwueme', 'Eniola', 'Falade',
  'Fapohunda', 'Gbadamosi', 'Ibekwe', 'Ibeziako', 'Igbokwe', 'Ikegbunam', 'Ikenwa',
  'Iloabachie', 'Maduka', 'Ndefo', 'Nnadi', 'Nwabufo', 'Nwachidebe', 'Nwachinemere', 'Nwagwu',
  'Nwankiti', 'Obanla', 'Obot', 'Odelusi', 'Odeyemi', 'Ogunbiyi', 'Ogunlade', 'Ojediran',
  'Okeowo', 'Oladokun', 'Olatunde', 'Onuoha', 'Oredein', 'Oyebode', 'Suleiman',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const NIGERIAN_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Ghanaian: [
    'Ebo', 'Ebow', 'Ekow', 'Emmanuel', 'Enoch', 'Ernest', 'Evans', 'Felix', 'Fiifi', 'Francis',
    'Gideon', 'Gilbert', 'Godfred', 'Isaac', 'Joseph', 'Joshua', 'Kobby', 'Kobina',
  ],
  Cameroonian: [
    'Cédric', 'Célestin', 'Clément', 'Constant', 'Cyrille', 'Denis', 'Désiré', 'Dieudonné',
    'Donatien', 'Émile', 'Emmanuel', 'Fabien', 'Fernand', 'Firmin', 'Florent', 'Gaëtan',
    'Gérard', 'Ghislain',
  ],
  Ivorian: [
    'Basile', 'Benoît', 'Boris', 'Brice', 'Charles', 'Clément', 'Clovis', 'Constant',
    'Cyrille', 'Daouda', 'Davy', 'Désiré', 'Élie', 'Emmanuel', 'Fabrice', 'Fernand', 'Firmin',
    'Flavien',
  ],
  Beninese: [
    'Rodrigue', 'Romuald', 'Adé', 'Adolphe', 'Aimé', 'Armel', 'Arsène', 'Augustin', 'Benoît',
    'Célestin', 'Désiré', 'Éric', 'Fabrice', 'Fiacre', 'Firmin', 'Honoré', 'Lucien', 'Martial',
  ],
};

export const NIGERIAN_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Ghanaian: [
    'Adusei', 'Adu-Tutu', 'Afiadenyo', 'Agbemava', 'Agbozo', 'Agyei-Darko', 'Ahorlu', 'Akakpo',
    'Akoto', 'Akrofi', 'Amankwah', 'Amanor', 'Amegashie', 'Ametor', 'Ampah', 'Anane', 'Ansong',
    'Antobam',
  ],
  Cameroonian: [
    'Awana', 'Ayinda', 'Banadzem', 'Bebey', 'Belinga', 'Biloa', 'Bitang', 'Diboundje',
    'Djoumessi', 'Ebanda', 'Ebéné', 'Ekani', 'Ekobo', 'Ekoua', 'Essama', 'Essomba', 'Eyango',
    'Fobasso',
  ],
  Ivorian: [
    'Aka', 'Akassou', 'Aké', 'Akissi', 'Akouan', 'Akpa', 'Allangba', 'Aman', 'Amichia', 'Anan',
    'Andé', 'Ano', 'Assalé', 'Assi', 'Atté', 'Amani', 'Ayao', 'Bahi',
  ],
  Beninese: [
    'Tognon', 'Zossou', 'Adékambi', 'Ahouansou', 'Aïssi', 'Akindélé', 'Akplogan', 'Alapini',
    'Amoussou', 'Assogba', 'Azon', 'Dossou', 'Gbaguidi', 'Gnonlonfoun', 'Houngbo',
    'Hounkpatin', 'Kiki', 'Tchibozo',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const NIGERIA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Nigerian', weight: 90 },
    { nationality: 'Ghanaian', weight: 4 },
    { nationality: 'Cameroonian', weight: 3 },
    { nationality: 'Ivorian', weight: 2 },
    { nationality: 'Beninese', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const NIGERIA_DATA: CountryData = {
  key: 'nigeria',
  name: 'Nigeria',
  nativeNationality: 'Nigerian',
  leagues: NIGERIA_LEAGUES,
  nativeNamePool: {
    firstNames: NIGERIAN_FIRST_NAMES,
    lastNames: NIGERIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(NIGERIAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: NIGERIAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: NIGERIA_NATIONALITIES_BY_TIER,
  secondary: true,
};
