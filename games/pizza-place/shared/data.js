// Pizza Place Simulator - shared game data.
// Used by BOTH the browser and the Node server, so keep it plain data (no DOM, no three.js).
// To add a new job later: add it to JOBS + JOB_ORDER here, add its rules in sim.js (search "JOB HOOK"),
// and its panel in src/ui/panels.js. See docs/ADDING-A-JOB.md.

// ---- Menu -------------------------------------------------------------------------------------
// Every pizza is dough + sauce + cheese, plus at most one topping.
export const PIZZAS = {
  cheese:    { name: 'Cheese',    topping: null },
  pepperoni: { name: 'Pepperoni', topping: 'pepperoni' },
  veggie:    { name: 'Veggie',    topping: 'veggies' },
  hawaiian:  { name: 'Hawaiian',  topping: 'pineapple' },
};
export const PIZZA_LIST = Object.keys(PIZZAS);

export const DRINKS = {
  cola:   { name: 'Cola',       color: '#6b3a1f' },
  lemon:  { name: 'Lemon Fizz', color: '#e8d93a' },
  orange: { name: 'Orange Pop', color: '#f08a24' },
};
export const DRINK_LIST = Object.keys(DRINKS);

// ---- Stock (the supplier refills these) -------------------------------------------------------
export const STOCK_ITEMS = ['dough', 'sauce', 'cheese', 'pepperoni', 'veggies', 'pineapple', 'drinks', 'boxes'];
export const STOCK_INFO = {
  dough:     { name: 'Dough',     color: '#f1dcae' },
  sauce:     { name: 'Sauce',     color: '#d8402e' },
  cheese:    { name: 'Cheese',    color: '#f6c945' },
  pepperoni: { name: 'Pepperoni', color: '#b3262a' },
  veggies:   { name: 'Veggies',   color: '#4f9e3a' },
  pineapple: { name: 'Pineapple', color: '#f2e15b' },
  drinks:    { name: 'Drinks',    color: '#3a8fd8' },
  boxes:     { name: 'Boxes',     color: '#d9b98a' },
};
export const STOCK = { start: 24, max: 60, perCrate: 10, truckCrates: 6, lowAt: 8 };

// ---- Jobs -------------------------------------------------------------------------------------
// color = uniform shirt colour, hat = which hat model the character wears.
export const JOBS = {
  cashier:  { name: 'Cashier',  color: 0xd9423a, hat: 'cap',  hatColor: 0xd9423a,
              desc: 'Take orders at the counter tills and the drive-thru window.' },
  cook:     { name: 'Cook',     color: 0xf2efe6, ui: 0xd9a520, hat: 'chef', hatColor: 0xffffff,
              desc: 'Build pizzas from the order screen, bake them, pull them out before they burn.' },
  boxer:    { name: 'Boxer',    color: 0xef8f2f, hat: 'band', hatColor: 0x7a3e12,
              desc: 'Fold boxes, pack the pizzas (and drinks) and send them out.' },
  delivery: { name: 'Delivery', color: 0x2f74d0, hat: 'cap',  hatColor: 0x1d4f97,
              desc: 'Drive boxed orders to houses around town and collect tips.' },
  supplier: { name: 'Supplier', color: 0x4d8f3e, hat: 'hard', hatColor: 0xf3c11b,
              desc: 'Truck ingredient crates from the depot to the supply dock.' },
  manager:  { name: 'Manager',  color: 0x2b2e3b, hat: 'none', hatColor: 0x000000,
              desc: 'Voted in by everyone. Check on staff, give bonuses, keep things moving.' },
};
export const JOB_ORDER = ['cashier', 'cook', 'boxer', 'delivery', 'supplier', 'manager'];
// Colour for UI text/badges (the cook's white uniform is too light for labels).
export function jobUi(job) { const J = JOBS[job]; return J ? '#' + (J.ui ?? J.color).toString(16).padStart(6, '0') : '#9aa3ad'; }
// Jobs that NPC helpers cover when nobody has them (manager is never an NPC).
export const NPC_JOBS = ['cashier', 'cook', 'boxer', 'delivery', 'supplier'];

