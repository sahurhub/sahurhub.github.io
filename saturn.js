// Saturn theme (Settings > Theme): an animated Saturn drawn out of text characters,
// sitting behind the page like the Christmas snow. app.js starts and stops it
// (SahurHubSaturn.start / stop); Desktop Mode draws one still frame with drawStill.
// Spin and ring tilt are fixed (the user chose spin 10 and tilt 20, not adjustable).
(function () {
  'use strict';

  var FONT_PX = 11;
  var FONT = FONT_PX + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  var RAMP = ' .,:;-=+*#%@';
  var NL = 12;                       // brightness levels per colour
  var TILT = 20 * Math.PI / 180;     // ring tilt (fixed)
  var SPIN = 10 * 0.3;               // animation time per second (spin 10, fixed)
  var LOW_END = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  var FPS = LOW_END ? 20 : 30;

  // Sunlight from the upper left, a little in front.
  var LIGHT = (function () { var v = [-0.55, -0.38, 0.74], m = Math.hypot(v[0], v[1], v[2]); return [v[0] / m, v[1] / m, v[2] / m]; })();

  function palette(h, s, l0, l1) {
    var out = [];
    for (var i = 0; i < NL; i++) out.push('hsl(' + h + ',' + s + '%,' + (l0 + (l1 - l0) * (i + 0.5) / NL).toFixed(0) + '%)');
    return out;
  }
  // 0 = light cloud bands, 1 = dark cloud bands, 2 = rings
  var PALS = [palette(44, 55, 14, 90), palette(28, 52, 12, 72), palette(38, 20, 14, 86)];

  // How much ring material there is at a given distance from the centre (planet radius = 1):
  // the faint C ring, the bright B ring, the Cassini Division gap, the A ring and the Encke gap.
  function ringDensity(r) {
    if (r < 1.24 || r > 2.3) return 0;
    var d;
    if (r < 1.52) d = 0.22;
    else if (r < 1.95) d = 0.55 + 0.4 * (r - 1.52) / 0.43;
    else if (r < 2.02) d = 0.04;
    else if (r < 2.2) d = 0.72;
    else if (r < 2.215) d = 0.1;
    else d = 0.6;
    return d * (0.86 + 0.14 * Math.sin(r * 95));
  }

  var charW = 0;
  function measure(ctx) {
    if (!charW) { ctx.font = FONT; charW = Math.max(5, ctx.measureText('M').width); }
    return charW;
  }

  // Everything that doesn't change from frame to frame (where each character cell is,
  // the lighting and the shadows) is worked out once per screen size.
  function buildScene(ctx, w, h) {
    var CW = measure(ctx), CH = FONT_PX;
    var S = Math.max(70, Math.min(w * 0.17, h * 0.24)); // pixels per planet radius
    var cx = w / 2, cy = h / 2;
    var st = Math.sin(TILT), ct = Math.cos(TILT);
    var nL = LIGHT[1] * ct - LIGHT[2] * st;
    var ni = Math.ceil(2.36 * S / CW), nj = Math.ceil(1.02 * S / CH);
    var cells = [];
    for (var j = -nj; j <= nj; j++) {
      var py = cy + j * CH;
      var y = (j * CH) / S;
      for (var i = -ni; i <= ni; i++) {
        var px = cx + i * CW;
        var x = (i * CW) / S;
        var c = { px: px - CW / 2, py: py - CH / 2, planet: false, ring: false, front: y > 0 };
        // Rings: the near half (lower on screen) passes in front of the planet.
        var w0 = y / st, rr = Math.hypot(x, w0);
        if (rr > 1.24 && rr < 2.3) {
          var R0 = x, R1 = y, R2 = w0 * ct;
          var b = R0 * LIGHT[0] + R1 * LIGHT[1] + R2 * LIGHT[2];
          var cc = R0 * R0 + R1 * R1 + R2 * R2 - 1;
          var shadow = b < 0 && b * b > cc; // the planet's shadow falls across the rings
          c.ring = true;
          c.rd = ringDensity(rr);
          c.rr = rr;
          c.phi = Math.atan2(w0, x);
          c.om = 1.6 / Math.pow(rr, 1.5);    // inner ring parts go round faster
          c.ringBase = c.rd * (shadow ? 0.13 : 1) * (0.82 + 0.18 * (-x / rr));
        }
        // Planet (slightly squashed, like the real one).
        var pyN = y / 0.91;
        if (x * x + pyN * pyN < 1) {
          var nz = Math.sqrt(Math.max(0, 1 - x * x - pyN * pyN));
          var diff = Math.max(0, x * LIGHT[0] + pyN * LIGHT[1] + nz * LIGHT[2]);
          var light = 0.08 + 0.92 * diff;
          // The rings' shadow on the planet.
          var P0 = x, P1 = y, P2 = nz * 0.91;
          var t = -(P1 * ct - P2 * st) / nL;
          if (t > 0) {
            var Hx = P0 + t * LIGHT[0], Hy = P1 + t * LIGHT[1], Hz = P2 + t * LIGHT[2];
            light *= 1 - 0.85 * ringDensity(Math.hypot(Hx, Hy * st + Hz * ct));
          }
          c.planet = true;
          c.light = light;
          c.lon0 = Math.atan2(x, nz);
          c.bandA = Math.sin(pyN * 13 + 0.6 * Math.sin(pyN * 4));
          c.bandK = 0.3 * (Math.abs(pyN) < 0.5 ? 1 : 0.35);
          c.bandP = pyN * 28;
        }
        if (c.ring || c.planet) cells.push(c);
      }
    }
    return { cells: cells, S: S, cx: cx, cy: cy, w: w, h: h, stars: makeStars(w, h, S, cx, cy) };
  }

  // Twinkling stars everywhere except behind Saturn.
  function makeStars(w, h, S, cx, cy) {
    var n = Math.round(Math.max(60, Math.min(420, w * h / 5200)));
    var st = Math.sin(TILT);
    var stars = [];
    var seed = 20261128;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var k = 0; k < n; k++) {
      var x = rnd() * w, y = rnd() * h;
      var xr = (x - cx) / S, yr = (y - cy) / S;
      var hidden = xr * xr + (yr / 0.91) * (yr / 0.91) < 1.08;
      var rr = Math.hypot(xr, yr / st);
      if (rr > 1.18 && rr < 2.36) hidden = true;
      var ch = ".'.:+*"[Math.floor(rnd() * 6)];
      var ph = rnd() * 6.28, sp = 0.6 + rnd() * 1.8;
      if (!hidden) stars.push({ x: x, y: y, ch: ch, ph: ph, sp: sp });
    }
    return stars;
  }

  var buckets = PALS.map(function () { var a = []; for (var i = 0; i < NL; i++) a.push([]); return a; });

  function render(ctx, scene, time) {
    var i, j, p, B;
    for (p = 0; p < buckets.length; p++) for (i = 0; i < NL; i++) buckets[p][i].length = 0;
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    // Stars, in a few brightness steps.
    var starSteps = [[], [], [], []];
    scene.stars.forEach(function (s) {
      var tw = 0.5 + 0.5 * Math.sin(time * s.sp * 0.25 + s.ph);
      if (tw > 0.25) starSteps[Math.min(3, Math.floor(tw * 4))].push(s);
    });
    for (i = 0; i < 4; i++) {
      if (!starSteps[i].length) continue;
      ctx.fillStyle = 'rgba(190,200,230,' + (0.25 + 0.6 * (i + 0.5) / 4).toFixed(2) + ')';
      for (j = 0; j < starSteps[i].length; j++) ctx.fillText(starSteps[i][j].ch, starSteps[i][j].x, starSteps[i][j].y);
    }
    // Saturn.
    var cells = scene.cells;
    for (i = 0; i < cells.length; i++) {
      var c = cells[i];
      var ring = 0;
      if (c.ring) ring = c.ringBase * (0.88 + 0.12 * Math.sin(c.phi * 14 - time * c.om * 3 + c.rr * 37));
      var pal = 2, bright = 0;
      if (c.planet) {
        var band = c.bandA + c.bandK * Math.sin((c.lon0 + time * 0.5) * 5 + c.bandP);
        var dark = band < -0.15;
        var planet = c.light * (dark ? 0.8 : 1);
        if (c.front && ring > 0.04) { bright = ring * 0.9 + planet * 0.3 * (1 - c.rd); pal = c.rd > 0.3 ? 2 : (dark ? 1 : 0); }
        else { bright = planet; pal = dark ? 1 : 0; }
      } else if (ring > 0.03) {
        bright = ring;
      } else continue;
      if (bright < 0.035) continue;
      bright = Math.min(0.999, bright);
      buckets[pal][Math.floor(bright * NL)].push(c.px, c.py, Math.min(RAMP.length - 1, 1 + Math.floor(bright * (RAMP.length - 1))));
    }
    for (p = 0; p < PALS.length; p++) {
      for (i = 0; i < NL; i++) {
        B = buckets[p][i];
        if (!B.length) continue;
        ctx.fillStyle = PALS[p][i];
        for (j = 0; j < B.length; j += 3) ctx.fillText(RAMP[B[j + 2]], B[j], B[j + 1]);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // The moving background on the main page
  // ---------------------------------------------------------------------------
  var live = { canvas: null, ctx: null, scene: null, frame: 0, last: 0, acc: 0, t: 4, still: false };

  function size() {
    if (!live.canvas) return;
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = LOW_END ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    live.canvas.width = Math.max(1, Math.round(w * dpr));
    live.canvas.height = Math.max(1, Math.round(h * dpr));
    live.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    live.scene = buildScene(live.ctx, w, h);
    draw();
  }

  function draw() {
    live.ctx.clearRect(0, 0, live.scene.w, live.scene.h);
    render(live.ctx, live.scene, live.t);
  }

  function loop(now) {
    live.frame = requestAnimationFrame(loop);
    var dt = live.last ? Math.min(0.1, (now - live.last) / 1000) : 0;
    live.last = now;
    live.t += dt * SPIN;
    live.acc += dt;
    if (live.acc < 1 / FPS) return;
    live.acc = 0;
    draw();
  }

  var resizeTimer = 0;
  function onResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(size, 120); }

  // afterEl: the wallpaper canvas (Saturn goes right after it, behind the page).
  // still: draw one frame and don't animate (reduced motion).
  function start(afterEl, opts) {
    var still = !!(opts && opts.still);
    if (live.canvas) {
      if (still === live.still) return;
      stop();
    }
    live.still = still;
    live.canvas = document.createElement('canvas');
    live.canvas.id = 'saturn';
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
    live.canvas = null;
    live.ctx = null;
    live.scene = null;
  }

  // One still frame onto someone else's canvas (Desktop Mode's wallpaper).
  function drawStill(ctx, w, h) {
    render(ctx, buildScene(ctx, w, h), 4);
  }

  window.SahurHubSaturn = { start: start, stop: stop, drawStill: drawStill, running: function () { return !!live.canvas; } };
})();
