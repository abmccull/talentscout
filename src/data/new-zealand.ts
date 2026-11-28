/**
 * Static world data for the New Zealand football pyramid.
 *
 * All club names are clearly fictional but inspired by New Zealand soccer
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 10-25.
 * Secondary country: generates clubs and players but does NOT simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// New Zealand Strait Division (8 clubs, reputation 10-25)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-auckland-united-fc',
    name: 'Waitematā Tide',
    shortName: 'WTI',
    reputation: 25,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
  {
    id: 'club-wellington-olympic',
    name: 'Cook Strait Terrace',
    shortName: 'CST',
    reputation: 22,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_500_000,
  },
  {
    id: 'club-canterbury-united',
    name: 'Canterbury River Flats',
    shortName: 'CRF',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_200_000,
  },
  {
    id: 'club-christchurch-dragons',
    name: 'Port Hills Eleven',
    shortName: 'PHE',
    reputation: 18,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 4,
    budget: 900_000,
  },
  {
    id: 'club-hawkes-bay-united',
    name: 'Hawke Bay Orchard',
    shortName: 'HBO',
    reputation: 16,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 700_000,
  },
  {
    id: 'club-tasman-united',
    name: 'Tasman Inlet',
    shortName: 'TIN',
    reputation: 14,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 500_000,
  },
  {
    id: 'club-waikato-fc',
    name: 'Waikato Landing',
    shortName: 'WLA',
    reputation: 12,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 3,
    budget: 350_000,
  },
  {
    id: 'club-southern-united-dunedin',
    name: 'Otago Harbour Bank',
    shortName: 'OHB',
    reputation: 10,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 2,
    budget: 200_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const NEW_ZEALAND_LEAGUES: LeagueData[] = [
  {
    id: 'league-nzfc',
    name: 'New Zealand Strait Division',
    shortName: 'NZS',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (English / Maori / Pacific Islander diverse NZ names)
// ---------------------------------------------------------------------------

export const NEW_ZEALAND_FIRST_NAMES: string[] = [
  'Adrian', 'Aidan', 'Anaru', 'Ariki', 'Baxter', 'Ben', 'Calvin', 'Caleb', 'Callum', 'Cameron',
  'Cole', 'Daniel', 'Declan', 'Eru', 'Ethan', 'Finlay', 'Fraser', 'George', 'Hemi', 'Hēnare',
  'Hoani', 'Hudson', 'Hugo', 'Iraia', 'Isaac', 'Iwi', 'Jethro', 'Jonah', 'Kahu', 'Keanu',
  'Kereama', 'Lachlan', 'Leo', 'Levi', 'Malcolm', 'Manaaki', 'Matiu', 'Mikaere', 'Niko',
  'Noah', 'Nolan', 'Oliver', 'Paora', 'Pita', 'Quinn', 'Rawiri', 'Reuben', 'Rhys', 'Riley',
  'Ropata', 'Rowan', 'Tama', 'Tane', 'Tāwhiri', 'Teina', 'Tipene', 'Toby', 'Wiremu', 'Xander',
];

export const NEW_ZEALAND_LAST_NAMES: string[] = [
  'Aitken', 'Aranui', 'Ashcroft', 'Ashurst', 'Bellfield', 'Braithwaite', 'Calder', 'Cawston',
  'Corfield', 'Crawley', 'Crichton', 'Dallimore', 'Dalzell', 'Drummond', 'Eastwick',
  'Fairweather', 'Fenwick', 'Forsyth', 'Glenbrook', 'Golding', 'Greaves', 'Hadfield', 'Hāpuku',
  'Harakeke', 'Heke', 'Hetaraka', 'Hohepa', 'Kauri', 'Keremeta', 'Kereru', 'Kiriona',
  'Larkins', 'Macaulay', 'MacLennan', 'Mahuta', 'Manuera', 'Marsters', 'McCorkindale',
  'Ngataki', 'Nikora', 'Ormsby', 'Paewai', 'Paora', 'Piripi', 'Rangihuna', 'Reihana', 'Renata',
  'Ropata', 'Selwyn', 'Somerfield', 'Sutcliffe', 'Taipari', 'Tevita', 'Tuhakaraina', 'Upton',
  'Warbrick', 'Whaitiri', 'Woodfield',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const NEW_ZEALAND_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Australian: [
    'Angus', 'Archer', 'Ashton', 'Bailey', 'Beau', 'Blair', 'Blake', 'Brennan', 'Byron',
    'Caleb', 'Cameron', 'Campbell', 'Callum', 'Carter', 'Casey', 'Declan', 'Dominic',
  ],
  Fijian: [
    'Laisiasa', 'Mosese', 'Peniasi', 'Peni', 'Ratu', 'Semisi', 'Semi', 'Tevita', 'Viliame',
    'Aisea', 'Apenisa', 'Epeli', 'Inoke', 'Jale', 'Jone', 'Josateki', 'Josaia', 'Kitione',
  ],
  Samoan: [
    'Manu', 'Mikaele', 'Mose', 'Peni', 'Pita', 'Siaosi', 'Taito', 'Toma', 'Tui', 'Afa',
    'Aisea', 'Amosa', 'Eteuati', 'Faalogo', 'Fiavaai', 'Iosefa', 'Isaia', 'Lafaele',
  ],
  English: [
    'Jasper', 'Leon', 'Linus', 'Nathan', 'Oscar', 'Ralph', 'Reuben', 'Tobias', 'Wilfred',
    'Alec', 'Ambrose', 'Benedict', 'Callum', 'Edward', 'Ellis', 'Felix', 'Freddie', 'Isaac',
  ],
  Tongan: [
    'Manu', 'Meleane', 'Ofa', 'Pita', 'Semisi', 'Siaosi', 'Sione', 'Tevita', 'Viliami',
    'Akauola', 'Akilisi', 'Alatini', 'Eliesa', 'Finau', 'Halaifonua', 'Ika', 'Iosua', 'Latu',
  ],
};

export const NEW_ZEALAND_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Australian: [
    'Boulter', 'Bradfield', 'Bucknell', 'Burwood', 'Caldow', 'Carwardine', 'Cawthorn',
    'Clunes', 'Corfield', 'Cresswell', 'Dales', 'Darnley', 'Denholm', 'Eardley', 'Ellard',
    'Fairbrother', 'Fenwick', 'Fenton',
  ],
  Fijian: [
    'Naqica', 'Rabale', 'Ravudi', 'Rokobiau', 'Senibua', 'Tawake', 'Tikoisuva', 'Vakalala',
    'Vulaono', 'Bainivalu', 'Bolabola', 'Daucakacaka', 'Delai', 'Katonibau', 'Koroi',
    'Lagilagi', 'Ledua', 'Naliva',
  ],
  Samoan: [
    'Manu', 'Matavao', 'Moala', 'Petaia', 'Saena', 'Tafu', 'Taito', 'Tanuvasa', 'Tulia',
    'Alofa', 'Faalogologo', 'Falealii', 'Faleono', 'Fepuleai', 'Iosefo', 'Lealofi', 'Leota',
    'Lotoa',
  ],
  English: [
    'Hadleigh', 'Ketteridge', 'Larkwell', 'Marchant', 'Norcott', 'Rosling', 'Staniforth',
    'Wainford', 'Whitcombe', 'Alderwick', 'Batchelor', 'Beecham', 'Berridge', 'Bradnam',
    'Coldwell', 'Darnley', 'Elmcroft', 'Fenwick',
  ],
  Tongan: [
    'Latu', 'Maile', 'Nuku', 'Pule', 'Talamahu', 'Tanginoa', 'Tauatevalu', 'Vailea', 'Vatuvei',
    'Aholelei', 'Fakaosi', 'Faleafa', 'Falevai', 'Fotu', 'Halafihi', 'Haunga', 'Kafoa',
    'Kaufusi',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const NEW_ZEALAND_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'New Zealander', weight: 82 },
    { nationality: 'Australian', weight: 5 },
    { nationality: 'Fijian', weight: 4 },
    { nationality: 'Samoan', weight: 3 },
    { nationality: 'English', weight: 3 },
    { nationality: 'Tongan', weight: 3 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const NEW_ZEALAND_DATA: CountryData = {
  key: 'newzealand',
  name: 'New Zealand',
  nativeNationality: 'New Zealander',
  leagues: NEW_ZEALAND_LEAGUES,
  nativeNamePool: {
    firstNames: NEW_ZEALAND_FIRST_NAMES,
    lastNames: NEW_ZEALAND_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(NEW_ZEALAND_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: NEW_ZEALAND_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: NEW_ZEALAND_NATIONALITIES_BY_TIER,
  secondary: true,
};
