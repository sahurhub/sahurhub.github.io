/*
  SahurHub maintenance mode (added 2026-12-03).

  An owner switches it on in SahurHub's Settings (the gear). The SahurHub Chat server keeps
  the switch and decides who is an owner, so it can't be faked from the page. While it is on,
  everyone else sees "SahurHub is in maintenance", and the server also refuses them in chat,
  Browse and the online opsecs.

  This file runs on the hub and play.html, and app.js also puts it in the about:blank opsec
  tabs (so guard() is one self-contained function, like the pinger in presence.js).

  If the chat server can't be reached, SahurHub stays as it last was on this device: open for
  anyone who hasn't seen maintenance mode, closed for anyone who has.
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

    function showScreen() {
      if (screen) return;
      var font = 'font-family:"Inter Variable",-apple-system,"Segoe UI",system-ui,sans-serif;';
      // Sits beside <body>, which is hidden, so nothing on the page can be seen or used.
      screen = el('div', '', 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;overflow:auto;padding:24px;box-sizing:border-box;background:#0d0b1f;color:#f2f1fa;text-align:center;' + font);
      screen.id = 'sh-maintenance';
      var box = el('div', '', 'max-width:430px;width:100%', screen);
      el('h1', 'SahurHub is in maintenance', 'font-size:32px;line-height:1.15;letter-spacing:-.02em;margin:0 0 12px;font-weight:800', box);
      el('p', blankTab ? 'We’re working on something. You can close this tab and check SahurHub again soon.' : 'We’re working on something. Check back soon: this page opens by itself when we’re done.',
        'font-size:17px;line-height:1.55;color:#b9b6d0;margin:0 0 30px', box);
      var open = el('button', 'Owner sign in', 'background:none;border:0;padding:10px;color:#b9b6d0;font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px;cursor:pointer', box);
      open.type = 'button';
      var form = el('form', '', 'display:none;gap:10px;text-align:left;margin-top:4px', box);
      var field = 'display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:#1b1836;color:#fff;font:inherit;font-size:16px';
      var l1 = el('label', 'Username', 'font-size:14px', form);
      var name = el('input', '', field, l1); name.autocomplete = 'username'; name.required = true; name.maxLength = 20;
      var l2 = el('label', 'Password', 'font-size:14px', form);
      var pw = el('input', '', field, l2); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.required = true; pw.maxLength = 100;
      var go = el('button', 'Sign in', 'padding:13px;border:0;border-radius:12px;background:#e5303d;color:#fff;font:inherit;font-size:16px;font-weight:700;cursor:pointer', form);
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
      var hide = el('style', 'html>body{display:none!important}html{background:#0d0b1f}', '', screen);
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
        if (blankTab) { screen.querySelector('h1').textContent = 'SahurHub is back'; screen.querySelector('p').textContent = 'Close this tab and open the opsec again from SahurHub.'; }
        else { location.reload(); return; }
      }
      if (kind === 'site' && document.body) {
        if (d.on && d.owner && !label) {
          label = el('div', 'Maintenance is on: only owners can see SahurHub', 'position:fixed;left:14px;bottom:14px;z-index:9000;max-width:calc(100vw - 28px);box-sizing:border-box;padding:9px 14px;border-radius:999px;background:#ffd24a;color:#1a1206;font:700 13px/1.3 "Inter Variable",system-ui,sans-serif;pointer-events:none', document.body);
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
