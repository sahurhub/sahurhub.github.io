// Pizza Place Simulator - the game rules ("simulation").
// The SAME class runs on the Node server (online: it is the only thing allowed to change money, stock,
// orders and jobs) and in the browser (offline mode). Clients only send requests ("I pressed Ring it up");
// the sim checks them (right job? close enough? enough stock?) and then changes the state.
//
// Host hooks:  send(id, msg)  broadcast(msg)  save(profile)  dev (bool: allow debug messages)
// Host calls:  addPlayer(id, profile)  removePlayer(id)  handle(id, msg)  update(dt) about 20 times a second.
//
// Messages the sim sends:  welcome, g (shared game state), s (positions), roster, houses, me (private),
// ev (events: toast, tip, pay, ...), err (action refused), chat.

import {
  PIZZAS, PIZZA_LIST, DRINKS, DRINK_LIST, STOCK_ITEMS, STOCK_INFO, STOCK, JOBS, NPC_JOBS, T, PAY,
  HOUSE_PRICE, PAINT_PRICE, PAINTS, MAX_ITEMS, HOUSE_INNER, FURNITURE, lookFromSeed,
} from './data.js';
import {
  SPOTS, RANGE, HOUSES, HOUSE_BY_ID, houseDoor, VEHICLES, VEHICLE_JOB, SEATS, ISLAND, routeTo, pathLength,
  near, dist2,
} from './map.js';
import { filterText } from './filter.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;
const lookArr = (L) => [L.skin, L.hair, L.pants, L.shirt, L.style];
const TOPPING_PIZZA = { pepperoni: 'pepperoni', veggies: 'veggie', pineapple: 'hawaiian' };

export class Sim {
  constructor(hooks) {
    this.hooks = hooks;
    this.t = 0;
    this.players = new Map();
    this.stock = Object.fromEntries(STOCK_ITEMS.map((k) => [k, STOCK.start]));
    this.orders = [];
    this.nextOrderId = 1;
    this.orderNum = 0;
    this.ovens = [null, null, null, null];
    this.prep = [{ layers: [], by: null }, { layers: [], by: null }];
    this.rack = [];                                   // cooked pizzas waiting for a box {o, p}
    this.boxes = [0, 1].map(() => ({ f: false, o: null, d: false, by: null }));
    this.shelf = [];                                  // boxed delivery orders (ids)
    this.pickup = [];                                 // boxed counter / drive-thru orders (ids)
    this.customers = [];
    this.cars = [];
    this.trips = [];                                  // NPC delivery / supply vehicles
    this.nextNpcId = 1;
    this.npc = Object.fromEntries(NPC_JOBS.map((j) => [j, true]));
    this.npcT = { cook: 4, boxer: 4, delivery: 3, supplier: 0 };
    this.vehicles = VEHICLES.map((v) => ({ ...v, spd: 0, driver: null, cargo: [], home: { x: v.x, z: v.z, yaw: v.yaw }, idleSince: 0 }));
    this.houses = HOUSES.map((h) => ({ id: h.id, owner: null }));
    this.mgr = { id: null, termEnd: 0, budget: 0, vote: null, out: null, outCooldown: 0, payT: 30, lastAnnounce: -99 };
    this.timer = { customer: 5, car: 14, delivery: 8 };
    this.payAt = T.payEvery;
    this.dirty = { game: true, roster: true, houses: true };
    this.acc = { snap: 0, game: 0, roster: 0, houses: 0 };
  }

  // ---------------------------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------------------------
  addPlayer(id, profile) {
    profile.money = Number.isFinite(profile.money) ? profile.money : PAY.startMoney;
    profile.house = Object.assign({ owned: false, paint: 0, items: [], plot: null }, profile.house || {});
    profile.seen = Array.isArray(profile.seen) ? profile.seen : [];
    profile.stats = Object.assign({ earned: 0, pizzas: 0, deliveries: 0, orders: 0, crates: 0, boxed: 0 }, profile.stats || {});
    const s = SPOTS.spawn;
    const P = {
      id, name: profile.name, look: lookFromSeed(profile.lookSeed || profile.name.toLowerCase()), job: null,
      x: s.x + rand(-3, 3), y: 0, z: s.z + rand(-1, 1), yaw: s.yaw, anim: 0, veh: null,
      lastInput: this.t, lastWork: this.t, points: 0, tasks: 0, carry: [], profile,
      lastChat: -9, bonusAt: {}, plot: null, away: false, meDirty: true,
    };
    this.players.set(id, P);
    if (profile.house.owned) {
      const want = this.houses.find((h) => h.id === profile.house.plot && h.owner == null) || this.houses.find((h) => h.owner == null);
      if (want) { want.owner = id; P.plot = want.id; profile.house.plot = want.id; }
    }
    this.hooks.send(id, { t: 'welcome', id, time: this.t, dev: !!this.hooks.dev });
    this.hooks.send(id, this.gameState());
    this.hooks.send(id, this.rosterMsg());
    this.hooks.send(id, this.housesMsg());
    this.sendMe(P);
    this.dirty.roster = this.dirty.houses = true;
    this.sysChat(`${P.name} joined the restaurant.`);
    return P;
  }

  removePlayer(id) {
    const P = this.players.get(id);
    if (!P) return;
    this.leaveJob(P);
    this.releasePlot(P);
    if (this.mgr.id === id) this.endManager('left the game');
    const V = this.mgr.vote;
    if (V) { V.cands = V.cands.filter((c) => c !== id); delete V.ballots[id]; if (!V.cands.length) this.mgr.vote = null; }
    this.players.delete(id);
    this.hooks.save(P.profile);
    this.dirty.roster = this.dirty.houses = this.dirty.game = true;
    this.sysChat(`${P.name} left.`);
  }

  // ---------------------------------------------------------------------------------------------
  // Incoming requests
  // ---------------------------------------------------------------------------------------------
  handle(id, m) {
    const P = this.players.get(id);
    if (!P || !m || typeof m.t !== 'string') return;
    if (m.t !== 'pos') P.lastInput = this.t;
    switch (m.t) {
      case 'pos': return this.onPos(P, m);
      case 'job': return this.onJob(P, m);
      case 'till': return this.onTill(P, m);
      case 'cook': return this.onCook(P, m);
      case 'oven': return this.onOven(P, m);
      case 'box': return this.onBox(P, m);
      case 'take': return this.onTake(P);
      case 'deliver': return this.onDeliver(P, m);
      case 'veh': return this.onVeh(P, m);
      case 'load': return this.onLoad(P, m);
      case 'unload': return this.onUnload(P);
      case 'mgr': return this.onMgr(P, m);
      case 'house': return this.onHouse(P, m);
      case 'chat': return this.onChat(P, m);
      case 'seen': return this.onSeen(P, m);
      case 'dbg': return this.hooks.dev ? this.onDebug(P, m) : undefined;
      // JOB HOOK: route a new job's messages here.
    }
  }

