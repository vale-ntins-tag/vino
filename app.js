/* Korb - Einkaufsliste (Platzhalter-Name; Name/Logo oben in BRAND tauschen) */
(function () {
  'use strict';

  /* ================= Brand ================= */
  var BRAND = { name: 'Korb', tag: 'Einkaufslisten', logo: '🧺' };
  var VERSION = '1.0.0';
  var SYNC_URL = 'https://korb-sync.v-bargstaedt.workers.dev';
  var LS = 'korb.v1';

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
  var relDays = function (t) {
    var d = Math.floor((Date.now() - t) / DAY);
    if (d <= 0) return 'heute';
    if (d === 1) return 'gestern';
    return 'vor ' + d + ' Tagen';
  };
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

  /* ================= Produktdatenbank ================= */
  var PRODUCTS = [];
  var PINDEX = {};
  (function () {
    var src = window.KORB_PRODUCTS || {};
    Object.keys(src).forEach(function (cat) {
      src[cat].forEach(function (p) {
        var o = { n: p[0], e: p[1], p: p[2], u: p[3], c: cat };
        PRODUCTS.push(o);
        PINDEX[norm(p[0])] = o;
      });
    });
  })();
  var CATS = window.KORB_CATS || [];

  function catColor(c) { return CAT_COLORS[c] || '#ecebe6'; }
  function lookup(name) { return PINDEX[norm(name)] || null; }

  /* ================= State ================= */
  function fresh() {
    return { acct: null, refs: [], lists: {}, hist: [], custom: [], prices: {},
      ui: { view: 'lists', listId: null }, status: 'local', lastSync: 0 };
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

  function pruneState() {
    var cut = Date.now() - 30 * DAY;
    S.hist = S.hist.filter(function (h) { return !(h.del && (h.u || h.t || 0) < cut); });
    Object.keys(S.lists).forEach(function (id) {
      var l = S.lists[id];
      if (l && l.items) l.items = l.items.filter(function (i) { return !(i.del && (i.u || 0) < cut); });
    });
  }

  function save() {
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { }
  }
  function toast(t) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = t; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2100);
  }

  /* ================= Listen ================= */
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

  function newList(name) {
    var l = { id: uid(), name: name || 'Meine Liste', owner: true, code: randCode(), rev: 0, items: [], at: Date.now() };
    S.lists[l.id] = l;
    S.refs.push({ id: l.id, name: l.name, owner: true, code: l.code });
    save(); queueSync();
    return l;
  }
  function randCode() {
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    var buf = new Uint8Array(6);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(buf) : buf.forEach(function (_, i) { buf[i] = Math.random() * 256; });
    for (var i = 0; i < 6; i++) s += A[buf[i] % A.length];
    return s;
  }

  function addProduct(l, prod) {
    var ex = (l.items || []).filter(function (i) { return !i.del && norm(i.n) === norm(prod.n); })[0];
    if (ex) {
      ex.q = (ex.q || 1) + 1; ex.u = nowU();
      if (ex.done) {
        ex.done = 0;
        if (ex.h) {
          S.hist.forEach(function (h) { if (h.id === ex.h) { h.del = 1; h.u = nowU(); } });
          ex.h = null;
        }
      }
    } else {
      l.items.push({
        id: uid(), n: prod.n, e: prod.e, c: prod.c || 'Eigene',
        p: priceFor(prod.n, prod.p == null ? 0 : prod.p), q: 1, done: 0, at: Date.now(), u: nowU()
      });
    }
    touch(l);
  }

  function addCustom(l, name) {
    var clean = String(name || '').trim().slice(0, 40);
    if (!clean) return;
    var known = lookup(clean);
    if (known) { addProduct(l, known); return; }
    var c = S.custom.filter(function (x) { return norm(x.n) === norm(clean); })[0];
    if (!c) {
      c = { n: clean, e: clean.charAt(0).toUpperCase(), at: Date.now() };
      S.custom.push(c);
    }
    addProduct(l, { n: clean, e: c.e, p: 0, c: 'Eigene' });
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
      var h = { id: uid(), t: Date.now(), u: nowU(), n: it.n, p: it.p || 0, q: it.q || 1 };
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
    var map = { ok: ['ok', 'Synchronisiert'], busy: ['busy', 'Synchronisiere…'], off: ['off', 'Offline'], local: ['', 'Nur auf diesem Gerät'], auth: ['off', 'Anmeldung nötig'] };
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
    // lokale Listen verwerfen, die serverseitig nicht mehr existieren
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

  /* ================= Statistik ================= */
  function computeStats() {
    var h = S.hist.filter(function (e) { return !e.del; }).sort(function (a, b) { return a.t - b.t; });
    var total = 0, byName = {}, days = {};
    h.forEach(function (e) {
      var v = (e.p || 0) * (e.q || 1);
      total += v;
      days[dayKey(e.t)] = 1;
      var k = norm(e.n);
      var o = byName[k] || (byName[k] = { n: e.n, count: 0, sum: 0, qty: 0, first: e.t, last: e.t, daySet: {} });
      o.count++; o.sum += v; o.qty += (e.q || 1);
      o.first = Math.min(o.first, e.t); o.last = Math.max(o.last, e.t);
      o.daySet[dayKey(e.t)] = 1;
    });
    var trips = Object.keys(days).length;
    var now = new Date();
    var mStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    var monthSpend = h.filter(function (e) { return e.t >= mStart; }).reduce(function (s, e) { return s + (e.p || 0) * (e.q || 1); }, 0);

    // Monatsverlauf (letzte 6 Monate)
    var months = [];
    for (var i = 5; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      var next = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime();
      var sum = h.filter(function (e) { return e.t >= d.getTime() && e.t < next; })
        .reduce(function (s, e) { return s + (e.p || 0) * (e.q || 1); }, 0);
      months.push({ label: d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''), sum: sum });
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
      return { n: o.n, count: o.count, sum: o.sum, qty: o.qty, last: o.last, gap: gap, days: ds.length };
    }).sort(function (a, b) { return b.count - a.count || b.sum - a.sum; });

    var topSpend = repeats.slice().sort(function (a, b) { return b.sum - a.sum; });

    return {
      total: total, trips: trips, monthSpend: monthSpend,
      avgTrip: trips ? total / trips : 0,
      months: months, repeats: repeats, topSpend: topSpend,
      count: h.length
    };
  }

  /* ================= Views ================= */
  function tabs(active) {
    var t = [['lists', '🧺', 'Listen'], ['stats', '📊', 'Statistik'], ['settings', '⚙️', 'Einstellungen']];
    return '<nav class="tabbar">' + t.map(function (x) {
      return '<button data-act="nav" data-to="' + x[0] + '" class="' + (active === x[0] ? 'on' : '') + '">' +
        '<span class="ti">' + x[1] + '</span>' + x[2] + '</button>';
    }).join('') + '</nav>';
  }

  function viewLists() {
    var ls = myLists();
    var cards = ls.map(function (l) {
      var open = openItems(l);
      var first = open[0];
      var badge = first ? (/^[A-Za-zÄÖÜäöü0-9]$/.test(first.e || '') ? '🔤' : first.e) : '📝';
      var sub = open.length + ' offen · ' + eur(listTotal(l)) + (l.owner ? '' : ' · geteilt');
      return '<button class="card" data-act="open" data-id="' + l.id + '">' +
        '<span class="badge">' + esc(badge) + '</span>' +
        '<span class="body"><span class="nm">' + esc(l.name) + '</span><span class="sub">' + esc(sub) + '</span></span>' +
        '<span class="chev">›</span></button>';
    }).join('');

    return '<header class="topbar">' +
      '<div class="brand"><span class="mark">' + BRAND.logo + '</span>' +
      '<div><div class="bname">' + esc(BRAND.name) + '</div><div class="btag">' + esc(BRAND.tag) + '</div></div></div>' +
      '<span id="syncDot" class="sync"></span>' +
      '</header>' +
      '<main class="page">' +
      (ls.length ? '<div class="cards">' + cards + '</div>' : '<div class="empty"><span class="big">🧺</span>Noch keine Liste.<br>Leg deine erste Einkaufsliste an.</div>') +
      '<div class="rowbtns"><button class="btn primary" data-act="newList">+ Neue Liste</button>' +
      '<button class="btn" data-act="join">Beitreten</button></div>' +
      '<p class="hint">Tippe in einer Liste auf ein Produkt, um es abzuhaken. Gedrückt halten öffnet Menge und Preis.</p>' +
      '</main>' + tabs('lists');
  }

  function tileHTML(l, it) {
    var isLetter = !it.e || it.e.length <= 2 && /^[A-ZÄÖÜ0-9]$/.test(it.e);
    var em = isLetter ? '<span class="em letter">' + esc(it.e || it.n.charAt(0).toUpperCase()) + '</span>'
      : '<span class="em">' + esc(it.e || '•') + '</span>';
    return '<button class="tile' + (it.done ? ' done' : '') + '" style="--c:' + catColor(it.c || (lookup(it.n) || {}).c) + '"' +
      ' data-act="toggle" data-id="' + it.id + '">' + em +
      '<span class="nm">' + esc(it.n) + '</span>' +
      ((it.q || 1) > 1 ? '<span class="qty">' + it.q + '</span>' : '') +
      '</button>';
  }

  function viewList(id) {
    var l = getList(id);
    if (!l) { S.ui.view = 'lists'; return viewLists(); }
    var open = openItems(l).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var done = doneItems(l).slice().sort(function (a, b) { return (b.u || 0) - (a.u || 0); });

    var body = '';
    if (!open.length && !done.length) {
      body = '<div class="empty"><span class="big">🛒</span>Diese Liste ist leer.<br>Tippe auf +, um Produkte hinzuzufügen.</div>';
    } else {
      body = '<div class="meta">' + open.length + ' offen · geschätzt ' + eur(listTotal(l)) +
        (l.owner ? '' : ' · geteilte Liste') + '</div>' +
        '<div class="grid">' + open.map(function (it) { return tileHTML(l, it); }).join('') + '</div>';
      if (done.length) {
        body += '<div class="sectionhead"><span>Erledigt (' + done.length + ')</span>' +
          '<button data-act="clearDone" data-id="' + l.id + '">Liste aufräumen</button></div>' +
          '<div class="grid">' + done.map(function (it) { return tileHTML(l, it); }).join('') + '</div>';
      }
    }

    return '<header class="topbar">' +
      '<button class="icon ghost" data-act="nav" data-to="lists">‹</button>' +
      '<div class="title">' + esc(l.name) + '</div>' +
      '<button class="icon ghost" data-act="rename" data-id="' + l.id + '">✏️</button>' +
      '<button class="icon ghost" data-act="share" data-id="' + l.id + '">🔗</button>' +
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
      var prod = lookup(r.n);
      var gap = (r.days > 1 && r.gap >= 1) ? 'alle ~' + Math.round(r.gap) + ' Tage' : 'unregelmäßig';
      return '<div class="row"><span class="ic">' + esc((prod && prod.e) || r.n.charAt(0).toUpperCase()) + '</span>' +
        '<span class="t"><span class="n">' + esc(r.n) + '</span>' +
        '<span class="d">' + r.count + '× gekauft · ' + gap + ' · zuletzt ' + relDays(r.last) + '</span></span>' +
        '<span class="r">' + eur(r.sum) + '</span></div>';
    }).join('') || '<div class="empty">Noch keine Wiederholungen. Hak ein paar Einkäufe ab, dann siehst du hier deine Muster.</div>';

    var top = st.topSpend.slice(0, 6).map(function (r) {
      var prod = lookup(r.n);
      return '<div class="row"><span class="ic">' + esc((prod && prod.e) || r.n.charAt(0).toUpperCase()) + '</span>' +
        '<span class="t"><span class="n">' + esc(r.n) + '</span><span class="d">' + r.count + '× · ' + r.qty + ' Stück</span></span>' +
        '<span class="r">' + eur(r.sum) + '</span></div>';
    }).join('') || '';

    return '<header class="topbar"><div class="title">Statistik</div></header>' +
      '<main class="page">' +
      '<div class="statgrid">' +
      '<div class="stat"><div class="k">Dieser Monat</div><div class="v">' + eur(st.monthSpend) + '</div><div class="s">' + st.count + ' Artikel insgesamt</div></div>' +
      '<div class="stat"><div class="k">Ø pro Einkauf</div><div class="v">' + eur(st.avgTrip) + '</div><div class="s">' + st.trips + ' Einkäufe</div></div>' +
      '<div class="stat"><div class="k">Insgesamt</div><div class="v">' + eur(st.total) + '</div><div class="s">seit dem ersten Einkauf</div></div>' +
      '<div class="stat"><div class="k">Ø pro Monat</div><div class="v">' + eur(st.months.reduce(function (s, m) { return s + m.sum; }, 0) / 6) + '</div><div class="s">letzte 6 Monate</div></div>' +
      '</div>' +
      '<div class="sectionhead"><span>Ausgaben</span></div>' + chart +
      '<div class="sectionhead"><span>Immer wieder</span></div>' + '<div class="rows">' + rows + '</div>' +
      (top ? '<div class="sectionhead"><span>Größte Posten</span></div><div class="rows">' + top + '</div>' : '') +
      '<p class="hint">Gezählt wird, was du abhakst. Preise sind Richtwerte und pro Produkt änderbar (Produkt gedrückt halten).</p>' +
      '</main>' + tabs('stats');
  }

  function viewSettings() {
    var acct = S.acct;
    var acctBlock = acct
      ? '<div class="rows"><div class="row"><span class="ic">👤</span><span class="t"><span class="n">' + esc(acct.name) + '</span>' +
      '<span class="d">' + (S.status === 'ok' ? 'Synchronisiert' : S.status === 'off' ? 'Keine Verbindung' : S.status === 'auth' ? 'Anmeldung abgelaufen' : 'Bereit') + '</span></span>' +
      '<span class="r"><button class="btn small" data-act="syncNow">Sync</button></span></div>' +
      '<div class="row"><span class="ic">🚪</span><span class="t"><span class="n">Abmelden</span><span class="d">Liste bleibt auf diesem Gerät</span></span>' +
      '<span class="r"><button class="btn small danger" data-act="logout">Abmelden</button></span></div></div>'
      : '<p class="hint">Ohne Konto bleibt alles nur auf diesem Gerät. Mit Name und Passwort wird deine Liste gespeichert und auf allen Geräten gleich gehalten.</p>' +
      '<button class="btn primary block" data-act="loginSheet">Anmelden / Konto erstellen</button>';

    var listRows = myLists().map(function (l) {
      return '<div class="row"><span class="ic">📝</span><span class="t"><span class="n">' + esc(l.name) + '</span>' +
        '<span class="d">' + (l.owner ? 'meine Liste' : 'geteilte Liste') + ' · ' + openItems(l).length + ' offen</span></span>' +
        '<span class="r"><button class="btn small" data-act="share" data-id="' + l.id + '">Teilen</button></span></div>';
    }).join('');

    return '<header class="topbar"><div class="title">Einstellungen</div></header>' +
      '<main class="page">' +
      '<div class="sectionhead"><span>Konto & Sync</span></div>' + acctBlock +
      '<div class="sectionhead"><span>Listen</span></div><div class="rows">' + listRows +
      '<div class="row"><span class="ic">➕</span><span class="t"><span class="n">Neue Liste</span></span>' +
      '<span class="r"><button class="btn small" data-act="newList">Anlegen</button></span></div></div>' +
      '<div class="sectionhead"><span>Eigene Produkte</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">🔤</span><span class="t"><span class="n">' + S.custom.length + ' eigene Produkte</span>' +
      '<span class="d">Nicht in der Datenbank, mit Anfangsbuchstaben als Bild</span></span>' +
      '<span class="r"><button class="btn small" data-act="customSheet">Ansehen</button></span></div>' +
      '<div class="row"><span class="ic">💶</span><span class="t"><span class="n">Eigene Preise</span>' +
      '<span class="d">' + Object.keys(S.prices).length + ' geänderte Preise</span></span>' +
      '<span class="r"><button class="btn small" data-act="resetPrices">Zurücksetzen</button></span></div></div>' +
      '<div class="sectionhead"><span>Über</span></div>' +
      '<div class="rows"><div class="row"><span class="ic">' + BRAND.logo + '</span><span class="t"><span class="n">' + esc(BRAND.name) + ' ' + VERSION + '</span>' +
      '<span class="d">' + PRODUCTS.length + ' Produkte in der Datenbank · Preise sind Schätzungen</span></span></div></div>' +
      '<p class="hint">Name und Logo sind Platzhalter und werden ausgetauscht, sobald du sie festlegst.</p>' +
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
    paintStatus();
    window.scrollTo(0, 0);
  }

  /* ================= Sheets ================= */
  function openSheet(inner) {
    var w = $('#sheetWrap');
    w.innerHTML = '<div class="backdrop" data-act="closeSheet"></div><div class="sheet">' +
      '<div class="sheetgrab"></div>' + inner + '</div>';
    w.classList.add('open');
    w.setAttribute('aria-hidden', 'false');
  }
  function closeSheet() {
    var w = $('#sheetWrap');
    w.classList.remove('open'); w.innerHTML = '';
    w.setAttribute('aria-hidden', 'true');
  }

  var addState = { cat: 'Obst', q: '' };

  function sheetAdd(listId) {
    addState = { cat: 'Obst', q: '' };
    openSheet(
      '<div class="sheethead"><input class="search" id="q" placeholder="Produkt suchen oder neu anlegen" autocomplete="off">' +
      '<button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="chips" id="chips"></div>' +
      '<div class="sheetbody" id="addBody"></div>'
    );
    var chips = ['Eigene'].concat(CATS);
    $('#chips').innerHTML = chips.map(function (c) {
      return '<button class="chip' + (c === addState.cat ? ' on' : '') + '" data-act="cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    paintAdd(listId);
    var q = $('#q');
    q.addEventListener('input', function () { addState.q = q.value; paintAdd(listId); });
  }

  function paintAdd(listId) {
    var l = getList(listId);
    if (!l) return;
    var q = norm(addState.q);
    var items;
    if (q) {
      items = PRODUCTS.filter(function (p) { return norm(p.n).indexOf(q) >= 0; }).slice(0, 60);
      var custom = S.custom.filter(function (c) { return norm(c.n).indexOf(q) >= 0; })
        .map(function (c) { return { n: c.n, e: c.e, p: 0, c: 'Eigene' }; });
      custom.forEach(function (c) { if (!items.some(function (i) { return norm(i.n) === norm(c.n); })) items.unshift(c); });
    } else if (addState.cat === 'Eigene') {
      items = S.custom.map(function (c) { return { n: c.n, e: c.e, p: 0, c: 'Eigene' }; });
    } else {
      items = PRODUCTS.filter(function (p) { return p.c === addState.cat; })
        .sort(function (a, b) { return a.n.localeCompare(b.n, 'de'); });
    }

    var tiles = items.map(function (p) {
      return '<button class="tile" style="--c:' + catColor(p.c) + '" data-act="pick" data-n="' + esc(p.n) + '">' +
        '<span class="em' + (/^[A-Za-zÄÖÜäöü0-9]$/.test(p.e || '') ? ' letter' : '') + '">' + esc(p.e) + '</span>' +
        '<span class="nm">' + esc(p.n) + '</span></button>';
    }).join('');

    var exact = q && !items.some(function (i) { return norm(i.n) === q; });
    var addNew = exact ? '<button class="btn block" style="margin:0 0 12px" data-act="custom" data-n="' + esc(addState.q.trim()) + '">„' + esc(addState.q.trim()) + '" neu anlegen</button>' : '';

    $('#addBody').innerHTML = addNew + (tiles ? '<div class="grid small">' + tiles + '</div>'
      : (q ? '<div class="empty">Nichts gefunden. Leg es oben als neues Produkt an.</div>' : '<div class="empty">Noch keine eigenen Produkte.</div>'));
  }

  function sheetItem(listId, itemId) {
    var l = getList(listId);
    var it = l && (l.items || []).filter(function (i) { return i.id === itemId; })[0];
    if (!it) return;
    var prod = lookup(it.n);
    openSheet(
      '<div class="sheethead"><div class="t">' + esc(it.n) + '</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="stepper"><button data-act="qty" data-id="' + it.id + '" data-d="-1">−</button>' +
      '<div class="n">' + (it.q || 1) + '</div>' +
      '<button data-act="qty" data-id="' + it.id + '" data-d="1">+</button></div>' +
      '<div class="field"><label>Preis pro Stück (€)</label>' +
      '<input id="price" type="number" inputmode="decimal" step="0.01" min="0" value="' + (it.p || 0).toFixed(2) + '"></div>' +
      '<p class="note">Richtwert aus der Datenbank' + (prod ? ' (' + esc(prod.u) + ')' : '') + '. Änderungen gelten für dieses Produkt.</p>' +
      '<div style="height:14px"></div>' +
      '<button class="btn block danger" data-act="delItem" data-id="' + it.id + '">Von der Liste nehmen</button>' +
      '</div>'
    );
    var pi = $('#price');
    pi.addEventListener('change', function () {
      var v = parseFloat(pi.value.replace(',', '.'));
      if (isNaN(v) || v < 0) v = 0;
      it.p = v; it.u = nowU();
      S.prices[norm(it.n)] = v;
      if (l) touch(l); else { save(); queueSync(); }
      toast('Preis gespeichert');
    });
  }

  function sheetShare(listId) {
    var l = getList(listId);
    if (!l) return;
    var code = l.code || '';
    openSheet(
      '<div class="sheethead"><div class="t">Liste teilen</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">Schick Anna diesen Code. Sie legt in ihrer App ein eigenes Konto an, tippt auf „Beitreten" und gibt den Code ein. Danach sehen und ändern beide dieselbe Liste.</p>' +
      '<div class="code">' + esc(code) + '</div>' +
      '<button class="btn block" data-act="copyCode" data-code="' + esc(code) + '">Code kopieren</button>' +
      '<div style="height:10px"></div>' +
      '<button class="btn block" data-act="shareCode" data-code="' + esc(code) + '">Über WhatsApp teilen</button>' +
      '<p class="hint">Der Code ist das Passwort dieser Liste. Nur wer ihn hat, kommt rein. ' +
      (l.owner ? 'Du kannst ihn jederzeit neu erzeugen.' : 'Diese Liste gehört jemand anderem.') + '</p>' +
      (l.owner ? '<button class="btn block small" data-act="rotateCode" data-id="' + l.id + '">Neuen Code erzeugen</button>' : '') +
      '</div>'
    );
  }

  function sheetJoin() {
    openSheet(
      '<div class="sheethead"><div class="t">Liste beitreten</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">Gib den Code ein, den du bekommen hast.</p>' +
      '<div class="field"><label>Code</label><input id="joincode" autocapitalize="characters" autocomplete="off" placeholder="z. B. K7M2QX"></div>' +
      '<div class="msg" id="joinMsg"></div>' +
      '<button class="btn primary block" data-act="doJoin">Beitreten</button>' +
      (S.acct ? '' : '<p class="hint">Zum Beitreten brauchst du ein Konto (Einstellungen → Anmelden).</p>') +
      '</div>'
    );
  }

  function sheetLogin() {
    openSheet(
      '<div class="sheethead"><div class="t">Anmelden</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<p class="note">Ein Name und ein Passwort. Beim ersten Mal wird das Konto angelegt, danach meldet es dich überall an.</p>' +
      '<div class="field"><label>Name</label><input id="lname" autocapitalize="none" autocomplete="username" value="' + esc(S.acct ? S.acct.name : '') + '"></div>' +
      '<div class="field"><label>Passwort</label><input id="lpass" type="password" autocomplete="current-password"></div>' +
      '<div class="msg" id="loginMsg"></div>' +
      '<button class="btn primary block" data-act="doLogin">Weiter</button>' +
      '</div>'
    );
  }

  function sheetNewList() {
    openSheet(
      '<div class="sheethead"><div class="t">Neue Liste</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="field"><label>Name</label><input id="nlname" placeholder="z. B. Wocheneinkauf" autocomplete="off"></div>' +
      '<button class="btn primary block" data-act="doNewList">Anlegen</button></div>'
    );
    setTimeout(function () { var el = $('#nlname'); if (el) el.focus(); }, 120);
  }

  function sheetRename(listId) {
    var l = getList(listId);
    if (!l) return;
    openSheet(
      '<div class="sheethead"><div class="t">Liste umbenennen</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' +
      '<div class="field"><label>Name</label><input id="rnname" value="' + esc(l.name) + '"></div>' +
      '<button class="btn primary block" data-act="doRename" data-id="' + l.id + '">Speichern</button>' +
      '<div style="height:10px"></div>' +
      (l.owner
        ? '<button class="btn block danger" data-act="doDelete" data-id="' + l.id + '">Liste löschen</button>'
        : '<button class="btn block danger" data-act="doLeave" data-id="' + l.id + '">Liste verlassen</button>') +
      '</div>'
    );
  }

  function sheetCustom() {
    var rows = S.custom.slice().sort(function (a, b) { return a.n.localeCompare(b.n, 'de'); }).map(function (c) {
      return '<div class="row"><span class="ic letter">' + esc(c.e) + '</span><span class="t"><span class="n">' + esc(c.n) + '</span>' +
        '<span class="d">seit ' + new Date(c.at).toLocaleDateString('de-DE') + '</span></span></div>';
    }).join('') || '<div class="empty">Noch keine eigenen Produkte.</div>';
    var names = S.custom.map(function (c) { return c.n; }).join('\n');
    openSheet(
      '<div class="sheethead"><div class="t">Eigene Produkte (' + S.custom.length + ')</div><button class="icon ghost" data-act="closeSheet">✕</button></div>' +
      '<div class="sheetbody">' + '<div class="rows">' + rows + '</div>' +
      '<p class="hint">Diese Produkte stehen noch nicht in der Datenbank. Sie werden gespeichert und können später mit Bild in die App wandern.</p>' +
      '<button class="btn block small" data-act="copyCustom" data-text="' + esc(names) + '">Liste kopieren</button>' +
      '</div>'
    );
  }

  /* ================= Actions ================= */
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
      case 'cat':
        addState.cat = el.getAttribute('data-cat'); addState.q = '';
        var qq = $('#q'); if (qq) qq.value = '';
        Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (c) {
          c.classList.toggle('on', c.getAttribute('data-cat') === addState.cat);
        });
        paintAdd(S.ui.listId); break;
      case 'pick': {
        var lst = getList(S.ui.listId);
        if (lst) {
          var name = el.getAttribute('data-n');
          var p = lookup(name);
          if (p) addProduct(lst, p); else addCustom(lst, name);
          render();
          toast(name + ' hinzugefügt');
        }
        break;
      }
      case 'custom': {
        var l2 = getList(S.ui.listId);
        if (l2) { addCustom(l2, el.getAttribute('data-n')); render(); closeSheet(); toast('Gespeichert'); }
        break;
      }
      case 'closeSheet': closeSheet(); break;
      case 'newList': sheetNewList(); break;
      case 'doNewList': {
        var nm = ($('#nlname') || {}).value || '';
        var nl = newList(nm.trim() || 'Meine Liste');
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
          touch(l5); render(); toast('Aufgeräumt');
        }
        break;
      }
      case 'share': sheetShare(id); break;
      case 'copyCode': {
        var code = el.getAttribute('data-code');
        (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject())
          .then(function () { toast('Code kopiert'); })
          .catch(function () { toast('Code: ' + code); });
        break;
      }
      case 'shareCode': {
        var c2 = el.getAttribute('data-code');
        var txt = 'Meine Einkaufsliste auf ' + BRAND.name + '. Code: ' + c2 + ' — ' + location.origin + location.pathname;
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
            save(); closeSheet(); toast('Neuer Code: ' + r.code);
          }).catch(function () { toast('Nur mit Konto möglich'); });
        }
        break;
      }
      case 'join': sheetJoin(); break;
      case 'doJoin': {
        var code3 = (($('#joincode') || {}).value || '').trim().toUpperCase();
        var msg = $('#joinMsg');
        if (!S.acct) { if (msg) msg.textContent = 'Bitte zuerst anmelden (Einstellungen).'; break; }
        if (!code3) { if (msg) msg.textContent = 'Bitte einen Code eingeben.'; break; }
        if (msg) { msg.className = 'msg'; msg.textContent = 'Suche Liste…'; }
        api('/join', { name: S.acct.name, pass: S.acct.pass, code: code3 }).then(function (r) {
          var l = { id: r.list.id, name: r.list.name, owner: false, code: r.list.code, rev: r.list.rev || 0, items: r.list.items || [], at: Date.now() };
          S.lists[l.id] = l;
          if (!S.refs.some(function (x) { return x.id === l.id; })) S.refs.push({ id: l.id, name: l.name, owner: false, code: l.code });
          save(); closeSheet();
          S.ui.view = 'list'; S.ui.listId = l.id; render();
          toast('Liste „' + l.name + '" hinzugefügt');
        }).catch(function (e) {
          if (msg) { msg.className = 'msg'; msg.textContent = e.code === 'nocode' ? 'Diesen Code gibt es nicht.' : 'Hat nicht geklappt. Später nochmal?' }
        });
        break;
      }
      case 'loginSheet': sheetLogin(); break;
      case 'doLogin': {
        var n = (($('#lname') || {}).value || '').trim();
        var p = (($('#lpass') || {}).value || '');
        var lm = $('#loginMsg');
        if (!n || p.length < 4) { if (lm) lm.textContent = 'Name und Passwort (min. 4 Zeichen) eingeben.'; break; }
        if (lm) { lm.className = 'msg'; lm.textContent = 'Verbinde…'; }
        login(n, p).then(function () {
          closeSheet(); render(); toast('Angemeldet als ' + n);
        }).catch(function (e) {
          if (lm) { lm.className = 'msg'; lm.textContent = e.code === 'auth' ? 'Passwort passt nicht zu diesem Namen.' : 'Keine Verbindung. Später nochmal?'; }
        });
        break;
      }
      case 'logout':
        S.acct = null; setStatus('local'); save(); render(); toast('Abgemeldet'); break;
      case 'syncNow': sync().then(function () { render(); }); break;
      case 'qty': {
        var l7 = getList(S.ui.listId);
        var it7 = l7 && l7.items.filter(function (x) { return x.id === id; })[0];
        if (it7) {
          it7.q = Math.max(1, (it7.q || 1) + parseInt(el.getAttribute('data-d'), 10));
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
          .then(function () { toast('Kopiert'); }).catch(function () { toast('Kopieren nicht möglich'); });
        break;
      }
      case 'resetPrices':
        S.prices = {}; save(); toast('Preise zurückgesetzt'); render(); break;
    }
  });

  /* Long press -> Detail */
  var lpTimer = null, lpFired = false, lpX = 0, lpY = 0;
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
    newList('Meine Liste');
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
  window.__korb = { S: S, sync: sync, addProduct: addProduct, addCustom: addCustom, toggleItem: toggleItem, computeStats: computeStats, PRODUCTS: PRODUCTS };
})();
