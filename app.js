/*
  Hub CLP app script.
  To add or change games, edit games.js. You should not need to touch this file.

  Liquid glass effect: @ybouane/liquidglass (MIT), https://liquid-glass.ybouane.com/
*/
(function () {
  'use strict';

  var LIQUID_GLASS_URL = 'https://cdn.jsdelivr.net/npm/@ybouane/liquidglass@1.0.3/dist/index.js';
  var KEYS = {
    theme: 'sahurhub.theme', favorites: 'sahurhub.favorites', recent: 'sahurhub.recent',
    openMode: 'sahurhub.openMode', glass: 'sahurhub.glass', snow: 'sahurhub.snow'
  };
  // Settings (the gear button). The Auto, Light and Dark themes were removed on 2026-11-28 (the user
  // asked); a saved auto/light/dark choice now falls back to DEFAULT_THEME.
  // DEFAULT_THEME is used until the visitor picks one (keep in step with the head script in index.html).
  var DEFAULT_THEME = 'christmas';
  // Cinema (2026-12-12): the page takes the colour of the opsec you are looking at (setAmbient).
  // Christmas, Saturn and Neo Tokyo are text-art scenes drawn by scenes.js / saturn.js.
  // Aurora, Synthwave, Deep Sea and Fireflies (2026-12-13) are painted scenes from worlds.js.
  var THEMES = [
    { id: 'cinema', label: 'Cinema' },
    { id: 'christmas', label: 'Christmas' },
    { id: 'dots', label: 'Dots' },
    { id: 'saturn', label: 'Saturn' },
    { id: 'tokyo', label: 'Neo Tokyo' },
    { id: 'aurora', label: 'Aurora' },
    { id: 'synthwave', label: 'Synthwave' },
    { id: 'deepsea', label: 'Deep Sea' },
    { id: 'fireflies', label: 'Fireflies' }
  ];
  // Christmas snow amount (Settings > Theme, when Christmas is picked).
  var SNOW_LEVELS = [
    { id: 'off', label: 'Off', mult: 0 },
    { id: 'light', label: 'Light', mult: 0.5 },
    { id: 'medium', label: 'Medium', mult: 1 },
    { id: 'heavy', label: 'Heavy', mult: 1.9 },
    { id: 'blizzard', label: 'Blizzard', mult: 3.2 }
  ];
  function snowLevelFrom(saved) {
    if (saved === 'off') return 'off';
    return SNOW_LEVELS.some(function (l) { return l.id === saved; }) ? saved : 'medium'; // older "on" = medium
  }
  var GLASS_MODES = [
    { id: 'simple', label: 'Simple', desc: 'See-through and fast. Best for slower devices.' },
    { id: 'liquid', label: 'Liquid glass', desc: 'Bends the page like real glass. Needs a faster device.' }
  ];
  // Where Play opens a game. Each visitor picks one in a game's details (remembered).
  var OPEN_MODES = [
    { id: 'blank', label: 'about:blank' },
    { id: 'site', label: 'Hub CLP' },
    { id: 'tab', label: 'New tab' }
  ];
  var MAX_RECENT = 12;
  var SPRING = 'cubic-bezier(.34, 1.56, .64, 1)';
  var EASE_OUT = 'cubic-bezier(.22, 1, .36, 1)';
  var EASE_SOFT = 'cubic-bezier(.2, .9, .25, 1)';
  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  function $(id) { return document.getElementById(id); }
  function reduceMotion() { return motionQuery.matches; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 200); };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normalize(value) {
    // Lowercase and strip accents, so "e" also finds "é".
    return String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  }

  var storage = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    },
    getRaw: function (key) {
      try { return localStorage.getItem(key); } catch (e) { return null; }
    },
    setRaw: function (key, value) {
      try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
    },
    remove: function (key) {
      try { localStorage.removeItem(key); } catch (e) { /* private mode */ }
    }
  };

  // ---------------------------------------------------------------------------
  // Motion: one shared animation loop and a small spring
  // ---------------------------------------------------------------------------

  var tickers = [];
  var tickFrame = 0;
  var tickLast = 0;

  // fn(dt) runs every frame until it returns false.
  function startTick(fn) {
    if (tickers.indexOf(fn) === -1) tickers.push(fn);
    if (!tickFrame) {
      tickLast = performance.now();
      tickFrame = requestAnimationFrame(runTick);
    }
  }
  function runTick(now) {
    var dt = clamp((now - tickLast) / 1000, 0.001, 0.05);
    tickLast = now;
    tickers = tickers.filter(function (fn) { return fn(dt) !== false; });
    tickFrame = tickers.length ? requestAnimationFrame(runTick) : 0;
  }

  function Spring(value, stiffness, damping) {
    this.x = value;
    this.t = value;
    this.v = 0;
    this.k = stiffness;
    this.c = damping;
  }
  // Moves toward the target; returns false once it has settled.
  Spring.prototype.step = function (dt, eps) {
    var n = Math.max(1, Math.ceil(dt / 0.006));
    var h = dt / n;
    for (var i = 0; i < n; i++) {
      var a = -this.k * (this.x - this.t) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x - this.t) < eps && Math.abs(this.v) < eps * 30) {
      this.x = this.t;
      this.v = 0;
      return false;
    }
    return true;
  };
  Spring.prototype.snap = function (x) { this.x = this.t = x; this.v = 0; };

  // ---------------------------------------------------------------------------
  // Icons (drawn for Hub CLP)
  // ---------------------------------------------------------------------------

  var UI_ICONS = {
    house: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.8 9.4v9.6c0 .6.4 1 1 1H10v-5.5h4V20h3.2c.6 0 1-.4 1-1V9.4"/>',
    heart: '<path d="M12 20s-7.6-4.6-7.6-10.3A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.6 2.5C19.6 15.4 12 20 12 20Z"/>',
    clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/>',
    bag: '<path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
    search: '<circle cx="10.6" cy="10.6" r="6.4"/><path d="m15.4 15.4 4.9 4.9"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.1M12 19.3v2.1M4.7 4.7l1.5 1.5M17.8 17.8l1.5 1.5M2.6 12h2.1M19.3 12h2.1M4.7 19.3l1.5-1.5M17.8 6.2l1.5-1.5"/>',
    moon: '<path d="M19.6 14.6A8 8 0 0 1 9.4 4.4a8 8 0 1 0 10.2 10.2Z"/>',
    stats: '<path d="M5.5 19.5v-6.5" stroke-width="2.6"/><path d="M12 19.5V5" stroke-width="2.6"/><path d="M18.5 19.5v-9.5" stroke-width="2.6"/>',
    gear: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 3.2l1.4.2.5 2.1 1.6.7 1.9-1.1 1.9 1.9-1.1 1.9.7 1.6 2.1.5.2 1.4-.2 1.4-2.1.5-.7 1.6 1.1 1.9-1.9 1.9-1.9-1.1-1.6.7-.5 2.1-1.4.2-1.4-.2-.5-2.1-1.6-.7-1.9 1.1-1.9-1.9 1.1-1.9-.7-1.6-2.1-.5L3.2 12l.2-1.4 2.1-.5.7-1.6-1.1-1.9 1.9-1.9 1.9 1.1 1.6-.7.5-2.1ZM12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4Z"/>',
    play: '<path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.3-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6Z" fill="currentColor" stroke="none"/>',
    chevron: '<path d="m9 5.5 6.5 6.5L9 18.5"/>',
    flame: '<path d="M12.6 2.2c.6 3.4 5.9 5.6 5.9 11.1a6.5 6.5 0 0 1-13 .2c0-2.4 1.2-4.2 2.7-5.6.2 1.500.8 2.500 1.800 2.900-.3-3.300.6-6.300 2.600-8.600Z" fill="currentColor" stroke="none"/>',
    // Leaderboards button: a cup with two handles on a small stand.
    trophy: '<path d="M7.2 4h9.6v5.2a4.8 4.8 0 0 1-9.6 0Z"/><path d="M7.2 6h-2a1.6 1.6 0 0 0-1.6 1.6c0 2.3 1.8 4 4.2 4M16.8 6h2a1.6 1.6 0 0 1 1.6 1.6c0 2.3-1.8 4-4.2 4"/><path d="M12 14v3M8.4 20.4h7.2M9.7 20.4c.2-2 1-3.4 2.3-3.4s2.1 1.4 2.3 3.4"/>',
    chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5Z"/><path d="M8.2 9.4h7.6M8.2 12.6h4.6"/>',
    globe: '<circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8M12 3.4c2.4 2.4 3.6 5.3 3.6 8.6s-1.2 6.2-3.6 8.6c-2.4-2.4-3.6-5.3-3.6-8.6S9.6 5.8 12 3.4Z"/>',
    controller: '<path d="M7.5 7.5h9a4.6 4.6 0 0 1 4.5 5.6l-.7 3.4a2.4 2.4 0 0 1-4.1 1.1L14.4 15.7H9.6l-1.8 1.9a2.4 2.4 0 0 1-4.1-1.1L3 13.1a4.6 4.6 0 0 1 4.5-5.6Z"/><path d="M8 10.4v3.2M6.4 12h3.2"/>'
  };

  function uiIcon(name, filled) {
    return '<svg class="ico' + (filled ? ' filled' : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (UI_ICONS[name] || '') + '</svg>';
  }

  var GLYPHS = {
    rocket: '<path d="M12 1.8c3.7 2.2 5.6 6 5.6 10.1 0 1.4-.2 2.7-.7 3.9l2.4 2.6-1 3.6-3.8-2.1H9.5l-3.8 2.1-1-3.6 2.4-2.6c-.5-1.2-.7-2.5-.7-3.9C6.4 7.8 8.3 4 12 1.8Z"/><circle cx="12" cy="10" r="2.3" fill="#000" fill-opacity=".28"/>',
    car: '<path d="M4.6 15.2 6.3 9.6A2.4 2.4 0 0 1 8.6 8h6.8a2.4 2.4 0 0 1 2.3 1.6l1.7 5.6V19a1 1 0 0 1-1 1h-1.6a1 1 0 0 1-1-1v-1H8.2v1a1 1 0 0 1-1 1H5.6a1 1 0 0 1-1-1Z"/><path d="M7.7 13.6 8.6 10.6h6.8l.9 3Z" fill="#000" fill-opacity=".28"/><circle cx="7.6" cy="16" r="1.2" fill="#000" fill-opacity=".28"/><circle cx="16.4" cy="16" r="1.2" fill="#000" fill-opacity=".28"/>',
    cube: '<path d="M12 2.8 20.2 7.4 12 12 3.8 7.4Z"/><path d="M3.8 7.4 12 12v9.2l-8.2-4.6Z" fill-opacity=".78"/><path d="M20.2 7.4 12 12v9.2l8.2-4.6Z" fill-opacity=".56"/>',
    sword: '<path d="M20.6 2.4 21.6 3.4l-1 4.4-8.9 8.9-2.4-2.4 8.9-8.9Z"/><path d="m5 13.6 5.4 5.4-1.6 1.6-1.4-1.4-2.6 2.6c-.4.4-1 .4-1.4 0l-.2-.2c-.4-.4-.4-1 0-1.4l2.6-2.6L4.4 16Z" fill-opacity=".8"/>',
    castle: '<path d="M4 21V8.5h2.6v2.2h2.1V8.5h2.6v2.2h1.4V8.5h2.6v2.2h2.1V8.5H20V21h-5.6v-3.6a2.4 2.4 0 0 0-4.8 0V21Z"/><path d="M9.6 3h4.8v4.2H9.6Z" fill-opacity=".7"/>',
    star: '<path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z"/>',
    target: '<circle cx="12" cy="12" r="9.4"/><circle cx="12" cy="12" r="6.2" fill="#000" fill-opacity=".26"/><circle cx="12" cy="12" r="3.2"/>',
    bolt: '<path d="M13.8 1.8 4.6 13.6h6.2L9.8 22.2l9.6-12.4h-6.4Z"/>',
    bubbles: '<circle cx="9" cy="10.4" r="6.4"/><circle cx="17.4" cy="16.4" r="4.2" fill-opacity=".82"/><circle cx="17" cy="5.6" r="2.4" fill-opacity=".62"/><circle cx="7" cy="8.4" r="1.6" fill="#fff" fill-opacity=".55"/>',
    crown: '<path d="M2.8 7.6 7.4 11.8 12 4.4l4.6 7.4 4.6-4.2-2 11.2H4.8Z"/><path d="M4.8 18.8h14.4v2.2H4.8Z" fill-opacity=".72"/>',
    gem: '<path d="M7 3h10l4 6H3Z" fill-opacity=".72"/><path d="M3 9h18l-9 12.2Z"/>',
    controller: '<path d="M7.4 7h9.2a4.8 4.8 0 0 1 4.7 5.8l-.8 3.8a2.6 2.6 0 0 1-4.5 1.2L14.2 15.8H9.8l-1.8 2a2.6 2.6 0 0 1-4.5-1.2l-.8-3.8A4.8 4.8 0 0 1 7.4 7Z"/><path d="M7.8 9.8v3.6M6 11.6h3.6" stroke="#000" stroke-opacity=".3" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="10.6" r="1.25" fill="#000" fill-opacity=".3"/><circle cx="18" cy="13" r="1.25" fill="#000" fill-opacity=".3"/>'
  };

  function glyph(name) {
    return '<svg class="glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + (GLYPHS[name] || GLYPHS.controller) + '</svg>';
  }

  function fillIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach(function (node) {
      if (node.firstChild) return;
      node.innerHTML = uiIcon(node.getAttribute('data-icon'), node.getAttribute('data-icon') === 'heart' && node.closest('.empty'));
    });
  }

  // ---------------------------------------------------------------------------
  // Game data
  // ---------------------------------------------------------------------------

  var COLOR_RE = /^#[0-9a-f]{3,8}$/i;
  // Covers must be picture files in this repository (same site keeps the glass effect working).
  var COVER_RE = /^[a-z0-9_\-.\/]+\.(png|jpe?g|webp|gif|avif)$/i;

  function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    var trimmed = url.trim();
    if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
    return trimmed;
  }

  var GAMES = (Array.isArray(window.SAHURHUB_GAMES) ? window.SAHURHUB_GAMES : [])
    .filter(function (g) { return g && g.id && g.title; })
    .map(function (g) {
      var colors = Array.isArray(g.colors) ? g.colors : [];
      var game = {
        id: String(g.id),
        slug: String(g.slug || g.id),
        tabTitle: String(g.tabTitle || ''),
        title: String(g.title),
        category: String(g.category || 'Other'),
        tags: Array.isArray(g.tags) ? g.tags.map(String) : [],
        description: String(g.description || ''),
        icon: GLYPHS[g.icon] ? g.icon : 'controller',
        c1: COLOR_RE.test(colors[0]) ? colors[0] : '#5ac8fa',
        c2: COLOR_RE.test(colors[1]) ? colors[1] : '#5856d6',
        url: safeUrl(g.url),
        cover: COVER_RE.test(String(g.cover || '')) ? String(g.cover) : '',
        thumb: COVER_RE.test(String(g.cover || '')) ? String(g.cover).replace(/^covers\//, 'thumbs/') : '', // 720 wide
        newTabOnly: !!g.newTabOnly,
        featured: !!g.featured,
        featuredOrder: typeof g.featured === 'number' && isFinite(g.featured) ? g.featured : 99,
        isNew: !!g.isNew
      };
      game.nTitle = normalize(game.title);
      game.nWords = game.nTitle.split(/[^a-z0-9]+/).filter(Boolean);
      game.nCategory = normalize(game.category);
      game.nTags = game.tags.map(normalize);
      game.nDesc = normalize(game.description);
      return game;
    });

  var BY_ID = {};
  GAMES.forEach(function (g) { BY_ID[g.id] = g; });

  var CATEGORIES = ['All'].concat(
    GAMES.map(function (g) { return g.category; })
      .filter(function (c, i, all) { return all.indexOf(c) === i; })
      .sort()
  );

  function artStyle(g) { return '--c1:' + g.c1 + ';--c2:' + g.c2; }

  // A game's picture: its cover art if it has one, otherwise its icon.
  function coverImg(g, cls) {
    return '<img class="' + cls + '" src="' + escapeHtml(g.cover) + '" alt="" decoding="async" draggable="false">';
  }
  function gameArt(g) { return g.cover ? coverImg(g, 'cover') : glyph(g.icon); }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  var state = {
    view: 'home',
    lastTab: 'home',
    category: 'All',
    query: '',
    searchOpen: false,
    sheetGame: null,
    favorites: storage.get(KEYS.favorites, []).filter(function (id) { return BY_ID[id]; }),
    recent: storage.get(KEYS.recent, []).filter(function (r) { return r && BY_ID[r.id]; }),
    openMode: storage.get(KEYS.openMode, 'blank'),
    settingsOpen: false,
    statsOpen: false,
    leaderboardOpen: false,
    // Simple glass is the default; the head script in index.html reads the same key.
    glass: storage.getRaw(KEYS.glass) === 'liquid' ? 'liquid' : 'simple',
    snowLevel: snowLevelFrom(storage.getRaw(KEYS.snow))
  };
  if (!OPEN_MODES.some(function (m) { return m.id === state.openMode; })) state.openMode = 'blank';

  function isFavorite(id) { return state.favorites.indexOf(id) !== -1; }

  // ---------------------------------------------------------------------------
  // Elements
  // ---------------------------------------------------------------------------

  var app = $('app');
  var content = $('content');
  var wallpaper = $('wallpaper');
  var topbar = $('topbar');
  var scrim = $('scrim');
  var settingsBtn = $('settings-btn');
  var statsBtn = $('stats-btn');
  var streakChip = $('streak-chip');
  var leaderboardBtn = $('leaderboard-btn');
  var playersEl = $('players');
  var coinChip = $('coin-chip');
  var shopHost = $('shop-host');
  var chatBtn = $('chat-btn');
  var chatBadge = chatBtn.querySelector('.chat-badge');
  var browseBtn = $('browse-btn');
  var tabbar = $('tabbar');
  var tabIndicator = $('tab-indicator');
  var tabs = Array.prototype.slice.call(tabbar.querySelectorAll('.tab'));
  var lensEl = $('tab-lens');
  var searchbar = $('searchbar');
  var searchInput = $('search-input');
  var searchClear = $('search-clear');
  var searchBtn = $('search-btn');
  var sheet = $('sheet');
  var sheetBody = $('sheet-body');
  var sheetClose = $('sheet-close');
  var toast = $('toast');
  var views = {
    home: $('view-home'),
    favorites: $('view-favorites'),
    recent: $('view-recent'),
    shop: $('view-shop'),
    search: $('view-search')
  };
  var VIEW_ORDER = { home: 0, favorites: 1, recent: 2, shop: 3, search: 4 };
  // Wide screens have the tabs and the search field in the top bar (styles.css uses the same width).
  var wideQuery = window.matchMedia('(min-width: 1000px)');

  // ---------------------------------------------------------------------------
  // Liquid glass
  // ---------------------------------------------------------------------------

  var lg = null;
  // What is made of glass. On wide screens the tabs and the search field are part of the top bar.
  var GLASS_ELEMENTS = [topbar, tabbar, lensEl, searchbar, searchBtn, sheet];
  function glassNow() { return wideQuery.matches ? [topbar, sheet] : GLASS_ELEMENTS; }

  // The sheet shows a game's details, Settings, Stats or Leaderboards.
  function sheetIsOpen() { return !!(state.sheetGame || state.settingsOpen || state.statsOpen || state.leaderboardOpen); }

  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }

  function glassConfig(el) {
    var dark = isDark();
    var base = {
      refraction: 0.8,
      chromAberration: 0.05,
      edgeHighlight: dark ? 0.1 : 0.14,
      specular: 0.4,
      fresnel: 1,
      saturation: 0.2,
      brightness: dark ? -0.3 : 0.18,
      shadowOpacity: dark ? 0.45 : 0.16,
      shadowSpread: 14,
      shadowOffsetY: 4
    };
    var extra;
    if (el === topbar) extra = { blurAmount: 0.8, brightness: -0.4, refraction: 0.5, cornerRadius: 0, zRadius: 14, edgeHighlight: 0, shadowOpacity: 0 };
    else if (el === searchBtn) extra = { blurAmount: 0.34, cornerRadius: 31, zRadius: 22, button: true };
    else if (el === lensEl) extra = { blurAmount: 0, refraction: 1.15, chromAberration: 0.14, edgeHighlight: 0.3, specular: 0.7, fresnel: dark ? 0.9 : 1.2, cornerRadius: 40, zRadius: 36, brightness: dark ? -0.08 : 0.08, saturation: 0.15, shadowOpacity: dark ? 0.4 : 0.22, shadowSpread: 16, shadowOffsetY: 6 };
    else if (el === sheet) extra = { blurAmount: 1, refraction: 0.55, cornerRadius: 36, zRadius: 30, brightness: dark ? -0.36 : 0.26, saturation: 0.35, shadowOpacity: dark ? 0.55 : 0.24, shadowSpread: 30, shadowOffsetY: 10 };
    else extra = { blurAmount: 0.6, brightness: dark ? -0.36 : 0.32, saturation: dark ? 0.2 : -0.15, cornerRadius: 31, zRadius: 22 };
    return Object.assign(base, extra);
  }

  function applyGlassConfigs() {
    GLASS_ELEMENTS.forEach(function (el) {
      el.dataset.config = JSON.stringify(glassConfig(el));
    });
  }

  function visibleGlass() {
    var list = wideQuery.matches ? [topbar] : [topbar, searchBtn, state.searchOpen ? searchbar : tabbar];
    if (lens.shown) list.push(lensEl);
    if (sheetIsOpen()) list.push(sheet);
    return list;
  }

  // Tell the glass that what is behind it moved (the page scrolled).
  function refreshGlass() {
    if (!lg) return;
    visibleGlass().forEach(function (el) { lg.markChanged(el); });
  }

  // Ask the library to re-take a glass element's own picture (labels, icons).
  function refreshGlassContent(el) {
    if (!lg) return;
    var t = document.createTextNode('');
    el.appendChild(t);
    t.remove();
  }

  // The library only re-draws glass that is marked as changed. When a glass
  // element slides or fades (CSS transitions), mark it on every frame until the
  // movement ends so it never shows an old picture.
  function watchGlassMotion(el) {
    var running = 0;
    var startedAt = 0;
    function tick() {
      if (lg) lg.markChanged(el);
      if (running > 0 && performance.now() - startedAt < 2000) return true;
      running = 0;
      return false;
    }
    el.addEventListener('transitionrun', function (e) {
      if (e.target !== el) return;
      running++;
      startedAt = performance.now();
      startTick(tick);
    });
    function finished(e) {
      if (e.target !== el) return;
      running = Math.max(0, running - 1);
      if (lg) lg.markChanged(el);
    }
    el.addEventListener('transitionend', finished);
    el.addEventListener('transitioncancel', finished);
  }

  // The library takes a picture of the page content and caches it. When the
  // page content changes (filters, favorites, theme), take a fresh picture.
  var captureTimers = new Map();
  function scheduleCapture(delay, targets) {
    (targets || [content]).forEach(function (target) {
      clearTimeout(captureTimers.get(target));
      captureTimers.set(target, setTimeout(function () { recapture(target); }, delay == null ? 450 : delay));
    });
  }
  function recapture(target) {
    if (!lg) return;
    var capture = lg.capture;
    if (capture && typeof capture.captureElement === 'function') {
      Promise.resolve(capture.captureElement(target, true)).catch(function () {});
    } else {
      lg.markChanged();
    }
  }

  // Glass has two looks (Settings > Glass):
  //   simple - plain see-through panels. No WebGL and no blur, so it stays smooth
  //            on slow devices. The liquid glass library is never downloaded.
  //   liquid - the WebGL liquid glass from @ybouane/liquidglass.
  var glassStarting = false;
  var glassResizeObserver = null;

  async function startLiquidGlass(firstLoad) {
    if (lg || glassStarting) return;
    glassStarting = true;
    try {
      var modulePromise = import(LIQUID_GLASS_URL);
      if (firstLoad) {
        // Let the opening animation finish first, so the glass sees the final page.
        await Promise.all([document.fonts ? document.fonts.ready : null, wait(reduceMotion() ? 0 : 950)]);
        await new Promise(function (r) { idle(r, { timeout: 600 }); });
      }
      var mod = await modulePromise;
      if (state.glass !== 'liquid') return; // switched back while it was loading
      applyGlassConfigs();
      lg = await mod.LiquidGlass.init({ root: app, glassElements: glassNow() });
      if (state.glass !== 'liquid') { stopLiquidGlass(); return; }
      document.documentElement.classList.remove('lg-fallback');
      document.documentElement.classList.add('lg-ready');
      glassNow().forEach(refreshGlassContent);
      // The library clears a glass element when its size changes but does not
      // redraw it by itself, so ask for a redraw whenever one is resized
      // (for example the top bar when the window changes).
      if (window.ResizeObserver && !glassResizeObserver) {
        glassResizeObserver = new ResizeObserver(function (entries) {
          entries.forEach(function (entry) {
            var el = entry.target;
            if (!lg) return;
            lg.markChanged(el);
            requestAnimationFrame(function () {
              if (lg) lg.markChanged(el);
              requestAnimationFrame(function () { if (lg) lg.markChanged(el); });
            });
          });
        });
        GLASS_ELEMENTS.forEach(function (el) { glassResizeObserver.observe(el); });
      }
      scheduleCapture(150);
      if (sheetIsOpen()) paintScrim(true);
    } catch (err) {
      console.warn('Hub CLP: liquid glass could not start, using the simple frosted look instead.', err);
      document.documentElement.classList.add('lg-fallback');
      lg = null;
    } finally {
      glassStarting = false;
    }
  }

  function stopLiquidGlass() {
    if (lg) {
      try { lg.destroy(); } catch (e) { /* already gone */ }
      lg = null;
    }
    document.documentElement.classList.remove('lg-ready', 'lg-fallback');
  }

  function setGlass(mode) {
    if (mode !== 'simple' && mode !== 'liquid') return;
    if (mode === state.glass) return;
    state.glass = mode;
    storage.setRaw(KEYS.glass, mode);
    document.documentElement.setAttribute('data-glass', mode);
    if (mode === 'liquid') startLiquidGlass(false); else stopLiquidGlass();
    syncSettings();
    document.dispatchEvent(new CustomEvent('sahurhub:glass', { detail: mode }));
    showToast(mode === 'liquid' ? 'Liquid glass on' : 'Simple glass on');
  }

  // The set of glass elements depends on the width, so start again when that changes sides.
  function restartGlass() {
    if (!lg) return;
    stopLiquidGlass();
    startLiquidGlass(false);
  }

  function initGlass() {
    applyGlassConfigs();
    GLASS_ELEMENTS.forEach(function (el) { if (el !== lensEl) watchGlassMotion(el); });
    if (state.glass === 'liquid') startLiquidGlass(true);
  }

  // ---------------------------------------------------------------------------
  // Wallpaper (drawn on a canvas so the glass can bend it)
  // ---------------------------------------------------------------------------

  var WALLPAPERS = {
    light: {
      base: ['#e9eeff', '#fff1f6'],
      blobs: [
        [0.08, 0.1, 0.55, [90, 140, 255, 0.75]],
        [0.92, 0.18, 0.5, [200, 120, 255, 0.6]],
        [0.75, 0.82, 0.6, [255, 150, 190, 0.6]],
        [0.12, 0.88, 0.5, [255, 205, 120, 0.6]],
        [0.5, 0.5, 0.42, [110, 235, 215, 0.45]]
      ]
    },
    dark: {
      base: ['#04050d', '#0b0618'],
      blobs: [
        [0.1, 0.08, 0.55, [40, 80, 255, 0.55]],
        [0.92, 0.22, 0.5, [140, 50, 255, 0.5]],
        [0.78, 0.86, 0.6, [255, 45, 120, 0.4]],
        [0.1, 0.9, 0.5, [0, 190, 170, 0.38]],
        [0.5, 0.48, 0.4, [80, 60, 220, 0.3]]
      ]
    },
    // Christmas night sky (scenes.js draws the snowy scene on top).
    christmas: {
      base: ['#0b0a1d', '#2a2444'],
      blobs: []
    },
    // Neo Tokyo night sky (scenes.js draws the rainy city on top).
    tokyo: {
      base: ['#080a1c', '#2c1a48'],
      blobs: []
    },
    // Dots: flat charcoal with a soft grid of small grey dots (user's reference picture, 2026-11-22).
    dots: {
      base: ['#161618', '#121214'],
      blobs: [],
      dots: { gap: 24, r: 1.35, color: 'rgba(255, 255, 255, 0.15)' }
    },
    // Saturn: deep space. saturn.js draws the planet and stars on its own canvas on top.
    saturn: {
      base: ['#06070e', '#030308'],
      blobs: [
        [0.12, 0.15, 0.6, [40, 60, 150, 0.12]],
        [0.88, 0.88, 0.55, [130, 80, 40, 0.08]]
      ]
    },
    // The painted scenes (worlds.js draws them on top): the colour under them while they start.
    aurora: { base: ['#04101f', '#0b3144'], blobs: [] },
    synthwave: { base: ['#0d0220', '#3a0d4f'], blobs: [] },
    deepsea: { base: ['#08487a', '#010a1c'], blobs: [] },
    fireflies: { base: ['#06121e', '#18394a'], blobs: [] }
  };

  function drawWallpaper() {
    if (currentSkin() === 'cinema') { setAmbient(); paintAmbient(); return; }
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = window.innerWidth;
    var h = window.innerHeight;
    wallpaper.width = Math.max(1, Math.round(w * dpr));
    wallpaper.height = Math.max(1, Math.round(h * dpr));
    var ctx = wallpaper.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var theme = WALLPAPERS[currentSkin() || (isDark() ? 'dark' : 'light')];
    var base = ctx.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, theme.base[0]);
    base.addColorStop(1, theme.base[1]);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    var size = Math.max(w, h);
    theme.blobs.forEach(function (b) {
      var x = b[0] * w;
      var y = b[1] * h;
      var r = b[2] * size;
      var c = b[3];
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + c[3] + ')');
      g.addColorStop(1, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    if (theme.dots) drawDotGrid(ctx, w, h, theme.dots);
    if (lg) lg.markChanged(wallpaper);
  }

  // Cinema theme: the whole page takes a little of the colour of the opsec in the big picture, or
  // of the card under the mouse (hover.js). It is one flat colour on a tiny canvas stretched over
  // the page, so fading between colours costs next to nothing.
  var ambient = { now: null, to: null, id: null };

  function hexRgb(hex) {
    var h = hex.slice(1);
    if (h.length < 6) h = h.replace(/./g, '$&$&');
    return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); });
  }
  function setAmbient(id) {
    if (id !== undefined) ambient.id = id;
    var g = BY_ID[ambient.id] || heroGame;
    var c = g ? hexRgb(g.c1) : [12, 12, 15];
    var much = BY_ID[ambient.id] ? 0.19 : 0.12;
    ambient.to = [12, 12, 15].map(function (v, i) { return v + (c[i] - v) * much; });
    if (currentSkin() !== 'cinema') { ambient.now = ambient.to; return; }
    if (!ambient.now || reduceMotion()) { ambient.now = ambient.to.slice(); paintAmbient(); return; }
    startTick(ambientTick);
  }
  function ambientTick(dt) {
    var k = 1 - Math.exp(-dt * 6);
    var busy = false;
    ambient.now = ambient.now.map(function (v, i) {
      var d = ambient.to[i] - v;
      if (Math.abs(d) > 0.2) { busy = true; return v + d * k; }
      return ambient.to[i];
    });
    if (currentSkin() !== 'cinema') return false;
    paintAmbient();
    return busy;
  }
  function paintAmbient() {
    if (wallpaper.width !== 2) wallpaper.width = wallpaper.height = 2;
    var ctx = wallpaper.getContext('2d');
    ctx.fillStyle = 'rgb(' + ambient.now.map(function (v) { return v.toFixed(1); }).join(' ') + ')';
    ctx.fillRect(0, 0, 2, 2);
    if (lg) lg.markChanged(wallpaper);
  }

  // A grid of small round dots (the Dots theme).
  function drawDotGrid(ctx, w, h, d) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    for (var y = d.gap / 2; y < h; y += d.gap) {
      for (var x = d.gap / 2; x < w; x += d.gap) {
        ctx.moveTo(x + d.r, y);
        ctx.arc(x, y, d.r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // Theme, with a circular reveal
  // ---------------------------------------------------------------------------
  // Every theme is the dark theme plus data-skin="cinema" / "christmas" / "dots"..., so
  // everything that checks for dark mode keeps working.

  function themeChoice() {
    var saved = storage.getRaw(KEYS.theme);
    return THEMES.some(function (t) { return t.id === saved; }) ? saved : DEFAULT_THEME;
  }

  var SKINS = { cinema: '#0c0c0f', christmas: '#0b0a1d', dots: '#161618', saturn: '#06070e', tokyo: '#080a1c', aurora: '#030d1c', synthwave: '#0a0118', deepsea: '#0c5f8a', fireflies: '#020711' }; // skin -> browser bar colour

  function currentSkin() { return document.documentElement.getAttribute('data-skin') || null; }
  function isChristmas() { return currentSkin() === 'christmas'; }

  function themeLook(choice) {
    var skin = SKINS[choice] ? choice : SKINS[DEFAULT_THEME] ? DEFAULT_THEME : null;
    return { dark: true, skin: skin, christmas: skin === 'christmas' };
  }

  function applyThemeAttrs(choice) {
    var look = themeLook(choice);
    var root = document.documentElement;
    root.setAttribute('data-theme', look.dark ? 'dark' : 'light');
    if (look.skin) root.setAttribute('data-skin', look.skin); else root.removeAttribute('data-skin');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', look.skin ? SKINS[look.skin] : look.dark ? '#05060c' : '#eef1fb');
  }

  function onThemeChanged() {
    drawWallpaper();
    applyGlassConfigs();
    paintScrim(sheetIsOpen());
    updateChristmas();
    syncSettings();
    scheduleCapture(420);
    document.dispatchEvent(new CustomEvent('sahurhub:theme'));
  }

  function setThemeChoice(choice, originEl) {
    if (!THEMES.some(function (t) { return t.id === choice; })) return;
    // Every choice is saved, Auto included (no saved choice means the default theme, DEFAULT_THEME).
    storage.setRaw(KEYS.theme, choice);
    var look = themeLook(choice);
    var same = look.dark === isDark() && look.skin === currentSkin();
    if (same) { syncSettings(); document.dispatchEvent(new CustomEvent('sahurhub:theme')); return; }
    var apply = function () { applyThemeAttrs(choice); onThemeChanged(); };
    if (!document.startViewTransition || reduceMotion()) { apply(); return; }
    var r = originEl && originEl.getBoundingClientRect();
    var x = r ? r.left + r.width / 2 : window.innerWidth - 40;
    var y = r ? r.top + r.height / 2 : 40;
    var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    // The class keeps the circle's styles (styles.css) to this change, so page changes still fade.
    var root = document.documentElement;
    root.classList.add('theme-reveal');
    var transition = document.startViewTransition(apply);
    transition.finished.then(function () { root.classList.remove('theme-reveal'); }, function () { root.classList.remove('theme-reveal'); });
    transition.ready.then(function () {
      document.documentElement.animate(
        { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 760, easing: 'cubic-bezier(.65, 0, .35, 1)', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(function () {});
  }

  // Scene themes (Christmas, Saturn, Neo Tokyo): scenes.js draws a moving text-art picture
  // behind the page (a still one with reduced motion).
  function updateScene() {
    var S = window.SahurHubScenes;
    if (!S) return;
    var skin = currentSkin();
    if (skin && S.has(skin)) S.start(skin, wallpaper, { still: reduceMotion() });
    else S.stop();
  }

  // ---------------------------------------------------------------------------
  // Christmas theme: falling snow, a Santa hat and a countdown
  // ---------------------------------------------------------------------------

  // Fewer flakes and 30 frames a second on slower devices.
  var lowEndDevice = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  // Snow falls behind the page. It flows around the pointer, and a click throws
  // out a puff of extra flakes (kept in snow.extra until they land).
  var snow = {
    canvas: null, ctx: null, sprite: null, flakes: [], extra: [], frame: 0, last: 0, t: 0, w: 0, h: 0, skip: false,
    px: 0, py: 0, pvx: 0, pvy: 0, pOn: false, pT: 0
  };
  var SNOW_PUSH_RADIUS = 110;  // pixels around the pointer that flakes are pushed out of
  var MAX_EXTRA_FLAKES = 400;  // most click-puff flakes at once

  function christmasLine() {
    var now = new Date();
    if (now.getMonth() === 11 && now.getDate() === 25) return 'Merry Christmas!';
    if (now.getMonth() === 11 && now.getDate() > 25) return 'Happy holidays!';
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.round((new Date(now.getFullYear(), 11, 25) - today) / 86400000);
    return 'Merry Christmas! ' + days + (days === 1 ? ' day' : ' days') + ' to go.';
  }

  function updateChristmas() {
    $('xmas-line').hidden = !isChristmas();
    $('xmas-line').textContent = christmasLine();
    updateScene();
    updateSnow();
  }

  function snowMult() {
    var level = SNOW_LEVELS.filter(function (l) { return l.id === state.snowLevel; })[0];
    return level ? level.mult : 1;
  }

  function updateSnow() {
    var want = isChristmas() && snowMult() > 0 && !reduceMotion();
    if (want) startSnow(); else stopSnow();
  }

  function setSnowLevel(id) {
    var level = SNOW_LEVELS.filter(function (l) { return l.id === id; })[0];
    if (!level || id === state.snowLevel) return;
    state.snowLevel = id;
    storage.setRaw(KEYS.snow, id);
    if (snow.canvas) sizeSnow();
    updateSnow();
    syncSettings();
    showToast(id === 'off' ? 'Snow off' : 'Snow: ' + level.label);
  }

  function snowSprite() {
    var c = document.createElement('canvas');
    c.width = c.height = 32;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return c;
  }

  function newFlake(w, h, anywhere) {
    var r = 1.1 + Math.pow(Math.random(), 2.2) * 3.4; // mostly small flakes
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -8 - Math.random() * 40,
      r: r,
      fall: 16 + r * 10 + Math.random() * 12, // normal falling speed
      vx: 0, // extra speed from the pointer or a click puff; fades out
      vy: 0,
      sway: 6 + Math.random() * 20,
      freq: 0.4 + Math.random() * 0.8,
      phase: Math.random() * 6.3,
      a: 0.45 + Math.random() * 0.5
    };
  }

  function sizeSnow() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    // One canvas pixel per screen pixel is plenty for soft dots and much cheaper.
    snow.canvas.width = w;
    snow.canvas.height = h;
    if (snow.w && snow.h) {
      snow.flakes.concat(snow.extra).forEach(function (f) { f.x *= w / snow.w; f.y *= h / snow.h; });
    }
    // The amount follows Settings (Light to Blizzard); slow devices get about half.
    var count = Math.round(clamp(w * h / 9000, 30, 150) * snowMult() * (lowEndDevice ? 0.55 : 1));
    count = Math.min(count, 480);
    while (snow.flakes.length < count) snow.flakes.push(newFlake(w, h, true));
    snow.flakes.length = count;
    snow.w = w;
    snow.h = h;
  }

  function moveAndDrawFlakes(list, isExtra, dt, fade) {
    var ctx = snow.ctx;
    var w = snow.w;
    var h = snow.h;
    var R = SNOW_PUSH_RADIUS;
    var R2 = R * R;
    for (var i = list.length - 1; i >= 0; i--) {
      var f = list[i];
      if (snow.pOn) {
        var dx = f.x - snow.px;
        var dy = f.y - snow.py;
        var d2 = dx * dx + dy * dy;
        if (d2 < R2 && d2 > 1) {
          // Push the flake away from the pointer (stronger when closer), and let
          // a moving pointer drag nearby flakes along with it.
          var d = Math.sqrt(d2);
          var k = 1 - d / R;
          var push = k * k * 1500 * dt;
          f.vx += (dx / d) * push + snow.pvx * k * 2.5 * dt;
          f.vy += (dy / d) * push + snow.pvy * k * 2.5 * dt;
        }
      }
      f.vx *= fade;
      f.vy *= fade;
      f.y += (f.fall + f.vy) * dt;
      f.x += (Math.sin(snow.t * f.freq + f.phase) * f.sway + f.vx) * dt;
      if (f.y - f.r * 2 > h) {
        if (isExtra) { list.splice(i, 1); continue; } // puff flakes melt when they land
        list[i] = f = newFlake(w, h, false);
      }
      if (f.x < -10) f.x = w + 10; else if (f.x > w + 10) f.x = -10;
      // Text-art snow (matches the Christmas scene): small flakes are dots, big ones stars.
      ctx.globalAlpha = f.a;
      ctx.fillText(f.r < 1.9 ? '.' : f.r < 2.9 ? '+' : '*', f.x, f.y);
    }
  }

  function snowFrame(now) {
    snow.frame = requestAnimationFrame(snowFrame);
    if (lowEndDevice) { snow.skip = !snow.skip; if (snow.skip) return; }
    var dt = snow.last ? Math.min(0.05, (now - snow.last) / 1000) : 0.016;
    snow.last = now;
    snow.t += dt;
    snow.ctx.clearRect(0, 0, snow.w, snow.h);
    snow.ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
    snow.ctx.textAlign = 'center';
    snow.ctx.textBaseline = 'middle';
    snow.ctx.fillStyle = '#eef2ff';
    var fade = Math.exp(-2.6 * dt); // pushed flakes settle back to normal in about a second
    snow.pvx *= Math.exp(-8 * dt);
    snow.pvy *= Math.exp(-8 * dt);
    moveAndDrawFlakes(snow.flakes, false, dt, fade);
    moveAndDrawFlakes(snow.extra, true, dt, fade);
    snow.ctx.globalAlpha = 1;
  }

  // A click throws out a puff of snow that drifts down like the rest.
  function spawnSnow(x, y) {
    var n = lowEndDevice ? 14 : 26;
    for (var i = 0; i < n; i++) {
      var f = newFlake(snow.w, snow.h, false);
      var angle = Math.random() * Math.PI * 2;
      var speed = 60 + Math.random() * 230;
      f.x = x;
      f.y = y;
      f.vx = Math.cos(angle) * speed;
      f.vy = Math.sin(angle) * speed - 70; // a little upward
      snow.extra.push(f);
    }
    if (snow.extra.length > MAX_EXTRA_FLAKES) snow.extra.splice(0, snow.extra.length - MAX_EXTRA_FLAKES);
  }

  function onSnowPointerMove(e) {
    var now = performance.now();
    if (snow.pOn && snow.pT) {
      var secs = Math.max(8, now - snow.pT) / 1000;
      snow.pvx = snow.pvx * 0.6 + ((e.clientX - snow.px) / secs) * 0.4;
      snow.pvy = snow.pvy * 0.6 + ((e.clientY - snow.py) / secs) * 0.4;
    }
    snow.px = e.clientX;
    snow.py = e.clientY;
    snow.pT = now;
    snow.pOn = true;
  }
  function onSnowPointerDown(e) {
    if (sheetIsOpen()) return;
    if (e.target && e.target.closest && e.target.closest('#chat-root, #sheet, .nu-panel')) return;
    snow.px = e.clientX;
    snow.py = e.clientY;
    snow.pT = performance.now();
    snow.pOn = true;
    spawnSnow(e.clientX, e.clientY);
  }
  function onSnowPointerUp(e) { if (e.pointerType !== 'mouse') snow.pOn = false; }
  function onSnowPointerGone() { snow.pOn = false; snow.pvx = snow.pvy = 0; }

  function snowListeners(on) {
    var fn = on ? 'addEventListener' : 'removeEventListener';
    window[fn]('pointermove', onSnowPointerMove, { passive: true });
    window[fn]('pointerdown', onSnowPointerDown, { passive: true });
    window[fn]('pointerup', onSnowPointerUp, { passive: true });
    window[fn]('pointercancel', onSnowPointerUp, { passive: true });
    window[fn]('blur', onSnowPointerGone);
    document.documentElement[fn]('mouseleave', onSnowPointerGone);
  }

  function startSnow() {
    if (snow.frame) return;
    if (!snow.canvas) {
      snow.canvas = document.createElement('canvas');
      snow.canvas.id = 'snow';
      snow.canvas.setAttribute('aria-hidden', 'true');
      // Right after the wallpaper (and the Christmas scene, if it's there), so the snow
      // falls in front of the scene but behind the page.
      (document.getElementById('scene') || wallpaper).after(snow.canvas);
      snow.ctx = snow.canvas.getContext('2d');
    }
    sizeSnow();
    snow.last = 0;
    snowListeners(true);
    snow.frame = requestAnimationFrame(snowFrame);
  }

  function stopSnow() {
    if (snow.frame) cancelAnimationFrame(snow.frame);
    snow.frame = 0;
    snowListeners(false);
    snow.pOn = false;
    if (snow.canvas) { snow.canvas.remove(); snow.canvas = null; snow.ctx = null; }
    snow.flakes = [];
    snow.extra = [];
    snow.w = snow.h = 0;
  }

  // ---------------------------------------------------------------------------
  // Settings (opens in the same sheet as a game's details)
  // ---------------------------------------------------------------------------

  function settingsHtml() {
    var theme = themeChoice();
    return '<h2 class="sheet-title" id="sheet-title">Settings</h2>' +
      '<section class="set-group">' +
        '<h3 class="set-title" id="set-theme">Theme</h3>' +
        '<div class="theme-grid" role="radiogroup" aria-labelledby="set-theme">' +
          THEMES.map(function (t) {
            return '<button class="theme-opt" type="button" role="radio" data-set-theme="' + t.id + '" aria-checked="' + (t.id === theme) + '">' +
              // a live mini copy of the real theme (scenes.js draws it)
              '<canvas class="theme-swatch swatch-' + t.id + '" data-preview="' + t.id + '" aria-hidden="true"></canvas>' +
              '<span class="theme-name">' + escapeHtml(t.label) + '</span></button>';
          }).join('') +
        '</div>' +
        '<div class="set-snow" id="snow-row"' + (theme === 'christmas' ? '' : ' hidden') + '>' +
          '<span class="set-snow-label" id="snow-label">Snow</span>' +
          '<div class="seg seg-full" role="group" aria-labelledby="snow-label">' +
            SNOW_LEVELS.map(function (l) {
              return '<button class="seg-btn" type="button" data-snow-level="' + l.id + '" aria-pressed="' + (l.id === state.snowLevel) + '">' + escapeHtml(l.label) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="set-group">' +
        '<h3 class="set-title" id="set-glass">Glass</h3>' +
        '<div class="glass-opts" role="radiogroup" aria-labelledby="set-glass">' +
          GLASS_MODES.map(function (m) {
            return '<button class="glass-opt" type="button" role="radio" data-set-glass="' + m.id + '" aria-checked="' + (m.id === state.glass) + '">' +
              '<span class="glass-opt-name">' + escapeHtml(m.label) + '</span>' +
              '<span class="glass-opt-desc">' + escapeHtml(m.desc) + '</span></button>';
          }).join('') +
        '</div>' +
      '</section>' +
      '<section class="set-group">' +
        '<h3 class="set-title" id="set-open">Open opsecs in</h3>' +
        '<div class="seg seg-full" role="group" aria-labelledby="set-open">' +
          OPEN_MODES.map(function (m) {
            return '<button class="seg-btn" type="button" data-open-mode="' + m.id + '" aria-pressed="' + (m.id === state.openMode) + '">' + escapeHtml(m.label) + '</button>';
          }).join('') +
        '</div>' +
      '</section>' +
      // Owners only (hidden until the chat server says this account is an owner, see maintenance.js).
      '<section class="set-group" id="set-maintenance" hidden>' +
        '<h3 class="set-title" id="set-maint-title">Maintenance mode (owners only)</h3>' +
        '<div class="seg seg-full" role="group" aria-labelledby="set-maint-title">' +
          '<button class="seg-btn" type="button" data-maintenance="off" aria-pressed="true">Off</button>' +
          '<button class="seg-btn" type="button" data-maintenance="on" aria-pressed="false">On</button>' +
        '</div>' +
        '<p class="set-note">When it is on, only owners can use Hub CLP. Everyone else sees that it is in maintenance, and any opsec they are playing closes.</p>' +
      '</section>' +
      // Owners only: link limits (gate.js). Filled in by loadLinks() when the server says this is an owner.
      '<section class="set-group" id="set-links" hidden>' +
        '<h3 class="set-title">Links (owners only)</h3>' +
        '<p class="set-note">Every address Hub CLP is on is a link with its own number of spots. An account takes a spot on the first one it signs in on, and then that is the only one it can use. Removing an account frees its spot, and it can’t come back to that link unless you let it back in. Owners don’t use a spot.</p>' +
        '<div id="links-list"></div>' +
      '</section>';
  }

  // ---------------------------------------------------------------------------
  // Links (owners only, added 2026-12-13): see and free spots on each link (gate.js, chat server).
  // ---------------------------------------------------------------------------
  var linksData = null;
  function linkAgo(t) {
    if (!t) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60);
    if (h < 48) return h + ' h ago';
    return Math.round(h / 24) + ' days ago';
  }
  function renderLinks() {
    var list = $('links-list');
    if (!list || !linksData) return;
    list.innerHTML = linksData.links.map(function (l) {
      if (l.open) {
        return '<div class="lk-card"><div class="lk-head"><b class="lk-title">' + escapeHtml(l.name) + '</b>' +
          '<span class="lk-badge">No limit</span></div>' +
          '<p class="lk-empty lk-open">Open to everyone, like before. Accounts don’t take a spot here, and every account can use it.</p></div>';
      }
      var full = l.used >= l.max;
      var who = l.members.length ? l.members.map(function (m) {
        return '<li class="lk-row">' +
          '<span class="lk-who"><b>' + escapeHtml(m.display) + '</b> <span class="lk-name">@' + escapeHtml(m.name) + '</span>' +
            '<span class="lk-seen' + (m.online ? ' is-on' : '') + '">' + (m.online ? 'Online' : escapeHtml(linkAgo(m.lastSeen))) + '</span></span>' +
          '<button class="btn btn-tinted lk-btn" type="button" data-link-op="remove" data-user="' + m.id + '" data-name="' + escapeHtml(m.name) + '" data-link-name="' + escapeHtml(l.name) + '">Remove</button>' +
        '</li>';
      }).join('') : '<li class="lk-empty">No accounts yet</li>';
      var removed = l.removed && l.removed.length ? '<details class="lk-removed"><summary>Removed from this link (' + l.removed.length + ')</summary><ul class="lk-list">' +
        l.removed.map(function (m) {
          return '<li class="lk-row"><span class="lk-who"><b>' + escapeHtml(m.display) + '</b> <span class="lk-name">@' + escapeHtml(m.name) + '</span></span>' +
            '<button class="btn btn-tinted lk-btn" type="button" data-link-op="allow" data-user="' + m.id + '" data-link="' + escapeHtml(l.link) + '">Let back in</button></li>';
        }).join('') + '</ul></details>' : '';
      return '<div class="lk-card">' +
        '<div class="lk-head"><b class="lk-title">' + escapeHtml(l.name) + '</b>' +
          '<span class="lk-badge' + (full ? ' is-full' : '') + '">' + (full ? 'Full' : (l.max - l.used) + ' free') + '</span>' +
          '<span class="lk-count">' + l.used + ' / ' + l.max + '</span></div>' +
        '<div class="lk-max"><label>Spots <input type="number" min="1" max="' + linksData.max + '" value="' + l.max + '" data-link-max="' + escapeHtml(l.link) + '"></label>' +
          '<button class="btn btn-tinted lk-btn" type="button" data-link-op="max" data-link="' + escapeHtml(l.link) + '">Save</button></div>' +
        '<ul class="lk-list">' + who + '</ul>' + removed +
      '</div>';
    }).join('');
  }
  function linksCall(body) {
    return window.SahurHubGate.links(body).then(function (d) { linksData = d; renderLinks(); return d; });
  }
  function loadLinks() {
    var box = $('set-links');
    if (!box || !window.SahurHubGate) return;
    linksCall({ op: 'get' }).then(function () { box.hidden = false; })
      .catch(function () { box.hidden = true; }); // not an owner (or the server can't be reached)
  }
  function onLinkButton(b) {
    var op = b.getAttribute('data-link-op');
    var fail = function (e) { showToast(e && e.message && e.message !== 'Failed to fetch' ? e.message : 'The server could not be reached'); };
    if (op === 'remove') {
      if (!window.confirm('Remove @' + b.getAttribute('data-name') + ' from ' + b.getAttribute('data-link-name') + '? Their spot is freed straight away, and they can’t use that link again unless you let them back in.')) return;
      linksCall({ op: 'remove', user: Number(b.getAttribute('data-user')) }).then(function () { showToast('Removed @' + b.getAttribute('data-name')); }).catch(fail);
    } else if (op === 'allow') {
      linksCall({ op: 'allow', user: Number(b.getAttribute('data-user')), link: b.getAttribute('data-link') }).then(function () { showToast('They can take a spot there again'); }).catch(fail);
    } else if (op === 'max') {
      var link = b.getAttribute('data-link');
      var input = Array.prototype.filter.call(document.querySelectorAll('[data-link-max]'), function (x) { return x.getAttribute('data-link-max') === link; })[0];
      var max = input ? Number(input.value) : NaN;
      linksCall({ op: 'max', link: link, max: max }).then(function () { showToast('Spots saved'); }).catch(fail);
    }
  }

  // Maintenance mode switch (maintenance.js asks the chat server, which checks who is an owner).
  function syncMaintenance() {
    var box = $('set-maintenance');
    if (!box || !window.SahurHubMaintenance) return;
    var m = window.SahurHubMaintenance.state();
    box.hidden = !m.owner;
    box.querySelectorAll('[data-maintenance]').forEach(function (b) { b.setAttribute('aria-pressed', String((b.getAttribute('data-maintenance') === 'on') === m.on)); });
  }
  function setMaintenance(on) {
    var m = window.SahurHubMaintenance;
    if (!m || m.state().on === on) return;
    if (on && !window.confirm('Turn on maintenance mode? Everyone who is not an owner will be shut out straight away, and any opsec they are playing will close.')) return;
    m.set(on).then(function (d) { showToast(d.on ? 'Maintenance mode is on' : 'Hub CLP is open again'); })
      .catch(function (e) { showToast(e && e.message && e.message !== 'Failed to fetch' ? e.message : 'The server could not be reached'); });
  }

  function syncSettings() {
    if (!state.settingsOpen) return;
    var theme = themeChoice();
    sheetBody.querySelectorAll('[data-set-theme]').forEach(function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-set-theme') === theme)); });
    sheetBody.querySelectorAll('[data-set-glass]').forEach(function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-set-glass') === state.glass)); });
    var row = $('snow-row');
    if (row) row.hidden = theme !== 'christmas';
    sheetBody.querySelectorAll('[data-snow-level]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-snow-level') === state.snowLevel)); });
  }

  function openSettings() {
    lastFocus = document.activeElement;
    state.sheetGame = null;
    state.settingsOpen = true;
    state.statsOpen = false;
    state.leaderboardOpen = false;
    stopStatsRefresh();
    stopLeaderboardRefresh();
    sheet.classList.remove('is-stats', 'is-leaderboard');
    sheet.classList.add('is-settings');
    sheet.style.removeProperty('translate');
    sheetBody.innerHTML = settingsHtml();
    showSheet();
    if (window.SahurHubScenes) window.SahurHubScenes.previews(sheetBody, { still: reduceMotion() });
    syncMaintenance();
    if (window.SahurHubMaintenance) window.SahurHubMaintenance.check(); // up to date, e.g. just signed in
    loadLinks();
  }

  // ---------------------------------------------------------------------------
  // Stats: time on Hub CLP and in each opsec. stats.js counts it and keeps it
  // on this device only; this part shows it (the Stats button, left of Chat).
  // ---------------------------------------------------------------------------

  var statsTimer = 0;
  var statsResetArmed = 0;

  function fmtTime(ms) {
    ms = Math.max(0, ms || 0);
    if (ms < 60000) return Math.floor(ms / 1000) + 's';
    var mins = Math.floor(ms / 60000);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return h ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m + 'm';
  }

  function plural2(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // Streak: days in a row with a visit, ending today (or yesterday).
  function streakOf(s) {
    var S = window.SahurHubStats;
    var streak = 0;
    var c = new Date();
    c.setHours(12, 0, 0, 0); // noon avoids daylight-saving surprises
    if (s.days[S.dayKey(c.getTime())] == null) c.setDate(c.getDate() - 1);
    while (s.days[S.dayKey(c.getTime())] != null) { streak++; c.setDate(c.getDate() - 1); }
    return streak;
  }

  // The number on the Stats button: days in a row.
  function updateStreakChip() {
    if (!window.SahurHubStats || !streakChip) return;
    var n = streakOf(window.SahurHubStats.load());
    streakChip.querySelector('.streak-text').textContent = n;
    statsBtn.setAttribute('aria-label', 'Your stats. Streak: ' + plural2(n, 'day', 'days'));
  }

  // "N playing" on opsec cards and in their details (2026-11-22). Opsec tabs (about:blank and
  // play.html) tell the chat server which opsec they show; every answer brings the counts.
  // Opsecs opened in a plain new tab can't be counted. Hidden while nobody is playing.
  var playing = {};
  function playingText(n) { return n + ' playing'; }
  function playingHtml(id, inSheet) {
    var n = playing[id] || 0;
    return '<span class="playing' + (inSheet ? ' in-sheet' : '') + '" data-playing="' + escapeHtml(id) + '"' + (n ? '' : ' hidden') + '>' +
      '<i aria-hidden="true"></i><span class="playing-n">' + escapeHtml(playingText(n)) + '</span></span>';
  }
  function updatePlaying(games) {
    playing = games || {};
    document.querySelectorAll('[data-playing]').forEach(function (el) {
      var n = playing[el.dataset.playing] || 0;
      el.hidden = !n;
      if (n) el.querySelector('.playing-n').textContent = playingText(n);
    });
    renderNow();
  }

  // "N online" in the top bar: presence.js pings the chat server every 30 s and gets back how
  // many people are on Hub CLP right now (a signed-in account counts once on all its devices)
  // and how many of them are guests, who the chat and Playing now can't list. The dot is green while the number is live and
  // grey (with "-") when the server can't be reached.
  function startPlayerCount() {
    if (!window.SahurHubPlayers || !playersEl) return;
    var countEl = playersEl.querySelector('.pl-count');
    playersEl.addEventListener('click', openPlayingNow);
    window.SahurHubPlayers.start(function (n, games, guests) {
      updatePlaying(games);
      var live = typeof n === 'number';
      lastPlayerCount = live ? n : null;
      lastGuestCount = live && typeof guests === 'number' ? Math.min(guests, n) : null;
      if (pnEl) pnDraw();
      playersEl.classList.toggle('is-live', live);
      countEl.textContent = live ? n.toLocaleString() : '-';
      playersEl.title = !live ? 'Player count is offline right now'
        : plural2(n, 'person', 'people') + ' on Hub CLP right now' + (lastGuestCount ? ': ' + (n - lastGuestCount).toLocaleString() + ' signed in, ' + plural2(lastGuestCount, 'guest', 'guests') : '');
      playersEl.setAttribute('aria-label', playersEl.title + '. See who is playing');
    });
  }

  function statsData() {
    var S = window.SahurHubStats;
    var s = S.load();
    var gameMs = 0;
    var plays = 0;
    var played = [];
    Object.keys(s.games).forEach(function (id) {
      var r = s.games[id];
      var g = BY_ID[id];
      if (!r) return;
      gameMs += r.ms || 0;
      plays += r.plays || 0;
      if (!g) return; // an opsec that was removed from games.js: its time still counts, but it isn't listed
      if ((r.ms || 0) > 0 || (r.plays || 0) > 0) played.push({ game: g, ms: r.ms || 0, plays: r.plays || 0 });
    });
    played.sort(function (a, b) { return b.ms - a.ms || b.plays - a.plays; });

    // Last 7 days, oldest first (noon avoids daylight-saving surprises).
    var week = [];
    var weekMs = 0;
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - i);
      var ms = s.days[S.dayKey(d.getTime())] || 0;
      weekMs += ms;
      week.push({ ms: ms, today: i === 0, day: d.toLocaleDateString(undefined, { weekday: 'short' }) });
    }

    var streak = streakOf(s);
    var best = 0;
    var run = 0;
    var prev = null;
    Object.keys(s.days).sort().forEach(function (k) {
      var t = new Date(k + 'T12:00:00').getTime();
      run = prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = t;
    });
    best = Math.max(best, streak, s.best || 0);
    if (best > (s.best || 0)) { s.best = best; S.save(s); }

    var playable = GAMES.filter(function (g) { return g.url; });
    var tried = playable.filter(function (g) {
      var r = s.games[g.id];
      return r && ((r.plays || 0) > 0 || (r.ms || 0) > 0);
    }).length;

    return {
      first: s.first, siteMs: s.site, gameMs: gameMs, total: s.site + gameMs, plays: plays, played: played,
      todayMs: s.days[S.dayKey(Date.now())] || 0, week: week, weekMs: weekMs,
      streak: streak, best: best, tried: tried, playableCount: playable.length
    };
  }

  // Milestones. "goal" can be a number or depend on the data.
  var MILESTONES = [
    { icon: 'star', name: 'First hour', desc: 'Spend 1 hour on Hub CLP', time: true, value: function (d) { return d.total; }, goal: 3600e3 },
    { icon: 'star', name: '10 hours', desc: 'Spend 10 hours on Hub CLP', time: true, value: function (d) { return d.total; }, goal: 36000e3 },
    { icon: 'crown', name: '50 hours', desc: 'Spend 50 hours on Hub CLP', time: true, value: function (d) { return d.total; }, goal: 180000e3 },
    { icon: 'target', name: 'Explorer', desc: 'Try 3 different opsecs', value: function (d) { return d.tried; }, goal: 3 },
    { icon: 'gem', name: 'Completionist', desc: 'Try every opsec', value: function (d) { return d.tried; }, goal: function (d) { return Math.max(1, d.playableCount); } },
    { icon: 'bolt', name: 'On a roll', desc: 'Visit 3 days in a row', value: function (d) { return d.best; }, goal: 3 },
    { icon: 'bolt', name: 'Week streak', desc: 'Visit 7 days in a row', value: function (d) { return d.best; }, goal: 7 },
    { icon: 'crown', name: 'Month streak', desc: 'Visit 30 days in a row', value: function (d) { return d.best; }, goal: 30 },
    { icon: 'controller', name: '10 plays', desc: 'Press Play 10 times', value: function (d) { return d.plays; }, goal: 10 },
    { icon: 'controller', name: '100 plays', desc: 'Press Play 100 times', value: function (d) { return d.plays; }, goal: 100 },
    { icon: 'rocket', name: 'Marathon', desc: 'Play one opsec for 2 hours', time: true, value: function (d) { return d.played.length ? d.played[0].ms : 0; }, goal: 7200e3 }
  ];

  function statTile(label, value, extraClass, sub) {
    return '<div class="stat-tile' + (extraClass ? ' ' + extraClass : '') + '">' +
      '<span class="stat-label">' + escapeHtml(label) + '</span>' +
      '<span class="stat-value">' + escapeHtml(value) + '</span>' +
      (sub ? '<span class="stat-sub">' + escapeHtml(sub) + '</span>' : '') + '</div>';
  }

  function statsHtml() {
    var d = statsData();
    var since = new Date(d.first).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

    // Last 7 days: one bar per day, height relative to the busiest day.
    var max = Math.max.apply(null, d.week.map(function (w) { return w.ms; }));
    var chart = '<div class="wk-chart">' + d.week.map(function (w) {
      var pct = max > 0 ? Math.max(w.ms > 0 ? 3 : 0, Math.round(w.ms / max * 100)) : 0;
      return '<div class="wk-col' + (w.today ? ' is-today' : '') + (w.ms ? '' : ' is-zero') + '" tabindex="0" style="--h:' + pct + '%" aria-label="' + escapeHtml(w.day + ': ' + fmtTime(w.ms)) + '">' +
        '<span class="wk-tip">' + escapeHtml(fmtTime(w.ms)) + '</span><span class="wk-bar"></span></div>';
    }).join('') + '</div>' +
      '<div class="wk-days" aria-hidden="true">' + d.week.map(function (w) {
        return '<span class="wk-day' + (w.today ? ' is-today' : '') + '">' + escapeHtml(w.today ? 'Today' : w.day) + '</span>';
      }).join('') + '</div>';

    var top = d.played.length ? d.played[0].ms : 0;
    var mostPlayed = d.played.length
      ? '<div class="mp-list">' + d.played.map(function (p, i) {
          var g = p.game;
          return '<div class="mp-row" style="' + artStyle(g) + '">' +
            '<span class="mp-rank">' + (i + 1) + '</span>' +
            '<span class="list-icon">' + gameArt(g) + '</span>' +
            '<span class="mp-text"><span class="mp-title">' + escapeHtml(g.title) + '</span>' +
              '<span class="mp-sub">' + escapeHtml(plural2(p.plays, 'play', 'plays')) + '</span>' +
              '<span class="mp-bar"><span style="width:' + (top ? Math.round(p.ms / top * 100) : 0) + '%"></span></span></span>' +
            '<span class="mp-time">' + escapeHtml(fmtTime(p.ms)) + '</span></div>';
        }).join('') + '</div>'
      : '<p class="stats-empty">Play an opsec and it will show up here.</p>';

    var unlocked = 0;
    var badges = MILESTONES.map(function (m) {
      var value = m.value(d);
      var goal = typeof m.goal === 'function' ? m.goal(d) : m.goal;
      var done = value >= goal;
      if (done) unlocked++;
      var progress = done ? 'Unlocked' : (m.time ? fmtTime(value) + ' / ' + fmtTime(goal) : Math.min(value, goal) + ' / ' + goal);
      return '<div class="mile' + (done ? '' : ' is-locked') + '">' +
        '<span class="mile-icon">' + glyph(m.icon) + '</span>' +
        '<span class="mile-text"><span class="mile-name">' + escapeHtml(m.name) + '</span>' +
          '<span class="mile-desc">' + escapeHtml(m.desc) + '</span>' +
          '<span class="mile-prog">' + escapeHtml(progress) + '</span></span></div>';
    }).join('');

    var triedPct = d.playableCount ? Math.round(d.tried / d.playableCount * 100) : 0;

    return '<h2 class="sheet-title" id="sheet-title">Your stats</h2>' +
      '<p class="stats-since">On this device since ' + escapeHtml(since) + '</p>' +
      '<div class="stat-tiles">' +
        statTile('On Hub CLP', fmtTime(d.siteMs)) +
        statTile('In opsecs', fmtTime(d.gameMs)) +
        statTile('Total', fmtTime(d.total), 'is-main') +
      '</div>' +
      '<div class="stat-tiles">' +
        statTile('Today', fmtTime(d.todayMs)) +
        statTile('Last 7 days', fmtTime(d.weekMs)) +
        statTile('Streak', plural2(d.streak, 'day', 'days'), '', 'Best: ' + plural2(d.best, 'day', 'days')) +
      '</div>' +
      '<section class="set-group"><h3 class="set-title">Last 7 days</h3>' + chart + '</section>' +
      '<section class="set-group"><h3 class="set-title">Most played</h3>' + mostPlayed + '</section>' +
      '<section class="set-group"><h3 class="set-title">Opsecs tried</h3>' +
        '<div class="tried"><span class="tried-num">' + d.tried + '<small> of ' + d.playableCount + '</small></span>' +
        '<span class="tried-sub">' + escapeHtml(plural2(d.plays, 'play', 'plays') + ' in total') + '</span></div>' +
        '<div class="tried-bar"><span style="width:' + triedPct + '%"></span></div>' +
      '</section>' +
      '<section class="set-group"><h3 class="set-title">Milestones <span class="set-count">' + unlocked + ' of ' + MILESTONES.length + '</span></h3>' +
        '<div class="miles">' + badges + '</div>' +
      '</section>' +
      '<p class="stats-note">Time counts while Hub CLP, or an opsec opened in about:blank or Hub CLP mode, is on screen. ' +
        'Opsecs opened in a normal new tab only count as plays. Stats are saved on this device. ' +
        'If you’re signed in to Hub CLP Chat, your time from before 3 December 2026 is also sent once for the Leaderboards.</p>' +
      '<button class="btn btn-tinted stats-reset" type="button" data-stats-reset>Reset stats</button>';
  }

  function renderStats() {
    var top = sheetBody.scrollTop;
    sheetBody.innerHTML = statsHtml();
    sheetBody.scrollTop = top;
    if (statsResetArmed) armResetButton();
  }

  function stopStatsRefresh() {
    clearInterval(statsTimer);
    statsTimer = 0;
    clearTimeout(statsResetArmed);
    statsResetArmed = 0;
  }

  function openStats() {
    if (!window.SahurHubStats) return;
    lastFocus = document.activeElement;
    state.sheetGame = null;
    state.settingsOpen = false;
    state.statsOpen = true;
    state.leaderboardOpen = false;
    stopLeaderboardRefresh();
    sheet.classList.remove('is-settings', 'is-leaderboard');
    sheet.classList.add('is-stats');
    sheet.style.removeProperty('translate');
    stopStatsRefresh();
    sheetBody.innerHTML = statsHtml();
    updateStreakChip();
    showSheet();
    // Keep the numbers ticking while it is open (stats.js saves about every 10 seconds).
    statsTimer = setInterval(function () { if (state.statsOpen) renderStats(); }, 5000);
  }

  function armResetButton() {
    var btn = sheetBody.querySelector('[data-stats-reset]');
    if (!btn) return;
    btn.classList.add('is-armed');
    btn.textContent = 'Tap again to reset everything';
  }

  // Reset needs two taps so it can't happen by accident.
  function onStatsReset() {
    if (!statsResetArmed) {
      armResetButton();
      statsResetArmed = setTimeout(function () {
        statsResetArmed = 0;
        var btn = sheetBody.querySelector('[data-stats-reset]');
        if (btn) { btn.classList.remove('is-armed'); btn.textContent = 'Reset stats'; }
      }, 4000);
      return;
    }
    clearTimeout(statsResetArmed);
    statsResetArmed = 0;
    window.SahurHubStats.reset();
    window.SahurHubStats.markVisit();
    renderStats();
    updateStreakChip();
    showToast('Stats reset');
  }

  // ---------------------------------------------------------------------------
  // Leaderboards (added 2026-12-03, where Desktop Mode used to be): who has spent the most
  // time on Hub CLP, in opsecs and in total. The chat server counts the time from the
  // Player Count pings (presence.js) of people signed in to Hub CLP Chat and works out the
  // lists; this part only shows them, in the same sheet as Stats.
  // ---------------------------------------------------------------------------

  var LB_KINDS = [
    { id: 'total', label: 'Total' },
    { id: 'site', label: 'Hub CLP' },
    { id: 'games', label: 'Opsecs' }
  ];
  var LB_PERIODS = [
    { id: 'all', label: 'All time' },
    { id: 'week', label: 'This week' }
  ];
  var LB_REFRESH_MS = 30000;
  var LB_GAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/; // the server's rule for opsec ids
  var LB_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  var LB_AVATAR_RE = /^\/[a-z0-9_\-\/.]+$/i;
  // Opsecs people can play (so they can have time), A to Z, for the opsec picker.
  var LB_GAMES = GAMES.filter(function (g) { return g.url && LB_GAME_RE.test(g.id); })
    .sort(function (a, b) { return a.title.localeCompare(b.title); });
  var lb = {
    kind: 'total',  // total, site or games
    game: '',       // with games: '' for all opsecs, or one opsec's id
    period: 'all',
    cache: {},      // "board|period" -> the server's last answer, so switching back is instant
    failed: false,  // the board on screen could not load at all
    stale: false,   // a refresh failed, so the list on screen may be old
    seq: 0,         // only the newest request may change what is shown
    timer: 0,
    shown: '',      // what the list shows now (skips redrawing the same thing every 30 s)
    signedIn: false,
    token: '',      // the sign-in that "hidden" belongs to
    hidden: null,   // the person's own "Show me" choice; null until the server says
    saving: false
  };

  // The same chat sign-in that chat.js and presence.js use.
  function lbAuth() {
    var token = storage.getRaw('sahurhub.chat.session');
    var device = storage.getRaw('sahurhub.chat.device');
    return token && /^[a-f0-9]{64}$/.test(device || '') ? { token: token, device: device } : null;
  }

  function lbBoard() { return lb.kind === 'games' && lb.game ? 'game:' + lb.game : lb.kind; }
  function lbKey() { return lbBoard() + '|' + lb.period; }
  function lbBase() { return window.SahurHubPlayers && window.SahurHubPlayers.base || ''; }

  // "12h 5m", "45m" or "under a minute".
  function lbTime(ms) {
    var mins = Math.floor(Math.max(0, ms || 0) / 60000);
    if (mins < 1) return 'under a minute';
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm';
  }

  function lbHeading() {
    var what = lb.kind === 'total' ? 'Total' : lb.kind === 'site' ? 'Hub CLP' : (lb.game && BY_ID[lb.game] ? BY_ID[lb.game].title : 'All opsecs');
    return what + (lb.period === 'week' ? ', this week' : ', all time');
  }

  function lbDesc() {
    if (lb.kind === 'total') return 'All time on Hub CLP and in opsecs added together.';
    if (lb.kind === 'site') return 'Time on the Hub CLP page itself, not in opsecs.';
    return lb.game && BY_ID[lb.game] ? 'Time playing ' + BY_ID[lb.game].title + '.' : 'Time in every opsec added together.';
  }

  // Sent as plain text (like presence.js) so the browser doesn't need an extra permission check.
  function lbPost(path, body) {
    var base = lbBase();
    if (!base) return Promise.reject(new Error('No server address'));
    return fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body),
      credentials: 'omit', cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) {
          var err = new Error(d && d.error ? d.error : 'Request failed');
          err.status = r.status;
          throw err;
        }
        return d;
      });
    });
  }

  function lbSegHtml(attr, list, current, label) {
    return '<div class="seg seg-full" role="group" aria-label="' + escapeHtml(label) + '">' +
      list.map(function (o) {
        return '<button class="seg-btn" type="button" ' + attr + '="' + o.id + '" aria-pressed="' + (o.id === current) + '">' + escapeHtml(o.label) + '</button>';
      }).join('') + '</div>';
  }

  // The parts that stay put; renderLb() fills in the rest, so focus never jumps on a refresh.
  function leaderboardHtml() {
    return '<h2 class="sheet-title" id="sheet-title">Leaderboards</h2>' +
      '<p class="stats-since">Who has spent the most time on Hub CLP.</p>' +
      '<div class="lb-controls">' +
        lbSegHtml('data-lb-kind', LB_KINDS, lb.kind, 'Leaderboard') +
        '<div class="lb-pick" id="lb-pick"' + (lb.kind === 'games' ? '' : ' hidden') + '>' +
          '<select class="lb-select" id="lb-game" aria-label="Opsec">' +
            '<option value="">All opsecs</option>' +
            LB_GAMES.map(function (g) {
              return '<option value="' + escapeHtml(g.id) + '"' + (g.id === lb.game ? ' selected' : '') + '>' + escapeHtml(g.title) + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        lbSegHtml('data-lb-period', LB_PERIODS, lb.period, 'Time period') +
      '</div>' +
      '<p class="lb-desc" id="lb-desc"></p>' +
      '<section class="set-group">' +
        '<h3 class="set-title lb-heading" id="lb-heading" tabindex="-1"></h3>' +
        '<ol class="lb-list" id="lb-list" role="list" aria-labelledby="lb-heading"></ol>' +
        // Always on the page (even when empty) so screen readers hear loading and errors.
        '<p class="lb-msg" id="lb-msg" role="status"></p>' +
        '<button class="btn btn-tinted lb-retry" id="lb-retry" type="button" data-lb-retry hidden>Try again</button>' +
        '<div class="lb-you" id="lb-you" hidden></div>' +
      '</section>' +
      '<section class="set-group lb-account" id="lb-account"></section>' +
      '<p class="stats-note">Time counts while Hub CLP or an opsec is open on your screen and you’re signed in. ' +
        'Time from before 3 December 2026 comes from Stats on your device (the one with the most time, if you use a few) and counts for All time. ' +
        'Opsecs opened in a normal new tab don’t count.</p>';
  }

  function lbColor(c) { return LB_COLOR_RE.test(String(c || '')) ? String(c) : '#7b8794'; }

  // Dark letters on light colours, so the first letter on an avatar can always be read.
  function lbInk(hex) {
    var h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#16161c' : '#ffffff';
  }

  // Names are typed by people, so everything from them goes through escapeHtml.
  function lbRowHtml(r, i, mine) {
    var name = String(r.display || r.name || 'Someone');
    var color = lbColor(r.color);
    var first = Array.from(name.trim() || '?')[0].toUpperCase();
    var pic = typeof r.avatar === 'string' && LB_AVATAR_RE.test(r.avatar) && r.avatar.indexOf('..') === -1
      ? '<img src="' + escapeHtml(lbBase() + r.avatar) + '" alt="" loading="lazy" decoding="async" crossorigin="anonymous" draggable="false">'
      : '';
    var rank = typeof r.rank === 'number' && r.rank > 0 ? Math.floor(r.rank) : i + 1;
    var handle = r.name && r.display && String(r.display) !== String(r.name)
      ? '<span class="lb-handle"><span class="lb-sr">, </span>@' + escapeHtml(r.name) + '</span>' : '';
    return '<li class="lb-row' + (rank <= 3 ? ' is-top is-top' + rank : '') + (mine ? ' is-me' : '') + '">' +
      '<span class="lb-rank"><span class="lb-sr">Rank </span>' + rank + '<span class="lb-sr">, </span></span>' +
      '<span class="lb-av" style="--av:' + color + ';color:' + lbInk(color) + '" aria-hidden="true"><span>' + escapeHtml(first) + '</span>' + pic + '</span>' +
      '<span class="lb-who"><span class="lb-name"><span class="lb-name-text">' + escapeHtml(name) + '</span>' +
        (mine ? '<span class="lb-me-tag"><span class="lb-sr">, </span>You</span>' : '') + '</span>' + handle + '</span>' +
      '<span class="lb-time"><span class="lb-sr">, </span>' + escapeHtml(lbTime(r.ms)) + '</span>' +
    '</li>';
  }

  // The list, the message under it and the "You" line, for the board that is picked.
  function renderLb() {
    if (!state.leaderboardOpen) return;
    var list = $('lb-list');
    if (!list) return;
    sheetBody.querySelectorAll('[data-lb-kind]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lb-kind') === lb.kind)); });
    sheetBody.querySelectorAll('[data-lb-period]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lb-period') === lb.period)); });
    $('lb-pick').hidden = lb.kind !== 'games';
    $('lb-heading').textContent = lbHeading();
    $('lb-desc').textContent = lbDesc();

    var d = lb.cache[lbKey()] || null;
    var msg = $('lb-msg');
    var retry = $('lb-retry');
    var you = $('lb-you');
    var me = d && d.me && typeof d.me === 'object' ? d.me : null;
    var rows = d && Array.isArray(d.rows) ? d.rows : [];
    var meRank = me && !me.hidden && typeof me.rank === 'number' ? me.rank : null;

    var shownAs = d ? 'list' : lb.failed ? 'error' : 'loading';
    var sig = shownAs + '|' + lbKey() + '|' + (d ? JSON.stringify([rows, me]) : '');
    if (sig !== lb.shown) {
      var retryHadFocus = document.activeElement === retry;
      lb.shown = sig;
      var inList = false;
      list.innerHTML = rows.map(function (r, i) {
        var mine = meRank !== null && (typeof r.rank === 'number' ? r.rank : i + 1) === meRank;
        if (mine) inList = true;
        return lbRowHtml(r, i, mine);
      }).join('');
      // A picture that fails to load leaves the coloured circle with the first letter.
      list.querySelectorAll('img').forEach(function (img) { img.addEventListener('error', function () { img.remove(); }); });

      you.hidden = true;
      you.innerHTML = '';
      if (me) {
        var line = '';
        if (me.hidden) line = '<p>You’re hidden from the leaderboards. Your time still counts' + (me.ms > 0 ? ' (' + escapeHtml(lbTime(me.ms)) + ' here)' : '') + '.</p>';
        else if (meRank === null) line = '<p>You’re not on this board yet.</p>';
        else if (!inList) {
          line = '<span class="lb-you-label">You<span class="lb-sr">, </span></span>' +
            '<span class="lb-you-rank">Rank ' + meRank + '<span class="lb-sr">, </span></span>' +
            '<span class="lb-you-time">' + escapeHtml(lbTime(me.ms)) + '</span>';
        }
        if (line) { you.innerHTML = line; you.hidden = false; }
      }
      retry.hidden = shownAs !== 'error';
      // Try again hides itself once pressed; move focus to the board's heading so it isn't lost.
      if (retryHadFocus && retry.hidden) $('lb-heading').focus({ preventScroll: true });
    }

    var text = '';
    if (shownAs === 'loading') text = 'Loading the leaderboard...';
    else if (shownAs === 'error') text = 'Leaderboards can’t load right now. Check your connection and try again.';
    else if (!rows.length) text = 'No one is on this board yet.';
    else if (lb.stale) text = 'Can’t refresh right now, so this list may be out of date.';
    if (msg.textContent !== text) msg.textContent = text;
    msg.classList.toggle('is-loading', shownAs === 'loading');
  }

  // The "Show me on the leaderboards" switch, or how to get on them.
  function syncLbAccount() {
    var box = $('lb-account');
    if (!box || !state.leaderboardOpen) return;
    var mode = lb.signedIn ? 'in' : 'out';
    if (box.getAttribute('data-mode') !== mode) {
      box.setAttribute('data-mode', mode);
      box.innerHTML = lb.signedIn
        ? '<span class="lb-label" id="lb-show-label">Show me on the leaderboards</span>' +
          '<div class="seg seg-full" role="group" aria-labelledby="lb-show-label">' +
            '<button class="seg-btn" type="button" data-lb-show="on">On</button>' +
            '<button class="seg-btn" type="button" data-lb-show="off">Off</button>' +
          '</div>' +
          '<p class="set-note" id="lb-show-note"></p>'
        : '<p class="lb-signin-text">Sign in to Hub CLP Chat to get on the leaderboards.</p>' +
          '<button class="btn btn-primary lb-signin" type="button" data-lb-chat>Open chat</button>';
    }
    if (!lb.signedIn) return;
    var known = lb.hidden !== null;
    // aria-disabled rather than disabled, so a focused button keeps its focus while saving.
    box.querySelectorAll('[data-lb-show]').forEach(function (b) {
      var off = b.getAttribute('data-lb-show') === 'off';
      b.setAttribute('aria-pressed', String(known && off === lb.hidden));
      b.setAttribute('aria-disabled', String(!known || lb.saving));
    });
    $('lb-show-note').textContent = !known ? 'Checking your account...'
      : lb.hidden ? 'You’re hidden. Your time still counts, so it’s all there if you switch this back on.'
      : 'Everyone can see your name, picture and time here.';
  }

  // quiet: a timed refresh, which keeps the list on screen while it asks.
  function loadLeaderboard(quiet) {
    if (!state.leaderboardOpen) return;
    var key = lbKey();
    var seq = ++lb.seq;
    if (!quiet) { lb.failed = false; lb.stale = false; renderLb(); }
    var auth = lbAuth();
    var body = { board: lbBoard(), period: lb.period };
    if (auth) { body.token = auth.token; body.device = auth.device; }
    lbPost('/api/leaderboard', body).then(function (d) {
      if (!d || !Array.isArray(d.rows)) throw new Error('Unexpected answer');
      var old = lb.cache[key];
      if (!old || (d.updated || 0) >= (old.updated || 0)) lb.cache[key] = d;
      if (seq !== lb.seq || !state.leaderboardOpen) return;
      lb.failed = false;
      lb.stale = false;
      // "me" only comes back for a real sign-in; without it the saved sign-in has run out.
      // Each answer also notices signing in or out of the chat while this is open.
      lb.signedIn = !!(auth && d.me);
      lb.token = auth ? auth.token : '';
      lb.hidden = d.me ? !!d.me.hidden : null;
      renderLb();
      syncLbAccount();
    }).catch(function () {
      if (seq !== lb.seq || !state.leaderboardOpen) return;
      if (lb.cache[key]) lb.stale = true; else lb.failed = true;
      renderLb();
    });
  }

  function stopLeaderboardRefresh() {
    clearInterval(lb.timer);
    lb.timer = 0;
  }

  // Time from before the leaderboards started (3 December 2026) was only counted by Stats on
  // each device. A signed-in device sends those totals once, so the all-time boards start from
  // everyone's real time. The server checks them against the daily totals and leaves out days
  // it counted itself; an account keeps its biggest import, so sending from several devices
  // never adds up. Resolves true if the boards changed.
  var LB_IMPORTED_KEY = 'sahurhub.lbImported';
  var lbImporting = null;
  function lbImportStats() {
    if (lbImporting) return lbImporting;
    var auth = lbAuth();
    if (!auth || !window.SahurHubStats || storage.getRaw(LB_IMPORTED_KEY) === '1') return Promise.resolve(false);
    var s = window.SahurHubStats.load();
    var games = {};
    Object.keys(s.games).forEach(function (id) {
      var ms = s.games[id] && s.games[id].ms;
      if (ms > 0 && LB_GAME_RE.test(id)) games[id] = Math.floor(ms);
    });
    var days = {};
    Object.keys(s.days).forEach(function (k) { if (s.days[k] > 0) days[k] = Math.floor(s.days[k]); });
    // Nothing counted on this device: nothing to send.
    if (!(s.site > 0) && !Object.keys(games).length) { storage.setRaw(LB_IMPORTED_KEY, '1'); return Promise.resolve(false); }
    lbImporting = lbPost('/api/leaderboard/import', { token: auth.token, device: auth.device, site: Math.floor(s.site), games: games, days: days })
      .then(function (d) { storage.setRaw(LB_IMPORTED_KEY, '1'); return !!(d && d.changed); })
      .catch(function (err) {
        // A bad request won't get better, so don't send it again. Anything else (offline,
        // signed out, maintenance) tries again next time.
        if (err && err.status === 400) storage.setRaw(LB_IMPORTED_KEY, '1');
        return false;
      })
      .then(function (changed) { lbImporting = null; return changed; });
    return lbImporting;
  }

  function openLeaderboard() {
    lastFocus = document.activeElement;
    state.sheetGame = null;
    state.settingsOpen = false;
    state.statsOpen = false;
    state.leaderboardOpen = true;
    stopStatsRefresh();
    stopLeaderboardRefresh();
    sheet.classList.remove('is-settings', 'is-stats');
    sheet.classList.add('is-leaderboard');
    sheet.style.removeProperty('translate');
    var auth = lbAuth();
    // Keep the last known "Show me" choice only if it is still the same sign-in.
    if (!auth || auth.token !== lb.token) lb.hidden = null;
    lb.token = auth ? auth.token : '';
    lb.signedIn = !!auth;
    lb.saving = false;
    lb.shown = '';
    sheetBody.innerHTML = leaderboardHtml();
    renderLb();
    syncLbAccount();
    showSheet();
    loadLeaderboard(false);
    // Past Stats not sent yet (say, signed in to the chat since this page opened): send them,
    // then show the boards again with them in.
    lbImportStats().then(function (changed) {
      if (!changed || !state.leaderboardOpen) return;
      // Every all-time list changed. Keep the one on screen until the new one comes.
      var current = lb.cache[lbKey()];
      lb.cache = {};
      if (current) lb.cache[lbKey()] = current;
      loadLeaderboard(true);
    });
    // Fresh numbers every 30 seconds while it is open (not while the tab is in the background).
    lb.timer = setInterval(function () {
      if (state.leaderboardOpen && document.visibilityState === 'visible') loadLeaderboard(true);
    }, LB_REFRESH_MS);
  }

  function setLbKind(kind) {
    if (kind === lb.kind || !LB_KINDS.some(function (k) { return k.id === kind; })) return;
    lb.kind = kind;
    loadLeaderboard(false);
  }

  function setLbGame(id) {
    id = id && LB_GAME_RE.test(id) && BY_ID[id] ? id : '';
    if (id === lb.game) return;
    lb.game = id;
    loadLeaderboard(false);
  }

  function setLbPeriod(period) {
    if (period === lb.period || !LB_PERIODS.some(function (p) { return p.id === period; })) return;
    lb.period = period;
    loadLeaderboard(false);
  }

  function setLbHidden(hidden) {
    if (lb.saving || lb.hidden === null || hidden === lb.hidden) return;
    var auth = lbAuth();
    if (!auth) { lb.signedIn = false; syncLbAccount(); return; }
    lb.saving = true;
    syncLbAccount();
    lbPost('/api/leaderboard/visibility', { token: auth.token, device: auth.device, hidden: hidden }).then(function (d) {
      lb.saving = false;
      lb.hidden = !!(d && d.hidden);
      // Every list changes when someone hides or shows. Keep the one on screen until the new one comes.
      var current = lb.cache[lbKey()];
      lb.cache = {};
      if (current) lb.cache[lbKey()] = current;
      showToast(lb.hidden ? 'You’re hidden from the leaderboards' : 'You’re on the leaderboards');
      if (!state.leaderboardOpen) return;
      syncLbAccount();
      loadLeaderboard(true);
      // The server may keep a list for up to 15 seconds, so ask once more after that.
      setTimeout(function () { if (state.leaderboardOpen) loadLeaderboard(true); }, 16000);
    }).catch(function (err) {
      lb.saving = false;
      if (err && err.status === 403) {
        lb.signedIn = false;
        showToast('Sign in to Hub CLP Chat again to change this.');
      } else {
        showToast('That didn’t save. Check your connection and try again.');
      }
      syncLbAccount();
    });
  }

  // "Open chat" under the leaderboards, for people who aren't signed in yet.
  function lbOpenChat() {
    closeSheet();
    chatBtn.classList.add('is-loading');
    loadChat().then(function (m) {
      chatBtn.classList.remove('is-loading');
      m.open(chatBtn);
    }).catch(function () {
      chatBtn.classList.remove('is-loading');
      showToast('The chat could not load. Check your connection.');
    });
  }

  // ---------------------------------------------------------------------------
  // Rendering: cards, grids, rows
  // ---------------------------------------------------------------------------

  function favButtonState(btn, id) {
    var fav = isFavorite(id);
    btn.classList.toggle('is-fav', fav);
    btn.setAttribute('aria-pressed', fav ? 'true' : 'false');
    var game = BY_ID[id];
    btn.setAttribute('aria-label', (fav ? 'Remove ' : 'Add ') + game.title + (fav ? ' from favorites' : ' to favorites'));
    btn.innerHTML = '<span data-icon="heart">' + uiIcon('heart', fav) + '</span>';
  }

  function highlightTitle(title, terms) {
    if (!terms || !terms.length) return escapeHtml(title);
    var lower = normalize(title);
    var marks = new Array(title.length).fill(false);
    terms.forEach(function (t) {
      if (!t) return;
      var from = 0;
      var idx;
      while ((idx = lower.indexOf(t, from)) !== -1) {
        for (var i = idx; i < idx + t.length && i < marks.length; i++) marks[i] = true;
        from = idx + t.length;
      }
    });
    var out = '';
    var open = false;
    for (var i = 0; i < title.length; i++) {
      if (marks[i] && !open) { out += '<mark>'; open = true; }
      if (!marks[i] && open) { out += '</mark>'; open = false; }
      out += escapeHtml(title[i]);
    }
    if (open) out += '</mark>';
    return out;
  }

  // A small copy of the cover for cards, the rail and lists (thumbs/<id>.jpg, 720 wide). If an
  // opsec has none, the full cover is used instead (setupEvents, "error").
  function thumbImg(g, cls) {
    return '<img class="' + cls + '" src="' + escapeHtml(g.thumb) + '" data-full="' + escapeHtml(g.cover) + '" alt="" decoding="async" draggable="false">';
  }
  function smallArt(g) { return g.cover ? thumbImg(g, 'cover') : glyph(g.icon); }

  // The NEW label only means something while most opsecs don't have it.
  var SHOW_NEW = GAMES.filter(function (g) { return g.isNew; }).length * 2 <= GAMES.length;

  // hover.js tilts .card-art, slides .cover and moves .card-shine.
  function createCard(g) {
    var card = document.createElement('div');
    card.className = 'card';
    card.dataset.id = g.id;
    card.setAttribute('style', artStyle(g));
    var badges = '';
    if (g.isNew && SHOW_NEW) badges += '<span class="badge badge-new">New</span>';
    if (!g.url) badges += '<span class="badge">Soon</span>';
    if (g.url) badges += playingHtml(g.id);
    // Play button on the picture: shows on hover and goes straight into the game.
    var playBtn = g.url
      ? '<button class="card-play" type="button" data-play="' + escapeHtml(g.id) + '" aria-label="' + escapeHtml('Play ' + g.title) + '">' + uiIcon('play') + '<span>Play</span></button>'
      : '';
    card.innerHTML =
      '<button class="card-hit" type="button" data-open="' + escapeHtml(g.id) + '" aria-label="' + escapeHtml(g.title + ', ' + g.category + '. Open details') + '"></button>' +
      '<div class="card-art">' + smallArt(g) + '<span class="card-shine" aria-hidden="true"></span>' + playBtn +
        '<button class="fav-btn" type="button" data-fav="' + escapeHtml(g.id) + '"></button></div>' +
      '<div class="card-body">' +
        '<h3 class="card-title"></h3>' +
        '<div class="card-meta"><span>' + escapeHtml(g.category) + '</span>' + badges + '</div>' +
      '</div>';
    favButtonState(card.querySelector('.fav-btn'), g.id);
    return card;
  }

  var gridCaches = new WeakMap();

  // Show `games` in `grid`. Reuses card elements and animates them:
  // entering = staggered rise-in, otherwise cards glide to their new spots.
  function updateGrid(grid, games, opts) {
    opts = opts || {};
    var cache = gridCaches.get(grid);
    if (!cache) { cache = new Map(); gridCaches.set(grid, cache); }
    var animate = !reduceMotion();
    var first = new Map();
    if (animate && !opts.entering) {
      Array.prototype.forEach.call(grid.children, function (child) {
        first.set(child.dataset.id, child.getBoundingClientRect());
      });
    }
    var cards = games.map(function (g) {
      var card = cache.get(g.id);
      if (!card) { card = createCard(g); cache.set(g.id, card); }
      else favButtonState(card.querySelector('.fav-btn'), g.id);
      card.querySelector('.card-title').innerHTML = highlightTitle(g.title, opts.highlight);
      return card;
    });
    grid.replaceChildren.apply(grid, cards);
    if (!animate) return;
    var enterIndex = 0;
    cards.forEach(function (card) {
      var before = first.get(card.dataset.id);
      if (before) {
        var after = card.getBoundingClientRect();
        var dx = before.left - after.left;
        var dy = before.top - after.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          card.animate(
            [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }],
            { duration: 620, easing: SPRING }
          );
        }
      } else {
        card.animate(
          [
            { opacity: 0, transform: 'perspective(800px) translateY(28px) rotateX(16deg) scale(.92)' },
            { opacity: 1, transform: 'none' }
          ],
          { duration: 760, delay: Math.min(enterIndex++, 14) * 45, easing: EASE_SOFT, fill: 'backwards' }
        );
      }
    });
  }

  // Category chips, with a pill that slides to the selected chip.
  function renderChips(container) {
    container.innerHTML = '<span class="chip-pill" aria-hidden="true"></span>' + CATEGORIES.map(function (c) {
      return '<button class="chip" type="button" data-category="' + escapeHtml(c) + '" aria-pressed="' + (c === state.category) + '"><span>' + escapeHtml(c) + '</span></button>';
    }).join('');
  }

  function placePill(container, animate) {
    var pill = container.querySelector('.chip-pill');
    var sel = container.querySelector('.chip[aria-pressed="true"]');
    if (!pill || !sel || !sel.offsetWidth) return;
    if (!animate) pill.classList.add('no-anim');
    pill.style.width = sel.offsetWidth + 'px';
    pill.style.transform = 'translate(' + sel.offsetLeft + 'px,' + sel.offsetTop + 'px)';
    if (!animate) {
      pill.getBoundingClientRect();
      pill.classList.remove('no-anim');
    }
  }

  function syncChips(animate) {
    document.querySelectorAll('.chip').forEach(function (chip) {
      chip.setAttribute('aria-pressed', chip.dataset.category === state.category ? 'true' : 'false');
    });
    document.querySelectorAll('.chips').forEach(function (c) { placePill(c, animate); });
  }

  function inCategory(g) { return state.category === 'All' || g.category === state.category; }

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // ---------------------------------------------------------------------------
  // The big picture (hero) and the row of covers under it (rail)
  // ---------------------------------------------------------------------------

  var heroEl = $('hero');
  var heroImgs = heroEl.querySelectorAll('.hero-move img');
  var heroTop = 0;
  var heroGame = null;
  var heroTimer = 0;
  var railEl = $('rail');

  // Featured opsecs first (featured in games.js; a number puts one earlier), then what this
  // browser played last, then the rest in games.js order.
  function railGames() {
    var list = GAMES.filter(function (g) { return g.featured; })
      .map(function (g, i) { return { g: g, i: i }; })
      .sort(function (a, b) { return (a.g.featuredOrder - b.g.featuredOrder) || (a.i - b.i); })
      .map(function (x) { return x.g; });
    state.recent.map(function (r) { return BY_ID[r.id]; }).concat(GAMES).forEach(function (g) {
      if (g && list.indexOf(g) === -1) list.push(g);
    });
    return list;
  }

  function renderRail() {
    railEl.innerHTML = railGames().map(function (g) {
      return '<button class="rail-item" type="button" data-hero="' + escapeHtml(g.id) + '" style="' + artStyle(g) + '" aria-pressed="' + (g === heroGame) + '" aria-label="' + escapeHtml(g.title) + '">' +
        (g.cover ? thumbImg(g, '') : glyph(g.icon)) + (g.url ? playingHtml(g.id) : '') + '<span class="auto-bar" aria-hidden="true"></span></button>';
    }).join('');
    syncRail();
  }
  // The arrows at the ends only show while there is more that way.
  function syncRail() {
    var left = railEl.scrollLeft;
    $('rail-wrap').classList.toggle('more-back', left > 8);
    $('rail-wrap').classList.toggle('more-on', left < railEl.scrollWidth - railEl.clientWidth - 8);
  }

  function heroMeta(g) {
    var last = state.recent.filter(function (r) { return r.id === g.id; })[0];
    return '<span>' + escapeHtml(g.category) + '</span>' + (g.url ? playingHtml(g.id) : '<span>Coming soon</span>') +
      (last ? '<span>Played ' + escapeHtml(timeAgo(last.t).replace(/^./, function (c) { return c.toLowerCase(); })) + '</span>' : '');
  }
  function syncHeroFav() {
    var btn = heroEl.querySelector('.btn-fav');
    if (!btn || !heroGame) return;
    var fav = isFavorite(heroGame.id);
    btn.classList.toggle('is-fav', fav);
    btn.setAttribute('aria-pressed', fav ? 'true' : 'false');
    btn.setAttribute('aria-label', (fav ? 'Remove ' : 'Add ') + heroGame.title + (fav ? ' from favorites' : ' to favorites'));
    btn.innerHTML = '<span data-icon="heart">' + uiIcon('heart', fav) + '</span>';
  }

  // Show an opsec in the big picture. follow: also bring its cover into view in the rail.
  function showHero(g, follow) {
    clearTimeout(heroTimer);
    if (!g) return;
    if (g !== heroGame) {
      var first = !heroGame;
      heroGame = g;
      heroEl.style.setProperty('--c1', g.c1);
      setAmbient();

      // The small copy shows at once (the rail already loaded it); the sharp one takes over when it is ready.
      var old = heroImgs[heroTop];
      var pic = heroImgs[heroTop ^= 1];
      pic.style.zIndex = 1;
      old.style.zIndex = 0;
      pic.classList.add('on');
      old.classList.remove('on');
      if (g.cover) {
        pic.src = g.thumb;
        var sharp = new Image();
        sharp.src = g.cover;
        sharp.decode().then(function () { if (heroGame === g) pic.src = g.cover; }).catch(function () {});
      } else pic.removeAttribute('src');

      var title = $('hero-title');
      title.setAttribute('aria-label', g.title);
      title.innerHTML = g.title.split(' ').map(function (w) {
        return '<span class="w" aria-hidden="true">' + Array.from(w).map(function (c) { return '<span class="l">' + escapeHtml(c) + '</span>'; }).join('') + '</span>';
      }).join(' ');
      $('hero-desc').textContent = g.description;
      $('hero-acts').innerHTML =
        '<button class="btn btn-light" type="button" data-play="' + escapeHtml(g.id) + '" data-pull><span data-icon="play">' + uiIcon('play') + '</span>Play</button>' +
        '<button class="btn btn-ghost" type="button" data-open="' + escapeHtml(g.id) + '" data-pull>Details</button>' +
        '<button class="btn btn-ghost btn-fav" type="button" data-fav-hero="' + escapeHtml(g.id) + '" data-pull></button>';
      syncHeroFav();
      railEl.querySelectorAll('[data-hero]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.hero === g.id ? 'true' : 'false'); });

      // The picture slowly moves closer while it is shown, like a film camera (2026-12-13).
      // On its own property (scale), so it adds to the other moves instead of replacing them.
      if (!reduceMotion() && pic.animate) {
        if (pic.kenBurns) pic.kenBurns.cancel();
        try { pic.kenBurns = pic.animate([{ scale: '1' }, { scale: '1.08' }], { duration: 14000, easing: 'cubic-bezier(.3,0,.45,1)', fill: 'forwards' }); } catch (e) { /* ignore */ }
      }
      if (!first && !reduceMotion()) {
        pic.animate([{ opacity: 0, transform: 'scale(1.14)' }, { opacity: 1, transform: 'none' }], { duration: 700, easing: EASE_OUT });
        old.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 700 });
        title.querySelectorAll('.l').forEach(function (l, i) {
          l.animate([{ opacity: 0, transform: 'translateY(.7em) rotate(9deg)' }, { opacity: 1, transform: 'none' }],
            { duration: 560, delay: i * 18, easing: SPRING, fill: 'backwards' });
        });
        [$('hero-meta'), $('hero-desc')].forEach(function (el, i) {
          el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
            { duration: 460, delay: 70 + i * 50, easing: EASE_SOFT, fill: 'backwards' });
        });
      }
      scheduleCapture(800);
    }
    $('hero-meta').innerHTML = heroMeta(g);
    if (follow) {
      var b = railEl.querySelector('[aria-pressed="true"]');
      if (b) railEl.scrollTo({ left: b.offsetLeft - (railEl.clientWidth - b.offsetWidth) / 2, behavior: reduceMotion() ? 'auto' : 'smooth' });
    }
  }

  // The big picture plays by itself (2026-12-13): every 8 seconds it moves on to the next opsec
  // in the row, like a trailer. A thin bar on the chosen small cover shows the time left. That
  // bar is a CSS animation, so it costs nothing while it runs, and its end is what moves on.
  // It waits while the mouse or the keyboard is on the big picture or the row, while anything is
  // open over the page, while the page is scrolled down or in a background tab. Off with
  // "reduce motion" and on touch screens, where there is no mouse to show it what to wait for.
  var autoHold = { pointer: false, focus: false };
  function heroAutoOn() { return finePointer.matches && !reduceMotion(); }
  function heroAutoWait() {
    return document.hidden || state.view !== 'home' || state.searchOpen || sheetIsOpen() || !!pnEl || !!patchEl ||
      !!(chatModule && chatModule.isOpen && chatModule.isOpen()) || autoHold.pointer || autoHold.focus ||
      app.scrollTop > heroEl.offsetHeight * 0.6;
  }
  function syncHeroAuto() {
    var wrap = $('rail-wrap');
    var on = heroAutoOn();
    wrap.classList.toggle('auto-off', !on);
    wrap.classList.toggle('auto-wait', on && heroAutoWait());
  }
  function setupHeroAuto() {
    var wrap = $('rail-wrap');
    [heroEl, wrap].forEach(function (el) {
      el.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { autoHold.pointer = true; syncHeroAuto(); } });
      el.addEventListener('pointerleave', function (e) {
        if (e.pointerType !== 'mouse') return;
        // Going straight from the big picture to the row (or back) still counts as on them.
        var to = e.relatedTarget;
        autoHold.pointer = !!(to && to.closest && to.closest('#hero, #rail-wrap'));
        syncHeroAuto();
      });
      el.addEventListener('focusin', function () { autoHold.focus = true; syncHeroAuto(); });
      el.addEventListener('focusout', function (e) {
        autoHold.focus = !!(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#hero, #rail-wrap'));
        syncHeroAuto();
      });
    });
    document.addEventListener('visibilitychange', syncHeroAuto);
    app.addEventListener('scroll', syncHeroAuto, { passive: true });
    // Windows opening and closing are many separate places; a cheap look twice a second covers them all.
    setInterval(syncHeroAuto, 500);
    railEl.addEventListener('animationend', function (e) {
      if (e.animationName !== 'auto-fill' || !heroGame) return;
      var b = e.target.closest('[data-hero]');
      if (!b || b.getAttribute('aria-pressed') !== 'true' || !heroAutoOn() || heroAutoWait()) return;
      var list = railGames();
      showHero(list[(list.indexOf(heroGame) + 1) % list.length], true);
    });
    syncHeroAuto();
  }

  // Pointing at a small cover shows it in the big picture. The short wait stops it flashing
  // through every opsec when the mouse only crosses the row.
  function onRailOver(e) {
    if (e.pointerType !== 'mouse') return;
    var b = e.target.closest('[data-hero]');
    clearTimeout(heroTimer);
    if (b) heroTimer = setTimeout(function () { showHero(BY_ID[b.dataset.hero]); }, 90);
  }
  // Left and right arrow keys move along the row while the big picture is on screen.
  function heroKey(e) {
    var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d || e.altKey || e.ctrlKey || e.metaKey || state.view !== 'home' || app.scrollTop > heroEl.offsetHeight) return;
    e.preventDefault();
    var list = railGames();
    var g = list[(list.indexOf(heroGame) + d + list.length) % list.length];
    var moveFocus = railEl.contains(document.activeElement);
    showHero(g, true);
    if (moveFocus) railEl.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  }

  function timeAgo(t) {
    var diff = Date.now() - t;
    var min = Math.round(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return min + ' min ago';
    var hours = Math.round(min / 60);
    if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
    var days = Math.round(hours / 24);
    if (days === 1) return 'Yesterday';
    if (days < 7) return days + ' days ago';
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function renderHome(entering) {
    var list = GAMES.filter(inCategory);
    $('home-count').textContent = state.category === 'All' ? '' : plural(list.length, 'opsec');
    $('home-empty').hidden = GAMES.length > 0;
    updateGrid($('home-grid'), list, { entering: entering });
  }

  // ---------------------------------------------------------------------------
  // "Playing now" in the side column: friends and other signed-in players with Join, or for
  // guests how many people are in each opsec. "See everyone" opens the full window.
  // ---------------------------------------------------------------------------

  var nowSnap = null; // who is on, from the chat (chat.js onPeople)
  var nowHtml = '';

  function nowRow(art, name, sub, gameId, label, spoken) {
    return '<li class="now-row">' + art + '<span class="now-names"><b>' + escapeHtml(name) + '</b><span>' + escapeHtml(sub) + '</span></span>' +
      (gameId ? '<button class="btn" type="button" data-play="' + escapeHtml(gameId) + '" aria-label="' + escapeHtml(spoken) + '">' + label + '</button>' : '') + '</li>';
  }
  function renderNow() {
    var s = nowSnap;
    var rows = [];
    var note = '';
    var more = '';
    if (s && s.status === 'ready' && s.available) {
      var people = s.players.filter(function (p) { return !p.me && (p.friend === 'friend' || p.game); }).sort(pnSort).slice(0, 4);
      rows = people.map(function (p) {
        var g = p.game && BY_ID[p.game];
        return nowRow(pnAvatar(p), p.display, g ? g.title : 'On Hub CLP', g && g.url ? g.id : '', 'Join', 'Join ' + p.display + (g ? ' in ' + g.title : ''));
      });
      if (!rows.length) note = s.friends.length ? 'None of your friends are on right now.' : 'Nobody else is in an opsec right now. Friends you add show here.';
      more = '<button class="btn now-more" type="button" data-now="all">' + (s.incoming.length ? plural2(s.incoming.length, 'friend request', 'friend requests') : 'See everyone') + '</button>';
    } else {
      rows = Object.keys(playing).filter(function (id) { return BY_ID[id] && BY_ID[id].url && playing[id] > 0; })
        .sort(function (a, b) { return playing[b] - playing[a]; }).slice(0, 4)
        .map(function (id) {
          var g = BY_ID[id];
          return nowRow(g.cover ? thumbImg(g, 'now-art') : '', g.title, playingText(playing[id]), id, 'Play', 'Play ' + g.title);
        });
      if (!rows.length) note = 'Nobody is in an opsec right now.';
      // Signed out: how to see friends. (Signed in, the chat is still connecting.)
      if (!storage.getRaw(CHAT_SESSION_KEY)) more = '<button class="btn now-more" type="button" data-now="chat">Sign in to see friends</button>';
    }
    var html = (note ? '<p class="now-note">' + note + '</p>' : '<ul class="now-list" data-glide=".now-row">' + rows.join('') + '</ul>') + more;
    if (html === nowHtml) return;
    nowHtml = html;
    $('now-body').innerHTML = html;
  }

  function renderFavorites(entering) {
    var list = GAMES.filter(function (g) { return isFavorite(g.id); });
    $('fav-count').textContent = list.length ? plural(list.length, 'opsec') : '';
    $('fav-empty').hidden = list.length > 0;
    updateGrid($('fav-grid'), list, { entering: entering });
  }

  function renderRecent() {
    var listEl = $('recent-list');
    $('recent-count').textContent = state.recent.length ? plural(state.recent.length, 'opsec') : '';
    $('recent-empty').hidden = state.recent.length > 0;
    $('clear-recent').hidden = state.recent.length === 0;
    listEl.innerHTML = state.recent.map(function (r) {
      var g = BY_ID[r.id];
      return '<button class="list-row" type="button" data-open="' + escapeHtml(g.id) + '" style="' + artStyle(g) + '">' +
        '<span class="list-icon">' + smallArt(g) + '</span>' +
        '<span class="list-text"><span class="list-title">' + escapeHtml(g.title) + '</span>' +
        '<span class="list-sub">' + escapeHtml(g.category + ' · ' + timeAgo(r.t)) + '</span></span>' +
        '<span class="list-chev">' + uiIcon('chevron') + '</span>' +
      '</button>';
    }).join('');
    if (!reduceMotion()) {
      Array.prototype.forEach.call(listEl.children, function (row, i) {
        row.animate([{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'none' }],
          { duration: 560, delay: Math.min(i, 10) * 40, easing: EASE_SOFT, fill: 'backwards' });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  // Allows one typo (an extra, missing or wrong letter) for words of 4+ letters.
  function withinOneEdit(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (a.length < b.length) j++;
      else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }

  function termScore(g, t) {
    if (g.nTitle.indexOf(t) === 0) return 14;
    if (g.nWords.some(function (w) { return w.indexOf(t) === 0; })) return 11;
    if (g.nTitle.indexOf(t) !== -1) return 8;
    if (g.nCategory.indexOf(t) === 0) return 7;
    if (g.nTags.some(function (tag) { return tag.indexOf(t) !== -1; })) return 6;
    if (g.nDesc.indexOf(t) !== -1) return 3;
    if (t.length >= 4 && g.nWords.some(function (w) { return withinOneEdit(w.slice(0, t.length + 1), t) || withinOneEdit(w, t); })) return 2;
    return 0;
  }

  function searchGames(terms) {
    var results = [];
    GAMES.forEach(function (g) {
      var total = 0;
      for (var i = 0; i < terms.length; i++) {
        var s = termScore(g, terms[i]);
        if (!s) return;
        total += s;
      }
      results.push({ g: g, score: total });
    });
    results.sort(function (a, b) { return b.score - a.score || a.g.title.localeCompare(b.g.title); });
    return results.map(function (r) { return r.g; });
  }

  function renderSuggestions(show) {
    var box = $('search-suggest');
    if (!show) { box.innerHTML = ''; return; }
    var counts = {};
    GAMES.forEach(function (g) { g.tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var words = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); }).slice(0, 5);
    box.innerHTML = '<span class="suggest-label">Try</span>' + words.map(function (w) {
      return '<button type="button" data-suggest="' + escapeHtml(w) + '">' + escapeHtml(w) + '</button>';
    }).join('');
  }

  function renderSearch(entering) {
    var q = state.query.trim();
    var terms = normalize(q).split(/\s+/).filter(Boolean);
    var list = terms.length ? searchGames(terms).filter(inCategory) : GAMES.filter(inCategory);
    var summary = $('search-summary');
    if (!terms.length) {
      summary.textContent = state.category === 'All' ? 'Search ' + plural(GAMES.length, 'opsec') : plural(list.length, 'opsec') + ' in ' + state.category;
    } else {
      summary.textContent = plural(list.length, 'result') + ' for “' + q + '”' + (state.category === 'All' ? '' : ' in ' + state.category);
    }
    renderSuggestions(!terms.length);
    var empty = !list.length && terms.length > 0;
    $('search-empty').hidden = !empty;
    if (empty) {
      var otherCats = state.category !== 'All' && searchGames(terms).length > 0;
      $('search-empty-title').textContent = 'No results for “' + q + '”';
      $('search-empty-text').textContent = otherCats ? 'There are matches in other categories.' : 'Check the spelling or try a different word.';
      $('search-all-cats').hidden = !otherCats;
    }
    updateGrid($('search-grid'), list, { highlight: terms, entering: entering });
    scheduleCapture(620);
  }

  var searchTimer = 0;
  function onSearchInput() {
    if (!state.searchOpen) openSearch();
    state.query = searchInput.value;
    searchbar.classList.toggle('has-text', searchInput.value.length > 0);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { renderSearch(false); }, 90);
  }

  // Wide screens have the search field in the top bar all the time; typing or clicking in it
  // opens the Search page. On phones the search button swaps the bottom tabs for the field.
  function openSearch() {
    closeBrowse();
    if (state.searchOpen) { searchInput.focus({ preventScroll: true }); return; }
    if (sheetIsOpen()) closeSheet(true);
    state.searchOpen = true;
    document.body.classList.add('searching');
    syncBars();
    searchBtn.setAttribute('aria-label', 'Close search');
    // Focus right away (inside the tap) so phones open the keyboard.
    searchInput.focus({ preventScroll: true });
    showView('search');
  }

  function closeSearch(view) {
    if (!state.searchOpen) return;
    state.searchOpen = false;
    state.query = '';
    searchInput.value = '';
    searchbar.classList.remove('has-text');
    document.body.classList.remove('searching');
    searchInput.blur();
    syncBars();
    searchBtn.setAttribute('aria-label', 'Search opsecs (press /)');
    showView(view || state.lastTab);
  }

  // Phones: only the bar that shows can be used.
  function syncBars() {
    searchbar.inert = !wideQuery.matches && !state.searchOpen;
    tabbar.inert = !wideQuery.matches && state.searchOpen;
  }

  // Puts the tabs and the search field over their empty slots in the top bar (wide screens).
  function placeBar() {
    var root = document.documentElement.style;
    root.setProperty('--sbw', (app.offsetWidth - app.clientWidth) + 'px');
    if (!wideQuery.matches) return;
    root.setProperty('--tabs-w', tabbar.offsetWidth + 'px');
    var tabsAt = $('tabs-slot').getBoundingClientRect();
    var slot = $('search-slot').getBoundingClientRect();
    var w = Math.min(slot.width - 6, 400);
    root.setProperty('--tabs-x', tabsAt.left + 'px');
    root.setProperty('--search-x', (slot.right - w - 6) + 'px');
    root.setProperty('--search-w', w + 'px');
  }

  // ---------------------------------------------------------------------------
  // Views and tab bar
  // ---------------------------------------------------------------------------

  function renderView(name, entering) {
    if (name === 'home') renderHome(entering);
    else if (name === 'favorites') renderFavorites(entering);
    else if (name === 'recent') renderRecent();
    else if (name === 'shop') renderShopView();
    else if (name === 'search') renderSearch(entering);
  }

  // Slide the new view in from the side of the tab it came from.
  function animateViewIn(name, prev) {
    if (reduceMotion()) return;
    var dir = VIEW_ORDER[name] >= VIEW_ORDER[prev] ? 1 : -1;
    var from = (name === 'search' || prev === 'search')
      ? 'translateY(22px) scale(.985)'
      : 'translateX(' + (dir * 48) + 'px)';
    views[name].animate(
      [{ opacity: 0, transform: from, filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }],
      { duration: 580, easing: EASE_SOFT }
    );
  }

  function showView(name) {
    var prev = state.view;
    var changed = prev !== name;
    if (name !== 'search') state.lastTab = name;
    if (changed) {
      views[prev].classList.remove('is-active');
      views[name].classList.add('is-active');
      state.view = name;
      app.scrollTop = 0;
      setAmbient(null);
      animateViewIn(name, prev);
    }
    renderView(name, changed);
    views[name].querySelectorAll('.chips').forEach(function (c) { placePill(c, false); });
    updateTabs(true);
    scheduleCapture(700);
  }

  function selectTab(name) {
    closeBrowse();
    if (state.searchOpen) { closeSearch(name); return; }
    if (name === state.view) {
      app.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
      return;
    }
    showView(name);
  }

  function updateTabs(animate) {
    tabs.forEach(function (tab) {
      if (tab.dataset.view === state.lastTab) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    moveIndicator(animate);
  }

  function moveIndicator(animate) {
    var tab = tabs.filter(function (t) { return t.dataset.view === state.lastTab; })[0];
    if (!tab) return;
    if (!animate) tabIndicator.classList.add('no-anim');
    tabIndicator.style.width = tab.offsetWidth + 'px';
    tabIndicator.style.transform = 'translateX(' + tab.offsetLeft + 'px)';
    if (!animate) {
      tabIndicator.getBoundingClientRect();
      tabIndicator.classList.remove('no-anim');
    }
  }

  function bounce(node) {
    if (!node || reduceMotion()) return;
    node.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(.78)' }, { transform: 'scale(1.18)' }, { transform: 'scale(.96)' }, { transform: 'scale(1)' }],
      { duration: 620, easing: EASE_OUT }
    );
  }

  // ---------------------------------------------------------------------------
  // Tab bar lens: press and hold the tab bar and the selection grows into a
  // liquid glass lens that follows the pointer, then snaps to a tab on release.
  // ---------------------------------------------------------------------------

  var lens = {
    x: new Spring(0, 560, 38),
    s: new Spring(0.62, 460, 26),
    active: false,
    shown: false,
    pointerId: null,
    downX: 0,
    moved: false,
    suppressClick: false,
    geo: null
  };

  function lensGeometry() {
    var bar = tabbar.getBoundingClientRect();
    var centers = tabs.map(function (t) { var r = t.getBoundingClientRect(); return r.left + r.width / 2; });
    var w = Math.round(tabs[0].offsetWidth + 30);
    var h = 80;
    return { centers: centers, w: w, h: h, cy: bar.top + bar.height / 2 };
  }

  function sizeLens(geo) {
    if (Math.abs(lensEl.offsetWidth - geo.w) > 0.5) lensEl.style.width = geo.w + 'px';
  }

  function clampLens(x) {
    var c = lens.geo.centers;
    var lo = c[0] - 8;
    var hi = c[c.length - 1] + 8;
    if (x < lo) return lo - Math.min(28, (lo - x) * 0.25);
    if (x > hi) return hi + Math.min(28, (x - hi) * 0.25);
    return x;
  }

  function nearestTab(x) {
    var c = lens.geo.centers;
    var best = 0;
    for (var i = 1; i < c.length; i++) if (Math.abs(c[i] - x) < Math.abs(c[best] - x)) best = i;
    return best;
  }

  function tabIndex(name) {
    for (var i = 0; i < tabs.length; i++) if (tabs[i].dataset.view === name) return i;
    return 0;
  }

  function lensTick(dt) {
    var g = lens.geo;
    if (!g) return false;
    var movingX = lens.x.step(dt, 0.05);
    var movingS = lens.s.step(dt, 0.001);
    var stretch = Math.min(Math.abs(lens.x.v) / 2200, 0.24);
    var s = lens.s.x;
    var opacity = clamp((s - 0.62) / 0.18, 0, 1);
    if (!lens.active && !movingX && !movingS && opacity < 0.02) {
      // Done: park it off-screen so no other glass ever sees it.
      lens.shown = false;
      lensEl.style.opacity = '0';
      lensEl.style.transform = 'translate3d(-400px,' + (window.innerHeight + 200) + 'px,0)';
      if (lg) lg.markChanged(lensEl);
      return false;
    }
    lensEl.style.opacity = opacity.toFixed(3);
    lensEl.style.transform = 'translate3d(' + (lens.x.x - g.w / 2).toFixed(2) + 'px,' + (g.cy - g.h / 2).toFixed(2) + 'px,0) scale(' +
      (s * (1 + stretch)).toFixed(4) + ',' + (s * (1 - stretch * 0.45)).toFixed(4) + ')';
    if (lg) lg.markChanged(lensEl);
    return true;
  }

  function lensDown(e) {
    if (e.button !== 0 || wideQuery.matches || state.searchOpen || reduceMotion()) return;
    lens.geo = lensGeometry();
    sizeLens(lens.geo);
    lens.active = true;
    lens.pointerId = e.pointerId;
    lens.downX = e.clientX;
    lens.moved = false;
    try { tabbar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (!lens.shown) {
      lens.x.snap(lens.geo.centers[tabIndex(state.lastTab)]);
      lens.s.snap(0.62);
    }
    lens.shown = true;
    lens.x.t = clampLens(e.clientX);
    lens.s.t = 1;
    tabIndicator.classList.add('lens-on');
    refreshGlassContent(tabbar);
    startTick(lensTick);
  }

  function lensMove(e) {
    if (!lens.active || e.pointerId !== lens.pointerId) return;
    if (Math.abs(e.clientX - lens.downX) > 5) lens.moved = true;
    lens.x.t = clampLens(e.clientX);
  }

  function lensUp(e) {
    if (!lens.active || e.pointerId !== lens.pointerId) return;
    lens.active = false;
    var idx = nearestTab(lens.moved ? lens.x.x : lens.downX);
    var name = tabs[idx].dataset.view;
    lens.x.t = lens.geo.centers[idx];
    lens.suppressClick = true;
    setTimeout(function () { lens.suppressClick = false; }, 450);
    if (e.type !== 'pointercancel') {
      bounce(tabs[idx].querySelector('[data-icon]'));
      selectTab(name);
    }
    setTimeout(function () {
      if (lens.active) return;
      lens.s.t = 0.62;
      tabIndicator.classList.remove('lens-on');
      startTick(lensTick);
    }, 170);
    startTick(lensTick);
  }

  // ---------------------------------------------------------------------------
  // Favorites and recently played
  // ---------------------------------------------------------------------------

  // Little burst of colored dots when something is added to Favorites.
  function burst(btn) {
    if (!btn || reduceMotion()) return;
    var r = btn.getBoundingClientRect();
    var cx = r.left + r.width / 2;
    var cy = r.top + r.height / 2;
    var colors = ['#ff2d55', '#ff9f0a', '#bf5af2', '#ff375f', '#ffd60a', '#ff6482'];
    var ring = document.createElement('span');
    ring.className = 'burst-ring';
    ring.style.left = cx + 'px';
    ring.style.top = cy + 'px';
    document.body.appendChild(ring);
    ring.animate([{ transform: 'scale(.3)', opacity: 0.9 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 560, easing: EASE_OUT }).onfinish = function () { ring.remove(); };
    for (var i = 0; i < 12; i++) {
      var p = document.createElement('span');
      p.className = 'burst';
      p.style.left = cx + 'px';
      p.style.top = cy + 'px';
      p.style.background = colors[i % colors.length];
      document.body.appendChild(p);
      var angle = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      var dist = 28 + Math.random() * 26;
      var size = 0.6 + Math.random() * 0.8;
      p.animate(
        [
          { transform: 'translate(0,0) scale(' + size + ')', opacity: 1 },
          { transform: 'translate(' + (Math.cos(angle) * dist).toFixed(1) + 'px,' + (Math.sin(angle) * dist).toFixed(1) + 'px) scale(0)', opacity: 0 }
        ],
        { duration: 650 + Math.random() * 300, easing: 'cubic-bezier(.15, .8, .3, 1)' }
      ).onfinish = (function (node) { return function () { node.remove(); }; })(p);
    }
  }

  function toggleFavorite(id, sourceBtn) {
    var was = isFavorite(id);
    state.favorites = was
      ? state.favorites.filter(function (x) { return x !== id; })
      : [id].concat(state.favorites);
    storage.set(KEYS.favorites, state.favorites);
    document.querySelectorAll('.fav-btn[data-fav="' + CSS.escape(id) + '"]').forEach(function (btn) { favButtonState(btn, id); });
    if (state.sheetGame && state.sheetGame.id === id) syncSheetFav();
    syncHeroFav();
    if (!was && sourceBtn) { bounce(sourceBtn); burst(sourceBtn); }
    if (state.view === 'favorites') renderFavorites(false);
    showToast(was ? 'Removed from Favorites' : 'Added to Favorites');
    scheduleCapture(500);
    document.dispatchEvent(new CustomEvent('sahurhub:favorites'));
  }

  // The rail shows what you played last near the front, and the big picture says when.
  function recentChanged() {
    renderRail();
    showHero(heroGame);
  }

  function addRecent(id) {
    state.recent = [{ id: id, t: Date.now() }].concat(state.recent.filter(function (r) { return r.id !== id; })).slice(0, MAX_RECENT);
    storage.set(KEYS.recent, state.recent);
    recentChanged();
    if (state.view === 'recent') renderRecent();
    scheduleCapture(500);
  }

  function clearRecent() {
    state.recent = [];
    storage.set(KEYS.recent, state.recent);
    recentChanged();
    renderRecent();
    showToast('Recently played cleared');
    scheduleCapture(300);
  }

  function playGame(g) {
    if (!g) return;
    addRecent(g.id);
    if (!g.url) {
      showToast(g.title + ' is coming soon');
      return;
    }
    if (window.SahurHubStats) window.SahurHubStats.recordPlay(g.id); // Stats: play count
    var url = new URL(g.url, location.href).href;
    var mode = g.newTabOnly ? 'tab' : state.openMode;
    if (mode === 'site') {
      // Every opsec plays inside play.html, so the address stays on Hub CLP
      // and Stats can count the time.
      location.href = 'play.html?g=' + encodeURIComponent(g.slug || g.id);
      return;
    }
    if (mode === 'blank') { openInBlank(url, g.id); return; }
    // A normal new tab: its time can't be counted (only the play above).
    window.open(url, '_blank', 'noopener');
  }

  // What the loading screen (launch.js) shows for an opsec. Full addresses, because the
  // about:blank tab has no address of its own to work them out from.
  function launchInfo(g) {
    function abs(u) { return u ? new URL(u, location.href).href : ''; }
    return { title: g.title, category: g.category, cover: abs(g.cover), thumb: abs(g.thumb), c1: g.c1, c2: g.c2 };
  }

  // Opens a new about:blank tab with the game filling it, so the address bar
  // only says about:blank.
  function openInBlank(url, gameId) {
    var w = window.open('about:blank', '_blank');
    if (!w) { showToast('Your browser blocked the new tab. Allow pop-ups for Hub CLP.'); return; }
    try {
      // Built element by element: document.write would change the tab's
      // address from about:blank to Hub CLP's.
      var d = w.document;
      if (BY_ID[gameId] && BY_ID[gameId].tabTitle) d.title = BY_ID[gameId].tabTitle;
      var viewport = d.createElement('meta');
      viewport.name = 'viewport';
      viewport.content = 'width=device-width, initial-scale=1';
      d.head.appendChild(viewport);
      var style = d.createElement('style');
      style.textContent = 'html,body{margin:0;height:100%;overflow:hidden;background:#000}' +
        'iframe{position:fixed;inset:0;width:100%;height:100%;border:0;display:block}';
      d.head.appendChild(style);
      var frame = d.createElement('iframe');
      frame.src = url;
      frame.setAttribute('allow', 'fullscreen; gamepad; autoplay; pointer-lock; clipboard-write');
      frame.setAttribute('allowfullscreen', '');
      frame.addEventListener('load', function () { try { frame.focus(); } catch (e) { /* ignore */ } });
      d.body.appendChild(frame);
      // The loading screen with the opsec's cover and colours (launch.js).
      if (window.HubLaunch && BY_ID[gameId]) {
        var cover = d.createElement('script');
        cover.textContent = '(' + window.HubLaunch.source + ')(' + JSON.stringify(launchInfo(BY_ID[gameId])) + ');';
        d.body.appendChild(cover);
      }
      // Stats: count time in this tab (it runs there, so it keeps counting
      // even if the Hub CLP tab is closed).
      if (window.SahurHubStats && gameId) {
        var timer = d.createElement('script');
        timer.textContent = '(' + window.SahurHubStats.trackerSource + ')("game", ' + JSON.stringify(gameId) + ');';
        d.body.appendChild(timer);
      }
      // Player Count: this tab keeps counting as "on Hub CLP" too (even if the hub tab is closed).
      if (window.SahurHubPlayers) {
        var here = d.createElement('script');
        here.textContent = '(' + window.SahurHubPlayers.pingerSource + ')(' + JSON.stringify(window.SahurHubPlayers.base) + ', null, "game", ' + JSON.stringify(gameId || '') + ');';
        d.body.appendChild(here);
      }
      // Maintenance mode closes opsecs in this tab too.
      if (window.SahurHubMaintenance) {
        var guard = d.createElement('script');
        guard.textContent = '(' + window.SahurHubMaintenance.guardSource + ')(' + JSON.stringify(window.SahurHubMaintenance.base) + ', "game");';
        d.body.appendChild(guard);
      }
      // Link limits close opsecs in this tab too if this account loses its spot (gate.js).
      if (window.SahurHubGate && window.SahurHubGate.gateSource && !window.SahurHubGate.open) {
        var gateScript = d.createElement('script');
        gateScript.textContent = '(' + window.SahurHubGate.gateSource + ')(' + JSON.stringify(window.SahurHubGate.base) + ', "game");';
        d.body.appendChild(gateScript);
      }
      w.opener = null;
    } catch (e) {
      w.location.href = url;
    }
  }

  function setOpenMode(id) {
    var mode = OPEN_MODES.filter(function (m) { return m.id === id; })[0];
    if (!mode || id === state.openMode) return;
    state.openMode = id;
    storage.set(KEYS.openMode, id);
    document.querySelectorAll('[data-open-mode]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-open-mode') === id ? 'true' : 'false');
    });
    document.dispatchEvent(new CustomEvent('sahurhub:openmode', { detail: id }));
    showToast('Opsecs now open in ' + mode.label);
  }

  function openModeChoice(g) {
    if (g.newTabOnly) return '<p class="open-mode open-mode-note">This opsec always opens in a new tab.</p>';
    return '<div class="open-mode"><span class="open-mode-label" id="open-mode-label">Open in</span>' +
      '<div class="seg" role="group" aria-labelledby="open-mode-label">' +
      OPEN_MODES.map(function (m) {
        return '<button class="seg-btn" type="button" data-open-mode="' + m.id + '" aria-pressed="' + (m.id === state.openMode) + '">' + escapeHtml(m.label) + '</button>';
      }).join('') +
      '</div></div>';
  }

  // ---------------------------------------------------------------------------
  // Game details sheet
  // ---------------------------------------------------------------------------

  var lastFocus = null;

  function paintScrim(on) {
    var w = Math.max(1, window.innerWidth);
    var h = Math.max(1, window.innerHeight);
    if (scrim.width !== w || scrim.height !== h) { scrim.width = w; scrim.height = h; }
    var ctx = scrim.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (on) {
      ctx.fillStyle = isDark() ? 'rgba(0,0,0,0.5)' : 'rgba(10,14,40,0.26)';
      ctx.fillRect(0, 0, w, h);
    }
    if (lg) lg.markChanged(scrim);
  }

  function syncSheetFav() {
    var btn = sheetBody.querySelector('.btn-fav');
    if (!btn || !state.sheetGame) return;
    var fav = isFavorite(state.sheetGame.id);
    btn.classList.toggle('is-fav', fav);
    btn.setAttribute('aria-pressed', fav ? 'true' : 'false');
    btn.innerHTML = '<span data-icon="heart">' + uiIcon('heart', fav) + '</span>' + (fav ? 'Favorited' : 'Favorite');
  }

  function openSheet(g) {
    if (!g) return;
    lastFocus = document.activeElement;
    state.sheetGame = g;
    state.settingsOpen = false;
    state.statsOpen = false;
    state.leaderboardOpen = false;
    stopStatsRefresh();
    stopLeaderboardRefresh();
    sheet.classList.remove('is-settings', 'is-stats', 'is-leaderboard');
    // Set colors as variables only; the glass library keeps its own inline styles here.
    sheet.style.setProperty('--c1', g.c1);
    sheet.style.setProperty('--c2', g.c2);
    sheet.style.removeProperty('translate');
    var tags = [g.category].concat(g.tags);
    sheetBody.innerHTML =
      '<div class="sheet-art">' + gameArt(g) + '</div>' +
      '<h2 class="sheet-title" id="sheet-title">' + escapeHtml(g.title) + '</h2>' +
      '<div class="sheet-sub"><span>' + escapeHtml(g.category) + '</span>' +
        (g.isNew && SHOW_NEW ? '<span class="badge badge-new">New</span>' : '') +
        (g.url ? playingHtml(g.id, true) : '<span class="badge">COMING SOON</span>') + '</div>' +
      '<p class="sheet-desc">' + escapeHtml(g.description) + '</p>' +
      '<div class="sheet-tags">' + tags.map(function (t) { return '<span>' + escapeHtml(t) + '</span>'; }).join('') + '</div>' +
      '<div class="sheet-actions">' +
        '<button class="btn btn-primary" type="button" data-play="' + escapeHtml(g.id) + '"><span data-icon="play">' + uiIcon('play') + '</span>Play</button>' +
        '<button class="btn btn-tinted btn-fav" type="button" data-fav-sheet="' + escapeHtml(g.id) + '"></button>' +
      '</div>' +
      (g.url ? openModeChoice(g) : '');
    syncSheetFav();
    showSheet();
  }

  // Slides the sheet in (shared by game details, Settings, Stats and Leaderboards).
  function showSheet() {
    closeBrowse(); // Browse would cover it; its tabs stay as they are
    sheetBody.scrollTop = 0;
    sheet.inert = false;
    sheet.classList.add('open');
    scrim.classList.add('open');
    paintScrim(true);
    if (!reduceMotion()) {
      Array.prototype.forEach.call(sheetBody.children, function (child, i) {
        child.animate(
          [{ opacity: 0, transform: i === 0 ? 'scale(.9)' : 'translateY(16px)' }, { opacity: 1, transform: 'none' }],
          { duration: 600, delay: 70 + i * 45, easing: EASE_SOFT, fill: 'backwards' }
        );
      });
    }
    setTimeout(function () { sheetClose.focus({ preventScroll: true }); }, 80);
  }

  function closeSheet(skipFocus) {
    if (!sheetIsOpen()) return;
    state.sheetGame = null;
    state.settingsOpen = false;
    state.statsOpen = false;
    state.leaderboardOpen = false;
    stopStatsRefresh();
    stopLeaderboardRefresh();
    if (window.SahurHubScenes) window.SahurHubScenes.stopPreviews(); // the Settings theme previews
    sheet.classList.remove('open');
    scrim.classList.remove('open');
    sheet.inert = true;
    setTimeout(function () { if (!sheetIsOpen()) paintScrim(false); }, 420);
    // If it was swiped down, let it slide away from where the finger left it.
    setTimeout(function () { if (!sheetIsOpen()) sheet.style.removeProperty('translate'); }, 650);
    if (!skipFocus && lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  // Swipe the sheet down to close it (phones).
  function setupSheetDrag() {
    var startY = 0;
    var lastY = 0;
    var lastT = 0;
    var velocity = 0;
    var dragging = false;
    sheet.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' || window.innerWidth >= 720) return;
      if (!e.target.closest('.sheet-grabber, .sheet-art')) return;
      dragging = true;
      startY = lastY = e.clientY;
      lastT = performance.now();
      velocity = 0;
      sheet.classList.add('dragging');
    });
    window.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var now = performance.now();
      velocity = (e.clientY - lastY) / Math.max(1, now - lastT);
      lastY = e.clientY;
      lastT = now;
      var dy = e.clientY - startY;
      sheet.style.translate = '0 ' + (dy < 0 ? dy * 0.2 : dy) + 'px';
      if (lg) lg.markChanged(sheet);
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove('dragging');
      var dy = lastY - startY;
      if (dy > 120 || velocity > 0.7) {
        closeSheet();
      } else {
        sheet.style.transition = 'translate .5s ' + SPRING;
        sheet.style.translate = '0 0';
        setTimeout(function () { sheet.style.removeProperty('transition'); }, 520);
      }
    }
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function trapFocus(e) {
    if (!sheetIsOpen() || e.key !== 'Tab') return;
    var focusables = Array.prototype.filter.call(
      sheet.querySelectorAll('button, [href], input, select, [tabindex]:not([tabindex="-1"])'),
      function (el) { return !el.disabled && el.offsetParent !== null; }
    );
    if (!focusables.length) return;
    var firstEl = focusables[0];
    var lastEl = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------

  var toastTimer = 0;
  function showToast(text) {
    toast.textContent = text;
    toast.classList.remove('show');
    toast.getBoundingClientRect();
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2200);
  }

  // ---------------------------------------------------------------------------
  // Hub CLP Chat (chat.js and chat.css load only when needed)
  // ---------------------------------------------------------------------------

  var CHAT_SESSION_KEY = 'sahurhub.chat.session';
  // The chat window's files live on the chat server (so the chat can be
  // updated without republishing this site). The local preview uses the
  // copies in this folder.
  var CHAT_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var CHAT_FILES = CHAT_LOCAL ? './' : 'https://chat-79-72-86-205.nip.io/client/';
  var chatModule = null;
  var chatLoading = null;
  var chatInfo = { mentions: 0, unread: false, status: 'idle', signedIn: false };

  function loadChatCss() {
    return new Promise(function (resolve, reject) {
      if (document.getElementById('chat-css')) { resolve(); return; }
      var link = document.createElement('link');
      link.id = 'chat-css';
      link.rel = 'stylesheet';
      if (!CHAT_LOCAL) link.crossOrigin = 'anonymous';
      link.href = CHAT_FILES + 'chat.css';
      link.onload = resolve;
      link.onerror = function () { link.remove(); reject(new Error('chat.css did not load')); };
      document.head.appendChild(link);
    });
  }

  function loadChat() {
    if (chatModule) return Promise.resolve(chatModule);
    if (!chatLoading) {
      chatLoading = Promise.all([loadChatCss(), import(CHAT_FILES + 'chat.js')]).then(function (res) {
        chatModule = res[1];
        chatModule.onBadge(updateChatBadge);
        if (chatModule.onWallet) chatModule.onWallet(updateCoins);
        if (chatModule.onPeople) chatModule.onPeople(function (snap) { nowSnap = snap; renderNow(); });
        return chatModule;
      }).catch(function (err) {
        chatLoading = null;
        throw err;
      });
    }
    return chatLoading;
  }

  // Red number on the Chat button: unread mentions and direct messages.
  function updateChatBadge(info) {
    chatInfo = info;
    var n = (info.mentions || 0) + (info.friendRequests || 0); // friend requests count too (2026-12-10)
    var dot = !n && info.unread;
    chatBadge.hidden = !n && !dot;
    chatBadge.classList.toggle('is-dot', dot);
    chatBadge.textContent = n ? (n > 99 ? '99+' : String(n)) : '';
    chatBtn.setAttribute('aria-label', 'Open Hub CLP Chat' + (n ? ', ' + n + ' unread' : ''));
    document.dispatchEvent(new CustomEvent('sahurhub:chat', { detail: info }));
  }

  // ---------------------------------------------------------------------------
  // Coins and the Shop tab. The chat server keeps everyone's coins; chat.js draws the
  // shop (the same one as in the chat) into the Shop tab and tells us the coin count.
  // ---------------------------------------------------------------------------

  var COIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.6" fill="#ffc83d" stroke="#e0a100" stroke-width="1.9"/><circle cx="12" cy="12" r="5.2" fill="none" stroke="#e0a100" stroke-width="1.5"/><path d="M12 9.2v5.6" stroke="#e0a100" stroke-width="1.6" stroke-linecap="round"/></svg>';
  var shopMounted = false;
  var lastCoins = null;

  function renderShopView() {
    if (shopMounted) return;
    shopMounted = true;
    loadChat().then(function (m) {
      shopHost.innerHTML = '';
      if (m.mountShop) m.mountShop(shopHost);
      else shopHost.innerHTML = '<p class="shop-loading">The shop is being updated. Reload the page in a minute.</p>';
    }).catch(function () {
      shopMounted = false;
      shopHost.innerHTML = '<p class="shop-loading">The shop could not load. Check your connection and open this tab again.</p>';
    });
  }

  // Coin count in the top bar (only for people signed in to the chat).
  function updateCoins(info) {
    var w = info && info.wallet;
    coinChip.hidden = !w;
    if (!w) { lastCoins = null; return; }
    coinChip.querySelector('.coin-text').textContent = w.coins.toLocaleString();
    coinChip.setAttribute('aria-label', w.coins + ' coins. Open the shop');
    if (lastCoins !== null && w.coins > lastCoins) bounce(coinChip.querySelector('.coin-ico'));
    lastCoins = w.coins;
  }

  // ---------------------------------------------------------------------------
  // Patch notes: pop up once after each update. Closing it saves PATCH.id in this browser
  // (localStorage "sahurhub.patchSeen"), so it only comes back for the next update.
  // For a new update: change PATCH.id (any new text) and the items.
  // ---------------------------------------------------------------------------

  var PATCH_KEY = 'sahurhub.patchSeen';
  var PATCH = {
    id: '2026-12-15-browse2',
    date: '15 December 2026',
    items: [
      { icon: 'globe', color: '#0a84ff', title: 'Browse is back', text: 'The web browser inside Hub CLP, now with the same look as the rest of the hub. Press Browse in the bar at the top. You need to be signed in to Hub CLP Chat to use it.' },
      { icon: 'page', color: '#30d158', title: 'Browse fixes', text: 'Websites don’t say “Not found” any more, and Back stays inside Browse.' },
      { icon: 'bag', color: '#ff9f0a', title: 'Browse themes in the Shop', text: 'Themes for the Browse sidebar are in the Shop again. If you bought one before, it’s still yours.' }
    ]
  };
  var PATCH_ICONS = {
    play: '<svg viewBox="0 0 24 24"><path fill="#fff" d="M8.2 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.7 4.4a1 1 0 0 0-1.5.8Z"/></svg>',
    page: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.4h6.6L18.4 8v11a1.8 1.8 0 0 1-1.8 1.8H7A1.8 1.8 0 0 1 5.2 19V5.2A1.8 1.8 0 0 1 7 3.4Z"/><path d="M13.4 3.6v4.6h4.8M8.8 12.4h6M8.8 16.2h4"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.2 4h9.6v5.2a4.8 4.8 0 0 1-9.6 0Z"/><path d="M7.2 6h-2a1.6 1.6 0 0 0-1.6 1.6c0 2.3 1.8 4 4.2 4M16.8 6h2a1.6 1.6 0 0 1 1.6 1.6c0 2.3-1.8 4-4.2 4"/><path d="M12 14v3M8.4 20.4h7.2M9.7 20.4c.2-2 1-3.4 2.3-3.4s2.1 1.4 2.3 3.4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/></svg>',
    monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="4" width="18.4" height="12.6" rx="2.6"/><path d="M8.6 20.2h6.8M12 16.6v3.6"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8M12 3.4c2.4 2.4 3.6 5.3 3.6 8.6s-1.2 6.2-3.6 8.6c-2.4-2.4-3.6-5.3-3.6-8.6S9.6 5.8 12 3.4Z"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
    washer: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h7l2 2v3H6a2 2 0 0 1-2-2Z"/><path d="M8 14v4M13 11.5h3"/><path d="M18 9.5l2.5-1.5M18 11.5h3M18 13.5l2.5 1.5"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
    live: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.2" fill="#fff" stroke="none"/><path d="M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 7.6a6.2 6.2 0 0 1 0 8.8M4.8 4.8a10.2 10.2 0 0 0 0 14.4M19.2 4.8a10.2 10.2 0 0 1 0 14.4"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19"/><circle cx="10" cy="8" r="3.5"/><path d="M20 19v-1.5a3.5 3.5 0 0 0-2.6-3.4M15.5 4.6a3.5 3.5 0 0 1 0 6.8"/></svg>',
    mower: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4l5 8"/><rect x="7" y="11" width="12" height="5" rx="1.6"/><circle cx="9" cy="18" r="2" fill="#fff" stroke="none"/><circle cx="17" cy="18" r="2" fill="#fff" stroke="none"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="#fff"><circle cx="6" cy="6" r="1.7"/><circle cx="12" cy="6" r="1.7"/><circle cx="18" cy="6" r="1.7"/><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/><circle cx="6" cy="18" r="1.7"/><circle cx="12" cy="18" r="1.7"/><circle cx="18" cy="18" r="1.7"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><path fill="#fff" fill-rule="evenodd" d="M12 3.2l1.4.2.5 2.1 1.6.7 1.9-1.1 1.9 1.9-1.1 1.9.7 1.6 2.1.5.2 1.4-.2 1.4-2.1.5-.7 1.6 1.1 1.9-1.9 1.9-1.9-1.1-1.6.7-.5 2.1-1.4.2-1.4-.2-.5-2.1-1.6-.7-1.9 1.1-1.9-1.9 1.1-1.9-.7-1.6-2.1-.5L3.2 12l.2-1.4 2.1-.5.7-1.6-1.1-1.9 1.9-1.9 1.9 1.1 1.6-.7.5-2.1ZM12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4Z"/></svg>'
  };
  var patchEl = null;

  function schedulePatchNotes() {
    var move = moveNoticeDue();
    if (!move && storage.getRaw(PATCH_KEY) === PATCH.id) return;
    setTimeout(function () {
      if (move) { showMoveNotice(); return; } // the move warning always comes first; What's new follows it
      if (sheetIsOpen()) return; // try again on the next visit
      showPatchNotes();
    }, 1100);
  }

  function showPatchNotes() {
    if (patchEl) return;
    var el = document.createElement('div');
    el.id = 'patch';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'patch-title');
    el.innerHTML =
      '<div class="patch-scrim" data-patch-close></div>' +
      '<div class="patch-card" tabindex="-1">' +
        '<button class="patch-x" type="button" data-patch-close aria-label="Close">' + uiIcon('close') + '</button>' +
        '<p class="patch-eyebrow">Hub CLP update · ' + escapeHtml(PATCH.date) + '</p>' +
        '<h2 class="patch-title" id="patch-title">What’s new</h2>' +
        '<ul class="patch-list">' + PATCH.items.map(function (it) {
          var ico = it.icon === 'coin' ? COIN_SVG : (PATCH_ICONS[it.icon] || '');
          return '<li><span class="patch-ico' + (it.icon === 'coin' ? ' is-coin' : '') + '" style="--c:' + it.color + '">' + ico + '</span>' +
            '<div><b>' + escapeHtml(it.title) + '</b><p>' + escapeHtml(it.text) + '</p></div></li>';
        }).join('') + '</ul>' +
        '<button class="btn btn-primary patch-ok" type="button" data-patch-close>Got it</button>' +
      '</div>';
    document.body.appendChild(el);
    patchEl = el;
    el.addEventListener('click', function (e) { if (e.target.closest('[data-patch-close]')) closePatchNotes(); });
    document.addEventListener('keydown', patchKey, true);
    requestAnimationFrame(function () {
      el.classList.add('open');
      el.querySelector('.patch-card').focus({ preventScroll: true });
    });
  }

  function patchKey(e) {
    if (e.key === 'Escape' && patchEl) { e.stopPropagation(); e.preventDefault(); closePatchNotes(); }
  }

  function closePatchNotes() {
    if (!patchEl) return;
    storage.setRaw(PATCH_KEY, PATCH.id); // closed: don't show these notes again
    document.removeEventListener('keydown', patchKey, true);
    var el = patchEl;
    patchEl = null;
    el.classList.remove('open');
    el.classList.add('closing');
    setTimeout(function () { el.remove(); }, reduceMotion() ? 0 : 320);
  }

  // ---------------------------------------------------------------------------
  // Move notice (2026-12-13): a red, flashing warning that Hub CLP now lives on several
  // links with limits, listing every link so people can screenshot or copy them. For the
  // first 30 seconds it can't be closed at all (no X, no Escape, no clicking outside; only
  // seconds while it is on screen count, not while the tab is hidden or the link lock screen
  // covers the page). It comes back on every visit until it has
  // been closed once in this browser (localStorage "sahurhub.moveSeen" = MOVE_ID).
  // What's new waits until it is closed. To show it again to everyone, change MOVE_ID.
  // The flashing is slow (about once a second) and stops for people who ask their device
  // for less motion.
  // ---------------------------------------------------------------------------
  var MOVE_KEY = 'sahurhub.moveSeen';
  var MOVE_ID = '2026-12-15-backname-links'; // changed when the links moved to our own server, so everyone sees the new list
  var MOVE_WAIT = 30;
  var MOVE_LINKS = [
    'https://hubclp.79-72-86-205.backname.io',
    'https://sahurhub.github.io',
    'https://zappity.79-72-86-205.backname.io',
    'https://vonkle.79-72-86-205.backname.io',
    'https://kwazzle.79-72-86-205.backname.io'
  ];
  var MOVE_SIGN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18.2A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5M12 17.2h.01"/></svg>';
  var moveEl = null;
  var moveTimer = 0;
  var moveCanClose = false;

  function moveNoticeDue() { return storage.getRaw(MOVE_KEY) !== MOVE_ID; }

  function showMoveNotice() {
    if (moveEl) return;
    var left = MOVE_WAIT * 1000;
    var last = Date.now();
    moveCanClose = false;
    var el = document.createElement('div');
    el.id = 'move';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'move-title');
    el.setAttribute('aria-describedby', 'move-text');
    el.innerHTML =
      '<div class="move-scrim"></div>' +
      '<div class="move-card" tabindex="-1">' +
        '<div class="move-sign" aria-hidden="true">' + MOVE_SIGN + '</div>' +
        '<p class="move-eyebrow">Important · please read</p>' +
        '<h2 class="move-title" id="move-title">HUB CLP WILL BE MOVING</h2>' +
        '<p class="move-text" id="move-text">For extra security, Hub CLP now has more than one link, and each link has a limit on how many people can use it. ' +
          '<b>Take a screenshot of these links or save them somewhere safe</b> so you can always get back to Hub CLP.</p>' +
        '<p class="move-pick">Soon, choose one of these links at random and use it instead of the one you use now.</p>' +
        '<ol class="move-links">' + MOVE_LINKS.map(function (u) {
          return '<li>' + escapeHtml(u.replace(/^https:\/\//, '')).replace(/\./g, '.<wbr>') + '</li>';
        }).join('') + '</ol>' +
        '<div class="move-actions">' +
          '<button class="btn move-copy" type="button" data-move-copy>Copy all links</button>' +
          '<button class="btn move-ok" type="button" data-move-close disabled>Close (' + MOVE_WAIT + ')</button>' +
        '</div>' +
        '<p class="move-wait" aria-live="polite">You can close this in ' + MOVE_WAIT + ' seconds.</p>' +
      '</div>';
    document.body.appendChild(el);
    moveEl = el;
    var ok = el.querySelector('.move-ok');
    var waitEl = el.querySelector('.move-wait');
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-move-copy]')) copyMoveLinks(e.target.closest('[data-move-copy]'));
      else if (e.target.closest('[data-move-close]') && moveCanClose) closeMoveNotice();
    });
    document.addEventListener('keydown', moveKey, true);
    moveTimer = setInterval(function () {
      var now = Date.now();
      if (!moveHidden()) left -= Math.min(now - last, 1500); // only time it's on screen counts
      last = now;
      var s = Math.max(0, Math.ceil(left / 1000));
      if (s > 0) {
        ok.textContent = 'Close (' + s + ')';
        waitEl.textContent = 'You can close this in ' + s + (s === 1 ? ' second.' : ' seconds.');
        return;
      }
      clearInterval(moveTimer);
      moveTimer = 0;
      moveCanClose = true;
      ok.disabled = false;
      ok.textContent = 'Close';
      waitEl.textContent = 'You can close this now. Make sure you saved the links.';
    }, 250);
    requestAnimationFrame(function () {
      el.classList.add('open');
      el.querySelector('.move-card').focus({ preventScroll: true });
    });
  }

  // The link lock screen (gate.js) and maintenance screen sit outside <body> and hide it.
  function moveHidden() { return document.hidden || getComputedStyle(document.body).display === 'none'; }

  function moveKey(e) {
    if (!moveEl) return;
    if (!document.body.contains(e.target)) return; // typing on the lock or maintenance screen
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (moveCanClose) closeMoveNotice();
      return;
    }
    if (e.key === 'Tab') {
      // Tab only moves between the notice's own buttons, never to the page behind it.
      e.preventDefault(); e.stopPropagation();
      var btns = Array.prototype.filter.call(moveEl.querySelectorAll('button'), function (b) { return !b.disabled; });
      if (!btns.length) return;
      var i = btns.indexOf(document.activeElement);
      btns[(i + (e.shiftKey ? btns.length - 1 : 1)) % btns.length].focus();
      return;
    }
    // Enter/Space only act on the notice's own buttons; other keys never reach the hub's shortcuts.
    if ((e.key === 'Enter' || e.key === ' ') && !moveEl.contains(document.activeElement)) e.preventDefault();
    e.stopPropagation();
  }

  function copyMoveLinks(btn) {
    var text = MOVE_LINKS.join('\n');
    function done(ok) {
      btn.textContent = ok ? 'Copied!' : 'Copy failed, take a screenshot';
      setTimeout(function () { if (btn.isConnected) btn.textContent = 'Copy all links'; }, 2500);
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      done(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    else fallback();
  }

  function closeMoveNotice() {
    if (!moveEl || !moveCanClose) return;
    storage.setRaw(MOVE_KEY, MOVE_ID); // closed after the wait: don't show it again in this browser
    document.removeEventListener('keydown', moveKey, true);
    if (moveTimer) { clearInterval(moveTimer); moveTimer = 0; }
    var el = moveEl;
    moveEl = null;
    el.classList.remove('open');
    el.classList.add('closing');
    setTimeout(function () { el.remove(); }, reduceMotion() ? 0 : 320);
    // Then What's new, if this browser hasn't seen it yet.
    if (storage.getRaw(PATCH_KEY) !== PATCH.id) setTimeout(function () { if (!sheetIsOpen()) showPatchNotes(); }, 700);
  }

  // ---------------------------------------------------------------------------
  // Playing now (2026-12-10): the Player Count pill opens a window with every signed-in
  // player on Hub CLP and what they are playing, from Hub CLP Chat (chat.js onPeople), with
  // Join, friend requests and the "Show what I'm playing" switch. Guests only see how many
  // devices are on each opsec (the same anonymous counts as the "N playing" labels).
  // ---------------------------------------------------------------------------
  var pnEl = null;
  var pnUnsub = null;
  var pnSnap = null;
  var pnTimer = 0;
  var pnTab = 'everyone';
  var lastPlayerCount = null;
  var lastGuestCount = null; // how many of lastPlayerCount aren't signed in

  function pnForText(ms) {
    var min = Math.max(1, Math.floor(ms / 60000));
    return min < 60 ? 'for ' + min + ' min' : 'for ' + Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }
  function pnStatus(p) {
    if (!p.game) return 'On Hub CLP';
    var g = BY_ID[p.game];
    return g ? 'Playing ' + g.title : 'Playing an opsec';
  }
  function pnAvatar(p) {
    if (p.avatar) return '<img class="pn-av" src="' + escapeHtml(p.avatar) + '" alt="" loading="lazy" decoding="async">';
    var first = Array.from(p.display || p.name || '?')[0].toUpperCase();
    return '<span class="pn-av" style="background:' + escapeHtml(p.color || '#7b8794') + '">' + escapeHtml(first) + '</span>';
  }
  function pnBtn(action, p, label, primary) {
    return '<button class="btn ' + (primary ? 'btn-primary' : 'btn-tinted') + ' pn-btn" type="button" data-pn="' + action + '" data-id="' + p.id + '">' +
      (action === 'join' ? '<span data-icon="play">' + uiIcon('play') + '</span>' : '') + escapeHtml(label) + '</button>';
  }
  // One person. sub: what they are doing (or "Offline"). requestRow: Accept/Decline or Cancel.
  function pnRow(p, requestRow) {
    var acts = '';
    var sub = p.since ? pnStatus(p) + ' ' + pnForText(Date.now() - p.since) : p.online ? 'Online' : 'Offline';
    if (requestRow === 'incoming') acts = pnBtn('accept', p, 'Accept', true) + pnBtn('decline', p, 'Decline');
    else if (requestRow === 'outgoing') acts = pnBtn('cancel', p, 'Cancel');
    else if (!p.me) {
      var g = p.game && BY_ID[p.game];
      if (g && g.url) acts += pnBtn('join', p, 'Join', true);
      if (p.friend === 'incoming') acts += pnBtn('accept', p, 'Accept');
      else if (p.friend === 'outgoing') acts += '<button class="btn btn-tinted pn-btn" type="button" disabled>Requested</button>';
      else if (!p.friend) acts += pnBtn('add', p, 'Add friend');
    }
    return '<li class="pn-row">' +
      '<button class="pn-who" type="button" data-pn="profile" data-id="' + p.id + '" title="Open @' + escapeHtml(p.name) + '’s profile">' + pnAvatar(p) +
        '<span class="pn-names"><b>' + escapeHtml(p.display) + (p.me ? ' <small>(you)</small>' : '') + (p.friend === 'friend' ? ' <span class="pn-tag">Friend</span>' : '') + '</b>' +
        '<span class="pn-sub">' + escapeHtml(requestRow === 'incoming' ? 'Wants to be your friend' : requestRow === 'outgoing' ? 'Request sent' : sub) + '</span></span></button>' +
      (acts ? '<span class="pn-acts">' + acts + '</span>' : '') + '</li>';
  }
  // Guests: anonymous counts per opsec.
  function pnCounts() {
    var list = Object.keys(playing).filter(function (id) { return BY_ID[id] && playing[id] > 0; })
      .sort(function (a, b) { return playing[b] - playing[a]; });
    if (!list.length) return '<p class="pn-empty">Nobody is playing an opsec right now.</p>';
    return '<ul class="pn-list">' + list.map(function (id) {
      var g = BY_ID[id];
      return '<li class="pn-row"><span class="pn-who is-static"><span class="pn-names"><b>' + escapeHtml(g.title) + '</b>' +
        '<span class="pn-sub">' + escapeHtml(playingText(playing[id])) + '</span></span></span>' +
        (g.url ? '<span class="pn-acts"><button class="btn btn-tinted pn-btn" type="button" data-play="' + escapeHtml(id) + '"><span data-icon="play">' + uiIcon('play') + '</span>Play</button></span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function pnSort(a, b) {
    if (a.me !== b.me) return a.me ? -1 : 1;
    var fa = a.friend === 'friend', fb = b.friend === 'friend';
    if (fa !== fb) return fa ? -1 : 1;
    if (!!a.game !== !!b.game) return a.game ? -1 : 1;
    return a.display.localeCompare(b.display);
  }
  function pnDraw() {
    if (!pnEl) return;
    var s = pnSnap;
    var eyebrow = pnEl.querySelector('.patch-eyebrow');
    eyebrow.textContent = typeof lastPlayerCount === 'number' ? plural2(lastPlayerCount, 'person', 'people') + ' on Hub CLP right now' : 'Hub CLP';
    var html = '';
    if (!s) html = '<p class="pn-empty">Loading…</p>';
    else if (s.status === 'failed' || s.status === 'old') {
      html = '<p class="pn-note">' + (s.status === 'old' ? 'Reload the page to see who’s playing.' : 'Hub CLP Chat could not load. Check your connection.') + '</p>' + pnCounts();
    } else if (s.status === 'signedout' || s.status === 'banned' || s.status === 'idle') {
      html = '<p class="pn-note">Sign in to Hub CLP Chat to see who’s playing, join them and add friends.</p>' +
        (s.status === 'banned' ? '' : '<button class="btn btn-primary pn-signin" type="button" data-pn="chat">Sign in</button>') + pnCounts();
    } else if (s.status !== 'ready') {
      html = '<p class="pn-note">Connecting to Hub CLP Chat…</p>' + pnCounts();
    } else if (!s.available) {
      html = '<p class="pn-note">Playing now isn’t available right now. Try again in a few minutes.</p>' + pnCounts();
    } else {
      var players = s.players.slice().sort(pnSort);
      var byId = {};
      players.forEach(function (p) { byId[p.id] = p; });
      var friends = s.friends.map(function (f) { return byId[f.id] || f; }).sort(function (a, b) {
        if (!!a.since !== !!b.since) return a.since ? -1 : 1;
        return pnSort(a, b);
      });
      var onFriends = friends.filter(function (f) { return f.since; }).length;
      html = '<div class="pn-tabs" role="tablist">' +
        '<button type="button" role="tab" data-pn="tab" data-tab="everyone" aria-selected="' + (pnTab === 'everyone') + '">Everyone <span>' + players.length + '</span></button>' +
        '<button type="button" role="tab" data-pn="tab" data-tab="friends" aria-selected="' + (pnTab === 'friends') + '">Friends <span>' + onFriends + '/' + friends.length + '</span></button></div>';
      if (s.incoming.length) html += '<h3 class="pn-head">Friend requests</h3><ul class="pn-list">' + s.incoming.map(function (p) { return pnRow(p, 'incoming'); }).join('') + '</ul>';
      if (pnTab === 'friends') {
        html += friends.length ? '<h3 class="pn-head">Friends</h3><ul class="pn-list">' + friends.map(function (p) { return pnRow(p); }).join('') + '</ul>'
          : '<p class="pn-empty">No friends yet. Press Add friend next to someone in Everyone.</p>';
        if (s.outgoing.length) html += '<h3 class="pn-head">Sent</h3><ul class="pn-list">' + s.outgoing.map(function (p) { return pnRow(p, 'outgoing'); }).join('') + '</ul>';
      } else {
        html += players.length ? '<ul class="pn-list">' + players.map(function (p) { return pnRow(p); }).join('') + '</ul>'
          : '<p class="pn-empty">Nobody else is signed in and on Hub CLP right now.</p>';
        // The rest of the number at the top: people who aren't signed in can't be listed.
        if (lastGuestCount) html += '<p class="pn-empty">Plus ' + plural2(lastGuestCount, 'guest', 'guests') + ' on Hub CLP who ' + (lastGuestCount === 1 ? 'isn’t' : 'aren’t') + ' signed in, so they can’t be listed.</p>';
      }
      html += '<label class="pn-toggle"><span><b>Show what I’m playing</b><small>' +
        (s.showPlaying ? 'Other signed-in players can see what you have open.' : 'You are hidden. Nobody can see what you’re playing.') +
        '</small></span><input type="checkbox" class="pn-switch" data-pn-show' + (s.showPlaying ? ' checked' : '') + '></label>';
    }
    pnEl.querySelector('.pn-body').innerHTML = html;
  }
  function pnClick(e) {
    if (e.target.closest('[data-pn-close]')) { closePlayingNow(); return; }
    if (e.target.closest('[data-play]')) { closePlayingNow(); return; } // the page's own click handler opens it
    var b = e.target.closest('[data-pn]');
    if (!b || b.disabled) return;
    var a = b.getAttribute('data-pn');
    var id = Number(b.getAttribute('data-id'));
    if (a === 'tab') { pnTab = b.getAttribute('data-tab'); pnDraw(); return; }
    if (a === 'chat') { closePlayingNow(); loadChat().then(function (m) { m.open(chatBtn); }).catch(function () {}); return; }
    if (!chatModule || !pnSnap) return;
    if (a === 'join') {
      // Straight away, inside the click, so the browser allows the new tab.
      var p = pnSnap.players.filter(function (x) { return x.id === id; })[0];
      if (p && p.game && BY_ID[p.game]) { playGame(BY_ID[p.game]); closePlayingNow(); }
      return;
    }
    if (a === 'profile') { closePlayingNow(); chatModule.openUserProfile(id, chatBtn); return; }
    if (a === 'add' || a === 'accept' || a === 'decline' || a === 'cancel') {
      b.disabled = true;
      chatModule.friendAction(a, id).then(function (d) {
        showToast({ requested: 'Friend request sent', accepted: 'You are now friends', friends: 'You are already friends', declined: 'Request declined', cancelled: 'Request cancelled' }[d.result] || 'Done');
      }).catch(function (err) { b.disabled = false; showToast(err.message); });
    }
  }
  function pnChange(e) {
    var box = e.target;
    if (!box.hasAttribute || !box.hasAttribute('data-pn-show') || !chatModule) return;
    var want = box.checked;
    box.disabled = true;
    chatModule.setShowPlaying(want).then(function () {
      showToast(want ? 'Others can see what you’re playing' : 'Nobody can see what you’re playing now');
    }).catch(function (err) {
      box.checked = !want;
      box.disabled = false;
      showToast(err.message);
    });
  }
  function pnKey(e) {
    if (e.key === 'Escape' && pnEl) { e.stopPropagation(); e.preventDefault(); closePlayingNow(); }
  }
  function openPlayingNow() {
    if (pnEl) return;
    var el = document.createElement('div');
    el.id = 'pnow';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'pn-title');
    el.innerHTML =
      '<div class="patch-scrim" data-pn-close></div>' +
      '<div class="patch-card pn-card" tabindex="-1">' +
        '<button class="patch-x" type="button" data-pn-close aria-label="Close">' + uiIcon('close') + '</button>' +
        '<p class="patch-eyebrow"></p>' +
        '<h2 class="patch-title" id="pn-title">Playing now</h2>' +
        '<div class="pn-body"></div>' +
      '</div>';
    document.body.appendChild(el);
    pnEl = el;
    pnSnap = null;
    el.addEventListener('click', pnClick);
    el.addEventListener('change', pnChange);
    document.addEventListener('keydown', pnKey, true);
    pnDraw();
    pnTimer = setInterval(pnDraw, 30000); // "for N min"
    loadChat().then(function (m) {
      if (pnEl !== el) return;
      if (!m.onPeople) { pnSnap = { status: 'old' }; pnDraw(); return; }
      pnUnsub = m.onPeople(function (snap) { pnSnap = snap; pnDraw(); });
    }).catch(function () {
      if (pnEl !== el) return;
      pnSnap = { status: 'failed' };
      pnDraw();
    });
    requestAnimationFrame(function () {
      el.classList.add('open');
      el.querySelector('.patch-card').focus({ preventScroll: true });
    });
  }
  function closePlayingNow() {
    if (!pnEl) return;
    document.removeEventListener('keydown', pnKey, true);
    clearInterval(pnTimer);
    if (pnUnsub) { pnUnsub(); pnUnsub = null; }
    var el = pnEl;
    pnEl = null;
    el.classList.remove('open');
    el.classList.add('closing');
    setTimeout(function () { el.remove(); }, reduceMotion() ? 0 : 320);
    if (playersEl) playersEl.focus({ preventScroll: true });
  }

  function openChat() {
    chatBtn.classList.add('is-loading');
    loadChat().then(function (m) {
      chatBtn.classList.remove('is-loading');
      m.toggle(chatBtn);
    }).catch(function (err) {
      chatBtn.classList.remove('is-loading');
      console.warn('Hub CLP: the chat could not load.', err);
      showToast('The chat could not load. Check your connection.');
    });
  }

  // ---------------------------------------------------------------------------
  // Browse: a web browser inside Hub CLP (taken out on 2026-12-07 for the ads, back on
  // 2026-12-15). browse.js and browse.css load the first time the Browse button is pressed.
  // Websites run on the Browse server's own address, never on this one.
  // ---------------------------------------------------------------------------

  var BROWSE_VERSION = '?v=20261215bs';
  var browseModule = null;
  var browseLoading = null;

  function loadBrowse() {
    if (browseModule) return Promise.resolve(browseModule);
    if (!browseLoading) {
      var css = new Promise(function (resolve) {
        if (document.getElementById('browse-css')) { resolve(); return; }
        var link = document.createElement('link');
        link.id = 'browse-css';
        link.rel = 'stylesheet';
        link.href = 'browse.css' + BROWSE_VERSION;
        link.onload = resolve;
        link.onerror = resolve;
        document.head.appendChild(link);
      });
      browseLoading = Promise.all([css, import('./browse.js' + BROWSE_VERSION)]).then(function (res) {
        browseModule = res[1];
        return browseModule;
      });
      browseLoading.catch(function () { browseLoading = null; });
    }
    return browseLoading;
  }

  // What Browse uses from the hub.
  var browseApi = {
    loadChat: loadChat,
    openChat: function () { loadChat().then(function (m) { m.open(chatBtn); }); },
    openShop: function () { selectTab('shop'); }, // closes Browse too
    toast: showToast,
    onChange: function (open) {
      document.body.classList.toggle('browse-open', open);
      browseBtn.classList.toggle('is-active', open);
      browseBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
      browseBtn.setAttribute('aria-label', open ? 'Close Browse' : 'Open Browse');
      if (open) {
        if (sheetIsOpen()) closeSheet(true);
        if (state.searchOpen) closeSearch();
      }
      refreshGlass();
    }
  };

  function browseIsOpen() { return !!(browseModule && browseModule.isOpen()); }
  function closeBrowse() { if (browseIsOpen()) browseModule.close(); }

  function toggleBrowse() {
    browseBtn.classList.add('is-loading');
    loadBrowse().then(function (m) {
      browseBtn.classList.remove('is-loading');
      if (m.isOpen()) m.close(); else m.open(browseApi);
    }).catch(function (err) {
      browseBtn.classList.remove('is-loading');
      console.warn('Hub CLP: Browse could not load.', err);
      showToast('Browse could not load. Check your connection.');
    });
  }

  // Helpers other Hub CLP code may use from here (the chat uses toast). The members only
  // Desktop Mode used (its wallpaper, the dot grid, the countdown and the old setTheme name)
  // were taken out with it on 2026-12-03.
  window.SahurHub = {
    games: GAMES,
    byId: BY_ID,
    glyph: glyph,
    icon: uiIcon,
    escapeHtml: escapeHtml,
    search: function (query) {
      var terms = normalize(query).split(/\s+/).filter(Boolean);
      return terms.length ? searchGames(terms) : GAMES.slice();
    },
    isFavorite: isFavorite,
    toggleFavorite: function (id, sourceEl) { toggleFavorite(id, sourceEl || null); },
    favorites: function () { return state.favorites.slice(); },
    recent: function () { return state.recent.slice(); },
    play: function (id) { playGame(BY_ID[id]); },
    openModes: OPEN_MODES,
    getOpenMode: function () { return state.openMode; },
    setOpenMode: setOpenMode,
    isDark: isDark,
    isChristmas: isChristmas,
    skin: currentSkin,
    themes: THEMES,
    getTheme: themeChoice,
    setThemeChoice: setThemeChoice,
    glassModes: GLASS_MODES,
    getGlass: function () { return state.glass; },
    setGlass: setGlass,
    toast: showToast,
    ambient: setAmbient,
    reduceMotion: reduceMotion,
    glassUrl: LIQUID_GLASS_URL,
    chat: {
      load: loadChat,
      info: function () { return chatInfo; }
    }
  };

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  function onClick(e) {
    var target = e.target;

    var favBtn = target.closest('[data-fav]');
    if (favBtn) { toggleFavorite(favBtn.getAttribute('data-fav'), favBtn); return; }

    var railGo = target.closest('[data-rail]');
    if (railGo) {
      railEl.scrollBy({ left: railGo.getAttribute('data-rail') * railEl.clientWidth * 0.8, behavior: reduceMotion() ? 'auto' : 'smooth' });
      return;
    }

    // A cover in the rail: show it in the big picture, or open its details if it is there already.
    var pick = target.closest('[data-hero]');
    if (pick) {
      var picked = BY_ID[pick.getAttribute('data-hero')];
      if (picked === heroGame) openSheet(picked); else showHero(picked, true);
      return;
    }

    var favHero = target.closest('[data-fav-hero]');
    if (favHero) {
      toggleFavorite(favHero.getAttribute('data-fav-hero'), null);
      if (favHero.classList.contains('is-fav')) { bounce(favHero.querySelector('[data-icon]')); burst(favHero); }
      return;
    }

    var nowBtn = target.closest('[data-now]');
    if (nowBtn) {
      if (nowBtn.getAttribute('data-now') === 'chat') openChat(); else openPlayingNow();
      return;
    }

    var favSheet = target.closest('[data-fav-sheet]');
    if (favSheet) {
      toggleFavorite(favSheet.getAttribute('data-fav-sheet'), null);
      if (favSheet.classList.contains('is-fav')) {
        bounce(favSheet.querySelector('[data-icon]'));
        burst(favSheet.querySelector('[data-icon]'));
      }
      return;
    }

    var modeBtn = target.closest('[data-open-mode]');
    if (modeBtn) { setOpenMode(modeBtn.getAttribute('data-open-mode')); return; }

    var themeOpt = target.closest('[data-set-theme]');
    if (themeOpt) { setThemeChoice(themeOpt.getAttribute('data-set-theme'), themeOpt); return; }

    var maintBtn = target.closest('[data-maintenance]');
    if (maintBtn) { setMaintenance(maintBtn.getAttribute('data-maintenance') === 'on'); return; }
    var linkBtn = target.closest('[data-link-op]');
    if (linkBtn) { onLinkButton(linkBtn); return; }
    var glassOpt = target.closest('[data-set-glass]');
    if (glassOpt) { setGlass(glassOpt.getAttribute('data-set-glass')); return; }

    var snowOpt = target.closest('[data-snow-level]');
    if (snowOpt) { setSnowLevel(snowOpt.getAttribute('data-snow-level')); return; }

    if (target.closest('[data-stats-reset]')) { onStatsReset(); return; }

    // Leaderboards (in the sheet)
    var lbKind = target.closest('[data-lb-kind]');
    if (lbKind) { setLbKind(lbKind.getAttribute('data-lb-kind')); return; }
    var lbPeriod = target.closest('[data-lb-period]');
    if (lbPeriod) { setLbPeriod(lbPeriod.getAttribute('data-lb-period')); return; }
    var lbShow = target.closest('[data-lb-show]');
    if (lbShow) { setLbHidden(lbShow.getAttribute('data-lb-show') === 'off'); return; }
    if (target.closest('[data-lb-retry]')) { loadLeaderboard(false); return; }
    if (target.closest('[data-lb-chat]')) { lbOpenChat(); return; }

    var play = target.closest('[data-play]');
    if (play) { playGame(BY_ID[play.getAttribute('data-play')]); return; }

    var open = target.closest('[data-open]');
    if (open) { openSheet(BY_ID[open.getAttribute('data-open')]); return; }

    var chip = target.closest('[data-category]');
    if (chip) {
      if (chip.dataset.category === state.category) return;
      state.category = chip.dataset.category;
      syncChips(true);
      if (state.view === 'search') renderSearch(false); else renderHome(false);
      scheduleCapture(700);
      return;
    }

    var suggest = target.closest('[data-suggest]');
    if (suggest) {
      searchInput.value = suggest.getAttribute('data-suggest');
      onSearchInput();
      searchInput.focus({ preventScroll: true });
      return;
    }

    var go = target.closest('[data-goto]');
    if (go) { selectTab(go.getAttribute('data-goto')); return; }
  }

  // Large title fades and shrinks a little as the page scrolls (like iOS).
  var scrollFrame = 0;
  var edgeShown = false;
  function onScroll() {
    refreshGlass();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(function () {
      scrollFrame = 0;
      var y = app.scrollTop;
      var show = y > 8;
      if (show !== edgeShown) {
        edgeShown = show;
        topbar.classList.toggle('show', show); // solid once the page has scrolled
      }
      var header = views[state.view].querySelector('.view-header');
      if (!header) return;
      if (y <= 0 || reduceMotion()) {
        header.style.removeProperty('opacity');
        header.style.removeProperty('transform');
        return;
      }
      var p = clamp(y / 140, 0, 1);
      header.style.opacity = (1 - p * 0.75).toFixed(3);
      header.style.transform = 'translateY(' + (y * 0.22).toFixed(1) + 'px) scale(' + (1 - p * 0.05).toFixed(4) + ')';
    });
  }

  var resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      drawWallpaper();
      if (sheetIsOpen()) paintScrim(true);
      if (snow.canvas) sizeSnow();
      moveIndicator(false);
      syncRail();
      document.querySelectorAll('.chips').forEach(function (c) { placePill(c, false); });
    }, 120);
  }

  function setupKeyboardOffset() {
    var vv = window.visualViewport;
    if (!vv) return;
    function update() {
      var covered = window.innerHeight - vv.height - vv.offsetTop;
      document.documentElement.style.setProperty('--kb', covered > 80 ? Math.round(covered) + 'px' : '0px');
    }
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
  }

  function setupEvents() {
    content.addEventListener('click', onClick);
    sheet.addEventListener('click', onClick);
    // The opsec picker on the Leaderboards
    sheet.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'lb-game') setLbGame(e.target.value);
    });
    app.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    topbar.addEventListener('click', function (e) {
      if (!e.target.closest('[data-goto]')) return;
      if (sheetIsOpen()) closeSheet(true);
      selectTab('home');
    });
    railEl.addEventListener('scroll', syncRail, { passive: true });
    railEl.addEventListener('pointerover', onRailOver, { passive: true });
    railEl.addEventListener('pointerleave', function () { clearTimeout(heroTimer); });
    // No small copy of a cover: use the full one.
    document.addEventListener('error', function (e) {
      var full = e.target && e.target.getAttribute && e.target.getAttribute('data-full');
      if (full) { e.target.removeAttribute('data-full'); e.target.src = full; }
    }, true);
    // The top bar's empty slots move with its buttons (coins, a longer number) and the scrollbar.
    if (window.ResizeObserver) {
      var barWatch = new ResizeObserver(placeBar);
      [app, content, tabbar, $('tabs-slot'), $('search-slot')].forEach(function (el) { barWatch.observe(el); });
    }
    wideQuery.addEventListener('change', function () {
      syncBars();
      placeBar();
      moveIndicator(false);
      restartGlass();
    });
    content.addEventListener('pointerdown', function (e) {
      var card = e.target.closest('.card');
      if (card && !e.target.closest('.fav-btn, .card-play')) card.classList.add('is-pressed');
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
      content.addEventListener(type, function () {
        content.querySelectorAll('.card.is-pressed').forEach(function (c) { c.classList.remove('is-pressed'); });
      });
    });

    // Pictures and links can't be dragged off the page (Firefox ignores the CSS for this).
    document.addEventListener('dragstart', function (e) {
      if (!(e.target && e.target.closest && e.target.closest('input, textarea'))) e.preventDefault();
    });

    statsBtn.addEventListener('click', function () {
      bounce(statsBtn.querySelector('[data-icon]'));
      openStats();
    });
    coinChip.querySelector('.coin-ico').innerHTML = COIN_SVG;
    coinChip.addEventListener('click', function () {
      if (sheetIsOpen()) closeSheet();
      if (state.searchOpen) closeSearch();
      selectTab('shop');
    });
    // Coming back to the tab (maybe on a new day) updates the streak, and the leaderboard if it is open.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (window.SahurHubStats) {
        window.SahurHubStats.markVisit();
        updateStreakChip();
      }
      if (state.leaderboardOpen) loadLeaderboard(true);
    });

    settingsBtn.addEventListener('click', function () {
      bounce(settingsBtn.querySelector('[data-icon]'));
      openSettings();
    });
    leaderboardBtn.addEventListener('click', function () {
      bounce(leaderboardBtn.querySelector('[data-icon]'));
      openLeaderboard();
    });

    chatBtn.addEventListener('click', openChat);
    browseBtn.addEventListener('click', toggleBrowse);
    // On wide screens the field always shows: clicking it (or typing) opens the Search page.
    searchInput.addEventListener('click', openSearch);
    tabbar.addEventListener('pointerdown', lensDown);
    tabbar.addEventListener('pointermove', lensMove);
    tabbar.addEventListener('pointerup', lensUp);
    tabbar.addEventListener('pointercancel', lensUp);
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        if (lens.suppressClick) { lens.suppressClick = false; return; }
        bounce(tab.querySelector('[data-icon]'));
        selectTab(tab.dataset.view);
      });
    });

    searchBtn.addEventListener('click', function () {
      if (state.searchOpen) closeSearch(); else openSearch();
    });
    searchInput.addEventListener('input', onSearchInput);
    searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var firstCard = $('search-grid').querySelector('.card');
        if (firstCard) { searchInput.blur(); openSheet(BY_ID[firstCard.dataset.id]); }
      }
    });
    searchClear.addEventListener('click', function () {
      searchInput.value = '';
      onSearchInput();
      searchInput.focus({ preventScroll: true });
    });
    $('search-all-cats').addEventListener('click', function () {
      state.category = 'All';
      syncChips(true);
      renderSearch(false);
    });
    $('clear-recent').addEventListener('click', clearRecent);

    sheetClose.addEventListener('click', function () { closeSheet(); });
    scrim.addEventListener('click', function () { closeSheet(); });
    scrim.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
    scrim.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    setupSheetDrag();

    document.addEventListener('keydown', function (e) {
      if (e.target && e.target.closest && e.target.closest('#chat-root')) return; // typing in the chat
      if (e.key === 'Escape') {
        if (sheetIsOpen()) { closeSheet(); return; }
        if (state.searchOpen) { closeSearch(); return; }
      }
      trapFocus(e);
      var tag = document.activeElement && document.activeElement.tagName;
      var typing = tag === 'INPUT' || tag === 'TEXTAREA';
      if (!typing && !sheetIsOpen() && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
        e.preventDefault();
        openSearch();
      }
      if (!typing && !sheetIsOpen() && !pnEl && !patchEl && !browseIsOpen()) heroKey(e);
    });

    window.addEventListener('sahurhub:maintenance', syncMaintenance);
    setupKeyboardOffset();
  }

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  function intro() {
    if (reduceMotion()) return;
    [heroEl, $('school'), $('now')].forEach(function (el, i) {
      el.animate([{ opacity: 0, transform: 'translateY(30px) scale(.97)' }, { opacity: 1, transform: 'none' }],
        { duration: 900, delay: i * 90, easing: EASE_SOFT, fill: 'backwards' });
    });
    railEl.querySelectorAll('.rail-item').forEach(function (el, i) {
      el.animate([{ opacity: 0, transform: 'translateY(40px) scale(.8)' }, { opacity: 1, transform: 'none' }],
        { duration: 700, delay: 160 + Math.min(i, 9) * 45, easing: SPRING, fill: 'backwards' });
    });
    views.home.querySelectorAll('.section-head, .chip').forEach(function (el, i) {
      el.animate(
        [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
        { duration: 700, delay: 220 + i * 35, easing: EASE_SOFT, fill: 'backwards' }
      );
    });
  }

  function start() {
    fillIcons(document);
    applyThemeAttrs(themeChoice());
    // Stats: mark today as visited and count time while Hub CLP is on screen.
    if (window.SahurHubStats) {
      window.SahurHubStats.markVisit();
      window.SahurHubStats.track('site');
    }
    updateStreakChip();
    startPlayerCount();

    renderRail();
    showHero(railGames()[0]);
    setupHeroAuto();
    renderNow();
    drawWallpaper();
    requestAnimationFrame(function () { document.documentElement.classList.add('wallpaper-ready'); });

    updateChristmas();
    renderChips($('home-chips'));
    renderChips($('search-chips'));
    renderHome(true);
    placePill($('home-chips'), false);
    syncBars();
    placeBar();
    updateTabs(false);
    intro();
    if (document.fonts) {
      document.fonts.ready.then(function () {
        placeBar();
        moveIndicator(false);
        syncRail();
        document.querySelectorAll('.chips').forEach(function (c) { placePill(c, false); });
      });
    }
    setupEvents();

    requestAnimationFrame(function () {
      requestAnimationFrame(function () { document.body.classList.add('ready'); });
    });
    schedulePatchNotes();

    initGlass();

    // If this device already has a chat account, connect quietly so the
    // Chat button can show unread messages.
    if (storage.getRaw(CHAT_SESSION_KEY)) {
      idle(function () { loadChat().catch(function () {}); }, { timeout: 4000 });
      // Signed in: send this device's past Stats for the Leaderboards (once per device).
      idle(function () { lbImportStats(); }, { timeout: 8000 });
    }
  }

  start();
})();
