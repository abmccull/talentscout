/**
 * Static world data for the Australian football pyramid.
 *
 * All club names are clearly fictional but inspired by Australian soccer
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 20-40.
 * Secondary country: generates clubs and players but does NOT simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Australian Coast Division (12 clubs, reputation 20-40)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-sydney-fc',
    name: 'Sydney Tidal',
    shortName: 'STI',
    reputation: 40,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 10_000_000,
  },
  {
    id: 'club-melbourne-victory',
    name: 'Melbourne Brickworks',
    shortName: 'MBR',
    reputation: 38,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 10,
    budget: 9_000_000,
  },
  {
    id: 'club-western-sydney-wanderers',
    name: 'Parramatta Banks',
    shortName: 'PBA',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 8_000_000,
  },
  {
    id: 'club-melbourne-city',
    name: 'Yarra Mills',
    shortName: 'YMI',
    reputation: 38,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 10,
    budget: 9_500_000,
  },
  {
    id: 'club-brisbane-roar',
    name: 'Brisbane Sandgate',
    shortName: 'BSA',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 6_000_000,
  },
  {
    id: 'club-central-coast-mariners',
    name: 'Gosford Inlet',
    shortName: 'GIN',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 4_500_000,
  },
  {
    id: 'club-adelaide-united',
    name: 'Torrens Park Athletic',
    shortName: 'TPA',
    reputation: 31,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 5_000_000,
  },
  {
    id: 'club-perth-glory',
    name: 'Fremantle Shore',
    shortName: 'FSH',
    reputation: 29,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 4_000_000,
  },
  {
    id: 'club-wellington-phoenix',
    name: 'Kōwhai Harbour',
    shortName: 'KHA',
    reputation: 27,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 3_500_000,
  },
  {
    id: 'club-newcastle-jets-au',
    name: 'Hunter Slipway',
    shortName: 'HSL',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_500_000,
  },
  {
    id: 'club-macarthur-fc',
    name: 'Macarthur Ridge',
    shortName: 'MRI',
    reputation: 23,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
  {
    id: 'club-western-united',
    name: 'Werribee Crossing',
    shortName: 'WCR',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const AUSTRALIA_LEAGUES: LeagueData[] = [
  {
    id: 'league-a-league',
    name: 'Australian Coast Division',
    shortName: 'ACD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (diverse Australian names: Anglo, Celtic, multicultural)
// ---------------------------------------------------------------------------

export const AUSTRALIAN_FIRST_NAMES: string[] = [
  'Aaron', 'Aidan', 'Alec', 'Angus', 'Archer', 'Ashton', 'Bailey', 'Beau', 'Blair', 'Blake',
  'Brennan', 'Byron', 'Caleb', 'Cameron', 'Campbell', 'Callum', 'Carter', 'Casey', 'Declan',
  'Dominic', 'Drew', 'Duncan', 'Dylan', 'Ellis', 'Ethan', 'Finn', 'Flynn', 'Francis', 'Fraser',
  'Gareth', 'Hamish', 'Heath', 'Hayden', 'Hugh', 'Isaac', 'Jasper', 'Jesse', 'Jonah',
  'Lachlan', 'Lewis', 'Logan', 'Malcolm', 'Mitchell', 'Nathan', 'Nolan', 'Oliver', 'Oscar',
  'Owen', 'Patrick', 'Quinn', 'Riley', 'Rowan', 'Russell', 'Spencer', 'Tobias', 'Toby',
  'Tristan', 'Wesley', 'Xavier',
];

export const AUSTRALIAN_LAST_NAMES: string[] = [
  'Anstead', 'Ashford', 'Bardsley', 'Bellamy', 'Bickford', 'Birrell', 'Blythe', 'Boulter',
  'Bradfield', 'Bucknell', 'Burwood', 'Caldow', 'Carwardine', 'Cawthorn', 'Clunes', 'Corfield',
  'Cresswell', 'Dales', 'Darnley', 'Denholm', 'Eardley', 'Ellard', 'Fairbrother', 'Fenwick',
  'Fenton', 'Gellibrand', 'Gresham', 'Hadlow', 'Harlowe', 'Heathcote', 'Hemmings', 'Hensleigh',
  'Kerford', 'Kilminster', 'Kingswell', 'Kinnard', 'Langford', 'Loxley', 'Merricks', 'Minchin',
  'Norwood', 'Ormond', 'Penrose', 'Rathbone', 'Robillard', 'Somersby', 'Stirling', 'Telford',
  'Thurlow', 'Trevorrow', 'Warfield', 'Westbrook', 'Wetherby', 'Whitcombe', 'Winton',
  'Woollard',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const AUSTRALIA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  English: [
    'Alec', 'Ambrose', 'Benedict', 'Callum', 'Edward', 'Ellis', 'Felix', 'Freddie', 'Isaac',
    'Jasper', 'Leon', 'Linus', 'Nathan', 'Oscar', 'Ralph', 'Reuben', 'Tobias', 'Wilfred',
  ],
  'New Zealander': [
    'Adrian', 'Aidan', 'Anaru', 'Ariki', 'Baxter', 'Ben', 'Calvin', 'Caleb', 'Callum',
    'Cameron', 'Cole', 'Daniel', 'Declan', 'Eru', 'Ethan', 'Finlay', 'Fraser', 'George',
  ],
  Serbian: [
    'Bogdan', 'Boris', 'Danilo', 'Dušan', 'Filip', 'Ivan', 'Lazar', 'Marko', 'Milan', 'Miloje',
    'Nenad', 'Pavle', 'Petar', 'Radomir', 'Stevan', 'Uroš', 'Veljko', 'Žarko',
  ],
  Scottish: [
    'Alasdair', 'Blair', 'Callan', 'Cameron', 'Douglas', 'Duncan', 'Euan', 'Fraser', 'Gavin',
    'Gordon', 'Iain', 'Kenneth', 'Lewis', 'Malcolm', 'Murdo', 'Ramsay', 'Ross', 'Struan',
  ],
  Japanese: [
    'Aki', 'Akinori', 'Atsuhiko', 'Ayumu', 'Chihiro', 'Daigo', 'Daisaku', 'Eita', 'Fumihiko',
    'Fumito', 'Gen', 'Haruhiko', 'Haruma', 'Haruto', 'Hideaki', 'Hiroaki', 'Hirohisa',
    'Hirotada',
  ],
  Croatian: [
    'Alen', 'Bojan', 'Branko', 'Dario', 'Davor', 'Fran', 'Goran', 'Hrvoje', 'Josip',
    'Krešimir', 'Luka', 'Marin', 'Matija', 'Mihael', 'Petar', 'Stjepan', 'Tomislav', 'Vinko',
  ],
};

export const AUSTRALIA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  English: [
    'Alderwick', 'Batchelor', 'Beecham', 'Berridge', 'Bradnam', 'Coldwell', 'Darnley',
    'Elmcroft', 'Fenwick', 'Hadleigh', 'Ketteridge', 'Larkwell', 'Marchant', 'Norcott',
    'Rosling', 'Staniforth', 'Wainford', 'Whitcombe',
  ],
  'New Zealander': [
    'Aitken', 'Aranui', 'Ashcroft', 'Ashurst', 'Bellfield', 'Braithwaite', 'Calder', 'Cawston',
    'Corfield', 'Crawley', 'Crichton', 'Dallimore', 'Dalzell', 'Drummond', 'Eastwick',
    'Fairweather', 'Fenwick', 'Forsyth',
  ],
  Serbian: [
    'Bošković', 'Čolić', 'Dabić', 'Đurišić', 'Gajić', 'Grbić', 'Ilić', 'Jeličić', 'Marković',
    'Mihaljević', 'Obradović', 'Petrić', 'Radojević', 'Slavnić', 'Trbić', 'Vasić',
  ],
  Scottish: [
    'Aitken', 'Blantyre', 'Cairney', 'Carrick', 'Denholm', 'Drummond', 'Fenton', 'Findlay',
    'Galloway', 'Greig', 'Kinross', 'Lennox', 'Macaloney', 'MacRae', 'Munro', 'Nairn',
    'Strachan', 'Urquhart',
  ],
  Japanese: [
    'Aizawa', 'Akamatsu', 'Akiyoshi', 'Amano', 'Araki', 'Arihara', 'Asakura', 'Chiba',
    'Fujikura', 'Fujinaga', 'Fujisawa', 'Furuichi', 'Hagiwara', 'Hamada', 'Hanabusa', 'Harada',
    'Hatanaka', 'Hayakawa',
  ],
  Croatian: [
    'Antunović', 'Babić', 'Barišić', 'Begović', 'Bilić', 'Brkić', 'Cindrić', 'Dekanić',
    'Grbić', 'Jelić', 'Kraljić', 'Lukić', 'Ostojić', 'Orlić', 'Perica', 'Radetić', 'Tepić',
    'Vukelić',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const AUSTRALIA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Australian', weight: 78 },
    { nationality: 'English', weight: 6 },
    { nationality: 'New Zealander', weight: 4 },
    { nationality: 'Serbian', weight: 3 },
    { nationality: 'Scottish', weight: 3 },
    { nationality: 'Japanese', weight: 3 },
    { nationality: 'Croatian', weight: 3 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const AUSTRALIA_DATA: CountryData = {
  key: 'australia',
  name: 'Australia',
  nativeNationality: 'Australian',
  leagues: AUSTRALIA_LEAGUES,
  nativeNamePool: {
    firstNames: AUSTRALIAN_FIRST_NAMES,
    lastNames: AUSTRALIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(AUSTRALIA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: AUSTRALIA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: AUSTRALIA_NATIONALITIES_BY_TIER,
  secondary: true,
};
