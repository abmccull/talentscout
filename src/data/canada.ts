/**
 * Static world data for the Canadian football pyramid.
 *
 * All club names are clearly fictional but inspired by Canadian cities and
 * football geography. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 15-35.
 * secondary: true — generates clubs and players but does NOT simulate fixtures.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Canadian Dominion Division (8 clubs, reputation 15-35)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-pacific-coast-fc',
    name: 'Saanich Sound',
    shortName: 'SSO',
    reputation: 35,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 5_000_000,
  },
  {
    id: 'club-prairie-fire',
    name: 'Prairie Coulee Athletic',
    shortName: 'PCA',
    reputation: 30,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 3_500_000,
  },
  {
    id: 'club-ottawa-capitals',
    name: 'Rideau Canal Eleven',
    shortName: 'RCE',
    reputation: 32,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 9,
    budget: 4_000_000,
  },
  {
    id: 'club-forge-hamilton',
    name: 'Hamilton Incline',
    shortName: 'HIN',
    reputation: 34,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 4_500_000,
  },
  {
    id: 'club-cavalry-calgary',
    name: 'Bow River Bluffs',
    shortName: 'BRB',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_500_000,
  },
  {
    id: 'club-york-lions',
    name: 'Humber Crossing',
    shortName: 'HCR',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 2_000_000,
  },
  {
    id: 'club-halifax-wanderers',
    name: 'Halifax Narrows',
    shortName: 'HNA',
    reputation: 20,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 1_000_000,
  },
  {
    id: 'club-valour-winnipeg',
    name: 'Red River Junction',
    shortName: 'RRJ',
    reputation: 15,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 500_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const CANADA_LEAGUES: LeagueData[] = [
  {
    id: 'league-cpl',
    name: 'Canadian Dominion Division',
    shortName: 'CDD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (English and French Canadian names)
// ---------------------------------------------------------------------------

export const CANADIAN_FIRST_NAMES: string[] = [
  'Aiden', 'Alexis', 'André', 'Antoine', 'Arthur', 'Bennett', 'Blair', 'Caleb', 'Cameron',
  'Charles', 'Colin', 'Damien', 'Dorian', 'Édouard', 'Émile', 'Étienne', 'Evan', 'Félix',
  'Francis', 'Gabriel', 'Graham', 'Henri', 'Hugo', 'Isaac', 'Jasper', 'Jean-Charles',
  'Jérémie', 'Jules', 'Justin', 'Laurent', 'Léon', 'Loïc', 'Marc-Antoine', 'Mathieu', 'Nathan',
  'Nolan', 'Olivier', 'Owen', 'Pascal', 'Patrick', 'Philippe', 'Raphaël', 'Rémi', 'Rémy',
  'Robin', 'Rowan', 'Simon', 'Spencer', 'Theo', 'Tristan', 'Victor', 'Vincent', 'Wesley',
  'Xavier', 'Zacharie',
];

export const CANADIAN_LAST_NAMES: string[] = [
  'Arsenault', 'Aubin', 'Beaulne', 'Beaupré', 'Bédard', 'Belliveau', 'Bernier', 'Bissonnette',
  'Blais', 'Brisebois', 'Cadieux', 'Chartrand', 'Chevalier', 'Cloutier', 'Cousineau', 'Daigle',
  'Dalcourt', 'Delisle', 'Demers', 'Deschênes', 'Deslauriers', 'Dufour', 'Farquhar', 'Fenwick',
  'Fleury', 'Fortier', 'Galipeau', 'Giroux', 'Godbout', 'Grandpré', 'Guilbeault', 'Hamelin',
  'Kingsford', 'Lacasse', 'Lanctôt', 'Langlais', 'Latreille', 'Lauzon', 'Leclerc', 'Lessard',
  'Lévesque', 'Lorrain', 'MacAlpine', 'MacVicar', 'Moreau', 'Nantais', 'Nault', 'Northcott',
  'Poirier', 'Potvin', 'Robillard', 'Royer', 'Talbot', 'Thériault', 'Vaillancourt', 'Venne',
  'Whitcombe',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const CANADA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  American: [
    'Cameron', 'Colby', 'Darius', 'Desmond', 'Dominic', 'Donovan', 'Drew', 'Elias', 'Emilio',
    'Emmett', 'Everett', 'Felix', 'Gabriel', 'Gavin', 'Grant', 'Holden', 'Hugo', 'Isaac',
  ],
  Jamaican: [
    'Omar', 'Rohan', 'Shamar', 'Tyrese', 'Amari', 'Andre', 'Corey', 'Damian', 'Dario',
    'Dwayne', 'Everton', 'Jalon', 'Jerome', 'Jovan', 'Kareem', 'Kemar', 'Kevon', 'Marlon',
  ],
  English: [
    'Ralph', 'Reuben', 'Tobias', 'Wilfred', 'Alec', 'Ambrose', 'Benedict', 'Callum', 'Edward',
    'Ellis', 'Felix', 'Freddie', 'Isaac', 'Jasper', 'Leon', 'Linus', 'Nathan', 'Oscar',
  ],
  French: [
    'Maxence', 'Rémi', 'Sylvain', 'Théodore', 'Adrien', 'Alban', 'Amaury', 'Anatole', 'Armand',
    'Aurélien', 'Baptiste', 'Bastien', 'Célestin', 'Damien', 'Émile', 'Florian', 'Gabin',
    'Léandre',
  ],
  Haitian: [
    'Rony', 'Widler', 'Alix', 'Arnel', 'Bastien', 'Claudel', 'Davidson', 'Edner', 'Elie',
    'Frantz', 'Fritz', 'Gerson', 'Jean-Louis', 'Jocelyn', 'Kervens', 'Marc',
  ],
  Nigerian: [
    'Ayomide', 'Babajide', 'Babatunde', 'Bolaji', 'Chibuzo', 'Chidubem', 'Chiemeka',
    'Chigozie', 'Chijioke', 'Chinedu', 'Chinonso', 'Chukwuka', 'Damilare', 'Damola', 'Dapo',
    'Dayo', 'Ebuka', 'Ejike',
  ],
};

export const CANADA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  American: [
    'Burkhart', 'Calderon', 'Cardenas', 'Carruthers', 'Castaneda', 'Chislett', 'Corley',
    'Crossman', 'Devereux', 'Dillard', 'Drayton', 'Duvall', 'Easton', 'Escandon', 'Fairwell',
    'Fletchall', 'Galvan', 'Goldin',
  ],
  Jamaican: [
    'McBean', 'Rowe', 'Samuels', 'Tomlinson', 'Barnaby', 'Bethune', 'Blissett', 'Burgher',
    'Cargill', 'Dacosta', 'Dalrymple', 'Dawes', 'Ewart', 'Fairclough', 'Gayle', 'Hibbert',
    'Hinds', 'McCalla',
  ],
  English: [
    'Rosling', 'Staniforth', 'Wainford', 'Whitcombe', 'Alderwick', 'Batchelor', 'Beecham',
    'Berridge', 'Bradnam', 'Coldwell', 'Darnley', 'Elmcroft', 'Fenwick', 'Hadleigh',
    'Ketteridge', 'Larkwell', 'Marchant', 'Norcott',
  ],
  French: [
    'Morel', 'Perrault', 'Rolland', 'Valette', 'Aubanel', 'Beaulieu', 'Bernier', 'Blanchot',
    'Bourdais', 'Chabrol', 'Delorme', 'Desroches', 'Dufrénois', 'Ferrand', 'Giraud', 'Jacquet',
    'Lavigne', 'Merceron',
  ],
  Haitian: [
    'Saintil', 'Vernet', 'Augustin', 'Baptiste', 'Benoît', 'Bonhomme', 'Cadet', 'Chery',
    'Clerveaux', 'Dorsainvil', 'Estimé', 'Fleurimond', 'Janvier', 'Lafortune', 'Mondésir',
    'Pierre-Louis',
  ],
  Nigerian: [
    'Akindapo', 'Akintade', 'Akintayo', 'Akinsipe', 'Akinwumi', 'Alabi', 'Arowolo', 'Awolowo',
    'Balewa', 'Chukwudi', 'Daramola', 'Dike', 'Edeh', 'Ekwutosi', 'Ekwunife', 'Ekwueme',
    'Eniola', 'Falade',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const CANADA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Canadian', weight: 80 },
    { nationality: 'American', weight: 6 },
    { nationality: 'Jamaican', weight: 4 },
    { nationality: 'English', weight: 3 },
    { nationality: 'French', weight: 3 },
    { nationality: 'Haitian', weight: 2 },
    { nationality: 'Nigerian', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const CANADA_DATA: CountryData = {
  key: 'canada',
  name: 'Canada',
  nativeNationality: 'Canadian',
  leagues: CANADA_LEAGUES,
  nativeNamePool: {
    firstNames: CANADIAN_FIRST_NAMES,
    lastNames: CANADIAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(CANADA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: CANADA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: CANADA_NATIONALITIES_BY_TIER,
  secondary: true,
};
