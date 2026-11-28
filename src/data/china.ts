/**
 * Static world data for the Chinese football pyramid.
 *
 * All club names are clearly fictional but inspired by Chinese football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 20-45.
 * Secondary country: generates clubs and players but does NOT simulate
 * fixtures or offer career positions.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// Chinese National Division (12 clubs, reputation 20-45)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-shanghai-port-fc',
    name: 'Shanghai Tidegate',
    shortName: 'SHT',
    reputation: 45,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 11,
    budget: 20_000_000,
  },
  {
    id: 'club-beijing-guoan',
    name: 'Beijing Western Hills',
    shortName: 'BWH',
    reputation: 43,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 11,
    budget: 18_000_000,
  },
  {
    id: 'club-guangzhou-fc',
    name: 'Pearl River Terraces',
    shortName: 'PRT',
    reputation: 40,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 10,
    budget: 15_000_000,
  },
  {
    id: 'club-shandong-taishan',
    name: 'Jinan Spring City',
    shortName: 'JSC',
    reputation: 38,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 9,
    budget: 12_000_000,
  },
  {
    id: 'club-wuhan-three-towns',
    name: 'Wuhan Riverbend',
    shortName: 'WRI',
    reputation: 36,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 10_000_000,
  },
  {
    id: 'club-chengdu-rongcheng',
    name: 'Chengdu Bamboo Grove',
    shortName: 'CBG',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 8_000_000,
  },
  {
    id: 'club-zhejiang-fc',
    name: 'Qiantang Tides',
    shortName: 'QTI',
    reputation: 31,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 7_000_000,
  },
  {
    id: 'club-changchun-yatai',
    name: 'Changchun Birch Grove',
    shortName: 'CBGR',
    reputation: 28,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 7,
    budget: 6_000_000,
  },
  {
    id: 'club-tianjin-jinmen-tiger',
    name: 'Haihe Quays',
    shortName: 'HQU',
    reputation: 26,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 6,
    budget: 5_000_000,
  },
  {
    id: 'club-dalian-pro-fc',
    name: 'Dalian Stone Pier',
    shortName: 'DSP',
    reputation: 24,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 4_000_000,
  },
  {
    id: 'club-shenzhen-fc',
    name: 'Shenzhen Mangrove',
    shortName: 'SMA',
    reputation: 22,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 5,
    budget: 3_500_000,
  },
  {
    id: 'club-henan-songshan',
    name: 'Luoyang River Gate',
    shortName: 'LRG',
    reputation: 20,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 3_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const CHINA_LEAGUES: LeagueData[] = [
  {
    id: 'league-csl',
    name: 'Chinese National Division',
    shortName: 'CND',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools
// ---------------------------------------------------------------------------

export const CHINESE_FIRST_NAMES: string[] = [
  'An', 'Chenrui', 'Chenyuan', 'Chenglin', 'Chengyu', 'Chihang', 'Chongwen', 'Chunbo',
  'Chunlei', 'Dawei', 'Dinghao', 'Donglin', 'Feiyu', 'Guangwen', 'Guoliang', 'Haisheng',
  'Haoran', 'Haotian', 'Hongtao', 'Hongwen', 'Huaiyuan', 'Huiming', 'Jianchen', 'Jianhong',
  'Jianyu', 'Jinghao', 'Junbo', 'Junhao', 'Junwen', 'Kaichen', 'Kecheng', 'Liangyu', 'Linfeng',
  'Mingchen', 'Mingwei', 'Ningyuan', 'Peilin', 'Qichen', 'Qinghe', 'Qiming', 'Ruilin',
  'Ruiwen', 'Shaohua', 'Shunwen', 'Tianchen', 'Wenkai', 'Wenlin', 'Xinhe', 'Xingyuan',
  'Yichen', 'Yiming', 'Yonglin', 'Yuanhang', 'Yucheng', 'Yulin', 'Zexin', 'Zhihao', 'Zhiyuan',
];

export const CHINESE_LAST_NAMES: string[] = [
  'Ai', 'An', 'Bai', 'Bao', 'Bi', 'Bian', 'Cai', 'Cen', 'Chang', 'Chai', 'Chen', 'Cheng',
  'Chi', 'Cong', 'Cui', 'Dai', 'Deng', 'Ding', 'Dong', 'Du', 'Duan', 'Fan', 'Fang', 'Fei',
  'Feng', 'Gan', 'Gao', 'Ge', 'Gong', 'Gu', 'Guan', 'Gui', 'Guo', 'Hao', 'He', 'Hong', 'Hou',
  'Hu', 'Huang', 'Jiang', 'Jiao', 'Jin', 'Ke', 'Kong', 'Lan', 'Lei', 'Lian', 'Liao', 'Liu',
  'Lu', 'Meng', 'Miao', 'Ni', 'Ning', 'Pan', 'Peng', 'Qian', 'Qin', 'Qiu', 'Shao', 'Shi',
  'Song', 'Su', 'Tang', 'Tian', 'Wan', 'Wei', 'Wu', 'Xiang', 'Xie', 'Xiong', 'Xu', 'Yan',
  'Yao', 'Yin', 'Yu', 'Yuan', 'Zeng', 'Zhang', 'Zhao', 'Zhong', 'Zhou', 'Zhu',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const CHINA_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  'South Korean': [
    'Ha-jin', 'Han-gyeol', 'Han-sol', 'Hee-chan', 'Hyeon-bin', 'Hyeon-gil', 'Hyun-gyu',
    'I-han', 'Jae-bin', 'Jae-hun', 'Jae-yul', 'Ji-an', 'Ji-bin', 'Ji-hwan', 'Jin-gyeom',
    'Jin-uk', 'Jun-bin', 'Jun-gyeom',
  ],
  Brazilian: [
    'Caetano', 'Cássio', 'Ciro', 'Dário', 'Davi', 'Edson', 'Evaristo', 'Felício', 'Inácio',
    'Lauro', 'Lúcio', 'Mauro', 'Odair', 'Raul', 'Tadeu', 'Afonso', 'Antônio', 'Bento',
  ],
  Japanese: [
    'Kaname', 'Kazuhisa', 'Kazuma', 'Kazuto', 'Keigo', 'Kensaku', 'Kiyoharu', 'Kosei',
    'Kotaro', 'Masaharu', 'Masanao', 'Minori', 'Mizuki', 'Naofumi', 'Naomichi', 'Natsuki',
    'Norihisa', 'Reito',
  ],
  Serbian: [
    'Dušan', 'Filip', 'Ivan', 'Lazar', 'Marko', 'Milan', 'Miloje', 'Nenad', 'Pavle', 'Petar',
    'Radomir', 'Stevan', 'Uroš', 'Veljko', 'Žarko', 'Bogdan', 'Boris', 'Danilo',
  ],
  Australian: [
    'Drew', 'Duncan', 'Dylan', 'Ellis', 'Ethan', 'Finn', 'Flynn', 'Francis', 'Fraser',
    'Gareth', 'Hamish', 'Heath', 'Hayden', 'Hugh', 'Isaac', 'Jasper', 'Jesse', 'Jonah',
  ],
};

export const CHINA_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  'South Korean': [
    'Gong', 'Gu', 'Gwak', 'Gwon', 'Ha', 'Hahm', 'Han', 'Heo', 'Hong', 'Hyeon', 'Im', 'In',
    'Jang', 'Je', 'Jeon', 'Jeong', 'Ji', 'Jin',
  ],
  Brazilian: [
    'Caldeira', 'Candeias', 'Fagundes', 'Figueiral', 'Gouveia', 'Lacerda', 'Meireles',
    'Monteiro', 'Peixoto', 'Sampaio', 'Tavares', 'Valverde', 'Vilela', 'Alvarenga', 'Barreto',
    'Belmonte', 'Bragança',
  ],
  Japanese: [
    'Ichikawa', 'Igarashi', 'Ikenaga', 'Imagawa', 'Inamori', 'Ishibashi', 'Isogai', 'Iwakiri',
    'Kageura', 'Kamei', 'Kawanishi', 'Kijima', 'Kitabayashi', 'Komatsu', 'Konishi', 'Kurimoto',
    'Makino', 'Maruta',
  ],
  Serbian: [
    'Grbić', 'Ilić', 'Jeličić', 'Marković', 'Mihaljević', 'Obradović', 'Petrić', 'Radojević',
    'Slavnić', 'Trbić', 'Vasić', 'Bošković', 'Čolić', 'Dabić', 'Đurišić', 'Gajić',
  ],
  Australian: [
    'Ellard', 'Fairbrother', 'Fenwick', 'Fenton', 'Gellibrand', 'Gresham', 'Hadlow', 'Harlowe',
    'Heathcote', 'Hemmings', 'Hensleigh', 'Kerford', 'Kilminster', 'Kingswell', 'Kinnard',
    'Langford', 'Loxley', 'Merricks',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const CHINA_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Chinese', weight: 88 },
    { nationality: 'South Korean', weight: 3 },
    { nationality: 'Brazilian', weight: 3 },
    { nationality: 'Japanese', weight: 2 },
    { nationality: 'Serbian', weight: 2 },
    { nationality: 'Australian', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const CHINA_DATA: CountryData = {
  key: 'china',
  name: 'China',
  nativeNationality: 'Chinese',
  leagues: CHINA_LEAGUES,
  nativeNamePool: {
    firstNames: CHINESE_FIRST_NAMES,
    lastNames: CHINESE_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(CHINA_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: CHINA_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: CHINA_NATIONALITIES_BY_TIER,
  secondary: true,
};
