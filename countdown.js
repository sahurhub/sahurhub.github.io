/*
  Hub CLP "Next up" countdown
  Shows what is next at school (or what is on now) and counts down live,
  using this device's own clock. No server needed.
*/
(function () {
  'use strict';

  // ===========================================================================
  // SCHOOL DAY TIMES: edit this list to change the schedule.
  // Use 24-hour "HH:MM" times. Any gap between two periods counts as
  // "Passing time". Names containing "Break", "Lunch" or "Tutor" get their
  // own color; everything else is treated as a lesson.
  // ===========================================================================
  var SCHOOL_DAY = [
    { name: 'Tutor time', start: '08:45', end: '09:00' },
    { name: 'Lesson 1',   start: '09:05', end: '10:05' },
    { name: 'Lesson 2',   start: '10:10', end: '11:10' },
    { name: 'Break',      start: '11:10', end: '11:30' },
    { name: 'Lesson 3',   start: '11:30', end: '12:30' },
    { name: 'Lesson 4',   start: '12:35', end: '13:35' },
    { name: 'Lunch',      start: '13:35', end: '14:15' },
    { name: 'Lesson 5',   start: '14:15', end: '15:15' }
  ];

  // Which days have school: 1 = Monday ... 5 = Friday (0 = Sunday, 6 = Saturday).
  var SCHOOL_DAYS = [1, 2, 3, 4, 5];
  // ===========================================================================

  function toMinutes(text) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }

  function typeOf(name) {
    if (/break/i.test(name)) return 'break';
    if (/lunch/i.test(name)) return 'lunch';
    if (/tutor/i.test(name)) return 'tutor';
    return 'lesson';
  }

  var PERIODS = SCHOOL_DAY
    .map(function (p) {
      var start = toMinutes(p.start);
      var end = toMinutes(p.end);
      if (start === null || end === null || end <= start) {
        console.warn('Hub CLP countdown: skipped a period with bad times:', p);
        return null;
      }
      return { name: String(p.name), start: start, end: end, startText: p.start.trim(), endText: p.end.trim(), type: typeOf(p.name) };
    })
    .filter(Boolean)
    .sort(function (a, b) { return a.start - b.start; });
  PERIODS.forEach(function (p, i) { p.index = i; });

  // ---------------------------------------------------------------------------
  // Working out where we are in the day (pure functions: they only read "now")
  // ---------------------------------------------------------------------------

  // A Date on the same calendar day as `day`, at `minutes` after midnight (local time).
  function at(day, minutes) {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0);
  }

  function isSchoolDay(day) {
    return PERIODS.length > 0 && SCHOOL_DAYS.indexOf(day.getDay()) !== -1;
  }

  // First period start on the next school day after `now`'s date.
  function nextSchoolDayStart(now) {
    for (var i = 1; i <= 14; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      if (isSchoolDay(d)) return at(d, PERIODS[0].start);
    }
    return null;
  }

  // kind: 'in' (a period is on now), 'passing' (gap between periods),
  //       'before' (school day, before the first period), 'out' (after school or no school today)
  function getStatus(now) {
    now = now || new Date();
    if (isSchoolDay(now)) {
      var i;
      for (i = 0; i < PERIODS.length; i++) {
        var s = at(now, PERIODS[i].start);
        var e = at(now, PERIODS[i].end);
        if (now >= s && now < e) {
          return { kind: 'in', period: PERIODS[i], start: s, end: e, left: e - now, total: e - s, day: now };
        }
      }
      var firstStart = at(now, PERIODS[0].start);
      if (now < firstStart) {
        return { kind: 'before', next: PERIODS[0], nextStart: firstStart, until: firstStart - now, day: now };
      }
      for (i = 1; i < PERIODS.length; i++) {
        var ns = at(now, PERIODS[i].start);
        if (ns > now) {
          var gapStart = at(now, PERIODS[i - 1].end);
          return { kind: 'passing', next: PERIODS[i], nextStart: ns, until: ns - now, gapStart: gapStart, total: ns - gapStart, day: now };
        }
      }
    }
    var back = nextSchoolDayStart(now);
    return { kind: 'out', next: PERIODS[0] || null, nextStart: back, until: back ? back - now : null, day: back };
  }

  // ---------------------------------------------------------------------------
  // Formatting
  // ---------------------------------------------------------------------------

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // "12:34" under an hour, "1h 05m" under a day, "2d 16h" after that.
  function until(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    if (s < 3600) return Math.floor(s / 60) + ':' + pad(s % 60);
    var m = Math.floor(s / 60);
    if (s < 86400) return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
    return Math.floor(s / 86400) + 'd ' + Math.floor((s % 86400) / 3600) + 'h';
  }

  // "23 minutes left", or "45 seconds left" in the last minute.
  function left(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    if (s < 60) return s + (s === 1 ? ' second' : ' seconds') + ' left';
    var m = Math.ceil(s / 60);
    return m + (m === 1 ? ' minute' : ' minutes') + ' left';
  }

  // Big clock in the panel: "4:09", "1:05:09" or "2d 16:45:09".
  function clock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (d > 0) return d + 'd ' + h + ':' + pad(m) + ':' + pad(sec);
    if (h > 0) return h + ':' + pad(m) + ':' + pad(sec);
    return m + ':' + pad(sec);
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function dayName(d, now) {
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (sameDay(d, now)) return 'today';
    if (sameDay(d, tomorrow)) return 'tomorrow';
    return d.toLocaleDateString(undefined, { weekday: 'long' });
  }

  // "23m left", or "45s left" in the last minute (phones have less room).
  function shortLeft(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return s < 60 ? s + 's left' : Math.ceil(s / 60) + 'm left';
  }

  // Short text for the pill (and Desktop Mode's menu bar). `short` is an even
  // shorter version for small phone screens.
  function describe(st, now) {
    now = now || new Date();
    if (st.kind === 'in') {
      return { type: st.period.type, label: st.period.name + ',', time: left(st.left), progress: 1 - st.left / st.total,
        short: { label: st.period.name + ',', time: shortLeft(st.left) } };
    }
    if (st.kind === 'passing') {
      return { type: 'passing', label: st.next.name, time: 'in ' + until(st.until), progress: 1 - st.until / st.total };
    }
    if (st.kind === 'before') {
      return { type: st.next.type, label: st.next.name, time: 'in ' + until(st.until), progress: null };
    }
    if (st.until === null) return { type: 'out', label: 'School’s out,', time: 'no school days set', progress: null, short: { label: 'No school', time: 'days set' } };
    return { type: 'out', label: 'School’s out,', time: 'back in ' + until(st.until), progress: null, short: { label: 'Back in', time: until(st.until) } };
  }

  // The day's list with gaps, marked past / current / next.
  function scheduleRows(st, now) {
    now = now || new Date();
    var day = st.kind === 'out' ? st.day : now;
    var listingToday = day && sameDay(day, now);
    var nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    var rows = [];
    PERIODS.forEach(function (p, i) {
      if (i > 0 && p.start > PERIODS[i - 1].end) {
        var gap = { gap: true, from: PERIODS[i - 1].end, to: p.start, minutes: p.start - PERIODS[i - 1].end, state: '' };
        if (st.kind === 'passing' && st.next === p) gap.state = 'current';
        else if (listingToday && st.kind !== 'before' && nowMin >= p.start) gap.state = 'past';
        rows.push(gap);
      }
      var row = { gap: false, period: p, state: '' };
      if (st.kind === 'in' && st.period === p) row.state = 'current';
      else if ((st.kind === 'passing' || st.kind === 'before') && st.next === p) row.state = 'next';
      else if (st.kind === 'out' && i === 0) row.state = 'next';
      else if (listingToday && st.kind !== 'out' && nowMin >= p.end) row.state = 'past';
      else if (listingToday && st.kind === 'out') row.state = 'past';
      rows.push(row);
    });
    return { day: day, rows: rows, listingToday: listingToday };
  }

  // ---------------------------------------------------------------------------
  // The School card (index.html #school): what is on now with a clock, the whole day as a row
  // of blocks (point at one to see its times), and the full list when it is opened.
  // ---------------------------------------------------------------------------

  var pill = document.getElementById('nextup');      // the card's button
  var card = document.getElementById('school');
  var dayBar = document.getElementById('sc-day');
  var panel = document.getElementById('nextup-panel'); // the full list
  var subscribers = [];
  var panelKey = '';
  var timer = 0;
  var peek = null; // the block of the day the mouse is over
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function minutesText(min) { return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

  // What the card says: small line, name, clock, the word under the clock, bottom line.
  function cardText(st, now) {
    if (st.kind === 'in') {
      var after = PERIODS[st.period.index + 1];
      return { type: st.period.type, kicker: 'Now', title: st.period.name, clock: clock(st.left), note: 'left',
        foot: after ? 'Then ' + after.name.toLowerCase() + ' at ' + after.startText : 'Then home at ' + st.period.endText };
    }
    if (st.kind === 'passing') {
      return { type: 'passing', kicker: 'Next up', title: st.next.name, clock: clock(st.until), note: 'to go', foot: 'Starts at ' + st.next.startText };
    }
    if (st.kind === 'before') {
      return { type: st.next.type, kicker: 'Before school', title: st.next.name, clock: clock(st.until), note: 'to go', foot: 'Starts at ' + st.next.startText };
    }
    if (st.until === null) return { type: 'out', kicker: 'School’s out', title: 'No school', clock: '', note: '', foot: 'No school days are set' };
    return { type: 'out', kicker: 'School’s out', title: 'Back ' + dayName(st.day, now), clock: st.until < 86400000 ? clock(st.until) : until(st.until), note: 'to go',
      foot: 'Starts at ' + st.next.startText };
  }

  var parts = null;
  function renderCard(st, now) {
    if (!pill || !card) return;
    if (!parts) {
      parts = {};
      ['kicker', 'title', 'clock', 'note', 'foot'].forEach(function (k) { parts[k] = card.querySelector('.sc-' + k); });
      if (dayBar) {
        dayBar.innerHTML = PERIODS.map(function (p, i) {
          var gap = i ? p.start - PERIODS[i - 1].end : 0;
          return '<i class="sc-block" data-type="' + p.type + '" style="flex-grow:' + (p.end - p.start) + (gap > 0 ? ';margin-left:' + (3 + gap) + 'px' : '') + '"><b></b></i>';
        }).join('');
        parts.blocks = Array.prototype.slice.call(dayBar.children);
      }
    }
    var c = cardText(st, now);
    var shown = c;
    if (peek !== null && PERIODS[peek]) {
      var p = PERIODS[peek];
      var here = st.kind === 'in' && st.period === p;
      shown = { type: p.type, kicker: here ? 'Now' : (st.kind === 'out' && st.day ? dayName(st.day, now) : 'Today').replace(/^./, function (x) { return x.toUpperCase(); }),
        title: p.name, clock: p.startText, note: 'to ' + p.endText, foot: (p.end - p.start) + ' minutes long' };
    }
    ['kicker', 'title', 'clock', 'note', 'foot'].forEach(function (k) { setText(parts[k], shown[k]); });
    if (card.getAttribute('data-type') !== shown.type) card.setAttribute('data-type', shown.type);
    if (card.getAttribute('data-kind') !== st.kind) card.setAttribute('data-kind', st.kind);
    card.classList.toggle('is-peek', peek !== null);
    if (parts.blocks) {
      var min = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
      parts.blocks.forEach(function (b, i) {
        var p = PERIODS[i];
        var done = st.kind === 'out' ? 0 : Math.min(1, Math.max(0, (min - p.start) / (p.end - p.start)));
        b.firstChild.style.transform = 'scaleX(' + done.toFixed(4) + ')';
        b.classList.toggle('is-now', st.kind === 'in' && st.period === p);
        b.classList.toggle('is-peek', peek === i);
      });
    }
    var spoken = (c.kicker + ': ' + c.title + ', ' + c.clock + ' ' + c.note + '. ' + c.foot + '. Show the whole day');
    if (pill.getAttribute('aria-label') !== spoken) pill.setAttribute('aria-label', spoken);
  }

  function renderPanel(st, now) {
    if (!panel || panel.hidden) return;
    var key = st.kind + '|' + (st.period ? st.period.index : st.next ? st.next.index : '') + '|' + (st.day ? st.day.toDateString() : '') + '|' + now.toDateString();
    if (key === panelKey) return;
    panelKey = key;
    var sched = scheduleRows(st, now);
    var dayTitle = sched.day
      ? (sched.listingToday ? 'Today, ' : (dayName(sched.day, now) === 'tomorrow' ? 'Tomorrow, ' : '')) +
        sched.day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
      : '';
    panel.innerHTML =
      (dayTitle ? '<div class="nu-day">' + esc(dayTitle) + '</div>' : '') +
      '<ol class="nu-list" data-glide=".nu-row">' + sched.rows.map(function (r) {
        if (r.gap) return '<li class="nu-gap' + (r.state ? ' is-' + r.state : '') + '">' + r.minutes + ' min to get there</li>';
        var tag = r.state === 'current' ? '<span class="nu-row-tag">Now</span>' : r.state === 'next' ? '<span class="nu-row-tag nu-row-tag-next">Next</span>' : '';
        return '<li class="nu-row' + (r.state ? ' is-' + r.state : '') + '" data-type="' + r.period.type + '">' +
          '<span class="nu-row-dot"></span>' +
          '<span class="nu-row-name">' + esc(r.period.name) + '</span>' + tag +
          '<span class="nu-row-time">' + esc(r.period.startText) + ' to ' + esc(r.period.endText) + '</span>' +
        '</li>';
      }).join('') + '</ol>';
  }

  function tick() {
    clearTimeout(timer);
    var now = new Date();
    var st = getStatus(now);
    renderCard(st, now);
    renderPanel(st, now);
    subscribers.forEach(function (fn) { try { fn(st, describe(st, now)); } catch (e) { /* ignore */ } });
    // Wake up just after the next whole second
    timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 15);
  }

  // The list opens inside the card, so everything under it (an ad, the people playing) moves
  // down instead of being covered.
  function openPanel() {
    if (!panel || !panel.hidden) return;
    panel.hidden = false;
    panelKey = '';
    pill.setAttribute('aria-expanded', 'true');
    card.classList.add('is-open');
    tick();
    if (reduceMotion.matches) return;
    var h = panel.offsetHeight;
    panel.animate([{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    Array.prototype.forEach.call(panel.querySelectorAll('.nu-day, .nu-list > li'), function (node, i) {
      node.animate(
        [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, delay: 40 + Math.min(i, 16) * 18, easing: 'cubic-bezier(.2, .9, .25, 1)', fill: 'backwards' }
      );
    });
  }

  function closePanel() {
    if (!panel || panel.hidden) return;
    pill.setAttribute('aria-expanded', 'false');
    card.classList.remove('is-open');
    if (reduceMotion.matches) { panel.hidden = true; return; }
    panel.animate([{ height: panel.offsetHeight + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 240, easing: 'ease-in-out' })
      .onfinish = function () { if (pill.getAttribute('aria-expanded') === 'false') panel.hidden = true; };
  }

  if (pill && panel) {
    pill.addEventListener('click', function () {
      if (pill.getAttribute('aria-expanded') === 'true') closePanel(); else openPanel();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden && card.contains(document.activeElement)) { closePanel(); pill.focus({ preventScroll: true }); }
    });
  }
  if (dayBar) {
    // Point at (or slide a finger along) the day to see the times of each block. After a tap they
    // stay for a moment.
    var peekTimer = 0;
    var unpeek = function () { if (peek !== null) { peek = null; tick(); } };
    var look = function (e) {
      clearTimeout(peekTimer);
      var best = null;
      var near = Infinity;
      Array.prototype.forEach.call(dayBar.children, function (b, i) {
        var r = b.getBoundingClientRect();
        var d = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
        if (d < near) { near = d; best = i; }
      });
      if (best !== peek) { peek = best; tick(); }
    };
    dayBar.addEventListener('pointermove', look);
    dayBar.addEventListener('pointerdown', look);
    ['pointerleave', 'pointercancel'].forEach(function (type) {
      dayBar.addEventListener(type, function (e) {
        clearTimeout(peekTimer);
        if (e.pointerType === 'mouse') unpeek(); else peekTimer = setTimeout(unpeek, 2500);
      });
    });
    dayBar.addEventListener('click', function (e) { if (e.detail && matchMedia('(hover: hover)').matches) pill.click(); });
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  tick();

  // Used by app.js
  window.SahurHubCountdown = {
    getStatus: getStatus,
    describe: describe,
    scheduleRows: scheduleRows,
    minutesText: minutesText,
    closePanel: closePanel,
    subscribe: function (fn) {
      subscribers.push(fn);
      tick();
      return function () { subscribers = subscribers.filter(function (x) { return x !== fn; }); };
    }
  };
})();
