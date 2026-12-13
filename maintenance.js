/*
  Hub CLP maintenance mode (added 2026-12-03).

  An owner switches it on in Hub CLP's Settings (the gear). The Hub CLP Chat server keeps
  the switch and decides who is an owner, so it can't be faked from the page. While it is on,
  everyone else sees "Hub CLP is in maintenance", and the server also refuses them in chat,
  Browse and the online opsecs.

  This file runs on the hub and play.html, and app.js also puts it in the about:blank opsec
  tabs (so guard() is one self-contained function, like the pinger in presence.js).

  If the chat server can't be reached, Hub CLP stays as it last was on this device: open for
  anyone who hasn't seen maintenance mode, closed for anyone who has.

  The screen uses Hub CLP's font and the visitor's theme. It brings its own copy of both,
  because play.html and the about:blank tabs don't load styles.css.
*/
(function () {
  'use strict';

  var LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // On a local preview it talks to the chat's test copy (through an SSH tunnel), like chat.js.
  var BASE = LOCAL ? 'http://localhost:10002' : 'https://chat-79-72-86-205.nip.io';

  // kind: 'site' (the hub: owners also get a small reminder label) or 'game'.
  function guard(base, kind) {
    var KEY = 'sahurhub.maintenance'; // '1' = this device was shut out when it last checked
    var EVERY = 20000;
    // The site font (the same as var(--font) in styles.css).
    var FONT = 'font-family:var(--font,"Archivo Hub",-apple-system,"Segoe UI",system-ui,sans-serif);';
    var state = { on: false, owner: false, known: false };
    var screen = null, label = null, timer = 0;
    var root = document.documentElement;
    var blankTab = location.protocol === 'about:';

    function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function write(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
    function call(path, body) {
      // Sent as plain text so the browser doesn't need an extra permission check first.
      return fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d; }); });
    }
    function auth(body) {
      var token = read('sahurhub.chat.session'), device = read('sahurhub.chat.device');
      if (token && device) { body.token = token; body.device = device; }
      return body;
    }
    function el(tag, text, css, parent) {
      var n = document.createElement(tag);
      if (text) n.textContent = text;
      if (css) n.style.cssText = css;
      if (parent) parent.appendChild(n);
      return n;
    }
    // The visitor's theme: the hub's own choice (data-skin) once it's set, otherwise the saved
    // one with the same rule as index.html (nothing saved, or an unknown name, is Christmas).
    // The colours are copied from each theme in styles.css: page, text, grey text, and the
    // pill colour and its text for the button.
    function look() {
      var themes = {
        cinema: { bg: '#0c0c0f', text: '#ffffff', muted: '#bcbcc6', accent: '#ffffff', onAccent: '#0c0c0f' },
        christmas: { bg: '#0d0b1f', text: '#ffffff', muted: 'rgba(232,230,248,.66)', accent: '#e5303d', onAccent: '#ffffff' },
        dots: { bg: '#161618', text: '#f5f5f7', muted: 'rgba(235,235,240,.6)', accent: '#f5f5f7', onAccent: '#111113', dots: true },
        saturn: { bg: '#06070e', text: '#f4f1ea', muted: 'rgba(236,230,215,.62)', accent: '#e8c27a', onAccent: '#1a1206' },
        tokyo: { bg: '#0b0a1f', text: '#f3f0ff', muted: 'rgba(230,225,255,.64)', accent: '#ff5fb0', onAccent: '#1a0612' },
        aurora: { bg: '#04101f', text: '#eefcf6', muted: 'rgba(220,245,235,.64)', accent: '#6ff7b8', onAccent: '#03231a' },
        synthwave: { bg: '#0d0220', text: '#fff0fb', muted: 'rgba(255,225,245,.64)', accent: '#3df2ff', onAccent: '#021a20' },
        deepsea: { bg: '#021428', text: '#effaff', muted: 'rgba(215,240,255,.64)', accent: '#ff9478', onAccent: '#2a0c05' },
        fireflies: { bg: '#06121e', text: '#f6fbe9', muted: 'rgba(235,245,215,.64)', accent: '#d8f75c', onAccent: '#1a2205' }
      };
      var skin = root.getAttribute('data-skin') || read('sahurhub.theme');
      return Object.prototype.hasOwnProperty.call(themes, skin) ? themes[skin] : themes.christmas;
    }

    function showScreen() {
      if (screen) return;
      var c = look();
      // The Dots theme's background: a soft grid of grey dots, like the hub's wallpaper.
      var dots = c.dots ? 'background-image:radial-gradient(circle,rgba(255,255,255,.15) .85px,rgba(255,255,255,0) 1.85px);background-size:24px 24px;' : '';
      // Sits beside <body>, which is hidden, so nothing on the page can be seen or used.
      screen = el('div', '', 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;overflow:auto;padding:24px;box-sizing:border-box;color-scheme:dark;background-color:' + c.bg + ';' + dots + 'color:' + c.text + ';text-align:center;letter-spacing:-.011em;-webkit-font-smoothing:antialiased;' + FONT);
      screen.id = 'sh-maintenance';
      var box = el('div', '', 'max-width:430px;width:100%', screen);
      el('h1', 'Hub CLP is in maintenance', 'font-size:32px;line-height:1.15;letter-spacing:-.012em;word-spacing:.06em;margin:0 0 12px;font-weight:800', box);
      el('p', blankTab ? 'We’re working on something. You can close this tab and check Hub CLP again soon.' : 'We’re working on something. Check back soon: this page opens by itself when we’re done.',
        'font-size:17px;line-height:1.55;color:' + c.muted + ';margin:0 0 30px', box);
      var open = el('button', 'Owner sign in', 'background:none;border:0;padding:10px;color:' + c.muted + ';font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px;cursor:pointer', box);
      open.type = 'button';
      var form = el('form', '', 'display:none;gap:10px;text-align:left;margin-top:4px', box);
      var field = 'display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:' + c.text + ';font:inherit;font-size:16px';
      var l1 = el('label', 'Username', 'font-size:14px', form);
      var name = el('input', '', field, l1); name.autocomplete = 'username'; name.required = true; name.maxLength = 20;
      var l2 = el('label', 'Password', 'font-size:14px', form);
      var pw = el('input', '', field, l2); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.required = true; pw.maxLength = 100;
      var go = el('button', 'Sign in', 'padding:13px;border:0;border-radius:12px;background:' + c.accent + ';color:' + c.onAccent + ';font:inherit;font-size:16px;font-weight:700;cursor:pointer', form);
      go.type = 'submit';
      var err = el('p', '', 'margin:0;min-height:1.5em;font-size:14px;color:#ff9aa2', form);
      err.setAttribute('role', 'alert');
      open.onclick = function () { open.style.display = 'none'; form.style.display = 'grid'; name.focus(); };
      form.onsubmit = function (e) {
        e.preventDefault();
        var device = read('sahurhub.chat.device');
        if (!/^[a-f0-9]{64}$/.test(device || '')) {
          var b = new Uint8Array(32);
          crypto.getRandomValues(b);
          device = Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
          write('sahurhub.chat.device', device);
        }
        err.textContent = ''; go.disabled = true;
        call('/api/login', { name: name.value.trim(), password: pw.value, device: device })
          .then(function (d) { write('sahurhub.chat.session', d.token); write(KEY, null); if (blankTab) check(); else location.reload(); })
          .catch(function (x) { err.textContent = x.message; go.disabled = false; pw.value = ''; });
      };
      // Without styles.css (play.html, about:blank tabs) the font has to be loaded here. On the
      // hub styles.css has it already, or will in a moment: a second copy of the same font is harmless.
      var fontFace = document.querySelector('link[href*="styles.css"]') ? '' :
        '@font-face{font-family:"Archivo Hub";src:url("https://cdn.jsdelivr.net/npm/@fontsource-variable/archivo@5.3.0/files/archivo-latin-standard-normal.woff2") format("woff2");font-weight:100 900;font-stretch:62% 125%;font-style:normal;font-display:swap}';
      var hide = el('style', fontFace + 'html>body{display:none!important}html{background:' + c.bg + '}', '', screen);
      hide.id = 'sh-maintenance-style';
      root.appendChild(screen);
      // A running opsec would carry on (with its sound) behind the screen, so it is closed.
      Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) { f.remove(); });
    }

    function apply(d) {
      state = { on: d.on, owner: d.owner, known: true };
      var shut = d.on && !d.owner;
      write(KEY, shut ? '1' : null);
      if (shut) showScreen();
      else if (screen) {
        if (blankTab) { screen.querySelector('h1').textContent = 'Hub CLP is back'; screen.querySelector('p').textContent = 'Close this tab and open the opsec again from Hub CLP.'; }
        else { location.reload(); return; }
      }
      if (kind === 'site' && document.body) {
        if (d.on && d.owner && !label) {
          label = el('div', 'Maintenance is on: only owners can see Hub CLP', 'position:fixed;left:14px;bottom:14px;z-index:9000;max-width:calc(100vw - 28px);box-sizing:border-box;padding:9px 14px;border-radius:999px;background:#ffd24a;color:#1a1206;font-weight:700;font-size:13px;line-height:1.3;' + FONT + 'pointer-events:none', document.body);
          if (window.innerWidth < 900) label.style.bottom = '104px'; // above the tab bar
        } else if (!(d.on && d.owner) && label) { label.remove(); label = null; }
      }
      window.dispatchEvent(new Event('sahurhub:maintenance'));
    }

    function check() {
      clearTimeout(timer);
      timer = setTimeout(check, EVERY);
      return call('/api/maintenance', auth({ op: 'get' })).then(function (d) {
        if (d && typeof d.on === 'boolean') apply(d);
      }).catch(function () { /* can't reach the server: stay as we are */ });
    }

    window.SahurHubMaintenance = {
      state: function () { return state; },
      check: check,
      look: look, // the screen colours for the visitor's theme (gate.js uses them too)
      // Owners only: the server refuses anyone else.
      set: function (on) { return call('/api/maintenance', auth({ op: 'set', on: !!on })).then(function (d) { apply(d); return d; }); }
    };

    if (read(KEY) === '1') showScreen(); // no flash of the page while we ask the server
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    check();
  }

  guard(BASE, /play\.html$/.test(location.pathname) ? 'game' : 'site');
  window.SahurHubMaintenance.base = BASE;
  window.SahurHubMaintenance.guardSource = guard.toString();
})();
