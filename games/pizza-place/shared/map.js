// Pizza Place Simulator - map layout (shared by browser and server).
// Units are metres. x = east, z = south (north is -z), y = up. Origin = middle of the restaurant.
// Yaw convention everywhere: forward = (sin yaw, cos yaw), so yaw 0 faces south (+z), PI faces north.
// Layout follows the user's diagram: drive-thru on the west, front parking (north), restaurant,
// supply dock, back parking, a ring road with houses A1-A3 / B1-B6 / C1-C3, gardens, and the
// supplier depot at the bottom of town.

const PI = Math.PI;
export const FACE = { N: PI, S: 0, E: PI / 2, W: -PI / 2 };

export const ISLAND = { minX: -150, maxX: 150, minZ: -100, maxZ: 230 };
export const BUILDING = { minX: -18, maxX: 18, minZ: -16, maxZ: 16, wallH: 5 };

// Asphalt areas [minX, minZ, maxX, maxZ] (also drawn on the mini map).
export const ROADS = [
  [-4.5, -100, 4.5, -42],      // north road (into town)
  [-24.5, -42, 20, -20],       // front car park
  [-24.5, -20, -19.5, 18],     // drive-thru lane
  [-24.5, 18, 20, 36],         // back car park
  [-4.5, 36, 4.5, 65.5],       // centre road (car park -> ring)
  [-89.5, 65.5, 89.5, 74.5],   // ring top
  [-89.5, 135.5, 89.5, 144.5], // ring bottom
  [-89.5, 74.5, -80.5, 135.5], // ring west
  [80.5, 74.5, 89.5, 135.5],   // ring east
  [-4.5, 74.5, 4.5, 135.5],    // centre road through the gardens
  [-4.5, 144.5, 4.5, 170],     // road to the depot
  [-32, 170, 32, 183],         // depot yard
  [89.5, 100.5, 150, 109.5],   // east road (out of town)
];

// ---- Houses (player homes AND delivery stops) -------------------------------------------------
// x, z = centre; face = yaw the front door looks towards. House is 12 m wide (local x) and
// 10 m deep (local z); the front wall is at local z = +5.
function H(id, x, z, face) { return { id, x, z, face }; }
export const HOUSES = [
  H('A1', -104, 86, FACE.E), H('A2', -104, 105, FACE.E), H('A3', -104, 124, FACE.E),
  H('B1', -17, 86, FACE.E),  H('B2', -17, 105, FACE.E),  H('B3', -17, 124, FACE.E),
  H('B4', 17, 86, FACE.W),   H('B5', 17, 105, FACE.W),   H('B6', 17, 124, FACE.W),
  H('C1', 104, 86, FACE.W),  H('C2', 104, 105, FACE.W),  H('C3', 104, 124, FACE.W),
];
export const HOUSE_BY_ID = Object.fromEntries(HOUSES.map(h => [h.id, h]));
export const HOUSE_SIZE = { w: 12, d: 10, wallH: 3.4 };

