/**
 * Static world data for the Saudi Arabian football pyramid.
 *
 * All club names are clearly fictional but inspired by Saudi Arabian football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 25-60.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Saudi National Division (14 clubs, reputation 25-60)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-al-hilal-crescent',
    name: 'Wadi Hanifa Athletic',
    shortName: 'WHA',
    reputation: 60,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 15,
    budget: 50_000_000,
  },
  {
    id: 'club-al-nassr-victory',
    name: 'Najd Terrace',
    shortName: 'NTE',
    reputation: 57,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 45_000_000,
  },
  {
    id: 'club-al-ittihad-tigers',
    name: 'Jeddah West Quay',
    shortName: 'JWQ',
    reputation: 55,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 40_000_000,
  },
  {
    id: 'club-al-ahli-green',
    name: 'Jeddah Coral Gate',
    shortName: 'JCG',
    reputation: 53,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 35_000_000,
  },
  {
    id: 'club-al-shabab-youth',
    name: 'Diriyah Gardens',
    shortName: 'DGA',
    reputation: 48,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 20_000_000,
  },
  {
    id: 'club-al-taawoun-stars',
    name: 'Qassim Palm Grove',
    shortName: 'QPG',
    reputation: 43,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 15_000_000,
  },
  {
    id: 'club-al-faisaly-harmony',
    name: 'Sudair Heights',
    shortName: 'SHE',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 12_000_000,
  },
  {
    id: 'club-al-raed-lightning',
    name: 'Buraidah Wells',
    shortName: 'BWE',
    reputation: 37,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 10_000_000,
  },
  {
    id: 'club-al-ettifaq-greens',
    name: 'Dammam Tideway',
    shortName: 'DTI',
    reputation: 38,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 11_000_000,
  },
  {
    id: 'club-abha-fc',
    name: 'Asir Ridge',
    shortName: 'ARI',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 8_000_000,
  },
  {
    id: 'club-al-fateh-stars',
    name: 'Al-Ahsa Springs',
    shortName: 'ASP',
    reputation: 35,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 9_000_000,
  },
  {
    id: 'club-damac-fc',
    name: 'Khamis Highland',
    shortName: 'KHI',
    reputation: 30,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 7_000_000,
  },
  {
    id: 'club-al-khaleej-dolphins',
    name: 'Qatif Foreshore',
    shortName: 'QFO',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 6_000_000,
  },
  {
    id: 'club-al-riyadh-fc',
    name: 'Riyadh East Gate',
    shortName: 'REG',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 5_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const SAUDI_ARABIA_LEAGUES: LeagueData[] = [
  {
    id: 'league-saudi-pro',
    name: 'Saudi National Division',
    shortName: 'SND',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const SAUDI_FIRST_NAMES: string[] = [
  'Adel', 'Adnan', 'Ahad', 'Ahmad', 'Akram', 'Ali', 'Ammar', 'Anas', 'Aqil', 'Aref', 'Ayman',
  'Ayyad', 'Badr', 'Bandar', 'Basim', 'Bassam', 'Dawud', 'Fadhil', 'Fahmi', 'Faris', 'Fawwaz',
  'Firas', 'Hamdan', 'Hamza', 'Harith', 'Hashim', 'Hazim', 'Hilal', 'Imad', 'Iyad', 'Jamil',
  'Khaldun', 'Khalil', 'Laith', 'Maher', 'Marwan', 'Mazen', 'Misbah', 'Murad', 'Nabeel',
  'Nader', 'Nadim', 'Nawfal', 'Qasim', 'Rafi', 'Rakan', 'Rashad', 'Rayan', 'Safwan', 'Saif',
  'Samih', 'Tariq', 'Thamer', 'Wafi', 'Wahib', 'Walid', 'Zaki', 'Ziyad',
];

export const SAUDI_LAST_NAMES: string[] = [
  'Al-Abbadi', 'Al-Adwani', 'Al-Ahmadi', 'Al-Ajmi', 'Al-Alami', 'Al-Anbari', 'Al-Asadi',
  'Al-Ashqar', 'Al-Attari', 'Al-Awadi', 'Al-Badawi', 'Al-Bassam', 'Al-Baz', 'Al-Bishri',
  'Al-Bukhari', 'Al-Dabbagh', 'Al-Daghri', 'Al-Duhaim', 'Al-Fadl', 'Al-Fayyad', 'Al-Ghanim',
  'Al-Ghazzawi', 'Al-Haddad', 'Al-Hakami', 'Al-Harithy', 'Al-Haydar', 'Al-Hilali', 'Al-Humaid',
  'Al-Humaydi', 'Al-Idreesi', 'Al-Isawi', 'Al-Jabri', 'Al-Jammaz', 'Al-Jazmi', 'Al-Kamil',
  'Al-Kinani', 'Al-Kurdi', 'Al-Labban', 'Al-Luhaidan', 'Al-Madani', 'Al-Mahdi', 'Al-Mani',
  'Al-Mansour', 'Al-Mazrou', 'Al-Mihdar', 'Al-Najjar', 'Al-Nassir', 'Al-Qabani', 'Al-Qasim',
  'Al-Qattan', 'Al-Rabiah', 'Al-Rawi', 'Al-Sabban', 'Al-Saigh', 'Al-Sakran', 'Al-Sarhan',
  'Al-Sharqi', 'Al-Sindi', 'Al-Tamimi', 'Al-Wadhin',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const SAUDI_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Egyptian: [
    'Gamal', 'Hady', 'Hatem', 'Hazem', 'Helmy', 'Karim', 'Khaled', 'Khalil', 'Louay', 'Maher',
    'Marwan', 'Mazen', 'Mina', 'Moataz', 'Mohab', 'Moheb', 'Morad', 'Mostafa',
  ],
  Moroccan: [
    'Driss', 'Hicham', 'Ilyas', 'Imad', 'Jalal', 'Karim', 'Mehdi', 'Mourad', 'Nabil', 'Rachid',
    'Redouane', 'Samir', 'Ziyad', 'Adil', 'Amine', 'Anas', 'Badr', 'Bilal',
  ],
  Brazilian: [
    'Ciro', 'Dário', 'Davi', 'Edson', 'Evaristo', 'Felício', 'Inácio', 'Lauro', 'Lúcio',
    'Mauro', 'Odair', 'Raul', 'Tadeu', 'Afonso', 'Antônio', 'Bento', 'Caetano', 'Cássio',
  ],
  Argentine: [
    'Benicio', 'Damián', 'Ezequiel', 'Facundo', 'Fermín', 'Isidro', 'Joaquín', 'Lautaro',
    'Lisandro', 'Nicanor', 'Octavio', 'Ramiro', 'Simón', 'Adrián', 'Agustín', 'Amadeo',
    'Augusto', 'Bautista',
  ],
  Jordanian: [
    'Basil', 'Bilal', 'Faris', 'Ghassan', 'Hazem', 'Iyad', 'Laith', 'Maher', 'Majdi', 'Nader',
    'Omar', 'Rami', 'Zaid', 'Adnan', 'Ahmad', 'Anas', 'Aref', 'Ayman',
  ],
  Tunisian: [
    'Fares', 'Foued', 'Ghazi', 'Hatem', 'Helmi', 'Kaïs', 'Maher', 'Marouane', 'Nader',
    'Nidhal', 'Riadh', 'Wael', 'Yassine', 'Adel', 'Anis', 'Aymen', 'Badis', 'Bilel',
  ],
  French: [
    'Aurélien', 'Baptiste', 'Bastien', 'Célestin', 'Damien', 'Émile', 'Florian', 'Gabin',
    'Léandre', 'Maxence', 'Rémi', 'Sylvain', 'Théodore', 'Adrien', 'Alban', 'Amaury',
    'Anatole', 'Armand',
  ],
};

export const SAUDI_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Egyptian: [
    'Aboulmagd', 'Abulhassan', 'Aref', 'Attalla', 'Azzouni', 'Bahgat', 'Bishay', 'Dabbour',
    'Darwish', 'Dessouky', 'El-Akkad', 'El-Attar', 'El-Badawy', 'El-Bahrawy', 'El-Banna',
    'El-Feky', 'El-Gendy', 'El-Hakim',
  ],
  Moroccan: [
    'Bennaji', 'Bensalem', 'Berrada', 'Boulkheir', 'Chafai', 'El-Kharraz', 'Fadili', 'Haddani',
    'Jebli', 'Kadiri', 'Lahlou', 'Saidi', 'Tazi', 'Alaoui', 'Amrani', 'Bahri', 'Baroudi',
    'Belkadi',
  ],
  Brazilian: [
    'Lacerda', 'Meireles', 'Monteiro', 'Peixoto', 'Sampaio', 'Tavares', 'Valverde', 'Vilela',
    'Alvarenga', 'Barreto', 'Belmonte', 'Bragança', 'Caldeira', 'Candeias', 'Fagundes',
    'Figueiral', 'Gouveia',
  ],
  Argentine: [
    'Casal', 'Cattaneo', 'Ferreyra', 'Ledesma', 'Llorente', 'Luján', 'Mansilla', 'Melgarejo',
    'Palavecino', 'Pereyra', 'Porcel', 'Rivarola', 'Soriano', 'Acosta', 'Aldecoa', 'Armentano',
    'Avellaneda', 'Bonetto',
  ],
  Jordanian: [
    'Al-Husseini', 'Al-Karmi', 'Al-Khatib', 'Al-Majali', 'Al-Najjar', 'Al-Qadi', 'Al-Rimawi',
    'Al-Sabbagh', 'Al-Zoubi', 'Haddad', 'Masri', 'Qasem', 'Tarawneh', 'Abu-Jaber', 'Al-Abadi',
    'Al-Ajlouni', 'Al-Bakir', 'Al-Hadidi',
  ],
  Tunisian: [
    'Ben-Abid', 'Ben-Ayad', 'Ben-Salem', 'Bouaziz', 'Chaabane', 'Darragi', 'Gharbi', 'Guesmi',
    'Karray', 'Mellouli', 'Mestiri', 'Slama', 'Trabelsi', 'Amari', 'Ayadi', 'Baccar', 'Bahri',
    'Belhaj',
  ],
  French: [
    'Chabrol', 'Delorme', 'Desroches', 'Dufrénois', 'Ferrand', 'Giraud', 'Jacquet', 'Lavigne',
    'Merceron', 'Morel', 'Perrault', 'Rolland', 'Valette', 'Aubanel', 'Beaulieu', 'Bernier',
    'Blanchot', 'Bourdais',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const SAUDI_ARABIA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Saudi', weight: 70 },
    { nationality: 'Egyptian', weight: 7 },
    { nationality: 'Moroccan', weight: 5 },
    { nationality: 'Brazilian', weight: 5 },
    { nationality: 'Argentine', weight: 4 },
    { nationality: 'Jordanian', weight: 3 },
    { nationality: 'Tunisian', weight: 3 },
    { nationality: 'French', weight: 3 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const SAUDI_ARABIA_DATA: CountryData = {
  key: 'saudiarabia',
  name: 'Saudi Arabia',
  nativeNationality: 'Saudi',
  leagues: SAUDI_ARABIA_LEAGUES,
  nativeNamePool: {
    firstNames: SAUDI_FIRST_NAMES,
    lastNames: SAUDI_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(SAUDI_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: SAUDI_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: SAUDI_ARABIA_NATIONALITIES_BY_TIER,
  secondary: true,
};