  onPos(P, m) {
    const p = m.p;
    if (!Array.isArray(p) || p.length < 3) return;
    const x = clamp(+p[0], ISLAND.minX, ISLAND.maxX), y = clamp(+p[1], -5, 60), z = clamp(+p[2], ISLAND.minZ, ISLAND.maxZ);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    if (Math.abs(x - P.x) + Math.abs(z - P.z) > 0.05 || m.a === 3) { P.lastInput = this.t; }
    P.x = x; P.y = y; P.z = z;
    P.yaw = Number.isFinite(+m.r) ? +m.r : P.yaw;
    P.anim = (m.a | 0) & 15;
    const v = P.veh && this.vehicle(P.veh);
    if (v && v.driver === P.id && Array.isArray(m.v) && m.v.length >= 3) {
      const vx = +m.v[0], vz = +m.v[1], vy = +m.v[2];
      if (Number.isFinite(vx) && Number.isFinite(vz) && Number.isFinite(vy)) {
        v.x = clamp(vx, ISLAND.minX, ISLAND.maxX); v.z = clamp(vz, ISLAND.minZ, ISLAND.maxZ); v.yaw = vy;
        v.spd = Number.isFinite(+m.v[3]) ? clamp(+m.v[3], -30, 40) : 0;
        P.x = v.x; P.z = v.z;
      }
    }
  }

  onJob(P, m) {
    const job = (m.job == null || m.job === 'none') ? null : String(m.job);
    if (job !== null && !JOBS[job]) return;
    if (job === P.job) return;
    if (job === 'manager') return this.err(P, 'The manager is chosen by a vote. Use "Run for manager" in the job menu.');
    if (P.job === 'manager') this.endManager('stepped down');
    this.leaveJob(P);
    P.job = job;
    P.lastWork = this.t;
    P.meDirty = true;
    this.dirty.roster = this.dirty.game = true;
  }

  // Leaving a job hands back anything in progress.
  leaveJob(P) {
    if (P.carry.length) {
      for (const id of P.carry) { const o = this.order(id); if (o) { o.st = 'ready'; o.by = null; this.shelf.push(id); } }
      P.carry = [];
      this.dirty.game = true;
    }
    if (P.veh) this.exitVehicle(P);
    for (const p of this.prep) if (p.by === P.id) p.by = null;
    for (const b of this.boxes) if (b.by === P.id) b.by = null;
    P.meDirty = true;
  }

  // ---- Cashier ---------------------------------------------------------------------------------
  onTill(P, m) {
    if (P.job !== 'cashier') return this.err(P, 'Only cashiers can use the till. Press J to switch jobs.');
    const i = m.i | 0, spot = SPOTS.tills[i];
    if (!spot) return;
    if (!near(P, spot, RANGE.till)) return this.err(P, 'Stand behind the till first.');
    const c = this.atTill(i);
    if (!c) return this.err(P, 'Nobody is waiting at this till.');
    if (c.ordered) return this.err(P, 'This order is already taken.');
    if (this.t < c.arrive) return this.err(P, 'The customer is still on the way.');
    const pizza = String(m.pizza), drink = m.drink == null ? null : String(m.drink);
    if (!PIZZAS[pizza] || (drink !== null && !DRINKS[drink])) return;
    this.takeOrder(c, pizza, drink, P);
  }

  atTill(i) {
    return i < 2 ? this.customers.find((c) => c.st === 'till' && c.slot === i) : this.cars.find((c) => c.st === 'window');
  }

  takeOrder(c, pizza, drink, P) {
    if (pizza !== c.want.p || drink !== c.want.d) {
      c.wrong++; c.mood = -1;
      if (P) this.ev(P, 'wrong', { text: c.wrong >= 2 ? 'Wrong again! The customer stormed off.' : 'That is not what they asked for!' });
      if (c.wrong >= 2) this.customerLeaves(c);
      this.dirty.game = true;
      return false;
    }
    const o = this.newOrder(c.car ? 'drive' : 'counter', pizza, drink, null, c.id);
    c.ordered = true; c.o = o.id; c.mood = Math.max(c.mood, 0);
    if (!c.car) { c.st = 'wait'; c.seat = this.freeSeat(); c.t0 = this.t; }
    if (P) { this.work(P, PAY.points.cashier); P.profile.stats.orders++; this.ev(P, 'ding', {}); }
    this.layoutQueue();
    return true;
  }

  freeSeat() {
    const used = new Set(this.customers.filter((c) => c.seat >= 0 && c.st !== 'leave').map((c) => c.seat));
    const free = SEATS.map((_, i) => i).filter((i) => !used.has(i));
    return free.length ? pick(free) : -1;
  }

  // ---- Cook ------------------------------------------------------------------------------------
  onCook(P, m) {
    if (P.job !== 'cook') return this.err(P, 'Only cooks can use the kitchen. Press J to switch jobs.');
    if (!near(P, SPOTS.prep, RANGE.cook)) return this.err(P, 'Go to the prep table first.');
    const prep = this.prep[m.s === 1 ? 1 : 0];
    if (prep.by != null && prep.by !== P.id && this.players.has(prep.by) && prep.layers.length) return this.err(P, 'Someone else is using that spot.');
    prep.by = P.id;
    const L = prep.layers, op = String(m.op);
    const use = (item) => {
      if (this.stock[item] <= 0) { this.err(P, `Out of ${STOCK_INFO[item].name.toLowerCase()}! The supplier needs to restock.`); return false; }
      this.stock[item]--; return true;
    };
    if (op === 'dough') { if (L.length) return this.err(P, 'There is already a pizza here.'); if (!use('dough')) return; L.push('dough'); }
    else if (op === 'sauce') { if (L.length !== 1) return this.err(P, L.length ? 'Sauce goes on right after the dough.' : 'Start with dough.'); if (!use('sauce')) return; L.push('sauce'); }
    else if (op === 'cheese') { if (L.length !== 2) return this.err(P, L.length < 2 ? 'Dough and sauce first.' : 'It already has cheese.'); if (!use('cheese')) return; L.push('cheese'); }
    else if (TOPPING_PIZZA[op]) {
      if (L.length !== 3) return this.err(P, L.length < 3 ? 'Add sauce and cheese first.' : 'Only one topping per pizza.');
      if (!use(op)) return; L.push(op);
    }
    else if (op === 'trash') { if (!L.length) return; L.length = 0; }
    else if (op === 'oven') return this.toOven(P, prep);
    else return;
    P.lastWork = this.t;
    this.dirty.game = true;
  }

  pizzaOf(L) {
    if (L.length === 3) return 'cheese';
    if (L.length === 4) return TOPPING_PIZZA[L[3]] || null;
    return null;
  }

