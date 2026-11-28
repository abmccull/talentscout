/**
 * Static world data for the Japanese football pyramid.
 *
 * All club names are clearly fictional but inspired by Japanese football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 25-55.
 * Secondary country: generates clubs and players but does NOT simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Japanese First Division (14 clubs, reputation 25-55)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-vissel-kobe',
    name: 'Kobe Port Terrace',
    shortName: 'KPT',
    reputation: 55,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 25_000_000,
  },
  {
    id: 'club-yokohama-marinos',
    name: 'Yokohama Bluffs',
    shortName: 'YBL',
    reputation: 52,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 22_000_000,
  },
  {
    id: 'club-kawasaki-frontale',
    name: 'Tama Riverside',
    shortName: 'TRI',
    reputation: 50,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 18_000_000,
  },
  {
    id: 'club-kashima-antlers',
    name: 'Kashima Pine Coast',
    shortName: 'KPC',
    reputation: 48,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 16_000_000,
  },
  {
    id: 'club-urawa-red-diamonds',
    name: 'Saitama Reedbank',
    shortName: 'SRE',
    reputation: 46,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 15_000_000,
  },
  {
    id: 'club-fc-tokyo-eagles',
    name: 'Musashino Grove',
    shortName: 'MGR',
    reputation: 44,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 13_000_000,
  },
  {
    id: 'club-nagoya-grampus',
    name: 'Nagoya Canal Eleven',
    shortName: 'NCE',
    reputation: 42,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 11_000_000,
  },
  {
    id: 'club-sanfrecce-hiroshima',
    name: 'Hiroshima River Isles',
    shortName: 'HRI',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 9_000_000,
  },
  {
    id: 'club-gamba-osaka',
    name: 'Senri Hills',
    shortName: 'SHI',
    reputation: 38,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 8_000_000,
  },
  {
    id: 'club-sagan-tosu',
    name: 'Tosu Rail Junction',
    shortName: 'TRJ',
    reputation: 34,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 5_000_000,
  },
  {
    id: 'club-cerezo-osaka',
    name: 'Osaka Wharfside',
    shortName: 'OWH',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 9,
    budget: 6_000_000,
  },
  {
    id: 'club-consadole-sapporo',
    name: 'Sapporo Snowfield',
    shortName: 'SSN',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 4_000_000,
  },
  {
    id: 'club-kashiwa-reysol',
    name: 'Kashiwa Oak Vale',
    shortName: 'KOV',
    reputation: 28,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 3_000_000,
  },
  {
    id: 'club-jubilo-iwata',
    name: 'Iwata Teafield',
    shortName: 'ITE',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const JAPAN_LEAGUES: LeagueData[] = [
  {
    id: 'league-j1',
    name: 'Japanese First Division',
    shortName: 'JFD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const JAPANESE_FIRST_NAMES: string[] = [
  'Aki', 'Akinori', 'Atsuhiko', 'Ayumu', 'Chihiro', 'Daigo', 'Daisaku', 'Eita', 'Fumihiko',
  'Fumito', 'Gen', 'Haruhiko', 'Haruma', 'Haruto', 'Hideaki', 'Hiroaki', 'Hirohisa',
  'Hirotada', 'Hisashi', 'Itsuki', 'Junpei', 'Kaname', 'Kazuhisa', 'Kazuma', 'Kazuto', 'Keigo',
  'Kensaku', 'Kiyoharu', 'Kosei', 'Kotaro', 'Masaharu', 'Masanao', 'Minori', 'Mizuki',
  'Naofumi', 'Naomichi', 'Natsuki', 'Norihisa', 'Reito', 'Rihito', 'Rin', 'Rintaro', 'Ryohei',
  'Ryunosuke', 'Seiji', 'Shigeto', 'Shinnosuke', 'Sosuke', 'Taigo', 'Taisei', 'Takahisa',
  'Taketoshi', 'Teruki', 'Tomoharu', 'Yoshifumi', 'Yukiharu', 'Yuto', 'Zen',
];

export const JAPANESE_LAST_NAMES: string[] = [
  'Aizawa', 'Akamatsu', 'Akiyoshi', 'Amano', 'Araki', 'Arihara', 'Asakura', 'Chiba',
  'Fujikura', 'Fujinaga', 'Fujisawa', 'Furuichi', 'Hagiwara', 'Hamada', 'Hanabusa', 'Harada',
  'Hatanaka', 'Hayakawa', 'Higashino', 'Hirano', 'Hirosawa', 'Ichikawa', 'Igarashi', 'Ikenaga',
  'Imagawa', 'Inamori', 'Ishibashi', 'Isogai', 'Iwakiri', 'Kageura', 'Kamei', 'Kawanishi',
  'Kijima', 'Kitabayashi', 'Komatsu', 'Konishi', 'Kurimoto', 'Makino', 'Maruta', 'Masunaga',
  'Matsunaga', 'Minagawa', 'Mitsuishi', 'Miyazawa', 'Morikawa', 'Nakagiri', 'Nishikawa',
  'Nomura', 'Sakakibara', 'Sasahara', 'Shibatani', 'Shigematsu', 'Sugiyama', 'Takabatake',
  'Takenaka', 'Tanimura', 'Tsukahara', 'Uehara', 'Yokokawa',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const JAPAN_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Brazilian: [
    'Lúcio', 'Mauro', 'Odair', 'Raul', 'Tadeu', 'Afonso', 'Antônio', 'Bento', 'Caetano',
    'Cássio', 'Ciro', 'Dário', 'Davi', 'Edson', 'Evaristo', 'Felício', 'Inácio', 'Lauro',
  ],
  'South Korean': [
    'Si-hyeon', 'Su-bin', 'Tae-bin', 'Tae-ha', 'Tae-hun', 'U-chan', 'U-jin', 'Ye-chan',
    'Ye-jun', 'Yeol-bin', 'Yu-dam', 'Ah-reum', 'Chan-bin', 'Chan-gil', 'Chan-il', 'Dae-bin',
    'Dae-chan', 'Dae-ha',
  ],
  Australian: [
    'Patrick', 'Quinn', 'Riley', 'Rowan', 'Russell', 'Spencer', 'Tobias', 'Toby', 'Tristan',
    'Wesley', 'Xavier', 'Aaron', 'Aidan', 'Alec', 'Angus', 'Archer', 'Ashton', 'Bailey',
  ],
  Thai: [
    'Pichai', 'Somchai', 'Thana', 'Thitipong', 'Wichai', 'Anan', 'Anon', 'Anurak', 'Arnon',
    'Chaiwat', 'Chanin', 'Ekkarat', 'Kavin', 'Kittisak', 'Narong', 'Niran', 'Pakorn',
    'Panupong',
  ],
  Spanish: [
    'Isidro', 'Leandro', 'Mauro', 'Pascual', 'Teo', 'Abel', 'Adán', 'Adrián', 'Alonso',
    'Anselmo', 'Benito', 'Borja', 'Camilo', 'Darío', 'Eloy', 'Fabián', 'Ferran', 'Iñaki',
  ],
};

export const JAPAN_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Brazilian: [
    'Valverde', 'Vilela', 'Alvarenga', 'Barreto', 'Belmonte', 'Bragança', 'Caldeira',
    'Candeias', 'Fagundes', 'Figueiral', 'Gouveia', 'Lacerda', 'Meireles', 'Monteiro',
    'Peixoto', 'Sampaio', 'Tavares',
  ],
  'South Korean': [
    'Min', 'Mun', 'Myung', 'Na', 'Nam', 'No', 'Oh', 'Ong', 'Paeng', 'Park', 'Pyo', 'Ra', 'Ryu',
    'Seo', 'Seok', 'Seol', 'Shin', 'Sim',
  ],
  Australian: [
    'Trevorrow', 'Warfield', 'Westbrook', 'Wetherby', 'Whitcombe', 'Winton', 'Woollard',
    'Anstead', 'Ashford', 'Bardsley', 'Bellamy', 'Bickford', 'Birrell', 'Blythe', 'Boulter',
    'Bradfield', 'Bucknell', 'Burwood',
  ],
  Thai: [
    'Srisut', 'Surat', 'Wattanakul', 'Wiriyatham', 'Wongkham', 'Booncharoen', 'Chaisiri',
    'Chansawang', 'Inthanon', 'Kamsai', 'Kanjana', 'Kasemsuk', 'Khamsiri', 'Klangdee',
    'Phansuwan', 'Raksakul', 'Saengchai', 'Saenmuang',
  ],
  Spanish: [
    'Lozoya', 'Miralles', 'Peral', 'Ribera', 'Urralde', 'Alberdi', 'Alcántara', 'Arce',
    'Argüello', 'Belmonte', 'Calvillo', 'Cebrián', 'Cervera', 'Escudé', 'Ferrero', 'Gadea',
    'Hontoria', 'Lloret',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const JAPAN_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Japanese', weight: 85 },
    { nationality: 'Brazilian', weight: 5 },
    { nationality: 'South Korean', weight: 4 },
    { nationality: 'Australian', weight: 2 },
    { nationality: 'Thai', weight: 2 },
    { nationality: 'Spanish', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const JAPAN_DATA: CountryData = {
  key: 'japan',
  name: 'Japan',
  nativeNationality: 'Japanese',
  leagues: JAPAN_LEAGUES,
  nativeNamePool: {
    firstNames: JAPANESE_FIRST_NAMES,
    lastNames: JAPANESE_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(JAPAN_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: JAPAN_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: JAPAN_NATIONALITIES_BY_TIER,
  secondary: true,
};
