/**
 * Static world data for the South African football pyramid.
 *
 * All club names are clearly fictional but inspired by South African football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 15-40.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// South African Premier Division (12 clubs, reputation 15-40)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-kaizer-chiefs-gold',
    name: 'Soweto Ridge Athletic',
    shortName: 'SRA',
    reputation: 40,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 13,
    budget: 6_000_000,
  },
  {
    id: 'club-orlando-pirates',
    name: 'West Rand Junction',
    shortName: 'WRJ',
    reputation: 38,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 5_000_000,
  },
  {
    id: 'club-mamelodi-sundowns',
    name: 'Tshwane Jacarandas',
    shortName: 'TJA',
    reputation: 40,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 6_000_000,
  },
  {
    id: 'club-supersport-united',
    name: 'Pretoria East Terrace',
    shortName: 'PET',
    reputation: 35,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 12,
    budget: 3_500_000,
  },
  {
    id: 'club-cape-town-city',
    name: 'Cape Flats Harbour',
    shortName: 'CFH',
    reputation: 33,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 3_000_000,
  },
  {
    id: 'club-stellenbosch-fc',
    name: 'Winelands Oakfield',
    shortName: 'WOA',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 2_000_000,
  },
  {
    id: 'club-royal-am-durban',
    name: 'Durban Breakwater',
    shortName: 'DUB',
    reputation: 28,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 1_800_000,
  },
  {
    id: 'club-sekhukhune-united',
    name: 'Limpopo Escarpment',
    shortName: 'LES',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 1_200_000,
  },
  {
    id: 'club-amazulu-fc',
    name: 'Umgeni Valley Athletic',
    shortName: 'UVA',
    reputation: 27,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 1_500_000,
  },
  {
    id: 'club-ts-galaxy',
    name: 'Lowveld Orchard',
    shortName: 'LOR',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 800_000,
  },
  {
    id: 'club-golden-arrows',
    name: 'eThekwini Tidepool',
    shortName: 'ETI',
    reputation: 18,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 500_000,
  },
  {
    id: 'club-chippa-united',
    name: 'Gqeberha Bay Rail',
    shortName: 'GBR',
    reputation: 15,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 5,
    budget: 300_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const SOUTH_AFRICA_LEAGUES: LeagueData[] = [
  {
    id: 'league-dstv-premiership',
    name: 'South African Premier Division',
    shortName: 'SAPD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const SOUTH_AFRICAN_FIRST_NAMES: string[] = [
  'Akani', 'Andani', 'Ayabonga', 'Bheka', 'Bokamoso', 'Bonginkosi', 'Bongumusa', 'Bulelani',
  'Daluxolo', 'Enver', 'Fezile', 'Franco', 'Gopolang', 'Henk', 'Imraan', 'Kabelo', 'Kagiso',
  'Karabo', 'Katleho', 'Khanya', 'Khayalethu', 'Kgotso', 'Kuhle', 'Lethabo', 'Litha',
  'Lukhanyo', 'Lwazi', 'Mandisi', 'Mandlenkosi', 'Masixole', 'Mbali', 'Mcebisi', 'Mfundo',
  'Mihlali', 'Mosa', 'Musa', 'Nathi', 'Nkanyezi', 'Nkateko', 'Nkosenhle', 'Noluthando',
  'Ntsika', 'Onkarabile', 'Otsile', 'Refilwe', 'Ruan', 'Sandile', 'Sanele', 'Senzo',
  'Simphiwe', 'Siphamandla', 'Sivuyile', 'Sizwe', 'Sugan', 'Teboho', 'Thandolwethu', 'Themba',
  'Tshiamo', 'Vuyani', 'Wian', 'Xabiso', 'Zimkhitha',
];

export const SOUTH_AFRICAN_LAST_NAMES: string[] = [
  'Abrahams', 'Arendse', 'Boesak', 'Bruinders', 'Carelse', 'Cloete', 'Damane', 'Davids',
  'Diedricks', 'Dlomo', 'Erasmus', 'February', 'Fihla', 'Fransman', 'Gaba', 'Gcwabe',
  'Gqirana', 'Grootboom', 'Hlubi', 'Jantjies', 'Julies', 'Kekana', 'Kgatla', 'Khanyile',
  'Kiva', 'Klaasen', 'Kriel', 'Kubeka', 'Lebelo', 'Lekalakala', 'Letsoalo', 'Mabaso',
  'Madonsela', 'Magubane', 'Mahlasela', 'Makalima', 'Makena', 'Malgas', 'Maponya', 'Maseko',
  'Masinga', 'Mathebe', 'Matshana', 'Mayekiso', 'Mbatha', 'Mhlawuli', 'Mlangeni',
  'Modise-Molefe', 'Moeketsi', 'Mofokeng', 'Mokhele', 'Monyane', 'Motsamai', 'Mseleku',
  'Mtshali', 'Plaatje', 'Ramabele', 'Salie', 'Skosana', 'Xaba',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const SOUTH_AFRICA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Zimbabwean: [
    'Bright', 'Farai', 'Farisai', 'Gift', 'Joram', 'Kudakwashe', 'Kudzai', 'Munashe',
    'Munyaradzi', 'Nyasha', 'Rungano', 'Tafadzwa', 'Tawanda', 'Tendai', 'Tinashe', 'Tinotenda',
    'Vimbai', 'Anesu',
  ],
  Zambian: [
    'Chibesa', 'Chibuye', 'Chikondi', 'Elias', 'Emmanuel', 'Gift', 'Jere', 'Kangwa', 'Kelvin',
    'Kondwani', 'Mainza', 'Malama', 'Mwale', 'Mwila', 'Patrick', 'Simukonda', 'Temba',
    'Chanda',
  ],
  Mozambican: [
    'António', 'Arlindo', 'Augusto', 'Bento', 'Celso', 'Dionísio', 'Ernesto', 'Estêvão',
    'Eusébio', 'Fernando', 'Gilberto', 'Inácio', 'João', 'Júlio', 'Mateus', 'Raimundo', 'Rui',
    'Alberto',
  ],
  Ghanaian: [
    'Kwame', 'Kwaw', 'Kweku', 'Kwesi', 'Kwamena', 'Kwamina', 'Kwabena', 'Mawuli', 'Michael',
    'Nana', 'Nathan', 'Nii', 'Ntim', 'Nuhu', 'Philip', 'Prince', 'Prosper', 'Richmond',
  ],
  Nigerian: [
    'Folarin', 'Foluso', 'Gbenga', 'Ifedayo', 'Ifeoluwa', 'Ikenna', 'Kayode', 'Kehinde',
    'Kenechi', 'Lanre', 'Nduka', 'Nkem', 'Obioma', 'Obinna', 'Okechukwu', 'Olabode', 'Oladipo',
    'Olumide',
  ],
  Congolese: [
    'Alain', 'Armand', 'Balthazar', 'Brice', 'Cédric', 'Désiré', 'Dieudonné', 'Godefroid',
    'Jean-Bosco', 'Joël', 'Kanku', 'Kasongo', 'Landry', 'Marcel', 'Mathurin', 'Prosper',
    'Yves', 'Aimé',
  ],
};

export const SOUTH_AFRICA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Zimbabwean: [
    'Chapungu', 'Chibanda', 'Chigumba', 'Chikore', 'Chikwava', 'Chitima', 'Goredema', 'Hungwe',
    'Jere', 'Manyika', 'Mapfumo', 'Matsika', 'Mavhunga', 'Mberi', 'Mutasa', 'Nyabunze',
    'Nyamupinga', 'Chakanyuka',
  ],
  Zambian: [
    'Chabala', 'Chanda', 'Chibale', 'Chikampa', 'Chilangwa', 'Chileshe', 'Chomba', 'Kafunda',
    'Kapambwe', 'Lungu', 'Malambo', 'Mbewe', 'Mulenga', 'Muntanga', 'Mwenda', 'Nkumbula',
    'Zimba', 'Banda',
  ],
  Mozambican: [
    'Bila', 'Cossa', 'Cuamba', 'Cuinica', 'Dengo', 'Dhlakama', 'Guambe', 'Langa', 'Mabote',
    'Macamo', 'Machava', 'Manjate', 'Matavele', 'Mondlane', 'Mucavele', 'Nhantumbo', 'Zimba',
    'Baloi',
  ],
  Ghanaian: [
    'Awuku', 'Baffour-Kyei', 'Bampoe', 'Bediako', 'Bekoe', 'Bentsi', 'Boafo', 'Boakye-Dankwa',
    'Bonsra', 'Dakesi', 'Dapaah', 'Doku', 'Eghan', 'Ewusi', 'Fiadzo', 'Ghartey', 'Hagan',
    'Kankam',
  ],
  Nigerian: [
    'Ekwueme', 'Eniola', 'Falade', 'Fapohunda', 'Gbadamosi', 'Ibekwe', 'Ibeziako', 'Igbokwe',
    'Ikegbunam', 'Ikenwa', 'Iloabachie', 'Maduka', 'Ndefo', 'Nnadi', 'Nwabufo', 'Nwachidebe',
    'Nwachinemere', 'Nwagwu',
  ],
  Congolese: [
    'Basiala', 'Ilunga', 'Kabamba', 'Kabeya', 'Kalala', 'Kalombo', 'Kamanda', 'Kapinga',
    'Kasereka', 'Lemba', 'Likuta', 'Makengo', 'Malanda', 'Mbuyi', 'Mukeba', 'Mukuna',
    'Tshibanda', 'Banza',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const SOUTH_AFRICA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'South African', weight: 85 },
    { nationality: 'Zimbabwean', weight: 4 },
    { nationality: 'Zambian', weight: 3 },
    { nationality: 'Mozambican', weight: 3 },
    { nationality: 'Ghanaian', weight: 2 },
    { nationality: 'Nigerian', weight: 2 },
    { nationality: 'Congolese', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const SOUTH_AFRICA_DATA: CountryData = {
  key: 'southafrica',
  name: 'South Africa',
  nativeNationality: 'South African',
  leagues: SOUTH_AFRICA_LEAGUES,
  nativeNamePool: {
    firstNames: SOUTH_AFRICAN_FIRST_NAMES,
    lastNames: SOUTH_AFRICAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(SOUTH_AFRICA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: SOUTH_AFRICA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: SOUTH_AFRICA_NATIONALITIES_BY_TIER,
  secondary: true,
};