  toOven(P, prep) {
    const pizza = this.pizzaOf(prep.layers);
    if (!pizza) return P && this.err(P, 'Finish the pizza first: dough, sauce, cheese.');
    const o = this.orders.find((x) => x.st === 'cook' && x.p === pizza);
    if (!o) return P && this.err(P, `No ticket needs a ${PIZZAS[pizza].name} pizza right now.`);
    const i = this.ovens.findIndex((v) => !v);
    if (i < 0) return P && this.err(P, 'All ovens are full. Take a pizza out first.');
    this.ovens[i] = { o: o.id, p: pizza, s: this.t, npcTake: 0 };
    o.st = 'oven';
    prep.layers = [];
    if (P) { P.lastWork = this.t; this.ev(P, 'oven', {}); }
    this.dirty.game = true;
  }

  onOven(P, m) {
    if (P.job !== 'cook') return this.err(P, 'Only cooks can use the ovens.');
    if (!near(P, SPOTS.prep, RANGE.cook)) return this.err(P, 'Get closer to the ovens.');
    const i = m.i | 0;
    if (!this.ovens[i]) return;
    this.takeFromOven(i, P);
  }

  takeFromOven(i, P) {
    const ov = this.ovens[i];
    const age = this.t - ov.s;
    const o = this.order(ov.o);
    if (age < T.ovenReady) { if (P) this.err(P, 'Not ready yet! Wait for the green light.'); return; }
    if (age < T.ovenBurn && o && this.rack.length >= 8) { if (P) this.err(P, 'The warm rack is full. The boxers need to catch up!'); return; }
    this.ovens[i] = null;
    this.dirty.game = true;
    if (age >= T.ovenBurn) {
      if (o) o.st = 'cook';
      if (P) this.ev(P, 'burnt', { text: 'Burnt! That pizza has to be made again.' });
      return;
    }
    if (!o) return; // order was cancelled while baking
    this.rack.push({ o: o.id, p: ov.p });
    o.st = 'box';
    if (P) { this.work(P, PAY.points.cook); P.profile.stats.pizzas++; this.ev(P, 'cooked', {}); }
  }

  // ---- Boxer -----------------------------------------------------------------------------------
  onBox(P, m) {
    if (P.job !== 'boxer') return this.err(P, 'Only boxers can pack orders. Press J to switch jobs.');
    if (!near(P, SPOTS.boxTable, RANGE.box)) return this.err(P, 'Go to the boxing table first.');
    const B = this.boxes[m.s === 1 ? 1 : 0];
    if (B.by != null && B.by !== P.id && this.players.has(B.by) && (B.f || B.o)) return this.err(P, 'Someone else is using that spot.');
    B.by = P.id;
    const op = String(m.op);
    if (op === 'fold') {
      if (B.f) return this.err(P, 'The box is already folded.');
      if (this.stock.boxes <= 0) return this.err(P, 'Out of boxes! The supplier needs to restock.');
      this.stock.boxes--; B.f = true;
    } else if (op === 'pick') {
      if (!B.f) return this.err(P, 'Fold a box first.');
      if (B.o) return this.err(P, 'This box already has a pizza.');
      const idx = this.rack.findIndex((r) => r.o === (m.o | 0));
      if (idx < 0) return this.err(P, 'That pizza is gone.');
      B.o = this.rack[idx].o; this.rack.splice(idx, 1);
    } else if (op === 'drink') {
      const o = this.order(B.o);
      if (!o) return this.err(P, 'Put a pizza in the box first.');
      if (!o.d) return this.err(P, 'This order has no drink.');
      if (B.d) return this.err(P, 'Drink already added.');
      if (this.stock.drinks <= 0) return this.err(P, 'Out of drinks! The supplier needs to restock.');
      this.stock.drinks--; B.d = true;
    } else if (op === 'send') {
      if (!B.o) return this.err(P, 'Nothing to send yet.');
      const o = this.order(B.o);
      if (!o) { B.f = false; B.o = null; B.d = false; this.dirty.game = true; return this.err(P, 'That order was cancelled.'); }
      if (o.d && !B.d) return this.err(P, `This order needs a ${DRINKS[o.d].name}.`);
      if (o.kind === 'delivery' && this.shelf.length >= 10) return this.err(P, 'The delivery shelf is full.');
      this.finishBox(B, o, P);
    } else if (op === 'trash') {
      if (B.o) { const o = this.order(B.o); if (o) this.rack.unshift({ o: o.id, p: o.p }); }
      B.f = false; B.o = null; B.d = false;
    } else return;
    P.lastWork = this.t;
    this.dirty.game = true;
  }

  finishBox(B, o, P) {
    o.st = 'ready';
    if (o.kind === 'delivery') this.shelf.push(o.id);
    else { this.pickup.push(o.id); o.readyAt = this.t; }
    B.f = false; B.o = null; B.d = false;
    if (P) { this.work(P, PAY.points.boxer); P.profile.stats.boxed++; this.ev(P, 'sent', { kind: o.kind }); }
    this.dirty.game = true;
  }

  // ---- Delivery --------------------------------------------------------------------------------
  onTake(P) {
    if (P.job !== 'delivery') return this.err(P, 'Only delivery drivers can take orders from the shelf.');
    if (P.veh) return this.err(P, 'Get out of the car first.');
    if (!near(P, SPOTS.shelf, RANGE.shelf)) return this.err(P, 'Go to the delivery shelf.');
    if (!this.shelf.length) return this.err(P, 'No orders on the shelf yet.');
    const room = 4 - P.carry.length;
    if (room <= 0) return this.err(P, 'Your hands are full (4 boxes max).');
    const taken = this.shelf.splice(0, room);
    for (const id of taken) {
      const o = this.order(id);
      if (!o) continue;
      o.st = 'out'; o.by = P.id; o.takenAt = this.t;
      P.carry.push(id);
    }
    P.lastWork = this.t; P.meDirty = true; this.dirty.game = true;
    this.ev(P, 'take', { n: taken.length });
  }

  onDeliver(P, m) {
    if (P.job !== 'delivery') return;
    const id = m.o | 0;
    if (!P.carry.includes(id)) return this.err(P, 'You are not carrying that order.');
    const o = this.order(id);
    if (!o) { P.carry = P.carry.filter((x) => x !== id); P.meDirty = true; return; }
    if (P.veh) return this.err(P, 'Get out and walk to the front door.');
    const door = houseDoor(HOUSE_BY_ID[o.h]);
    if (!near(P, door, RANGE.door)) return this.err(P, `That order is for house ${o.h}.`);
    if (this.t - o.takenAt < Math.sqrt(dist2(SPOTS.shelf, door)) / 35) return this.err(P, 'Hmm, that was too fast.');
    const ageMin = (this.t - o.born) / 60;
    const tip = Math.round(clamp(PAY.tip.base - ageMin * PAY.tip.perMinute, PAY.tip.min, PAY.tip.base) + Math.random() * PAY.tip.extra);
    P.profile.money += tip;
    P.profile.stats.earned += tip;
    P.profile.stats.deliveries++;
    P.carry = P.carry.filter((x) => x !== id);
    this.removeOrder(o);
    this.work(P, PAY.points.delivery);
    this.ev(P, 'tip', { amount: tip, house: o.h });
    this.hooks.save(P.profile);
  }

