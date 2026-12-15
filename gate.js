/*
  Hub CLP link limits (added 2026-12-13).

  hubclp.79-72-86-205.backname.io (on our own server since 2026-12-15) and hubclp.github.io are
  open to everyone (OPEN below: nothing here runs there). Every
  other address Hub CLP is on (sahurhub.github.io and any others) is a "link" with a number of
  spots (25 unless an owner changes it). An account takes a spot on the first of those links it
  signs in on while there is room, and after that it only works on that link (and the open one).
  The Hub CLP Chat server keeps the spots and decides, so it can't be faked from here; the server
  also refuses the chat, coins and screen time to accounts without a spot on that link.

  This file covers the page until the server says this browser may use this link:
    - nobody signed in and the link has room: "Sign in to use Hub CLP" (sign in or make an account)
    - the link is full: "This link is locked" with a Sign in button (for accounts with a spot here)
    - the account has its spot on another link: "This link is locked" and which link is theirs
    - an owner removed the account from this link: "This link is locked" (it can't come back here)
  Owners can use every link and never take a spot. They see the links, and can free spots,
  in Settings (app.js, "Links").

  It runs on the hub and play.html, and app.js puts it in the about:blank opsec tabs too (so
  gate() is one self-contained function, like guard() in maintenance.js). If the server can't
  be reached, a browser that could use this link last time stays in; anyone else waits.
  The ad space on the screen is filled by ads.js on the hub when ads are on.
*/
(function () {
  'use strict';

  var LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // On a local preview it talks to the chat's test copy (through an SSH tunnel), like chat.js.
  var BASE = LOCAL ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io';
  // Links open to everyone, with no spots and no screen (the same list as OPEN_LINKS in the chat
  // server). On this PC port 8766 plays the open address, like in oldsite.js.
  var OPEN = LOCAL ? ['http://localhost:8766'] : ['https://hubclp.79-72-86-205.backname.io', 'https://hubclp.github.io'];
  var isOpen = OPEN.indexOf(location.origin) >= 0;

  // open: this link is open to everyone. Then nothing is covered or checked; only the owners'
  // Links panel (links()) is used.
  function gate(base, kind, open) {
    var KEY = 'sahurhub.link'; // 'in' = this browser could use this link at the last check
    var SESSION = 'sahurhub.chat.session', DEVICE = 'sahurhub.chat.device';
    var EVERY = 30000;
    var FONT = 'font-family:var(--font,"Archivo Hub",-apple-system,"Segoe UI",system-ui,sans-serif);';
    var root = document.documentElement;
    var blankTab = location.protocol === 'about:';
    var state = { state: read(KEY) === 'in' ? 'in' : '', known: false };
    var screen = null, timer = 0, busy = false, mode = 'signin', last = null;
    var ui = {};

    function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function write(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
    function call(path, body) {
      // Sent as plain text so the browser doesn't need an extra permission check first.
      return fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d; }); });
    }
    function device() {
      var d = read(DEVICE);
      if (!/^[a-f0-9]{64}$/.test(d || '')) {
        var b = new Uint8Array(32);
        crypto.getRandomValues(b);
        d = Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
        write(DEVICE, d);
      }
      return d;
    }
    function el(tag, text, css, parent) {
      var n = document.createElement(tag);
      if (text) n.textContent = text;
      if (css) n.style.cssText = css;
      if (parent) parent.appendChild(n);
      return n;
    }
    // The visitor's theme colours, from maintenance.js (it loads first), or Christmas.
    function look() {
      var m = window.SahurHubMaintenance;
      if (m && typeof m.look === 'function') { try { return m.look(); } catch (e) { /* fall through */ } }
      return { bg: '#0d0b1f', text: '#ffffff', muted: 'rgba(232,230,248,.66)', accent: '#e5303d', onAccent: '#ffffff' };
    }

    function build() {
      var c = look();
      var dots = c.dots ? 'background-image:radial-gradient(circle,rgba(255,255,255,.15) .85px,rgba(255,255,255,0) 1.85px);background-size:24px 24px;' : '';
      // One below maintenance mode's screen, so maintenance shows over this when both are up.
      screen = el('div', '', 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;overflow:auto;padding:24px;box-sizing:border-box;color-scheme:dark;background-color:' + c.bg + ';' + dots + 'color:' + c.text + ';text-align:center;letter-spacing:-.011em;-webkit-font-smoothing:antialiased;' + FONT);
      screen.id = 'sh-gate';
      var box = el('div', '', 'max-width:430px;width:100%', screen);
      ui.title = el('h1', '', 'font-size:32px;line-height:1.15;letter-spacing:-.012em;word-spacing:.06em;margin:0 0 12px;font-weight:800', box);
      ui.text = el('p', '', 'font-size:17px;line-height:1.55;color:' + c.muted + ';margin:0 0 26px', box);
      ui.go = el('a', '', 'display:none;margin:0 0 18px;padding:13px;border-radius:12px;background:' + c.accent + ';color:' + c.onAccent + ';font-size:16px;font-weight:700;text-decoration:none', box);
      ui.open = el('button', 'Sign in', 'padding:13px 30px;border:0;border-radius:12px;background:' + c.accent + ';color:' + c.onAccent + ';font:inherit;font-size:16px;font-weight:700;cursor:pointer', box);
      ui.open.type = 'button';
      ui.tabs = el('div', '', 'display:none;grid-template-columns:1fr 1fr;gap:6px;padding:4px;border-radius:12px;background:rgba(255,255,255,.07);margin:0 0 14px', box);
      var tab = 'padding:9px;border:0;border-radius:9px;font:inherit;font-size:15px;font-weight:650;cursor:pointer;color:' + c.text + ';background:none';
      ui.tabIn = el('button', 'Sign in', tab, ui.tabs); ui.tabIn.type = 'button';
      ui.tabUp = el('button', 'Make an account', tab, ui.tabs); ui.tabUp.type = 'button';
      ui.form = el('form', '', 'display:none;gap:10px;text-align:left', box);
      var field = 'display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:' + c.text + ';font:inherit;font-size:16px';
      var l1 = el('label', 'Username', 'font-size:14px', ui.form);
      ui.name = el('input', '', field, l1); ui.name.autocomplete = 'username'; ui.name.required = true; ui.name.maxLength = 20;
      var l2 = el('label', 'Password', 'font-size:14px', ui.form);
      ui.pw = el('input', '', field, l2); ui.pw.type = 'password'; ui.pw.required = true; ui.pw.maxLength = 100;
      ui.l3 = el('label', 'Password again', 'font-size:14px', ui.form);
      ui.pw2 = el('input', '', field, ui.l3); ui.pw2.type = 'password'; ui.pw2.autocomplete = 'new-password'; ui.pw2.maxLength = 100;
      ui.hint = el('p', 'Your username is 3 to 20 letters, numbers or underscores. Passwords need at least 6 characters.', 'margin:0;font-size:13px;line-height:1.45;color:' + c.muted, ui.form);
      ui.submit = el('button', 'Sign in', 'padding:13px;border:0;border-radius:12px;background:' + c.accent + ';color:' + c.onAccent + ';font:inherit;font-size:16px;font-weight:700;cursor:pointer', ui.form);
      ui.submit.type = 'submit';
      ui.err = el('p', '', 'margin:0;min-height:1.5em;font-size:14px;color:#ff9aa2', ui.form);
      ui.err.setAttribute('role', 'alert');
      ui.out = el('button', 'Sign in with another account', 'display:none;margin:4px auto 0;background:none;border:0;padding:10px;color:' + c.muted + ';font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px;cursor:pointer', box);
      ui.out.type = 'button';
      // Ad space (ads.js fills it on the hub when ads are on; otherwise it stays hidden).
      ui.ad = el('div', '', 'margin:26px auto 0', box);
      ui.ad.className = 'ad-slot';
      ui.ad.setAttribute('data-ad', 'box');
      ui.ad.hidden = true;

      ui.open.onclick = function () { showForm('signin', true); };
      ui.tabIn.onclick = function () { showForm('signin', true); };
      ui.tabUp.onclick = function () { showForm('signup', true); };
      ui.out.onclick = function () { write(SESSION, null); write(KEY, null); ui.out.style.display = 'none'; showForm('signin', true); check(); };
      ui.form.onsubmit = submit;

      var fontFace = document.querySelector('link[href*="styles.css"]') ? '' :
        '@font-face{font-family:"Archivo Hub";src:url("https://cdn.jsdelivr.net/npm/@fontsource-variable/archivo@5.3.0/files/archivo-latin-standard-normal.woff2") format("woff2");font-weight:100 900;font-stretch:62% 125%;font-style:normal;font-display:swap}';
      var hide = el('style', fontFace + 'html>body{display:none!important}html{background:' + c.bg + '}', '', screen);
      hide.id = 'sh-gate-style';
      root.appendChild(screen);
      // A running opsec would carry on (with its sound) behind the screen, so it is closed.
      Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) { f.remove(); });
      if (window.SahurHubAds && typeof window.SahurHubAds.fill === 'function') { try { window.SahurHubAds.fill(); } catch (e) { /* no ad */ } }
    }

    // fresh: the visitor opened it (clear the message, put the cursor in Username). The checks
    // every 30 seconds redraw it too, and must not move the cursor or wipe what was typed.
    function showForm(m, fresh) {
      mode = m;
      ui.open.style.display = 'none';
      ui.form.style.display = 'grid';
      var up = m === 'signup';
      ui.tabIn.style.background = up ? 'none' : 'rgba(255,255,255,.16)';
      ui.tabUp.style.background = up ? 'rgba(255,255,255,.16)' : 'none';
      ui.l3.style.display = up ? 'block' : 'none';
      ui.pw2.required = up;
      ui.hint.style.display = up ? 'block' : 'none';
      ui.pw.autocomplete = up ? 'new-password' : 'current-password';
      ui.submit.textContent = up ? 'Make my account' : 'Sign in';
      if (!fresh) return;
      ui.err.textContent = '';
      try { ui.name.focus(); } catch (e) { /* ignore */ }
    }

    function submit(e) {
      e.preventDefault();
      if (busy) return;
      var up = mode === 'signup';
      if (up && ui.pw.value !== ui.pw2.value) { ui.err.textContent = 'The two passwords are different.'; return; }
      busy = true; ui.err.textContent = ''; ui.submit.disabled = true;
      call(up ? '/api/signup' : '/api/login', { name: ui.name.value.trim(), password: ui.pw.value, device: device() })
        .then(function (d) {
          write(SESSION, d.token);
          busy = false; ui.submit.disabled = false;
          return check();
        })
        .catch(function (x) {
          busy = false; ui.submit.disabled = false; ui.pw.value = ''; ui.pw2.value = '';
          ui.err.textContent = x && x.message && x.message !== 'Failed to fetch' ? x.message : 'Hub CLP’s server could not be reached. Try again in a moment.';
        });
    }

    // Shows the screen for this answer from the server (null: still checking / no answer).
    function show(d, offline) {
      if (!screen) build();
      last = d;
      var formOpen = ui.form.style.display === 'grid';
      ui.go.style.display = 'none';
      ui.out.style.display = 'none';
      ui.tabs.style.display = 'none';
      ui.open.style.display = 'none';
      if (!d) {
        ui.title.textContent = offline ? 'Hub CLP can’t be reached' : 'Hub CLP';
        ui.text.textContent = offline ? 'Hub CLP’s server isn’t answering. This page tries again by itself.' : 'Checking this link…';
        ui.form.style.display = 'none';
        return;
      }
      // An opsec that started while the server was being asked is closed too.
      Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) { f.remove(); });
      var left = Math.max(0, d.max - d.used);
      if (d.state === 'open') {
        ui.title.textContent = 'Sign in to use Hub CLP';
        ui.text.textContent = 'This link has ' + left + ' of ' + d.max + ' spots left. Signing in takes one, and then your account can’t take a spot on another link.';
        ui.tabs.style.display = 'grid';
        showForm(formOpen ? mode : 'signin', !formOpen);
      } else if (d.state === 'elsewhere') {
        var mine = '';
        try { mine = new URL(d.mine).host; } catch (e) { mine = String(d.mine || ''); }
        ui.title.textContent = 'This link is locked';
        ui.text.textContent = 'Your account’s spot is on ' + mine + '.';
        if (/^https:\/\/[a-z0-9.-]+$/i.test(String(d.mine || '')) || /^http:\/\/localhost:\d+$/.test(String(d.mine || ''))) {
          ui.go.textContent = 'Go to ' + mine;
          ui.go.href = d.mine + '/';
          ui.go.style.display = 'block';
        }
        ui.form.style.display = 'none';
        ui.out.style.display = 'block';
      } else if (d.state === 'removed') {
        ui.title.textContent = 'This link is locked';
        ui.text.textContent = 'Your account was removed from ' + d.link + '.';
        ui.form.style.display = 'none';
        ui.out.style.display = 'block';
      } else { // full
        ui.title.textContent = 'This link is locked';
        ui.text.textContent = 'All ' + d.max + ' spots on ' + d.link + ' are taken. If your account has a spot here, sign in.';
        if (formOpen) showForm('signin', mode === 'signup'); else ui.open.style.display = 'inline-block';
      }
    }

    function apply(d) {
      state = { state: d.state, known: true, link: d.link, used: d.used, max: d.max };
      if (d.state === 'in' || d.state === 'free') { // 'free': an open link (the server's list is the one that counts)
        write(KEY, 'in');
        if (screen && !last) {
          // Only "Checking this link" was showing: nothing was closed, so just take it away.
          screen.remove(); screen = null; ui = {};
        } else if (screen) {
          if (blankTab) {
            ui.title.textContent = 'You’re in';
            ui.text.textContent = 'Close this tab and open the opsec again from Hub CLP.';
            ui.form.style.display = 'none'; ui.tabs.style.display = 'none'; ui.open.style.display = 'none'; ui.out.style.display = 'none';
          } else { location.reload(); return; }
        }
      } else {
        write(KEY, null);
        show(d);
      }
      window.dispatchEvent(new Event('sahurhub:link'));
    }

    function check() {
      clearTimeout(timer);
      timer = setTimeout(check, EVERY);
      var body = {};
      var token = read(SESSION), dev = read(DEVICE);
      if (token && dev) { body.token = token; body.device = dev; }
      return call('/api/link', body).then(function (d) {
        if (d && typeof d.state === 'string') apply(d);
      }).catch(function () {
        // Can't reach the server: someone who was in stays in; anyone else waits.
        if (screen && !last) show(null, true);
        clearTimeout(timer);
        timer = setTimeout(check, screen ? 8000 : EVERY);
      });
    }

    window.SahurHubGate = {
      open: !!open,
      state: function () { return state; },
      check: open ? function () { return Promise.resolve(); } : check,
      // Owners only (the server refuses anyone else): { op: 'get' | 'remove' | 'max', ... }.
      links: function (body) {
        var token = read(SESSION), dev = read(DEVICE);
        var b = {};
        for (var k in body) if (Object.prototype.hasOwnProperty.call(body, k)) b[k] = body[k];
        b.token = token; b.device = dev;
        return call('/api/links', b);
      }
    };

    if (open) { state = { state: 'free', known: true }; return; }
    if (state.state !== 'in') show(null); // nothing of the page shows until the server answers
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    window.addEventListener('sahurhub:link-check', function () { check(); });
    window.addEventListener('storage', function (e) { if (e.key === SESSION) check(); });
    check();
  }

  gate(BASE, /play\.html$/.test(location.pathname) ? 'game' : 'site', isOpen);
  window.SahurHubGate.base = BASE;
  window.SahurHubGate.gateSource = gate.toString();
})();
