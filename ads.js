/*
  Hub CLP ads (Google AdSense). Only index.html loads this file, so opsecs never get ads.

  OFF while ADSENSE_ID is empty: nothing from Google is loaded, no cookies are used, and the
  ad spaces on the page (.ad-slot in index.html) stay hidden and take up no room.

  To switch it on, once the owner has an AdSense account:
    1. In AdSense, open Privacy & messaging and publish the "European regulations" message
       with three buttons (Consent, Do not consent, Manage options). That message IS the
       consent popup: Google wants its own or a certified one in the UK and Europe, and it
       shows it by itself through the script loaded below.
    2. Put the account's id (ca-pub- and 16 digits) in ADSENSE_ID.
    3. In AdSense, make two display ad units with a fixed size (a wide one and a box) and put
       their numbers in UNITS. A space without a number stays hidden.

  This file also asks for non-personalised ads for everyone, as privacy.html promises, and
  shows "Ad choices" at the bottom of the page, so people can change their answer later.

  To see where the ads will go, open the page on your own computer with ?ads at the end of the
  address: grey boxes of the right size show in every space.
*/
(function () {
  'use strict';

  var ADSENSE_ID = '';
  var UNITS = { wide: '', box: '' };

  // "box" is always 300x250. "wide" is the biggest of these that fits when the page opens.
  var WIDE = [[970, 90], [728, 90], [468, 60], [320, 100]];

  var preview = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]ads\b/.test(location.search);
  if (!preview) {
    if (!/^ca-pub-\d{16}$/.test(ADSENSE_ID)) return;
    if (location.hostname !== 'hubclp.github.io') return; // never on the old address (sahurhub.github.io)
    if (window.top !== window.self) return; // no ads when another page shows Hub CLP in a frame
  }

  function fillSpaces(put) {
    document.querySelectorAll('.ad-slot').forEach(function (slot) {
      if (slot.getAttribute('data-filled')) return; // fill() can run again for new spaces
      var kind = slot.getAttribute('data-ad');
      if (!preview && !UNITS[kind]) return;
      if (slot.classList.contains('ad-stick') && window.innerWidth < 1000) return; // one box is enough on phones
      slot.hidden = false;
      slot.setAttribute('data-filled', '1');
      var room = slot.clientWidth;
      var size = kind === 'box' ? [300, 250] : WIDE.filter(function (s) { return s[0] <= room; })[0] || WIDE[WIDE.length - 1];
      slot.innerHTML = '<small>Advertisement</small><div style="width:' + size[0] + 'px;height:' + size[1] + 'px"></div>';
      put(slot.lastChild, kind, size);
    });
  }

  // SahurHubAds.fill() fills spaces added later, like the one on the link limits screen (gate.js).
  if (preview) {
    var demo = function (box, kind, size) { box.className = 'ad-demo'; box.textContent = size[0] + ' x ' + size[1]; };
    fillSpaces(demo);
    window.SahurHubAds = { fill: function () { fillSpaces(demo); } };
    return;
  }

  // Non-personalised ads only. This has to be set before any ad is asked for.
  var ads = window.adsbygoogle = window.adsbygoogle || [];
  ads.requestNonPersonalizedAds = 1;

  // "Ad choices" appears when Google's message is ready and the visitor is somewhere that
  // needs it (the UK, the EEA or Switzerland). Pressing it opens the message again.
  var fc = window.googlefc = window.googlefc || {};
  fc.callbackQueue = fc.callbackQueue || [];
  fc.callbackQueue.push({
    CONSENT_API_READY: function () {
      if (typeof window.__tcfapi !== 'function') return;
      window.__tcfapi('addEventListener', 0, function (data, ok) {
        var link = document.getElementById('ad-choices');
        if (link && ok && data) link.hidden = !data.gdprApplies;
      });
    }
  });
  var button = document.querySelector('#ad-choices button');
  if (button) {
    button.addEventListener('click', function () {
      window.googlefc.callbackQueue.push(function () { window.googlefc.showRevocationMessage(); });
    });
  }

  var real = function (box, kind, size) {
    var ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.cssText = 'display:inline-block;width:' + size[0] + 'px;height:' + size[1] + 'px';
    ins.setAttribute('data-ad-client', ADSENSE_ID);
    ins.setAttribute('data-ad-slot', UNITS[kind]);
    box.appendChild(ins);
    ads.push({});
  };
  fillSpaces(real);
  window.SahurHubAds = { fill: function () { fillSpaces(real); } };

  var script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADSENSE_ID;
  document.head.appendChild(script);
})();
