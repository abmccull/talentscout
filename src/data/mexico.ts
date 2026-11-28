/**
 * Static world data for the Mexican football pyramid.
 *
 * All club names are clearly fictional but inspired by Mexican football
 * geography and naming conventions. No real club names are used.
 *
 * Reputation scale: 1–100. First division clubs are 30-65.
 * secondary: true — generates clubs and players but does NOT simulate fixtures.
 */

import type { ClubData, LeagueData, CountryData } from '@/data/types';

// ---------------------------------------------------------------------------
// División Nacional de México (18 clubs, reputation 30-65)
// ---------------------------------------------------------------------------

const FIRST_DIVISION_CLUBS: ClubData[] = [
  {
    id: 'club-azteca-fc',
    name: 'Club del Canal Sur',
    shortName: 'CSU',
    reputation: 65,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 14,
    budget: 40_000_000,
  },
  {
    id: 'club-monterrey-rayados',
    name: 'Deportivo Sierra Regia',
    shortName: 'SIR',
    reputation: 63,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 13,
    budget: 36_000_000,
  },
  {
    id: 'club-guadalajara-flames',
    name: 'Talleres del Valle de Atemajac',
    shortName: 'TVA',
    reputation: 62,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 15,
    budget: 34_000_000,
  },
  {
    id: 'club-cdmx-pumas',
    name: 'Deportivo Pedregal Alto',
    shortName: 'PAL',
    reputation: 60,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 14,
    budget: 30_000_000,
  },
  {
    id: 'club-tigres-del-norte',
    name: 'Unión Cerro de la Loma',
    shortName: 'CLO',
    reputation: 62,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 13,
    budget: 35_000_000,
  },
  {
    id: 'club-santos-laguna-verde',
    name: 'Deportivo Acequia Laguna',
    shortName: 'ALA',
    reputation: 58,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 12,
    budget: 25_000_000,
  },
  {
    id: 'club-toluca-reds',
    name: 'Atlético del Nevado',
    shortName: 'NEN',
    reputation: 56,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 22_000_000,
  },
  {
    id: 'club-pachuca-tuzos',
    name: 'Club de la Plata Alta',
    shortName: 'PLA',
    reputation: 55,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 13,
    budget: 20_000_000,
  },
  {
    id: 'club-cruz-azul-stars',
    name: 'Deportivo Patio Central',
    shortName: 'PCE',
    reputation: 58,
    scoutingPhilosophy: 'winNow',
    youthAcademyRating: 12,
    budget: 24_000_000,
  },
  {
    id: 'club-leon-emeralds',
    name: 'Curtidores del Bajío Alto',
    shortName: 'CBA',
    reputation: 52,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 11,
    budget: 16_000_000,
  },
  {
    id: 'club-atlas-rojinegro',
    name: 'Club Barranca Tapatía',
    shortName: 'BTA',
    reputation: 50,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 11,
    budget: 14_000_000,
  },
  {
    id: 'club-puebla-stripe',
    name: 'Unión de la Ribera Poblana',
    shortName: 'RPO',
    reputation: 48,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 10,
    budget: 12_000_000,
  },
  {
    id: 'club-tijuana-xolos',
    name: 'Atlético de la Mesa Norte',
    shortName: 'MNO',
    reputation: 46,
    scoutingPhilosophy: 'globalRecruiter',
    youthAcademyRating: 9,
    budget: 10_000_000,
  },
  {
    id: 'club-necaxa-lightning',
    name: 'Ferrocarriles del Encino',
    shortName: 'FEN',
    reputation: 44,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 9,
    budget: 9_000_000,
  },
  {
    id: 'club-queretaro-whites',
    name: 'Club Arcos de la Cañada',
    shortName: 'ACA',
    reputation: 40,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 8,
    budget: 7_000_000,
  },
  {
    id: 'club-mazatlan-cannoneers',
    name: 'Deportivo Estero Pacífico',
    shortName: 'EPA',
    reputation: 36,
    scoutingPhilosophy: 'marketSmart',
    youthAcademyRating: 7,
    budget: 5_000_000,
  },
  {
    id: 'club-juarez-bravos',
    name: 'Unión Dunas del Bravo',
    shortName: 'DBR',
    reputation: 33,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 6,
    budget: 4_000_000,
  },
  {
    id: 'club-san-luis-tuneros',
    name: 'Atlético Cantera Potosina',
    shortName: 'CPO',
    reputation: 30,
    scoutingPhilosophy: 'academyFirst',
    youthAcademyRating: 5,
    budget: 3_000_000,
  },
];

