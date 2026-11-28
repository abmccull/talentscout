/**
 * Static world data for the South Korean football pyramid.
 *
 * All club names are clearly fictional but inspired by South Korean football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 20-45.
 * Secondary country: generates clubs and players but does NOT simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Korean First Division (12 clubs, reputation 20-45)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-jeonbuk-hyundai-motors',
    name: 'Jeonju Hanok Gate',
    shortName: 'JHG',
    reputation: 45,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 15_000_000,
  },
  {
    id: 'club-ulsan-hd-fc',
    name: 'Ulsan Estuary',
    shortName: 'UES',
    reputation: 43,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 11,
    budget: 13_000_000,
  },
  {
    id: 'club-suwon-samsung',
    name: 'Suwon Stone Rampart',
    shortName: 'SSR',
    reputation: 40,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 10,
    budget: 10_000_000,
  },
  {
    id: 'club-fc-seoul',
    name: 'Seoul Han Riverbank',
    shortName: 'SHR',
    reputation: 38,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 10,
    budget: 9_000_000,
  },
  {
    id: 'club-pohang-steelers',
    name: 'Pohang Breakwater',
    shortName: 'PBR',
    reputation: 36,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 10,
    budget: 7_000_000,
  },
  {
    id: 'club-daegu-fc',
    name: 'Daegu Basin',
    shortName: 'DBA',
    reputation: 33,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 5_500_000,
  },
  {
    id: 'club-incheon-united',
    name: 'Incheon Tidal Flats',
    shortName: 'ITF',
    reputation: 31,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 8,
    budget: 4_500_000,
  },
  {
    id: 'club-gangwon-fc',
    name: 'Gangwon Pine Ridge',
    shortName: 'GPR',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 3_500_000,
  },
  {
    id: 'club-jeju-united',
    name: 'Jeju Basalt',
    shortName: 'JBA',
    reputation: 27,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 3_000_000,
  },
  {
    id: 'club-gwangju-fc',
    name: 'Gwangju Reed Valley',
    shortName: 'GRV',
    reputation: 25,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 2_500_000,
  },
  {
    id: 'club-daejeon-hana-citizen',
    name: 'Daejeon Streamside',
    shortName: 'DST',
    reputation: 22,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 5,
    budget: 1_800_000,
  },
  {
    id: 'club-gimcheon-sangmu',
    name: 'Gimcheon Railfield',
    shortName: 'GRA',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 1_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const SOUTH_KOREA_LEAGUES: LeagueData[] = [
  {
    id: 'league-k1',
    name: 'Korean First Division',
    shortName: 'KFD',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const KOREAN_FIRST_NAMES: string[] = [
  'Ah-reum', 'Chan-bin', 'Chan-gil', 'Chan-il', 'Dae-bin', 'Dae-chan', 'Dae-ha', 'Da-sol',
  'Do-gyeom', 'Do-han', 'Do-ha', 'Do-yul', 'Eun-bin', 'Eun-chan', 'Eun-ho', 'Eun-jae',
  'Eun-yul', 'Ga-on', 'Geon-hu', 'Gyeong-chan', 'Ha-gyeom', 'Ha-jin', 'Han-gyeol', 'Han-sol',
  'Hee-chan', 'Hyeon-bin', 'Hyeon-gil', 'Hyun-gyu', 'I-han', 'Jae-bin', 'Jae-hun', 'Jae-yul',
  'Ji-an', 'Ji-bin', 'Ji-hwan', 'Jin-gyeom', 'Jin-uk', 'Jun-bin', 'Jun-gyeom', 'Kang-hu',
  'Min-gyeom', 'Min-hu', 'On-yu', 'Ro-un', 'Seo-bin', 'Seo-dam', 'Seo-hu', 'Seon-gyu',
  'Seung-bin', 'Si-hyeon', 'Su-bin', 'Tae-bin', 'Tae-ha', 'Tae-hun', 'U-chan', 'U-jin',
  'Ye-chan', 'Ye-jun', 'Yeol-bin', 'Yu-dam',
];

export const KOREAN_LAST_NAMES: string[] = [
  'Ahn', 'Bae', 'Baek', 'Ban', 'Bang', 'Byeon', 'Cha', 'Chae', 'Cheon', 'Cho', 'Choi', 'Chu',
  'Do', 'Eo', 'Eom', 'Eum', 'Gak', 'Gal', 'Gang', 'Gil', 'Go', 'Gong', 'Gu', 'Gwak', 'Gwon',
  'Ha', 'Hahm', 'Han', 'Heo', 'Hong', 'Hyeon', 'Im', 'In', 'Jang', 'Je', 'Jeon', 'Jeong', 'Ji',
  'Jin', 'Jo', 'Ju', 'Kang', 'Ki', 'Kim', 'Ko', 'Koo', 'Kwon', 'Ma', 'Maeng', 'Min', 'Mun',
  'Myung', 'Na', 'Nam', 'No', 'Oh', 'Ong', 'Paeng', 'Park', 'Pyo', 'Ra', 'Ryu', 'Seo', 'Seok',
  'Seol', 'Shin', 'Sim', 'Song', 'Tak', 'U', 'Won', 'Yang', 'Yeon', 'Yeo', 'Yun',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const SOUTH_KOREA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Brazilian: [
    'Edson', 'Evaristo', 'Felício', 'Inácio', 'Lauro', 'Lúcio', 'Mauro', 'Odair', 'Raul',
    'Tadeu', 'Afonso', 'Antônio', 'Bento', 'Caetano', 'Cássio', 'Ciro', 'Dário', 'Davi',
  ],
  Japanese: [
    'Rin', 'Rintaro', 'Ryohei', 'Ryunosuke', 'Seiji', 'Shigeto', 'Shinnosuke', 'Sosuke',
    'Taigo', 'Taisei', 'Takahisa', 'Taketoshi', 'Teruki', 'Tomoharu', 'Yoshifumi', 'Yukiharu',
    'Yuto', 'Zen',
  ],
  Australian: [
    'Jonah', 'Lachlan', 'Lewis', 'Logan', 'Malcolm', 'Mitchell', 'Nathan', 'Nolan', 'Oliver',
    'Oscar', 'Owen', 'Patrick', 'Quinn', 'Riley', 'Rowan', 'Russell', 'Spencer', 'Tobias',
  ],
  Croatian: [
    'Josip', 'Krešimir', 'Luka', 'Marin', 'Matija', 'Mihael', 'Petar', 'Stjepan', 'Tomislav',
    'Vinko', 'Alen', 'Bojan', 'Branko', 'Dario', 'Davor', 'Fran', 'Goran', 'Hrvoje',
  ],
  Uzbek: [
    'Farrux', 'Islom', 'Jahongir', 'Laziz', 'Nodir', 'Otabek', 'Rustam', 'Sardor', 'Temur',
    'Umid', 'Abror', 'Akmal', 'Anvar', 'Aziz', 'Bobur', 'Botir', 'Davron', 'Elyor',
  ],
  Spanish: [
    'Darío', 'Eloy', 'Fabián', 'Ferran', 'Iñaki', 'Isidro', 'Leandro', 'Mauro', 'Pascual',
    'Teo', 'Abel', 'Adán', 'Adrián', 'Alonso', 'Anselmo', 'Benito', 'Borja', 'Camilo',
  ],
};

export const SOUTH_KOREA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Brazilian: [
    'Sampaio', 'Tavares', 'Valverde', 'Vilela', 'Alvarenga', 'Barreto', 'Belmonte', 'Bragança',
    'Caldeira', 'Candeias', 'Fagundes', 'Figueiral', 'Gouveia', 'Lacerda', 'Meireles',
    'Monteiro', 'Peixoto',
  ],
  Japanese: [
    'Masunaga', 'Matsunaga', 'Minagawa', 'Mitsuishi', 'Miyazawa', 'Morikawa', 'Nakagiri',
    'Nishikawa', 'Nomura', 'Sakakibara', 'Sasahara', 'Shibatani', 'Shigematsu', 'Sugiyama',
    'Takabatake', 'Takenaka', 'Tanimura', 'Tsukahara',
  ],
  Australian: [
    'Penrose', 'Rathbone', 'Robillard', 'Somersby', 'Stirling', 'Telford', 'Thurlow',
    'Trevorrow', 'Warfield', 'Westbrook', 'Wetherby', 'Whitcombe', 'Winton', 'Woollard',
    'Anstead', 'Ashford', 'Bardsley', 'Bellamy',
  ],
  Croatian: [
    'Grbić', 'Jelić', 'Kraljić', 'Lukić', 'Ostojić', 'Orlić', 'Perica', 'Radetić', 'Tepić',
    'Vukelić', 'Antunović', 'Babić', 'Barišić', 'Begović', 'Bilić', 'Brkić', 'Cindrić',
    'Dekanić',
  ],
  Uzbek: [
    'Jo‘rayev', 'Karimov', 'Mahkamov', 'Nazarov', 'Qodirov', 'Rahmatov', 'Safarov',
    'Shermatov', 'Tursunov', 'Yuldashev', 'Abdukarimov', 'Abdurahmonov', 'Akramov', 'Asatov',
    'Boboyev', 'Ergashev', 'Fayziyev', 'Islomov',
  ],
  Spanish: [
    'Escudé', 'Ferrero', 'Gadea', 'Hontoria', 'Lloret', 'Lozoya', 'Miralles', 'Peral',
    'Ribera', 'Urralde', 'Alberdi', 'Alcántara', 'Arce', 'Argüello', 'Belmonte', 'Calvillo',
    'Cebrián', 'Cervera',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const SOUTH_KOREA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'South Korean', weight: 85 },
    { nationality: 'Brazilian', weight: 5 },
    { nationality: 'Japanese', weight: 3 },
    { nationality: 'Australian', weight: 2 },
    { nationality: 'Croatian', weight: 2 },
    { nationality: 'Uzbek', weight: 2 },
    { nationality: 'Spanish', weight: 1 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const SOUTH_KOREA_DATA: CountryData = {
  key: 'southkorea',
  name: 'South Korea',
  nativeNationality: 'South Korean',
  leagues: SOUTH_KOREA_LEAGUES,
  nativeNamePool: {
    firstNames: KOREAN_FIRST_NAMES,
    lastNames: KOREAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(SOUTH_KOREA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: SOUTH_KOREA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: SOUTH_KOREA_NATIONALITIES_BY_TIER,
  secondary: true,
};
