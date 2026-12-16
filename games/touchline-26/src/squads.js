// Every club, player and stadium in this game is made up. Squads are built here from lists of names, and come out the
// same every time (the online server uses this file too). Shirt numbers 1 to 11 are the first team.
const clubNames=['Kingsgate Rovers','Ashford Vale','Bayhaven Athletic','Bramley Town','Seabright Albion','Thamesbank FC','Coalbridge City','Southwold Eagles','Harbourgate FC','Westmere FC','Humberton City',
 'Eastholm Town','Ridgefield United','Ironbridge Athletic','Skyvale City','Northgate United','Blackstone United','Oakhollow FC','Saltcliff AFC','Whitmore FC','CD Meseta','Mar Blau CF'];
const squads=(()=>{
 const list=s=>s.trim().split(/\s+/);
 const first=list(`Aaron Alfie Archie Ashton Bailey Blake Callum Caleb Connor Corey Dale Danny Declan Dominic Dylan Elliot Ethan Euan Finley Freddie Harvey Hayden Isaac Jacob Jamie Jasper Joel Jordan Josh Jude
  Kieran Kyle Leon Lewis Liam Logan Louis Luca Marcus Mason Max Miles Nathan Noah Oliver Oscar Owen Reece Rhys Riley Robbie Ronan Rory Ryan Sam Scott Sean Seth Stefan Theo Toby Tom Tyler Will Zach
  Kofi Emeka Tunde Mateo Nils Emil Luka Milan Andrei Jonas Hugo Rafael Yuto Idris Amir Karim Malik`);
 const last=list(`Abbotson Aldercott Ambrey Ashdown Askew Beckwith Birtles Blakeway Bramhall Brantley Brockhurst Calloway Chadderton Clewlow Colbourne Cranmere Crowhurst Dallimore Danforth Dewhurst Drayton Dunmore
  Eastwick Eddington Ellerby Farnaby Fothergill Gadsby Garside Greenhalgh Grimshaw Halloway Hampshaw Harkness Hartwell Haverhill Hebden Hollis Holroyd Huxtable Ingleby Jessop Kendrick Kettering Kingswell
  Langstaff Larkham Leadbetter Lockhart Loxley Marchbank Marlowe Maybury Millward Moorcroft Musgrave Nettleton Northcott Oakden Ogden Ollerton Padgett Pemberton Pickersgill Prestwick Quarmby Radcombe Ravenhill
  Redfern Ridgway Rosewell Rutherby Sandiford Saxby Selwyn Shelcott Shipley Skelton Somerby Stainforth Standish Stanway Stokesley Sugden Swindley Tattersall Thackray Thornbury Tillotson Trelawney Tunstall Underhay
  Wadsworth Wainfleet Walmsley Wetherby Whitcombe Widdowson Winstanley Wolstan Wrigley Yardley Yelland
  Abara Adomako Ekwall Obiora Tandoh Quarshie Halvorsen Bergstad Nygaard Vesterholt Lindholm Solheim Kjeldsen Terwilt Haverkamp Dorpstra Zielonka Wrobelski Kadlecik Horvatin Marinkov Petrauskas
  Bianchetti Morandini Castellari Ferrando Lachance Beaumarais Delacourt Montreuil Rousselin Tanigawa Takemura`);
 const firstEs=list('Adrian Alvaro Andres Arnau Bruno Carlos Dario Diego Eloy Enric Gael Gonzalo Hugo Iker Ivan Jaume Javier Joel Jordi Jorge Julen Lucas Manu Marc Mario Mateo Miguel Nico Oriol Pablo Pol Raul Ruben Saul Sergi Unai Victor');
 const lastEs=list(`Alvarado Arrieta Baztan Belmonte Cabrales Calatrava Cifuentes Espinar Fuentalba Galdames Herrador Iriarte Jarama Lizarra Madrigal Montalbo Navascues Olmedilla Peralta Quintanar Riobo Salvatierra Tordera
  Urrea Valdeon Villacorta Zurbano Bonavent Casellas Ferragut Llobet Marimon Rocafort Serradell Vallmitjana Montseny Canals Solerdell`);
 let s=2027;const dice=n=>Math.floor(((s=Math.imul(s,1664525)+1013904223|0)>>>0)/4294967296*n);
 const out={};
 clubNames.forEach((name,id)=>{
  const es=id>19,A=[...(es?firstEs:first)],B=[...(es?lastEs:last)],men=out[name]={},take=l=>l.splice(dice(l.length),1)[0];
  for(let no=1,i=0;i<25;i++){men[no]=take(A)+' '+take(B);no+=no<14?1:1+dice(3)}
 });
 out['Ironbridge Athletic'][9]='Kai Mercer'; // the player on the cover and the title screen
 return out
})();