import type { GroundClimate, GroundDistrict, GroundPalette, LandmarkKind } from "./observationGroundTypes";

/**
 * Fictional public facilities in named scouting districts. A site has a specific skyline,
 * local build materials and climate; these descriptors never change a player's abilities.
 * IDs are persisted. Renaming a ground changes display text only in future bookings.
 */
type DistrictRow = readonly [
  id: string, subRegionName: string, locality: string,
  campus: string, common: string, court: string, hall: string,
  landmarkKind: LandmarkKind, landmark: string, palette: GroundPalette, climate: GroundClimate, latitude: number,
];

const districts: Record<string, DistrictRow[]> = {
  england: [
    ["bow", "London", "Bow", "Towpath Academy", "Lockkeeper's Meadow", "Mill Arch Cage", "Lockhouse Hall", "arches", "Three soot-dark brick railway arches", "brick", "maritime", 51],
    ["peckham", "London", "Peckham", "Rye Gate Academy", "Plane Tree Common", "Laundry Yard Court", "Glass Lantern Hall", "flats", "Stepped balcony blocks behind the laundry wall", "slate", "maritime", 51],
    ["irwell", "North West", "Salford", "Irwell Bend Academy", "Wharf Bank", "Foundry Yard", "Loom Shed Hall", "sheds", "North-light sawtooth mill roof", "brick", "maritime", 53],
    ["tyne", "North East", "Gateshead", "Incline Bank Academy", "Ferry Steps Green", "Slipway Court", "Ferry Hall", "cranes", "Two gantry arms above the river wall", "slate", "maritime", 55],
    ["trent", "Midlands", "Nottingham", "Weir End Academy", "Willow Reach", "Basin Yard", "Towrope Hall", "bridge", "Lattice footbridge across the cut", "brick", "maritime", 53],
    ["solent", "South Coast", "Portsmouth", "Saltern Gate Academy", "Tide Cut Rec", "Dry Dock Square", "Spar Loft Hall", "tower", "White signal tower along the water", "slate", "maritime", 51],
    ["aire", "Yorkshire", "Leeds", "Wool Beck Academy", "Dyeworks Green", "Loom Lane Court", "Spindle Hall", "steps", "Broad mill steps above the banking", "brick", "maritime", 54],
    ["fen", "East Anglia", "Norwich", "Reedbed Academy", "Pump House Field", "Flint Yard", "Osier Hall", "trees", "A windbreak of pollarded willows", "timber", "maritime", 53],
  ],
  brazil: [
    ["mooca", "São Paulo", "Mooca", "Centro da Chaminé", "Campo do Ramal", "Quadra dos Galpões", "Ginásio das Telhas", "sheds", "Long red-brick workshops with a sawtooth roof", "terracotta", "humid", -23],
    ["jardim", "São Paulo", "Jardim São Luís", "Academia da Passarela", "Campo da Colina", "Quadra da Rampa", "Ginásio do Mirante", "steps", "A switchback stair between tiled retaining walls", "teal", "humid", -23],
    ["guanabara", "Rio de Janeiro", "Niterói", "Centro da Enseada", "Campo das Barcas", "Largo da Travessia", "Ginásio do Cais", "ridge", "A low granite ridge beyond the ferry sheds", "ochre", "humid", -23],
    ["minas", "Minas Gerais", "Belo Horizonte", "Academia do Cedro", "Campo do Horizonte", "Pátio da Serra", "Ginásio do Vale", "ridge", "A rust-red cut below a green ridge", "brick", "highland", -20],
    ["guaiba", "Southern", "Porto Alegre", "Núcleo da Várzea", "Campo dos Salgueiros", "Quadra da Ponte", "Ginásio do Arroio", "bridge", "Low river bridge with a blue guardrail", "timber", "humid", -30],
    ["capibaribe", "Northeast", "Recife", "Escola da Maré", "Campo do Mangue", "Pátio das Pontes", "Ginásio da Ilha", "bridge", "Twin spans over a tidal channel", "teal", "monsoon", -8],
    ["para", "North", "Belém", "Centro dos Igarapés", "Campo das Mangueiras", "Quadra do Trapiche", "Ginásio da Chuva", "trees", "Canopies of mature mango trees", "ochre", "monsoon", -1],
  ],
  argentina: [
    ["barracas", "Buenos Aires", "Barracas", "Predio del Riel", "Potrero del Andén", "Patio del Puente", "Galpón del Sur", "arches", "Brick viaduct and old freight platform", "brick", "humid", -35],
    ["parana", "Rosario", "Rosario", "Predio de la Ribera", "Potrero del Sauce", "Patio del Muelle", "Salón del Paraná", "cranes", "Two dock cranes above the riverbank", "slate", "humid", -33],
    ["sierras", "Córdoba", "Córdoba", "Predio de las Sierras", "Parque del Canal", "Patio del Molino", "Salón La Acequia", "ridge", "Layered foothills behind a water channel", "terracotta", "highland", -31],
    ["cuyo", "Mendoza", "Mendoza", "Predio del Álamo", "Campo del Riego", "Patio del Parral", "Salón del Olivo", "trees", "Poplar rows between irrigation channels", "sand", "desert", -33],
    ["plata", "La Plata", "La Plata", "Predio Diagonal", "Potrero del Paseo", "Patio del Tilo", "Salón del Bosque", "pavilion", "An octagonal green park pavilion", "teal", "humid", -35],
    ["tucuman", "Tucumán", "San Miguel de Tucumán", "Predio del Ingenio", "Campo de la Zanja", "Patio del Trapiche", "Salón del Norte", "tower", "A square chimney beyond the back net", "brick", "humid", -27],
  ],
  spain: [
    ["valles", "Catalonia", "Sabadell", "Campus de la Riera", "Camp del Torrent", "Pati del Vapor", "Pavelló de la Volta", "tower", "Round mill chimney and a stepped gable", "brick", "mediterranean", 42],
    ["vallecas", "Madrid", "Vallecas", "Escuela del Alto", "Pradera del Pozo", "Pista del Paso", "Pabellón del Andén", "flats", "Tiered red-brick blocks above the ring road", "terracotta", "continental", 40],
    ["vega", "Andalusia", "Seville", "Escuela de la Acequia", "Campo de la Vega", "Patio del Azahar", "Pabellón del Aljibe", "courtyard", "White arcade enclosing an orange-tree court", "sand", "mediterranean", 37],
    ["nerbioi", "Basque Country", "Bilbao", "Ribera Eskola", "Campas del Meandro", "Patio del Taller", "Salón de la Ría", "cranes", "An old shipyard crane across the estuary", "slate", "maritime", 43],
    ["turia", "Valencia", "Valencia", "Escola del Pont", "Camp de la Séquia", "Pati de la Llum", "Pavelló del Canyar", "bridge", "Pale stone arches at the riverbed", "ochre", "mediterranean", 39],
    ["ria", "Galicia", "Vigo", "Escola da Ría", "Campo do Regato", "Patio da Ribeira", "Pavillón da Laxe", "ridge", "Wooded slopes above the harbour", "slate", "maritime", 42],
  ],
  germany: [
    ["isar", "Bavaria", "Munich", "Isarbogen Nachwuchshof", "Weidenwiese", "Gleishof", "Eichenhalle", "trees", "A row of willows beside the flood bank", "timber", "continental", 48],
    ["ruhr", "North Rhine-Westphalia", "Essen", "Werkplatz Jugendhof", "Haldenwiese", "Zechenhof", "Kranhalle", "tower", "A square winding tower beyond the railings", "slate", "maritime", 51],
    ["elbe", "Saxony", "Dresden", "Elbwiesen Jugendhof", "Fährgarten", "Bogenhof", "Uferhalle", "arches", "Sandstone river arches", "sand", "continental", 51],
    ["fleet", "Hamburg", "Hamburg", "Fleetwiese Campus", "Deichpark", "Speicherhof", "Kanalhalle", "cranes", "Warehouse cranes above a canal cut", "brick", "maritime", 54],
    ["spree", "Berlin", "Berlin", "Spreebogen Jugendplatz", "Auenwiese", "Hinterhof am Gleis", "Lichthalle", "flats", "Four stepped courtyard blocks", "concrete", "continental", 52],
    ["neckar", "Baden-Württemberg", "Stuttgart", "Talwiesen Campus", "Uferfeld", "Kelterhof", "Rebenhalle", "ridge", "Terraced vine-covered slopes", "ochre", "continental", 49],
    ["heide", "Lower Saxony", "Lüneburg", "Heideweg Campus", "Sandwiese", "Ziegelhof", "Salzhalle", "pavilion", "Dark timber depot at the edge of the heath", "timber", "maritime", 53],
  ],
  france: [
    ["marne", "Île-de-France", "Créteil", "Centre du Halage", "Plaine des Saules", "Cour des Écluses", "Halle du Bac", "bridge", "Steel footbridge across a quiet canal", "concrete", "maritime", 49],
    ["calanque", "Provence", "Marseille", "Centre de la Traverse", "Pré du Vallon", "Cour des Cèdres", "Halle du Four", "ridge", "A pale limestone ridge above the rooftops", "ochre", "mediterranean", 43],
    ["rhone", "Rhône-Alpes", "Lyon", "Centre du Confluent", "Plaine des Berges", "Cour du Tissage", "Halle du Quai", "sheds", "A run of narrow workshop roofs", "terracotta", "continental", 46],
    ["rade", "Brittany", "Brest", "Centre du Môle", "Pré des Pins", "Cour de la Cale", "Halle des Voiles", "cranes", "A shipyard boom against the harbour", "slate", "maritime", 48],
    ["ill", "Alsace", "Strasbourg", "Centre des Écluses", "Pré du Ried", "Cour des Tuiles", "Halle du Canal", "trees", "Poplars along the water meadow", "timber", "continental", 49],
    ["garonne", "Midi-Pyrénées", "Toulouse", "Centre de la Digue", "Pré du Méandre", "Cour des Briques", "Halle des Ailes", "arches", "Broad pink-brick arches over the floodplain", "brick", "humid", 44],
  ],
  usa: [
    ["delaware", "East Coast", "Philadelphia", "Foundry Academy", "Creek Bank Field", "Trestle Yard", "Boiler House Hall", "bridge", "Riveted rail bridge above the creek", "brick", "humid", 40],
    ["bay", "West Coast", "Oakland", "Estuary Academy", "Inlet Park", "Slipway Court", "Wharf Shed Hall", "cranes", "Tall booms along the container wharf", "teal", "mediterranean", 38],
    ["lakes", "Midwest", "Chicago", "Canal Bend Academy", "Switchyard Park", "Underpass Court", "Grain Loft Hall", "sheds", "Corrugated grain sheds beyond the fence", "slate", "continental", 42],
    ["gulf", "South", "Houston", "Bayou Gate Academy", "Overflow Park", "Levee Court", "Gulf Wind Hall", "trees", "Cypress canopies at the water's edge", "timber", "humid", 30],
    ["sound", "Pacific NW", "Tacoma", "Sound Reach Academy", "Cedar Bank", "Cable Yard", "Span Hall", "ridge", "Fir-covered slopes above the port", "timber", "maritime", 47],
  ],
  mexico: [
    ["izta", "CDMX", "Iztacalco", "Academia del Canal", "Campo de los Ahuehuetes", "Cancha del Puente", "Salón del Mercado", "bridge", "Concrete pedestrian span over an avenue", "terracotta", "highland", 19],
    ["sierra", "Monterrey", "Monterrey", "Academia del Arroyo", "Campo de la Loma", "Patio de los Hornos", "Salón de la Nave", "ridge", "A sharp-backed mountain ridge", "slate", "desert", 26],
    ["jalisco", "Guadalajara", "Guadalajara", "Academia del Patio", "Campo del Fresno", "Cancha de la Columna", "Nave de los Tejados", "courtyard", "An ochre arcade beside a tiled square", "ochre", "highland", 21],
    ["puebla", "Puebla", "Puebla", "Academia de la Barranca", "Campo del Almendro", "Pista del Azulejo", "Salón de la Cúpula", "tower", "Tiled water tower above the street", "teal", "highland", 19],
    ["frontera", "Tijuana", "Tijuana", "Academia del Cañón", "Campo de la Ladera", "Patio de la Rampa", "Nave del Norte", "steps", "Long stair up the dry hillside", "sand", "mediterranean", 33],
  ],
  canada: [
    ["don", "Ontario", "Toronto", "Valley Crossing Academy", "Alder Reach", "Switchback Court", "Spur Hall", "bridge", "A green steel bridge over the ravine", "brick", "continental", 44],
    ["canal", "Quebec", "Montréal", "Centre des Bassins", "Parc des Érables", "Cour du Fil", "Halle du Canal", "sheds", "Brick towpath warehouses", "brick", "continental", 46],
    ["fraser", "British Columbia", "Vancouver", "Tidal Reach Academy", "Cedar Slough", "Mill Gate Court", "Spar Hall", "ridge", "Mountain silhouettes over cedar roofs", "timber", "maritime", 49],
    ["forks", "Prairies", "Winnipeg", "River Fork Academy", "Poplar Bank", "Elevator Yard", "Crosswind Hall", "tower", "A square prairie grain elevator", "ochre", "continental", 50],
  ],
  nigeria: [
    ["yaba", "Lagos", "Yaba", "Lagoon Walk Academy", "Palm Drain Field", "Railway Yard", "Blue Shutter Hall", "bridge", "A raised concrete rail crossing", "teal", "monsoon", 6],
    ["garki", "Abuja", "Garki", "Granite Rise Academy", "Grove Green", "Slope Court", "Ridge Hall", "ridge", "A rounded granite outcrop", "sand", "savanna", 9],
    ["creek", "South-South", "Port Harcourt", "Creek Gate Academy", "Wetland Field", "Slip Yard", "Long Eaves Hall", "cranes", "A lifting frame by the creek", "slate", "monsoon", 5],
    ["kano", "North", "Kano", "Cistern Academy", "Tamarind Field", "Weavers' Court", "Shade Screen Hall", "courtyard", "A deep shaded ochre courtyard", "ochre", "savanna", 12],
  ],
  ghana: [
    ["lagoon", "Greater Accra", "Tema", "Breakwater Academy", "Salt Pan Field", "Pilot Court", "Harbour Hall", "cranes", "A rust-red hoist across the harbour road", "teal", "savanna", 6],
    ["garden", "Ashanti", "Kumasi", "Silk Cotton Academy", "Garden Bank", "Potters' Court", "Broad Eaves Hall", "trees", "A broad silk-cotton canopy", "terracotta", "monsoon", 7],
    ["tamale", "Northern", "Tamale", "Shea Grove Academy", "Plain Ground", "Station Court", "Crossvent Hall", "louvres", "Louvred roofs around an open yard", "sand", "savanna", 9],
  ],
  ivorycoast: [
    ["ebrie", "Abidjan", "Treichville", "Centre du Bac", "Terrain de la Lagune", "Cour du Ponton", "Halle du Vent", "bridge", "A long bridge deck over the lagoon", "teal", "monsoon", 5],
    ["bouake", "Bouaké", "Bouaké", "Centre des Tisserands", "Terrain du Fromager", "Cour de la Gare", "Halle des Claustras", "sheds", "A shaded line of weaving sheds", "terracotta", "savanna", 8],
    ["man", "Western", "Man", "Centre des Collines", "Terrain du Vallon", "Cour des Cascades", "Halle des Balcons", "ridge", "A round forested hill above the valley", "timber", "monsoon", 7],
  ],
  egypt: [
    ["imbaba", "Cairo", "Imbaba", "Canal Bend Academy", "Palm Bank Field", "Ferry Lane Court", "River Screen Hall", "flats", "Balconies stacked above the embankment", "terracotta", "desert", 30],
    ["harbour", "Alexandria", "Alexandria", "Harbour Gate Academy", "Breakwater Field", "Tram Loop Court", "Salt Wind Hall", "arches", "Stone arches running along the tram line", "sand", "mediterranean", 31],
    ["aswan", "Upper Egypt", "Aswan", "Island Bank Academy", "Ferry Meadow", "Granite Step Court", "Shade Vault Hall", "ridge", "An outcrop of dark granite at the water", "ochre", "desert", 24],
  ],
  southafrica: [
    ["ridge", "Gauteng", "Johannesburg", "Reef Edge Academy", "Reservoir Field", "Mine Step Court", "Highveld Hall", "ridge", "An ochre mine bank beneath the ridge", "brick", "highland", -26],
    ["vlei", "Western Cape", "Cape Town", "Vlei Track Academy", "Reedpan Green", "Signal Yard", "Windward Hall", "ridge", "A long sandstone ridge above the vlei", "slate", "mediterranean", -34],
    ["bluff", "KZN", "Durban", "Lagoon Mouth Academy", "Cane Bank Field", "Bluff Court", "Harbour Breeze Hall", "cranes", "Container booms behind the headland", "teal", "humid", -30],
    ["estuary", "Eastern Cape", "East London", "Estuary Steps Academy", "River Mouth Green", "Boat Yard Court", "Ferry Loft", "bridge", "A low rail bridge across the estuary", "timber", "maritime", -33],
  ],
  senegal: [
    ["falaises", "Dakar", "Dakar", "Centre des Falaises", "Terrain des Dunes", "Cour de la Corniche", "Halle de la Brise", "steps", "A zigzag stair above a sandy cut", "sand", "savanna", 15],
    ["rail", "Thiès", "Thiès", "Centre du Ballast", "Terrain des Rails", "Cour du Dépôt", "Halle des Voies", "sheds", "Low maintenance sheds at the rail junction", "terracotta", "savanna", 15],
    ["fleuve", "Saint-Louis", "Saint-Louis", "Centre du Fleuve", "Terrain de la Digue", "Cour du Bac", "Halle du Pont", "bridge", "Metal spans leading to the river island", "ochre", "savanna", 16],
  ],
  cameroon: [
    ["collines", "Centre", "Yaoundé", "Centre des Crêtes", "Terrain du Vallon", "Cour des Gradins", "Halle des Pentes", "ridge", "Wooded ridges enclosing the valley", "terracotta", "monsoon", 4],
    ["wouri", "Littoral", "Douala", "Centre du Chenal", "Terrain du Quai", "Cour des Entrepôts", "Halle de la Pluie", "cranes", "Dock cranes above corrugated roofs", "teal", "monsoon", 4],
    ["plateau", "West", "Bafoussam", "Centre du Plateau", "Terrain du Bosquet", "Cour de la Terrasse", "Halle du Marché", "steps", "Cultivated terraces above the roadside", "timber", "highland", 5],
  ],
  japan: [
    ["arakawa", "Kanto", "Tokyo", "East Levee Academy", "Reedbank Field", "Viaduct Court", "Embankment Hall", "bridge", "A high steel railway truss above the levee", "concrete", "humid", 36],
    ["yodo", "Kansai", "Osaka", "Canal Gate Academy", "Floodplain Green", "Foundry Alley", "Mill Roof Hall", "sheds", "A long row of riverside workshops", "teal", "humid", 35],
    ["chubu", "Chubu", "Nagoya", "Kiln Road Academy", "Clay Pit Park", "Kiln Yard", "Potters' Hall", "tower", "A narrow brick kiln chimney", "brick", "humid", 35],
    ["kyushu", "Kyushu", "Fukuoka", "Tideway Academy", "Inlet Field", "Ferry Court", "Breakwater Hall", "cranes", "Two dockyard cranes across the inlet", "teal", "humid", 34],
    ["ishikari", "Hokkaido", "Sapporo", "Birch Belt Academy", "Snow Fence Green", "Depot Court", "Timber Span Hall", "trees", "A birch windbreak above the drift fence", "timber", "continental", 43],
  ],
  southkorea: [
    ["han", "Seoul", "Seoul", "River Terrace Academy", "Willow Levee", "Pier Court", "Span Hall", "bridge", "Broad concrete piers along the floodplain", "concrete", "continental", 38],
    ["suwon", "Gyeonggi", "Suwon", "Reservoir Academy", "Reedbank Park", "Brick Kiln Court", "Gatehouse Hall", "courtyard", "A tiled gateway in a low brick wall", "brick", "continental", 37],
    ["busan", "Gyeongsang", "Busan", "Harbour Stair Academy", "Hillfoot Ground", "Switchback Court", "Quayside Hall", "steps", "Painted stairs between hillside houses", "teal", "humid", 35],
    ["jeonju", "Jeolla", "Jeonju", "Plain Gate Academy", "Streamside Green", "Tile Yard", "Market Hall", "pavilion", "A low tiled pavilion by the stream", "timber", "humid", 36],
  ],
  saudiarabia: [
    ["wadi", "Riyadh", "Riyadh", "Wadi Gate Academy", "Date Grove Field", "Shade Wall Court", "Screen House Hall", "courtyard", "Perforated masonry around a sunken court", "sand", "desert", 25],
    ["coral", "Jeddah", "Jeddah", "Coral Edge Academy", "Sea Breeze Field", "Jetty Court", "Shutter Hall", "louvres", "Shaded timber screens above a coastal lane", "teal", "desert", 22],
    ["khobar", "Eastern", "Al Khobar", "Bay Edge Academy", "Palm Reach", "Corniche Court", "Pier Hall", "cranes", "A long pier with a single hoist", "slate", "desert", 26],
    ["hills", "Mecca", "Mecca", "Hillside Gate Academy", "Valley Floor", "Terrace Court", "Shade Roof Hall", "ridge", "Bare rock above stepped retaining walls", "ochre", "desert", 21],
  ],
  china: [
    ["canal", "Beijing", "Beijing", "Canal Gate Academy", "Poplar Green", "Kiln Yard Court", "Brick Span Hall", "tower", "A brick cooling tower beyond the poplars", "brick", "continental", 40],
    ["yangpu", "Shanghai", "Yangpu", "Wharf Gate Academy", "Slipway Park", "Gantries Court", "Foundry Hall", "cranes", "Retired gantries beside the river", "slate", "humid", 31],
    ["pearl", "Guangdong", "Guangzhou", "Creek Mouth Academy", "Banyan Bank", "Water Alley Court", "Lantern Hall", "trees", "A spreading banyan beside the water channel", "teal", "monsoon", 23],
    ["shandong", "Shandong", "Jinan", "Spring Gate Academy", "Poolside Field", "Stone Yard", "Spring Hall", "bridge", "A low stone bridge above a spring pool", "sand", "continental", 37],
  ],
  australia: [
    ["parra", "NSW", "Parramatta", "River Gum Academy", "Ferry Reach", "Viaduct Court", "Wharf Hall", "trees", "River gums above the sandstone bank", "timber", "humid", -34],
    ["yarra", "Victoria", "Melbourne", "Mill Bend Academy", "Bluestone Reserve", "Loom Yard", "Goods Shed Hall", "sheds", "Blue-grey sheds beside a freight spur", "slate", "maritime", -38],
    ["brisbane", "Queensland", "Brisbane", "Creek Mouth Academy", "Fig Tree Flats", "Pylon Court", "River Breeze Hall", "bridge", "A timber pedestrian bridge above the creek", "teal", "humid", -27],
    ["swan", "Western Australia", "Perth", "Swan Reach Academy", "Paperbark Reserve", "Rail Spur Court", "Jarrah Hall", "trees", "Pale paperbark trunks by the lagoon", "sand", "mediterranean", -32],
  ],
  newzealand: [
    ["tamaki", "Auckland", "Auckland", "Estuary Bend Academy", "Tidal Bank Reserve", "Ferry Landing Court", "Slipway Hall", "ridge", "A grassy volcanic cone beyond the estuary", "teal", "maritime", -37],
    ["tearo", "Wellington", "Wellington", "Basin Edge Academy", "Windward Reserve", "Cable Yard Court", "Harbour Loft", "steps", "A hillside stair climbing above the roofs", "slate", "maritime", -41],
    ["avon", "Canterbury", "Christchurch", "River Flat Academy", "Shelterbelt Reserve", "Stone Yard Court", "Gable Hall", "trees", "A straight shelterbelt of tall poplars", "timber", "maritime", -44],
  ],
};

export function getGroundDistricts(country: string): GroundDistrict[] {
  return (districts[country] ?? []).map(([
    id, subRegionName, locality, campus, common, court, hall, landmarkKind, landmark, palette, climate, latitude,
  ]) => ({ id, country, subRegionName, locality, campus, common, court, hall, landmarkKind, landmark, palette, climate, latitude }));
}
