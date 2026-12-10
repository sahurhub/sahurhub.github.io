/*
  Hub CLP ads (Google AdSense). Only index.html loads this file, so opsecs never get ads.

  OFF while ADSENSE_ID is empty: nothing from Google is loaded, and no cookies are used.

  To switch it on, once the owner has an AdSense account:
    1. In AdSense, open Privacy & messaging and publish the "European regulations" message
       with three buttons (Consent, Do not consent, Manage options). That message IS the
       consent popup: Google wants its own or a certified one in the UK and Europe, and it
       shows it by itself through the script loaded below.
    2. Put the account's id (ca-pub- and 16 digits) in ADSENSE_ID.

  This file also asks for non-personalised ads for everyone, as privacy.html promises, and
  shows "Ad choices" at the bottom of the page, so people can change their answer later.
*/
(function () {
  'use strict';

  var ADSENSE_ID = '';

  if (!/^ca-pub-\d{16}$/.test(ADSENSE_ID)) return;
  if (location.hostname !== 'hubclp.github.io') return; // never on the old address (sahurhub.github.io)
  if (window.top !== window.self) return; // no ads when another page shows Hub CLP in a frame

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

  var script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADSENSE_ID;
  document.head.appendChild(script);
})();
