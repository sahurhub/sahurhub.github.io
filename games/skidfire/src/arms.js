// SKIDFIRE - the weapon menu (B). In Free-for-all and Team Deathmatch everything is free: pick a main weapon and a pistol.
// In Bomb Defusal it is the shop: things cost money, and only in the first seconds of a round, near your own start.
// Click a weapon, or press its number. B or the Done button goes back to the game; Esc closes it too.
import { WEAPONS, MAIN, PISTOLS } from '../shared/weapons.js';
import { SHOP } from '../shared/modes/bomb.js';
import { ICON } from './hud.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// bars from 0 to 1: how hard one shot hits, how fast it fires, how far it keeps its damage, how many shots before reloading
const bars = (id) => {
  const W = WEAPONS[id], hit = W.damage * (W.pellets || 1);
  return [['Damage', Math.min(1, hit / 150)], ['Speed', Math.min(1, W.rpm / 860)], ['Range', Math.min(1, W.range[1] / 120)], ['Bullets', Math.min(1, W.mag / 30)]];
};
const KIT = { name: 'Defuse kit', kind: 'Gear', text: 'Defuse the bomb in 3.5 seconds instead of 7. For defenders.' };
const nameOf = (id) => (id === 'kit' ? KIT.name : WEAPONS[id].name);

export class Arms {
  // set: the settings (main, pistol are kept there). pick(main, pistol): called after every change, returns true when it took effect at once.
  constructor(set, pick) {
    this.set = set; this.pick = pick; this.el = document.createElement('section'); this.el.className = 'arms'; this.el.hidden = true;
    document.body.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.done !== undefined) this.onDone?.(); else this.choose(b.dataset.id);
    });
  }
  get open() { return !this.el.hidden; }
  // shop: null (everything free), or { money(), time(), offer(id), buy(id) } for Bomb Defusal
  show(shop = null) {
    this.shop = shop; this.note = ''; this.was = null; this.draw(); this.el.hidden = false;
    clearInterval(this.tick); if (shop) this.tick = setInterval(() => this.draw(), 250);     // money and the time left change by themselves
  }
  hide() { this.el.hidden = true; clearInterval(this.tick); }

  choose(id) {
    if (this.shop) {
      if (!SHOP.includes(id)) return;
      const r = this.shop.buy(id);
      this.note = r === true ? `Bought: ${nameOf(id)}` : r; this.draw(); return;
    }
    if (!WEAPONS[id]) return;
    if (MAIN.includes(id)) this.set.main = id; else if (PISTOLS.includes(id)) this.set.pistol = id; else return;
    const now = this.pick(this.set.main, this.set.pistol);
    this.note = now ? 'Changed now.' : 'You get it the next time you come back in.';
    this.draw();
  }
  // number keys: 1-5 the main weapons, 6-7 the pistols (and 8 the kit in the shop). Returns true when the key was used.
  key(code) {
    const n = /^(?:Digit|Numpad)([1-8])$/.exec(code); if (!n) return false;
    const all = this.shop ? SHOP : [...MAIN, ...PISTOLS], id = all[+n[1] - 1];
    if (id) this.choose(id);
    return !!id;
  }

  card(id, k, on, shop = null) {
    const W = id === 'kit' ? KIT : WEAPONS[id], o = shop ? shop.offer(id) : null;
    const cls = [on || (o && o.owned) ? 'on' : '', o && !o.can && !o.owned ? 'off' : ''].join(' ');
    return `<li><button data-id="${id}" class="${cls}" title="${o && o.why ? esc(o.why) : ''}"><kbd>${k}</kbd><b>${esc(W.name)}</b><em>${W.kind}</em>${ICON[id] || (id === 'kit' ? '<svg class="w" width="30" height="16" viewBox="0 0 30 16"><path d="M2 5h26v9H2zM10 2h10v3H10z"/></svg>' : '')}<span>${esc(W.text || '')}</span>
      ${id === 'kit' ? '' : `<div class="stats">${bars(id).map(([n, v]) => `${n}<i><u style="width:${Math.round(v * 100)}%"></u></i>`).join('')}</div>`}${o ? `<i class="price">${o.owned ? 'Yours' : '$' + o.price}</i>` : ''}</button></li>`;
  }
  draw() {
    if (this.shop) return this.drawShop();
    const s = this.set;
    this.el.innerHTML = `<header><h2>Weapons</h2><span>Everything is free. Changes at once while you are protected after coming in.</span></header>
      <h3>Main weapon (1)</h3><ul>${MAIN.map((id, i) => this.card(id, i + 1, s.main === id)).join('')}</ul>
      <h3>Pistol (2)</h3><ul>${PISTOLS.map((id, i) => this.card(id, MAIN.length + i + 1, s.pistol === id)).join('')}</ul>
      <footer>${this.note ? `<b>${this.note}</b>  ` : ''}Press <b>B</b> to go back, or <button class="plain" data-done style="margin:0 0 0 6px">Done</button></footer>`;
  }
  drawShop() {
    const s = this.shop, t = s.time(), k = (id) => SHOP.indexOf(id) + 1;
    const key = `${s.money()}|${Math.ceil(t)}|${this.note}|${SHOP.map((id) => { const o = s.offer(id); return o.can + '' + o.owned; }).join()}`;
    if (key === this.was) return; this.was = key;
    this.el.innerHTML = `<header><h2>Buy</h2><span><b class="cashnow">$${s.money()}</b>  ·  ${t > 0 ? `buying ends in ${Math.ceil(t)} s` : 'buying time is over'}</span></header>
      <h3>Main weapon (1)</h3><ul>${SHOP.filter((id) => MAIN.includes(id)).map((id) => this.card(id, k(id), false, s)).join('')}</ul>
      <h3>Pistol (2) and gear</h3><ul>${SHOP.filter((id) => !MAIN.includes(id)).map((id) => this.card(id, k(id), false, s)).join('')}</ul>
      <footer>${this.note ? `<b>${esc(this.note)}</b>  ` : ''}Lost if you go down. Kept, with full ammo, if you live through the round. Press <b>B</b> to go back, or <button class="plain" data-done style="margin:0 0 0 6px">Done</button></footer>`;
  }
}
