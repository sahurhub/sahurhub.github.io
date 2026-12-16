/*
  Hub CLP game list
  ==================
  This is the only file you need to edit to add, change or remove games.

  Each game is one { ... } block. Fields:
    id          short unique name, lowercase, no spaces (used to remember favorites)
    slug        optional public play link name when it differs from the saved id
    tabTitle    optional browser title while the game is open
    title       the name shown on the site
    category    one word or short phrase; category filter chips are made from these
    tags        extra words people might search for
    description a sentence or two about the game
    icon        picture on the card: rocket, car, cube, sword, castle, star,
                target, bolt, bubbles, crown, gem, controller
    colors      two colors for the card background (start and end of the gradient)
    url         where the Play button goes. Leave it as "" while the game is not ready
                (the site then says "coming soon"). Can be a folder in this repository,
                for example "games/sky-runner/", or a full web address.
                Each visitor picks how games open in a game's details: about:blank
                (the default), on Hub CLP (play.html), or a new tab.
    newTabOnly  true for a game whose site refuses to be shown inside another page;
                it then always opens in a normal new tab.
    cover       optional cover picture, for example "covers/turbo-town.jpg" (a file
                in the covers folder of this repository). Use a landscape 16:9 picture,
                1920 x 1080 or at least 1280 x 720, with the main thing in the middle:
                small spots (like the Recently Played row) only show the middle square.
                Without a cover the card shows the icon and colors instead.
    featured    true for the game shown in the big banner at the top. Pick one, or two to split the
                banner in half (side by side, stacked on narrow screens; the first in this list is on the left).
                Use a number instead of true (featured: 1) to put that game first wherever it is in the list.
    featuredFit "full" to show the whole cover picture in the banner (on the right, with a
                blurred copy behind the text) instead of zooming in to fill it. Wider screens only.
    isNew       true to show a "NEW" badge

  The placeholder opsecs were removed on 2026-11-26; only real games are listed.
*/
window.SAHURHUB_GAMES = [
  {
    // Touchline 26. The files are in games/touchline-26/ in this repository. Offline modes save in the player's browser. Online uses
    // Hub CLP Chat accounts: the server is touchline-79-72-86-205.nip.io (user service touchline, port 10028 on the Oracle box).
    // All clubs, players and stadiums are made up. Source: Claude Work\touchline-26.
    id: "touchline-26",
    title: "Touchline 26",
    category: "Sports",
    tags: ["touchline", "touchline 26", "football", "soccer", "sport", "ball", "goal", "penalty", "free kick", "career", "season", "cup", "training", "5v5", "7v7", "11v11", "multiplayer", "online", "party", "friends", "replay", "celebration", "3d"],
    description: "Football from right behind your player. Play a quick match, a player career, a season or a cup, on a full, 7-a-side or 5-a-side pitch. Go online with a party of friends or in a public match, pick your celebration when you score, and watch the replays.",
    icon: "controller",
    colors: ["#c9243a", "#0a1422"],
    url: "games/touchline-26/",
    cover: "covers/touchline-26.jpg",
    isNew: true
  },
  {
    id: "clpcraft",
    title: "CLP MC Server",
    category: "Sandbox",
    tags: ["blocks", "building", "exploration", "sandbox", "3d"],
    description: "Explore a world of blocks, gather materials and build a place of your own.",
    icon: "cube",
    colors: ["#80ce46", "#137d78"],
    slug: "clp-mc-server",
    tabTitle: "clp",
    url: "games/clp-mc-server/",
    cover: "covers/clp-mc-server.jpg",
    isNew: true
  },
  {
    "id": "destruction-simulator",
    "title": "Destruction Simulator",
    "category": "Simulator",
    "tags": [
      "destruction",
      "sandbox",
      "build",
      "rebuild",
      "voxel",
      "blocks",
      "city",
      "brickbay",
      "multiplayer",
      "online",
      "offline",
      "singleplayer",
      "friends",
      "3d",
      "simulator"
    ],
    "description": "Fly over Brickbay, pull towers apart with a black hole or send a meteor storm through the streets. Every tool is yours from the start. Rebuild your favourite spots and go again, solo or with up to seven friends.",
    "icon": "cube",
    "colors": [
      "#ffb321",
      "#e14135"
    ],
    "url": "games/destruction-simulator/",
    "cover": "covers/destruction-simulator.jpg",
    "isNew": true
  },
  {
    // The game's files are in games/delivery-rush/ in this repository.
    id: "delivery-rush",
    title: "Delivery Rush",
    category: "Simulator",
    tags: ["delivery", "parcels", "city", "vehicles", "van", "truck", "bike", "upgrades", "3d", "simulator"],
    description: "Start on foot, deliver parcels across a 3D city and work your way up to a Super Delivery Truck. Upgrade your ride and unlock five districts.",
    icon: "car",
    colors: ["#ff9d4d", "#e9661b"],
    url: "games/delivery-rush/",
    cover: "covers/delivery-rush.jpg",
    isNew: true
  },
  {
    // The game's files are in games/turbo-town/ in this repository. Players sign in with
    // their Hub CLP Chat account; the game server is turbotown-79-72-86-205.nip.io.
    id: "turbo-town",
    title: "Turbo Town",
    category: "Racing",
    tags: ["racing", "f1", "le mans", "race cars", "drift", "items", "grand prix", "time trials", "free roam", "city", "multiplayer", "online", "friends", "chat", "3d", "racing bros"],
    description: "Chunky arcade racing with real F1 and Le Mans cars. Race your friends online or cruise around Turbo City.",
    icon: "car",
    colors: ["#ffd23f", "#2fb6ff"],
    url: "games/turbo-town/",
    cover: "covers/turbo-town.jpg",
    isNew: true
  },
  {
    // LB Simulator. The files are in games/uk-simulator/ in this repository: the real Leighton
    // Buzzard from OpenStreetMap and Environment Agency LiDAR. Online play, saves and chat use
    // Hub CLP Chat accounts through uksim-79-72-86-205.nip.io; guests can play without one.
    id: "lb-simulator",
    title: "LB Simulator",
    category: "Simulator",
    tags: ["leighton buzzard", "linslade", "driving", "car", "scooter", "e-scooter", "kukirin", "bike", "dirt bike", "quad", "open world", "simulator", "physics", "multiplayer", "online", "chat", "3d"],
    description: "Drive, ride and scoot around the real Leighton Buzzard and Linslade, built from real map and height data. Cars, bikes, Kukirin e-scooters, a dirt bike and a quad with realistic physics, deliveries, races, stunt jumps and online play with your Hub CLP Chat account.",
    icon: "car",
    colors: ["#3fb950", "#2f6fdf"],
    url: "games/uk-simulator/",
    cover: "covers/lb-simulator.jpg",
    isNew: true
  },
  {
    // The files are in games/lawn-mowing-simulator/ in this repository. Offline only: progress is
    // saved in the player's browser (no accounts, no server).
    id: "lawn-mowing-simulator",
    title: "Lawn Mowing Simulator",
    category: "Simulator",
    tags: ["lawn", "mowing", "mower", "grass", "garden", "career", "upgrades", "pets", "golf", "relaxing", "simulator", "3d"],
    description: "Mow gardens, parks, a sports field and a golf course with five mowers, from a push mower to a zero-turn. Earn money, buy upgrades, hats and pets, and build up your own lawn care business.",
    icon: "star",
    colors: ["#5cc93b", "#2f8f2a"],
    url: "games/lawn-mowing-simulator/",
    cover: "covers/lawn-mowing-simulator.jpg",
    isNew: true
  },
  {
    // The files are in games/pressure-washer-simulator/ in this repository. Offline only: progress is
    // saved in the player's browser (no accounts, no server).
    id: "pressure-washer-simulator",
    title: "Pressure Washer Simulator",
    category: "Simulator",
    tags: ["pressure washer", "power wash", "washing", "cleaning", "satisfying", "jobs", "upgrades", "relaxing", "simulator", "3d"],
    description: "Blast the grime off a driveway, a patio, a tagged van, a chip shop, a boat and a skate park. Get paid, buy a bigger tank, more pressure and a surface cleaner, and make Britain sparkle.",
    icon: "bubbles",
    colors: ["#3fb4ff", "#1466e0"],
    url: "games/pressure-washer-simulator/",
    cover: "covers/pressure-washer-simulator.jpg",
    isNew: true
  },
  {
    // Drift!. The files are in games/drift/ in this repository. Players sign in with their Hub CLP
    // Chat account; the game server is drift-79-72-86-205.nip.io (user service drift, port 10008).
    id: "drift",
    title: "Drift!",
    category: "Racing",
    tags: ["drift", "drifting", "cars", "tandem", "free roam", "open world", "coast", "tyre smoke", "multiplayer", "online", "rooms", "chat", "3d"],
    description: "Slide round a sunny seaside county with up to 20 friends: a coast road, village lanes, hairpins, the docks and an airfield. A BMW M4, an F1 car and a big truck, all free, drift assists you can switch off, tyre smoke and loose bonnets and doors. Sign in with your Hub CLP Chat account.",
    icon: "car",
    colors: ["#ff5a1f", "#15213b"],
    url: "games/drift/",
    cover: "covers/drift.jpg",
    isNew: true
  },
  {
    // Gridline Karting. The files are in games/gridline-karting/ in this repository. Solo play needs no
    // account; online rooms and leaderboards use Hub CLP Chat accounts through
    // karting-79-72-86-205.nip.io (user service gridline, port 10014).
    id: "gridline-karting",
    title: "Gridline Karting",
    category: "Racing",
    tags: ["karting", "go kart", "go-kart", "kart", "racing", "indoor", "outdoor", "time trial", "ghost", "championship", "pit stop", "rain", "multiplayer", "online", "rooms", "chat", "3d"],
    description: "Realistic go-karting with petrol karts outdoors, electric karts indoors and a hybrid kart that does both. Race the AI, chase your ghost in Time Trial, run a championship or race your friends online.",
    icon: "car",
    colors: ["#c8f031", "#15181c"],
    url: "games/gridline-karting/",
    cover: "covers/gridline-karting.jpg",
    isNew: true
  },
  {
    // Pizza Place Simulator. The files are in games/pizza-place/ in this repository. Offline (solo) play
    // needs no account; online play uses Hub CLP Chat accounts through pizzaplace-79-72-86-205.nip.io
    // (user service pizzaplace, port 10016). Source: Claude Work\pizza-place.
    id: "pizza-place",
    title: "Pizza Place Simulator",
    category: "Simulator",
    tags: ["pizza", "restaurant", "cooking", "cook", "cashier", "delivery", "job", "work", "roleplay", "house", "build", "multiplayer", "online", "3d"],
    description: "Work in a busy pizza restaurant with friends: take orders, bake and box pizzas, drive deliveries across town and keep the kitchen stocked. Get paid for the work you do and decorate your own house.",
    icon: "star",
    colors: ["#e2483d", "#ffcc3f"],
    url: "games/pizza-place/",
    cover: "covers/pizza-place.jpg",
    isNew: true
  },
  {
    // Sahur Chess. The files are in games/sahur-chess/ in this repository. Bots, pass-and-play, analysis and
    // reviews run in the browser with no account; online play uses Hub CLP Chat accounts (guests can play
    // casual) through sahurchess-79-72-86-205.nip.io (user service sahurchess, port 10018). Source: Claude Work\chess.
    id: "sahur-chess",
    title: "Sahur Chess",
    category: "Board",
    tags: ["chess", "board", "strategy", "online", "multiplayer", "rated", "rating", "elo", "bots", "friends", "invite", "review", "analysis", "puzzle", "2 player"],
    description: "Play chess online with your Hub CLP account: rated matches against players near your rating, invite links for friends, or 14 bots from beginner to master. Every move gets a rating, and a coach reviews your match afterwards.",
    icon: "crown",
    colors: ["#f4b740", "#161618"],
    url: "games/sahur-chess/",
    cover: "covers/sahur-chess.jpg",
    featured: true,
    isNew: true
  },
  {
    // SLIP STREAM. The files are in games/slip-stream/ in this repository. Offline for now: designs and best laps are
    // saved in the player's browser (no accounts, no server). Source: Claude Work\slip-stream. Car model: Formula F226
    // by CarlosCG31 (CC BY), credited in the garage.
    id: "slip-stream",
    title: "Slip Stream",
    category: "Racing",
    tags: ["slip stream", "slipstream", "f1", "formula 1", "2026", "race car", "design", "draw", "build", "aero", "aerodynamics", "wind tunnel", "downforce", "livery", "paint", "time trial", "ghost", "wheel", "3d"],
    description: "Draw your own 2026 race car part by part, test it in a live wind tunnel, then hotlap Slip Stream Park against your ghost. The shape you draw decides your drag and downforce.",
    icon: "car",
    colors: ["#22b8e8", "#0b0f16"],
    url: "games/slip-stream/",
    cover: "covers/slip-stream.jpg",
    isNew: true
  },
  {
    // Prop Panic. The files are in games/prop-panic/ in this repository. Guests and Hub CLP Chat accounts play online through
    // proppanic-79-72-86-205.nip.io (user service proppanic, port 10022). Source: Claude Work\prop-panic.
    id: "prop-panic",
    title: "Prop Panic",
    category: "Party",
    tags: ["prop panic", "hide and seek", "hide", "seek", "hiding", "props", "disguise", "party", "friends", "school", "multiplayer", "online", "rooms", "bots", "funny", "3d"],
    description: "Turn into a chair, a plant or a bin and hide in plain sight, or grab the Wobblaster and find the fakes before time runs out. Play online with anyone, or make a private room for your friends.",
    icon: "target",
    colors: ["#ff3b3b", "#2b6bff"],
    url: "games/prop-panic/",
    cover: "covers/prop-panic.jpg",
    isNew: true
  },
  {
    // Skidfire. The files are in games/skidfire/ in this repository. Online with Hub CLP accounts (or as a guest): the server is
    // skidfire-79-72-86-205.nip.io (port 10024 on the Oracle box). Five modes on two maps, bots, parties and chat. Source: Claude Work\skidfire.
    id: "skidfire",
    title: "Skidfire",
    category: "Shooter",
    tags: ["skidfire", "fps", "shooter", "first person", "multiplayer", "online", "bots", "party", "free for all", "team deathmatch", "gun game", "one shot", "bomb defusal", "slide", "sliding", "movement", "speed", "rifle", "sniper", "shotgun", "knife", "aim", "spillway", "dry dock", "3d"],
    description: "A fast first-person shooter where chaining slides makes you quicker, up to 150% speed, and moving never spoils your aim. Play online with up to 10 people (bots fill the empty places): Free-for-all, Team Deathmatch, Gun Game, One Shot and Bomb Defusal. Make a party with your friends and chat.",
    icon: "target",
    colors: ["#ff6a2b", "#0d1517"],
    url: "games/skidfire/",
    cover: "covers/skidfire.jpg",
    featured: 1,
    isNew: true
  }
];