  // ---- Vehicles --------------------------------------------------------------------------------
  vehicle(id) { return this.vehicles.find((v) => v.id === id); }

  onVeh(P, m) {
    if (m.op === 'exit') return this.exitVehicle(P);
    if (m.op !== 'enter') return;
    const v = this.vehicle(String(m.id));
    if (!v) return;
    if (v.driver != null && v.driver !== P.id && this.players.has(v.driver)) return this.err(P, 'Someone is already driving that.');
    const need = VEHICLE_JOB[v.type];
    if (P.job !== need) return this.err(P, `Only ${JOBS[need].name} workers can drive this. Press J to switch jobs.`);
    if (!near(P, v, RANGE.vehicle)) return this.err(P, 'Walk closer to it.');
    if (P.veh) this.exitVehicle(P);
    v.driver = P.id; P.veh = v.id;
    P.meDirty = true; this.dirty.game = true;
  }

  exitVehicle(P) {
    const v = P.veh && this.vehicle(P.veh);
    if (v && v.driver === P.id) { v.driver = null; v.spd = 0; v.idleSince = this.t; }
    P.veh = null; P.meDirty = true; this.dirty.game = true;
  }

  // ---- Supplier --------------------------------------------------------------------------------
  onLoad(P, m) {
    if (P.job !== 'supplier') return this.err(P, 'Only suppliers can load crates.');
    const v = P.veh && this.vehicle(P.veh);
    if (!v || v.type !== 'truck') return this.err(P, 'Drive a supply truck to the depot first.');
    if (!SPOTS.depot.some((b) => near(v, b, RANGE.depot))) return this.err(P, 'Stop at a depot loading bay.');
    if (m.remove != null) { v.cargo.splice(m.remove | 0, 1); this.dirty.game = true; return; }
    const item = String(m.item);
    if (!STOCK_ITEMS.includes(item)) return;
    if (v.cargo.length >= STOCK.truckCrates) return this.err(P, 'The truck is full.');
    v.cargo.push(item);
    P.lastWork = this.t; this.dirty.game = true;
  }

  onUnload(P) {
    if (P.job !== 'supplier') return;
    const v = P.veh && this.vehicle(P.veh);
    if (!v || v.type !== 'truck') return this.err(P, 'Drive the truck to the supply dock.');
    if (!near(v, SPOTS.dock, RANGE.dock)) return this.err(P, 'Back up to the supply dock door behind the restaurant.');
    if (!v.cargo.length) return this.err(P, 'The truck is empty. Load crates at the depot.');
    const n = v.cargo.length;
    for (const it of v.cargo) this.stock[it] = Math.min(STOCK.max, this.stock[it] + STOCK.perCrate);
    v.cargo = [];
    P.profile.stats.crates += n;
    this.work(P, PAY.points.crate * n);
    this.ev(P, 'unload', { n });
    this.dirty.game = true;
  }

  // ---- Manager ---------------------------------------------------------------------------------
  onMgr(P, m) {
    const M = this.mgr, op = String(m.op);
    if (op === 'run') {
      if (M.id != null) return this.err(P, `${this.players.get(M.id)?.name || 'Someone'} is the manager. You can start a vote to replace them.`);
      if (P.away) return;
      if (!M.vote) {
        M.vote = { ends: this.t + T.vote, cands: [P.id], ballots: { [P.id]: P.id } };
        this.sysChat(`${P.name} is running for manager! Vote in the next ${T.vote} seconds.`);
        this.evAll('vote', {});
      } else if (!M.vote.cands.includes(P.id)) {
        if (M.vote.cands.length >= 6) return this.err(P, 'Too many candidates this time.');
        M.vote.cands.push(P.id); M.vote.ballots[P.id] = P.id;
        this.sysChat(`${P.name} is also running for manager.`);
      }
      this.dirty.game = true;
    } else if (op === 'ballot') {
      const V = M.vote, c = m.c | 0;
      if (!V || !V.cands.includes(c)) return;
      V.ballots[P.id] = c; this.dirty.game = true;
    } else if (op === 'out') {
      if (M.id == null || M.id === P.id || M.out) return;
      if (this.t < M.outCooldown) return this.err(P, 'Wait a little before starting another vote.');
      M.out = { ends: this.t + T.vote, by: P.id, yes: { [P.id]: 1 }, no: {} };
      this.sysChat(`${P.name} started a vote to replace the manager.`);
      this.evAll('voteOut', {});
      this.dirty.game = true;
    } else if (op === 'outBallot') {
      const O = M.out;
      if (!O || P.id === M.id) return;
      delete O.yes[P.id]; delete O.no[P.id];
      (m.yes ? O.yes : O.no)[P.id] = 1;
      this.dirty.game = true;
    } else if (op === 'stepDown') {
      if (M.id === P.id) this.endManager('stepped down');
    } else if (M.id === P.id) {
      const target = this.players.get(m.to | 0);
      if (op === 'bonus') {
        const amt = m.amt | 0;
        if (!PAY.bonusAmounts.includes(amt) || !target || target === P) return;
        if (!target.job) return this.err(P, 'You can only give bonuses to people who are working.');
        if (M.budget < amt) return this.err(P, 'Not enough left in the bonus budget.');
        if (this.t - (P.bonusAt[target.id] || -999) < 45) return this.err(P, `You just gave ${target.name} a bonus. Wait a bit.`);
        P.bonusAt[target.id] = this.t;
        M.budget -= amt;
        target.profile.money += amt; target.profile.stats.earned += amt; target.meDirty = true;
        this.ev(target, 'bonus', { amount: amt, from: P.name });
        this.ev(P, 'toast', { text: `You gave ${target.name} a $${amt} bonus.` });
        this.hooks.save(target.profile);
        this.dirty.game = true;
      } else if (op === 'break') {
        if (!target || target === P || !target.job || target.job === 'manager') return;
        if (this.t - target.lastWork < T.idleBreak) return this.err(P, `${target.name} has been working recently.`);
        this.leaveJob(target); target.job = null;
        this.ev(target, 'toast', { text: 'The manager sent you on break because you were idle. Press J to work again.' });
        this.ev(P, 'toast', { text: `${target.name} is now on break.` });
        this.dirty.roster = true;
      } else if (op === 'announce') {
        const text = filterText(String(m.text || '').trim()).slice(0, 90);
        if (!text) return;
        if (this.t - M.lastAnnounce < 15) return this.err(P, 'Wait a few seconds between announcements.');
        M.lastAnnounce = this.t;
        this.evAll('announce', { name: P.name, text });
      }
    }
  }

