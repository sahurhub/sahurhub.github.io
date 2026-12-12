// Theme scenes (Settings > Theme): pictures drawn out of text characters that sit behind
// the page. Christmas (a snowy night: cabin, big tree, moon, Santa) and Neo Tokyo (a rainy
// night city) live here; Saturn registers itself from saturn.js.
//  - SahurHubScenes.start(id, afterEl, {still}) / stop(): the moving background (app.js)
//  - SahurHubScenes.previews(root): live mini copies of every theme in the Settings picker
//  - SahurHubScenes.drawStill(id, ctx, w, h): one still frame (Desktop Mode's wallpaper)
// Each scene: build(ctx, w, h, opts) works out everything that never moves once (drawn into an
// offscreen picture), draw(ctx, scene, t, dt, opts) paints that plus the moving bits.
(function () {
  'use strict';

  var FONT_PX = 11;
  var FONT = FONT_PX + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  var FONT_JP = 'bold 12px "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", "Meiryo", "Hiragino Sans", "MS Gothic", sans-serif';
  var LOW_END = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  var REG = {};

  function register(id, art) { REG[id] = art; }

  // ---------------------------------------------------------------------------
  // Helpers: a grid of character cells, painted once into an offscreen picture
  // ---------------------------------------------------------------------------
  var charW = 0;
  function makeGrid(ctx, w, h) {
    if (!charW) { ctx.save(); ctx.font = FONT; charW = Math.max(5, ctx.measureText('M').width); ctx.restore(); }
    return { CW: charW, CH: FONT_PX, cols: Math.ceil(w / charW) + 1, rows: Math.ceil(h / FONT_PX) + 1, w: w, h: h };
  }

  function hash(a, b, s) {
    var h = (a * 374761393 + b * 668265263 + (s || 0) * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function rng(seed) { var s = seed % 2147483647 || 1; return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  function q(a) { return Math.max(0, Math.min(1, Math.round(a * 10) / 10)); }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + q(a) + ')'; }
  function frac(x) { return x - Math.floor(x); }

  function Layer(g) {
    var n = g.cols * g.rows;
    this.g = g; this.ch = new Array(n); this.fg = new Array(n); this.bg = new Array(n);
  }
  Layer.prototype.put = function (c, r, ch, fg, bg) {
    var g = this.g;
    if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return;
    var i = r * g.cols + c;
    if (ch != null) { this.ch[i] = ch; this.fg[i] = fg; }
    if (bg != null) this.bg[i] = bg;
  };
  Layer.prototype.empty = function (c, r) {
    var i = r * this.g.cols + c;
    return !this.bg[i] && (!this.ch[i] || this.ch[i] === ' ');
  };
  // Calls fn(c, r, x, y) for every cell whose centre (x, y in pixels) is inside the box.
  Layer.prototype.box = function (x0, y0, x1, y1, fn) {
    var g = this.g;
    var c0 = Math.max(0, Math.floor(x0 / g.CW)), c1 = Math.min(g.cols - 1, Math.ceil(x1 / g.CW));
    var r0 = Math.max(0, Math.floor(y0 / g.CH)), r1 = Math.min(g.rows - 1, Math.ceil(y1 / g.CH));
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) fn(c, r, c * g.CW + g.CW / 2, r * g.CH + g.CH / 2);
  };
  Layer.prototype.cellOf = function (x, y) { return [Math.floor(x / this.g.CW), Math.floor(y / this.g.CH)]; };

  function paintLayer(ctx, L) {
    var g = L.g, n = g.cols * g.rows, bgs = new Map(), fgs = new Map(), i, arr;
    for (i = 0; i < n; i++) {
      if (L.bg[i]) { arr = bgs.get(L.bg[i]); if (!arr) bgs.set(L.bg[i], arr = []); arr.push(i); }
      if (L.ch[i] && L.ch[i] !== ' ') { arr = fgs.get(L.fg[i]); if (!arr) fgs.set(L.fg[i], arr = []); arr.push(i); }
    }
    bgs.forEach(function (list, color) {
      ctx.fillStyle = color;
      for (var k = 0; k < list.length; k++) { var c = list[k] % g.cols, r = (list[k] / g.cols) | 0; ctx.fillRect(c * g.CW, r * g.CH, g.CW + 0.6, g.CH + 0.6); }
    });
    ctx.font = FONT; ctx.textBaseline = 'top';
    fgs.forEach(function (list, color) {
      ctx.fillStyle = color;
      for (var k = 0; k < list.length; k++) { var c = list[k] % g.cols, r = (list[k] / g.cols) | 0; ctx.fillText(L.ch[list[k]], c * g.CW, r * g.CH); }
    });
  }

  function offscreen(ctx, w, h) {
    var t = ctx.getTransform ? ctx.getTransform() : { a: 1 };
    var dpr = t.a || 1;
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    var x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas: c, ctx: x };
  }

  function skyGradient(ctx, w, h, stops) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function glyph(ctx, g, ch, c, r, color) { ctx.fillStyle = color; ctx.fillText(ch, c * g.CW, r * g.CH); }

  // Twinkling stars: picked from empty sky cells once everything else is painted.
  function pickStars(L, list, maxRow, seed, rate) {
    var g = L.g;
    for (var r = 0; r < Math.min(g.rows, maxRow); r++) {
      for (var c = 0; c < g.cols; c++) {
        var h = hash(c, r, seed);
        if (!L.empty(c, r)) continue;
        if (h < rate) L.put(c, r, '.', 'rgba(200,205,255,0.5)');
        else if (h < rate * 1.25) L.put(c, r, '+', 'rgba(215,220,255,0.6)');
        else if (h < rate * 1.7) list.push({ c: c, r: r, ph: h * 977, ch: h < rate * 1.45 ? '+' : '*' });
      }
    }
  }
  function drawTwinkles(ctx, g, list, t) {
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var a = Math.sin(t * 1.4 + s.ph);
      a = 0.25 + 0.75 * a * a;
      glyph(ctx, g, s.ch, s.c, s.r, 'rgba(225,228,255,' + q(a) + ')');
    }
  }

  // ===========================================================================
  // CHRISTMAS: a snowy night (moon, holly, string lights, Santa's sleigh, a big tree
  // with presents, a log cabin with a snowman, pines and a little village).
  // ===========================================================================
  var XMAS_BULBS = ['#ff4553', '#ffd24a', '#4be37a', '#4aa3ff', '#ff9f2a', '#f5f5ff'];

  function buildChristmas(ctx, w, h) {
    var g = makeGrid(ctx, w, h), L = new Layer(g), W = w, H = h;
    var A = { stars: [], bulbs: [], orn: [], eave: [], halo: [] };
    var horizon = H * 0.63, groundY = H * 0.885;
    var S = Math.min(W / 1.55, H);          // a size that doesn't stretch on wide or tall screens
    function gY(x) { return groundY + H * 0.01 * Math.sin(x / W * 7 + 1) + H * 0.006 * Math.sin(x / W * 19); }
    function farY(x) { return horizon + H * 0.018 * Math.sin(x / W * 5.3 + 0.7) + H * 0.012 * Math.sin(x / W * 13 + 2); }
    function nearY(x) { return H * 0.745 + H * 0.02 * Math.sin(x / W * 4.1 + 2.2) + H * 0.01 * Math.sin(x / W * 11); }

    // Moon with a soft glow.
    // (a little right of the reference picture, so it isn't behind the big Hub CLP title)
    var mx = Math.min(W * 0.33, S * 0.55), my = H * 0.17, mr = S * 0.085;
    var craters = [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.18], [0.05, -0.48, 0.12], [-0.12, 0.38, 0.15], [0.42, -0.28, 0.1]];
    L.box(mx - mr * 1.8, my - mr * 1.8, mx + mr * 1.8, my + mr * 1.8, function (c, r, x, y) {
      var d = Math.hypot(x - mx, y - my);
      if (d < mr) {
        var u = (x - mx) / mr, v = (y - my) / mr, inC = false;
        for (var k = 0; k < craters.length; k++) if (Math.hypot(u - craters[k][0], v - craters[k][1]) < craters[k][2]) inC = true;
        var edge = d > mr * 0.82 && u > 0;
        if (inC) L.put(c, r, 'o', '#bfb184', '#d6c99c');
        else L.put(c, r, hash(c, r, 3) < 0.5 ? '%' : '#', '#e0d4a8', edge ? '#ddd0a4' : '#efe4bf');
      } else if (d < mr * 1.8) {
        var a = 1 - (d - mr) / (mr * 0.8);
        if (hash(c, r, 4) < 0.35 + 0.5 * a) L.put(c, r, a > 0.55 ? ':' : '.', rgba([255, 236, 190], 0.12 + 0.4 * a));
      }
    });

    // Holly in the top-left corner.
    var hx = Math.min(W * 0.1, S * 0.17);
    var leaves = [[hx - S * 0.04, H * 0.025, -0.45, S * 0.06, S * 0.022], [hx + S * 0.035, H * 0.04, 0.5, S * 0.06, S * 0.022], [hx - S * 0.005, H * 0.075, 1.35, S * 0.05, S * 0.02], [hx + S * 0.08, H * 0.02, -0.2, S * 0.045, S * 0.018]];
    leaves.forEach(function (lf) {
      var cx = lf[0], cy = lf[1], ang = lf[2], a = lf[3], b = lf[4], ca = Math.cos(ang), sa = Math.sin(ang);
      L.box(cx - a, cy - a, cx + a, cy + a, function (c, r, x, y) {
        var dx = x - cx, dy = y - cy, u = (dx * ca + dy * sa) / a, v = (-dx * sa + dy * ca) / b, e = u * u + v * v;
        if (e > 1) return;
        if (Math.abs(v) < 0.18) L.put(c, r, '-', '#7fd88a', '#1f6b33');
        else L.put(c, r, e > 0.62 ? '^' : '#', e > 0.62 ? '#5cc46e' : '#38a24f', '#1f6b33');
      });
    });
    [[hx + S * 0.005, H * 0.05], [hx + S * 0.022, H * 0.058], [hx + S * 0.012, H * 0.072], [hx - S * 0.01, H * 0.062]].forEach(function (bp) {
      var br = S * 0.011;
      L.box(bp[0] - br, bp[1] - br, bp[0] + br, bp[1] + br, function (c, r, x, y) {
        if (Math.hypot(x - bp[0], y - bp[1]) < br * 1.05) L.put(c, r, 'o', '#ff6a72', '#b3202c');
      });
    });

    // String of lights across the top right (the bulbs twinkle, see drawChristmas).
    var lx0 = W * 0.66, lx1 = W * 0.97, ly0 = H * 0.03, ly1 = H * 0.022, sag = H * 0.035, n = 0;
    for (var x = lx0; x <= lx1; x += g.CW) {
      var tt = (x - lx0) / (lx1 - lx0), f = frac(tt * 2), y = ly0 + (ly1 - ly0) * tt + sag * 4 * f * (1 - f);
      var cell = L.cellOf(x, y);
      L.put(cell[0], cell[1], '-', 'rgba(150,140,160,0.75)');
      if (n % 4 === 2) A.bulbs.push({ c: cell[0], r: cell[1] + 1, col: XMAS_BULBS[(n / 4 | 0) % XMAS_BULBS.length], ph: n * 1.7 });
      n++;
    }

    // Far hills, then nearer snowy hills.
    L.box(0, horizon - H * 0.05, W, groundY, function (c, r, x, y) {
      var hv = hash(c, r, 9);
      if (y >= nearY(x)) L.put(c, r, hv < 0.22 ? ':' : hv < 0.55 ? '.' : ' ', '#5d5994', '#302c55');
      else if (y >= farY(x)) L.put(c, r, hv < 0.18 ? '.' : ' ', '#433f70', '#221f3f');
    });
    // Pine trees along both ridges.
    function pine(px, base, ht, fg, bg) {
      L.box(px - ht * 0.4, base - ht, px + ht * 0.4, base, function (c, r, x, y) {
        var f = (y - (base - ht)) / ht, hw = ht * 0.36 * f * (0.75 + 0.25 * frac(f * 3.2));
        if (Math.abs(x - px) <= Math.max(g.CW * 0.5, hw)) L.put(c, r, f < 0.12 ? '^' : hash(c, r, 12) < 0.5 ? 'A' : '^', fg, bg);
      });
    }
    var rnd = rng(1225);
    for (var px = rnd() * 30; px < W; px += S * (0.035 + rnd() * 0.05)) pine(px, farY(px) + g.CH * 0.6, S * (0.04 + rnd() * 0.035), '#33436a', '#171c36');
    // Little village in the middle distance.
    for (var vx = W * 0.37; vx < W * 0.63; vx += S * (0.04 + rnd() * 0.025)) {
      var vb = nearY(vx) + g.CH * 1.6, vw = g.CW * (4 + Math.floor(rnd() * 3)), vh = g.CH * 2;
      L.box(vx, vb - vh - g.CH * 1.2, vx + vw, vb, function (c, r, x, y) {
        if (y < vb - vh) {
          var mid = vx + vw / 2, hw = (y - (vb - vh - g.CH * 1.2)) / (g.CH * 1.2) * vw / 2 + g.CW * 0.5;
          if (Math.abs(x - mid) <= hw) L.put(c, r, x < mid - g.CW * 0.5 ? '/' : x > mid + g.CW * 0.5 ? '\\' : '_', '#d9dbf0', '#8e91b8');
        } else L.put(c, r, hash(c, r, 14) < 0.35 ? ':' : ' ', '#ffcc66', '#2a2440');
      });
    }
    for (px = rnd() * 20; px < W; px += S * (0.03 + rnd() * 0.06)) {
      if (px > W * 0.36 && px < W * 0.64 && rnd() < 0.7) continue;
      pine(px, nearY(px) + g.CH * 1.4, S * (0.06 + rnd() * 0.05), '#2c3f5a', '#111a2d');
    }

    // Snowy ground.
    L.box(0, groundY - H * 0.03, W, H, function (c, r, x, y) {
      var top = gY(x);
      if (y < top) return;
      var d = (y - top) / (H - groundY + 1), hv = hash(c, r, 15);
      L.put(c, r, hv < 0.12 ? "'" : hv < 0.3 ? '.' : hv < 0.36 ? ':' : ' ', '#9ea2c8', d < 0.12 ? '#b9bcdd' : d < 0.5 ? '#c9cce6' : '#d6d8ee');
    });

    // Log cabin.
    var cx = Math.max(W * 0.22, S * 0.25), cw = Math.min(W * 0.24, S * 0.44), base = gY(cx) + H * 0.035;
    var wallH = cw * 0.33, roofH = cw * 0.18, over = cw * 0.06, wallTop = base - wallH, roofTop = wallTop - roofH;
    L.box(cx - cw / 2, wallTop, cx + cw / 2, base, function (c, r, x, y) {
      var ri = Math.floor((y - wallTop) / g.CH);
      var end = Math.abs(x - cx) > cw / 2 - g.CW * 1.1;
      L.put(c, r, end ? 'O' : ri % 2 ? '=' : '-', end ? '#b07a48' : ri % 2 ? '#9a6538' : '#7d4f2b', '#5a3a20');
    });
    [cx - cw * 0.27, cx + cw * 0.27].forEach(function (wx) {
      var ww = cw * 0.16, wh = wallH * 0.42, wy = wallTop + wallH * 0.32;
      L.box(wx - ww / 2, wy, wx + ww / 2, wy + wh, function (c, r, x, y) {
        var cross = Math.abs(x - wx) < g.CW * 0.55 || Math.abs(y - (wy + wh / 2)) < g.CH * 0.55;
        L.put(c, r, cross ? '+' : '#', cross ? '#7a4a2a' : '#ffe7a6', '#ffcf6b');
      });
      // warm light spilling onto the snow
      L.box(wx - ww, base, wx + ww, base + H * 0.05, function (c, r, x, y) {
        var e = Math.hypot((x - wx) / ww, (y - base) / (H * 0.05));
        if (e < 1 && hash(c, r, 16) < 0.7 - e * 0.5) L.put(c, r, '.', rgba([255, 190, 110], 0.6 - e * 0.4));
      });
    });
    var dw = cw * 0.13, dh = wallH * 0.78;
    L.box(cx - dw / 2, base - dh, cx + dw / 2, base, function (c, r) { L.put(c, r, '|', '#6e4424', '#4a2a14'); });
    var wr = Math.max(g.CW * 1.4, cw * 0.035), wyc = base - dh + dh * 0.32;
    L.box(cx - wr, wyc - wr, cx + wr, wyc + wr, function (c, r, x, y) {
      var d = Math.hypot(x - cx, y - wyc);
      if (d < wr && d > wr * 0.42) L.put(c, r, y > wyc + wr * 0.5 && Math.abs(x - cx) < g.CW ? '*' : 'o', y > wyc + wr * 0.5 && Math.abs(x - cx) < g.CW ? '#ff4553' : '#4fbf6c', '#1f6b33');
    });
    L.box(cx - cw / 2 - over, roofTop, cx + cw / 2 + over, wallTop, function (c, r, x, y) {
      var f = (y - roofTop) / roofH, hw = (cw * 0.31) + (cw / 2 + over - cw * 0.31) * f;
      if (Math.abs(x - cx) > hw) return;
      var last = y > wallTop - g.CH;
      L.put(c, r, last ? '~' : hash(c, r, 17) < 0.5 ? '#' : '@', last ? '#9ca1cf' : '#ffffff', last ? '#b9bde0' : f < 0.5 ? '#eef0fb' : '#dfe2f4');
    });
    for (var ex = cx - cw / 2 - over + g.CW; ex < cx + cw / 2 + over - g.CW; ex += g.CW * 3) {
      var ec = L.cellOf(ex, wallTop + g.CH * 0.4);
      A.eave.push({ c: ec[0], r: ec[1], col: XMAS_BULBS[A.eave.length % 5], ph: A.eave.length * 2.1 });
      L.put(ec[0], ec[1], ' ');
    }
    var chx0 = cx + cw * 0.17, chx1 = cx + cw * 0.26, chy0 = roofTop - cw * 0.07;
    L.box(chx0, chy0, chx1, roofTop + roofH * 0.45, function (c, r, x, y) {
      var top = y < chy0 + g.CH;
      L.put(c, r, top ? '#' : (r % 2 ? '=' : '#'), top ? '#ffffff' : '#8a8f99', top ? '#e9ebf7' : '#5c606b');
    });
    var smoke = { x: (chx0 + chx1) / 2, y: chy0 };

    // Snowman beside the cabin.
    var sx = cx + cw / 2 + cw * 0.14, sb = gY(sx) + H * 0.03, rb = cw * 0.1, rm = rb * 0.7, rh = rb * 0.52;
    var balls = [[sx, sb - rb, rb], [sx, sb - 2 * rb - rm * 0.75, rm], [sx, sb - 2 * rb - 1.5 * rm - rh * 0.75, rh]];
    var head = balls[2];
    L.box(sx - rb * 1.6, head[1] - rh * 2.6, sx + rb * 1.6, sb, function (c, r, x, y) {
      for (var k = 0; k < 3; k++) {
        var bd = Math.hypot(x - balls[k][0], y - balls[k][1]);
        if (bd < balls[k][2]) {
          // shaded on the right and at the edge so he stands out from the snow
          var shadeR = (x - balls[k][0]) / balls[k][2] > 0.35 || bd > balls[k][2] * 0.85;
          L.put(c, r, hash(c, r, 18) < 0.5 ? '@' : '%', shadeR ? '#9ea3c8' : '#c4c8e2', shadeR ? '#c6cae3' : '#f4f5fc');
          return;
        }
      }
    });
    var hc = L.cellOf(head[0], head[1]);
    L.put(hc[0] - 1, hc[1], '.', '#1a1a24');
    L.put(hc[0] + 1, hc[1], '.', '#1a1a24');
    L.put(hc[0], hc[1] + (rh > g.CH ? 1 : 0), '>', '#ff8a2a');
    var mc = L.cellOf(balls[1][0], balls[1][1]);
    L.put(mc[0], mc[1] - 1, 'o', '#2a2a33'); L.put(mc[0], mc[1] + 1, 'o', '#2a2a33');
    var neck = L.cellOf(sx, (balls[1][1] - rm + head[1] + rh) / 2);
    for (var k = -2; k <= 2; k++) L.put(neck[0] + k, neck[1], '=', '#ff6a72', '#b3202c');
    var hatTop = head[1] - rh - rh * 1.4;
    L.box(sx - rh, hatTop, sx + rh * 1.3, head[1] - rh * 0.7, function (c, r, x, y) {
      var f = (y - hatTop) / (head[1] - rh * 0.7 - hatTop), hw = rh * f + g.CW * 0.3, mid = sx + rh * 0.35 * (1 - f);
      if (Math.abs(x - mid) <= hw) L.put(c, r, f > 0.8 ? '=' : '^', f > 0.8 ? '#ffffff' : '#ff6a72', f > 0.8 ? '#e6e8f5' : '#b3202c');
    });
    var pom = L.cellOf(sx + rh * 0.4, hatTop - g.CH * 0.2);
    L.put(pom[0], pom[1], 'o', '#ffffff');
    var arm = L.cellOf(sx - rm, balls[1][1]);
    L.put(arm[0] - 1, arm[1], '\\', '#7a4a2a'); L.put(arm[0] - 2, arm[1] - 1, '\\', '#7a4a2a'); L.put(arm[0] - 3, arm[1] - 2, 'Y', '#7a4a2a');
    arm = L.cellOf(sx + rm, balls[1][1]);
    L.put(arm[0] + 1, arm[1], '/', '#7a4a2a'); L.put(arm[0] + 2, arm[1] - 1, '/', '#7a4a2a'); L.put(arm[0] + 3, arm[1] - 2, 'Y', '#7a4a2a');

    // The big Christmas tree.
    // (on tall phone screens the tree is capped by the width, so it doesn't turn into a pole)
    var tx = W - Math.max(W * 0.18, S * 0.2), tb = gY(tx) + H * 0.02, Ht = Math.min(H * 0.64, Math.max(S * 1.05, W * 0.62)), top = tb - Ht, wb = Math.min(W * 0.27, Ht * 0.52);
    function treeHW(y) {
      var f = (y - top) / Ht;
      if (f < 0.06 || f > 1) return -1;
      return wb / 2 * (0.12 + 0.88 * f) * (0.72 + 0.28 * frac(f * 6.5 + 0.3));
    }
    L.box(tx - wb / 2, top, tx + wb / 2, tb, function (c, r, x, y) {
      var hw = treeHW(y);
      if (hw < 0 || Math.abs(x - tx) > hw) return;
      var f = (y - top) / Ht, tier = frac(f * 6.5 + 0.3), edge = Math.abs(x - tx) > hw - g.CW * 1.1, hv = hash(c, r, 19);
      var bg = tier < 0.5 ? '#0f4a2c' : '#0c3d24';
      if (edge) L.put(c, r, x < tx ? '/' : '\\', '#62c27c', bg);
      else if (tier > 0.9 && hv < 0.6) L.put(c, r, '~', '#d9f0e0', bg);
      else L.put(c, r, hv < 0.35 ? '^' : hv < 0.6 ? 'A' : hv < 0.8 ? '*' : "'", hv < 0.5 ? '#2f8f4e' : '#3aa55c', bg);
    });
    // garlands, with little bulbs on them
    for (var gk = 1; gk <= 6; gk++) {
      var fy = 0.12 + gk * 0.135, gi = 0;
      for (var gx = tx - wb / 2; gx <= tx + wb / 2; gx += g.CW) {
        var gyy = top + Ht * fy + (gx - tx) * 0.22 + Ht * 0.012 * Math.sin((gx - tx) / wb * 7);
        var hw2 = treeHW(gyy);
        if (hw2 < 0 || Math.abs(gx - tx) > hw2 - g.CW) continue;
        var gc = L.cellOf(gx, gyy);
        if (gi % 3 === 1) { A.orn.push({ c: gc[0], r: gc[1], col: XMAS_BULBS[(gk + gi) % 6], ph: gk * 3 + gi, bulb: true }); L.put(gc[0], gc[1], ' '); }
        else L.put(gc[0], gc[1], '~', '#f5c542');
        gi++;
      }
    }
    // baubles
    var ORN = ['#ff4553', '#4aa3ff', '#ffd24a', '#d7dbe8', '#ff7ad1'];
    L.box(tx - wb / 2, top + Ht * 0.12, tx + wb / 2, tb - g.CH, function (c, r, x, y) {
      var hw = treeHW(y);
      if (hw < 0 || Math.abs(x - tx) > hw - g.CW * 1.5) return;
      if (L.ch[r * g.cols + c] === '~' || L.ch[r * g.cols + c] === ' ') return;
      var hv = hash(c, r, 21);
      if (hv < 0.04) { A.orn.push({ c: c, r: r, col: ORN[Math.floor(hv * 1000) % ORN.length], ph: hv * 2000 }); L.put(c, r, ' '); }
    });
    var trunkW = wb * 0.07;
    L.box(tx - trunkW, tb - g.CH, tx + trunkW, tb + H * 0.025, function (c, r) { L.put(c, r, '#', '#7a4f2c', '#4a2c14'); });
    var star = L.cellOf(tx, top + Ht * 0.035);
    for (var hr = -6; hr <= 6; hr++) for (var hc2 = -10; hc2 <= 10; hc2++) {
      var dd = Math.hypot(hc2 * g.CW, hr * g.CH) / (g.CH * 5.5);
      if (dd > 0.35 && dd < 1 && L.empty(star[0] + hc2, star[1] + hr) && hash(hc2, hr, 22) < 0.6) A.halo.push({ c: star[0] + hc2, r: star[1] + hr, d: dd });
    }
    // presents
    var gifts = [[-0.36, 0.16, 0.06, '#b3202c', '#f5c542'], [-0.19, 0.12, 0.078, '#1f7a3a', '#ff4553'], [-0.06, 0.09, 0.045, '#6a3aa0', '#f5c542'],
      [0.08, 0.08, 0.062, '#8a5a32', '#f5f5f5'], [0.21, 0.16, 0.05, '#e0a42a', '#d62a37'], [0.37, 0.1, 0.072, '#2a5ab0', '#ffffff']];
    gifts.forEach(function (gf) {
      var gx0 = tx + gf[0] * wb, gw = gf[1] * wb, gh = gf[2] * S, gb = tb + H * 0.035;
      L.box(gx0, gb - gh, gx0 + gw, gb, function (c, r, x, y) {
        var vrib = Math.abs(x - (gx0 + gw / 2)) < g.CW * 0.55, hrib = Math.abs(y - (gb - gh / 2)) < g.CH * 0.55;
        if (vrib || hrib) L.put(c, r, vrib && hrib ? '+' : vrib ? '|' : '-', gf[4], gf[3]);
        else L.put(c, r, '#', 'rgba(255,255,255,0.25)', gf[3]);
      });
      var bow = L.cellOf(gx0 + gw / 2, gb - gh - g.CH * 0.5);
      L.put(bow[0], bow[1], 'x', gf[4]);
    });

    pickStars(L, A.stars, Math.floor(horizon / g.CH), 7, 0.009);

    var pic = offscreen(ctx, w, h);
    skyGradient(pic.ctx, w, h, [[0, '#0b0a1d'], [0.4, '#1a1433'], [0.56, '#3a2446'], [0.64, '#6a3a4a'], [0.7, '#2a2444'], [1, '#2a2444']]);
    paintLayer(pic.ctx, L);
    return { g: g, w: w, h: h, pic: pic.canvas, A: A, star: star, smoke: smoke, S: S, snow: null };
  }

  // Santa's sleigh (moving left, reindeer in front). Each character has its own colour.
  var SLEIGH = [
    ' \\/     \\/            ',
    '<oo>==~<oo>==~~~[S]__ ',
    ' /\\/\\   /\\/\\    \\____/'
  ];
  function sleighColor(ch, col) {
    if (ch === '\\' || ch === '/') return col < 14 ? '#d9b38c' : '#d62a37';
    if (ch === '<' || ch === '>' || ch === 'o') return '#a8703c';
    if (ch === '=' || ch === '~') return '#f5c542';
    if (ch === 'S') return '#ffffff';
    if (ch === '[' || ch === ']') return '#ff4553';
    return '#d62a37';
  }

  function drawChristmas(ctx, sc, t, dt, opts) {
    var g = sc.g, A = sc.A, i, s;
    ctx.drawImage(sc.pic, 0, 0, sc.w, sc.h);
    ctx.font = FONT; ctx.textBaseline = 'top';
    drawTwinkles(ctx, g, A.stars, t);
    // string lights and the lights along the cabin roof
    var lights = A.bulbs.concat(A.eave);
    for (i = 0; i < lights.length; i++) {
      s = lights[i];
      var on = Math.sin(t * 2.1 + s.ph) > -0.2;
      glyph(ctx, g, on ? 'o' : '.', s.c, s.r, on ? s.col : 'rgba(120,110,130,0.7)');
    }
    // tree baubles and bulbs
    for (i = 0; i < A.orn.length; i++) {
      s = A.orn[i];
      var b = 0.55 + 0.45 * Math.sin(t * (s.bulb ? 2.6 : 1.3) + s.ph);
      ctx.globalAlpha = 0.45 + 0.55 * b;
      glyph(ctx, g, s.bulb ? (b > 0.5 ? '*' : '.') : (b > 0.75 ? 'O' : 'o'), s.c, s.r, s.col);
    }
    ctx.globalAlpha = 1;
    // glowing star on top
    var p = 0.7 + 0.3 * Math.sin(t * 2.4);
    for (i = 0; i < A.halo.length; i++) glyph(ctx, g, '.', A.halo[i].c, A.halo[i].r, 'rgba(255,215,90,' + q(p * 0.45 * (1 - A.halo[i].d)) + ')');
    var sc0 = sc.star[0], sr0 = sc.star[1], gold = p > 0.85 ? '#fff4b0' : '#ffd54a';
    glyph(ctx, g, '\\', sc0 - 1, sr0 - 1, gold); glyph(ctx, g, '|', sc0, sr0 - 1, gold); glyph(ctx, g, '/', sc0 + 1, sr0 - 1, gold);
    glyph(ctx, g, '-', sc0 - 2, sr0, gold); glyph(ctx, g, '=', sc0 - 1, sr0, gold); glyph(ctx, g, '*', sc0, sr0, '#fffbe0');
    glyph(ctx, g, '=', sc0 + 1, sr0, gold); glyph(ctx, g, '-', sc0 + 2, sr0, gold);
    glyph(ctx, g, '/', sc0 - 1, sr0 + 1, gold); glyph(ctx, g, '|', sc0, sr0 + 1, gold); glyph(ctx, g, '\\', sc0 + 1, sr0 + 1, gold);
    // chimney smoke
    for (i = 0; i < 6; i++) {
      var ph = frac(t * 0.22 + i / 6);
      var smx = sc.smoke.x + Math.sin(ph * 5 + i) * g.CW * 1.5 + ph * g.CW * 7, smy = sc.smoke.y - g.CH - ph * sc.S * 0.13;
      ctx.fillStyle = 'rgba(200,200,215,' + q((1 - ph) * 0.55) + ')';
      ctx.fillText(ph < 0.3 ? 'o' : ph < 0.6 ? '(' : '~', smx, smy);
    }
    // Santa flying across the sky
    var P = 40, phase = frac(t / P + 0.25), sw = SLEIGH[0].length * g.CW;
    var lx = sc.w + 60 - phase * (sc.w + sw + 260), ly = sc.h * 0.23 + Math.sin(t * 1.6) * g.CH * 0.6 + (0.5 - phase) * sc.h * 0.05;
    for (var row = 0; row < SLEIGH.length; row++) {
      for (var col = 0; col < SLEIGH[row].length; col++) {
        var ch = SLEIGH[row][col];
        if (ch === ' ') continue;
        ctx.fillStyle = sleighColor(ch, col);
        ctx.fillText(ch, lx + col * g.CW, ly + row * g.CH);
      }
    }
    for (i = 0; i < 8; i++) {
      var tp = frac(t * 1.5 + i / 8);
      ctx.fillStyle = 'rgba(255,220,120,' + q((1 - tp) * 0.8) + ')';
      ctx.fillText(i % 2 ? '.' : '*', lx + sw + tp * 90, ly + g.CH * (1 + Math.sin(i * 2.3) * 0.8) + tp * 6);
    }
    // In the Settings preview the snow is drawn here; on the real page app.js's snow does it.
    if (opts && opts.preview) previewSnow(ctx, sc, t);
  }

  function previewSnow(ctx, sc, t) {
    var n = 70;
    ctx.fillStyle = 'rgba(240,244,255,0.85)';
    for (var i = 0; i < n; i++) {
      var sp = 30 + hash(i, 1, 30) * 45;
      var y = frac(hash(i, 2, 30) + t * sp / sc.h) * (sc.h + 20) - 10;
      var x = hash(i, 3, 30) * sc.w + Math.sin(t * 0.7 + i) * 14;
      ctx.fillText(i % 3 === 0 ? '*' : i % 3 === 1 ? '+' : '.', x, y);
    }
  }

  register('christmas', { build: buildChristmas, draw: drawChristmas, fps: 30 });

  // ===========================================================================
  // NEO TOKYO: a rainy night city (moon, Mt Fuji, two towers, neon signs, an
  // elevated train, a cherry tree with lanterns, a vending machine and a cat).
  // ===========================================================================
  function buildTokyo(ctx, w, h) {
    var g = makeGrid(ctx, w, h), L = new Layer(g), W = w, H = h;
    var S = Math.min(W / 1.55, H);
    var A = { stars: [], flicker: [], signs: [], refl: [], lanterns: [], lights: [] };
    var trackY = H * 0.70, waterTop = H * 0.72;

    // Moon behind thin clouds, just right of the Skytree (which stands in front of it).
    var stx = Math.max(W * 0.222, S * 0.36), mr = S * 0.078;
    var mx = Math.max(Math.min(W * 0.27, S * 0.45), stx + mr * 1.3), my = H * 0.165;
    L.box(mx - mr * 1.8, my - mr * 1.8, mx + mr * 1.8, my + mr * 1.8, function (c, r, x, y) {
      var d = Math.hypot(x - mx, y - my);
      if (d < mr) {
        var u = (x - mx) / mr, v = (y - my) / mr;
        var cr = Math.hypot(u + 0.3, v + 0.25) < 0.22 || Math.hypot(u - 0.3, v - 0.2) < 0.2 || Math.hypot(u - 0.05, v + 0.5) < 0.12 || Math.hypot(u + 0.15, v - 0.45) < 0.14;
        L.put(c, r, cr ? 'o' : hash(c, r, 31) < 0.5 ? '%' : '#', cr ? '#a9a288' : '#c9c2a8', cr ? '#bdb69c' : '#d9d3bd');
      } else if (d < mr * 1.8) {
        var a = 1 - (d - mr) / (mr * 0.8);
        if (hash(c, r, 32) < 0.3 + 0.5 * a) L.put(c, r, '.', rgba([220, 210, 190], 0.1 + 0.35 * a));
      }
    });
    // thin wisps of cloud across the moon (no solid background, tapered ends)
    [[mx - mr * 1.6, mx + mr * 0.7, my - mr * 0.5], [mx - mr * 0.6, mx + mr * 1.9, my + mr * 0.62], [mx - mr * 2.2, mx - mr * 0.2, my + mr * 1.15]].forEach(function (cl) {
      L.box(cl[0], cl[2] - 2, cl[1], cl[2] + 2, function (c, r, x) {
        var e = Math.min(x - cl[0], cl[1] - x) / (cl[1] - cl[0]);
        if (e < 0.08 && hash(c, r, 33) < 0.5) return;
        L.put(c, r, e < 0.15 ? '-' : '=', e < 0.15 ? 'rgba(110,100,170,0.7)' : '#6a62a8', e < 0.15 ? null : 'rgba(40,36,80,0.85)');
      });
    });

    // Mt Fuji in the distance.
    var fx = W * 0.48, fy = H * 0.395, fb = H * 0.69, bw = Math.min(W * 0.27, S * 0.5);
    L.box(fx - bw, fy, fx + bw, fb, function (c, r, x, y) {
      var f = (y - fy) / (fb - fy);
      if (f < 0) return;
      var hw = g.CW * 2 + bw * Math.pow(f, 1.35); // steep near the top, spreading out at the foot
      if (Math.abs(x - fx) > hw) return;
      var capLine = 0.24 + 0.06 * Math.sin(x * 0.11) + 0.05 * (hash(c, 0, 34) - 0.5);
      var edge = Math.abs(x - fx) > hw - g.CW * 1.1;
      if (f < capLine) L.put(c, r, edge ? (x < fx ? '/' : '\\') : hash(c, r, 35) < 0.5 ? '^' : '"', '#a9a8e0', '#4a4884');
      else L.put(c, r, edge ? (x < fx ? '/' : '\\') : hash(c, r, 34) < 0.18 ? '.' : ' ', edge ? '#4a4884' : '#3a3770', '#24224a');
    });

    // City skyline with lit windows (a few of them flicker).
    var WIN = ['#ffd36b', '#ffd36b', '#6be3ff', '#ff8ad0', '#fff1c2'];
    function building(x0, x1, top, shade) {
      L.box(x0, top, x1, trackY, function (c, r) {
        var lit = c % 2 === 0 && r % 2 === 0 && hash(c, r, 35) < 0.45;
        if (lit && hash(c, r, 36) < 0.06) { A.flicker.push({ c: c, r: r, col: WIN[Math.floor(hash(c, r, 37) * 5)], ph: hash(c, r, 38) * 50 }); L.put(c, r, ' ', null, shade); }
        else if (lit) L.put(c, r, hash(c, r, 39) < 0.5 ? ':' : '.', WIN[Math.floor(hash(c, r, 37) * 5)], shade);
        else L.put(c, r, ' ', null, shade);
      });
    }
    var rnd = rng(2077);
    for (var bx = W * 0.12; bx < W; ) {
      var bwid = g.CW * (4 + Math.floor(rnd() * 9));
      building(bx, bx + bwid, trackY - H * (0.035 + rnd() * 0.12), rnd() < 0.5 ? '#14122b' : '#191636');
      bx += bwid + g.CW;
    }
    building(0, W * 0.075, H * 0.44, '#161430');
    building(W * 0.075, W * 0.13, H * 0.53, '#1a1736');

    // Tokyo Skytree (left).
    var stTop = H * 0.115;
    L.box(stx - g.CW * 6, H * 0.055, stx + g.CW * 6, trackY, function (c, r, x, y) {
      if (y < stTop) { if (Math.abs(x - stx) < g.CW * 0.55) L.put(c, r, '|', '#d0d8ff'); return; }
      var f = (y - stTop) / (trackY - stTop), hw = g.CW * (1.2 + 2.6 * f);
      var deck1 = y > H * 0.255 && y < H * 0.255 + g.CH * 2.1, deck2 = y > H * 0.42 && y < H * 0.42 + g.CH * 3.1;
      if (deck1 || deck2) {
        var dhw = g.CW * (deck1 ? 4.6 : 5.6);
        if (Math.abs(x - stx) <= dhw) L.put(c, r, r % 2 ? ':' : '=', r % 2 ? '#ffe08a' : '#c9d8ff', '#2a3a70');
        return;
      }
      if (Math.abs(x - stx) <= hw) L.put(c, r, (c + r) % 2 ? 'X' : '#', (r >> 1) % 2 ? '#9cc2ff' : '#6f97ea', '#1c2b5c');
    });
    A.lights.push({ c: Math.floor(stx / g.CW), r: Math.floor(H * 0.055 / g.CH) - 1, ph: 0 });

    // Tokyo Tower (right), with an orange glow.
    var ttx = W - Math.max(W * 0.115, S * 0.13), ttTop = H * 0.17, ttBase = H * 0.62, ttHW = Math.min(W * 0.05, S * 0.09);
    L.box(ttx - ttHW * 3, H * 0.2, ttx + ttHW * 3, H * 0.62, function (c, r, x, y) {
      var d = Math.hypot((x - ttx) / (ttHW * 3), (y - H * 0.42) / (H * 0.24));
      if (d < 1 && hash(c, r, 40) < 0.25 * (1 - d)) L.put(c, r, '.', rgba([255, 140, 60], 0.15 + 0.35 * (1 - d)));
    });
    L.box(ttx - ttHW - g.CW, H * 0.12, ttx + ttHW + g.CW, ttBase, function (c, r, x, y) {
      if (y < ttTop) { if (Math.abs(x - ttx) < g.CW * 0.55) L.put(c, r, '|', '#ffd9c0'); return; }
      var f = (y - ttTop) / (ttBase - ttTop), hw = g.CW * 0.6 + ttHW * Math.pow(f, 2);
      if (Math.abs(x - ttx) > hw) return;
      if (f > 0.78 && Math.abs(x - ttx) < hw * 0.5 * (f - 0.78) / 0.22) return; // arch between the legs
      if (f > 0.56 && f < 0.63) { L.put(c, r, r % 2 ? ':' : '=', '#ffd36b', '#3a2a2a'); return; }
      var white = Math.floor(f * 12) % 2 === 1;
      L.put(c, r, c % 2 ? 'X' : '#', white ? '#ffe9d6' : '#ff8a3a', white ? '#cdb6a2' : '#b8461a');
    });
    A.lights.push({ c: Math.floor(ttx / g.CW), r: Math.floor(H * 0.12 / g.CH) - 1, ph: 1.3 });

    // Neon signs (drawn every frame so they can flicker; here just their dark boxes and glow).
    function sign(c0, r0, cw, rh, color, text, vertical) {
      c0 = Math.max(0, Math.min(g.cols - cw - 1, c0));
      for (var r = r0 - 1; r <= r0 + rh; r++) for (var c = c0 - 2; c <= c0 + cw + 1; c++) {
        var inside = r >= r0 && r < r0 + rh && c >= c0 && c < c0 + cw;
        if (inside) L.put(c, r, ' ', null, '#100d22');
        else if (L.empty(c, r) || hash(c, r, 41) < 0.4) L.put(c, r, '.', rgba(color, 0.3));
      }
      var s = { c: c0, r: r0, w: cw, h: rh, color: color, text: text, vertical: vertical, seed: A.signs.length * 7 + 3 };
      A.signs.push(s);
      A.refl.push({ c: c0 + Math.floor(cw / 2), w: Math.max(2, Math.floor(cw / 2)), color: color });
      return s;
    }
    var cR = function (y) { return Math.floor(y / g.CH); }, cC = function (x) { return Math.floor(x / g.CW); };
    sign(cC(W * 0.012), cR(H * 0.47), 4, 10, [255, 79, 163], ['ラ', 'ー', 'メ', 'ン'], true);
    sign(cC(W * 0.088), cR(H * 0.55), 4, 6, [95, 232, 255], ['バ', 'ー'], true);
    sign(cC(ttx - ttHW * 2.2 - g.CW * 12), cR(H * 0.635), 12, 3, [95, 232, 255], ['カ', 'ラ', 'オ', 'ケ'], false);
    sign(cC(ttx + ttHW * 0.4), cR(H * 0.56), 14, 3, [255, 176, 58], ['ト', 'ウ', 'キ', 'ョ', 'ウ'], false);
    A.refl.push({ c: cC(ttx), w: 4, color: [255, 140, 60] });

    // Elevated railway.
    var tr = cR(trackY);
    for (var c = 0; c < g.cols; c++) {
      L.put(c, tr, '=', '#5a5a84', '#2a2948');
      L.put(c, tr + 1, '-', '#3a3a62', '#1c1b34');
      if (c % 28 === 5) for (var pr = tr + 2; pr < cR(H * 0.76); pr++) L.put(c, pr, '|', '#2e2d50', '#141327');
    }

    // Water: dark, with a few faint ripples.
    L.box(0, waterTop, W, H, function (c, r) {
      if (L.empty(c, r) && hash(c, r, 42) < 0.05) L.put(c, r, hash(c, r, 43) < 0.5 ? '~' : '-', '#26254c');
    });

    // Cherry tree with lanterns (front left).
    var cs = Math.min(W, S * 1.6);
    function seg(x0, y0, x1, y1, th) {
      L.box(Math.min(x0, x1) - th, Math.min(y0, y1) - th, Math.max(x0, x1) + th, Math.max(y0, y1) + th, function (c, r, x, y) {
        var dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) < th) L.put(c, r, '#', '#4a2a3a', '#2a1622');
      });
    }
    // heights are measured from the canopy centre in S units, so the tree keeps its shape on phones
    var cy0 = H * 0.74, Y = function (f) { return cy0 + (f - 0.74) * S; };
    seg(cs * 0.05, H * 1.02, cs * 0.08, Y(0.88), g.CW * 1.6);
    seg(cs * 0.08, Y(0.88), cs * 0.13, Y(0.8), g.CW * 1.3);
    seg(cs * 0.13, Y(0.8), cs * 0.18, Y(0.74), g.CW * 1.0);
    seg(cs * 0.12, Y(0.82), cs * 0.26, Y(0.77), g.CW * 0.9);
    var blobs = [[0.04, 0.74, 0.05], [0.09, 0.67, 0.055], [0.15, 0.635, 0.06], [0.21, 0.65, 0.055], [0.27, 0.69, 0.05], [0.31, 0.75, 0.04],
      [0.07, 0.79, 0.045], [0.13, 0.74, 0.055], [0.2, 0.73, 0.05], [0.25, 0.79, 0.04], [0.03, 0.83, 0.035]];
    L.box(0, Y(0.55), cs * 0.38, Y(0.9), function (c, r, x, y) {
      for (var k = 0; k < blobs.length; k++) {
        var bx2 = cs * blobs[k][0], by = Y(blobs[k][1]), br = S * blobs[k][2] * 1.15, d = Math.hypot(x - bx2, y - by);
        if (d < br) {
          var v = (-(x - bx2) * 0.5 - (y - by) * 0.8) / br, hv = hash(c, r, 44);
          if (v > 0.25) L.put(c, r, '@', '#ffe0f0', '#f7b6d6');
          else if (v > -0.35) L.put(c, r, hv < 0.5 ? '%' : '*', '#ffc8e3', '#e88bbd');
          else L.put(c, r, '&', '#e48ab6', '#c2618f');
          return;
        }
      }
    });
    var lstr = cR(Y(0.865));
    for (var lxp = cs * 0.2; lxp < cs * 0.35; lxp += g.CW) L.put(cC(lxp), lstr, '-', '#6a3a4a');
    [0.215, 0.27, 0.325].forEach(function (fxl, k) {
      var lc = cC(cs * fxl), lr = lstr + 1;
      L.put(lc, lr, ' ', null, '#7a1a14'); L.put(lc, lr + 1, ' ', null, '#7a1a14');
      A.lanterns.push({ c: lc, r: lr, ph: k * 1.9 });
      A.refl.push({ c: lc, w: 2, color: [255, 106, 58] });
    });

    // Vending machine with a black cat on top (front right).
    var vc = cC(W - Math.max(W * 0.07, S * 0.08)), vr0 = cR(H * 0.78), vr1 = cR(H * 0.905);
    L.box((vc - 6) * g.CW, (vr0 - 2) * g.CH, (vc + 9) * g.CW, (vr1 + 3) * g.CH, function (c, r, x, y) {
      var d = Math.hypot((c - vc - 1.5) / 7, (r - vr1) / 3.5);
      if (d < 1 && hash(c, r, 45) < 0.5 * (1 - d)) L.put(c, r, '.', rgba([190, 230, 255], 0.2 + 0.4 * (1 - d)));
    });
    var BTN = ['#ff4f6a', '#3fb6ff', '#ffd24a', '#5be07a', '#b77bff'];
    for (var r = vr0; r <= vr1; r++) for (c = vc - 1; c <= vc + 4; c++) {
      var edge = c === vc - 1 || c === vc + 4;
      if (edge) L.put(c, r, '|', '#9aa4b8', '#d5dce8');
      else if (r > vr0 && r < vr0 + 5) L.put(c, r, 'o', BTN[(c + r) % 5], '#e7edf6');
      else if (r === vr1 - 1) L.put(c, r, ' ', null, '#2a2f3a');
      else L.put(c, r, '#', '#cfd6e2', '#e7edf6');
    }
    L.put(vc, vr0 - 2, '^', '#0a0a12'); L.put(vc + 2, vr0 - 2, '^', '#0a0a12');
    L.put(vc - 0, vr0 - 1, 'o', '#ffd84a', '#0a0a12'); L.put(vc + 1, vr0 - 1, ' ', null, '#0a0a12'); L.put(vc + 2, vr0 - 1, 'o', '#ffd84a', '#0a0a12');
    L.put(vc + 3, vr0 - 1, '~', '#0a0a12');
    A.refl.push({ c: vc + 1, w: 3, color: [200, 235, 255] });

    pickStars(L, A.stars, cR(H * 0.6), 46, 0.008);

    var pic = offscreen(ctx, w, h);
    skyGradient(pic.ctx, w, h, [[0, '#080a1c'], [0.45, '#141233'], [0.64, '#2c1a48'], [0.7, '#3b2152'], [0.72, '#0e0c24'], [1, '#06060f']]);
    paintLayer(pic.ctx, L);

    // Rain: each drop falls at a slant; drops that reach the water splash.
    var n = Math.round(Math.max(50, Math.min(320, W * H / 6500)) * (LOW_END ? 0.6 : 1));
    var drops = [];
    var rr = rng(88);
    for (var i = 0; i < n; i++) drops.push(newDrop(W, H, rr, true));
    return { g: g, w: w, h: h, pic: pic.canvas, A: A, tr: tr, waterRow: cR(waterTop), drops: drops, splashes: [], rr: rr, S: S };
  }

  function newDrop(W, H, rr, anywhere) {
    return { x: rr() * W * 1.25, y: anywhere ? rr() * H : -rr() * H * 0.3, v: 520 + rr() * 380, len: 2 + Math.floor(rr() * 2), stop: H * (0.74 + rr() * 0.26), a: 0.3 + rr() * 0.35 };
  }

  function drawTokyo(ctx, sc, t, dt, opts) {
    var g = sc.g, A = sc.A, i, s;
    ctx.drawImage(sc.pic, 0, 0, sc.w, sc.h);
    ctx.font = FONT; ctx.textBaseline = 'top';
    drawTwinkles(ctx, g, A.stars, t);
    // flickering windows
    for (i = 0; i < A.flicker.length; i++) {
      s = A.flicker[i];
      if (hash(Math.floor(t * 2 + s.ph), i, 50) > 0.25) glyph(ctx, g, ':', s.c, s.r, s.col);
    }
    // red lights on top of the towers
    for (i = 0; i < A.lights.length; i++) {
      var on = frac(t * 0.8 + A.lights[i].ph) < 0.5;
      glyph(ctx, g, on ? 'o' : '.', A.lights[i].c, A.lights[i].r, on ? '#ff3b3b' : '#6a1a1a');
    }
    // neon signs
    for (i = 0; i < A.signs.length; i++) drawSign(ctx, g, A.signs[i], t);
    // lanterns
    for (i = 0; i < A.lanterns.length; i++) {
      s = A.lanterns[i];
      var fl = 0.8 + 0.2 * Math.sin(t * 5 + s.ph) * Math.sin(t * 3.1 + s.ph * 2);
      ctx.globalAlpha = fl;
      glyph(ctx, g, 'O', s.c, s.r, '#ffb06a'); glyph(ctx, g, 'U', s.c, s.r + 1, '#ff6a3a');
      ctx.globalAlpha = 1;
      for (var k = -2; k <= 2; k++) glyph(ctx, g, '.', s.c + k, s.r + (k % 2 ? 2 : -1), 'rgba(255,140,70,' + q(0.35 * fl) + ')');
    }
    ctx.globalAlpha = 1;
    // the elevated train
    var P = 24, phase = frac(t / P + 0.6), Lt = 34, tw = Lt * g.CW, trx = sc.w + 80 - phase * (sc.w + tw + 400), tryy = (sc.tr - 1) * g.CH;
    if (trx < sc.w && trx + tw > 0) {
      ctx.fillStyle = '#39415a';
      ctx.fillRect(trx, tryy, tw, g.CH);
      for (k = 0; k < Lt; k++) {
        var ch = k % 11 === 0 ? '[' : k % 11 === 10 ? ']' : k % 2 ? ':' : '=';
        ctx.fillStyle = ch === ':' ? '#8dffb6' : '#c9d3e6';
        ctx.fillText(ch, trx + k * g.CW, tryy);
      }
      ctx.fillStyle = '#ffe58a'; ctx.fillText('<', trx - g.CW, tryy);
      ctx.fillStyle = '#ff3b3b'; ctx.fillText('o', trx + tw, tryy);
      // its reflection
      ctx.fillStyle = 'rgba(141,255,182,0.18)';
      for (k = 0; k < Lt; k += 2) ctx.fillText('-', trx + k * g.CW, (sc.waterRow + 2) * g.CH);
    }
    // shimmering reflections in the water
    var rows = Math.floor((sc.h * 0.95 - sc.waterRow * g.CH) / g.CH);
    for (i = 0; i < A.refl.length; i++) {
      s = A.refl[i];
      for (var r = 1; r < rows; r += 1) {
        var fade = 1 - r / rows;
        if (hash(r, i, Math.floor(t * 6)) < 0.35) continue;
        var off = Math.round(Math.sin(t * 2.2 + r * 0.8 + i) * 1.5);
        ctx.fillStyle = 'rgba(' + s.color[0] + ',' + s.color[1] + ',' + s.color[2] + ',' + q(0.45 * fade) + ')';
        for (k = -s.w; k <= s.w; k += 2) ctx.fillText(r % 2 ? '~' : '-', (s.c + k + off) * g.CW, (sc.waterRow + r) * g.CH);
      }
    }
    // rain
    var still = opts && opts.still;
    var drops = sc.drops, dx = -0.28;
    for (i = 0; i < drops.length; i++) {
      var d = drops[i];
      if (!still) {
        d.y += d.v * dt; d.x += dx * d.v * dt;
        if (d.y > d.stop) { sc.splashes.push({ x: d.x, y: d.stop, life: 0.28 }); drops[i] = d = newDrop(sc.w, sc.h, sc.rr, false); }
      }
      ctx.fillStyle = 'rgba(175,195,255,' + q(d.a) + ')';
      for (k = 0; k < d.len; k++) ctx.fillText('/', d.x - dx * k * g.CH * 0.9, d.y - k * g.CH * 0.9);
    }
    for (i = sc.splashes.length - 1; i >= 0; i--) {
      s = sc.splashes[i];
      s.life -= still ? 0 : dt;
      if (s.life <= 0) { sc.splashes.splice(i, 1); continue; }
      ctx.fillStyle = 'rgba(185,205,255,' + q(s.life * 2.4) + ')';
      ctx.fillText(s.life > 0.16 ? '.' : 'o', s.x, s.y);
      if (s.life < 0.18) { ctx.fillText('-', s.x - g.CW, s.y); ctx.fillText('-', s.x + g.CW, s.y); }
    }
    if (sc.splashes.length > 400) sc.splashes.splice(0, sc.splashes.length - 400);
  }

  function drawSign(ctx, g, s, t) {
    var k = Math.floor(t * 9), h = hash(k, s.seed, 51);
    var a = h < 0.03 ? 0.2 : h < 0.05 ? 0.55 : 1;
    var col = 'rgba(' + s.color[0] + ',' + s.color[1] + ',' + s.color[2] + ',' + a + ')';
    ctx.font = FONT;
    ctx.fillStyle = col;
    for (var c = 0; c < s.w; c++) { ctx.fillText(c === 0 || c === s.w - 1 ? '+' : '-', (s.c + c) * g.CW, s.r * g.CH); ctx.fillText(c === 0 || c === s.w - 1 ? '+' : '-', (s.c + c) * g.CW, (s.r + s.h - 1) * g.CH); }
    for (var r = 1; r < s.h - 1; r++) { ctx.fillText('|', s.c * g.CW, (s.r + r) * g.CH); ctx.fillText('|', (s.c + s.w - 1) * g.CW, (s.r + r) * g.CH); }
    ctx.font = FONT_JP;
    for (var i = 0; i < s.text.length; i++) {
      var x = s.vertical ? (s.c + 1) * g.CW : (s.c + 1 + i * 2 + Math.floor((s.w - 2 - s.text.length * 2) / 2)) * g.CW;
      var y = s.vertical ? (s.r + 1 + i * 2) * g.CH : (s.r + 1) * g.CH - 1;
      ctx.fillText(s.text[i], x, y);
    }
    ctx.font = FONT;
  }

  register('tokyo', { build: buildTokyo, draw: drawTokyo, fps: 30 });

  // ===========================================================================
  // DOTS: only used for its Settings preview (the real page draws it as the wallpaper).
  // ===========================================================================
  register('dots', {
    build: function (ctx, w, h) { return { w: w, h: h }; },
    draw: function (ctx, sc) {
      ctx.fillStyle = '#161618';
      ctx.fillRect(0, 0, sc.w, sc.h);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      for (var y = 12; y < sc.h; y += 24) for (var x = 12; x < sc.w; x += 24) { ctx.moveTo(x + 1.35, y); ctx.arc(x, y, 1.35, 0, Math.PI * 2); }
      ctx.fill();
    },
    fps: 0,
    previewWidth: 300 // its dots are tiny, so the preview shows a closer-up piece of it
  });

  // ===========================================================================
  // CINEMA: only used for its Settings preview (a small drawing of the hub in that theme: one big
  // picture that changes, and the page taking its colour).
  // ===========================================================================
  var CINEMA = [[255, 106, 43], [47, 182, 255], [92, 201, 59], [200, 240, 49]];
  register('cinema', {
    build: function (ctx, w, h) { return { w: w, h: h }; },
    draw: function (ctx, sc, t) {
      var n = t / 2.4, i = Math.floor(n) % CINEMA.length, f = Math.max(0, (n % 1) * 4 - 3);
      var a = CINEMA[i], b = CINEMA[(i + 1) % CINEMA.length];
      function tone(k, base) { return 'rgb(' + a.map(function (v, j) { return Math.round(base + (v + (b[j] - v) * f - base) * k); }).join(',') + ')'; }
      function box(x, y, w, h, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
      var u = sc.w / 300;
      ctx.fillStyle = tone(0.2, 14);
      ctx.fillRect(0, 0, sc.w, sc.h);
      var g = ctx.createLinearGradient(20 * u, 0, sc.w - 20 * u, 0);
      g.addColorStop(0, tone(0.3, 20));
      g.addColorStop(1, tone(1, 14));
      box(20 * u, 20 * u, sc.w - 40 * u, sc.h * 0.56, 14 * u, g);
      box(36 * u, sc.h * 0.36, 78 * u, 11 * u, 5 * u, '#fff');
      box(36 * u, sc.h * 0.36 + 20 * u, 44 * u, 16 * u, 8 * u, '#fff');
      for (var k = 0; k < 5; k++) box((20 + k * 54) * u, sc.h * 0.56 + 34 * u, 44 * u, 27 * u, 6 * u, k === i ? '#fff' : 'rgba(255,255,255,.2)');
    },
    fps: 20,
    previewWidth: 300
  });

  // ---------------------------------------------------------------------------
  // The moving background on the main page
  // ---------------------------------------------------------------------------
  var live = { canvas: null, ctx: null, id: null, art: null, scene: null, frame: 0, last: 0, acc: 0, t: 0, still: false };

  function size() {
    if (!live.canvas) return;
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = LOW_END ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    live.canvas.width = Math.max(1, Math.round(w * dpr));
    live.canvas.height = Math.max(1, Math.round(h * dpr));
    live.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    live.scene = live.art.build(live.ctx, w, h, {});
    paintLive(0);
  }
  function paintLive(dt) {
    live.ctx.clearRect(0, 0, live.scene.w, live.scene.h);
    live.art.draw(live.ctx, live.scene, live.t, dt, { still: live.still });
  }
  function loop(now) {
    live.frame = requestAnimationFrame(loop);
    var dt = live.last ? Math.min(0.1, (now - live.last) / 1000) : 0;
    live.last = now;
    live.t += dt;
    live.acc += dt;
    var fps = LOW_END ? 20 : (live.art.fps || 30);
    if (live.acc < 1 / fps) return;
    var step = live.acc;
    live.acc = 0;
    paintLive(step);
  }
  var resizeTimer = 0;
  function onResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(size, 140); }

  // id: theme; afterEl: the wallpaper canvas (the scene goes right after it, behind the page).
  function start(id, afterEl, opts) {
    var art = REG[id];
    var still = !!(opts && opts.still);
    if (!art) { stop(); return; }
    if (live.canvas && live.id === id && live.still === still) return;
    stop();
    live.id = id; live.art = art; live.still = still; live.t = 0;
    live.canvas = document.createElement('canvas');
    live.canvas.id = 'scene';
    live.canvas.setAttribute('aria-hidden', 'true');
    if (afterEl && afterEl.after) afterEl.after(live.canvas); else document.body.prepend(live.canvas);
    live.ctx = live.canvas.getContext('2d');
    size();
    window.addEventListener('resize', onResize);
    if (!still) { live.last = 0; live.acc = 0; live.frame = requestAnimationFrame(loop); }
  }
  function stop() {
    if (live.frame) cancelAnimationFrame(live.frame);
    live.frame = 0;
    window.removeEventListener('resize', onResize);
    if (live.canvas) live.canvas.remove();
    live.canvas = live.ctx = live.scene = live.art = live.id = null;
  }

  // One still frame onto someone else's canvas (Desktop Mode's wallpaper).
  function drawStill(id, ctx, w, h) {
    var art = REG[id];
    if (!art) return false;
    art.draw(ctx, art.build(ctx, w, h, {}), 6, 0, { still: true });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Live previews in the Settings theme picker: each <canvas data-preview="id"> shows
  // a small copy of the real theme, drawn at a normal screen size and shrunk down.
  // ---------------------------------------------------------------------------
  var prev = { items: [], frame: 0, last: 0, acc: 0, t: 0, idle: 0, still: false };

  function previews(root, opts) {
    stopPreviews();
    prev.still = !!(opts && opts.still);
    var aspect = Math.max(0.5, Math.min(0.75, window.innerHeight / Math.max(1, window.innerWidth)));
    root.querySelectorAll('canvas[data-preview]').forEach(function (cv) {
      var art = REG[cv.getAttribute('data-preview')];
      if (!art) return;
      var vw = art.previewWidth || 960, vh = Math.round(vw * aspect);
      var v = document.createElement('canvas');
      v.width = vw; v.height = vh;
      var vctx = v.getContext('2d');
      prev.items.push({ cv: cv, ctx: cv.getContext('2d'), art: art, v: v, vctx: vctx, scene: art.build(vctx, vw, vh, { preview: true }), drawn: false });
    });
    if (!prev.items.length) return;
    prev.t = 4; prev.last = 0; prev.acc = 0; prev.idle = 0;
    paintPreviews(0, true);
    if (!prev.still) prev.frame = requestAnimationFrame(previewLoop);
  }
  function fitCanvas(it) {
    // clientWidth ignores the sheet's opening animation (a scale), so the size stays steady
    var cw = it.cv.clientWidth, ch = it.cv.clientHeight;
    if (!cw || !ch) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    if (it.cv.width !== w || it.cv.height !== h) { it.cv.width = w; it.cv.height = h; it.drawn = false; }
    return true;
  }
  function paintPreviews(dt, force) {
    var visible = 0;
    prev.items.forEach(function (it) {
      if (!it.cv.isConnected || !fitCanvas(it)) return;
      visible++;
      if (!force && !it.art.fps && it.drawn) return;
      it.art.draw(it.vctx, it.scene, prev.t, dt, { preview: true, still: prev.still });
      var cw = it.cv.width, ch = it.cv.height, s = Math.max(cw / it.v.width, ch / it.v.height);
      var dw = it.v.width * s, dh = it.v.height * s;
      it.ctx.imageSmoothingQuality = 'high';
      it.ctx.drawImage(it.v, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      it.drawn = true;
    });
    return visible;
  }
  function previewLoop(now) {
    prev.frame = requestAnimationFrame(previewLoop);
    var dt = prev.last ? Math.min(0.1, (now - prev.last) / 1000) : 0;
    prev.last = now;
    prev.t += dt;
    prev.acc += dt;
    if (prev.acc < 1 / (LOW_END ? 12 : 20)) return;
    var step = prev.acc;
    prev.acc = 0;
    if (!paintPreviews(step, false)) {
      prev.idle += step;
      if (prev.idle > 1.5) stopPreviews(); // the Settings sheet was closed
    } else prev.idle = 0;
  }
  function stopPreviews() {
    if (prev.frame) cancelAnimationFrame(prev.frame);
    prev.frame = 0;
    prev.items = [];
  }

  window.SahurHubScenes = {
    register: register,
    has: function (id) { return !!REG[id] && id !== 'dots' && id !== 'cinema'; },
    start: start,
    stop: stop,
    drawStill: drawStill,
    previews: previews,
    stopPreviews: stopPreviews,
    running: function () { return live.id; },
    // shared helpers for saturn.js
    FONT: FONT,
    FONT_PX: FONT_PX,
    LOW_END: LOW_END
  };
})();
