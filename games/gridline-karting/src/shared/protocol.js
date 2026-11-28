// Gridline Karting - messages between the game and the server (shared by both).
// JSON messages for rooms, chat and race control; small binary packets for kart positions.
export const PROTOCOL_VERSION = 1;

export const LIMITS = {
  maxRooms: 40,
  maxPlayers: 8,
  roomName: 24,
  chatLen: 160,
  sendHz: 20,
  loadTimeoutMs: 30000,
  lightsDelayMs: 2500,        // after everyone has loaded, the countdown starts this much later
  finishTimeoutMs: 45000,     // after the winner, everyone else has this long
};

// Binary kart state: one packet per kart (players send their own, the room leader also sends the AI karts)
export const BIN = { STATE: 1 };
export const STATE_BYTES = 44;
// layout: u8 type, u8 slot, u8 flags, i8 steer*100, u32 serverTime (set by the server),
// f32 x, y, z, yaw, vx, vz, progress, f32 finishMs (or -1), u16 rpm/4, u8 laps, u8 compound
export const FLAG = { PIT: 1, FINISHED: 2, GHOST: 4, SERVICING: 8, OFF: 16 };
export const COMPOUNDS = ['slick', 'wet', 'indoor', 'allround'];

export function packState(view, slot, k, now = 0) {
  view.setUint8(0, BIN.STATE);
  view.setUint8(1, slot);
  view.setUint8(2, k.flags || 0);
  view.setInt8(3, Math.max(-127, Math.min(127, Math.round((k.steer || 0) * 100))));
  view.setUint32(4, now >>> 0, true);
  view.setFloat32(8, k.x, true); view.setFloat32(12, k.y, true); view.setFloat32(16, k.z, true);
  view.setFloat32(20, k.yaw, true); view.setFloat32(24, k.vx, true); view.setFloat32(28, k.vz, true);
  view.setFloat32(32, k.progress || 0, true);
  view.setFloat32(36, k.finishMs == null ? -1 : k.finishMs, true);
  view.setUint16(40, Math.max(0, Math.min(65535, Math.round((k.rpm || 0) / 4))), true);
  view.setUint8(42, Math.max(0, Math.min(255, k.laps || 0)));
  view.setUint8(43, Math.max(0, COMPOUNDS.indexOf(k.compound)));
}

export function unpackState(view, out = {}) {
  out.slot = view.getUint8(1);
  out.flags = view.getUint8(2);
  out.steer = view.getInt8(3) / 100;
  out.time = view.getUint32(4, true);
  out.x = view.getFloat32(8, true); out.y = view.getFloat32(12, true); out.z = view.getFloat32(16, true);
  out.yaw = view.getFloat32(20, true); out.vx = view.getFloat32(24, true); out.vz = view.getFloat32(28, true);
  out.progress = view.getFloat32(32, true);
  const f = view.getFloat32(36, true); out.finishMs = f < 0 ? null : f;
  out.rpm = view.getUint16(40, true) * 4;
  out.laps = view.getUint8(42);
  out.compound = COMPOUNDS[view.getUint8(43)] || 'slick';
  return out;
}