  makeManager(P) {
    this.leaveJob(P);
    P.job = 'manager'; P.lastWork = this.t; P.meDirty = true;
    Object.assign(this.mgr, { id: P.id, termEnd: this.t + T.managerTerm, budget: PAY.managerBudget, payT: 30 });
    this.sysChat(`${P.name} is the new manager!`);
    this.evAll('manager', { name: P.name });
    this.dirty.roster = this.dirty.game = true;
  }

  endManager(reason) {
    const P = this.players.get(this.mgr.id);
    if (P && P.job === 'manager') { P.job = null; P.meDirty = true; }
    if (P) this.sysChat(`${P.name} is no longer the manager (${reason}).`);
    this.mgr.id = null; this.mgr.out = null;
    this.dirty.roster = this.dirty.game = true;
  }

  updateManager(dt) {
    const M = this.mgr, V = M.vote, O = M.out;
    if (V && this.t >= V.ends) {
      const tally = new Map();
      for (const [voter, c] of Object.entries(V.ballots)) if (this.players.has(+voter) && this.players.has(c)) tally.set(c, (tally.get(c) || 0) + 1);
      let best = null, bestN = 0;
      for (const c of V.cands) { const n = tally.get(c) || 0; if (n > bestN) { best = c; bestN = n; } }
      M.vote = null;
      if (best != null && M.id == null) this.makeManager(this.players.get(best));
      else this.sysChat('Nobody won the manager vote.');
      this.dirty.game = true;
    }
    if (O && this.t >= O.ends) {
      const count = (obj) => Object.keys(obj).filter((k) => this.players.has(+k) && +k !== M.id).length;
      const yes = count(O.yes), no = count(O.no);
      M.out = null; M.outCooldown = this.t + T.voteOutCooldown;
      if (yes > no) this.endManager(`voted out ${yes} to ${no}`);
      else this.sysChat(`The vote to replace the manager failed (${yes} yes, ${no} no).`);
      this.dirty.game = true;
    }
    if (M.id != null) {
      if (this.t >= M.termEnd) { this.endManager('term finished'); return; }
      M.payT -= dt;
      if (M.payT <= 0) {
        M.payT = 30;
        const boss = this.players.get(M.id);
        const busy = [...this.players.values()].some((p) => p !== boss && p.job && this.t - p.lastWork < T.idleBreak);
        if (boss) this.work(boss, busy ? PAY.points.manager : 1);
      }
    }
  }

  // ---- Houses & furniture ----------------------------------------------------------------------
  onHouse(P, m) {
    const prof = P.profile, H = prof.house, op = String(m.op);
    if (op === 'buy') {
      if (H.owned) return this.err(P, 'You already own a house.');
      if (prof.money < HOUSE_PRICE) return this.err(P, `A house costs $${HOUSE_PRICE}. Keep working!`);
      prof.money -= HOUSE_PRICE; H.owned = true;
      this.ev(P, 'toast', { text: 'You bought a house! Furnish it in build mode (B).', big: true });
      const h = this.houses.find((x) => x.id === m.id && x.owner == null) || this.houses.find((x) => x.owner == null);
      if (h) this.claimPlot(P, h);
    } else if (op === 'claim') {
      if (!H.owned) return this.err(P, `Buy a house first ($${HOUSE_PRICE}).`);
      const h = this.houses.find((x) => x.id === m.id);
      if (!h) return;
      if (h.owner != null && h.owner !== P.id) return this.err(P, 'Someone already lives there.');
      this.claimPlot(P, h);
    } else if (op === 'leave') {
      this.releasePlot(P);
    } else if (op === 'paint') {
      const c = m.c | 0;
      if (!H.owned || c < 0 || c >= PAINTS.length) return;
      if (prof.money < PAINT_PRICE) return this.err(P, `Paint costs $${PAINT_PRICE}.`);
      prof.money -= PAINT_PRICE; H.paint = c; this.dirty.houses = true;
    } else if (op === 'place' || op === 'move' || op === 'sell') {
      const h = this.homeOf(P);
      if (!h) return;
      const items = H.items;
      if (op === 'sell') {
        const it = items[m.i | 0];
        if (!it) return;
        prof.money += FURNITURE[it[0]]?.price || 0;
        items.splice(m.i | 0, 1);
      } else {
        const k = op === 'place' ? String(m.k) : items[m.i | 0]?.[0];
        const def = FURNITURE[k];
        if (!def) return;
        const x = Math.round(+m.x * 4) / 4, z = Math.round(+m.z * 4) / 4, r = (m.r | 0) & 3;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        const skip = op === 'move' ? (m.i | 0) : -1;
        const why = this.placeProblem(items, k, x, z, r, skip);
        if (why) return this.err(P, why);
        if (op === 'place') {
          if (items.length >= MAX_ITEMS) return this.err(P, `That is the limit (${MAX_ITEMS} items).`);
          if (prof.money < def.price) return this.err(P, `You need $${def.price} for that.`);
          prof.money -= def.price;
          items.push([k, x, z, r]);
        } else items[skip] = [k, x, z, r];
      }
      this.dirty.houses = true;
    } else return;
    P.meDirty = true;
    this.hooks.save(prof);
  }

  homeOf(P) {
    if (!P.plot) { this.err(P, 'Move into a house first.'); return null; }
    const h = HOUSE_BY_ID[P.plot];
    if (!near(P, h, RANGE.house)) { this.err(P, 'Go inside your house to build.'); return null; }
    return h;
  }

  // Footprint rectangle of an item in house-local space.
  static rect(k, x, z, r) {
    const [w, d] = FURNITURE[k].size;
    const hw = (r & 1 ? d : w) / 2, hd = (r & 1 ? w : d) / 2;
    return { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd };
  }

  placeProblem(items, k, x, z, r, skip) {
    const a = Sim.rect(k, x, z, r), e = 0.01;
    if (a.x0 < -HOUSE_INNER.x - e || a.x1 > HOUSE_INNER.x + e || a.z0 < -HOUSE_INNER.z - e || a.z1 > HOUSE_INNER.z + e) return 'It does not fit there.';
    if (a.z1 > HOUSE_INNER.z - 1.2 && Math.abs(x) < 1.0 + (a.x1 - a.x0) / 2 && !FURNITURE[k].flat) return 'Keep the front door clear.';
    if (FURNITURE[k].flat) return null;
    for (let i = 0; i < items.length; i++) {
      if (i === skip) continue;
      const it = items[i];
      if (!FURNITURE[it[0]] || FURNITURE[it[0]].flat) continue;
      const b = Sim.rect(it[0], it[1], it[2], it[3]);
      if (a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.z0 < b.z1 - e && a.z1 > b.z0 + e) return 'Something is already there.';
    }
    return null;
  }

