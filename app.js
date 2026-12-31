/* Vino - Einkaufsliste / shopping list */
(function () {
  'use strict';

  /* ================= Brand ================= */
  var BRAND = { name: 'Vino', tag: 'Einkaufslisten', logo: 'logo.png' };
  var logoImg = function (cls) { return '<img class="' + cls + '" src="' + BRAND.logo + '" alt="">'; };
  var VERSION = '2.2.0';
  var SYNC_URL = 'https://korb-sync.v-bargstaedt.workers.dev';
  var LS = 'korb.v1'; // keep the old key: the name changed, the stored data must not

  /* ================= Helpers ================= */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var uid = function () { return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var norm = function (s) {
    return String(s || '').toLowerCase()
      .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  };
  var eur = function (n) {
    if (n == null || isNaN(n)) return '–';
    return Number(n).toFixed(2).replace('.', ',') + ' €';
  };
  var DAY = 86400000;
  var dayKey = function (t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
  var lastU = 0;
  var nowU = function () { lastU = Math.max(Date.now(), lastU + 1); return lastU; };

  var CAT_COLORS = {
    'Obst': '#ffe4dc', 'Gemüse': '#e2f2dc', 'Brot & Backwaren': '#f8ecd6',
    'Milch & Eier': '#e6eefb', 'Käse & Wurst': '#fbe6ec', 'Fleisch & Fisch': '#fde0e0',
    'Getränke': '#dff0f5', 'Kaffee & Tee': '#ece2d8', 'Vorrat & Konserven': '#f2eddd',
    'Nudeln & Reis': '#fdf0d0', 'Gewürze & Saucen': '#f9e3d3', 'Süßes & Snacks': '#fbe4f0',
    'Tiefkühl': '#e3edf9', 'Backen': '#f7e7de', 'Haushalt & Drogerie': '#e8e6f5',
    'Tierbedarf': '#e9eedd', 'Eigene': '#ecebe6'
  };

  /* ================= Product database ================= */
  var PRODUCTS = [];
  var PINDEX = {};
  var EN = window.KORB_EN || {};
  var TAGS = window.KORB_TAGS || {};
  var CATS_EN = window.KORB_CATS_EN || {};
  /* Markennamen (in den Tags mit "+" markiert): dafuer nur Treffer an Wortgrenzen */
  var BRANDS = {};
  Object.keys(TAGS).forEach(function (k) {
    String(TAGS[k]).split(/\s+/).forEach(function (w) {
      if (w.charAt(0) === '+') BRANDS[norm(w.slice(1))] = 1;
    });
  });
  (function () {
    var src = window.KORB_PRODUCTS || {};
    Object.keys(src).forEach(function (cat) {
      src[cat].forEach(function (p) {
        var o = { n: p[0], en: EN[p[0]] || '', e: p[1], p: p[2], u: p[3], c: cat, t: TAGS[p[0]] || '' };
        PRODUCTS.push(o);
        PINDEX[norm(p[0])] = o;
        if (o.en) PINDEX[norm(o.en)] = o;
      });
    });
  })();
  var CATS = window.KORB_CATS || [];

  function catColor(c) { return CAT_COLORS[c] || '#ecebe6'; }
  function lookup(name) { return PINDEX[norm(name)] || null; }

  /* ================= State ================= */
  function fresh() {
    return { acct: null, refs: [], lists: {}, hist: [], custom: [], prices: {},
      lang: 'de', theme: 'dark', ui: { view: 'lists', listId: null }, status: 'local', lastSync: 0 };
  }
  var S = fresh();
  try {
    var raw = localStorage.getItem(LS);
    if (raw) {
      var o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        S = Object.assign(fresh(), o);
        S.ui = Object.assign({ view: 'lists', listId: null }, o.ui || {});
      }
    }
  } catch (e) { }
  if (S.lang !== 'en') S.lang = 'de';
  if (S.theme !== 'light') S.theme = 'dark';

  function applyTheme() {
    var t = S.theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'light' ? '#f5f3ef' : '#0b0c0f');
  }
  applyTheme();

  /* i18n: German text first, English second */
  function L_(de, en) { return S.lang === 'en' ? en : de; }
  function disp(k) {
    if (S.lang === 'en') { var p = PINDEX[norm(k)]; if (p && p.en) return p.en; }
    return k;
  }
  function catName(c) { return S.lang === 'en' ? (CATS_EN[c] || c) : c; }

  function pruneState() {
    var cut = Date.now() - 30 * DAY;
    S.hist = S.hist.filter(function (h) { return !(h.del && (h.u || h.t || 0) < cut); });
    Object.keys(S.lists).forEach(function (id) {
      var l = S.lists[id];
      if (l && l.items) l.items = l.items.filter(function (i) { return !(i.del && (i.u || 0) < cut); });
    });
  }

  function migrate() {
    Object.keys(S.lists).forEach(function (id) {
      (S.lists[id].items || []).forEach(function (i) {
        if (!i.k) { var p = lookup(i.n); i.k = p ? p.n : i.n; }
      });
    });
    S.hist.forEach(function (h) {
      if (!h.k) { var p = lookup(h.n); h.k = p ? p.n : h.n; }
    });
  }
  migrate();
  pruneState();

  function save() {
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { }
  }
  function toast(t) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = t; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2100);
  }

  /* ================= Lists ================= */
  function myRefs() { return S.refs || []; }
  function myLists() {
    return myRefs().map(function (r) { return S.lists[r.id]; }).filter(Boolean)
      .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  }
  function getList(id) { return S.lists[id]; }
  function priceFor(name, def) {
    var p = S.prices[norm(name)];
    return (p == null ? def : p);
  }
  function openItems(l) { return (l.items || []).filter(function (i) { return !i.done && !i.del; }); }
  function doneItems(l) { return (l.items || []).filter(function (i) { return i.done && !i.del; }); }
  function listTotal(l) {
    return openItems(l).reduce(function (s, i) { return s + (i.p || 0) * (i.q || 1); }, 0);
  }

  function randCode() {
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    var buf = new Uint8Array(6);
    if ((window.crypto || {}).getRandomValues) crypto.getRandomValues(buf);
    else for (var j = 0; j < 6; j++) buf[j] = Math.floor(Math.random() * 256);
    for (var i = 0; i < 6; i++) s += A[buf[i] % A.length];
    return s;
  }

  function newList(name) {
    var l = { id: uid(), name: name || L_('Meine Liste', 'My list'), owner: true, code: randCode(), rev: 0, items: [], at: Date.now() };
    S.lists[l.id] = l;
    S.refs.push({ id: l.id, name: l.name, owner: true, code: l.code });
    save(); queueSync();
    return l;
  }

  function addProduct(l, prod, qty, amt) {
    var n = (qty && qty > 0) ? qty : 1;
    var flag = amtFlag(prod, amt) ? 1 : 0;
    var ex = (l.items || []).filter(function (i) { return !i.del && norm(i.k) === norm(prod.n); })[0];
    if (ex) {
      ex.q = (ex.q || 1) + n; ex.u = nowU();
      if (flag) ex.am = 1;
      if (ex.done) {
        ex.done = 0;
        if (ex.h) { S.hist.forEach(function (h) { if (h.id === ex.h) { h.del = 1; h.u = nowU(); } }); ex.h = null; }
      }
    } else {
      l.items.push({
        id: uid(), k: prod.n, e: prod.e, c: prod.c || 'Eigene',
        p: priceFor(prod.n, prod.p == null ? 0 : prod.p), q: n, am: flag, done: 0, at: Date.now(), u: nowU()
      });
    }
    touch(l);
  }

  function addCustom(l, name, qty) {
    var clean = String(name || '').trim().slice(0, 40);
    if (!clean) return;
    var known = lookup(clean);
    if (known) { addProduct(l, known, qty); return; }
    var c = S.custom.filter(function (x) { return norm(x.n) === norm(clean); })[0];
    if (!c) {
      c = { n: clean, e: clean.charAt(0).toUpperCase(), at: Date.now() };
      S.custom.push(c);
    }
    addProduct(l, { n: clean, e: c.e, p: 0, c: 'Eigene' }, qty);
  }

  function toggleItem(l, it) {
    it.u = nowU();
    if (it.done) {
      it.done = 0;
      if (it.h) {
        S.hist.forEach(function (h) { if (h.id === it.h) { h.del = 1; h.u = nowU(); } });
        it.h = null;
      }
    } else {
      it.done = 1;
      var h = { id: uid(), t: Date.now(), u: nowU(), k: it.k, p: it.p || 0, q: it.q || 1 };
      S.hist.push(h); it.h = h.id;
      if (S.hist.length > 4000) S.hist = S.hist.slice(-4000);
    }
    touch(l);
  }

  /* ================= Sync ================= */
  var syncBusy = false, syncQueued = false, syncTimer = null;

  function setStatus(s) { S.status = s; paintStatus(); }
  function paintStatus() {
    var el = $('#syncDot');
    if (!el) return;
    var map = {
      ok: ['ok', L_('Synchronisiert', 'Synced')],
      busy: ['busy', L_('Synchronisiere…', 'Syncing…')],
      off: ['off', L_('Offline', 'Offline')],
      local: ['', L_('Nur auf diesem Gerät', 'This device only')],
      auth: ['off', L_('Anmeldung nötig', 'Sign-in needed')]
    };
    var m = map[S.status] || map.local;
    el.className = 'sync';
    el.innerHTML = '<span class="dot ' + m[0] + '"></span>' + m[1];
  }

  function queueSync() {
    if (!S.acct) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { sync(); }, 1200);
  }

  function touch(l) {
    l.dc = (l.dc || 0) + 1;
    l.dirty = true;
    l.at = Date.now();
    save(); queueSync();
  }

  function api(path, body) {
    return fetch(SYNC_URL + path, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.code = j.error; throw e; }
        return j;
      });
    });
  }

  function mergeItems(a, b) {
    var m = new Map();
    (a || []).forEach(function (i) { m.set(i.id, i); });
    (b || []).forEach(function (i) { var c = m.get(i.id); if (!c || (i.u || 0) >= (c.u || 0)) m.set(i.id, i); });
    return Array.from(m.values());
  }
  function mergeHist(a, b) {
    var m = new Map();
    (a || []).forEach(function (h) { if (h && h.id) m.set(h.id, h); });
    (b || []).forEach(function (h) {
      if (!h || !h.id) return;
      var c = m.get(h.id);
      if (!c || (h.u || h.t || 0) >= (c.u || c.t || 0)) m.set(h.id, h);
    });
    return Array.from(m.values()).sort(function (x, y) { return x.t - y.t; }).slice(-4000);
  }
  function mergeCustom(a, b) {
    var m = new Map();
    (a || []).forEach(function (c) { m.set(norm(c.n), c); });
    (b || []).forEach(function (c) { m.set(norm(c.n), c); });
    return Array.from(m.values());
  }

  function sync() {
    if (!S.acct) { setStatus('local'); return Promise.resolve(); }
    if (syncBusy) { syncQueued = true; return Promise.resolve(); }
    syncBusy = true; setStatus('busy');
    var dirty = Object.keys(S.lists).filter(function (id) { return S.lists[id].dirty; });
    var sent = {};
    var lists = dirty.map(function (id) {
      var l = S.lists[id];
      sent[id] = l.dc || 0;
      return { id: id, baseRev: l.rev || 0, name: l.name, items: l.items || [] };
    });
    return api('/sync', {
      name: S.acct.name, pass: S.acct.pass,
      acct: { hist: S.hist, custom: S.custom, prices: S.prices, refs: S.refs },
      lists: lists
    }).then(function (res) {
      applySync(res);
      dirty.forEach(function (id) {
        var l = S.lists[id];
        if (l && (l.dc || 0) === sent[id]) l.dirty = false;
      });
      S.lastSync = Date.now();
      setStatus('ok');
    }).catch(function (e) {
      setStatus(e.code === 'auth' ? 'auth' : 'off');
    }).then(function () {
      syncBusy = false;
      if (syncQueued) { syncQueued = false; sync(); }
    });
  }

  function applySync(res) {
    pruneState();
    if (!res || !res.acct) return;
    S.hist = mergeHist(S.hist, res.acct.hist);
    S.custom = mergeCustom(S.custom, res.acct.custom);
    S.prices = Object.assign({}, res.acct.prices || {}, S.prices);
    if (res.acct.refs) S.refs = res.acct.refs;
    (res.lists || []).forEach(function (d) {
      var l = S.lists[d.id] || { id: d.id, items: [], at: Date.now() };
      l.name = d.name || l.name;
      l.owner = !!d.owner;
      l.code = d.code || l.code;
      l.rev = d.rev || 0;
      l.items = mergeItems(l.items, d.items);
      S.lists[d.id] = l;
    });
    var ids = {};
    S.refs.forEach(function (r) { ids[r.id] = 1; });
    Object.keys(S.lists).forEach(function (id) { if (!ids[id]) delete S.lists[id]; });
    save();
  }

  function login(name, pass) {
    return api('/auth', { name: name, pass: pass }).then(function (res) {
      S.acct = { name: res.name || name, pass: pass };
      if (res.acct) applySync({ acct: res.acct, lists: [] });
      save();
      return sync().then(function () { return res; });
    });
  }

  /* ================= Statistics ================= */
  function computeStats() {
    var h = S.hist.filter(function (e) { return !e.del; }).sort(function (a, b) { return a.t - b.t; });
    var total = 0, byName = {}, days = {};
    h.forEach(function (e) {
      var v = (e.p || 0) * (e.q || 1);
      total += v;
      days[dayKey(e.t)] = 1;
      var k = norm(e.k || e.n);
      var o = byName[k] || (byName[k] = { k: e.k || e.n, count: 0, sum: 0, qty: 0, first: e.t, last: e.t, daySet: {} });
      o.count++; o.sum += v; o.qty += (e.q || 1);
      o.first = Math.min(o.first, e.t); o.last = Math.max(o.last, e.t);
      o.daySet[dayKey(e.t)] = 1;
    });
    var trips = Object.keys(days).length;
    var now = new Date();
    var mStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    var monthSpend = h.filter(function (e) { return e.t >= mStart; }).reduce(function (s, e) { return s + (e.p || 0) * (e.q || 1); }, 0);

    var months = [];
    for (var i = 5; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      var next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime();
      var sum = h.filter(function (e) { return e.t >= d.getTime() && e.t < next; })
        .reduce(function (s, e) { return s + (e.p || 0) * (e.q || 1); }, 0);
      months.push({ label: d.toLocaleDateString(S.lang === 'en' ? 'en-GB' : 'de-DE', { month: 'short' }).replace('.', ''), sum: sum });
    }

    var repeats = Object.keys(byName).map(function (k) {
      var o = byName[k];
      var ds = Object.keys(o.daySet).sort();
      var gap = 0;
      if (ds.length > 1) {
        var t0 = new Date(ds[0] + 'T12:00:00').getTime();
        var t1 = new Date(ds[ds.length - 1] + 'T12:00:00').getTime();
        gap = Math.max(0, (t1 - t0) / DAY / (ds.length - 1));
      }
      return { k: o.k, count: o.count, sum: o.sum, qty: o.qty, last: o.last, gap: gap, days: ds.length };
    }).sort(function (a, b) { return b.count - a.count || b.sum - a.sum; });

    var topSpend = repeats.slice().sort(function (a, b) { return b.sum - a.sum; });

    return {
      total: total, trips: trips, monthSpend: monthSpend,
      avgTrip: trips ? total / trips : 0,
      months: months, repeats: repeats, topSpend: topSpend, count: h.length
    };
  }

  function relDay(t) {
    var d = Math.floor((Date.now() - t) / DAY);
    if (d <= 0) return L_('heute', 'today');
    if (d === 1) return L_('gestern', 'yesterday');
    return L_('vor ' + d + ' Tagen', d + ' days ago');
  }
  function emojiFor(k) { var p = lookup(k); return (p && p.e) || String(k || '?').charAt(0).toUpperCase(); }
  function isLetterTile(e) { return /^[A-Za-zÄÖÜäöü0-9]$/.test(e || ''); }

  var SVG = {'lists': '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>', 'stats': '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>', 'settings': '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64 1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9v.1a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>', 'back': '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>', 'edit': '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>', 'share': '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1L11.5 4.4"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.5-1.5"/></svg>'};

  /* ================= Views ================= */
  function tabs(active) {
    var t = [['lists', '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>', L_('Listen', 'Lists')], ['stats', '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>', L_('Statistik', 'Stats')], ['settings', '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64 1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9v.1a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>', L_('Einstellungen', 'Settings')]];
    return '<nav class="tabbar">' + t.map(function (x) {
      return '<button data-act="nav" data-to="' + x[0] + '" class="' + (active === x[0] ? 'on' : '') + '">' +
        '<span class="ti">' + x[1] + '</span>' + x[2] + '</button>';
    }).join('') + '</nav>';
  }

  function langPill() {
    return '<button class="icon ghost" data-act="lang" title="Deutsch / English" style="font-size:12px;font-weight:800;width:44px">' +
      (S.lang === 'en' ? 'EN' : 'DE') + '</button>';
  }

  function viewLists() {
    var ls = myLists();
    var cards = ls.map(function (l) {
      var open = openItems(l);
      var badge = open.length ? emojiFor(open[0].k) : '📝';
      var sub = open.length + ' ' + L_('offen', 'open') + ' · ' + eur(listTotal(l)) + (l.owner ? '' : ' · ' + L_('geteilt', 'shared'));
      return '<button class="card" data-act="open" data-id="' + l.id + '">' +
        '<span class="badge">' + esc(isLetterTile(badge) ? '🔤' : badge) + '</span>' +
        '<span class="body"><span class="nm">' + esc(l.name) + '</span><span class="sub">' + esc(sub) + '</span></span>' +
        '<span class="chev">›</span></button>';
    }).join('');

    return '<header class="topbar">' +
      '<div class="brand"><span class="mark">' + logoImg('markimg') + '</span>' +
      '<div><div class="bname">' + esc(BRAND.name) + '</div><div class="btag">' +
      esc(S.lang === 'en' ? 'Shopping lists' : BRAND.tag) + '</div></div></div>' +
      '<span id="syncDot" class="sync"></span>' + langPill() +
      '</header>' +
      '<main class="page">' +
      (ls.length ? '<div class="cards">' + cards + '</div>'
        : '<div class="empty"><span class="big">' + logoImg('bigimg') + '</span>' + L_('Noch keine Liste.<br>Leg deine erste Einkaufsliste an.', 'No list yet.<br>Create your first shopping list.') + '</div>') +
      '<div class="rowbtns"><button class="btn primary" data-act="newList">+ ' + L_('Neue Liste', 'New list') + '</button>' +
      '<button class="btn" data-act="join">' + L_('Beitreten', 'Join') + '</button></div>' +
      '<p class="hint">' + L_('Tippe in einer Liste auf ein Produkt, um es abzuhaken. Gedrückt halten öffnet Menge und Preis.',
        'Tap a product in a list to tick it off. Press and hold opens quantity and price.') + '</p>' +
      '</main>' + tabs('lists');
  }

  function tileHTML(l, it) {
    var e = it.e || emojiFor(it.k);
    var em = isLetterTile(e) ? '<span class="em letter">' + esc(e) + '</span>' : '<span class="em">' + esc(e) + '</span>';
    return '<button class="tile' + (it.done ? ' done' : '') + '" style="--c:' + catColor(it.c || (lookup(it.k) || {}).c) + '"' +
      ' data-act="toggle" data-id="' + it.id + '">' + em +
      '<span class="nm">' + esc(disp(it.k)) + '</span>' +
      ((amountText(it) ? '<span class="qty">' + esc(amountText(it)) + '</span>'
        : ((it.q || 1) !== 1 ? '<span class="qty">' + esc(fmtNum(it.q || 1)) + '</span>' : ''))) +
      '</button>';
  }

  function viewList(id) {
    var l = getList(id);
    if (!l) { S.ui.view = 'lists'; return viewLists(); }
    var open = openItems(l).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var done = doneItems(l).slice().sort(function (a, b) { return (b.u || 0) - (a.u || 0); });

    var body = '';
    if (!open.length && !done.length) {
      body = '<div class="empty"><span class="big">🛒</span>' +
        L_('Diese Liste ist leer.<br>Tippe auf +, um Produkte hinzuzufügen.', 'This list is empty.<br>Tap + to add products.') + '</div>';
    } else {
      body = '<div class="meta">' + open.length + ' ' + L_('offen', 'open') + ' · ' +
        L_('geschätzt', 'about') + ' ' + eur(listTotal(l)) +
        (l.owner ? '' : ' · ' + L_('geteilte Liste', 'shared list')) + '</div>' +
        '<div class="grid">' + open.map(function (it) { return tileHTML(l, it); }).join('') + '</div>';
      if (done.length) {
        body += '<div class="sectionhead"><span>' + L_('Erledigt', 'Done') + ' (' + done.length + ')</span>' +
          '<button data-act="clearDone" data-id="' + l.id + '">' + L_('Liste aufräumen', 'Clear list') + '</button></div>' +
          '<div class="grid">' + done.map(function (it) { return tileHTML(l, it); }).join('') + '</div>';
      }
    }

    return '<header class="topbar">' +
      '<button class="icon ghost" data-act="nav" data-to="lists" aria-label="' + L_('Zurück', 'Back') + '">' + SVG.back + '</button>' +
      '<div class="title">' + esc(l.name) + '</div>' +
      '<button class="icon ghost" data-act="rename" data-id="' + l.id + '" aria-label="' + L_('Umbenennen', 'Rename') + '">' + SVG.edit + '</button>' +
      '<button class="icon ghost" data-act="share" data-id="' + l.id + '" aria-label="' + L_('Teilen', 'Share') + '">' + SVG.share + '</button>' +
      '</header>' +
      '<main class="page">' + body + '</main>' +
      '<button class="fab" data-act="add" data-id="' + l.id + '">+</button>' + tabs('lists');
  }

  function viewStats() {
    var st = computeStats();
    var max = Math.max.apply(null, st.months.map(function (m) { return m.sum; }).concat([1]));
    var chart = '<div class="chart">' + st.months.map(function (m, i) {
      var hgt = Math.max(3, Math.round(m.sum / max * 100));
      var isNow = i === st.months.length - 1;
      return '<div class="col"><div class="bar' + (isNow ? ' on' : '') + '" style="height:' + hgt + '%"></div>' +
        '<div class="lb">' + esc(m.label) + '</div></div>';
    }).join('') + '</div>';

    var repeats = st.repeats.filter(function (r) { return r.count > 1; }).slice(0, 12);
    var rows = repeats.map(function (r) {
      var gap = (r.days > 1 && r.gap >= 1)
        ? L_('alle ~' + Math.round(r.gap) + ' Tage', 'every ~' + Math.round(r.gap) + ' days')
        : L_('unregelmäßig', 'irregular');
      return '<div class="row"><span class="ic' + (isLetterTile(emojiFor(r.k)) ? ' letter' : '') + '">' + esc(emojiFor(r.k)) + '</span>' +
        '<span class="t"><span class="n">' + esc(disp(r.k)) + '</span>' +
        '<span class="d">' + r.count + L_('× gekauft', '× bought') + ' · ' + gap + ' · ' +
        L_('zuletzt ', 'last ') + relDay(r.last) + '</span></span>' +
        '<span class="r">' + eur(r.sum) + '</span></div>';
    }).join('') || '<div class="empty">' + L_('Noch keine Wiederholungen. Hak ein paar Einkäufe ab, dann siehst du hier deine Muster.',
      'No repeats yet. Tick off a few purchases and your patterns show up here.') + '</div>';

    var top = st.topSpend.slice(0, 6).map(function (r) {
      return '<div class="row"><span class="ic' + (isLetterTile(emojiFor(r.k)) ? ' letter' : '') + '">' + esc(emojiFor(r.k)) + '</span>' +
        '<span class="t"><span class="n">' + esc(disp(r.k)) + '</span><span class="d">' + r.count + '× · ' + r.qty + ' ' +
        L_('Stück', 'items') + '</span></span>' +
        '<span class="r">' + eur(r.sum) + '</span></div>';
    }).join('') || '';

    return '<header class="topbar"><div class="title">' + L_('Statistik', 'Statistics') + '</div></header>' +
      '<main class="page">' +
      '<div class="statgrid">' +
      '<div class="stat"><div class="k">' + L_('Dieser Monat', 'This month') + '</div><div class="v">' + eur(st.monthSpend) + '</div>' +
      '<div class="s">' + st.count + ' ' + L_('Artikel insgesamt', 'items in total') + '</div></div>' +
      '<div class="stat"><div class="k">' + L_('Ø pro Einkauf', 'Avg per trip') + '</div><div class="v">' + eur(st.avgTrip) + '</div>' +
      '<div class="s">' + st.trips + ' ' + L_('Einkäufe', 'shopping trips') + '</div></div>' +
      '<div class="stat"><div class="k">' + L_('Insgesamt', 'In total') + '</div><div class="v">' + eur(st.total) + '</div>' +
      '<div class="s">' + L_('seit dem ersten Einkauf', 'since the first trip') + '</div></div>' +
      '<div class="stat"><div class="k">' + L_('Ø pro Monat', 'Avg per month') + '</div><div class="v">' +
      eur(st.months.reduce(function (s, m) { return s + m.sum; }, 0) / 6) + '</div>' +
      '<div class="s">' + L_('letzte 6 Monate', 'last 6 months') + '</div></div>' +
      '</div>' +
      '<div class="sectionhead"><span>' + L_('Ausgaben', 'Spending') + '</span></div>' + chart +
      '<div class="sectionhead"><span>' + L_('Immer wieder', 'Bought again and again') + '</span></div>' + '<div class="rows">' + rows + '</div>' +
      (top ? '<div class="sectionhead"><span>' + L_('Größte Posten', 'Biggest items') + '</span></div><div class="rows">' + top + '</div>' : '') +
      '<p class="hint">' + L_('Gezählt wird, was du abhakst. Preise sind Richtwerte und pro Produkt änderbar (Produkt gedrückt halten).',
        'Only what you tick counts. Prices are estimates and can be changed per product (press and hold).') + '</p>' +
      '</main>' + tabs('stats');
  }

  function viewSettings() {
    var acct = S.acct;
    var acctBlock = acct
      ? '<div class="rows"><div class="row"><span class="ic">👤</span><span class="t"><span class="n">' + esc(acct.name) + '</span>' +
      '<span class="d">' + (S.status === 'ok' ? L_('Synchronisiert', 'Synced') : S.status === 'off' ? L_('Keine Verbindung', 'No connection')
        : S.status === 'auth' ? L_('Anmeldung abgelaufen', 'Sign-in expired') : L_('Bereit', 'Ready')) + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="syncNow">Sync</button></span></div>' +
      '<div class="row"><span class="ic">🚪</span><span class="t"><span class="n">' + L_('Abmelden', 'Sign out') + '</span>' +
      '<span class="d">' + L_('Liste bleibt auf diesem Gerät', 'The list stays on this device') + '</span></span>' +
      '<span class="r"><button class="btn small danger" data-act="logout">' + L_('Abmelden', 'Sign out') + '</button></span></div></div>'
      : '<p class="hint">' + L_('Ohne Konto bleibt alles nur auf diesem Gerät. Mit Name und Passwort wird deine Liste gespeichert und auf allen Geräten gleich gehalten.',
        'Without an account everything stays on this device. With a name and passphrase your list is saved and kept in sync across devices.') + '</p>' +
      '<button class="btn primary block" data-act="loginSheet">' + L_('Anmelden / Konto erstellen', 'Sign in / create account') + '</button>';

    var listRows = myLists().map(function (l) {
      return '<div class="row"><span class="ic">📝</span><span class="t"><span class="n">' + esc(l.name) + '</span>' +
        '<span class="d">' + (l.owner ? L_('meine Liste', 'my list') : L_('geteilte Liste', 'shared list')) + ' · ' +
        openItems(l).length + ' ' + L_('offen', 'open') + '</span></span>' +
        '<span class="r"><button class="btn small" data-act="share" data-id="' + l.id + '">' + L_('Teilen', 'Share') + '</button></span></div>';
    }).join('');

    return '<header class="topbar"><div class="title">' + L_('Einstellungen', 'Settings') + '</div></header>' +
      '<main class="page">' +
      '<div class="sectionhead"><span>' + L_('Design', 'Design') + '</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">' + (S.theme === 'light' ? '☀️' : '🌙') + '</span><span class="t"><span class="n">' +
      L_('Dunkel / Hell', 'Dark / Light') + '</span><span class="d">' + L_('Farben der App', 'App colours') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="theme" data-v="dark">' + L_('Dunkel', 'Dark') + '</button> ' +
      '<button class="btn small" data-act="theme" data-v="light">' + L_('Hell', 'Light') + '</button></span></div></div>' +
      '<div class="sectionhead"><span>' + L_('Sprache', 'Language') + '</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">🌐</span><span class="t"><span class="n">Deutsch / English</span>' +
      '<span class="d">' + L_('Sprache der App', 'App language') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="setLang" data-lang="de">DE</button> ' +
      '<button class="btn small" data-act="setLang" data-lang="en">EN</button></span></div></div>' +
      '<div class="sectionhead"><span>' + L_('Konto & Sync', 'Account & sync') + '</span></div>' + acctBlock +
      '<div class="sectionhead"><span>' + L_('Listen', 'Lists') + '</span></div><div class="rows">' + listRows +
      '<div class="row"><span class="ic">➕</span><span class="t"><span class="n">' + L_('Neue Liste', 'New list') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="newList">' + L_('Anlegen', 'Create') + '</button></span></div></div>' +
      '<div class="sectionhead"><span>' + L_('Eigene Produkte', 'Custom products') + '</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">🔤</span><span class="t"><span class="n">' + S.custom.length + ' ' +
      L_('eigene Produkte', 'custom products') + '</span>' +
      '<span class="d">' + L_('Nicht in der Datenbank, mit Anfangsbuchstaben als Bild', 'Not in the database, shown with their first letter') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="customSheet">' + L_('Ansehen', 'View') + '</button></span></div>' +
      '<div class="row"><span class="ic">💶</span><span class="t"><span class="n">' + L_('Eigene Preise', 'Custom prices') + '</span>' +
      '<span class="d">' + Object.keys(S.prices).length + ' ' + L_('geänderte Preise', 'changed prices') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="resetPrices">' + L_('Zurücksetzen', 'Reset') + '</button></span></div></div>' +
      '<div class="sectionhead"><span>' + L_('Über', 'About') + '</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">' + logoImg('icimg') + '</span><span class="t"><span class="n">' + esc(BRAND.name) + ' ' + VERSION + '</span>' +
      '<span class="d">' + PRODUCTS.length + ' ' + L_('Produkte in der Datenbank · Preise sind Schätzungen', 'products in the database · prices are estimates') + '</span></span></div></div>' +
      '<p class="hint">' + L_('Zum Installieren: im Browser-Menü „Zum Startbildschirm hinzufügen“.',
        'To install: browser menu, “Add to Home Screen”.') + '</p>' +
      '</main>' + tabs('settings');
  }

  function render() {
    var v = S.ui.view;
    var html;
    if (v === 'list') html = viewList(S.ui.listId);
    else if (v === 'stats') html = viewStats();
    else if (v === 'settings') html = viewSettings();
    else html = viewLists();
    $('#app').innerHTML = html;
    document.documentElement.lang = S.lang;
    paintStatus();
    window.scrollTo(0, 0);
  }

  /* ================= Sheets ================= */
  function openSheet(inner, cls) {
    var w = $('#sheetWrap');
    w.innerHTML = '<div class="backdrop" data-act="closeSheet"></div><div class="sheet' + (cls ? ' ' + cls : '') + '">' +
      '<div class="sheetgrab"></div>' + inner + '</div>';
    w.classList.add('open');
    w.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('sheet-open'); /* haelt die Seite dahinter still */
  }
  function closeSheet() {
    var w = $('#sheetWrap');
    w.classList.remove('open'); w.innerHTML = '';
    w.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('sheet-open');
  }

  var addState = { q: '' };

  /* ---------- Mengen aus der Eingabe ----------
     "500g Kirschtomaten", "1,5 kg Kartoffeln", "3 Äpfel", "2 Packungen Milch".
     Erkannt wird die Menge vorne oder hinten; der Rest ist der Produktname. */
  var AMT_UNITS = {
    g: ['g', 1], gr: ['g', 1], gramm: ['g', 1], gram: ['g', 1], mg: ['g', 0.001],
    kg: ['g', 1000], kilo: ['g', 1000], kilogramm: ['g', 1000],
    ml: ['ml', 1], l: ['ml', 1000], liter: ['ml', 1000], litre: ['ml', 1000],
    stk: ['ct', 1], stck: ['ct', 1], stueck: ['ct', 1], 'stück': ['ct', 1], st: ['ct', 1], x: ['ct', 1],
    pack: ['ct', 1], packung: ['ct', 1], packungen: ['ct', 1], pck: ['ct', 1], pkg: ['ct', 1],
    dose: ['ct', 1], dosen: ['ct', 1], glas: ['ct', 1], glaeser: ['ct', 1], gläser: ['ct', 1],
    flasche: ['ct', 1], flaschen: ['ct', 1], beutel: ['ct', 1], bund: ['ct', 1], becher: ['ct', 1],
    rolle: ['ct', 1], rollen: ['ct', 1], tube: ['ct', 1], kasten: ['ct', 1], spray: ['ct', 1],
    wuerfel: ['ct', 1], 'würfel': ['ct', 1], topf: ['ct', 1], stange: ['ct', 1], schale: ['ct', 1],
    wl: ['ct', 1]
  };
  var NUMRE = '(\\d+(?:[.,]\\d+)?)';

  function amtNum(x) { return parseFloat(String(x).replace(',', '.')) || 0; }
  function fmtNum(x) {
    var n = Math.round(x * 100) / 100;
    return (Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(n).replace('.', ','));
  }

  /* Einheit eines Datenbank-Eintrags: "500 g" -> {mult:500,base:'g'}, "Stück" -> {mult:1,base:'ct'} */
  function unitOf(u) {
    var s = String(u || '').replace(',', '.').replace(/\.$/, '').trim().toLowerCase();
    if (!s) return null;
    var m = s.match(new RegExp('^' + NUMRE + '\\s*([a-zäöüß]*)$'));
    if (m) {
      var def = AMT_UNITS[m[2]];
      if (!def) return null;
      return { mult: amtNum(m[1]) * def[1], base: def[0] };
    }
    var d = AMT_UNITS[s];
    return d ? { mult: d[1], base: d[0] } : null;
  }

  function parseAmount(raw) {
    var t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    /* Zahl vorne: "500g Kirschtomaten", "2 Kirschtomaten", "2x Milch" */
    var m = t.match(new RegExp('^' + NUMRE + '\\s*([a-zäöüß]*)\\s*(.*)$', 'i'));
    if (m) {
      var u = m[2].toLowerCase();
      var tail = (m[2] + ' ' + m[3]).trim();
      if (u && AMT_UNITS[u]) {
        var def = AMT_UNITS[u];
        if (!m[3]) return null;                    /* nur "500 g" ohne Produkt */
        return {
          qty: amtNum(m[1]) * def[1], base: def[0], bare: (u === 'x'),
          rest: m[3].trim(), label: fmtNum(amtNum(m[1])) + ' ' + m[2]
        };
      }
      if (tail) return { qty: amtNum(m[1]), base: 'ct', bare: true, rest: tail, label: fmtNum(amtNum(m[1])) };
      return null;
    }
    /* Zahl hinten: "Kirschtomaten 500g" */
    var m2 = t.match(new RegExp('^(.+?)\\s+' + NUMRE + '\\s*([a-zäöüß]+)\\.?$', 'i'));
    if (m2) {
      var d2 = AMT_UNITS[m2[3].toLowerCase()];
      if (d2) {
        return {
          qty: amtNum(m2[2]) * d2[1], base: d2[0], bare: false,
          rest: m2[1].trim(), label: fmtNum(amtNum(m2[2])) + ' ' + m2[3]
        };
      }
    }
    return null;
  }

  /* Wie viele Einheiten (Packungen) sind das fuer dieses Produkt? */
  function packsFor(prod, amt) {
    if (!amt) return 1;
    if (amt.bare) return amt.qty;
    var pu = unitOf(prod.u);
    if (!pu) return amt.base === 'ct' ? amt.qty : null;
    var packs = null;
    if (pu.base === amt.base && pu.mult) packs = amt.qty / pu.mult;
    else if (amt.base === 'ct') packs = amt.qty;  /* "2 Packungen Milch" bei 1-L-Milch */
    return (packs && packs > 0) ? packs : null;
  }

  /* Anzeige-Menge eines Listeneintrags, z. B. "500 g" oder "1,5 kg" */
  function amountText(it) {
    if (!it || !it.am) return '';
    var prod = lookup(it.k);
    var pu = prod && unitOf(prod.u);
    if (!pu) return '';
    var val = (it.q || 1) * pu.mult;
    if (pu.base === 'g') return val >= 1000 ? fmtNum(val / 1000) + ' kg' : fmtNum(val) + ' g';
    if (pu.base === 'ml') return val >= 1000 ? fmtNum(val / 1000) + ' L' : fmtNum(val) + ' ml';
    return '';
  }

  /* Die Menge nur dann als Etikett merken, wenn sie sich in Gewicht/Volumen ausdruecken laesst */
  function amtFlag(prod, amt) {
    var pu = prod && unitOf(prod.u);
    return !!(amt && pu && (pu.base === 'g' || pu.base === 'ml'));
  }

  /* Alle Produkte: eigene zuerst, dann die Datenbank. Keine Kategorien mehr. */
  function addCandidates() {
    var out = [], seen = {};
    (S.custom || []).forEach(function (c) {
      var k = norm(c.n); if (!k || seen[k]) return; seen[k] = 1;
      out.push({ n: c.n, en: '', e: c.e, p: 0, c: 'Eigene', t: '' });
    });
    PRODUCTS.forEach(function (p) {
      var k = norm(p.n); if (seen[k]) return; seen[k] = 1;
      out.push(p);
    });
    return out;
  }

  function atWord(hay, q) { return (' ' + hay).indexOf(' ' + q) >= 0; }

  /* Suche ueber Name, englischen Namen, Kategorie und verwandte Begriffe (Tags).
     Treffer im Namen stehen vor Treffern, die nur ueber ein Tag gefunden wurden. */
  function addResults(q) {
    var all = addCandidates();
    if (!q) return all;
    var words = q.split(' ').filter(Boolean);
    var strict = words.length === 1 && BRANDS[q] === 1; /* Markensuche: keine Zufallstreffer mitten im Wort */
    var hits = [];
    all.forEach(function (p) {
      var nDe = norm(p.n);
      var nEn = norm(p.en || '');
      var tags = norm((p.t || '') + ' ' + p.c + ' ' + (CATS_EN[p.c] || ''));
      var hay = nDe + ' ' + nEn + ' ' + tags;
      for (var i = 0; i < words.length; i++) { if (hay.indexOf(words[i]) < 0) return; }
      var score;
      if (nDe === q || nEn === q) score = 0;
      else if (atWord(nDe, q) || atWord(nEn, q)) score = 1;  /* Name faengt mit dem Wort an */
      else if (atWord(tags, q)) score = 2;                   /* verwandter Begriff (Marke, Synonym) */
      else if (!strict && nDe.indexOf(q) >= 0) score = 3;    /* im deutschen Namen enthalten (Meersalz) */
      else return;  /* nur zufaellig im englischen Namen oder mitten im Tag: kein Treffer */
      hits.push({ s: score, p: p });
    });
    hits.sort(function (a, b) { return a.s - b.s || a.p.n.localeCompare(b.p.n, 'de'); });
    return hits.map(function (h) { return h.p; });
  }

  function sheetAdd(listId) {
    addState = { q: '' };
    addFull = '';
    openSheet(
      '<div class="sheethead"><input class="search" id="q" placeholder="' +
      esc(L_('Produkt suchen oder neu anlegen', 'Search a product or create one')) + '" autocomplete="off">' +
      '<button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody" id="addBody"></div>',
      'tall'
    );
    paintAdd(listId);
    var q = $('#q');
    q.addEventListener('input', function () { addState.q = q.value; paintAdd(listId); });
  }

  function tileHtml(p, amt) {
    var label = p.c === 'Eigene' ? p.n : disp(p.n);
    var pk = amt ? packsFor(p, amt) : null;
    var attrs = '';
    if (pk && pk !== 1) attrs += ' data-q="' + pk + '"';
    if (pk && amt.label) attrs += ' data-a="' + esc(amt.label) + '"';
    return '<button class="tile" style="--c:' + catColor(p.c) + '" data-act="pick" data-n="' + esc(p.n) + '"' + attrs + '>' +
      '<span class="em' + (isLetterTile(p.e) ? ' letter' : '') + '">' + esc(p.e) + '</span>' +
      '<span class="nm">' + esc(label) + '</span></button>';
  }

  var addFull = ''; /* fertig gerenderte Gesamtliste, damit das Leeren der Suche nicht neu baut */

  function paintAdd(listId) {
    var l = getList(listId);
    if (!l) return;
    var body = $('#addBody');
    if (!body) return;
    var amt = parseAmount(addState.q);
    var q = norm(amt ? amt.rest : addState.q);
    if (!q) amt = null;   /* nur "500 g" ohne Produkt: ganz normale Liste zeigen */
    var html;
    if (!q) {
      if (!amt) {
        if (!addFull) addFull = '<div class="grid small">' + addCandidates().map(function (p) { return tileHtml(p); }).join('') + '</div>';
        body.innerHTML = addFull;
        body.scrollTop = 0;
        return;
      }
    }
    var items = addResults(q).slice(0, 80);
    var head = '';
    if (amt && q && items.length) {
      var top = items[0];
      var pk = packsFor(top, amt);
      if (pk) {
        var price = priceFor(top.n, top.p == null ? 0 : top.p) * pk;
        head = '<button class="btn block primary quick" data-act="pick" data-n="' + esc(top.n) + '"' +
          (pk !== 1 ? ' data-q="' + pk + '"' : '') + (amt.label ? ' data-a="' + esc(amt.label) + '"' : '') + '>' +
          '<span>' + esc((amt.label ? amt.label + ' ' : '') + disp(top.n)) + '</span>' +
          '<span>' + eur(price) + '</span></button>';
      }
    }
    var exact = q && !items.some(function (i) { return norm(i.n) === q || norm(i.en || '') === q; });
    var name = amt && amt.rest ? amt.rest : addState.q.trim();
    var addNew = exact ? '<button class="btn block" style="margin:0 0 12px" data-act="custom" data-n="' + esc(name) + '">' +
      L_('„' + esc(name) + '" neu anlegen', 'Create "' + esc(name) + '"') + '</button>' : '';
    html = head + addNew + (items.length
      ? '<div class="grid small">' + items.map(function (p) { return tileHtml(p, amt); }).join('') + '</div>'
      : '<div class="empty">' + L_('Nichts gefunden. Leg es oben als neues Produkt an.', 'Nothing found. Create it above as a new product.') + '</div>');
    body.innerHTML = html;
    body.scrollTop = 0; /* nach jeder Eingabe oben anfangen, damit die Suche sichtbar bleibt */
  }

  function sheetItem(listId, itemId) {
    var l = getList(listId);
    var it = l && (l.items || []).filter(function (i) { return i.id === itemId; })[0];
    if (!it) return;
    var prod = lookup(it.k);
    openSheet(
      '<div class="sheethead"><div class="t">' + esc(disp(it.k)) + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="stepper"><button data-act="qty" data-id="' + it.id + '" data-d="-1">−</button>' +
      '<div class="n">' + esc(fmtNum(it.q || 1)) + '</div>' +
      '<button data-act="qty" data-id="' + it.id + '" data-d="1">+</button></div>' +
      (amountText(it) ? '<p class="note" style="text-align:center;margin:-6px 0 12px">' +
        L_('Menge', 'Amount') + ': <b>' + esc(amountText(it)) + '</b> · ' + eur((it.p || 0) * (it.q || 1)) + '</p>' : '') +
      '<div class="field"><label>' + esc((prod && prod.u ? L_('Preis pro ', 'Price per ') + prod.u : L_('Preis pro Stück', 'Price per item'))) + ' (€)</label>' +
      '<input id="price" type="number" inputmode="decimal" step="0.01" min="0" value="' + (it.p || 0).toFixed(2) + '"></div>' +
      '<p class="note">' + L_('Richtwert aus der Datenbank', 'Estimate from the database') +
      (prod ? ' (' + esc(prod.u) + ')' : '') + '. ' +
      L_('Änderungen gelten für dieses Produkt.', 'Changes apply to this product.') + '</p>' +
      '<div style="height:14px"></div>' +
      '<button class="btn block danger" data-act="delItem" data-id="' + it.id + '">' + L_('Von der Liste nehmen', 'Remove from list') + '</button>' +
      '</div>'
    );
    var pi = $('#price');
    pi.addEventListener('change', function () {
      var v = parseFloat(pi.value.replace(',', '.'));
      if (isNaN(v) || v < 0) v = 0;
      it.p = v; it.u = nowU();
      S.prices[norm(it.k)] = v;
      if (l) touch(l); else { save(); queueSync(); }
      toast(L_('Preis gespeichert', 'Price saved'));
    });
  }

  function sheetShare(listId) {
    var l = getList(listId);
    if (!l) return;
    var code = l.code || '';
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Liste teilen', 'Share list') + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">' + L_('Schick diesen Code weiter. Die andere Person legt in ihrer App ein eigenes Konto an, tippt auf „Beitreten“ und gibt den Code ein. Danach sehen und ändern beide dieselbe Liste.',
        'Send this code on. The other person creates their own account in the app, taps "Join" and enters the code. After that both see and edit the same list.') + '</p>' +
      '<div class="code">' + esc(code) + '</div>' +
      '<button class="btn block" data-act="copyCode" data-code="' + esc(code) + '">' + L_('Code kopieren', 'Copy code') + '</button>' +
      '<div style="height:10px"></div>' +
      '<button class="btn block" data-act="shareCode" data-code="' + esc(code) + '">' + L_('Über WhatsApp teilen', 'Share via WhatsApp') + '</button>' +
      '<p class="hint">' + L_('Der Code ist das Passwort dieser Liste. Nur wer ihn hat, kommt rein. ',
        'The code is this list\'s password. Only someone with it gets in. ') +
      (l.owner ? L_('Du kannst ihn jederzeit neu erzeugen.', 'You can generate a new one any time.') : L_('Diese Liste gehört jemand anderem.', 'This list belongs to someone else.')) + '</p>' +
      (l.owner ? '<button class="btn block small" data-act="rotateCode" data-id="' + l.id + '">' + L_('Neuen Code erzeugen', 'Generate a new code') + '</button>' : '') +
      '</div>'
    );
  }

  function sheetJoin() {
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Liste beitreten', 'Join a list') + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">' + L_('Gib den Code ein, den du bekommen hast.', 'Enter the code you were given.') + '</p>' +
      '<div class="field"><label>' + L_('Code', 'Code') + '</label><input id="joincode" autocapitalize="characters" autocomplete="off" placeholder="' + L_('z. B. K7M2QX', 'e.g. K7M2QX') + '"></div>' +
      '<div class="msg" id="joinMsg"></div>' +
      '<button class="btn primary block" data-act="doJoin">' + L_('Beitreten', 'Join') + '</button>' +
      (S.acct ? '' : '<p class="hint">' + L_('Zum Beitreten brauchst du ein Konto (Einstellungen → Anmelden).',
        'You need an account to join (Settings → Sign in).') + '</p>') +
      '</div>'
    );
  }

  function sheetLogin() {
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Anmelden', 'Sign in') + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">' + L_('Ein Name und ein Passwort. Beim ersten Mal wird das Konto angelegt, danach meldet es dich überall an.',
        'A name and a passphrase. The first time the account is created, after that it signs you in everywhere.') + '</p>' +
      '<div class="field"><label>' + L_('Name', 'Name') + '</label><input id="lname" autocapitalize="none" autocomplete="username" value="' + esc(S.acct ? S.acct.name : '') + '"></div>' +
      '<div class="field"><label>' + L_('Passwort', 'Passphrase') + '</label><input id="lpass" type="password" autocomplete="current-password"></div>' +
      '<div class="msg" id="loginMsg"></div>' +
      '<button class="btn primary block" data-act="doLogin">' + L_('Weiter', 'Continue') + '</button>' +
      '</div>'
    );
  }

  function sheetNewList() {
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Neue Liste', 'New list') + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="field"><label>' + L_('Name', 'Name') + '</label><input id="nlname" placeholder="' + L_('z. B. Wocheneinkauf', 'e.g. Weekly shop') + '" autocomplete="off"></div>' +
      '<button class="btn primary block" data-act="doNewList">' + L_('Anlegen', 'Create') + '</button></div>'
    );
    setTimeout(function () { var el = $('#nlname'); if (el) el.focus(); }, 120);
  }

  function sheetRename(listId) {
    var l = getList(listId);
    if (!l) return;
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Liste umbenennen', 'Rename list') + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="field"><label>' + L_('Name', 'Name') + '</label><input id="rnname" value="' + esc(l.name) + '"></div>' +
      '<button class="btn primary block" data-act="doRename" data-id="' + l.id + '">' + L_('Speichern', 'Save') + '</button>' +
      '<div style="height:10px"></div>' +
      (l.owner
        ? '<button class="btn block danger" data-act="doDelete" data-id="' + l.id + '">' + L_('Liste löschen', 'Delete list') + '</button>'
        : '<button class="btn block danger" data-act="doLeave" data-id="' + l.id + '">' + L_('Liste verlassen', 'Leave list') + '</button>') +
      '</div>'
    );
  }

  function sheetCustom() {
    var rows = S.custom.slice().sort(function (a, b) { return a.n.localeCompare(b.n, 'de'); }).map(function (c) {
      return '<div class="row"><span class="ic letter">' + esc(c.e) + '</span><span class="t"><span class="n">' + esc(c.n) + '</span>' +
        '<span class="d">' + L_('seit ', 'since ') + new Date(c.at).toLocaleDateString(S.lang === 'en' ? 'en-GB' : 'de-DE') + '</span></span></div>';
    }).join('') || '<div class="empty">' + L_('Noch keine eigenen Produkte.', 'No custom products yet.') + '</div>';
    var names = S.custom.map(function (c) { return c.n; }).join('\n');
    openSheet(
      '<div class="sheethead"><div class="t">' + L_('Eigene Produkte', 'Custom products') + ' (' + S.custom.length + ')</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' + '<div class="rows">' + rows + '</div>' +
      '<p class="hint">' + L_('Diese Produkte stehen noch nicht in der Datenbank. Sie werden gespeichert und können später mit Bild in die App wandern.',
        'These products are not in the database yet. They are saved and can move into the app with a picture later.') + '</p>' +
      '<button class="btn block small" data-act="copyCustom" data-text="' + esc(names) + '">' + L_('Liste kopieren', 'Copy list') + '</button>' +
      '</div>'
    );
  }

  /* ================= Actions ================= */
  var lpTimer = null, lpFired = false, lpX = 0, lpY = 0;

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    if (lpFired && act === 'toggle') { lpFired = false; return; }

    switch (act) {
      case 'nav':
        S.ui.view = el.getAttribute('data-to') || 'lists';
        save(); render(); break;
      case 'open':
        S.ui.view = 'list'; S.ui.listId = id; save(); render(); break;
      case 'toggle': {
        var l = getList(S.ui.listId);
        var it = l && l.items.filter(function (x) { return x.id === id; })[0];
        if (it) { toggleItem(l, it); render(); }
        break;
      }
      case 'add': sheetAdd(id || S.ui.listId); break;
      case 'pick': {
        var lst = getList(S.ui.listId);
        if (lst) {
          var name = el.getAttribute('data-n');
          var pq = parseFloat(el.getAttribute('data-q'));
          var pa = el.getAttribute('data-a') || '';
          var p = lookup(name);
          if (p) addProduct(lst, p, pq, { label: pa }); else addCustom(lst, name, pq);
          render();
          toast((pa ? pa + ' ' : '') + disp(name) + L_(' hinzugefügt', ' added'));
        }
        break;
      }
      case 'custom': {
        var l2 = getList(S.ui.listId);
        if (l2) { addCustom(l2, el.getAttribute('data-n')); render(); closeSheet(); toast(L_('Gespeichert', 'Saved')); }
        break;
      }
      case 'closeSheet': closeSheet(); break;
      case 'newList': sheetNewList(); break;
      case 'doNewList': {
        var nm = ($('#nlname') || {}).value || '';
        var nl = newList(nm.trim() || L_('Meine Liste', 'My list'));
        S.ui.view = 'list'; S.ui.listId = nl.id;
        closeSheet(); save(); render(); break;
      }
      case 'rename': sheetRename(id); break;
      case 'doRename': {
        var l3 = getList(id);
        if (l3) {
          l3.name = (($('#rnname') || {}).value || '').trim() || l3.name;
          var ref = S.refs.filter(function (r) { return r.id === id; })[0];
          if (ref) ref.name = l3.name;
          touch(l3);
        }
        closeSheet(); render(); break;
      }
      case 'doDelete': {
        var l4 = getList(id);
        if (l4) {
          delete S.lists[id];
          S.refs = S.refs.filter(function (r) { return r.id !== id; });
          if (S.ui.listId === id) { S.ui.view = 'lists'; S.ui.listId = null; }
          save();
          if (S.acct) api('/delete', { name: S.acct.name, pass: S.acct.pass, id: id }).catch(function () { });
        }
        closeSheet(); render(); break;
      }
      case 'doLeave': {
        delete S.lists[id];
        S.refs = S.refs.filter(function (r) { return r.id !== id; });
        if (S.ui.listId === id) { S.ui.view = 'lists'; S.ui.listId = null; }
        save();
        if (S.acct) api('/leave', { name: S.acct.name, pass: S.acct.pass, id: id }).catch(function () { });
        closeSheet(); render(); break;
      }
      case 'clearDone': {
        var l5 = getList(id);
        if (l5) {
          l5.items.forEach(function (i) { if (i.done && !i.del) { i.del = 1; i.u = nowU(); } });
          touch(l5); render(); toast(L_('Aufgeräumt', 'Cleared'));
        }
        break;
      }
      case 'share': sheetShare(id); break;
      case 'copyCode': {
        var code = el.getAttribute('data-code');
        (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject())
          .then(function () { toast(L_('Code kopiert', 'Code copied')); })
          .catch(function () { toast(L_('Code: ', 'Code: ') + code); });
        break;
      }
      case 'shareCode': {
        var c2 = el.getAttribute('data-code');
        var txt = L_('Meine Einkaufsliste auf ', 'My shopping list on ') + BRAND.name + '. ' +
          L_('Code: ', 'Code: ') + c2 + ' — ' + location.origin + location.pathname;
        if (navigator.share) navigator.share({ text: txt }).catch(function () { });
        else window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
        break;
      }
      case 'rotateCode': {
        var l6 = getList(id);
        if (l6) {
          api('/rotate', { name: S.acct.name, pass: S.acct.pass, id: id }).then(function (r) {
            l6.code = r.code;
            var ref = S.refs.filter(function (x) { return x.id === id; })[0];
            if (ref) ref.code = r.code;
            save(); closeSheet(); toast(L_('Neuer Code: ', 'New code: ') + r.code);
          }).catch(function () { toast(L_('Nur mit Konto möglich', 'Needs an account')); });
        }
        break;
      }
      case 'join': sheetJoin(); break;
      case 'doJoin': {
        var code3 = (($('#joincode') || {}).value || '').trim().toUpperCase();
        var msg = $('#joinMsg');
        if (!S.acct) { if (msg) msg.textContent = L_('Bitte zuerst anmelden (Einstellungen).', 'Sign in first (Settings).'); break; }
        if (!code3) { if (msg) msg.textContent = L_('Bitte einen Code eingeben.', 'Enter a code.'); break; }
        if (msg) { msg.className = 'msg'; msg.textContent = L_('Suche Liste…', 'Looking up the list…'); }
        api('/join', { name: S.acct.name, pass: S.acct.pass, code: code3 }).then(function (r) {
          var l = { id: r.list.id, name: r.list.name, owner: false, code: r.list.code, rev: r.list.rev || 0, items: r.list.items || [], at: Date.now() };
          S.lists[l.id] = l;
          if (!S.refs.some(function (x) { return x.id === l.id; })) S.refs.push({ id: l.id, name: l.name, owner: false, code: l.code });
          save(); closeSheet();
          S.ui.view = 'list'; S.ui.listId = l.id; render();
          toast(L_('Liste „', 'List "') + l.name + L_('" hinzugefügt', '" added'));
        }).catch(function (e) {
          if (msg) { msg.className = 'msg'; msg.textContent = e.code === 'nocode' ? L_('Diesen Code gibt es nicht.', 'That code does not exist.') : L_('Hat nicht geklappt. Später nochmal?', 'Did not work. Try again later?'); }
        });
        break;
      }
      case 'loginSheet': sheetLogin(); break;
      case 'doLogin': {
        var n = (($('#lname') || {}).value || '').trim();
        var p = (($('#lpass') || {}).value || '');
        var lm = $('#loginMsg');
        if (!n || p.length < 4) { if (lm) lm.textContent = L_('Name und Passwort (min. 4 Zeichen) eingeben.', 'Enter a name and a passphrase (4+ characters).'); break; }
        if (lm) { lm.className = 'msg'; lm.textContent = L_('Verbinde…', 'Connecting…'); }
        login(n, p).then(function () {
          closeSheet(); render(); toast(L_('Angemeldet als ', 'Signed in as ') + n);
        }).catch(function (e) {
          if (lm) { lm.className = 'msg'; lm.textContent = e.code === 'auth' ? L_('Passwort passt nicht zu diesem Namen.', 'That passphrase does not match this name.') : L_('Keine Verbindung. Später nochmal?', 'No connection. Try again later?'); }
        });
        break;
      }
      case 'logout':
        S.acct = null; setStatus('local'); save(); render(); toast(L_('Abgemeldet', 'Signed out')); break;
      case 'theme':
        S.theme = el.getAttribute('data-v') === 'light' ? 'light' : 'dark';
        applyTheme(); save(); render(); break;
      case 'syncNow': sync().then(function () { render(); }); break;
      case 'setLang':
        S.lang = el.getAttribute('data-lang') === 'en' ? 'en' : 'de';
        save(); render(); break;
      case 'lang':
        S.lang = S.lang === 'en' ? 'de' : 'en';
        save(); render(); break;
      case 'qty': {
        var l7 = getList(S.ui.listId);
        var it7 = l7 && l7.items.filter(function (x) { return x.id === id; })[0];
        if (it7) {
          var step7 = (it7.am && (it7.q || 1) < 1) ? 0.5 : 1;
          it7.q = Math.max(it7.am ? 0.5 : 1, Math.round(((it7.q || 1) + step7 * parseInt(el.getAttribute('data-d'), 10)) * 100) / 100);
          it7.u = nowU(); touch(l7);
          sheetItem(S.ui.listId, it7.id); render();
        }
        break;
      }
      case 'delItem': {
        var l8 = getList(S.ui.listId);
        if (l8) {
          l8.items.forEach(function (x) { if (x.id === id) { x.del = 1; x.u = nowU(); } });
          touch(l8); closeSheet(); render();
        }
        break;
      }
      case 'customSheet': sheetCustom(); break;
      case 'copyCustom': {
        var tx = el.getAttribute('data-text') || '';
        (navigator.clipboard ? navigator.clipboard.writeText(tx) : Promise.reject())
          .then(function () { toast(L_('Kopiert', 'Copied')); }).catch(function () { toast(L_('Kopieren nicht möglich', 'Could not copy')); });
        break;
      }
      case 'resetPrices':
        S.prices = {}; save(); toast(L_('Preise zurückgesetzt', 'Prices reset')); render(); break;
    }
  });

  /* Long press -> item details */
  document.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest('[data-act="toggle"]');
    if (!t) return;
    lpFired = false; lpX = e.clientX || 0; lpY = e.clientY || 0;
    clearTimeout(lpTimer);
    lpTimer = setTimeout(function () {
      lpFired = true;
      if (navigator.vibrate) navigator.vibrate(12);
      sheetItem(S.ui.listId, t.getAttribute('data-id'));
    }, 450);
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (Math.abs((e.clientX || 0) - lpX) > 12 || Math.abs((e.clientY || 0) - lpY) > 12) clearTimeout(lpTimer);
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    document.addEventListener(ev, function () { clearTimeout(lpTimer); }, true);
  });

  /* ================= Start ================= */
  if (!Object.keys(S.lists).length && !S.init) {
    S.init = 1;
    newList(L_('Meine Liste', 'My list'));
    S.ui.view = 'list'; S.ui.listId = myLists()[0].id;
  }
  render();
  if (S.acct) { setStatus('busy'); sync(); }
  setInterval(function () {
    if (document.visibilityState === 'visible' && S.acct) sync();
  }, 20000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.acct) sync();
  });
  window.addEventListener('online', function () { if (S.acct) { setStatus('busy'); sync(); } });
  window.addEventListener('offline', function () { if (S.acct) setStatus('off'); });
  window.addEventListener('beforeunload', save);

  /* Test hook */
  window.__korb = {
    S: S, sync: sync, addProduct: addProduct, addCustom: addCustom, toggleItem: toggleItem,
    computeStats: computeStats, PRODUCTS: PRODUCTS, render: render, setLang: function (l) { S.lang = l; save(); render(); },
    setTheme: function (t) { S.theme = t === 'light' ? 'light' : 'dark'; applyTheme(); save(); render(); }
  };
})();
