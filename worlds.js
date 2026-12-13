// More theme scenes (Settings > Theme), added 2026-12-13: smooth painted pictures instead of text
// art. Aurora (northern lights over snowy mountains), Synthwave (a neon sunset and a moving grid),
// Deep Sea (light rays, jellyfish, kelp and a passing whale) and Fireflies (a misty forest at
// night). They register with SahurHubScenes (scenes.js, loaded first), which runs them behind the
// page, in the Settings previews and on the Privacy and Terms pages.
//
// Each scene: build(ctx, w, h) paints everything that never moves once into offscreen pictures
// (only as tall as they need to be, to save memory), and draw(ctx, sc, t, dt, opts) puts those on
// the page with the moving parts in between. Slower devices (LOW) get fewer moving things.
(function () {
  'use strict';
  var S = window.SahurHubScenes;
  if (!S) return;

  var LOW = S.LOW_END;
  var TAU = Math.PI * 2;

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function rng(seed) { var s = seed % 2147483647 || 1; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function frac(x) { return x - Math.floor(x); }

  // An offscreen picture for the part of the page from y0 to y1, at the page's own sharpness
  // (k < 1 for soft things that can be drawn smaller and stretched).
  function paper(ctx, w, y0, y1, k) {
    var t = ctx.getTransform ? ctx.getTransform() : { a: 1 };
    var s = (t.a || 1) * (k || 1);
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round((y1 - y0) * s));
    var x = c.getContext('2d');
    x.setTransform(s, 0, 0, s, 0, -y0 * s);
    return { c: c, x: x, y0: y0, y1: y1, w: w };
  }
  function put(ctx, p) { ctx.drawImage(p.c, 0, p.y0, p.w, p.y1 - p.y0); }

  function vgrad(x, y0, y1, stops) {
    var g = x.createLinearGradient(0, y0, 0, y1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }

  // A soft round glow, drawn once and stretched (much cheaper than a gradient every frame).
  function glowSprite(inner, mid, size) {
    var c = document.createElement('canvas');
    c.width = c.height = size || 64;
    var x = c.getContext('2d'), r = c.width / 2;
    var g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, inner);
    g.addColorStop(0.25, mid);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // Height of a mountain or hill line, 0..1, at x (the same x always gives the same height).
  function ridge(x, w, s, rough) {
    var u = x / Math.max(1, w) * TAU;
    var v = 0.5 + 0.26 * Math.sin(u * 1.3 + s) + 0.15 * Math.sin(u * 3.1 + s * 2.3);
    v += (rough || 0) * (0.5 - Math.abs(Math.sin(u * 7.7 + s * 1.7))) * 0.3;
    v += (rough || 0) * 0.04 * Math.sin(u * 19 + s * 3.1);
    return v;
  }
  function ridgePath(x, w, base, amp, s, rough, step, shape) {
    x.beginPath();
    x.moveTo(-10, base + amp);
    for (var px = -10; px <= w + 10; px += step) {
      var k = shape ? shape(px / w) : 1;
      x.lineTo(px, base - amp * ridge(px, w, s, rough) * k);
    }
    x.lineTo(w + 10, base + amp);
  }

  // Jagged mountains: the highest of many tent shapes, with a little roughness on top.
  function peaks(R, w, n, amp) {
    var list = [];
    for (var i = 0; i < n; i++) list.push({ x: (R() * 1.2 - 0.1) * w, h: amp * (0.35 + R() * 0.65), k: 0.55 + R() * 0.6 });
    return function (px) {
      var best = 0;
      for (var j = 0; j < list.length; j++) { var p = list[j], v = p.h - Math.abs(px - p.x) * p.k; if (v > best) best = v; }
      return best + amp * (0.025 * Math.sin(px * 0.045) + 0.018 * Math.sin(px * 0.13 + 1) + 0.01 * Math.sin(px * 0.31));
    };
  }
  // A mountain range with snow near the tops (snow from top down to the snow line) and a lit edge.
  function mountains(x, w, base, height, top, fill, snow, rim) {
    x.beginPath();
    x.moveTo(-10, base + 60);
    for (var px = -10; px <= w + 10; px += 4) x.lineTo(px, base - height(px));
    x.lineTo(w + 10, base + 60);
    x.closePath();
    x.fillStyle = fill;
    x.fill();
    x.save();
    x.clip();
    x.fillStyle = vgrad(x, top, top + (base - top) * 0.6, [[0, snow], [1, 'rgba(255,255,255,0)']]);
    x.fillRect(0, top, w, base - top);
    x.restore();
    x.strokeStyle = rim;
    x.lineWidth = 1.2;
    x.stroke();
  }

  function stars(x, w, y0, y1, n, R, tint) {
    for (var i = 0; i < n; i++) {
      var sx = R() * w, sy = y0 + Math.pow(R(), 1.4) * (y1 - y0);
      var big = R() < 0.07;
      x.globalAlpha = (big ? 0.7 : 0.25) + R() * 0.4;
      x.fillStyle = tint;
      x.beginPath();
      x.arc(sx, sy, big ? 0.9 + R() * 0.8 : 0.35 + R() * 0.55, 0, TAU);
      x.fill();
    }
    x.globalAlpha = 1;
  }
  function twinklers(R, w, y0, y1, n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ x: R() * w, y: y0 + Math.pow(R(), 1.3) * (y1 - y0), r: 0.8 + R() * 1.1, ph: R() * TAU, sp: 0.8 + R() * 1.6 });
    return out;
  }
  function drawTwinklers(ctx, list, t, color) {
    ctx.fillStyle = color;
    for (var i = 0; i < list.length; i++) {
      var s = list[i], a = Math.sin(t * s.sp + s.ph);
      ctx.globalAlpha = 0.15 + 0.85 * a * a;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // A shooting star now and then (a different gap each time, worked out from the time alone).
  function shootingStar(ctx, w, h, t, every, seed) {
    var n = Math.floor(t / every), p = (t - n * every) / 1.1;
    if (p > 1 || n < 1) return;
    var R = rng(n * 7919 + seed);
    var x0 = w * (0.15 + R() * 0.7), y0 = h * (0.05 + R() * 0.2), len = 140 + R() * 120, dir = R() < 0.5 ? -1 : 1;
    var hx = x0 + dir * len * p, hy = y0 + len * 0.45 * p;
    var tx = hx - dir * 90, ty = hy - 40;
    var g = ctx.createLinearGradient(tx, ty, hx, hy);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,' + (0.85 * Math.sin(p * Math.PI)).toFixed(2) + ')');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  }

  // ===========================================================================
  // AURORA: northern lights over snowy mountains and a pine forest
  // ===========================================================================
  function buildAurora(ctx, w, h) {
    var R = rng(4242);
    var sky = paper(ctx, w, 0, h);
    var x = sky.x;
    x.fillStyle = vgrad(x, 0, h, [[0, '#010410'], [0.42, '#03112a'], [0.72, '#062035'], [1, '#08263b']]);
    x.fillRect(0, 0, w, h);
    stars(x, w, 0, h * 0.7, Math.round(w * h / (LOW ? 3800 : 2600)), R, '#dcecff');

    // Mountains and the snowy ground with pines, in front of the lights.
    var top = h * 0.4;
    var front = paper(ctx, w, top, h);
    x = front.x;
    // a far range, paler, with snowy tops catching the light; then a nearer, darker one
    mountains(x, w, h * 0.68, peaks(R, w, Math.max(6, Math.round(w / 110)), h * 0.22), h * 0.44,
      vgrad(x, h * 0.46, h * 0.7, [[0, '#2a4a66'], [1, '#13283d']]), 'rgba(215,238,255,0.6)', 'rgba(225,242,255,0.4)');
    mountains(x, w, h * 0.77, peaks(R, w, Math.max(4, Math.round(w / 170)), h * 0.14), h * 0.62,
      vgrad(x, h * 0.62, h * 0.8, [[0, '#163450'], [1, '#0a1a2b']]), 'rgba(200,230,255,0.4)', 'rgba(200,230,255,0.25)');
    // snowy ground
    var gy = function (px) { return h * 0.86 - h * 0.035 * Math.sin(px / w * TAU * 0.9 + 0.6) - h * 0.015 * Math.sin(px / w * TAU * 2.7); };
    x.beginPath();
    x.moveTo(-10, h + 5);
    for (var px = -10; px <= w + 10; px += 8) x.lineTo(px, gy(px));
    x.lineTo(w + 10, h + 5);
    x.fillStyle = vgrad(x, h * 0.8, h, [[0, '#1d3d55'], [0.25, '#0f2638'], [1, '#07131f']]);
    x.fill();
    // pine trees along the ground: more at the sides, so the middle of the page stays calm
    var n = Math.round(w / 22);
    for (var i = 0; i < n; i++) {
      var tx = R() * w, side = Math.abs(tx / w - 0.5) * 2;
      if (R() > 0.35 + side * 0.65) continue;
      var th = h * (0.05 + R() * 0.07) * (0.7 + side * 0.6), tw = th * (0.34 + R() * 0.1), ty = gy(tx) + 4;
      x.fillStyle = R() < 0.5 ? '#030b14' : '#051220';
      for (var k = 0; k < 4; k++) {
        var f = k / 4, yy = ty - th * f * 0.9;
        x.beginPath();
        x.moveTo(tx - tw * (1 - f * 0.65) / 2, yy);
        x.lineTo(tx, yy - th * 0.42);
        x.lineTo(tx + tw * (1 - f * 0.65) / 2, yy);
        x.fill();
      }
      x.fillRect(tx - 1.2, ty - 3, 2.4, 6);
    }

    // The lights are soft, so they are drawn on a small picture (a fifth of the size) and stretched.
    var lights = paper(ctx, w, 0, h, 0.2);
    function column(stops) {
      var c = document.createElement('canvas');
      c.width = 4; c.height = 160;
      var cx = c.getContext('2d');
      cx.fillStyle = vgrad(cx, 0, 160, stops);
      cx.fillRect(0, 0, 4, 160);
      return c;
    }
    var green = column([[0, 'rgba(150,80,255,0)'], [0.35, 'rgba(160,90,255,0.32)'], [0.7, 'rgba(70,230,170,0.6)'], [0.86, 'rgba(120,255,190,1)'], [1, 'rgba(120,255,190,0)']]);
    var teal = column([[0, 'rgba(255,90,190,0)'], [0.4, 'rgba(255,100,200,0.22)'], [0.74, 'rgba(60,200,230,0.5)'], [0.87, 'rgba(140,255,230,0.9)'], [1, 'rgba(140,255,230,0)']]);
    return {
      w: w, h: h, sky: sky, front: front, lights: lights,
      bands: [
        { y: 0.36, amp: 0.07, hgt: 0.32, s: 0.11, p: 0.3, a: 0.75, spr: green },
        { y: 0.46, amp: 0.09, hgt: 0.28, s: 0.08, p: 2.1, a: 0.6, spr: teal },
        { y: 0.27, amp: 0.05, hgt: 0.24, s: 0.14, p: 4.4, a: 0.45, spr: green }
      ],
      tw: twinklers(R, w, 0, h * 0.55, LOW ? 24 : 50)
    };
  }
  function drawAurora(ctx, sc, t) {
    var w = sc.w, h = sc.h, L = sc.lights, lx = L.x, step = LOW ? 20 : 14;
    put(ctx, sc.sky);
    drawTwinklers(ctx, sc.tw, t, '#eaf4ff');
    shootingStar(ctx, w, h, t, 13, 5);

    // The lights move slowly, so they are only redrawn 12 times a second (the most work here).
    var fresh = sc.lt === undefined || t < sc.lt || t - sc.lt >= 1 / 12;
    if (fresh) sc.lt = t;
    if (fresh) lx.clearRect(0, 0, w, h);
    lx.globalCompositeOperation = 'lighter';
    for (var b = 0; fresh && b < sc.bands.length; b++) {
      var B = sc.bands[b];
      for (var px = -step; px < w + step; px += step) {
        var u = px / w;
        var y = h * B.y + h * B.amp * (Math.sin(u * 4.2 + t * B.s * 2 + B.p) * 0.65 + Math.sin(u * 9.7 - t * B.s * 2.6 + B.p * 2) * 0.35) +
          h * 0.012 * Math.sin(u * 31 + t * 0.9 + B.p); // folds along the lower edge
        var lit = 0.5 + 0.5 * Math.sin(u * 13 + t * B.s * 4.2 + B.p) * Math.sin(u * 5.3 - t * 0.35 + B.p);
        var hh = h * B.hgt * (0.55 + 0.45 * Math.sin(u * 7 + t * 0.4 + B.p));
        lx.globalAlpha = B.a * (0.12 + 0.88 * lit * lit);
        lx.drawImage(B.spr, px, y - hh, step + 1, hh * 1.1);
      }
    }
    lx.globalAlpha = 1;
    lx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    put(ctx, L);
    ctx.restore();
    put(ctx, sc.front);
  }
  S.register('aurora', { build: buildAurora, draw: drawAurora, fps: 24, previewWidth: 520 });

  // ===========================================================================
  // SYNTHWAVE: a striped neon sun setting behind mountains, a grid rolling toward you, palms
  // ===========================================================================
  function buildSynth(ctx, w, h) {
    var R = rng(1985);
    var hz = Math.round(h * 0.6);
    var sky = paper(ctx, w, 0, hz + 2);
    var x = sky.x;
    x.fillStyle = vgrad(x, 0, hz, [[0, '#07010f'], [0.4, '#22073f'], [0.75, '#5d1466'], [1, '#d6377e']]);
    x.fillRect(0, 0, w, hz + 2);
    stars(x, w, 0, hz * 0.55, Math.round(w * hz / (LOW ? 5000 : 3400)), R, '#ffe9ff');
    var r = Math.min(w * 0.2, h * 0.3);
    var cx = w / 2, cy = hz - r * 0.42;
    var glow = x.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 2.6);
    glow.addColorStop(0, 'rgba(255,90,150,0.45)');
    glow.addColorStop(1, 'rgba(255,60,140,0)');
    x.fillStyle = glow;
    x.fillRect(0, 0, w, hz + 2);

    // the sun's disk, drawn once; its stripes are cut out every frame so they can roll down
    var disk = document.createElement('canvas');
    var t0 = ctx.getTransform ? ctx.getTransform() : { a: 1 };
    var dpr = t0.a || 1;
    disk.width = disk.height = Math.max(2, Math.round(r * 2 * dpr));
    var dx = disk.getContext('2d');
    dx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dx.fillStyle = vgrad(dx, 0, r * 2, [[0, '#ffe66b'], [0.45, '#ffa34a'], [1, '#ff2d8a']]);
    dx.beginPath();
    dx.arc(r, r, r, 0, TAU);
    dx.fill();
    var sun = document.createElement('canvas');
    sun.width = disk.width; sun.height = disk.height;
    var sx = sun.getContext('2d');
    sx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // mountains on both sides of the sun, and the dark ground
    var top = hz - h * 0.2;
    var mid = paper(ctx, w, top, h);
    x = mid.x;
    var shape = function (u) { var d = Math.abs(u - 0.5) * 2; return clamp((d - 0.22) / 0.5, 0, 1); };
    ridgePath(x, w, hz + 1, h * 0.17, 2.4, 1, 4, shape);
    x.fillStyle = vgrad(x, top, hz, [[0, '#2a0a4f'], [1, '#12032a']]);
    x.fill();
    x.strokeStyle = 'rgba(255,90,220,0.85)';
    x.lineWidth = 1.5;
    x.stroke();
    x.fillStyle = vgrad(x, hz, h, [[0, '#1a0436'], [1, '#05010d']]);
    x.fillRect(0, hz, w, h - hz);

    // the haze along the horizon (also hides where the grid lines bunch up)
    var haze = ctx.createLinearGradient(0, hz - 6, 0, hz + h * 0.09);
    haze.addColorStop(0, 'rgba(255,70,170,0.55)');
    haze.addColorStop(0.3, 'rgba(120,20,140,0.4)');
    haze.addColorStop(1, 'rgba(20,3,45,0)');

    return { w: w, h: h, hz: hz, sky: sky, mid: mid, disk: disk, sun: sun, sx: sx, r: r, cx: cx, cy: cy, haze: haze, tw: twinklers(R, w, 0, hz * 0.5, LOW ? 20 : 40) };
  }
  function palm(ctx, bx, by, ht, lean, t) {
    var tx = bx + lean * ht * 0.35, ty = by - ht;
    ctx.strokeStyle = '#0b0016';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(4, ht * 0.045);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + lean * ht * 0.05, by - ht * 0.6, tx, ty);
    ctx.stroke();
    ctx.fillStyle = '#0b0016';
    var sway = Math.sin(t * 0.9 + bx) * 0.05;
    for (var i = 0; i < 8; i++) {
      var a = -Math.PI / 2 + (i - 3.5) * 0.42 + sway + (i < 4 ? -0.35 : 0.35), len = ht * (0.38 + (i % 3) * 0.05);
      var ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.55 + len * 0.42;
      var mx = tx + Math.cos(a) * len * 0.5, my = ty + Math.sin(a) * len * 0.6 - len * 0.05;
      var nx = -Math.sin(a) * len * 0.07, ny = Math.cos(a) * len * 0.07;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(mx + nx, my + ny, ex, ey);
      ctx.quadraticCurveTo(mx - nx, my - ny, tx, ty);
      ctx.fill();
    }
  }
  function drawSynth(ctx, sc, t) {
    var w = sc.w, h = sc.h, hz = sc.hz, r = sc.r;
    put(ctx, sc.sky);
    drawTwinklers(ctx, sc.tw, t, '#fff0ff');
    shootingStar(ctx, w, hz, t, 15, 9);

    // the sun: stripes that get thicker lower down, rolling slowly downward
    var sx = sc.sx;
    sx.globalCompositeOperation = 'source-over';
    sx.clearRect(0, 0, r * 2, r * 2);
    sx.drawImage(sc.disk, 0, 0, r * 2, r * 2);
    sx.globalCompositeOperation = 'destination-out';
    var gap = r * 0.13, roll = frac(t * 0.12) * gap, from = r * 0.55;
    for (var y = from + roll - gap; y < r * 2; y += gap) {
      if (y < from) continue;
      var k = (y - from) / (r * 0.9);
      sx.fillRect(0, y, r * 2, 1 + Math.min(1, k) * gap * 0.7);
    }
    ctx.drawImage(sc.sun, sc.cx - r, sc.cy - r, r * 2, r * 2);
    put(ctx, sc.mid);

    // the grid: lines across that roll toward you, and lines that meet at the middle of the horizon
    var D = h - hz, phase = frac(t * 0.45);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hz, w, D);
    ctx.clip();
    ctx.lineCap = 'butt';
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? 'rgba(80,245,255,0.95)' : 'rgba(60,200,255,0.18)';
      ctx.lineWidth = pass ? 1.2 : 5;
      ctx.beginPath();
      for (var i = 0; i < 26; i++) {
        var z = 0.35 + (i - phase) * 0.42;
        if (z <= 0.05) continue;
        var gy = hz + D * 0.55 / z;
        if (gy > h + 4) continue;
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
      }
      var cols = Math.round(w / 70);
      for (var j = -cols; j <= cols; j++) {
        ctx.moveTo(w / 2 + j * 2.5, hz);
        ctx.lineTo(w / 2 + j * w / cols * 1.6, h + D * 0.2);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = sc.haze;
    ctx.fillRect(0, hz - 6, w, h * 0.1);

    // palms at the two edges
    var ph = Math.min(h * 0.62, w * 0.42);
    palm(ctx, w * 0.035, h + 4, ph, 0.25, t);
    palm(ctx, -w * 0.02, h + 4, ph * 0.72, 0.42, t + 2);
    palm(ctx, w * 0.975, h + 4, ph * 0.9, -0.3, t + 1);
  }
  S.register('synthwave', { build: buildSynth, draw: drawSynth, fps: 30, previewWidth: 520 });

  // ===========================================================================
  // DEEP SEA: light rays from the surface, drifting specks, bubbles, glowing jellyfish,
  // swaying kelp and, every so often, a whale passing far away
  // ===========================================================================
  function buildSea(ctx, w, h) {
    var R = rng(2077);
    var back = paper(ctx, w, 0, h);
    var x = back.x;
    x.fillStyle = vgrad(x, 0, h, [[0, '#0e6a96'], [0.22, '#08487a'], [0.55, '#042650'], [1, '#010a1c']]);
    x.fillRect(0, 0, w, h);
    var shine = x.createRadialGradient(w * 0.45, -h * 0.1, 0, w * 0.45, -h * 0.1, h * 0.7);
    shine.addColorStop(0, 'rgba(140,230,255,0.35)');
    shine.addColorStop(1, 'rgba(140,230,255,0)');
    x.fillStyle = shine;
    x.fillRect(0, 0, w, h);
    // far rocks in the haze
    ridgePath(x, w, h * 0.9, h * 0.14, 3.3, 1, 6);
    x.fillStyle = 'rgba(3,26,52,0.85)';
    x.fill();

    // the sea floor with coral, in front of everything else
    var top = h * 0.78;
    var floor = paper(ctx, w, top, h);
    x = floor.x;
    ridgePath(x, w, h * 0.985, h * 0.1, 0.9, 0.6, 6);
    x.fillStyle = vgrad(x, h * 0.86, h, [[0, '#04152a'], [1, '#010812']]);
    x.fill();
    function coral(cx, cy, len, ang, depth) {
      if (depth <= 0 || len < 3) return;
      var ex = cx + Math.cos(ang) * len, ey = cy + Math.sin(ang) * len;
      x.lineWidth = Math.max(1.5, depth * 1.8);
      x.beginPath();
      x.moveTo(cx, cy);
      x.lineTo(ex, ey);
      x.stroke();
      coral(ex, ey, len * 0.74, ang - 0.38 - R() * 0.2, depth - 1);
      coral(ex, ey, len * 0.74, ang + 0.38 + R() * 0.2, depth - 1);
    }
    x.lineCap = 'round';
    for (var i = 0; i < 7; i++) {
      var side = i % 2 ? 0.02 + R() * 0.22 : 0.76 + R() * 0.22;
      x.strokeStyle = R() < 0.5 ? '#0a1d36' : '#081a30';
      coral(w * side, h - h * 0.04 - R() * h * 0.02, h * (0.02 + R() * 0.017), -Math.PI / 2 + (R() - 0.5) * 0.5, 5);
    }

    var ray = document.createElement('canvas');
    ray.width = 64; ray.height = 256;
    var rx = ray.getContext('2d');
    var hg = rx.createLinearGradient(0, 0, 64, 0);
    hg.addColorStop(0, 'rgba(180,240,255,0)');
    hg.addColorStop(0.5, 'rgba(180,240,255,1)');
    hg.addColorStop(1, 'rgba(180,240,255,0)');
    rx.fillStyle = hg;
    rx.fillRect(0, 0, 64, 256);
    rx.globalCompositeOperation = 'destination-in';
    rx.fillStyle = vgrad(rx, 0, 256, [[0, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0)']]);
    rx.fillRect(0, 0, 64, 256);

    var bubble = document.createElement('canvas');
    bubble.width = bubble.height = 32;
    var bx = bubble.getContext('2d');
    bx.strokeStyle = 'rgba(200,245,255,0.75)';
    bx.lineWidth = 2;
    bx.beginPath(); bx.arc(16, 16, 13, 0, TAU); bx.stroke();
    bx.fillStyle = 'rgba(230,252,255,0.9)';
    bx.beginPath(); bx.arc(11, 11, 3.2, 0, TAU); bx.fill();

    var specks = [], bubbles = [], jellies = [], kelp = [], rays = [];
    for (i = 0; i < (LOW ? 60 : 130); i++) specks.push({ x: R() * w, y: R() * h, s: 0.6 + R() * 1.4, v: 4 + R() * 9, ph: R() * TAU, a: 0.15 + R() * 0.35 });
    for (i = 0; i < (LOW ? 12 : 22); i++) bubbles.push({ x: R() * w, y: R() * h, s: 3 + R() * 7, v: 22 + R() * 30, ph: R() * TAU });
    var hues = [[255, 140, 220], [140, 220, 255], [200, 150, 255], [255, 170, 150]];
    for (i = 0; i < (LOW ? 4 : 6); i++) {
      var side2 = i % 2 ? R() * 0.3 : 0.7 + R() * 0.3;
      jellies.push({ x: w * side2, y: R() * h, s: 16 + R() * 22, ph: R() * TAU, c: hues[i % hues.length], drift: (R() - 0.5) * 8 });
    }
    for (i = 0; i < (LOW ? 8 : 14); i++) {
      var kxs = i % 2 ? R() * 0.28 : 0.72 + R() * 0.28;
      kelp.push({ x: w * kxs, h: h * (0.18 + R() * 0.26), ph: R() * TAU, wdt: 6 + R() * 5 });
    }
    for (i = 0; i < 6; i++) rays.push({ x: w * (0.05 + i * 0.18 + R() * 0.08), wd: w * (0.05 + R() * 0.07), ph: R() * TAU, a: 0.1 + R() * 0.09 });
    return { w: w, h: h, back: back, floor: floor, ray: ray, bubble: bubble, glow: glowSprite('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.35)', 64), specks: specks, bubbles: bubbles, jellies: jellies, kelp: kelp, rays: rays };
  }
  function whale(ctx, x, y, L, flap) {
    ctx.beginPath();
    ctx.moveTo(x + L * 0.5, y);
    ctx.bezierCurveTo(x + L * 0.46, y - L * 0.12, x + L * 0.08, y - L * 0.15, x - L * 0.24, y - L * 0.06);
    ctx.quadraticCurveTo(x - L * 0.38, y - L * 0.025, x - L * 0.45, y - L * 0.012);
    ctx.quadraticCurveTo(x - L * 0.52, y - L * 0.05 + flap, x - L * 0.6, y - L * 0.09 + flap);
    ctx.quadraticCurveTo(x - L * 0.55, y + flap * 0.4, x - L * 0.6, y + L * 0.07 + flap);
    ctx.quadraticCurveTo(x - L * 0.52, y + L * 0.035 + flap * 0.5, x - L * 0.45, y + L * 0.014);
    ctx.quadraticCurveTo(x - L * 0.3, y + L * 0.04, x - L * 0.08, y + L * 0.1);
    ctx.bezierCurveTo(x + L * 0.16, y + L * 0.13, x + L * 0.44, y + L * 0.08, x + L * 0.5, y);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + L * 0.18, y + L * 0.08);
    ctx.quadraticCurveTo(x + L * 0.05, y + L * 0.2 - flap * 0.4, x - L * 0.04, y + L * 0.22 - flap * 0.4);
    ctx.quadraticCurveTo(x + L * 0.08, y + L * 0.12, x + L * 0.08, y + L * 0.09);
    ctx.fill();
  }
  function drawSea(ctx, sc, t, dt) {
    var w = sc.w, h = sc.h, i;
    dt = Math.min(dt || 0, 0.1);
    put(ctx, sc.back);

    // a whale far away every 50 seconds, about 35 seconds to cross
    var wt = frac(t / 50) * 50;
    if (wt < 35 && t > 4) {
      var L = Math.min(w, h) * 0.55, p = wt / 35;
      ctx.fillStyle = 'rgba(2,20,42,' + (0.55 * Math.sin(p * Math.PI)).toFixed(2) + ')';
      whale(ctx, -L + (w + L * 2) * p, h * 0.36 + Math.sin(t * 0.3) * h * 0.02, L, Math.sin(t * 1.4) * L * 0.03);
    }

    // light rays from the surface
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < sc.rays.length; i++) {
      var r = sc.rays[i];
      ctx.globalAlpha = r.a * (0.6 + 0.4 * Math.sin(t * 0.5 + r.ph));
      ctx.save();
      ctx.translate(r.x + Math.sin(t * 0.2 + r.ph) * w * 0.03, -10);
      ctx.rotate(0.22 + Math.sin(t * 0.15 + r.ph) * 0.05);
      ctx.drawImage(sc.ray, -r.wd / 2, 0, r.wd, h * 0.95);
      ctx.restore();
    }
    ctx.restore();

    // specks drifting down
    ctx.fillStyle = '#cfefff';
    for (i = 0; i < sc.specks.length; i++) {
      var s = sc.specks[i];
      s.y += s.v * dt;
      if (s.y > h + 4) { s.y = -4; s.x = Math.random() * w; }
      ctx.globalAlpha = s.a;
      ctx.fillRect(s.x + Math.sin(t * 0.4 + s.ph) * 6, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;

    // kelp swaying
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (i = 0; i < sc.kelp.length; i++) {
      var k = sc.kelp[i], n = 14;
      ctx.beginPath();
      for (var j = 0; j <= n; j++) {
        var f = j / n;
        var kx = k.x + Math.sin(t * 0.7 + k.ph + f * 2.2) * 18 * f * f + Math.sin(f * 9 + k.ph) * 3;
        var ky = h + 6 - k.h * f;
        if (j) ctx.lineTo(kx, ky); else ctx.moveTo(kx, ky);
      }
      ctx.strokeStyle = '#063a2a';
      ctx.lineWidth = k.wdt;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(80,190,140,0.25)';
      ctx.lineWidth = k.wdt * 0.35;
      ctx.stroke();
    }

    // jellyfish: they push up when their bell squeezes, then drift
    for (i = 0; i < sc.jellies.length; i++) {
      var J = sc.jellies[i], beat = Math.sin(t * 1.7 + J.ph), sz = J.s;
      J.y -= dt * sz * (0.35 + 0.55 * Math.max(0, beat));
      J.x += dt * J.drift;
      if (J.y < -sz * 4) { J.y = h + sz * 2; J.x = (J.x < w / 2 ? 0.02 + Math.random() * 0.28 : 0.7 + Math.random() * 0.28) * w; }
      if (J.x < -sz * 2) J.x = w + sz; else if (J.x > w + sz * 2) J.x = -sz;
      var bw = sz * (1 - 0.12 * beat), bh = sz * 0.8 * (1 + 0.1 * beat), c = J.c;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.28;
      ctx.drawImage(sc.glow, J.x - sz * 2.6, J.y - sz * 2.2, sz * 5.2, sz * 5.2);
      ctx.restore();
      // tentacles
      ctx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (var q = 0; q < 5; q++) {
        var ox = J.x + (q - 2) * bw * 0.32;
        ctx.moveTo(ox, J.y);
        for (var m = 1; m <= 8; m++) ctx.lineTo(ox + Math.sin(t * 2.2 + J.ph + q + m * 0.7) * sz * 0.12 * (m / 8), J.y + sz * 1.9 * m / 8);
      }
      ctx.stroke();
      // the bell
      var g = ctx.createRadialGradient(J.x, J.y - bh * 0.6, 0, J.x, J.y - bh * 0.4, bw);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.35, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.7)');
      g.addColorStop(1, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.15)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(J.x - bw, J.y);
      ctx.bezierCurveTo(J.x - bw, J.y - bh * 1.3, J.x + bw, J.y - bh * 1.3, J.x + bw, J.y);
      for (var e = 4; e >= -4; e--) ctx.lineTo(J.x + bw * e / 4, J.y + (e % 2 ? 2.5 : -1.5) * (sz / 20));
      ctx.fill();
    }

    // bubbles rising
    for (i = 0; i < sc.bubbles.length; i++) {
      var B = sc.bubbles[i];
      B.y -= B.v * dt;
      if (B.y < -12) { B.y = h + 10; B.x = Math.random() * w; }
      var bs = B.s * 2;
      ctx.globalAlpha = 0.65;
      ctx.drawImage(sc.bubble, B.x + Math.sin(t * 2 + B.ph) * 5 - bs / 2, B.y - bs / 2, bs, bs);
    }
    ctx.globalAlpha = 1;
    put(ctx, sc.floor);
  }
  S.register('deepsea', { build: buildSea, draw: drawSea, fps: 30, previewWidth: 520 });

  // ===========================================================================
  // FIREFLIES: a forest at night under the moon, mist drifting between the trees, and fireflies
  // ===========================================================================
  function trees(x, w, base, size, R, color, pines) {
    x.fillStyle = color;
    x.fillRect(-10, base, w + 20, 4000);
    var px = -20;
    while (px < w + 20) {
      var th = size * (0.6 + R() * 0.7), tw = th * (pines ? 0.42 : 0.6);
      if (pines || R() < 0.45) {
        for (var k = 0; k < 4; k++) {
          var f = k / 4, yy = base - th * f * 0.85;
          x.beginPath();
          x.moveTo(px - tw * (1 - f * 0.7) / 2, yy + 2);
          x.lineTo(px, yy - th * 0.4);
          x.lineTo(px + tw * (1 - f * 0.7) / 2, yy + 2);
          x.fill();
        }
      } else {
        x.beginPath();
        x.arc(px, base - th * 0.55, tw * 0.5, 0, TAU);
        x.arc(px - tw * 0.3, base - th * 0.35, tw * 0.38, 0, TAU);
        x.arc(px + tw * 0.32, base - th * 0.38, tw * 0.4, 0, TAU);
        x.fill();
        x.fillRect(px - 1.5, base - th * 0.3, 3, th * 0.32);
      }
      px += tw * (0.55 + R() * 0.5);
    }
  }
  function buildFireflies(ctx, w, h) {
    var R = rng(717);
    var back = paper(ctx, w, 0, h);
    var x = back.x;
    x.fillStyle = vgrad(x, 0, h, [[0, '#020711'], [0.45, '#08192a'], [0.7, '#123246'], [1, '#18394a']]);
    x.fillRect(0, 0, w, h);
    stars(x, w, 0, h * 0.55, Math.round(w * h / (LOW ? 6000 : 4200)), R, '#e7f3ff');
    // the moon
    var mr = Math.max(14, Math.min(w, h) * 0.045), mx = w * 0.8, my = h * 0.17;
    var mg = x.createRadialGradient(mx, my, mr, mx, my, mr * 7);
    mg.addColorStop(0, 'rgba(220,235,255,0.22)');
    mg.addColorStop(1, 'rgba(220,235,255,0)');
    x.fillStyle = mg;
    x.fillRect(mx - mr * 7, my - mr * 7, mr * 14, mr * 14);
    x.fillStyle = '#eef0dc';
    x.beginPath(); x.arc(mx, my, mr, 0, TAU); x.fill();
    x.fillStyle = 'rgba(180,185,165,0.35)';
    [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.16], [-0.05, 0.4, 0.12], [0.35, -0.35, 0.1]].forEach(function (c) { x.beginPath(); x.arc(mx + c[0] * mr, my + c[1] * mr, c[2] * mr, 0, TAU); x.fill(); });
    // the far hills
    trees(x, w, h * 0.64, h * 0.1, R, '#173a4d', true);

    var mid = paper(ctx, w, h * 0.5, h);
    trees(mid.x, w, h * 0.73, h * 0.13, R, '#0f2b3b', false);
    trees(mid.x, w, h * 0.82, h * 0.16, R, '#091c28', true);
    var near = paper(ctx, w, h * 0.78, h);
    x = near.x;
    x.fillStyle = '#030b11';
    x.beginPath();
    x.moveTo(-10, h + 5);
    for (var px = -10; px <= w + 10; px += 3) {
      var gy = h * 0.94 - h * 0.02 * Math.sin(px / w * TAU * 1.3 + 1);
      var blade = (R() < 0.5 ? 1 : 0) * R() * h * 0.035;
      x.lineTo(px, gy - blade);
    }
    x.lineTo(w + 10, h + 5);
    x.fill();

    // a band of mist, drawn once and slid along
    var mist = document.createElement('canvas');
    mist.width = 512; mist.height = 160;
    var mx2 = mist.getContext('2d');
    for (var i = 0; i < 26; i++) {
      var cx = (i / 26) * 512, cy = 80 + (R() - 0.5) * 20, rr = 30 + R() * 34;
      // drawn again one width along each way, so the band joins up where it repeats
      for (var o = -512; o <= 512; o += 512) {
        var g = mx2.createRadialGradient(cx + o, cy, 0, cx + o, cy, rr);
        g.addColorStop(0, 'rgba(190,220,235,0.18)');
        g.addColorStop(1, 'rgba(190,220,235,0)');
        mx2.fillStyle = g;
        mx2.fillRect(cx - rr + o, cy - rr, rr * 2, rr * 2);
      }
    }
    mx2.globalCompositeOperation = 'destination-in';
    mx2.fillStyle = vgrad(mx2, 0, 160, [[0, 'rgba(0,0,0,0)'], [0.38, 'rgba(0,0,0,1)'], [0.62, 'rgba(0,0,0,1)'], [1, 'rgba(0,0,0,0)']]);
    mx2.fillRect(0, 0, 512, 160);

    var flies = [];
    for (i = 0; i < (LOW ? 45 : 90); i++) {
      flies.push({ x: R() * w, y: h * (0.45 + R() * 0.52), a: R() * TAU, v: 10 + R() * 16, turn: 0, per: 2.2 + R() * 3.5, off: R(), sz: 0.7 + R() * 0.6 });
    }
    return { w: w, h: h, back: back, mid: mid, near: near, mist: mist, glow: glowSprite('rgba(250,255,190,1)', 'rgba(200,255,90,0.45)', 64), flies: flies, tw: twinklers(R, w, 0, h * 0.45, LOW ? 16 : 30) };
  }
  function mistBand(ctx, sc, y, ht, speed, t, alpha) {
    var w = sc.w, bw = ht * (512 / 160) * 1.6, off = -frac(t * speed / bw) * bw;
    ctx.globalAlpha = alpha;
    for (var x = off; x < w; x += bw) ctx.drawImage(sc.mist, x, y - ht / 2, bw, ht);
    ctx.globalAlpha = 1;
  }
  function drawFireflies(ctx, sc, t, dt) {
    var w = sc.w, h = sc.h;
    dt = Math.min(dt || 0, 0.1);
    put(ctx, sc.back);
    drawTwinklers(ctx, sc.tw, t, '#f1f7ff');
    shootingStar(ctx, w, h, t, 17, 3);
    mistBand(ctx, sc, h * 0.66, h * 0.24, 9, t, 1);
    put(ctx, sc.mid);
    mistBand(ctx, sc, h * 0.86, h * 0.2, 15, t + 40, 0.8);
    put(ctx, sc.near);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < sc.flies.length; i++) {
      var F = sc.flies[i];
      F.turn += (Math.random() - 0.5) * dt * 4;
      F.turn *= 0.97;
      F.a += F.turn * dt * 2;
      F.x += Math.cos(F.a) * F.v * dt;
      F.y += Math.sin(F.a) * F.v * dt * 0.6;
      if (F.y < h * 0.4) F.a = Math.abs(F.a) % Math.PI; // turn back down
      if (F.y > h * 0.99) F.a = -Math.abs(F.a) % Math.PI;
      if (F.x < -20) F.x = w + 10; else if (F.x > w + 20) F.x = -10;
      // a firefly glows for a moment, then goes dark for a while
      var p = frac(t / F.per + F.off), lit = p < 0.22 ? Math.sin(p / 0.22 * Math.PI) : 0;
      var b = 0.08 + 0.92 * lit, s = (10 + 26 * lit) * F.sz;
      ctx.globalAlpha = b;
      ctx.drawImage(sc.glow, F.x - s / 2, F.y - s / 2, s, s);
    }
    ctx.restore();
  }
  S.register('fireflies', { build: buildFireflies, draw: drawFireflies, fps: 30, previewWidth: 520 });
})();