  claimPlot(P, h) {
    if (P.plot) this.releasePlot(P);
    h.owner = P.id; P.plot = h.id; P.profile.house.plot = h.id;
    P.meDirty = true; this.dirty.houses = true;
  }

  releasePlot(P) {
    const h = this.houses.find((x) => x.owner === P.id);
    if (h) h.owner = null;
    P.plot = null; P.meDirty = true; this.dirty.houses = true;
  }

  // ---- Chat, tutorials, debug ------------------------------------------------------------------
  onChat(P, m) {
    const text = String(m.text || '').trim().slice(0, 120);
    if (!text) return;
    if (this.t - P.lastChat < 1) return this.err(P, 'Slow down a little.');
    P.lastChat = this.t;
    this.hooks.broadcast({ t: 'chat', id: P.id, name: P.name, job: P.job, text: filterText(text) });
  }

  sysChat(text) { this.hooks.broadcast({ t: 'chat', sys: 1, text }); }

  onSeen(P, m) {
    const j = String(m.job);
    if (JOBS[j] && !P.profile.seen.includes(j)) { P.profile.seen.push(j); P.meDirty = true; this.hooks.save(P.profile); }
  }

  // Debug helpers, only when the host sets dev (offline mode with ?test, or the test server).
  onDebug(P, m) {
    const op = String(m.op);
    if (op === 'customer') this.spawnCustomer(true);
    else if (op === 'car') this.spawnCar(true);
    else if (op === 'delivery') this.spawnDelivery(m.h);
    else if (op === 'pay') this.payday();
    else if (op === 'money') { P.profile.money += 1000; P.meDirty = true; }
    else if (op === 'stock') { for (const k of STOCK_ITEMS) this.stock[k] = clamp(m.n | 0, 0, STOCK.max); }
    else if (op === 'endvote') { if (this.mgr.vote) this.mgr.vote.ends = this.t; if (this.mgr.out) this.mgr.out.ends = this.t; }
    else if (op === 'skip') { this.t += clamp(+m.s || 0, 0, 3600); }
    else if (op === 'npc') { this.npcOff = !m.on; }
    else if (op === 'quiet') { this.quiet = !!m.on; }
    this.dirty.game = true;
  }

  // ---------------------------------------------------------------------------------------------
  // Orders and customers
  // ---------------------------------------------------------------------------------------------
  order(id) { return id == null ? null : this.orders.find((o) => o.id === id); }
  activeOrders() { return this.orders.length; }

  newOrder(kind, p, d, h, cust) {
    this.orderNum = (this.orderNum % 99) + 1;
    const o = { id: this.nextOrderId++, num: this.orderNum, kind, p, d, h, c: cust, st: 'cook', born: this.t, by: null };
    this.orders.push(o);
    this.dirty.game = true;
    return o;
  }

  // Removes an order from everywhere it might be.
  removeOrder(o) {
    this.orders = this.orders.filter((x) => x !== o);
    this.shelf = this.shelf.filter((x) => x !== o.id);
    this.pickup = this.pickup.filter((x) => x !== o.id);
    this.rack = this.rack.filter((x) => x.o !== o.id);
    for (let i = 0; i < 4; i++) if (this.ovens[i] && this.ovens[i].o === o.id) this.ovens[i] = null;
    for (const b of this.boxes) if (b.o === o.id) { b.o = null; b.d = false; }
    for (const P of this.players.values()) if (P.carry.includes(o.id)) { P.carry = P.carry.filter((x) => x !== o.id); P.meDirty = true; }
    this.dirty.game = true;
  }

  randomWant() { return { p: pick(PIZZA_LIST), d: Math.random() < 0.65 ? pick(DRINK_LIST) : null }; }
  npcLook() { return lookFromSeed('npc' + Math.random()); }

  spawnCustomer(force) {
    const waiting = this.customers.filter((c) => c.st === 'queue' || c.st === 'till').length;
    if (!force && (waiting >= T.maxQueue || this.activeOrders() >= T.maxActiveOrders)) return;
    this.customers.push({ id: this.nextNpcId++, look: this.npcLook(), want: this.randomWant(), st: 'queue', slot: 0, seat: -1,
      o: null, wrong: 0, mood: 0, born: this.t, t0: this.t, ordered: false, npcT: 0, npcNeed: rand(...T.npc.cashier),
      arrive: this.t + 12 });   // time to walk from the bus stop to the counter
    this.layoutQueue();
  }

  spawnCar(force) {
    if (!force && (this.cars.filter((c) => c.st !== 'leave').length >= T.maxCars || this.activeOrders() >= T.maxActiveOrders)) return;
    this.cars.push({ id: this.nextNpcId++, car: true, look: this.npcLook(), color: Math.floor(Math.random() * 8), want: this.randomWant(),
      st: 'lane', slot: 9, o: null, wrong: 0, mood: 0, born: this.t, t0: this.t, ordered: false, npcT: 0, npcNeed: rand(...T.npc.cashier),
      arrive: this.t + 18 });   // time to drive from the bridge to the window
    this.layoutCars();
  }

  spawnDelivery(houseId) {
    const h = HOUSE_BY_ID[houseId] ? houseId : pick(HOUSES).id;
    this.newOrder('delivery', pick(PIZZA_LIST), Math.random() < 0.5 ? pick(DRINK_LIST) : null, h, null);
  }

  // Customers step up to free tills; the rest shuffle forward in the queue.
  layoutQueue() {
    for (let till = 0; till < 2; till++) {
      if (!this.customers.some((c) => c.st === 'till' && c.slot === till)) {
        const next = this.customers.find((c) => c.st === 'queue');
        if (next) { next.st = 'till'; next.slot = till; next.t0 = this.t; next.npcT = 0; }
      }
    }
    let i = 0;
    for (const c of this.customers) if (c.st === 'queue') c.slot = i++;
    this.dirty.game = true;
  }

  layoutCars() {
    let i = 0;
    for (const c of this.cars) {
      if (c.st === 'leave') continue;
      if (i === 0 && c.st !== 'window') { c.st = 'window'; c.t0 = this.t; c.npcT = 0; }
      if (i > 0) c.st = 'lane';
      c.slot = i++;
    }
    this.dirty.game = true;
  }

  customerLeaves(c) {
    if (c.st === 'leave') return;
    if (c.o) { const o = this.order(c.o); if (o) this.removeOrder(o); }
    c.st = 'leave'; c.t0 = this.t; c.seat = -1;
    if (c.car) this.layoutCars(); else this.layoutQueue();
  }