// ---------------------------------------------------------------------------
// League definitions
// ---------------------------------------------------------------------------

export const MEXICO_LEAGUES: LeagueData[] = [
  {
    id: 'league-liga-mx',
    name: 'División Nacional de México',
    shortName: 'DNM',
    tier: 1,
    clubs: FIRST_DIVISION_CLUBS,
  },
];

// ---------------------------------------------------------------------------
// Name pools (common Mexican Spanish names)
// ---------------------------------------------------------------------------

export const MEXICAN_FIRST_NAMES: string[] = [
  'Abel', 'Adán', 'Adrián', 'Agustín', 'Alan', 'Alonso', 'Amador', 'Amaro', 'Andrés',
  'Anselmo', 'Armando', 'Arturo', 'Augusto', 'Baltasar', 'Basilio', 'Camilo', 'Cándido',
  'Celso', 'Ciro', 'Damián', 'Darío', 'David', 'Demetrio', 'Domingo', 'Edmundo', 'Emiliano',
  'Emilio', 'Enoc', 'Esteban', 'Eusebio', 'Fabián', 'Fabio', 'Fausto', 'Felipe', 'Fermín',
  'Fidel', 'Francisco', 'Gael', 'Gaspar', 'Gerardo', 'Gilberto', 'Gonzalo', 'Hilario',
  'Ignacio', 'Ismael', 'Isidro', 'Jacinto', 'Joaquín', 'Julián', 'Leonardo', 'Lorenzo',
  'Lucio', 'Matías', 'Mauricio', 'Néstor', 'Nicolás', 'Noel', 'Octavio', 'Patricio', 'Renato',
  'Salvador', 'Silvio', 'Tomás', 'Ulises', 'Valentín', 'Vicente',
];

export const MEXICAN_LAST_NAMES: string[] = [
  'Abascal', 'Aceituno', 'Alarcón', 'Alatorre', 'Alcántar', 'Almendariz', 'Anda', 'Aréchiga',
  'Armenta', 'Arteaga', 'Avelar', 'Bañuelos', 'Barragán', 'Belmonte', 'Briseño', 'Bustamante',
  'Caballero', 'Castañeda', 'Ceballos', 'Cerda', 'Chavarría', 'Cienfuegos', 'Covarrubias',
  'Curiel', 'Dávalos', 'Delgadillo', 'Elizondo', 'Escalante', 'Esquivel', 'Figueroa',
  'Galindo', 'Gallardo', 'Garibay', 'Godínez', 'Granados', 'Gudiño', 'Hinojosa', 'Jáuregui',
  'Ledesma', 'Lezama', 'Lomelí', 'Madrigal', 'Manjarrez', 'Mayorga', 'Meza', 'Mondragón',
  'Murillo', 'Najera', 'Ocampo', 'Olguín', 'Ontiveros', 'Orendáin', 'Palomar', 'Peralta',
  'Peñalosa', 'Portillo', 'Preciado', 'Quezada', 'Rebolledo', 'Sandoval', 'Santibáñez',
  'Sotelo', 'Tejeda', 'Tinoco', 'Ugalde', 'Valadez', 'Villalvazo', 'Zamudio',
];

// ---------------------------------------------------------------------------
// Foreign name pools
// ---------------------------------------------------------------------------

export const MEXICO_FOREIGN_FIRST_NAMES: Record<string, string[]> = {
  Argentine: [
    'Amadeo', 'Augusto', 'Bautista', 'Benicio', 'Damián', 'Ezequiel', 'Facundo', 'Fermín',
    'Isidro', 'Joaquín', 'Lautaro', 'Lisandro', 'Nicanor', 'Octavio', 'Ramiro', 'Simón',
    'Adrián', 'Agustín',
  ],
  Brazilian: [
    'Bento', 'Caetano', 'Cássio', 'Ciro', 'Dário', 'Davi', 'Edson', 'Evaristo', 'Felício',
    'Inácio', 'Lauro', 'Lúcio', 'Mauro', 'Odair', 'Raul', 'Tadeu', 'Afonso', 'Antônio',
  ],
  Colombian: [
    'Camilo', 'Cristian', 'Darío', 'Efraín', 'Elkin', 'Esteban', 'Fabio', 'Fabián', 'Hernán',
    'Ismael', 'Jairo', 'Julián', 'Mateo', 'Néstor', 'Renán', 'Wilson', 'Albeiro', 'Andrés',
  ],
  Uruguayan: [
    'Américo', 'Aníbal', 'Baltasar', 'Bruno', 'Camilo', 'Darío', 'Elías', 'Ernesto', 'Félix',
    'Gastón', 'Ignacio', 'Joaquín', 'Leandro', 'Mauro', 'Ramiro', 'Valentín', 'Adrián',
    'Álvaro',
  ],
  American: [
    'Roman', 'Rowan', 'Santiago', 'Silas', 'Spencer', 'Tobias', 'Victor', 'Wesley', 'Xavier',
    'Adrian', 'Alec', 'Amari', 'Andres', 'Antonio', 'August', 'Avery', 'Barrett', 'Beau',
  ],
  Spanish: [
    'Adrián', 'Alonso', 'Anselmo', 'Benito', 'Borja', 'Camilo', 'Darío', 'Eloy', 'Fabián',
    'Ferran', 'Iñaki', 'Isidro', 'Leandro', 'Mauro', 'Pascual', 'Teo', 'Abel', 'Adán',
  ],
};

