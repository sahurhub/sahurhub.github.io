/*
  Hub CLP loading screen (2026-12-13). Covers an opsec while it loads, so starting one shows its
  cover, its name and a loading bar in its own colours instead of a black page.

  Used in two places:
    play.html          calls window.HubLaunch.show(info) after it adds the opsec's frame
    the about:blank    app.js (openInBlank) puts window.HubLaunch.source into that tab, because
    tab                that tab can't load files of its own

  info = { title, category, cover, thumb, c1, c2 }: cover and thumb are full addresses.

  It goes away when the opsec's page has loaded (then the opsec's own loading screen, if it has
  one, takes over), never sooner than 0.7 s so it doesn't flash, and after 15 s at the latest.
  After 4 s a click or key skips it. Everything is inside the one function below, because its
  source is copied into the about:blank tab.
*/
(function () {
  'use strict';

  function launchScreen(info) {
    var d = document;
    if (!info || !d.body) return;
    var frame = d.querySelector('iframe');
    var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var c1 = /^#[0-9a-f]{3,8}$/i.test(info.c1 || '') ? info.c1 : '#5e5ce6';
    var c2 = /^#[0-9a-f]{3,8}$/i.test(info.c2 || '') ? info.c2 : c1;
    var ease = 'cubic-bezier(.22,1,.36,1)';
    // A colour with see-through a (works for #rgb and #rrggbb).
    function tint(hex, a) {
      var h = hex.slice(1);
      if (h.length < 6) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + a + ')';
    }

    var css =
      '.hl{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;overflow:hidden;' +
        'background:#07070b;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
        '-webkit-font-smoothing:antialiased;user-select:none;transition:opacity .55s ' + ease + '}' +
      '.hl-glow{position:absolute;inset:0;background:radial-gradient(70% 60% at 50% 42%,' + tint(c1, 0.4) + ',transparent 70%),' +
        'radial-gradient(50% 50% at 80% 90%,' + tint(c2, 0.25) + ',transparent 70%)}' +
      '.hl-back{position:absolute;inset:-12%;width:124%;height:124%;object-fit:cover;filter:blur(46px) saturate(1.5);opacity:.38}' +
      '.hl-mid{position:relative;display:grid;justify-items:center;gap:22px;width:min(560px,78vw);text-align:center}' +
      '.hl-card{position:relative;width:100%;aspect-ratio:16/9;border-radius:22px;overflow:hidden;' +
        'background:linear-gradient(135deg,' + c1 + ',' + c2 + ');' +
        'box-shadow:0 34px 90px -24px ' + c1 + ',0 0 0 1px rgba(255,255,255,.14) inset,0 18px 40px rgba(0,0,0,.45)}' +
      '.hl-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
      '.hl-card::after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 38%,rgba(255,255,255,.28) 50%,transparent 62%);' +
        'transform:translateX(-120%)}' +
      '.hl-name{font-size:clamp(28px,4.2vw,50px);font-weight:850;letter-spacing:-.025em;line-height:1.05;text-wrap:balance;' +
        'text-shadow:0 4px 30px rgba(0,0,0,.5)}' +
      '.hl-sub{margin-top:-12px;font-size:13px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.62)}' +
      '.hl-bar{position:relative;width:min(340px,64vw);height:5px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden}' +
      '.hl-bar i{position:absolute;inset:0 auto 0 0;width:0;border-radius:inherit;background:linear-gradient(90deg,' + c1 + ',' + c2 + ',#fff)}' +
      '.hl-bar b{position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);transform:translateX(-100%)}' +
      '.hl-skip{position:absolute;bottom:26px;left:0;right:0;text-align:center;font-size:13.5px;color:rgba(255,255,255,.55);opacity:0;transition:opacity .4s}' +
      '.hl-brand{position:absolute;top:22px;left:26px;font-size:15px;font-weight:800;letter-spacing:-.01em;color:rgba(255,255,255,.5)}' +
      '.hl.slow{cursor:pointer}.hl.slow .hl-skip{opacity:1}' +
      '.hl.go .hl-bar i{width:100%!important;transition:width .25s ease-out}' +
      '.hl.out{opacity:0;pointer-events:none}' +
      (calm ? '.hl-bar i{width:60%}' :
        '.hl-card{animation:hl-in .8s ' + ease + ' both,hl-float 5s ease-in-out .8s infinite alternate}' +
        '.hl-card::after{animation:hl-shine 2.6s ease-in-out .5s infinite}' +
        '.hl-back{animation:hl-drift 14s ease-in-out infinite alternate}' +
        '.hl-name{animation:hl-up .7s ' + ease + ' .12s both}' +
        '.hl-sub{animation:hl-up .7s ' + ease + ' .2s both}' +
        '.hl-bar{animation:hl-up .7s ' + ease + ' .28s both}' +
        '.hl-bar i{animation:hl-fill 9s cubic-bezier(.08,.75,.2,1) .3s forwards}' +
        '.hl-bar b{animation:hl-sweep 1.4s ease-in-out infinite}' +
        '.hl.out .hl-mid{transform:scale(1.06);filter:blur(6px);transition:transform .55s ' + ease + ',filter .55s}' +
        '@keyframes hl-in{from{opacity:0;transform:scale(.86) translateY(26px)}}' +
        '@keyframes hl-float{to{transform:translateY(-8px)}}' +
        '@keyframes hl-shine{0%{transform:translateX(-120%)}55%,100%{transform:translateX(120%)}}' +
        '@keyframes hl-drift{to{transform:scale(1.12) translate(2%,-2%)}}' +
        '@keyframes hl-up{from{opacity:0;transform:translateY(14px)}}' +
        '@keyframes hl-fill{to{width:88%}}' +
        '@keyframes hl-sweep{to{transform:translateX(100%)}}');

    var style = d.createElement('style');
    style.textContent = css;
    (d.head || d.body).appendChild(style);

    function el(tag, cls, parent) {
      var n = d.createElement(tag);
      if (cls) n.className = cls;
      if (parent) parent.appendChild(n);
      return n;
    }
    function pic(cls, parent, sharp) {
      if (!info.thumb && !info.cover) return null;
      var img = el('img', cls, parent);
      img.alt = '';
      img.draggable = false;
      // A missing small copy falls back to the cover.
      img.onerror = function () {
        img.onerror = null;
        if (info.cover && img.src !== info.cover) img.src = info.cover; else img.remove();
      };
      img.src = info.thumb || info.cover;
      // The small copy shows at once; the sharp cover takes over when it is ready.
      if (sharp && info.cover && info.thumb) {
        var big = new Image();
        big.onload = function () { img.src = info.cover; };
        big.src = info.cover;
      }
      return img;
    }

    var root = el('div', 'hl');
    root.setAttribute('role', 'status');
    root.setAttribute('aria-label', 'Loading ' + (info.title || ''));
    el('div', 'hl-glow', root);
    pic('hl-back', root, false);
    el('div', 'hl-brand', root).textContent = 'Hub CLP';
    var mid = el('div', 'hl-mid', root);
    var card = el('div', 'hl-card', mid);
    pic('', card, true);
    el('div', 'hl-name', mid).textContent = info.title || '';
    el('div', 'hl-sub', mid).textContent = 'Loading' + (info.category ? ' · ' + info.category : '');
    var bar = el('div', 'hl-bar', mid);
    el('i', '', bar);
    el('b', '', bar);
    el('div', 'hl-skip', root).textContent = 'Taking a while? Click to skip';
    d.body.appendChild(root);

    var shownAt = Date.now();
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      var wait = Math.max(0, 700 - (Date.now() - shownAt));
      setTimeout(function () {
        root.classList.add('go');
        setTimeout(function () {
          root.classList.add('out');
          setTimeout(function () {
            root.remove();
            style.remove();
            try { if (frame) frame.focus(); } catch (e) { /* ignore */ }
          }, 600);
        }, calm ? 0 : 220);
      }, wait);
    }
    if (frame) frame.addEventListener('load', finish);
    else finish();
    setTimeout(function () {
      if (done) return;
      root.classList.add('slow');
      root.addEventListener('click', finish);
      d.addEventListener('keydown', function skip() { d.removeEventListener('keydown', skip); finish(); });
    }, 4000);
    setTimeout(finish, 15000);
  }

  window.HubLaunch = { show: launchScreen, source: launchScreen.toString() };
})();
