/*
  SahurHub game list
  ==================
  This is the only file you need to edit to add, change or remove games.

  Each game is one { ... } block. Fields:
    id          short unique name, lowercase, no spaces (used to remember favorites)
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
                (the default), on SahurHub (play.html), or a new tab.
    newTabOnly  true for a game whose site refuses to be shown inside another page;
                it then always opens in a normal new tab.
    cover       optional cover picture, for example "covers/snowball-rush.jpg" (a file
                in the covers folder of this repository). Use a landscape 16:9 picture,
                1920 x 1080 or at least 1280 x 720, with the main thing in the middle:
                small spots (like the Recently Played row) only show the middle square.
                Without a cover the card shows the icon and colors instead.
    featured    true for the game shown in the big banner at the top. Pick one, or two to split the
                banner in half (side by side, stacked on narrow screens; the first in this list is on the left).
    featuredFit "full" to show the whole cover picture in the banner (on the right, with a
                blurred copy behind the text) instead of zooming in to fill it. Wider screens only.
    isNew       true to show a "NEW" badge

  The placeholder opsecs were removed on 2026-11-26; only real games are listed.
*/
window.SAHURHUB_GAMES = [
  {
    // The game's files are in games/f1-simulator/ in this repository.
    id: "f1-simulator",
    title: "F1 Simulator",
    category: "Racing",
    tags: ["f1", "formula 1", "cars", "monza", "3d", "simulator", "racing"],
    description: "Race the 2026 Formula 1 cars around Monza in 3D. Keyboard or controller.",
    icon: "car",
    colors: ["#e10600", "#1e1e2a"],
    url: "games/f1-simulator/",
    cover: "covers/f1-simulator.jpg",
    isNew: true
  },
  {
    // Runs on Google Apps Script; it allows being shown inside other pages.
    id: "snowball-rush",
    title: "Snowball Rush",
    category: "Simulator",
    tags: ["snow", "snowball", "simulator", "race", "pets", "upgrades", "3d", "winter"],
    description: "Train your snowball, race it down the hill and hatch pets. Unlock the Spooky and Candy worlds.",
    icon: "bubbles",
    colors: ["#7fd8ff", "#2f6bff"],
    url: "https://script.google.com/macros/s/AKfycbx6X9zeQagijDw4FZseqyrK8oMfDFWXzqFlO9WmKt4LOByaZ2ZxRH6igxqgcSet7KQe/exec",
    cover: "covers/snowball-rush.jpg",
    isNew: true
  },
  {
    // A Unity game hosted on jsDelivr (with Playgama ads); it allows being shown
    // inside other pages.
    id: "military-strike",
    title: "Military Strike",
    category: "Action",
    tags: ["military", "shooter", "fps", "guns", "army", "war", "sniper", "3d"],
    description: "A 3D first-person shooter. Pick your loadout, earn XP and unlock new guns like snipers and machine guns.",
    icon: "target",
    colors: ["#6b7a3a", "#252a17"],
    url: "https://cdn.jsdelivr.net/gh/maureenbev/service@c3ee9113a0cc37adb1e8e329fed4398ecb285142/lib/ms.svg",
    cover: "covers/military-strike.jpg",
    isNew: true
  },
  {
    // A Unity game on Google Apps Script (files from jsDelivr); it allows being
    // shown inside other pages.
    id: "dune-dash",
    title: "Dune Dash",
    category: "Arcade",
    tags: ["dunes", "desert", "ball", "one tap", "jump", "endless", "skins"],
    description: "Hold to speed down the dunes, let go to fly and hold again to dive. Unlock skins and beat challenges.",
    icon: "bolt",
    colors: ["#ffcf6e", "#1fb5bf"],
    url: "https://script.google.com/macros/s/AKfycbxif2sgdRNG-zqSFKUNZ60ZABnsdBYug037DeKlnuXY1XYyveJlFQK6YHpCX-KiWnC6/exec",
    cover: "covers/dune-dash.jpg",
    isNew: true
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
    // their SahurHub Chat account; the game server is turbotown-79-72-86-205.nip.io.
    id: "turbo-town",
    title: "Turbo Town",
    category: "Racing",
    tags: ["racing", "f1", "le mans", "race cars", "drift", "items", "grand prix", "time trials", "free roam", "city", "multiplayer", "online", "friends", "chat", "3d", "racing bros"],
    description: "Chunky arcade racing with real F1 and Le Mans cars. Race your friends online or cruise around Turbo City.",
    icon: "car",
    colors: ["#ffd23f", "#2fb6ff"],
    url: "games/turbo-town/",
    cover: "covers/turbo-town.jpg",
    featured: true,
    featuredFit: "full",
    isNew: true
  },
  {
    // LB Simulator. The files are in games/uk-simulator/ in this repository: the real Leighton
    // Buzzard from OpenStreetMap and Environment Agency LiDAR. Online play, saves and chat use
    // SahurHub Chat accounts through uksim-79-72-86-205.nip.io; guests can play without one.
    id: "lb-simulator",
    title: "LB Simulator",
    category: "Simulator",
    tags: ["leighton buzzard", "linslade", "driving", "car", "scooter", "e-scooter", "kukirin", "bike", "dirt bike", "quad", "open world", "simulator", "physics", "multiplayer", "online", "chat", "3d"],
    description: "Drive, ride and scoot around the real Leighton Buzzard and Linslade, built from real map and height data. Cars, bikes, Kukirin e-scooters, a dirt bike and a quad with realistic physics, deliveries, races, stunt jumps and online play with your SahurHub Chat account.",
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
    // Drift!. The files are in games/drift/ in this repository. Players sign in with their SahurHub
    // Chat account; the game server is drift-79-72-86-205.nip.io (user service drift, port 10008).
    id: "drift",
    title: "Drift!",
    category: "Racing",
    tags: ["drift", "drifting", "cars", "tandem", "free roam", "open world", "coast", "tyre smoke", "multiplayer", "online", "rooms", "chat", "3d"],
    description: "Slide round a sunny seaside county with up to 20 friends: a coast road, village lanes, hairpins, the docks and an airfield. 11 cars, all free, drift assists you can switch off, tyre smoke and loose bonnets and doors. Sign in with your SahurHub Chat account.",
    icon: "car",
    colors: ["#ff5a1f", "#15213b"],
    url: "games/drift/",
    cover: "covers/drift.jpg",
    isNew: true
  },
  {
    // Gridline Karting. The files are in games/gridline-karting/ in this repository. Solo play needs no
    // account; online rooms and leaderboards use SahurHub Chat accounts through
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
    // needs no account; online play uses SahurHub Chat accounts through pizzaplace-79-72-86-205.nip.io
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
    // reviews run in the browser with no account; online play uses SahurHub Chat accounts (guests can play
    // casual) through sahurchess-79-72-86-205.nip.io (user service sahurchess, port 10018). Source: Claude Work\chess.
    id: "sahur-chess",
    title: "Sahur Chess",
    category: "Board",
    tags: ["chess", "board", "strategy", "online", "multiplayer", "rated", "rating", "elo", "bots", "friends", "invite", "review", "analysis", "puzzle", "2 player"],
    description: "Play chess online with your SahurHub account: rated matches against players near your rating, invite links for friends, or 14 bots from beginner to master. Every move gets a rating, and a coach reviews your match afterwards.",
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
    // Prop Panic. The files are in games/prop-panic/ in this repository. Guests and SahurHub Chat accounts play online through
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
  }
];