export const MEXICO_FOREIGN_LAST_NAMES: Record<string, string[]> = {
  Argentine: [
    'Armentano', 'Avellaneda', 'Bonetto', 'Casal', 'Cattaneo', 'Ferreyra', 'Ledesma',
    'Llorente', 'Luján', 'Mansilla', 'Melgarejo', 'Palavecino', 'Pereyra', 'Porcel',
    'Rivarola', 'Soriano', 'Acosta', 'Aldecoa',
  ],
  Brazilian: [
    'Candeias', 'Fagundes', 'Figueiral', 'Gouveia', 'Lacerda', 'Meireles', 'Monteiro',
    'Peixoto', 'Sampaio', 'Tavares', 'Valverde', 'Vilela', 'Alvarenga', 'Barreto', 'Belmonte',
    'Bragança', 'Caldeira',
  ],
  Colombian: [
    'Benavides', 'Burbano', 'Cárdenas', 'Cifuentes', 'Córdoba', 'Cuéllar', 'Fajardo', 'Forero',
    'Galindo', 'Hurtado', 'Londoño', 'Mina', 'Mosquera', 'Obando', 'Palacios', 'Zuluaga',
    'Angulo', 'Arango',
  ],
  Uruguayan: [
    'Correa', 'Fraga', 'Galván', 'Larrosa', 'Lizaso', 'Mederos', 'Moreira', 'Píriz', 'Abreu',
    'Acuña', 'Albín', 'Barreiro', 'Bonilla', 'Brum', 'Cardozo', 'Casco',
  ],
  American: [
    'Teague', 'Templeton', 'Underhill', 'Whitcomb', 'Winslow', 'Woodfield', 'Aldridge',
    'Alvarado', 'Arnett', 'Atwood', 'Aviles', 'Bannon', 'Barfield', 'Beckner', 'Bellwood',
    'Berryman', 'Blackwell', 'Blevins',
  ],
  Spanish: [
    'Arce', 'Argüello', 'Belmonte', 'Calvillo', 'Cebrián', 'Cervera', 'Escudé', 'Ferrero',
    'Gadea', 'Hontoria', 'Lloret', 'Lozoya', 'Miralles', 'Peral', 'Ribera', 'Urralde',
    'Alberdi', 'Alcántara',
  ],
};

// ---------------------------------------------------------------------------
// Nationality weights per league tier
// ---------------------------------------------------------------------------

export const MEXICO_NATIONALITIES_BY_TIER: Record<
  number,
  { nationality: string; weight: number }[]
> = {
  1: [
    { nationality: 'Mexican', weight: 82 },
    { nationality: 'Argentine', weight: 5 },
    { nationality: 'Brazilian', weight: 4 },
    { nationality: 'Colombian', weight: 3 },
    { nationality: 'Uruguayan', weight: 2 },
    { nationality: 'American', weight: 2 },
    { nationality: 'Spanish', weight: 2 },
  ],
};

// ---------------------------------------------------------------------------
// CountryData export
// ---------------------------------------------------------------------------

export const MEXICO_DATA: CountryData = {
  key: 'mexico',
  name: 'Mexico',
  nativeNationality: 'Mexican',
  leagues: MEXICO_LEAGUES,
  nativeNamePool: {
    firstNames: MEXICAN_FIRST_NAMES,
    lastNames: MEXICAN_LAST_NAMES,
  },
  foreignNamePools: Object.fromEntries(
    Object.entries(MEXICO_FOREIGN_FIRST_NAMES).map(([nat, firsts]) => [
      nat,
      { firstNames: firsts, lastNames: MEXICO_FOREIGN_LAST_NAMES[nat] ?? [] },
    ])
  ),
  nationalitiesByTier: MEXICO_NATIONALITIES_BY_TIER,
  secondary: true,
};
