// Computer characters: walk-in customers (queue, order, sit, collect, leave) and NPC helpers who
// stand in for empty jobs. The server only says WHERE they should be ("queue slot 2", "seat 5"); each
// client walks them there itself, so this costs no network traffic.
import { SPOTS, SEATS, BUILDING } from '../../shared/map.js';
import { JOBS, PIZZAS, DRINKS } from '../../shared/data.js';

const inside = (p) => p.x > BUILDING.minX && p.x < BUILDING.maxX && p.z > BUILDING.minZ && p.z < BUILDING.maxZ;
const lookFromArr = (a) => ({ skin: a[0], hair: a[1], pants: a[2], shirt: a[3], style: a[4] });
const HELPER_LOOK = {
  cashier: { skin: 0xd9a273, hair: 0x2b1b10, pants: 0x2f3b58, shirt: 0, style: 1 },
  cook: { skin: 0xf6d2b4, hair: 0x7a4a22, pants: 0x3b3b3b, shirt: 0, style: 0 },
  boxer: { skin: 0xb87a4b, hair: 0x1a1a1a, pants: 0x5a4632, shirt: 0, style: 0 },
};

export class Npcs {
  constructor() { this.walkers = new Map(); this.first = true; this.helpers = []; }

  targetFor(c, st, slot, seat) {
    if (st === 'queue') return { ...SPOTS.queue[Math.min(slot, SPOTS.queue.length - 1)], yaw: Math.PI };
    if (st === 'till') return { ...SPOTS.tillCustomer[slot], yaw: 0 };
    if (st === 'wait') return seat >= 0 ? { ...SEATS[seat], sit: true } : { x: 4 + (c % 5) * 0.9, z: -8.6 - (c % 2) * 0.9, yaw: 0 };
    if (st === 'pickup') return { ...SPOTS.pickup, yaw: 0 };
    return { x: SPOTS.busStop.x + ((c * 7) % 5) - 2, z: SPOTS.busStop.z - 0.6, yaw: Math.PI, leave: true };
  }

  sync(g) {
    const seen = new Set();
    for (const row of g.cust) {
      const [id, look, p, d, st, slot, seat, mood, ordered, here] = row;
      seen.add(id);
      let w = this.walkers.get(id);
      const t = this.targetFor(id, st, slot, seat);
      if (!w) {
        const start = this.first ? t : { x: SPOTS.busStop.x + (id % 3) - 1, z: SPOTS.busStop.z - 1.2 };
        w = { id, x: start.x, z: start.z, yaw: Math.PI, look: lookFromArr(look), path: [], phase: Math.random() * 6, amt: 0, sit: false };
        this.walkers.set(id, w);
      }
      if (w.st !== st || w.slot !== slot || w.seat !== seat) {
        const prevMood = w.mood;
        w.st = st; w.slot = slot; w.seat = seat;
        const path = [];
        const inNow = inside(w), inTarget = inside(t);
        if (!inNow && inTarget) path.push(SPOTS.doorOut, SPOTS.doorIn);
        if (inNow && !inTarget) path.push(SPOTS.doorIn, SPOTS.doorOut);
        path.push(t);
        w.path = path; w.target = t; w.sit = false;
        if (st === 'leave') w.bubble = { text: mood > 0 ? 'Thanks, yum!' : 'Never again!', bad: mood < 0, until: performance.now() + 3500 };
        void prevMood;
      }
      if (mood < 0 && w.mood !== mood && st !== 'leave') w.bubble = { text: 'That is wrong!', bad: true, until: performance.now() + 2500 };
      w.mood = mood; w.want = { p, d }; w.ordered = ordered; w.here = here;
    }
    for (const id of [...this.walkers.keys()]) if (!seen.has(id)) this.walkers.delete(id);
    // helpers covering empty jobs
    this.helpers.length = 0;
    const N = g.npc || {};
    if (N.cashier) {
      const waiting = g.cust.find((c) => c[4] === 'till' && !c[8]);
      const car = g.cars.find((c) => c[5] === 'window' && !c[8]);
      const spot = waiting ? SPOTS.tills[waiting[5]] : car ? SPOTS.tills[2] : SPOTS.tills[0];
      this.helpers.push({ job: 'cashier', ...spot, anim: waiting || car ? 'work' : 'idle' });
    }
    if (N.cook) this.helpers.push({ job: 'cook', ...SPOTS.cooks[0], anim: g.orders.some((o) => o[6] === 'cook') ? 'work' : 'idle' });
    if (N.boxer) this.helpers.push({ job: 'boxer', ...SPOTS.boxers[0], anim: g.rack.length ? 'work' : 'idle' });
    this.first = false;
  }

  update(dt) {
    for (const w of this.walkers.values()) {
      const tgt = w.path[0];
      if (!tgt) { w.amt *= 0.8; if (w.target) w.yaw = lerpYaw(w.yaw, w.target.yaw ?? w.yaw, dt * 6); w.sit = !!w.target?.sit; continue; }
      const dx = tgt.x - w.x, dz = tgt.z - w.z, d = Math.hypot(dx, dz), sp = 2.9;
      if (d < 0.12) { w.path.shift(); continue; }
      const step = Math.min(d, sp * dt);
      w.x += (dx / d) * step; w.z += (dz / d) * step;
      w.yaw = lerpYaw(w.yaw, Math.atan2(dx, dz), dt * 10);
      w.amt = Math.min(1, w.amt + dt * 6); w.phase += sp * dt * 1.7;
    }
    // smooth helper movement between tills
    this.helperPos ||= {};
    for (const h of this.helpers) {
      const tx = h.tx ?? (h.tx = h.x), tz = h.tz ?? (h.tz = h.z);
      const prev = this.helperPos[h.job] || (this.helperPos[h.job] = { x: tx, z: tz });
      prev.x += (tx - prev.x) * Math.min(1, dt * 3); prev.z += (tz - prev.z) * Math.min(1, dt * 3);
      h.x = prev.x; h.z = prev.z;
    }
  }

  draw(crowd, t, out) {
    for (const w of this.walkers.values()) {
      const sitting = w.sit && !w.path.length;
      crowd.add({ x: w.x, y: sitting ? -0.12 : 0.12, z: w.z, yaw: w.yaw, phase: w.phase, amt: w.amt, anim: sitting ? 'sit' : (w.amt > 0.2 ? 'walk' : 'idle'),
                  look: w.look, t, carry: w.st === 'leave' && w.mood > 0 ? 1 : 0 });
      if (w.st === 'till' && !w.ordered && w.here && !w.path.length) out.push({ x: w.x, y: 2.5, z: w.z, kind: 'order', want: w.want, id: w.id });
      else if (w.bubble && performance.now() < w.bubble.until) out.push({ x: w.x, y: 2.5, z: w.z, kind: w.bubble.bad ? 'bad' : 'good', text: w.bubble.text });
    }
    for (const h of this.helpers) {
      const J = JOBS[h.job];
      crowd.add({ x: h.x, y: 0.12, z: h.z, yaw: h.yaw, anim: h.anim, look: HELPER_LOOK[h.job], shirt: J.color, hat: J.hat, hatColor: J.hatColor, t, phase: 0, amt: 0 });
      out.push({ x: h.x, y: 2.35, z: h.z, kind: 'helper', text: `${J.name} helper` });
    }
  }
}

function lerpYaw(a, b, k) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * Math.min(1, k); }

export function wantText(want) {
  return `${PIZZAS[want.p].name} pizza${want.d ? ' + ' + DRINKS[want.d].name : ''}`;
}