// Short tutorial shown the first time someone takes each job.
export const TUTORIALS = {
  cashier: ['Stand behind a till (counter or drive-thru window).',
            'Read what the customer wants in their speech bubble.',
            'Press the matching pizza and drink, then Ring it up.',
            'Wrong orders annoy customers, and two mistakes send them home.'],
  cook:    ['Tickets on the order screen show which pizzas are needed.',
            'Dough, then sauce, then cheese, then one topping (or none for cheese).',
            'Put it in a free oven. It is ready when the light turns green.',
            'Take it out before it burns. Burnt pizzas have to be made again.'],
  boxer:   ['Cooked pizzas land on the warm rack next to the ovens.',
            'Fold a box (tap the flaps), pick a pizza, add a drink if the ticket has one.',
            'Send it: delivery orders go to the shelf, counter orders to the pickup tray.'],
  delivery:['Take boxed orders from the delivery shelf (up to 4).',
             'Hop in a delivery car in the back car park (E).',
             'Drive to the house numbers shown on screen and the mini map.',
             'Walk to the door and press E to hand it over. Faster means bigger tips.'],
  supplier:['Watch the stock levels. Empty stock stops the kitchen.',
             'Take a truck from the back car park (E) and drive to the depot at the bottom of town.',
             'Stop at a loading bay and pick up to 6 crates.',
             'Back the truck up to the supply dock door and unload.'],
  manager: ['You were voted in. Open the Staff panel from the top bar.',
            'Give bonuses from your budget to people working hard.',
            'Send people on break if they have been idle for a long time.',
            'Your term ends after 10 minutes, or earlier if everyone votes you out.'],
};

// ---- Timings (seconds) ------------------------------------------------------------------------
export const T = {
  ovenReady: 9,           // pizza can come out
  ovenBurn: 21,           // pizza is burnt
  payEvery: 180,          // paycheck interval
  customerEvery: [16, 28],
  carEvery: [32, 52],
  deliveryEvery: [28, 42],
  customerPatience: 320,
  carPatience: 260,
  deliveryExpire: 600,
  maxQueue: 6,
  maxCars: 3,
  maxDeliveries: 6,
  maxActiveOrders: 16,
  npc: { cashier: [6, 10], cook: [13, 18], boxer: [8, 12], deliverySpeed: 8, supplierSpeed: 7 },
  managerTerm: 600,
  vote: 30,
  voteOutCooldown: 120,
  idleBreak: 90,          // manager may send someone on break after this long without work
  away: 120,              // no input at all for this long = away
  dayLength: 960,         // full day/night cycle
};

// ---- Pay --------------------------------------------------------------------------------------
export const PAY = {
  perPoint: 6,                     // $ per work point at payday
  points: { cashier: 3, cook: 4, boxer: 3, delivery: 5, crate: 2, manager: 3 },
  tip: { base: 16, perMinute: 3, min: 5, extra: 5 },
  startMoney: 150,
  bonusAmounts: [25, 50, 100],
  managerBudget: 300,
};

// ---- Houses & furniture -----------------------------------------------------------------------
export const HOUSE_PRICE = 250;
export const PAINT_PRICE = 40;
export const PAINTS = [0xf2d6a8, 0xe9a3a0, 0x9fcbe9, 0xb7dca0, 0xf2e27c, 0xc8a9e4, 0xeeeeee, 0xb87458];
export const MAX_ITEMS = 80;
export const GRID = 0.5;                     // furniture snaps to half-metre steps
export const HOUSE_INNER = { x: 5.5, z: 4.5 }; // furniture must stay within +-x, +-z (house local space)

