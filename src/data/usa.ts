/**
 * Static world data for the US football pyramid.
 *
 * All club names are clearly fictional but inspired by US soccer geography
 * and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 25-55.
 * secondary: true — generates clubs and players but does NOT simulate fixtures.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// American Soccer League (16 clubs, reputation 25-55)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-liberty-fc',
    name: 'Delaware River Yard',
    shortName: 'DRY',
    reputation: 55,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 30_000_000,
  },
  {
    id: 'club-pacific-stars',
    name: 'Pacific Bluff Athletic',
    shortName: 'PBAT',
    reputation: 52,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 26_000_000,
  },
  {
    id: 'club-capital-united',
    name: 'Potomac Tide Mill',
    shortName: 'PTM',
    reputation: 50,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 24_000_000,
  },
  {
    id: 'club-phoenix-rising',
    name: 'Salt River Switchbacks',
    shortName: 'SRS',
    reputation: 48,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 11,
    budget: 20_000_000,
  },
  {
    id: 'club-lone-star-fc',
    name: 'Trinity River Eleven',
    shortName: 'TRE',
    reputation: 46,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 18_000_000,
  },
  {
    id: 'club-empire-city-fc',
    name: 'Hudson Viaduct',
    shortName: 'HVI',
    reputation: 53,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 28_000_000,
  },
  {
    id: 'club-great-lakes-united',
    name: 'Lakefront Ironworks',
    shortName: 'LIR',
    reputation: 42,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 14_000_000,
  },
  {
    id: 'club-rocky-mountain-fc',
    name: 'Front Range Incline',
    shortName: 'FRI',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 12_000_000,
  },
  {
    id: 'club-bayou-storm',
    name: 'Bayou Drawbridge',
    shortName: 'BDR',
    reputation: 38,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 10_000_000,
  },
  {
    id: 'club-golden-gate-fc',
    name: 'East Bay Slipway',
    shortName: 'EBS',
    reputation: 50,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 12,
    budget: 22_000_000,
  },
  {
    id: 'club-midwest-thunder',
    name: 'Prairie Grain Athletic',
    shortName: 'PGA',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 9_000_000,
  },
  {
    id: 'club-cascadia-wolves',
    name: 'Columbia Gorge Mill',
    shortName: 'CGM',
    reputation: 44,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 16_000_000,
  },
  {
    id: 'club-desert-coyotes',
    name: 'Sonoran Wash',
    shortName: 'SWA',
    reputation: 33,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 7_000_000,
  },
  {
    id: 'club-harbor-city-fc',
    name: 'Soundside Ferrymen',
    shortName: 'SFE',
    reputation: 35,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 8_000_000,
  },
  {
    id: 'club-bluegrass-rovers',
    name: 'Lexington Paddock Athletic',
    shortName: 'LPA',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 4_000_000,
  },
  {
    id: 'club-atlantic-wave',
    name: 'Atlantic Dunegrass',
    shortName: 'ADU',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 4,
    budget: 2_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const USA_LEAGUES: LeagueData[] = [
  {
    id: 'league-mls',
    name: 'American Soccer League',
    shortName: 'ASL',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (diverse American names: Anglo, Hispanic, African-American)
// ---------------------------------------------------------------------------

export const AMERICAN_FIRST_NAMES: string[] = [
  'Adrian', 'Alec', 'Amari', 'Andres', 'Antonio', 'August', 'Avery', 'Barrett', 'Beau',
  'Bennett', 'Blaine', 'Bowen', 'Bryson', 'Caleb', 'Cameron', 'Colby', 'Darius', 'Desmond',
  'Dominic', 'Donovan', 'Drew', 'Elias', 'Emilio', 'Emmett', 'Everett', 'Felix', 'Gabriel',
  'Gavin', 'Grant', 'Holden', 'Hugo', 'Isaac', 'Isaiah', 'Jalen', 'Jamal', 'Jasper', 'Jesse',
  'Joaquin', 'Josiah', 'Kai', 'Kieran', 'Lane', 'Leon', 'Levi', 'Lucas', 'Malik', 'Micah',
  'Miles', 'Myles', 'Nolan', 'Oliver', 'Orion', 'Owen', 'Preston', 'Quentin', 'Reid', 'Roman',
  'Rowan', 'Santiago', 'Silas', 'Spencer', 'Tobias', 'Victor', 'Wesley', 'Xavier',
];

export const AMERICAN_LAST_NAMES: string[] = [
  'Aldridge', 'Alvarado', 'Arnett', 'Atwood', 'Aviles', 'Bannon', 'Barfield', 'Beckner',
  'Bellwood', 'Berryman', 'Blackwell', 'Blevins', 'Braxton', 'Bristow', 'Burkhart', 'Calderon',
  'Cardenas', 'Carruthers', 'Castaneda', 'Chislett', 'Corley', 'Crossman', 'Devereux',
  'Dillard', 'Drayton', 'Duvall', 'Easton', 'Escandon', 'Fairwell', 'Fletchall', 'Galvan',
  'Goldin', 'Greer', 'Hallowell', 'Hawthorne', 'Ibarra', 'Keating', 'Kirkwood', 'Larkins',
  'Lemieux', 'Lockwood', 'Marlowe', 'Mayfield', 'Merriweather', 'Mireles', 'Norcross',
  'Oakley', 'Ocampo', 'Ogden', 'Parnell', 'Pemberton', 'Quintero', 'Reardon', 'Redmond',
  'Sandoval', 'Sutter', 'Teague', 'Templeton', 'Underhill', 'Whitcomb', 'Winslow', 'Woodfield',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const USA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Mexican: [
    'Gerardo', 'Gilberto', 'Gonzalo', 'Hilario', 'Ignacio', 'Ismael', 'Isidro', 'Jacinto',
    'Joaquín', 'Julián', 'Leonardo', 'Lorenzo', 'Lucio', 'Matías', 'Mauricio', 'Néstor',
    'Nicolás', 'Noel',
  ],
  Brazilian: [
    'Odair', 'Raul', 'Tadeu', 'Afonso', 'Antônio', 'Bento', 'Caetano', 'Cássio', 'Ciro',
    'Dário', 'Davi', 'Edson', 'Evaristo', 'Felício', 'Inácio', 'Lauro', 'Lúcio', 'Mauro',
  ],
  Argentine: [
    'Octavio', 'Ramiro', 'Simón', 'Adrián', 'Agustín', 'Amadeo', 'Augusto', 'Bautista',
    'Benicio', 'Damián', 'Ezequiel', 'Facundo', 'Fermín', 'Isidro', 'Joaquín', 'Lautaro',
    'Lisandro', 'Nicanor',
  ],
  Canadian: [
    'Victor', 'Vincent', 'Wesley', 'Xavier', 'Zacharie', 'Aiden', 'Alexis', 'André', 'Antoine',
    'Arthur', 'Bennett', 'Blair', 'Caleb', 'Cameron', 'Charles', 'Colin', 'Damien', 'Dorian',
  ],
  English: [
    'Reuben', 'Tobias', 'Wilfred', 'Alec', 'Ambrose', 'Benedict', 'Callum', 'Edward', 'Ellis',
    'Felix', 'Freddie', 'Isaac', 'Jasper', 'Leon', 'Linus', 'Nathan', 'Oscar', 'Ralph',
  ],
};

export const USA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Mexican: [
    'Jáuregui', 'Ledesma', 'Lezama', 'Lomelí', 'Madrigal', 'Manjarrez', 'Mayorga', 'Meza',
    'Mondragón', 'Murillo', 'Najera', 'Ocampo', 'Olguín', 'Ontiveros', 'Orendáin', 'Palomar',
    'Peralta', 'Peñalosa',
  ],
  Brazilian: [
    'Bragança', 'Caldeira', 'Candeias', 'Fagundes', 'Figueiral', 'Gouveia', 'Lacerda',
    'Meireles', 'Monteiro', 'Peixoto', 'Sampaio', 'Tavares', 'Valverde', 'Vilela', 'Alvarenga',
    'Barreto', 'Belmonte',
  ],
  Argentine: [
    'Porcel', 'Rivarola', 'Soriano', 'Acosta', 'Aldecoa', 'Armentano', 'Avellaneda', 'Bonetto',
    'Casal', 'Cattaneo', 'Ferreyra', 'Ledesma', 'Llorente', 'Luján', 'Mansilla', 'Melgarejo',
    'Palavecino', 'Pereyra',
  ],
  Canadian: [
    'Poirier', 'Potvin', 'Robillard', 'Royer', 'Talbot', 'Thériault', 'Vaillancourt', 'Venne',
    'Whitcombe', 'Arsenault', 'Aubin', 'Beaulne', 'Beaupré', 'Bédard', 'Belliveau', 'Bernier',
    'Bissonnette', 'Blais',
  ],
  English: [
    'Staniforth', 'Wainford', 'Whitcombe', 'Alderwick', 'Batchelor', 'Beecham', 'Berridge',
    'Bradnam', 'Coldwell', 'Darnley', 'Elmcroft', 'Fenwick', 'Hadleigh', 'Ketteridge',
    'Larkwell', 'Marchant', 'Norcott', 'Rosling',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const USA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'American', weight: 78 },
    { nationality: 'Mexican', weight: 8 },
    { nationality: 'Brazilian', weight: 4 },
    { nationality: 'Argentine', weight: 3 },
    { nationality: 'Canadian', weight: 5 },
    { nationality: 'English', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const USA_DATA: CountryData = {
  key: 'usa',
  name: 'USA',
  nativeNationality: 'American',
  leagues: USA_LEAGUES,
  nativeNamePool: {
    firstNames: AMERICAN_FIRST_NAMES,
    lastNames: AMERICAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(USA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: USA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: USA_NATIONALITIES_BY_TIER,
  secondary: true,
};
