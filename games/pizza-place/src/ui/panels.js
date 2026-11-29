// Job station panels: they pop up at the bottom when you stand at your station.
//   cashier (till / drive-thru)  cook (prep table + ovens)  boxer (boxing table)
//   delivery (shelf)  supplier (depot loading bay)
// Each panel only sends REQUESTS to the server; the server decides and the new state comes back.
// To add a job: add a render<Job>() method and a case in update() (search "JOB HOOK").
import { PIZZAS, PIZZA_LIST, DRINKS, DRINK_LIST, STOCK_INFO, STOCK_ITEMS, STOCK, T } from '../../shared/data.js';
import { esc } from './labels.js';

const TOP = { pepperoni: 'pepperoni', veggie: 'veggies', hawaiian: 'pineapple' };
const STEPS = ['dough', 'sauce', 'cheese', 'pepperoni', 'veggies', 'pineapple'];
const NAMES = { dough: 'Dough', sauce: 'Sauce', cheese: 'Cheese', pepperoni: 'Pepperoni', veggies: 'Veggies', pineapple: 'Pineapple' };

// CSS pizza picture from a list of layers.
export function pizzaHtml(layers, cls = '') {
  if (!layers.length) return `<div class="pz empty ${cls}"></div>`;
  const top = layers.find((l) => ['pepperoni', 'veggies', 'pineapple'].includes(l));
  return `<div class="pz ${cls}"><i class="dough"></i>${layers.includes('sauce') ? '<i class="sauce"></i>' : ''}${layers.includes('cheese') ? '<i class="cheese"></i>' : ''}${top ? `<i class="top ${top}"></i>` : ''}</div>`;
}
const pizzaLayers = (p) => ['dough', 'sauce', 'cheese'].concat(TOP[p] ? [TOP[p]] : []);
const drinkDot = (d) => d ? `<i class="can" style="--c:${DRINKS[d].color}"></i>` : '';

