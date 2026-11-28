/**
 * Known football identities excluded from generated player names. Each line is one
 * person, with alternate spellings, playing names and mononyms separated by "|".
 * Keep different players on separate lines so aliases never inflate coverage.
 */
const FOOTBALL_IDENTITIES = `
Raheem Sterling
Bukayo Saka
Jude Bellingham
Declan Rice
Trent Alexander-Arnold
Jadon Sancho
Wayne Rooney
Steven Gerrard
Frank Lampard
David Beckham
Harry Kane
Marcus Rashford
Phil Foden
Cole Palmer
Jack Grealish
Mason Mount
Jordan Henderson
Jordan Pickford
Kyle Walker
John Stones
Harry Maguire
Luke Shaw
Ben Chilwell
Reece James
Ben White
Conor Gallagher
Eberechi Eze
Michael Olise
Anthony Gordon
Ollie Watkins
Ivan Toney
Dominic Solanke
James Maddison
Jarrod Bowen
Ruben Loftus-Cheek
Curtis Jones
Adam Lallana
Theo Walcott
Alex Oxlade-Chamberlain
Jamie Vardy
Danny Welbeck
Daniel Sturridge
Joe Hart
Ashley Cole
Rio Ferdinand
John Terry
Gary Neville
Phil Neville
Paul Scholes
Michael Owen
Alan Shearer
Teddy Sheringham
Robbie Fowler
Ian Wright
David Seaman
Paul Gascoigne
Gary Lineker
Peter Shilton
Bryan Robson
Kevin Keegan
Glenn Hoddle
Bobby Charlton
Jack Charlton
Bobby Moore
Geoff Hurst
Gordon Banks
Jimmy Greaves
Stanley Matthews
Duncan Edwards
Denis Law
Kenny Dalglish
Graeme Souness
Alan Hansen
Andy Robertson|Andrew Robertson
Scott McTominay
John McGinn
Billy Bremner
Gareth Bale
Aaron Ramsey
Ian Rush
Ryan Giggs
Mark Hughes
Neville Southall
George Best
Pat Jennings
Roy Keane
Robbie Keane
Damien Duff
Shay Given
Liam Brady
Paul McGrath
Kylian Mbappé|Kylian Mbappé Lottin
Zinédine Zidane
Thierry Henry
Michel Platini
Raymond Kopa
Just Fontaine
Jean-Pierre Papin
Eric Cantona
Didier Deschamps
Marcel Desailly
Lilian Thuram
Bixente Lizarazu
Laurent Blanc
Fabien Barthez
Emmanuel Petit
Patrick Vieira
David Trezeguet
Robert Pirès
Claude Makélélé
Nicolas Anelka
Sylvain Wiltord
William Gallas
Patrice Evra
Franck Ribéry
Karim Benzema
Samir Nasri
Hatem Ben Arfa
Olivier Giroud
Antoine Griezmann
Hugo Lloris
Paul Pogba
N'Golo Kanté
Blaise Matuidi
Raphaël Varane
Samuel Umtiti
Benjamin Pavard
Lucas Hernández
Théo Hernández
Aurélien Tchouaméni
Eduardo Camavinga
Ousmane Dembélé
Kingsley Coman
Christopher Nkunku
William Saliba
Ibrahima Konaté
Dayot Upamecano
Jules Koundé
Warren Zaïre-Emery
Bradley Barcola
Désiré Doué
Marcus Thuram
Mike Maignan
Jürgen Klinsmann
Franz Beckenbauer
Gerd Müller
Karl-Heinz Rummenigge
Lothar Matthäus
Uwe Seeler
Fritz Walter
Sepp Maier
Paul Breitner
Berti Vogts
Günter Netzer
Rudi Völler
Andreas Brehme
Pierre Littbarski
Matthias Sammer
Oliver Bierhoff
Oliver Kahn
Jens Lehmann
Michael Ballack
Bastian Schweinsteiger
Philipp Lahm
Miroslav Klose
Lukas Podolski
Per Mertesacker
Mats Hummels
Jérôme Boateng
Manuel Neuer
Thomas Müller
Mesut Özil
Toni Kroos
Mario Götze
Marco Reus
İlkay Gündoğan
Sami Khedira
Mario Gómez|Mario Gómez García
Leon Goretzka
Joshua Kimmich
Serge Gnabry
Leroy Sané
Antonio Rüdiger
Marc-André ter Stegen
Kai Havertz
Jamal Musiala
Florian Wirtz
Nico Schlotterbeck
Karim Adeyemi
Niclas Füllkrug
Federico Dimarco
Gianluigi Buffon
Dino Zoff
Paolo Maldini
Franco Baresi
Alessandro Nesta
Fabio Cannavaro
Giacinto Facchetti
Gaetano Scirea
Claudio Gentile
Giuseppe Bergomi
Gianni Rivera
Giuseppe Meazza
Sandro Mazzola
Luigi Riva|Gigi Riva
Paolo Rossi
Roberto Baggio
Gianfranco Zola
Gianluca Vialli
Roberto Mancini
Christian Vieri
Alessandro Del Piero
Francesco Totti
Filippo Inzaghi
Andrea Pirlo
Gennaro Gattuso
Daniele De Rossi
Luca Toni
Antonio Di Natale
Antonio Cassano
Alessandro Costacurta
Gianluca Zambrotta
Marco Materazzi
Giorgio Chiellini
Leonardo Bonucci
Andrea Barzagli
Gianluigi Donnarumma
Marco Verratti
Claudio Marchisio
Lorenzo Insigne
Ciro Immobile
Mario Balotelli
Federico Chiesa
Nicolò Barella
Sandro Tonali
Alessandro Bastoni
Jorginho|Jorge Luiz Frello Filho
Iker Casillas
Andrés Iniesta
Xavi Hernández|Xavier Hernández Creus|Xavi
Carles Puyol
Gerard Piqué
Sergio Ramos
Sergio Busquets
Xabi Alonso
Fernando Torres
David Villa
Raúl González|Raúl González Blanco
Fernando Hierro
Fernando Morientes
Emilio Butragueño
Luis Enrique|Luis Enrique Martínez García
Pep Guardiola|Josep Guardiola
Andoni Zubizarreta
Luis Aragonés
Francisco Gento|Paco Gento
Luis Suárez Miramontes
Telmo Zarra
David Silva
Juan Mata
Santi Cazorla|Santiago Cazorla
Jesús Navas
Cesc Fàbregas|Francesc Fàbregas
Jordi Alba
Álvaro Arbeloa
Dani Carvajal|Daniel Carvajal
César Azpilicueta
Koke|Jorge Resurrección
Isco|Francisco Román Alarcón
Thiago Alcântara
Álvaro Morata
Marcos Llorente
Rodri|Rodrigo Hernández Cascante
Pedri|Pedro González López
Gavi|Pablo Martín Páez Gavira|Pablo Gavi
Lamine Yamal|Lamine Yamal Nasraoui Ebana
Nico Williams|Nicholas Williams Arthuer
Iñaki Williams
Mikel Oyarzabal
Dani Olmo|Daniel Olmo
Fabián Ruiz
Martín Zubimendi
Unai Simón
Ferran Torres
Cristiano Ronaldo|Cristiano Ronaldo dos Santos Aveiro|CR7
Eusébio|Eusébio da Silva Ferreira
Luís Figo
Rui Costa|Rui Manuel César Costa
Paulo Futre
Fernando Couto
Vítor Baía
Nuno Gomes
Pauleta|Pedro Miguel Carreiro Resendes
Deco|Anderson Luís de Souza
Ricardo Carvalho
Paulo Ferreira
Hélder Postiga
Ricardo Quaresma
Nani|Luís Carlos Almeida da Cunha
João Moutinho
Pepe|Képler Laveran de Lima Ferreira
João Félix
Bernardo Silva
Bruno Fernandes
Rúben Dias
João Cancelo
Diogo Jota|Diogo José Teixeira da Silva
Diogo Costa
João Palhinha
Vitinha|Vítor Machado Ferreira
Rafael Leão
Pedro Neto
Nuno Mendes
Gonçalo Ramos
João Neves
Johan Cruyff|Johan Cruijff
Marco van Basten
Ruud Gullit
Frank Rijkaard
Johan Neeskens
Rob Rensenbrink
Ronald Koeman
Frank de Boer
Ronald de Boer
Dennis Bergkamp
Patrick Kluivert
Edgar Davids
Clarence Seedorf
Jaap Stam
Marc Overmars
Pierre van Hooijdonk
Edwin van der Sar
Ruud van Nistelrooy
Roy Makaay
Rafael van der Vaart
Wesley Sneijder
Arjen Robben
Robin van Persie
Dirk Kuyt
Giovanni van Bronckhorst
Mark van Bommel
Nigel de Jong
Klaas-Jan Huntelaar
Virgil van Dijk
Georginio Wijnaldum
Memphis Depay
Frenkie de Jong
Matthijs de Ligt
Nathan Aké
Denzel Dumfries
Cody Gakpo
Xavi Simons
Tijjani Reijnders
Jurriën Timber|Jurrien David Norman Timber
Quinten Timber
Bart Verbruggen
Ryan Gravenberch
Thibaut Courtois
Jean-Marie Pfaff
Enzo Scifo
Michel Preud'homme
Vincent Kompany
Jan Vertonghen
Toby Alderweireld
Axel Witsel
Marouane Fellaini
Eden Hazard
Thorgan Hazard
Kevin De Bruyne
Romelu Lukaku
Dries Mertens
Yannick Carrasco
Youri Tielemans
Jérémy Doku
Charles De Ketelaere
Erling Haaland|Erling Braut Haaland
Martin Ødegaard|Martin Oedegaard|Martin Odegaard
Ole Gunnar Solskjær
John Arne Riise
Tore André Flo
Ada Hegerberg
Zlatan Ibrahimović
Henrik Larsson
Fredrik Ljungberg
Tomas Brolin
Gunnar Nordahl
Alexander Isak
Viktor Gyökeres
Dejan Kulusevski
Peter Schmeichel
Kasper Schmeichel
Michael Laudrup
Brian Laudrup
Preben Elkjær
Christian Eriksen
Rasmus Højlund|Rasmus Hoejlund
Andreas Christensen
Jari Litmanen
Sami Hyypiä
Andriy Shevchenko
Serhiy Rebrov|Sergei Rebrov
Oleksandr Zinchenko
Artem Dovbyk
Robert Lewandowski
Grzegorz Lato
Zbigniew Boniek
Wojciech Szczęsny
Jakub Błaszczykowski
Petr Čech
Pavel Nedvěd
Tomáš Rosický
Karel Poborský
Antonín Panenka
Luka Modrić
Ivan Rakitić
Davor Šuker
Mario Mandžukić
Ivan Perišić
Marcelo Brozović
Joško Gvardiol
Mateo Kovačić
Zvonimir Boban
Dejan Savićević
Predrag Mijatović
Nemanja Vidić
Dušan Tadić
Dušan Vlahović
Edin Džeko
Miralem Pjanić
Hristo Stoichkov
Dimitar Berbatov
Gheorghe Hagi
Gheorghe Popescu
Ferenc Puskás
Nándor Hidegkuti
Dominik Szoboszlai
David Alaba
Marko Arnautović
Granit Xhaka
Xherdan Shaqiri
Yann Sommer
Hakan Şükür
Arda Güler
Hakan Çalhanoğlu
Khvicha Kvaratskhelia
Henrikh Mkhitaryan
Giorgi Mamardashvili
Jan Oblak
Benjamin Šeško
Lionel Messi|Lionel Andrés Messi|Leo Messi
Diego Maradona|Diego Armando Maradona
Alfredo Di Stéfano
Mario Kempes
Daniel Passarella
Osvaldo Ardiles|Ossie Ardiles
Ubaldo Fillol
Jorge Burruchaga
Jorge Valdano
Claudio Caniggia
Gabriel Batistuta
Hernán Crespo
Claudio López
Javier Zanetti
Roberto Ayala
Juan Sebastián Verón
Pablo Aimar
Juan Román Riquelme
Ariel Ortega
Diego Simeone
Javier Mascherano
Carlos Tévez
Sergio Agüero|Kun Agüero
Gonzalo Higuaín
Ángel Di María
Éver Banega
Pablo Zabaleta
Ezequiel Lavezzi
Nicolás Otamendi
Emiliano Martínez|Dibu Martínez
Lautaro Martínez
Julián Álvarez
Rodrigo De Paul
Enzo Fernández
Alexis Mac Allister
Lisandro Martínez
Cristian Romero
Paulo Dybala
Alejandro Garnacho
Pelé|Edson Arantes do Nascimento
Garrincha|Manuel Francisco dos Santos
Zico|Arthur Antunes Coimbra
Sócrates|Sócrates Brasileiro Sampaio de Souza Vieira de Oliveira
Didi|Waldyr Pereira
Vavá|Edvaldo Izídio Neto
Jairzinho|Jair Ventura Filho
Carlos Alberto Torres
Tostão|Eduardo Gonçalves de Andrade
Rivelino|Roberto Rivellino
Falcão|Paulo Roberto Falcão
Zizinho|Thomaz Soares da Silva
Romário|Romário de Souza Faria
Bebeto|José Roberto Gama de Oliveira
Ronaldo|Ronaldo Nazário|Ronaldo Luís Nazário de Lima
Rivaldo|Rivaldo Vítor Borba Ferreira
Ronaldinho|Ronaldinho Gaúcho|Ronaldo de Assis Moreira
Kaká|Ricardo Izecson dos Santos Leite
Cafu|Marcos Evangelista de Morais
Roberto Carlos|Roberto Carlos da Silva Rocha
Dunga|Carlos Caetano Bledorn Verri
Cláudio Taffarel
Dida|Nélson de Jesus Silva
Lúcio|Lucimar Ferreira da Silva
Juninho Pernambucano|Antônio Augusto Ribeiro Reis Júnior
Adriano Leite Ribeiro|Adriano Imperador
Robinho|Robson de Souza
Alexandre Pato
Dani Alves|Daniel Alves da Silva
Marcelo Vieira|Marcelo Vieira da Silva Júnior
Thiago Silva
David Luiz|David Luiz Moreira Marinho
Fred|Frederico Rodrigues de Paula Santos
Neymar|Neymar Jr|Neymar Junior|Neymar da Silva Santos Júnior
Philippe Coutinho
Roberto Firmino
Gabriel Jesus
Gabriel Barbosa|Gabigol
Alisson Becker
Ederson Moraes|Ederson Santana de Moraes
Casemiro|Carlos Henrique Casimiro
Fabinho|Fábio Henrique Tavares
Vinícius Júnior|Vinicius Jr|Vini Jr|Vinícius José Paixão de Oliveira Júnior
Rodrygo Goes|Rodrygo Silva de Goes|Rodrygo
Endrick|Endrick Felipe Moreira de Sousa
Raphinha|Raphael Dias Belloli
Richarlison|Richarlison de Andrade
Bruno Guimarães
Lucas Paquetá
Gabriel Martinelli
Marquinhos|Marcos Aoás Corrêa
Éder Militão
Bremer|Gleison Bremer
Luis Suárez|Luis Alberto Suárez Díaz
Edinson Cavani
Diego Forlán
Diego Godín
Enzo Francescoli
Alcides Ghiggia
José María Giménez
Federico Valverde
Darwin Núñez
Ronald Araújo
Carlos Valderrama
René Higuita
Radamel Falcao
James Rodríguez
Luis Díaz|Luis Fernando Díaz Marulanda
Faustino Asprilla
Juan Cuadrado
David Ospina
Alexis Sánchez
Arturo Vidal
Marcelo Salas
Iván Zamorano
Claudio Bravo
Elías Figueroa
Antonio Valencia
Moisés Caicedo
Enner Valencia
Jefferson Farfán
Teófilo Cubillas
Paolo Guerrero
José Luis Chilavert
Roque Santa Cruz
Salomón Rondón
George Weah
Samuel Eto'o
Didier Drogba
Yaya Touré
Kolo Touré
Michael Essien
Abedi Pelé|Abedi Ayew
Asamoah Gyan
Sulley Muntari
Mohamed Salah|Mo Salah
Mohamed Aboutrika
Ahmed Hossam|Mido
Riyad Mahrez
Rabah Madjer
Lakhdar Belloumi
Sadio Mané
Kalidou Koulibaly
Édouard Mendy
El Hadji Diouf
Idrissa Gueye
Achraf Hakimi
Hakim Ziyech
Yassine Bounou|Yassine Bono
Sofyan Amrabat
Youssef En-Nesyri
Nwankwo Kanu
Jay-Jay Okocha|Augustine Okocha
Rashidi Yekini
John Obi Mikel|Mikel John Obi
Victor Osimhen
Ademola Lookman
Victor Boniface
Pierre-Emerick Aubameyang
Emmanuel Adebayor
Roger Milla
Thomas N'Kono
Rigobert Song
Geremi Njitap
André Onana
Vincent Aboubakar
Lucas Radebe
Benni McCarthy
Steven Pienaar
Bruce Grobbelaar
Hossam Hassan
Ali Daei
Mehdi Taremi
Sardar Azmoun
Ali Karimi
Son Heung-min|Heung-min Son|손흥민
Park Ji-sung|Ji-sung Park|박지성
Cha Bum-kun|Bum-kun Cha|차범근
Kim Min-jae|Min-jae Kim|김민재
Hwang Hee-chan|Hee-chan Hwang
Lee Kang-in|Kang-in Lee
Hidetoshi Nakata
Shunsuke Nakamura
Keisuke Honda
Shinji Kagawa
Yuto Nagatomo
Makoto Hasebe
Shinji Okazaki
Maya Yoshida
Takumi Minamino
Takefusa Kubo
Kaoru Mitoma
Wataru Endo
Daichi Kamada
Kazuyoshi Miura
Sun Jihai
Zheng Zhi
Wu Lei|武磊
Salem Al-Dawsari
Sami Al-Jaber
Yasser Al-Qahtani
Tim Cahill
Mark Viduka
Harry Kewell
Mark Schwarzer
Mile Jedinak
Aaron Mooy
Chris Wood
Wynton Rufer
Ryan Nelsen
Landon Donovan
Clint Dempsey
Tim Howard
Brad Friedel
Brian McBride
Christian Pulisic
Weston McKennie
Tyler Adams
Giovanni Reyna|Gio Reyna
Alphonso Davies
Jonathan David
Atiba Hutchinson
Hugo Sánchez
Rafael Márquez
Javier Hernández|Chicharito
Guillermo Ochoa
Cuauhtémoc Blanco
Andrés Guardado
Hirving Lozano
Raúl Jiménez
Keylor Navas
Dwight Yorke
Marta Vieira da Silva|Marta
Mia Hamm
Abby Wambach
Alex Morgan
Megan Rapinoe
Carli Lloyd
Julie Foudy
Briana Scurry
Sophia Smith|Sophia Wilson
Trinity Rodman
Mallory Pugh|Mallory Swanson
Christen Press
Christine Sinclair
Homare Sawa
Saki Kumagai
Wendie Renard
Eugénie Le Sommer
Marie-Antoinette Katoto
Birgit Prinz
Alexandra Popp
Nadine Angerer
Nadine Keßler
Lucy Bronze
Kelly Smith
Fara Williams
Beth Mead
Leah Williamson
Lauren James
Alessia Russo
Aitana Bonmatí
Alexia Putellas
Jenni Hermoso|Jennifer Hermoso
Caroline Graham Hansen
Pernille Harder
Lotta Schelin
Fridolina Rolfö
Vivianne Miedema
Lieke Martens
Sam Kerr|Samantha Kerr
Mary Fowler
Asisat Oshoala
Tabitha Chawinga
Barbra Banda
`.trim().split("\n");

/** Names used only for collision checking, never as a source for game characters. */
export default FOOTBALL_IDENTITIES;