// parts: [x, y, z, w, h, d, colour] in metres, y = bottom of the part, item faces +z.
// size: footprint [w, d]; flat items (rugs) may sit under other items.
export const FURNITURE = {
  bed: { name: 'Bed', price: 120, size: [2, 3], parts: [
    [0, 0, 0, 2, 0.4, 3, 0x8a5a32], [0, 0.4, 0.15, 1.9, 0.22, 2.6, 0xf4f4f4], [0, 0.62, 0.45, 1.94, 0.07, 1.9, 0x4a78c8],
    [0, 0.62, -1.0, 1.3, 0.16, 0.5, 0xffffff], [0, 0, -1.45, 2, 1.1, 0.1, 0x6b4223]] },
  sofa: { name: 'Sofa', price: 90, size: [2.5, 1], parts: [
    [0, 0, 0, 2.5, 0.42, 1, 0xc0504d], [0, 0.42, -0.36, 2.5, 0.55, 0.28, 0xa8423f], [-1.12, 0.42, 0.06, 0.26, 0.28, 0.88, 0xa8423f],
    [1.12, 0.42, 0.06, 0.26, 0.28, 0.88, 0xa8423f], [0, 0.42, 0.1, 1.98, 0.12, 0.72, 0xd56a65]] },
  armchair: { name: 'Armchair', price: 45, size: [1, 1], parts: [
    [0, 0, 0, 1, 0.42, 1, 0x3f7f6a], [0, 0.42, -0.36, 1, 0.6, 0.28, 0x346a58], [-0.4, 0.42, 0.06, 0.2, 0.26, 0.88, 0x346a58],
    [0.4, 0.42, 0.06, 0.2, 0.26, 0.88, 0x346a58]] },
  coffeetable: { name: 'Coffee table', price: 30, size: [1.5, 1], parts: [
    [0, 0.36, 0, 1.4, 0.08, 0.8, 0x9b6b3d], [-0.6, 0, -0.3, 0.08, 0.36, 0.08, 0x6e4a2a], [0.6, 0, -0.3, 0.08, 0.36, 0.08, 0x6e4a2a],
    [-0.6, 0, 0.3, 0.08, 0.36, 0.08, 0x6e4a2a], [0.6, 0, 0.3, 0.08, 0.36, 0.08, 0x6e4a2a]] },
  table: { name: 'Dining table', price: 50, size: [1.5, 1.5], parts: [
    [0, 0.72, 0, 1.4, 0.08, 1.4, 0xa8763f], [0, 0.04, 0, 0.18, 0.68, 0.18, 0x7a5230], [0, 0, 0, 0.8, 0.05, 0.8, 0x7a5230]] },
  chair: { name: 'Chair', price: 15, size: [0.5, 0.5], parts: [
    [0, 0.42, 0, 0.46, 0.06, 0.46, 0xa8763f], [-0.19, 0, -0.19, 0.06, 0.42, 0.06, 0x7a5230], [0.19, 0, -0.19, 0.06, 0.42, 0.06, 0x7a5230],
    [-0.19, 0, 0.19, 0.06, 0.42, 0.06, 0x7a5230], [0.19, 0, 0.19, 0.06, 0.42, 0.06, 0x7a5230], [0, 0.48, -0.2, 0.46, 0.5, 0.06, 0xa8763f]] },
  bookshelf: { name: 'Bookshelf', price: 60, size: [1.5, 0.5], parts: [
    [0, 0, -0.19, 1.5, 1.9, 0.06, 0x7a4e2b], [-0.72, 0, 0, 0.06, 1.9, 0.44, 0x8a5a32], [0.72, 0, 0, 0.06, 1.9, 0.44, 0x8a5a32],
    [0, 0, 0, 1.44, 0.06, 0.44, 0x8a5a32], [0, 0.62, 0, 1.44, 0.05, 0.44, 0x8a5a32], [0, 1.24, 0, 1.44, 0.05, 0.44, 0x8a5a32],
    [0, 1.86, 0, 1.5, 0.06, 0.44, 0x8a5a32], [-0.4, 0.06, 0.02, 0.5, 0.42, 0.3, 0x3c6fb4], [0.25, 0.06, 0.02, 0.6, 0.36, 0.3, 0xc94a3f],
    [-0.2, 0.67, 0.02, 0.9, 0.4, 0.3, 0x5a9e4b], [0.45, 0.67, 0.02, 0.35, 0.44, 0.3, 0xe0b23c], [0, 1.29, 0.02, 1.1, 0.38, 0.3, 0x7f5bb5]] },
  lamp: { name: 'Floor lamp', price: 20, size: [0.5, 0.5], parts: [
    [0, 0, 0, 0.36, 0.05, 0.36, 0x333333], [0, 0.05, 0, 0.06, 1.35, 0.06, 0x555555], [0, 1.32, 0, 0.46, 0.36, 0.46, 0xf6e7b0]] },
  plant: { name: 'Plant', price: 25, size: [0.5, 0.5], parts: [
    [0, 0, 0, 0.42, 0.4, 0.42, 0xb5651d], [0, 0.4, 0, 0.56, 0.46, 0.56, 0x3e9b45], [0, 0.86, 0, 0.36, 0.3, 0.36, 0x52b257]] },
  tv: { name: 'TV', price: 150, size: [1.5, 0.5], parts: [
    [0, 0, 0, 1.5, 0.5, 0.45, 0x3b3b3b], [0, 0.5, -0.05, 0.3, 0.06, 0.2, 0x222222], [0, 0.56, -0.05, 1.3, 0.76, 0.08, 0x151515],
    [0, 0.61, -0.005, 1.18, 0.66, 0.02, 0x3d79b8]] },
  rug: { name: 'Rug', price: 35, size: [2, 1.5], flat: true, parts: [
    [0, 0, 0, 2, 0.03, 1.5, 0xc85a54], [0, 0.03, 0, 1.6, 0.012, 1.1, 0xe9c46a]] },
  fridge: { name: 'Fridge', price: 110, size: [1, 1], parts: [
    [0, 0, -0.05, 0.9, 1.9, 0.8, 0xe8eef2], [0, 1.2, 0.36, 0.86, 0.02, 0.01, 0xa9b2ba], [0.33, 0.8, 0.37, 0.05, 0.36, 0.05, 0x8a9399],
    [0.33, 1.35, 0.37, 0.05, 0.3, 0.05, 0x8a9399]] },
  stove: { name: 'Stove', price: 100, size: [1, 1], parts: [
    [0, 0, -0.05, 0.94, 0.9, 0.8, 0xd8dde0], [0, 0.9, -0.05, 0.94, 0.04, 0.8, 0x222222], [-0.22, 0.94, -0.2, 0.26, 0.02, 0.26, 0x555555],
    [0.22, 0.94, -0.2, 0.26, 0.02, 0.26, 0x555555], [-0.22, 0.94, 0.12, 0.26, 0.02, 0.26, 0x555555],
    [0.22, 0.94, 0.12, 0.26, 0.02, 0.26, 0x555555], [0, 0.22, 0.355, 0.62, 0.36, 0.01, 0x2c2c2c]] },
  counter: { name: 'Kitchen counter', price: 40, size: [1, 1], parts: [
    [0, 0, -0.05, 1, 0.86, 0.8, 0xf2efe6], [0, 0.86, -0.05, 1, 0.06, 0.86, 0x6b6b6b], [0, 0.3, 0.36, 0.5, 0.03, 0.01, 0x999999]] },
  wardrobe: { name: 'Wardrobe', price: 80, size: [1.5, 1], parts: [
    [0, 0, -0.1, 1.5, 2, 0.7, 0x7b4a2a], [0, 0.05, 0.255, 0.03, 1.9, 0.01, 0x4a2c18], [-0.12, 0.95, 0.27, 0.05, 0.3, 0.04, 0xd6b45a],
    [0.12, 0.95, 0.27, 0.05, 0.3, 0.04, 0xd6b45a]] },
  desk: { name: 'Desk + computer', price: 55, size: [1.5, 1], parts: [
    [0, 0.72, 0, 1.5, 0.06, 0.8, 0xc4a070], [-0.68, 0, 0, 0.08, 0.72, 0.76, 0x8a6a40], [0.68, 0, 0, 0.08, 0.72, 0.76, 0x8a6a40],
    [0, 0.78, -0.2, 0.2, 0.08, 0.15, 0x222222], [0, 0.86, -0.22, 0.66, 0.42, 0.05, 0x1d1d1d], [0, 0.89, -0.195, 0.58, 0.34, 0.01, 0x3aa0d8],
    [0, 0.78, 0.15, 0.5, 0.02, 0.16, 0x333333]] },
  arcade: { name: 'Arcade machine', price: 250, size: [1, 1], parts: [
    [0, 0, -0.05, 0.8, 1.8, 0.8, 0x6a3fb5], [0, 1.0, 0.34, 0.62, 0.48, 0.03, 0x111111], [0, 1.05, 0.355, 0.54, 0.38, 0.01, 0x2ae6b6],
    [0, 1.56, 0.33, 0.72, 0.2, 0.06, 0xffcf3a], [0, 0.86, 0.45, 0.76, 0.08, 0.32, 0x222222], [-0.15, 0.94, 0.48, 0.06, 0.08, 0.06, 0xe23d3d]] },
  aquarium: { name: 'Aquarium', price: 200, size: [1.5, 0.5], parts: [
    [0, 0, 0, 1.5, 0.7, 0.46, 0x3b3b3b], [0, 0.7, 0, 1.46, 0.72, 0.44, 0x63b9e8], [0, 0.7, 0, 1.4, 0.08, 0.38, 0xe6d39a],
    [0.2, 1.02, 0.1, 0.16, 0.08, 0.04, 0xff8c1a], [-0.3, 1.12, -0.05, 0.14, 0.07, 0.04, 0xffe14d], [-0.5, 0.78, 0, 0.08, 0.3, 0.08, 0x3a9b45]] },
  piano: { name: 'Piano', price: 400, size: [1.5, 1], parts: [
    [0, 0, -0.2, 1.5, 1.25, 0.55, 0x1c1c1c], [0, 0.7, 0.22, 1.44, 0.08, 0.3, 0x1c1c1c], [0, 0.78, 0.2, 1.36, 0.04, 0.24, 0xffffff],
    [-0.62, 0, 0.25, 0.1, 0.7, 0.1, 0x1c1c1c], [0.62, 0, 0.25, 0.1, 0.7, 0.1, 0x1c1c1c]] },
  pizzaoven: { name: 'Home pizza oven', price: 300, size: [1, 1], parts: [
    [0, 0, 0, 1, 0.9, 1, 0xb5523b], [0, 0.9, 0, 0.8, 0.28, 0.8, 0xa64a35], [0, 0.22, 0.505, 0.5, 0.36, 0.01, 0x1a1a1a],
    [0.26, 1.18, -0.26, 0.18, 0.5, 0.18, 0x555555]] },
};
export const FURNITURE_LIST = Object.keys(FURNITURE);

