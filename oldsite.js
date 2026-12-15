/*
  Hub CLP used to be SahurHub. Its main address is now hubclp.79-72-86-205.backname.io
  (our own server; GitHub suspended the hubclp account in December 2026), and the old address,
  sahurhub.github.io, still shows the very same site (the same files are published to both).

  On the OLD address only, this puts a banner at the top of Home with two buttons:
    - "Go to Hub CLP" opens the new address.
    - "Move my stuff" copies what this browser saved on the old address (theme, favourites,
      recently played, Stats, progress in opsecs that don't need an account, settings) to the new
      one. Browsers keep saved things separately for each address, so this can't happen by itself.
      It opens move.html on the new address and hands the things over with postMessage, only to
      that exact address. The chat sign-in is NOT moved: people sign in again on the new address.

  OFF since 2026-12-15: hubclp has a limited number of spots now, and an account with a spot on the
  old address can't use it, so these buttons would only lead to "This link is locked".
  Set ON to true to bring the banner back.

  Testing on this PC: the hub on port 8765 acts as the old address when the URL has ?oldsite,
  and port 8766 (the "hubclp" entry in .claude/launch.json) acts as the new one.
*/
(function () {
  'use strict';

  var ON = false;
  if (!ON) return;

  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var NEW_SITE = LOCAL ? location.protocol + '//' + location.hostname + ':8766' : 'https://hubclp.79-72-86-205.backname.io';
  var isOld = LOCAL ? /[?&]oldsite(?:[&=]|$)/.test(location.search) : location.hostname === 'sahurhub.github.io';
  if (!isOld) return;

  var SIGN_IN = /^sahurhub\.chat\.(session|device)$/; // stays behind: people sign in again

  var slot = document.getElementById('moved-banner');
  if (!slot) return;
  slot.hidden = false;
  slot.innerHTML =
    '<div class="moved-text">' +
      '<b>SahurHub is now Hub CLP</b>' +
      '<p>Same opsecs and the same account, at a new address: <span class="moved-url">hubclp.79-72-86-205.backname.io</span>. ' +
      'Your account, coins and online progress are already there. Things saved in this browser, like your theme, ' +
      'favourites, Stats and offline opsec progress, can be moved with the button.</p>' +
    '</div>' +
    '<div class="moved-actions">' +
      '<a class="btn btn-primary" href="' + NEW_SITE + '/">Go to Hub CLP</a>' +
      '<button class="btn btn-tinted" type="button" id="move-stuff">Move my stuff</button>' +
    '</div>';

  var button = document.getElementById('move-stuff');
  var helper = null;

  function toast(text) {
    if (window.SahurHub && window.SahurHub.toast) window.SahurHub.toast(text);
  }

  function savedHere() {
    var items = {};
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key === null || SIGN_IN.test(key)) continue;
      var value = localStorage.getItem(key);
      if (value !== null) items[key] = value;
    }
    return items;
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== NEW_SITE || !helper || e.source !== helper) return;
    var d = e.data || {};
    if (d.type === 'hubclp-move-ready') {
      var items = {};
      try { items = savedHere(); } catch (err) { /* storage blocked: send nothing */ }
      helper.postMessage({ type: 'hubclp-move-data', items: items }, NEW_SITE);
    } else if (d.type === 'hubclp-move-done') {
      button.textContent = 'Moved';
      button.disabled = true;
    }
  });

  button.addEventListener('click', function () {
    helper = window.open(NEW_SITE + '/move.html', 'hubclp-move');
    if (!helper) toast('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
  });
})();