  updateCustomers() {
    const t = this.t;
    // Boxed counter / drive-thru orders get collected.
    for (const id of this.pickup.slice()) {
      const o = this.order(id);
      if (!o) continue;
      const c = (o.kind === 'drive' ? this.cars : this.customers).find((x) => x.id === o.c && x.st !== 'leave');
      if (!c) { if (t - o.readyAt > 20) this.removeOrder(o); continue; }
      if (o.kind === 'drive') {
        if (t - o.readyAt > 2) { this.removeOrder(o); c.o = null; c.mood = 1; c.st = 'leave'; c.t0 = t; this.layoutCars(); }
      } else if (c.st === 'wait') { c.st = 'pickup'; c.t0 = t; this.dirty.game = true; }
      else if (c.st === 'pickup' && t - c.t0 > 5) { this.removeOrder(o); c.o = null; c.mood = 1; c.seat = -1; c.st = 'leave'; c.t0 = t; this.dirty.game = true; }
    }
    // Tell clients the moment a customer reaches the till / window.
    for (const c of this.customers.concat(this.cars)) {
      if (!c.arrivedSent && t >= c.arrive) { c.arrivedSent = true; this.dirty.game = true; }
    }
    // Patience and clean-up.
    for (const c of this.customers.slice()) {
      if (c.st === 'leave') { if (t - c.t0 > 16) { this.customers.splice(this.customers.indexOf(c), 1); this.dirty.game = true; } continue; }
      if (t - c.born > T.customerPatience) { c.mood = -1; this.customerLeaves(c); }
    }
    for (const c of this.cars.slice()) {
      if (c.st === 'leave') { if (t - c.t0 > 30) { this.cars.splice(this.cars.indexOf(c), 1); this.dirty.game = true; } continue; }
      if (t - c.born > T.carPatience) { c.mood = -1; this.customerLeaves(c); }
    }
    // Old delivery orders expire so the kitchen never clogs up for good.
    for (const o of this.orders.slice()) {
      if (o.kind !== 'delivery') continue;
      const limit = o.st === 'out' ? T.deliveryExpire + 300 : T.deliveryExpire;
      if (t - o.born > limit) this.removeOrder(o);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // NPC helpers: cover any job nobody is doing, slowly and not very well.
  // ---------------------------------------------------------------------------------------------
  updateNpcs(dt) {
    const counts = Object.fromEntries(NPC_JOBS.map((j) => [j, 0]));
    for (const P of this.players.values()) if (P.job in counts) counts[P.job]++;
    let changed = false;
    for (const j of NPC_JOBS) { const on = counts[j] === 0 && !this.npcOff; if (this.npc[j] !== on) { this.npc[j] = on; changed = true; } }
    if (changed) this.dirty.game = true;
    const N = this.npc;

    if (N.cashier) {
      for (let i = 0; i < 3; i++) {
        const c = this.atTill(i);
        if (!c || c.ordered || this.t < c.arrive) continue;
        c.npcT += dt;
        if (c.npcT >= c.npcNeed) {
          c.npcT = 0; c.npcNeed = rand(...T.npc.cashier);
          if (Math.random() < 0.12) { // a mistake
            const wrongP = pick(PIZZA_LIST.filter((p) => p !== c.want.p));
            this.takeOrder(c, wrongP, c.want.d, null);
          } else this.takeOrder(c, c.want.p, c.want.d, null);
        }
      }
    }
    if (N.cook) {
      this.npcT.cook -= dt;
      if (this.npcT.cook <= 0) {
        this.npcT.cook = rand(...T.npc.cook);
        const i = this.ovens.findIndex((v) => !v);
        const o = this.orders.find((x) => x.st === 'cook');
        if (i >= 0 && o) {
          const top = PIZZAS[o.p].topping;
          const need = ['dough', 'sauce', 'cheese'].concat(top ? [top] : []);
          if (need.every((k) => this.stock[k] > 0)) {
            for (const k of need) this.stock[k]--;
            this.ovens[i] = { o: o.id, p: o.p, s: this.t, npcTake: 0 };
            o.st = 'oven'; this.dirty.game = true;
          }
        }
      }
      for (let i = 0; i < 4; i++) {
        const ov = this.ovens[i];
        if (!ov) continue;
        if (!ov.npcTake) ov.npcTake = ov.s + T.ovenReady + rand(0, 14);
        if (this.t >= ov.npcTake) this.takeFromOven(i, null);
      }
    }
    if (N.boxer) {
      this.npcT.boxer -= dt;
      if (this.npcT.boxer <= 0) {
        this.npcT.boxer = rand(...T.npc.boxer);
        const r = this.rack[0], o = r && this.order(r.o);
        if (o && this.stock.boxes > 0 && (!o.d || this.stock.drinks > 0) && (o.kind !== 'delivery' || this.shelf.length < 10)) {
          this.stock.boxes--; if (o.d) this.stock.drinks--;
          this.rack.shift();
          this.finishBox({}, o, null);
        }
      }
    }
    if (N.delivery) {
      this.npcT.delivery -= dt;
      if (this.npcT.delivery <= 0 && this.shelf.length && this.trips.filter((x) => x.kind === 'car').length < 2) {
        this.npcT.delivery = 6;
        const o = this.order(this.shelf.shift());
        if (o) {
          o.st = 'out'; o.by = 'npc';
          const L = pathLength(routeTo(o.h));
          let dur = (2 * L) / T.npc.deliverySpeed + 8;
          if (Math.random() < 0.1) dur *= 1.5; // got lost
          this.trips.push({ id: this.nextNpcId++, kind: 'car', route: o.h, t0: this.t, dur, o: o.id });
          this.dirty.game = true;
        }
      }
    }
    if (N.supplier && !this.trips.some((x) => x.kind === 'truck')) {
      const low = STOCK_ITEMS.filter((k) => this.stock[k] < 14);
      if (low.length) {
        const L = pathLength(routeTo('depot'));
        this.trips.push({ id: this.nextNpcId++, kind: 'truck', route: 'depot', t0: this.t, dur: (2 * L) / T.npc.supplierSpeed + 14 });
        this.dirty.game = true;
      }
    }
    // Trips finishing.
    for (const tr of this.trips.slice()) {
      if (this.t < tr.t0 + tr.dur) continue;
      this.trips.splice(this.trips.indexOf(tr), 1);
      if (tr.kind === 'car') { const o = this.order(tr.o); if (o) this.removeOrder(o); }
      else {
        const lowest = STOCK_ITEMS.slice().sort((a, b) => this.stock[a] - this.stock[b]).slice(0, 4);
        for (const k of lowest) this.stock[k] = Math.min(STOCK.max, this.stock[k] + STOCK.perCrate);
      }
      this.dirty.game = true;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Pay
  // ---------------------------------------------------------------------------------------------
  work(P, pts) {
    P.points += pts; P.tasks++; P.lastWork = this.t; P.meDirty = true; this.dirty.roster = true;
  }

  payday() {
    for (const P of this.players.values()) {
      const amount = P.points * PAY.perPoint;
      if (amount > 0) { P.profile.money += amount; P.profile.stats.earned += amount; }
      this.ev(P, 'pay', { amount, tasks: P.tasks });
      P.points = 0; P.tasks = 0; P.meDirty = true;
      this.hooks.save(P.profile);
    }
    this.payAt = this.t + T.payEvery;
    this.dirty.game = this.dirty.roster = true;
  }

  // ---------------------------------------------------------------------------------------------
  // Main update (host calls this ~20 times a second)
  // ---------------------------------------------------------------------------------------------
  update(dt) {
    this.t += dt;
    const n = this.players.size;
    const busy = 1 + Math.max(0, n - 1) * 0.18;  // more players = more customers
    if (!this.quiet) {
      if ((this.timer.customer -= dt * busy) <= 0) { this.timer.customer = rand(...T.customerEvery); this.spawnCustomer(false); }
      if ((this.timer.car -= dt * busy) <= 0) { this.timer.car = rand(...T.carEvery); this.spawnCar(false); }
      if ((this.timer.delivery -= dt * busy) <= 0) {
        this.timer.delivery = rand(...T.deliveryEvery);
        const live = this.orders.filter((o) => o.kind === 'delivery').length;
        if (live < T.maxDeliveries && this.activeOrders() < T.maxActiveOrders) this.spawnDelivery();
      }
    }
    this.updateCustomers();
    this.updateNpcs(dt);
    this.updateManager(dt);
    if (this.t >= this.payAt) this.payday();

    for (const v of this.vehicles) {   // abandoned vehicles go home after a while
      if (v.driver == null && this.t - v.idleSince > 90 && Math.hypot(v.x - v.home.x, v.z - v.home.z) > 6) {
        Object.assign(v, { x: v.home.x, z: v.home.z, yaw: v.home.yaw, spd: 0, cargo: [] });
        this.dirty.game = true;
      }
    }
    for (const P of this.players.values()) {
      const away = this.t - P.lastInput > T.away;
      if (away !== P.away) { P.away = away; this.dirty.roster = true; }
    }
    this.flush(dt);
  }

  // Sends whatever changed, at sensible rates.
  flush(dt) {
    const A = this.acc;
    A.snap += dt; A.game += dt; A.roster += dt; A.houses += dt;
    if (A.snap >= 1 / 15) { A.snap = 0; this.hooks.broadcast(this.snapshot()); }
    if (this.dirty.game && A.game >= 0.2) { A.game = 0; this.dirty.game = false; this.hooks.broadcast(this.gameState()); }
    if (this.dirty.roster && A.roster >= 1) { A.roster = 0; this.dirty.roster = false; this.hooks.broadcast(this.rosterMsg()); }
    if (this.dirty.houses && A.houses >= 0.25) { A.houses = 0; this.dirty.houses = false; this.hooks.broadcast(this.housesMsg()); }
    for (const P of this.players.values()) if (P.meDirty) this.sendMe(P);
  }

  // ---------------------------------------------------------------------------------------------
  // Outgoing messages
  // ---------------------------------------------------------------------------------------------
  err(P, text) { this.hooks.send(P.id, { t: 'err', text }); }
  ev(P, k, data) { this.hooks.send(P.id, { t: 'ev', k, ...data }); }
  evAll(k, data) { this.hooks.broadcast({ t: 'ev', k, ...data }); }

  sendMe(P) {
    P.meDirty = false;
    const H = P.profile.house;
    this.hooks.send(P.id, {
      t: 'me', money: P.profile.money, points: P.points, tasks: P.tasks, job: P.job, carry: P.carry, veh: P.veh,
      plot: P.plot, house: { owned: H.owned, paint: H.paint, items: H.items }, seen: P.profile.seen, stats: P.profile.stats,
    });
  }

  snapshot() {
    const p = [];
    for (const P of this.players.values()) p.push([P.id, r2(P.x), r2(P.y), r2(P.z), r2(P.yaw), P.anim, P.carry.length]);
    return { t: 's', time: r2(this.t), p, v: this.vehicles.map((v) => [r2(v.x), r2(v.z), r2(v.yaw), r2(v.spd)]) };
  }

  gameState() {
    const M = this.mgr;
    let vote = null, out = null;
    if (M.vote) {
      const tally = {};
      for (const c of Object.values(M.vote.ballots)) tally[c] = (tally[c] || 0) + 1;
      vote = { ends: r2(M.vote.ends), cands: M.vote.cands, tally };
    }
    if (M.out) out = { ends: r2(M.out.ends), by: M.out.by, yes: Object.keys(M.out.yes).length, no: Object.keys(M.out.no).length };
    return {
      t: 'g', time: r2(this.t), payAt: r2(this.payAt), stock: this.stock,
      orders: this.orders.map((o) => [o.id, o.num, o.kind, o.p, o.d, o.h, o.st, Math.round(o.born), o.by === 'npc' ? -1 : o.by]),
      ovens: this.ovens.map((v) => (v ? [v.o, v.p, r2(v.s)] : 0)),
      prep: this.prep.map((p) => [p.layers.slice(), p.by]),
      rack: this.rack.map((r) => [r.o, r.p]),
      boxes: this.boxes.map((b) => [b.f ? 1 : 0, b.o, b.d ? 1 : 0, b.by]),
      shelf: this.shelf, pickup: this.pickup,
      cust: this.customers.map((c) => [c.id, lookArr(c.look), c.want.p, c.want.d, c.st, c.slot, c.seat, c.mood, c.ordered ? 1 : 0, this.t >= c.arrive ? 1 : 0]),
      cars: this.cars.map((c) => [c.id, lookArr(c.look), c.color, c.want.p, c.want.d, c.st, c.slot, c.mood, c.ordered ? 1 : 0, r2(c.t0), this.t >= c.arrive ? 1 : 0]),
      npc: this.npc,
      trips: this.trips.map((x) => [x.id, x.kind, x.route, r2(x.t0), r2(x.dur)]),
      veh: this.vehicles.map((v) => [v.id, v.driver, v.cargo]),
      mgr: { id: M.id, termEnd: r2(M.termEnd), budget: M.budget, vote, out },
    };
  }

  rosterMsg() {
    const list = [];
    for (const P of this.players.values()) {
      list.push([P.id, P.name, P.job, P.away ? 1 : 0, Math.round(this.t - P.lastWork), P.tasks, lookArr(P.look)]);
    }
    return { t: 'roster', list };
  }

  housesMsg() {
    return {
      t: 'houses',
      list: this.houses.map((h) => {
        const P = h.owner != null ? this.players.get(h.owner) : null;
        return P ? [h.id, P.id, P.name, P.profile.house.paint, P.profile.house.items] : [h.id, null, null, 0, []];
      }),
    };
  }
}