// ---- Names & looks ----------------------------------------------------------------------------
export const SKIN_TONES = [0xf6d2b4, 0xeec39a, 0xd9a273, 0xb87a4b, 0x8d5a34, 0x5e3b22, 0xf3d9c2, 0xffcc99];
export const HAIR_COLORS = [0x2b1b10, 0x4a2c17, 0x7a4a22, 0xc9893d, 0xe8c66a, 0x1a1a1a, 0x9a3b1d, 0x7b7b7b];
export const PANTS_COLORS = [0x2f3b58, 0x3b3b3b, 0x5a4632, 0x1f4d3a, 0x2c2c4a, 0x55606b];
export const SHIRT_COLORS = [0x5aa9e6, 0xf2c14e, 0x8bc34a, 0xe56b6f, 0x9b72cf, 0x48c9b0, 0xf28c28, 0xffffff];

// Stable "random" look from a name, so a player always looks the same.
export function lookFromSeed(seed) {
  let h = 2166136261;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  const pick = (arr, shift) => arr[((h >>> shift) & 0xffff) % arr.length];
  return {
    skin: pick(SKIN_TONES, 0), hair: pick(HAIR_COLORS, 4), pants: pick(PANTS_COLORS, 8),
    shirt: pick(SHIRT_COLORS, 12), style: (h >>> 20) & 1,
  };
}