export class Panels {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('panel');
    this.sig = '';
    this.sel = { pizza: null, drink: undefined, cust: null };
    this.fold = 0;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      this.action(b.dataset.a, b.dataset.v);
    });
  }

  send(m) { this.game.net.send(m); }

  action(a, v) {
    const s = this.station, A = this.game.audio;
    A.play('click');
    switch (a) {
      case 'pizza': this.sel.pizza = v; this.sig = ''; break;
      case 'drink': this.sel.drink = v === 'none' ? null : v; this.sig = ''; break;
      case 'ring':
        if (!this.sel.pizza || this.sel.drink === undefined) return;
        this.send({ t: 'till', i: s.i, pizza: this.sel.pizza, drink: this.sel.drink });
        this.sel = { pizza: null, drink: undefined, cust: this.sel.cust }; this.sig = '';
        break;
      case 'cook': this.send({ t: 'cook', s: s.i, op: v }); if (v !== 'trash' && v !== 'oven') A.play('pop'); break;
      case 'oven': this.send({ t: 'oven', i: +v }); break;
      case 'fold':
        this.fold++; A.play('fold'); this.sig = '';
        if (this.fold >= 3) { this.fold = 0; this.send({ t: 'box', s: s.i, op: 'fold' }); }
        break;
      case 'box': this.send({ t: 'box', s: s.i, op: v.split(':')[0], o: +(v.split(':')[1] || 0) }); break;
      case 'take': this.send({ t: 'take' }); break;
      case 'load': this.send({ t: 'load', item: v }); A.play('pop'); break;
      case 'unload1': this.send({ t: 'load', remove: +v }); break;
    }
  }

  // Keyboard shortcuts while a panel is open.
  keys(input) {
    const s = this.station;
    if (!s) return;
    const d = (n) => input.pressed('Digit' + n) || input.pressed('Numpad' + n);
    if (s.kind === 'cashier') {
      for (let i = 0; i < 4; i++) if (d(i + 1)) this.action('pizza', PIZZA_LIST[i]);
      if (d(5)) this.action('drink', 'none');
      for (let i = 0; i < 3; i++) if (d(i + 6)) this.action('drink', DRINK_LIST[i]);
      if (input.pressed('Enter')) this.action('ring');
    } else if (s.kind === 'cook') {
      for (let i = 0; i < 6; i++) if (d(i + 1)) this.action('cook', STEPS[i]);
      if (input.pressed('Enter')) this.action('cook', 'oven');
      if (input.pressed('Backspace')) this.action('cook', 'trash');
      ['KeyZ', 'KeyX', 'KeyC', 'KeyV'].forEach((k, i) => { if (input.pressed(k)) this.action('oven', i); });
    } else if (s.kind === 'boxer') {
      if (d(1)) this.action('fold');
      if (input.pressed('Enter')) this.action('box', 'send');
      if (d(3)) this.action('box', 'drink');
      if (d(2) && this.firstRack) this.action('box', 'pick:' + this.firstRack);
    }
  }

  // Called every frame. station = {kind, i} or null.
  update(station, g, me, now) {
    this.station = station;
    if (!station || !g) { if (this.el.innerHTML) { this.el.innerHTML = ''; this.el.className = 'panel-area'; } this.sig = ''; return; }
    let html, sig;
    switch (station.kind) {
      case 'cashier': [sig, html] = this.cashier(g, station); break;
      case 'cook': [sig, html] = this.cook(g, station, me); break;
      case 'boxer': [sig, html] = this.boxer(g, station, me); break;
      case 'shelf': [sig, html] = this.shelf(g, me); break;
      case 'depot': [sig, html] = this.depot(g, me); break;
      // JOB HOOK: add new job panels here
      default: return;
    }
    if (sig !== this.sig) { this.sig = sig; this.el.innerHTML = html; this.el.className = 'panel-area show p-' + station.kind; }
    if (station.kind === 'cook') this.ovenTick(g, now);
  }

  // ---- cashier ----
  cashier(g, st) {
    const c = st.i < 2 ? g.cust.find((x) => x[4] === 'till' && x[5] === st.i) : g.cars.find((x) => x[5] === 'window');
    const want = c ? (st.i < 2 ? { p: c[2], d: c[3], ordered: c[8], id: c[0], here: c[9] } : { p: c[3], d: c[4], ordered: c[8], id: c[0], here: c[10] }) : null;
    if (want && this.sel.cust !== want.id) this.sel = { pizza: null, drink: undefined, cust: want.id };
    const queue = g.cust.filter((x) => x[4] === 'queue').length + (st.i === 2 ? Math.max(0, g.cars.filter((x) => x[5] === 'lane').length) : 0);
    const title = st.i === 2 ? 'Drive-thru window' : `Till ${st.i + 1}`;
    const sig = JSON.stringify(['c', st.i, want, this.sel.pizza, this.sel.drink, queue]);
    let body;
    if (!want) body = `<div class="wait">Waiting for a customer... <span>${queue} in line</span></div>`;
    else if (want.ordered) body = `<div class="wait ok">Order taken! They are waiting for their food.</div>`;
    else if (!want.here) body = `<div class="wait">A customer is on the way${st.i === 2 ? ' to the window' : ' to your till'}...</div>`;
    else {
      const an = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
      body = `<div class="speech"><b>Customer:</b> "Hi! Can I get a <em>${PIZZAS[want.p].name}</em> pizza${want.d ? ` and ${an(DRINKS[want.d].name)} <em>${DRINKS[want.d].name}</em>` : ''}, please?"</div>
        <div class="row">${PIZZA_LIST.map((p, i) => `<button class="opt${this.sel.pizza === p ? ' sel' : ''}" data-a="pizza" data-v="${p}">${pizzaHtml(pizzaLayers(p), 'sm')}<span>${PIZZAS[p].name}</span><kbd>${i + 1}</kbd></button>`).join('')}</div>
        <div class="row">${['none', ...DRINK_LIST].map((d, i) => `<button class="opt drink${(d === 'none' ? this.sel.drink === null : this.sel.drink === d) ? ' sel' : ''}" data-a="drink" data-v="${d}">${d === 'none' ? '<i class="can none"></i>' : drinkDot(d)}<span>${d === 'none' ? 'No drink' : DRINKS[d].name}</span><kbd>${i + 5}</kbd></button>`).join('')}</div>
        <button class="big go" data-a="ring" ${this.sel.pizza && this.sel.drink !== undefined ? '' : 'disabled'}>Ring it up <kbd>Enter</kbd></button>`;
    }
    return [sig, `<div class="card"><div class="ptitle">${title}<span>${queue} waiting</span></div>${body}</div>`];
  }

  // ---- cook ----
  cook(g, st, me) {
    const [layers] = g.prep[st.i];
    const L = layers.length;
    const tickets = g.orders.filter((o) => o[6] === 'cook' || o[6] === 'oven').slice(0, 8);
    const can = (op) => {
      if (op === 'dough') return L === 0; if (op === 'sauce') return L === 1; if (op === 'cheese') return L === 2;
      return L === 3;
    };
    const ovens = g.ovens.map((ov) => (ov ? ov[1] + ov[0] : 0)).join(',');
    const sig = JSON.stringify(['k', st.i, layers, tickets.map((o) => [o[0], o[6]]), STEPS.map((k) => g.stock[k] > 0), ovens]);
    const html = `<div class="card wide">
      <div class="ptitle">Cook station ${st.i + 1}<span>${g.orders.filter((o) => o[6] === 'cook').length} to make</span></div>
      <div class="tickets">${tickets.map((o) => `<div class="ticket t-${o[6]}"><b>#${o[1]}</b>${PIZZAS[o[3]].name}<small>${o[6] === 'oven' ? 'in oven' : o[2] === 'delivery' ? 'delivery ' + o[5] : o[2]}</small></div>`).join('') || '<div class="none">No tickets. Nice!</div>'}</div>
      <div class="cookrow">
        <div class="board">${pizzaHtml(layers, 'big')}<div class="hint">${L === 0 ? 'Start with dough' : L === 1 ? 'Add sauce' : L === 2 ? 'Add cheese' : L === 3 ? 'Topping or oven' : 'Into the oven!'}</div></div>
        <div class="ingr">${STEPS.map((k, i) => `<button class="opt ing ${k}" data-a="cook" data-v="${k}" ${can(k) && g.stock[k] > 0 ? '' : 'disabled'}><i class="ico ${k}"></i><span>${NAMES[k]}</span><em class="${g.stock[k] < STOCK.lowAt ? 'low' : ''}">${g.stock[k]}</em><kbd>${i + 1}</kbd></button>`).join('')}
          <button class="opt trash" data-a="cook" data-v="trash" ${L ? '' : 'disabled'}><span>Bin it</span><kbd>Bksp</kbd></button>
          <button class="big go" data-a="cook" data-v="oven" ${L >= 3 ? '' : 'disabled'}>Into oven <kbd>Enter</kbd></button></div>
      </div>
      <div class="ovens">${g.ovens.map((ov, i) => `<button class="oven" data-a="oven" data-v="${i}" ${ov ? '' : 'disabled'}><span class="on">${ov ? PIZZAS[ov[1]].name : 'Empty'}</span><i class="bar"><i></i></i><kbd>${'ZXCV'[i]}</kbd></button>`).join('')}</div>
    </div>`;
    return [sig, html];
  }

  ovenTick(g, now) {
    const els = this.el.querySelectorAll('.ovens button.oven');
    g.ovens.forEach((ov, i) => {
      const el = els[i]; if (!el) return;
      const bar = el.querySelector('.bar i');
      if (!ov) { el.className = 'oven'; bar.style.width = '0%'; return; }
      const age = now - ov[2];
      const state = age < T.ovenReady ? 'baking' : age < T.ovenBurn - 4 ? 'ready' : age < T.ovenBurn ? 'hot' : 'burnt';
      el.className = 'oven ' + state;
      bar.style.width = (state === 'baking' ? (age / T.ovenReady) * 100 : state === 'burnt' ? 100 : ((age - T.ovenReady) / (T.ovenBurn - T.ovenReady)) * 100).toFixed(0) + '%';
      const label = state === 'baking' ? `${PIZZAS[ov[1]].name}...` : state === 'burnt' ? 'BURNT - clear' : `${PIZZAS[ov[1]].name} - take out!`;
      const on = el.querySelector('.on'); if (on.textContent !== label) on.textContent = label;
      if (state === 'ready' && !el._rung) { el._rung = true; this.game.audio.play('ready'); }
      if (state === 'baking') el._rung = false;
    });
  }

  // ---- boxer ----
  boxer(g, st) {
    const [f, oid, dk] = g.boxes[st.i];
    const byId = new Map(g.orders.map((o) => [o[0], o]));
    const o = byId.get(oid);
    this.firstRack = g.rack[0]?.[0];
    const dest = (x) => (x[2] === 'delivery' ? `delivery ${x[5]}` : x[2] === 'drive' ? 'drive-thru' : 'pickup');
    const step = !f ? 1 : !o ? 2 : (o[4] && !dk) ? 3 : 4;
    const sig = JSON.stringify(['b', st.i, f, oid, dk, g.rack, this.fold, g.stock.boxes, g.stock.drinks, g.shelf.length]);
    const rack = g.rack.map(([rid, p]) => {
      const ro = byId.get(rid);
      return `<button class="opt rackp" data-a="box" data-v="pick:${rid}" ${step === 2 ? '' : 'disabled'}>${pizzaHtml(pizzaLayers(p), 'sm cooked')}<span>#${ro ? ro[1] : '?'} ${PIZZAS[p].name}</span><small>${ro ? dest(ro) : ''}${ro && ro[4] ? ' + ' + DRINKS[ro[4]].name : ''}</small></button>`;
    }).join('') || '<div class="none">Waiting for pizzas from the ovens...</div>';
    const html = `<div class="card wide">
      <div class="ptitle">Boxing table ${st.i + 1}<span>Boxes ${g.stock.boxes} - Drinks ${g.stock.drinks}</span></div>
      <div class="steps">${['Fold a box', 'Pick a pizza', 'Add drink', 'Send it'].map((t, i) => `<div class="step${step === i + 1 ? ' now' : step > i + 1 ? ' done' : ''}">${i + 1}. ${t}</div>`).join('')}</div>
      <div class="boxrow">
        <div class="boxview">${!f ? `<div class="flatbox f${this.fold}"><i></i><i></i><i></i></div>` : `<div class="openbox">${o ? pizzaHtml(pizzaLayers(o[3]), 'sm cooked') : ''}${dk && o ? drinkDot(o[4]) : ''}</div>`}
          ${o ? `<div class="hint">#${o[1]} ${PIZZAS[o[3]].name}${o[4] ? ' + ' + DRINKS[o[4]].name : ''} - ${dest(o)}</div>` : ''}</div>
        <div class="boxbtns">
          <button class="big" data-a="fold" ${step === 1 ? '' : 'disabled'}>${this.fold ? `Fold (${3 - this.fold} more)` : 'Fold box'} <kbd>1</kbd></button>
          <button class="big" data-a="box" data-v="drink" ${step === 3 ? '' : 'disabled'}>Add ${o && o[4] ? DRINKS[o[4]].name : 'drink'} <kbd>3</kbd></button>
          <button class="big go" data-a="box" data-v="send" ${step === 4 ? '' : 'disabled'}>Send <kbd>Enter</kbd></button>
          <button class="opt trash" data-a="box" data-v="trash" ${f ? '' : 'disabled'}><span>Start over</span></button>
        </div>
      </div>
      <div class="rack"><div class="sub">Warm rack (press 2 for the first)</div>${rack}</div>
    </div>`;
    return [sig, html];
  }

  // ---- delivery shelf ----
  shelf(g, me) {
    const byId = new Map(g.orders.map((o) => [o[0], o]));
    const sig = JSON.stringify(['s', g.shelf, me.carry]);
    const html = `<div class="card">
      <div class="ptitle">Delivery shelf<span>Carrying ${me.carry.length}/4</span></div>
      <div class="shelfrow">${g.shelf.map((id) => { const o = byId.get(id); return o ? `<div class="tag"><b>${o[5]}</b><small>#${o[1]}</small></div>` : ''; }).join('') || '<div class="none">No boxed orders yet.</div>'}</div>
      <button class="big go" data-a="take" ${g.shelf.length && me.carry.length < 4 ? '' : 'disabled'}>Take orders <kbd>E</kbd></button>
      <div class="hint">Then hop in a delivery car out the back (E) and follow the mini map.</div>
    </div>`;
    return [sig, html];
  }

  // ---- supplier at the depot ----
  depot(g, me) {
    const v = g.veh.find((x) => x[0] === me.veh);
    const cargo = v ? v[2] : [];
    const sig = JSON.stringify(['d', cargo, g.stock]);
    const html = `<div class="card wide">
      <div class="ptitle">Depot loading bay<span>Truck ${cargo.length}/${STOCK.truckCrates}</span></div>
      <div class="crates">${STOCK_ITEMS.map((k) => {
        const lv = g.stock[k], pct = Math.min(100, (lv / STOCK.max) * 100);
        return `<button class="opt crate" data-a="load" data-v="${k}" ${cargo.length < STOCK.truckCrates ? '' : 'disabled'}><i class="cr" style="--c:${STOCK_INFO[k].color}"></i><span>${STOCK_INFO[k].name}</span><i class="lvl ${lv < STOCK.lowAt ? 'low' : ''}"><i style="width:${pct}%"></i></i></button>`;
      }).join('')}</div>
      <div class="cargo">${Array.from({ length: STOCK.truckCrates }, (_, i) => cargo[i] ? `<button class="slot" data-a="unload1" data-v="${i}" title="Remove"><i class="cr" style="--c:${STOCK_INFO[cargo[i]].color}"></i>${STOCK_INFO[cargo[i]].name}</button>` : '<div class="slot empty"></div>').join('')}</div>
      <div class="hint">Red bars are running low. Load up, then drive back to the supply dock behind the restaurant.</div>
    </div>`;
    return [sig, html];
  }
}
