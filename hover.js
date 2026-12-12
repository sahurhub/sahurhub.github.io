/*
  Hub CLP hover animations (2026-12-12). Everything that moves under the mouse lives here:

    cards      the one under the pointer lifts and tilts in 3D, its picture slides the other way,
               a light streak follows the pointer, the cards around it are pushed aside, and the
               whole page takes that opsec's colour (app.js ambient)
    rail       the row of small covers swells under the pointer like a dock
    hero       the big picture and the text drift at different speeds
    buttons    a colour fill grows from where the pointer came in; some also pull toward it
    sliders    one highlight glides between tabs, category chips and list rows
    school     the blocks of the day swell under the pointer

  Only for a real mouse or trackpad, and never with "reduce motion" on. Every frame changes only
  transforms, so it stays smooth on slow laptops, and nothing runs while nothing is moving.
*/
(function () {
  'use strict';

  var fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function off() { return !fine.matches || calm.matches; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // ---------------------------------------------------------------------------
  // One loop and small springs
  // ---------------------------------------------------------------------------

  var moving = new Set();
  var frame = 0;
  var last = 0;

  function wake(thing) {
    moving.add(thing);
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(run); }
  }
  function run(now) {
    var dt = clamp((now - last) / 1000, 0.001, 0.04);
    last = now;
    moving.forEach(function (thing) { if (!thing.step(dt)) moving.delete(thing); });
    frame = moving.size ? requestAnimationFrame(run) : 0;
  }

  // { x: now, t: target, v: speed }. stiff and damp decide how bouncy it is.
  function spring(x, stiff, damp) { return { x: x, t: x, v: 0, k: stiff || 260, c: damp || 22 }; }
  function move(s, dt) {
    var n = Math.ceil(dt / 0.008);
    var h = dt / n;
    for (var i = 0; i < n; i++) {
      s.v += (-s.k * (s.x - s.t) - s.c * s.v) * h;
      s.x += s.v * h;
    }
    if (Math.abs(s.x - s.t) < 0.0015 && Math.abs(s.v) < 0.02) { s.x = s.t; s.v = 0; return false; }
    return true;
  }
  function moveAll(list, dt) {
    var busy = false;
    for (var i = 0; i < list.length; i++) if (move(list[i], dt)) busy = true;
    return busy;
  }

  // ---------------------------------------------------------------------------
  // Cards
  // ---------------------------------------------------------------------------

  var grids = new WeakMap();

  function gridOf(el) {
    var g = grids.get(el);
    if (!g) {
      g = { el: el, cards: new Map(), hot: null, step: stepGrid };
      grids.set(el, g);
    }
    return g;
  }
  function cardOf(g, el) {
    var c = g.cards.get(el);
    if (!c) {
      c = {
        el: el, art: el.querySelector('.card-art'), cover: el.querySelector('.card-art .cover'), shine: el.querySelector('.card-shine'),
        x: spring(0, 230, 20), y: spring(0, 230, 20), s: spring(1, 300, 17),
        rx: spring(0, 210, 18), ry: spring(0, 210, 18), px: spring(0, 160, 20), py: spring(0, 160, 20), z: spring(1, 180, 22),
        g: spring(-60, 120, 20)
      };
      c.all = [c.x, c.y, c.s, c.rx, c.ry, c.px, c.py, c.z, c.g];
      g.cards.set(el, c);
    }
    return c;
  }

  function stepGrid(dt) {
    var g = this;
    var busy = false;
    g.cards.forEach(function (c, el) {
      if (!el.isConnected) { g.cards.delete(el); return; }
      if (moveAll(c.all, dt)) busy = true;
      else if (g.hot !== el && !g.hot) { // back to rest: leave no styles behind
        el.style.transform = c.art.style.transform = '';
        if (c.cover) c.cover.style.transform = '';
        if (c.shine) c.shine.style.transform = '';
        g.cards.delete(el);
        return;
      }
      el.style.transform = 'translate3d(' + c.x.x.toFixed(2) + 'px,' + c.y.x.toFixed(2) + 'px,0) scale(' + c.s.x.toFixed(4) + ')';
      c.art.style.transform = 'perspective(760px) rotateX(' + c.rx.x.toFixed(2) + 'deg) rotateY(' + c.ry.x.toFixed(2) + 'deg)';
      if (c.cover) c.cover.style.transform = 'translate3d(' + c.px.x.toFixed(2) + 'px,' + c.py.x.toFixed(2) + 'px,0) scale(' + c.z.x.toFixed(4) + ')';
      if (c.shine) c.shine.style.transform = 'translate3d(' + c.g.x.toFixed(1) + '%,0,0) skewX(-14deg)';
    });
    return busy;
  }

  function heatCard(grid, el) {
    var g = gridOf(grid);
    if (g.hot === el) return;
    if (g.hot) coolCard(g.hot, g);
    g.hot = el;
    grid.classList.toggle('has-hot', !!el);
    if (!el) {
      g.cards.forEach(function (c) { c.x.t = c.y.t = 0; c.s.t = 1; });
      if (window.SahurHub && window.SahurHub.ambient) window.SahurHub.ambient(null);
      wake(g);
      return;
    }
    el.classList.add('is-hot');
    if (window.SahurHub && window.SahurHub.ambient) window.SahurHub.ambient(el.dataset.id);
    // Push the others away, the near ones the most.
    var w = el.offsetWidth;
    var hx = el.offsetLeft + w / 2;
    var hy = el.offsetTop + el.offsetHeight / 2;
    Array.prototype.forEach.call(grid.children, function (other) {
      if (!other.classList.contains('card')) return;
      var c = cardOf(g, other);
      if (other === el) { c.x.t = 0; c.y.t = 0; c.s.t = 1.085; c.z.t = 1.16; return; }
      var dx = other.offsetLeft + w / 2 - hx;
      var dy = other.offsetTop + other.offsetHeight / 2 - hy;
      var d = Math.hypot(dx, dy) || 1;
      var push = 17 * Math.exp(-Math.pow(d / (w * 1.5), 2));
      c.x.t = dx / d * push;
      c.y.t = dy / d * push;
      c.s.t = 1 - 0.03 * Math.exp(-Math.pow(d / (w * 1.7), 2));
    });
    wake(g);
  }
  function coolCard(el, g) {
    el.classList.remove('is-hot');
    var c = g.cards.get(el);
    if (!c) return;
    c.rx.t = c.ry.t = c.px.t = c.py.t = 0;
    c.z.t = 1;
    c.g.t = c.g.x > 50 ? 260 : -60; // the streak leaves on the side it is nearest
  }
  function aimCard(grid, el, e) {
    var g = gridOf(grid);
    var c = cardOf(g, el);
    var box = grid.getBoundingClientRect();
    var fx = clamp((e.clientX - box.left - el.offsetLeft) / el.offsetWidth, 0, 1) - 0.5;
    var fy = clamp((e.clientY - box.top - el.offsetTop) / c.art.offsetHeight, 0, 1) - 0.5;
    c.ry.t = fx * 17;
    c.rx.t = -fy * 15;
    c.px.t = -fx * 18;
    c.py.t = -fy * 13;
    c.g.t = 40 + fx * 170;
    wake(g);
  }

  // ---------------------------------------------------------------------------
  // Docks: the rail of covers and the blocks of the school day
  // ---------------------------------------------------------------------------

  var docks = new WeakMap();

  // o.reach: how far the swelling goes (px). o.grow: how big (0.2 = 20%). o.tall: only upwards.
  function dockOf(box, o) {
    var d = docks.get(box);
    if (!d) { d = { box: box, o: o, items: [], step: stepDock }; docks.set(box, d); }
    return d;
  }
  function aimDock(box, o, e) {
    var d = dockOf(box, o);
    var kids = box.children;
    if (d.items.length !== kids.length || (d.items[0] && d.items[0].el !== kids[0])) {
      d.items = Array.prototype.map.call(kids, function (el) { return { el: el, s: spring(1, 330, 22), x: spring(0, 330, 26) }; });
    }
    var mx = e.clientX - box.getBoundingClientRect().left + box.scrollLeft;
    var first = kids[0] ? kids[0].offsetParent === box ? 0 : box.offsetLeft : 0;
    var total = 0;
    var anchor = 0;
    d.items.forEach(function (it) {
      it.w = it.el.offsetWidth;
      it.l = it.el.offsetLeft - first;
      var far = Math.abs(mx - (it.l + it.w / 2)) / o.reach;
      var f = far < 1 ? Math.pow(Math.cos(far * Math.PI / 2), 2) : 0;
      it.s.t = 1 + o.grow * f;
      it.e = o.tall ? 0 : it.w * (it.s.t - 1);
      it.before = total;
      if (mx >= it.l + it.w) anchor += it.e;
      else if (mx > it.l) anchor += it.e * (mx - it.l) / it.w;
      total += it.e;
    });
    // Keep the first and last cover from being pushed out of the row.
    var fix = Math.max(0, anchor - box.scrollLeft) - Math.max(0, total - anchor - Math.max(0, box.scrollWidth - box.clientWidth - box.scrollLeft));
    d.items.forEach(function (it) { it.x.t = o.tall ? 0 : it.before + it.e / 2 - anchor + fix; });
    wake(d);
  }
  function restDock(box) {
    var d = docks.get(box);
    if (!d) return;
    d.items.forEach(function (it) { it.s.t = 1; it.x.t = 0; });
    wake(d);
  }
  function stepDock(dt) {
    var busy = false;
    var o = this.o;
    this.items.forEach(function (it) {
      var b = move(it.s, dt);
      if (move(it.x, dt) || b) busy = true;
      it.el.style.transform = !busy && it.s.x === 1 && it.x.x === 0 ? ''
        : o.tall ? 'scaleY(' + it.s.x.toFixed(3) + ')'
        : 'translate3d(' + it.x.x.toFixed(2) + 'px,0,0) scale(' + it.s.x.toFixed(4) + ')';
    });
    return busy;
  }

  var RAIL = { reach: 300, grow: 0.24 };
  var DAY = { reach: 70, grow: 0.9, tall: true };

  // ---------------------------------------------------------------------------
  // Hero: depth
  // ---------------------------------------------------------------------------

  var hero = {
    x: spring(0, 70, 16), y: spring(0, 70, 16), z: spring(1, 60, 15),
    step: function (dt) {
      var busy = moveAll([this.x, this.y, this.z], dt);
      var rest = !busy && this.z.t === 1;
      if (this.pic) this.pic.style.transform = rest ? '' : 'translate3d(' + (this.x.x * -22).toFixed(2) + 'px,' + (this.y.x * -14).toFixed(2) + 'px,0) scale(' + this.z.x.toFixed(4) + ')';
      if (this.info) this.info.style.transform = rest ? '' : 'translate3d(' + (this.x.x * 9).toFixed(2) + 'px,' + (this.y.x * 6).toFixed(2) + 'px,0)';
      return busy;
    }
  };
  function aimHero(el, e) {
    var r = el.getBoundingClientRect();
    hero.pic = el.querySelector('.hero-move');
    hero.info = el.querySelector('.hero-info');
    hero.x.t = (e.clientX - r.left) / r.width - 0.5;
    hero.y.t = (e.clientY - r.top) / r.height - 0.5;
    hero.z.t = 1.06;
    wake(hero);
  }
  function restHero() { hero.x.t = hero.y.t = 0; hero.z.t = 1; wake(hero); }

  // ---------------------------------------------------------------------------
  // Buttons: the fill starts where the pointer comes in, and [data-pull] follows it a little
  // ---------------------------------------------------------------------------

  var FILL = '.btn, .tb-btn, .card-play';
  var pulls = new WeakMap();

  function origin(el, e) {
    var r = el.getBoundingClientRect();
    el.style.setProperty('--bx', (e.clientX - r.left).toFixed(0) + 'px');
    el.style.setProperty('--by', (e.clientY - r.top).toFixed(0) + 'px');
  }
  function pull(el, e) {
    var p = pulls.get(el);
    if (!p) {
      p = { el: el, x: spring(0, 260, 15), y: spring(0, 260, 15), step: function (dt) {
        var busy = moveAll([this.x, this.y], dt);
        // "translate", so it adds to any transform the button already has.
        this.el.style.translate = !busy && !this.x.x && !this.y.x ? '' : this.x.x.toFixed(2) + 'px ' + this.y.x.toFixed(2) + 'px';
        return busy;
      } };
      pulls.set(el, p);
    }
    if (e) {
      var r = el.getBoundingClientRect();
      p.x.t = clamp((e.clientX - r.left - r.width / 2 + p.x.x) * 0.28, -9, 9);
      p.y.t = clamp((e.clientY - r.top - r.height / 2 + p.y.x) * 0.28, -7, 7);
    } else p.x.t = p.y.t = 0;
    wake(p);
  }

  // ---------------------------------------------------------------------------
  // Sliders: [data-glide="<selector of the items>"] gets one highlight that glides between them
  // ---------------------------------------------------------------------------

  function glide(box, item) {
    var g = box.querySelector(':scope > .glide');
    if (!item) { if (g) g.classList.remove('on'); return; }
    if (!g) {
      g = document.createElement(/^[uo]l$/i.test(box.tagName) ? 'li' : 'span');
      g.className = 'glide';
      g.setAttribute('aria-hidden', 'true');
      g.setAttribute('role', 'presentation');
      box.prepend(g);
    }
    var jump = !g.classList.contains('on');
    if (jump) g.style.transition = 'none';
    g.style.width = item.offsetWidth + 'px';
    g.style.height = item.offsetHeight + 'px';
    g.style.transform = 'translate(' + item.offsetLeft + 'px,' + item.offsetTop + 'px)';
    if (jump) { g.getBoundingClientRect(); g.style.transition = ''; }
    g.classList.add('on');
  }

  // ---------------------------------------------------------------------------
  // Listening
  // ---------------------------------------------------------------------------

  var now = { grid: null, card: null, rail: null, day: null, hero: null, pull: null, fill: null, glide: null };

  function onMove(e) {
    if (e.pointerType !== 'mouse' || off()) return;
    var t = e.target.closest ? e.target : null;
    function at(sel) { return t ? t.closest(sel) : null; }

    var card = at('.card');
    var grid = card && card.closest('.grid');
    if (now.grid && now.grid !== grid) { heatCard(now.grid, null); now.grid = null; }
    if (card && grid) { now.grid = grid; heatCard(grid, card); aimCard(grid, card, e); }
    now.card = card;

    var rail = at('.rail');
    if (now.rail && now.rail !== rail) restDock(now.rail);
    if (rail) aimDock(rail, RAIL, e);
    now.rail = rail;

    var day = at('.sc-day');
    if (now.day && now.day !== day) restDock(now.day);
    if (day) aimDock(day, DAY, e);
    now.day = day;

    var h = at('.hero');
    if (h) aimHero(h, e); else if (now.hero) restHero();
    now.hero = h;

    var fill = at(FILL);
    if (fill !== now.fill) {
      if (now.fill) origin(now.fill, e); // shrinks back toward where the pointer left
      if (fill) origin(fill, e);
      now.fill = fill;
    }

    var p = at('[data-pull]');
    if (now.pull && now.pull !== p) pull(now.pull, null);
    if (p) pull(p, e);
    now.pull = p;

    var box = at('[data-glide]');
    if (now.glide && now.glide !== box) glide(now.glide, null);
    if (box) {
      var item = t.closest(box.getAttribute('data-glide'));
      if (item && box.contains(item)) glide(box, item);
    }
    now.glide = box;
  }
  function leave() {
    if (now.grid) heatCard(now.grid, null);
    if (now.rail) restDock(now.rail);
    if (now.day) restDock(now.day);
    if (now.hero) restHero();
    if (now.pull) pull(now.pull, null);
    if (now.glide) glide(now.glide, null);
    now = { grid: null, card: null, rail: null, day: null, hero: null, pull: null, fill: null, glide: null };
  }

  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerover', onMove, { passive: true }); // the page scrolled under a still mouse
  document.documentElement.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
})();
