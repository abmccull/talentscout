import type { NamePool } from "@/data/types";

/** Domestic and expatriate players draw from the same regional spelling conventions. */
export const REGIONAL_NAME_POOLS = {
  English: {
    firstNames: [
      'Alfie', 'Reuben', 'Oliver', 'Ellis', 'Nathaniel', 'Toby', 'Luca', 'Ethan',
      'Rory', 'George', 'Henry', 'Leo', 'Samuel', 'Caleb', 'Lewis', 'Elliot',
      'Dominic', 'Rowan', 'Joseph', 'James', 'Jayden', 'Isaac', 'Wesley', 'Miles',
      'Aaron', 'Noah', 'Flynn', 'Benjamin', 'Cameron', 'Oscar', 'Finlay', 'Owen',
      'Chester', 'Reece', 'Sebastian', 'Fraser', 'Felix', 'Max', 'Aidan', 'Dylan',
      'Jasper', 'Callan', 'Leon', 'Evan', 'Archie', 'Theo', 'Kieran', 'Joel',
      'Jude', 'Callum', 'Marcus', 'Adam', 'Dexter', 'Ben', 'Thomas', 'Adrian',
      'Daniel', 'Jordan', 'Luke', 'Mason', 'Hugo', 'Louis', 'Francis', 'Kit',
      'Niall', 'Harvey', 'Tristan', 'Bailey',
    ],
    lastNames: [
      'Ashcroft', 'Bellamy', 'Fenwick', 'Hartnell', 'Peverell', 'Ellwood', 'Bramwell', 'Tansley',
      'Penfold', 'Stretton', 'Holgate', 'Darnell', 'Bedwell', 'Lowther', 'Appleyard', 'Ransome',
      'Kilner', 'Elsworth', 'Harcourt', 'Wilmot', 'Quinton', 'Trevitt', 'Pickering', 'Tindall',
      'Burrell', 'Naylor', 'Fairclough', 'Hesketh', 'Fawcett', 'Kersley', 'Bramley', 'Dinsdale',
      'Orme', 'Walden', 'Garside', 'Hawtrey', 'Whitlock', 'Tewkesby', 'Fenner', 'Blackett',
      'Loxley', 'Pilbeam', 'Elphick', 'Mayhew', 'Hardwick', 'Sedgwick', 'Fosbrook', 'Bristow',
      'Cresswell', 'Wetherill', 'Hatherley', 'Ludlow', 'Gilding', 'Ainsley', 'Bramham', 'Eversley',
      'Trewhella', 'Huxley', 'Henslow', 'Winslade', 'Elderton', 'Gooden', 'Taverner', 'Withers',
      'Steadman', 'Pendlebury', 'Birrell', 'Copland', 'Grosvenor', 'Melling', 'Corbett', 'Gowing',
      'Mantell', 'Merrick', 'Laverack', 'Sawtell', 'Kelbrook', 'Dewhurst', 'Holroyd', 'Ashby',
      'Kenward', 'Standish', 'Pelham', 'Merefield', 'Catterall', 'Thaxter',
    ],
  },
  Spanish: {
    firstNames: [
      'Adrián', 'Bruno', 'Carlos', 'Diego', 'Eneko', 'Ferran', 'Gonzalo', 'Héctor',
      'Iván', 'Jaime', 'Koldo', 'Leandro', 'Miquel', 'Nicolás', 'Oriol', 'Pau',
      'Quim', 'Ramón', 'Saúl', 'Teo', 'Unai', 'Víctor', 'Xabier', 'Yago',
      'Aitor', 'Borja', 'César', 'Damián', 'Eloy', 'Fabián', 'Gael', 'Hernán',
      'Isidro', 'Jon', 'Llorenç', 'Martí', 'Noel', 'Óscar', 'Pere', 'Rubén',
      'Santiago', 'Tomàs', 'Valentín', 'Xoan', 'Yeray', 'Abel', 'Blai', 'Celso',
      'Darío', 'Enric', 'Félix', 'Gorka', 'Ismael', 'Joan', 'Manel', 'Néstor',
      'Pelai', 'Raimon', 'Salvador', 'Isidre',
    ],
    lastNames: [
      'Almendral', 'Benavente', 'Cabañero', 'Delcampo', 'Etxalar', 'Ferrandis', 'Galiano', 'Hinojal',
      'Izurieta', 'Juncosa', 'Larraz', 'Montalbà', 'Nogueira', 'Olmedo', 'Peral', 'Quesada',
      'Renedo', 'Salcedo', 'Tormo', 'Urriza', 'Valdeolmos', 'Zabalegui', 'Agulló', 'Barrena',
      'Castrillón', 'Dalmau', 'Escudero', 'Fombona', 'Garabito', 'Hermosilla', 'Iriberri', 'Labrada',
      'Miravalls', 'Nogales', 'Orive', 'Portell', 'Ribadulla', 'Sarrià', 'Tejada', 'Usategi',
      'Valldeperas', 'Zubialde', 'Amieva', 'Belmonte', 'Cendoya', 'Estellés', 'Feliu', 'Galisteo',
      'Herranz', 'Llobera', 'Moneo', 'Pereiro', 'Redondo', 'Segarra', 'Torralva', 'Villabruna',
      'Urquijo', 'Casanovas', 'Larumbe',
    ],
  },
  French: {
    firstNames: [
      'Adrien', 'Basile', 'Clément', 'Damien', 'Estève', 'Fabien', 'Gaël', 'Henri',
      'Idriss', 'Jules', 'Kaïs', 'Loïc', 'Maël', 'Noé', 'Olivier', 'Paul',
      'Quentin', 'Rémi', 'Simon', 'Théo', 'Ulysse', 'Victor', 'Xavier', 'Yanis',
      'Zacharie', 'Abel', 'Bilel', 'Corentin', 'Dorian', 'Élie', 'Félix', 'Gabin',
      'Hadrien', 'Ilan', 'Joachim', 'Léandre', 'Malo', 'Nadir', 'Oumar', 'Pierre',
      'Sacha', 'Timothée', 'Valentin', 'Younès', 'Aurélien', 'Étienne', 'Mathis', 'Florent',
      'Firmin', 'Maxence', 'Amaury', 'Tanguy', 'Émile', 'Nassim', 'Ismaël', 'Léon',
      'Côme', 'Sébastien',
    ],
    lastNames: [
      'Aubeterre', 'Bouchereau', 'Cazeneuve', 'Delmas', 'Estival', 'Faverol', 'Giraudet', 'Hérault',
      'Imbert', 'Jaunet', 'Kermeur', 'Lachaume', 'Marchand', 'Nivelle', 'Ormeaux', 'Pélissier',
      'Quéméret', 'Rousselin', 'Séguret', 'Thibaudeau', 'Vauclair', 'Yverneau', 'Arnal', 'Benamar',
      'Cormier', 'Daubigny', 'Évrard', 'Fromentin', 'Gendron', 'Helbert', 'Kermabon', 'Levasseur',
      'Montel', 'Noguès', 'Ollivier', 'Pellerin', 'Ribereau', 'Sablier', 'Trémolière', 'Vallier',
      'Aubinel', 'Benali', 'Chazal', 'Duthoit', 'Émeriau', 'Favreau', 'Gorce', 'Hénaff',
      'Jousset', 'Kerloc', 'Lestang', 'Maury', 'Norais', 'Pivert', 'Ravelin', 'Salvat',
      'Teillier', 'Veyrac',
    ],
  },
  German: {
    firstNames: [
      'Anton', 'Bastian', 'Clemens', 'David', 'Emil', 'Falk', 'Georg', 'Hannes',
      'Ivo', 'Jakob', 'Kilian', 'Lennard', 'Moritz', 'Nils', 'Oskar', 'Philipp',
      'Quentin', 'Ruben', 'Silas', 'Tammo', 'Viktor', 'Wilhelm', 'Xaver', 'Yannick',
      'Adrian', 'Benedikt', 'Christian', 'Dominik', 'Elias', 'Fabian', 'Gustav', 'Henning',
      'Isak', 'Jannik', 'Kaspar', 'Linus', 'Mattis', 'Niklas', 'Ole', 'Piet',
      'Rasmus', 'Sebastian', 'Tobias', 'Vincent', 'Wenzel', 'Arne', 'Benno', 'Enno',
      'Frederik', 'Gereon', 'Hanno', 'Leif', 'Malte', 'Noah', 'Simon', 'Tilman',
      'Valentin', 'Yorick',
    ],
    lastNames: [
      'Auenbach', 'Birkholz', 'Dornheim', 'Eichenauer', 'Falkenberg', 'Gründel', 'Hainbach', 'Igelmann',
      'Jochheim', 'Kappelmann', 'Lindacker', 'Moosner', 'Nordhoff', 'Oltmanns', 'Pappelau', 'Quellhorst',
      'Rauhbach', 'Steinheuer', 'Tannert', 'Ufermann', 'Vogelsang', 'Weidenbach', 'Zehnder', 'Ahlers',
      'Breitenau', 'Döring', 'Ebbing', 'Felsenau', 'Gantert', 'Hagedorn', 'Ilgen', 'Jürgensen',
      'Kuhlmann', 'Lichtenauer', 'Maschke', 'Nesselmann', 'Odenkirch', 'Pfaffinger', 'Reinke', 'Sandhoff',
      'Tiedemann', 'Vollmar', 'Wimmer', 'Zanderling', 'Auerbach', 'Böttcher', 'Degenhardt', 'Eilers',
      'Finkenau', 'Grünewald', 'Harder', 'Karstensen', 'Lindemann', 'Mattner', 'Riedinger', 'Sommerfeld',
      'Thalmann', 'Werthner',
    ],
  },
  Brazilian: {
    firstNames: [
      'Adriano', 'Bento', 'Caetano', 'Dênis', 'Estevão', 'Fabrício', 'Gustavo', 'Heitor',
      'Ítalo', 'Joaquim', 'Leandro', 'Murilo', 'Natanael', 'Otávio', 'Paulo', 'Raul',
      'Saulo', 'Teodoro', 'Ubiratan', 'Vicente', 'Wagner', 'Yuri', 'Abel', 'Breno',
      'Cássio', 'Dário', 'Elias', 'Flávio', 'Geraldo', 'Humberto', 'Inácio', 'Joel',
      'Leonardo', 'Marcelo', 'Nelson', 'Orlando', 'Pedro', 'Renato', 'Samuel', 'Tales',
      'Valter', 'Wilson', 'Alan', 'Bernardo', 'Celso', 'Daniel', 'Enrico', 'Fábio',
      'Gabriel', 'Hugo', 'Josué', 'Luan', 'Miguel', 'Nélio', 'Rafael', 'Silvano',
      'Ulisses', 'Vítor',
    ],
    lastNames: [
      'Amaral', 'Bandeira', 'Candeias', 'Dourado', 'Esteves', 'Figueiral', 'Gouveia', 'Henriques',
      'Junqueira', 'Laranjeira', 'Macieira', 'Nogueiral', 'Paes', 'Quadros', 'Ribeiro', 'Saldanha',
      'Tavares', 'Valença', 'Xavier', 'Abreu', 'Batista', 'Cabral', 'Dantas', 'Espinheira',
      'Fialho', 'Gama', 'Horta', 'Jardim', 'Lacerda', 'Meireles', 'Noronha', 'Pacheco',
      'Rangel', 'Seabra', 'Teixeira', 'Valadão', 'Abranches', 'Barroso', 'Coelho', 'Damasceno',
      'Escudeiro', 'Ferreira', 'Guimarães', 'Lins', 'Mendonça', 'Novaes', 'Oliveira', 'Peixoto',
      'Queirós', 'Rebelo', 'Siqueira', 'Trindade', 'Vasconcelos', 'Alvarenga', 'Belmonte', 'Cordeiro',
      'Fontoura', 'Marçal', 'Sampaio',
    ],
  },
  Argentine: {
    firstNames: [
      'Agustín', 'Bautista', 'Camilo', 'Dante', 'Emilio', 'Federico', 'Gaspar', 'Hernán',
      'Ignacio', 'Jerónimo', 'Lautaro', 'Manuel', 'Nazareno', 'Octavio', 'Patricio', 'Ramiro',
      'Simón', 'Tobías', 'Ulises', 'Valentín', 'Abel', 'Benjamín', 'Ciro', 'Darío',
      'Eliseo', 'Francisco', 'Genaro', 'Horacio', 'Ismael', 'Julián', 'Leandro', 'Mateo',
      'Nicolás', 'Omar', 'Pablo', 'Rafael', 'Salvador', 'Tomás', 'Vicente', 'Álvaro',
      'Bernardo', 'Claudio', 'Damián', 'Esteban', 'Fabián', 'Guillermo', 'Hugo', 'Javier',
      'Lisandro', 'Mariano', 'Nahuel', 'Pedro', 'Ruy', 'Saúl', 'Teodoro', 'Yago',
      'Lorenzo',
    ],
    lastNames: [
      'Acosta', 'Bejarano', 'Carballo', 'Delvalle', 'Escalada', 'Funes', 'Gadea', 'Hurtado',
      'Insaurralde', 'Juárez', 'Lencina', 'Mansilla', 'Noceti', 'Olivares', 'Ponce', 'Quinteros',
      'Roldán', 'Segovia', 'Taborda', 'Urrutia', 'Varela', 'Yábar', 'Zárate', 'Albarracín',
      'Berrondo', 'Cabrera', 'Donati', 'Enríquez', 'Ferrero', 'Gallardo', 'Hinojosa', 'Ibarra',
      'Larralde', 'Mainardi', 'Novillo', 'Ormaechea', 'Pizarro', 'Robledo', 'Santillán', 'Tissera',
      'Vignolo', 'Acedo', 'Brizuela', 'Ceballos', 'Decoud', 'Etcheverry', 'Ferreyra', 'Giraldi',
      'Iturriaga', 'Luján', 'Maidana', 'Ocampo', 'Peralta', 'Quiroga', 'Rosales', 'Soria',
      'Tapalqué', 'Videla', 'Zabaleta',
    ],
  },
  Irish: {
    firstNames: [
      'Cillian', 'Fintan', 'Eoghan', 'Diarmuid', 'Odhrán', 'Conall', 'Darragh', 'Lorcan',
      'Fionn', 'Ciarán', 'Tadhg', 'Niall', 'Eamon', 'Cathal', 'Senan', 'Cormac',
      'Ronan', 'Oisín', 'Malachy', 'Ruairí', 'Donal', 'Kealan', 'Ailbe', 'Brendan',
      'Colm',
    ],
    lastNames: [
      'Beirne', 'Branigan', 'Broderick', 'Byrne', 'Callaghan', 'Clancy', 'Connery', 'Curley',
      'Delaney', 'Driscoll', 'Dwyer', 'Enright', 'Fagan', 'Flannery', 'Galvin', 'Gorman',
      'Hanrahan', 'Hegarty', 'Kearney', 'Keating', 'Kilbride', 'Langan', 'Lynch', 'Murtagh',
      'Nealon', 'Ringwood',
    ],
  },
  Scottish: {
    firstNames: [
      'Alasdair', 'Brodie', 'Calum', 'Douglas', 'Euan', 'Fergus', 'Finlay', 'Fraser',
      'Graeme', 'Hamish', 'Innes', 'Kerr', 'Lachlan', 'Lewis', 'Murray', 'Nairn',
      'Ross', 'Ruairidh', 'Sandy', 'Tavish', 'Iain', 'Duncan', 'Gregor', 'Blair',
    ],
    lastNames: [
      'Aitken', 'Balnaves', 'Barrie', 'Blyth', 'Brash', 'Carstairs', 'Cleland', 'Dalgleish',
      'Dunlop', 'Easson', 'Ferrier', 'Gowrie', 'Haldane', 'Kellas', 'Kilpatrick', 'Lamond',
      'MacInnes', 'Meldrum', 'Nairne', 'Ogilvy', 'Ramsay', 'Rattray', 'Sempill', 'Stirrat',
      'Urquhart', 'Wishart',
    ],
  },
  Portuguese: {
    firstNames: [
      'Afonso', 'Baltasar', 'Caetano', 'Duarte', 'Elias', 'Filipe', 'Gaspar', 'Henrique',
      'Inácio', 'Jacinto', 'Leandro', 'Martim', 'Nuno', 'Osvaldo', 'Paulo', 'Rafael',
      'Simão', 'Telmo', 'Vasco', 'Xavier', 'Artur', 'Diogo', 'Estêvão', 'Gonçalo',
      'Ivo', 'Lourenço',
    ],
    lastNames: [
      'Amado', 'Avelar', 'Barreira', 'Bessa', 'Cabrita', 'Caeiro', 'Carvalhal', 'Coutada',
      'Enes', 'Faria', 'Freixo', 'Gouveia', 'Landim', 'Loureiro', 'Madureira', 'Matoso',
      'Mesquita', 'Nogueira', 'Pimentel', 'Quelhas', 'Resende', 'Serpa', 'Taborda', 'Valinho',
      'Veiga', 'Vilela',
    ],
  },
  Nigerian: {
    firstNames: [
      'Adebayo', 'Adeola', 'Afam', 'Anietie', 'Bashiru', 'Chibueze', 'Chinedu', 'Chuks',
      'Damilola', 'Ebuka', 'Emeka', 'Femi', 'Gbolahan', 'Ibrahim', 'Ifeanyi', 'Isah',
      'Kelechi', 'Kunle', 'Musa', 'Nkem', 'Obinna', 'Oladipo', 'Segun', 'Timi',
      'Uche', 'Yusuf',
    ],
    lastNames: [
      'Adebisi', 'Adesanya', 'Afolayan', 'Ajiboye', 'Akintola', 'Asagba', 'Balewa', 'Bello',
      'Chime', 'Danladi', 'Ekwueme', 'Essien', 'Etim', 'Gambo', 'Ibekwe', 'Ibrahim',
      'Madaki', 'Nwafor', 'Nwankwo', 'Nwokolo', 'Obioma', 'Ogunleye', 'Okafor', 'Okeke',
      'Okorie', 'Onwudiwe',
    ],
  },
  Austrian: {
    firstNames: [
      'Albert', 'Alois', 'Armin', 'Benedikt', 'Bernhard', 'David', 'Elias', 'Emil',
      'Fabian', 'Felix', 'Florian', 'Franz', 'Georg', 'Hannes', 'Jakob', 'Johannes',
      'Julian', 'Kilian', 'Lorenz', 'Lukas', 'Matthias', 'Nico', 'Paul', 'Rupert',
      'Simon', 'Valentin',
    ],
    lastNames: [
      'Aichbauer', 'Altenberger', 'Bichler', 'Brunner', 'Dorninger', 'Ebner', 'Erlacher', 'Fichtner',
      'Gassner', 'Gruber', 'Haidacher', 'Goldberger', 'Kalcher', 'Leitner', 'Mairhofer', 'Mayrhofer',
      'Pichler', 'Riedler', 'Schober', 'Steindl', 'Thanhofer', 'Wiesinger', 'Wimmer', 'Zeller',
    ],
  },
  Dutch: {
    firstNames: [
      'Arjen', 'Bas', 'Bram', 'Casper', 'Daan', 'Eelco', 'Floris', 'Gijs',
      'Harm', 'Ivo', 'Jelle', 'Joost', 'Kees', 'Koen', 'Laurens', 'Mees',
      'Noud', 'Pepijn', 'Rein', 'Sander', 'Teun', 'Thijs', 'Wessel', 'Willem',
    ],
    lastNames: [
      'Akkerman', 'Bakkum', 'Beekman', 'Boekhout', 'Boskamp', 'Dekkers', 'Eikenboom', 'Elzinga',
      'Goosen', 'Hartveld', 'Hoving', 'Jagersma', 'Kerkmeer', 'Kooistra', 'Laarhoven', 'Meulendijk',
      'Noordkamp', 'Oldenhof', 'Rietveld', 'Schouten', 'Tiemens', 'Veldhuis', 'Wever', 'Zandbergen',
    ],
  },
  Polish: {
    firstNames: [
      'Adam', 'Bartosz', 'Cezary', 'Damian', 'Emil', 'Filip', 'Grzegorz', 'Hubert',
      'Igor', 'Jan', 'Kacper', 'Krzysztof', 'Leon', 'Łukasz', 'Maciej', 'Marek',
      'Mateusz', 'Michał', 'Oskar', 'Paweł', 'Rafał', 'Szymon', 'Tomasz', 'Wojciech',
    ],
    lastNames: [
      'Adamczyk', 'Baran', 'Bielecki', 'Boruta', 'Chabrowski', 'Dąbek', 'Dębicki', 'Gajda',
      'Górny', 'Jankowski', 'Kaczmarczyk', 'Kaleta', 'Kurek', 'Lisowski', 'Mazurek', 'Michalski',
      'Pawlak', 'Pietrzak', 'Rogowski', 'Rutka', 'Sikora', 'Skrzypek', 'Wilk', 'Wójcik',
    ],
  },
  Turkish: {
    firstNames: [
      'Ahmet', 'Arda', 'Aydın', 'Baran', 'Berk', 'Cem', 'Cihan', 'Deniz',
      'Efe', 'Emir', 'Erdem', 'Ferhat', 'Hakan', 'Kerem', 'Levent', 'Mert',
      'Onur', 'Özgür', 'Selim', 'Tarık', 'Tufan', 'Ulaş', 'Uğur', 'Yiğit',
    ],
    lastNames: [
      'Akbulut', 'Aksoy', 'Arıkan', 'Aydemir', 'Balcı', 'Başaran', 'Bilginer', 'Çamlı',
      'Demirci', 'Durak', 'Ekiz', 'Ersoy', 'Gökçen', 'Güner', 'Işıkçı', 'Karaca',
      'Koçer', 'Oymak', 'Sarıca', 'Sevim', 'Solmaz', 'Taşçı', 'Uçar', 'Yıldırım',
    ],
  },
  Senegalese: {
    firstNames: [
      'Abdou', 'Abdoulaye', 'Aliou', 'Amadou', 'Babacar', 'Bamba', 'Birane', 'Demba',
      'Elhadji', 'Fadel', 'Ibrahima', 'Idrissa', 'Issa', 'Lamine', 'Mamadou', 'Mame',
      'Mbaye', 'Modou', 'Moussa', 'Oumar', 'Pape', 'Samba', 'Seydou', 'Souleymane',
    ],
    lastNames: [
      'Badiane', 'Badji', 'Bao', 'Cissokho', 'Dabo', 'Dème', 'Diagne', 'Diakhaté',
      'Diédhiou', 'Fall', 'Faty', 'Gassama', 'Gaye', 'Kandji', 'Kébé', 'Lô',
      'Manga', 'Mboup', 'Ndaw', 'Ndione', 'Ngom', 'Niang', 'Sané', 'Sylla',
    ],
  },
  Ivorian: {
    firstNames: [
      'Abel', 'Adama', 'Ange', 'Armand', 'Blaise', 'Brice', 'Cédric', 'Désiré',
      'Élie', 'Emmanuel', 'Fabrice', 'Flavien', 'Franck', 'Ibrahim', 'Ismaël', 'Jean',
      'Joël', 'Kouadio', 'Loïc', 'Martial', 'Oumar', 'Pacôme', 'Patrice', 'Serge',
    ],
    lastNames: [
      'Amani', 'Appia', 'Bamba', 'Brou', 'Cissé', 'Dago', 'Dembélé', 'Dibi',
      'Djedje', 'Doffou', 'Doumbia', 'Gnahor', 'Gogoua', 'Goly', 'Koffi', 'Konan',
      'Kouakou', 'Kouassi', 'Kouyaté', 'Nguessan', 'Ouattara', 'Séri', 'Traoré', 'Yao',
    ],
  },
  Cameroonian: {
    firstNames: [
      'Achille', 'Alain', 'Armand', 'Boris', 'Cédric', 'Christian', 'Dieudonné', 'Emmanuel',
      'Enzo', 'Éric', 'Fabrice', 'Franck', 'Ibrahim', 'Joël', 'Landry', 'Marcel',
      'Maurice', 'Olivier', 'Patrick', 'Pierre', 'Serge', 'Sylvain', 'Victor', 'Yvan',
    ],
    lastNames: [
      'Abena', 'Amougou', 'Atangana', 'Biloa', 'Bisseck', 'Djoum', 'Ewane', 'Fokam',
      'Fotso', 'Kameni', 'Kengne', 'Kouam', 'Mballa', 'Mbarga', 'Meka', 'Moukoko',
      'Ndongo', 'Nganou', 'Ngassam', 'Njimoluh', 'Nlend', 'Nyemb', 'Tambe', 'Tchinda',
    ],
  },
  Moroccan: {
    firstNames: [
      'Adil', 'Amine', 'Anas', 'Ayoub', 'Bilal', 'Driss', 'Hamza', 'Hicham',
      'Ilyas', 'Ismail', 'Jalil', 'Karim', 'Khalil', 'Mehdi', 'Mourad', 'Nabil',
      'Nassim', 'Omar', 'Reda', 'Saïd', 'Samir', 'Tariq', 'Walid', 'Yassin',
    ],
    lastNames: [
      'Amrani', 'Baroudi', 'Belhaj', 'Benamer', 'Bensalem', 'Berrada', 'Bouali', 'Bouzid',
      'Chafai', 'Chraibi', 'Daoudi', 'Elalam', 'Elhadi', 'Elomari', 'Fassi', 'Filali',
      'Haddad', 'Harrak', 'Kanouni', 'Laamri', 'Lamrani', 'Mansouri', 'Rahmani', 'Tazi',
    ],
  },
  Colombian: {
    firstNames: [
      'Adrián', 'Álvaro', 'Camilo', 'César', 'Darío', 'Edison', 'Elkin', 'Esteban',
      'Fabián', 'Hernando', 'Iván', 'Jairo', 'Jhon', 'Julián', 'Leonardo', 'Luis',
      'Manuel', 'Mateo', 'Óscar', 'Rafael', 'Ricardo', 'Rubén', 'Santiago', 'Yair',
    ],
    lastNames: [
      'Acebedo', 'Alarcón', 'Arango', 'Becerra', 'Bernate', 'Botero', 'Cárdenas', 'Chacón',
      'Corredor', 'Dávila', 'Echeverri', 'Galindo', 'Gaviria', 'Henao', 'Lagos', 'Lozano',
      'Melo', 'Montaño', 'Naranjo', 'Olarte', 'Peñuela', 'Restrepo', 'Téllez', 'Vergara',
    ],
  },
  Uruguayan: {
    firstNames: [
      'Alejo', 'Álvaro', 'Bruno', 'Camilo', 'Damián', 'Darío', 'Emilio', 'Facundo',
      'Federico', 'Fermín', 'Gerardo', 'Ignacio', 'Joaquín', 'Julián', 'Luciano', 'Martín',
      'Mauricio', 'Nicolás', 'Pablo', 'Rafael', 'Renato', 'Salvador', 'Santiago', 'Valentín',
    ],
    lastNames: [
      'Aramburu', 'Balbela', 'Barrios', 'Bidegain', 'Calleros', 'Carvalho', 'Chalar', 'Deambrosi',
      'Etchepare', 'Ferrés', 'Figueredo', 'Fontes', 'Garabato', 'Ifrán', 'Larriera', 'Lemos',
      'Moreira', 'Noya', 'Oribe', 'Perdomo', 'Rijo', 'Santoro', 'Toledo', 'Zorrilla',
    ],
  },
  Chilean: {
    firstNames: [
      'Alonso', 'Andrés', 'Benjamín', 'Bastián', 'Camilo', 'Cristián', 'Daniel', 'Diego',
      'Elías', 'Esteban', 'Felipe', 'Gabriel', 'Gonzalo', 'Ignacio', 'Joaquín', 'José',
      'Lorenzo', 'Matías', 'Maximiliano', 'Nicolás', 'Pablo', 'Patricio', 'Rafael', 'Vicente',
    ],
    lastNames: [
      'Almonacid', 'Ampuero', 'Aravena', 'Barraza', 'Berríos', 'Cañete', 'Carrasco', 'Cifuentes',
      'Cofré', 'Contreras', 'Escalona', 'Farías', 'Gajardo', 'Godoy', 'Jorquera', 'Labbé',
      'Latorre', 'Melipán', 'Navarrete', 'Orellana', 'Palma', 'Riffo', 'Saavedra', 'Vilches',
    ],
  },
  Venezuelan: {
    firstNames: [
      'Adrián', 'Álvaro', 'Ángel', 'Andrés', 'Carlos', 'César', 'Darío', 'Edgar',
      'Edison', 'Ernesto', 'Esteban', 'Fabio', 'Hernán', 'Iván', 'Jesús', 'José',
      'Luis', 'Manuel', 'Omar', 'Orlando', 'Rafael', 'Raúl', 'Samuel', 'Víctor',
    ],
    lastNames: [
      'Acosta', 'Albornoz', 'Aponte', 'Armas', 'Barrios', 'Bastidas', 'Bolívar', 'Briceño',
      'Carrero', 'Chacín', 'Chirinos', 'Colmenares', 'Dávila', 'Galíndez', 'Ibarra', 'Leal',
      'Lugo', 'Mijares', 'Moncada', 'Ochoa', 'Piñero', 'Rincón', 'Uzcátegui', 'Vivas',
    ],
  },
  Paraguayan: {
    firstNames: [
      'Adrián', 'Alcides', 'Andrés', 'Arnaldo', 'Blas', 'Camilo', 'César', 'Damián',
      'Darío', 'Elio', 'Fabio', 'Fernando', 'Félix', 'Gustavo', 'Héctor', 'Hugo',
      'Ismael', 'Iván', 'Jacinto', 'Joel', 'Lorenzo', 'Miguel', 'Rubén', 'Silvio',
    ],
    lastNames: [
      'Acosta', 'Alcaraz', 'Amarilla', 'Argüello', 'Arrúa', 'Benítez', 'Bogado', 'Brítez',
      'Caballero', 'Cantero', 'Cardozo', 'Centurión', 'Dávalos', 'Encina', 'Escobar', 'Galeano',
      'Insfrán', 'Maidana', 'Melgarejo', 'Morínigo', 'Oviedo', 'Recalde', 'Riquelme', 'Villalba',
    ],
  },
} satisfies Record<string, NamePool>;

/** Keep the public first- and last-name tables in sync for every supported nationality. */
export function regionalNameColumns(nationalities: (keyof typeof REGIONAL_NAME_POOLS)[]) {
  const firstNames: Record<string, string[]> = {};
  const lastNames: Record<string, string[]> = {};
  for (const nationality of nationalities) {
    const pool = REGIONAL_NAME_POOLS[nationality];
    firstNames[nationality] = pool.firstNames;
    lastNames[nationality] = pool.lastNames;
  }
  return { firstNames, lastNames };
}
