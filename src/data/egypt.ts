/**
 * Static world data for the Egyptian football pyramid.
 *
 * All club names are clearly fictional but inspired by Egyptian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 20-50.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Egyptian Nile Division (12 clubs, reputation 20-50)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-al-ahly-eagles',
    name: 'Cairo Garden Quarter',
    shortName: 'CGQ',
    reputation: 50,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 16,
    budget: 10_000_000,
  },
  {
    id: 'club-zamalek-whites',
    name: 'Giza Riverbank',
    shortName: 'GRI',
    reputation: 47,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 15,
    budget: 8_000_000,
  },
  {
    id: 'club-pyramids-fc',
    name: 'Fayoum Canals',
    shortName: 'FCA',
    reputation: 44,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 12,
    budget: 7_000_000,
  },
  {
    id: 'club-ismaily-yellow',
    name: 'Ismailia Quays',
    shortName: 'IQU',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 12,
    budget: 4_000_000,
  },
  {
    id: 'club-ittihad-alexandria',
    name: 'Alexandria Breakwater',
    shortName: 'ABR',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 3_500_000,
  },
  {
    id: 'club-ceramica-cleopatra',
    name: 'Suez Gate',
    shortName: 'SGA',
    reputation: 35,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 3_000_000,
  },
  {
    id: 'club-el-gouna-fc',
    name: 'Red Sea Harbour',
    shortName: 'RSH',
    reputation: 32,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 2_500_000,
  },
  {
    id: 'club-smouha-sc',
    name: 'Rosetta Athletic',
    shortName: 'RAT',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 2_000_000,
  },
  {
    id: 'club-national-bank-fc',
    name: 'Tanta Gardens',
    shortName: 'TGA',
    reputation: 28,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 1_500_000,
  },
  {
    id: 'club-future-fc-cairo',
    name: 'Helwan Heights',
    shortName: 'HHE',
    reputation: 26,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 1_200_000,
  },
  {
    id: 'club-pharco-fc',
    name: 'Damanhur Orchard',
    shortName: 'DOR',
    reputation: 23,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 700_000,
  },
  {
    id: 'club-eastern-company',
    name: 'Zagazig Rail',
    shortName: 'ZRA',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 500_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const EGYPT_LEAGUES: LeagueData[] = [
  {
    id: 'league-egyptian-pl',
    name: 'Egyptian Nile Division',
    shortName: 'END',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const EGYPTIAN_FIRST_NAMES: string[] = [
  'Adel', 'Adham', 'Akram', 'Alaa', 'Amin', 'Amir', 'Anas', 'Ashraf', 'Atef', 'Bahaa',
  'Bassem', 'Bilal', 'Diaa', 'Ehab', 'Fadel', 'Fahmy', 'Fares', 'Farid', 'Fawzi', 'Gad',
  'Galal', 'Gamal', 'Hady', 'Hatem', 'Hazem', 'Helmy', 'Karim', 'Khaled', 'Khalil', 'Louay',
  'Maher', 'Marwan', 'Mazen', 'Mina', 'Moataz', 'Mohab', 'Moheb', 'Morad', 'Mostafa', 'Nader',
  'Nadim', 'Naeem', 'Nagi', 'Nasser', 'Rafeq', 'Rami', 'Rauf', 'Samih', 'Taha', 'Tamer',
  'Tarek', 'Wael', 'Yahya', 'Yassin', 'Younes', 'Zaki',
];

export const EGYPTIAN_LAST_NAMES: string[] = [
  'Abdelalim', 'Abdelazim', 'Abdelbaky', 'Abdeldayem', 'Abdelghany', 'Abdelhady', 'Abdelhay',
  'Abdelkader', 'Abdelmageed', 'Abdelmonem', 'Abdelnaby', 'Abdelrahim', 'Abdelsalam',
  'Abdeltawab', 'Abouelkhir', 'Abouelwafa', 'Aboulhoda', 'Aboulmagd', 'Abulhassan', 'Aref',
  'Attalla', 'Azzouni', 'Bahgat', 'Bishay', 'Dabbour', 'Darwish', 'Dessouky', 'El-Akkad',
  'El-Attar', 'El-Badawy', 'El-Bahrawy', 'El-Banna', 'El-Feky', 'El-Gendy', 'El-Hakim',
  'El-Kashif', 'El-Khatib', 'El-Mahrouki', 'El-Masry', 'El-Nabarawy', 'El-Qady', 'El-Sharqawy',
  'El-Toukhy', 'Fahmy', 'Farahat', 'Ghoneim', 'Habib', 'Hafez', 'Hassanein', 'Labib',
  'Madkour', 'Meshref', 'Nassar', 'Rashed', 'Sabry', 'Shaarawy', 'Shehata', 'Tawfik', 'Wadie',
  'Younan',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const EGYPT_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Moroccan: [
    'Karim', 'Mehdi', 'Mourad', 'Nabil', 'Rachid', 'Redouane', 'Samir', 'Ziyad', 'Adil',
    'Amine', 'Anas', 'Badr', 'Bilal', 'Driss', 'Hicham', 'Ilyas', 'Imad', 'Jalal',
  ],
  Tunisian: [
    'Kaïs', 'Maher', 'Marouane', 'Nader', 'Nidhal', 'Riadh', 'Wael', 'Yassine', 'Adel', 'Anis',
    'Aymen', 'Badis', 'Bilel', 'Fares', 'Foued', 'Ghazi', 'Hatem', 'Helmi',
  ],
  Nigerian: [
    'Dapo', 'Dayo', 'Ebuka', 'Ejike', 'Emeka', 'Folarin', 'Foluso', 'Gbenga', 'Ifedayo',
    'Ifeoluwa', 'Ikenna', 'Kayode', 'Kehinde', 'Kenechi', 'Lanre', 'Nduka', 'Nkem', 'Obioma',
  ],
  Sudanese: [
    'Hisham', 'Idris', 'Isam', 'Mazin', 'Mudathir', 'Osman', 'Samih', 'Tariq', 'Abdelhakim',
    'Adil', 'Ahmed', 'Amar', 'Anas', 'Badr', 'Bashir', 'Bilal', 'Eltayeb', 'Faisal',
  ],
  Algerian: [
    'Ilyès', 'Kamel', 'Mehdi', 'Mourad', 'Nadir', 'Rafik', 'Sofiane', 'Yazid', 'Abdelhak',
    'Adel', 'Amine', 'Anis', 'Aymane', 'Bilal', 'Djamel', 'Farès', 'Hakim', 'Houari',
  ],
};

export const EGYPT_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Moroccan: [
    'El-Kharraz', 'Fadili', 'Haddani', 'Jebli', 'Kadiri', 'Lahlou', 'Saidi', 'Tazi', 'Alaoui',
    'Amrani', 'Bahri', 'Baroudi', 'Belkadi', 'Bennaji', 'Bensalem', 'Berrada', 'Boulkheir',
    'Chafai',
  ],
  Tunisian: [
    'Darragi', 'Gharbi', 'Guesmi', 'Karray', 'Mellouli', 'Mestiri', 'Slama', 'Trabelsi',
    'Amari', 'Ayadi', 'Baccar', 'Bahri', 'Belhaj', 'Ben-Abid', 'Ben-Ayad', 'Ben-Salem',
    'Bouaziz', 'Chaabane',
  ],
  Nigerian: [
    'Ekwunife', 'Ekwueme', 'Eniola', 'Falade', 'Fapohunda', 'Gbadamosi', 'Ibekwe', 'Ibeziako',
    'Igbokwe', 'Ikegbunam', 'Ikenwa', 'Iloabachie', 'Maduka', 'Ndefo', 'Nnadi', 'Nwabufo',
    'Nwachidebe', 'Nwachinemere',
  ],
  Sudanese: [
    'Idris', 'Khalafalla', 'Merghani', 'Nasreldin', 'Osman', 'Satti', 'Siddig', 'Yousif',
    'Abdalbagi', 'Abdelati', 'Abdelfadil', 'Al-Amin', 'Ali', 'Basheer', 'Dafaalla', 'El-Badri',
    'El-Tayeb', 'Hamid',
  ],
  Algerian: [
    'Cherif', 'Haddadi', 'Khelifi', 'Madani', 'Sahnoun', 'Tabet', 'Aït-Moussa', 'Amrani',
    'Belhadi', 'Benali', 'Benamara', 'Benayad', 'Bendali', 'Benhaddad', 'Bensaïd', 'Boukhari',
    'Chabane',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const EGYPT_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Egyptian', weight: 88 },
    { nationality: 'Moroccan', weight: 4 },
    { nationality: 'Tunisian', weight: 3 },
    { nationality: 'Nigerian', weight: 2 },
    { nationality: 'Sudanese', weight: 2 },
    { nationality: 'Algerian', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const EGYPT_DATA: CountryData = {
  key: 'egypt',
  name: 'Egypt',
  nativeNationality: 'Egyptian',
  leagues: EGYPT_LEAGUES,
  nativeNamePool: {
    firstNames: EGYPTIAN_FIRST_NAMES,
    lastNames: EGYPTIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(EGYPT_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: EGYPT_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: EGYPT_NATIONALITIES_BY_TIER,
  secondary: true,
};
