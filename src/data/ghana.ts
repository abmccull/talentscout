/**
 * Static world data for the Ghanaian football pyramid.
 *
 * All club names are clearly fictional but inspired by Ghanaian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 10-30.
 * Secondary country: generates clubs and players but does not simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Ghanaian Coastal Division (10 clubs, reputation 10-30)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-accra-hearts-fc',
    name: 'Accra Ridge Athletic',
    shortName: 'ARA',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 3_000_000,
  },
  {
    id: 'club-ashanti-gold-stars',
    name: 'Obuasi Crossroads',
    shortName: 'OCR',
    reputation: 28,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-aduana-flames',
    name: 'Dormaa Grove',
    shortName: 'DGR',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_800_000,
  },
  {
    id: 'club-medeama-sc',
    name: 'Tarkwa Hillside',
    shortName: 'THI',
    reputation: 23,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_500_000,
  },
  {
    id: 'club-dreams-fc-dawu',
    name: 'Akwapim Foothills',
    shortName: 'AFO',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 1_200_000,
  },
  {
    id: 'club-karela-united',
    name: 'Nzema Shore',
    shortName: 'NSH',
    reputation: 20,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 5,
    budget: 900_000,
  },
  {
    id: 'club-legon-cities',
    name: 'Legon Hill Athletic',
    shortName: 'LHA',
    reputation: 19,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 5,
    budget: 750_000,
  },
  {
    id: 'club-berekum-chelsea',
    name: 'Berekum Junction',
    shortName: 'BJU',
    reputation: 17,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 500_000,
  },
  {
    id: 'club-asante-kotoko',
    name: 'Kumasi Courtyard',
    shortName: 'KCO',
    reputation: 14,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 300_000,
  },
  {
    id: 'club-liberty-professionals',
    name: 'Dansoman Parkside',
    shortName: 'DPA',
    reputation: 10,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 100_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const GHANA_LEAGUES: LeagueData[] = [
  {
    id: 'league-gpl',
    name: 'Ghanaian Coastal Division',
    shortName: 'GCD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const GHANAIAN_FIRST_NAMES: string[] = [
  'Ato', 'Akwasi', 'Baffour', 'Bernard', 'Bright', 'Charles', 'Clement', 'Clifford', 'Courage',
  'Daniel', 'David', 'Ebenezer', 'Ebo', 'Ebow', 'Ekow', 'Emmanuel', 'Enoch', 'Ernest', 'Evans',
  'Felix', 'Fiifi', 'Francis', 'Gideon', 'Gilbert', 'Godfred', 'Isaac', 'Joseph', 'Joshua',
  'Kobby', 'Kobina', 'Kojo', 'Kwadwo', 'Kwaku', 'Kwame', 'Kwaw', 'Kweku', 'Kwesi', 'Kwamena',
  'Kwamina', 'Kwabena', 'Mawuli', 'Michael', 'Nana', 'Nathan', 'Nii', 'Ntim', 'Nuhu', 'Philip',
  'Prince', 'Prosper', 'Richmond', 'Selorm', 'Sena', 'Solomon', 'Tetteh', 'Wisdom', 'Yao',
  'Yaw',
];

export const GHANAIAN_LAST_NAMES: string[] = [
  'Ababio', 'Abaka', 'Abban', 'Abeku', 'Ablorh', 'Adade', 'Adarkwa', 'Adjei-Kusi', 'Adomako',
  'Adusei', 'Adu-Tutu', 'Afiadenyo', 'Agbemava', 'Agbozo', 'Agyei-Darko', 'Ahorlu', 'Akakpo',
  'Akoto', 'Akrofi', 'Amankwah', 'Amanor', 'Amegashie', 'Ametor', 'Ampah', 'Anane', 'Ansong',
  'Antobam', 'Asare-Bediako', 'Asiedu-Kusi', 'Atiemo', 'Awuku', 'Baffour-Kyei', 'Bampoe',
  'Bediako', 'Bekoe', 'Bentsi', 'Boafo', 'Boakye-Dankwa', 'Bonsra', 'Dakesi', 'Dapaah', 'Doku',
  'Eghan', 'Ewusi', 'Fiadzo', 'Ghartey', 'Hagan', 'Kankam', 'Koomson', 'Kpodo', 'Larbi',
  'Lartey', 'Ntiamoah', 'Nyalemegbe', 'Odamtten', 'Odartey', 'Osafo', 'Owusu-Ankomah', 'Sakyi',
  'Tsikata', 'Yeboah-Koranteng',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const GHANAIAN_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Nigerian: [
    'Gbenga', 'Ifedayo', 'Ifeoluwa', 'Ikenna', 'Kayode', 'Kehinde', 'Kenechi', 'Lanre',
    'Nduka', 'Nkem', 'Obioma', 'Obinna', 'Okechukwu', 'Olabode', 'Oladipo', 'Olumide',
    'Omotayo', 'Rasaki',
  ],
  Ivorian: [
    'Ismaël', 'Jean-Baptiste', 'Jules', 'Landry', 'Lazare', 'Léon', 'Loïc', 'Marcel',
    'Martial', 'Mathurin', 'Noé', 'Oumar', 'Pascal', 'Placide', 'Roland', 'Serge', 'Silvère',
    'Souleymane',
  ],
  Burkinabe: [
    'Yacouba', 'Abdramane', 'Adama', 'Alain', 'Assane', 'Boubacar', 'Clément', 'Daouda',
    'Idrissa', 'Issa', 'Kader', 'Lassané', 'Mahamadi', 'Mathias', 'Moussa', 'Oumar', 'Salif',
    'Seydou',
  ],
  Togolese: [
    'Yao', 'Abalo', 'Adjo', 'Adovi', 'Alban', 'Arsène', 'Augustin', 'Edem', 'Ekoué', 'Eli',
    'Elom', 'Essowè', 'Kodjo', 'Komlan', 'Kwami', 'Mawuli', 'Mensah', 'Sena',
  ],
};

export const GHANAIAN_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Nigerian: [
    'Ibeziako', 'Igbokwe', 'Ikegbunam', 'Ikenwa', 'Iloabachie', 'Maduka', 'Ndefo', 'Nnadi',
    'Nwabufo', 'Nwachidebe', 'Nwachinemere', 'Nwagwu', 'Nwankiti', 'Obanla', 'Obot', 'Odelusi',
    'Odeyemi', 'Ogunbiyi',
  ],
  Ivorian: [
    'Djedje', 'Djiho', 'Djouka', 'Doffou', 'Doua', 'Gbakoua', 'Gnahoré', 'Gondo', 'Gooré',
    'Kadjo', 'Kakou', 'Kassi', 'Kéhi', 'Koffi-Konan', 'Kouadio', 'Kouamé', 'Koula', 'Kpan',
  ],
  Burkinabe: [
    'Zabré', 'Bazié', 'Bationo', 'Bayala', 'Béré', 'Compaoré', 'Dabiré', 'Gansonré', 'Kaboré',
    'Kafando', 'Kambiré', 'Kiemdé', 'Kinda', 'Nikièma', 'Ouédraogo', 'Sawadogo', 'Sombié',
    'Thiombiano',
  ],
  Togolese: [
    'Tsolenyanu', 'Adisso', 'Agbessi', 'Agblé', 'Agbodji', 'Akakpo', 'Akpoto', 'Amouzou',
    'Assiongbo', 'Bada', 'Dagbé', 'Dossou', 'Koffi', 'Kokou', 'Kpétigo', 'Lawson', 'Soglo',
    'Tété',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const GHANA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Ghanaian', weight: 88 },
    { nationality: 'Nigerian', weight: 4 },
    { nationality: 'Ivorian', weight: 3 },
    { nationality: 'Burkinabe', weight: 3 },
    { nationality: 'Togolese', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const GHANA_DATA: CountryData = {
  key: 'ghana',
  name: 'Ghana',
  nativeNationality: 'Ghanaian',
  leagues: GHANA_LEAGUES,
  nativeNamePool: {
    firstNames: GHANAIAN_FIRST_NAMES,
    lastNames: GHANAIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(GHANAIAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: GHANAIAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: GHANA_NATIONALITIES_BY_TIER,
  secondary: true,
};