// Rotate a house-local point into the world (and back).
export function toWorld(h, lx, lz) {
  const c = Math.cos(h.face), s = Math.sin(h.face);
  return { x: h.x + lx * c + lz * s, z: h.z - lx * s + lz * c };
}
export function toLocal(h, wx, wz) {
  const dx = wx - h.x, dz = wz - h.z, c = Math.cos(h.face), s = Math.sin(h.face);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
// Delivery drop point = just outside the front door.
export function houseDoor(h) { return toWorld(h, 0, 6.6); }

// ---- Work spots inside the restaurant ---------------------------------------------------------
export const SPOTS = {
  spawn: { x: 0, z: -27, yaw: FACE.S },
  // tills: 0 and 1 on the counter, 2 = drive-thru window
  tills: [{ x: -7, z: -4.4, yaw: FACE.N }, { x: -2, z: -4.4, yaw: FACE.N }, { x: -16.4, z: -2.5, yaw: FACE.W }],
  tillCustomer: [{ x: -7, z: -7.5 }, { x: -2, z: -7.5 }],
  queue: [{ x: -4.5, z: -9.7 }, { x: -4.5, z: -11.1 }, { x: -4.5, z: -12.5 }, { x: -4.5, z: -13.9 },
          { x: -3, z: -14.9 }, { x: -1.4, z: -14.9 }],
  pickupTray: { x: 7.4, z: -5.7 },
  pickup: { x: 7.4, z: -7.5 },
  prep: { x: -1, z: 0.3 },
  cooks: [{ x: -3, z: -1.25, yaw: FACE.S }, { x: 1, z: -1.25, yaw: FACE.S }],
  ovens: [{ x: -7.5, z: 5.1 }, { x: -5, z: 5.1 }, { x: -2.5, z: 5.1 }, { x: 0, z: 5.1 }],
  rack: { x: 3.6, z: 4.9 },
  boxTable: { x: 8.2, z: 0.75 },
  boxers: [{ x: 6.8, z: -0.55, yaw: FACE.S }, { x: 9.6, z: -0.55, yaw: FACE.S }],
  shelf: { x: 15.4, z: 3.9 },          // stand here to take delivery orders
  shelfRack: { x: 15.4, z: 5.2 },
  dock: { x: 2, z: 20.5 },             // supplier trucks unload here (outside the roller door)
  depot: [{ x: -8, z: 175 }, { x: 8, z: 175 }],
  office: { x: -13.5, z: 11 },
  doorOut: { x: 0, z: -18.6 }, doorIn: { x: 0, z: -14.4 }, busStop: { x: 9, z: -45 },
  // job clock-in boards (walk up and press E)
  boards: {
    cashier: { x: -10.6, z: -4.5 }, cook: { x: -6.6, z: -1.7 }, boxer: { x: 12.2, z: -1.4 },
    delivery: { x: 16.7, z: 1.4 }, supplier: { x: -7.6, z: 11.5 }, manager: { x: -11.2, z: 13 },
  },
};

// Dining tables (customers wait here); two seats per table, north and south side.
export const TABLES = [[-14.5, -12.6], [-14.5, -8.9], [-10.6, -12.6], [5, -12.6], [9.5, -12.6], [14, -12.6], [11.6, -9.4], [15.6, -9.4]];
export const SEATS = [];
for (const [x, z] of TABLES) { SEATS.push({ x, z: z - 1.05, yaw: FACE.S }); SEATS.push({ x, z: z + 1.05, yaw: FACE.N }); }

// How close you must be (metres) to use something. The server checks these.
export const RANGE = { till: 2.4, cook: 7.5, box: 5.5, shelf: 3.8, door: 4.5, depot: 11, dock: 10, board: 3.2,
                       vehicle: 5, house: 9.5, office: 6 };

// Job vehicles and where they park.
export const VEHICLES = [
  { id: 'car1', type: 'car', x: -21, z: 31.5, yaw: FACE.N },
  { id: 'car2', type: 'car', x: -16.5, z: 31.5, yaw: FACE.N },
  { id: 'car3', type: 'car', x: -12, z: 31.5, yaw: FACE.N },
  { id: 'car4', type: 'car', x: -7.5, z: 31.5, yaw: FACE.N },
  { id: 'truck1', type: 'truck', x: 10.5, z: 31, yaw: FACE.N },
  { id: 'truck2', type: 'truck', x: 16, z: 31, yaw: FACE.N },
];
export const VEHICLE_JOB = { car: 'delivery', truck: 'supplier' };

// ---- Routes for computer-driven vehicles (visual only) ----------------------------------------
// Drive-thru cars follow this one path from the north road, through the lane, and out of town east.
export const DRIVE_PATH = [
  { x: -2.2, z: -170 }, { x: -2.2, z: -44 }, { x: -22, z: -39 }, { x: -22, z: 24 }, { x: -2.2, z: 29 },
  { x: -2.2, z: 72.2 }, { x: 82.8, z: 72.2 }, { x: 82.8, z: 107.2 }, { x: 152, z: 107.2 },
];
export const DRIVE_WINDOW_Z = -2.5;         // car stops here at the window
export const DRIVE_SLOT_GAP = 7;            // queue spacing behind it

// Centre-line route from the back car park to a house (NPC delivery) or the depot (NPC supplier).
export function routeTo(target) {
  const pts = [{ x: -6, z: 27 }, { x: 0, z: 31 }, { x: 0, z: 70 }];
  if (target === 'depot') { pts.length = 2; pts.push({ x: 0, z: 172 }); return pts; }
  const h = HOUSE_BY_ID[target];
  if (!h) return pts;
  if (h.id[0] === 'B') { pts.push({ x: 0, z: h.z }); }
  else { const rx = h.id[0] === 'A' ? -85 : 85; pts.push({ x: rx, z: 70 }, { x: rx, z: h.z }); }
  return pts;
}
export function pathLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return L;
}

export function dist2(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; }
export function near(a, b, r) { return dist2(a, b) <= r * r; }
