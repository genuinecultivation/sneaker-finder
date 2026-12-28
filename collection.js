/* My Collection: screens. The rules live in lib/portfolio.js, the scanner in lib/scan.js. */
(function () {
  'use strict';
  var P = window.Portfolio, view = document.getElementById('view');
  var $ = function (sel, el) { return (el || view).querySelector(sel); };
  var today = function () { return P.dayOf(); };

  var pairs = [];            // everything, including sold pairs and deleted markers
  var settings = P.DEFAULT_SETTINGS;
  var sync = { passcode: '', state: 'off', message: '' };
  var ui = { range: '1M', q: '', cond: '', status: 'owned', sort: 'value', picked: null, labelKind: 'sheet', labelStart: 1, camOn: false };
  var cam = null, formRun = 0, leave = null;

  // ---------- small helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function money(n) { return n == null ? '—' : (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) % 1 >= .005 ? 2 : 0, minimumFractionDigits: Math.abs(n) % 1 >= .005 ? 2 : 0 }); }
  function signed(n, pct) {
    var none = Math.abs(n) < .005;
    return '<span class="num ' + (none ? 'muted' : n > 0 ? 'up' : 'down') + '">' + (none ? '' : n > 0 ? '▲ +' : '▼ ') + money(n) + (pct == null ? '' : ' (' + (pct > 0 ? '+' : '') + pct.toFixed(1).replace('-', '−') + '%)') + '</span>';
  }
  function plural(n, w) { return n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's'); }
  function niceDay(d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  function sizeText(p) { return p.size ? 'Size ' + p.size + (p.unit && p.unit !== 'M' ? p.unit : '') : 'No size'; }
  function safeUrl(u) { return /^(https:\/\/|data:image\/(jpeg|png|webp);)/.test(u || '') ? u : ''; }
  function bySerial(s) { return P.live(pairs).filter(function (p) { return p.serial === s; })[0]; }
  function options(list, cur) { return list.map(function (o) { var v = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(v[0]) + '"' + (v[0] === cur ? ' selected' : '') + '>' + esc(v[1]) + '</option>'; }).join(''); }
  function pic(p, cls) {
    var src = safeUrl(p.image);
    if (p.photoAt) return '<img class="pic ' + (cls || '') + '" alt="" data-photo="' + esc(p.id) + '">';
    return src ? '<img class="pic ' + (cls || '') + '" alt="" loading="lazy" src="' + esc(src) + '">' : cls ? '' : '<span class="pic none"></span>';
  }
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4000);
  }
  function download(name, type, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  // ---------- storage on this device (IndexedDB) ----------
  var db;
  function openDb() {
    return new Promise(function (ok, fail) {
      var r = indexedDB.open('sneaker-collection', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('pairs', { keyPath: 'id' }); r.result.createObjectStore('photos'); r.result.createObjectStore('meta'); r.result.createObjectStore('dirty'); };
      r.onsuccess = function () { ok(r.result); }; r.onerror = function () { fail(r.error); };
    });
  }
  function store(name, mode, work) {
    return new Promise(function (ok, fail) {
      var tx = db.transaction(name, mode), out = work(Array.isArray(name) ? tx : tx.objectStore(name));
      tx.oncomplete = function () { ok(out && out.result); };
      tx.onerror = tx.onabort = function () { fail(tx.error || new Error('Could not save on this device.')); };
    });
  }
  var getAll = function (s) { return store(s, 'readonly', function (o) { return o.getAll(); }); };
  var get = function (s, k) { return store(s, 'readonly', function (o) { return o.get(k); }); };
  var put = function (s, k, v) { return store(s, 'readwrite', function (o) { return o.put(v, k); }); };

  // Save pairs here, and mark them as waiting to go to the cloud.
  async function savePairs(list, fromCloud) {
    await store(['pairs', 'dirty'], 'readwrite', function (tx) {
      list.forEach(function (p) {
        tx.objectStore('pairs').put(p);
        if (!fromCloud) tx.objectStore('dirty').put(Math.random(), p.id);
      });
    });
    list.forEach(function (p) {
      var i = pairs.findIndex(function (x) { return x.id === p.id; });
      if (i < 0) pairs.push(p); else pairs[i] = p;
    });
    if (!fromCloud) syncSoon();
  }
  function edit(p, changes) { return Object.assign({}, p, changes, { updatedAt: Math.max(Date.now(), (p.updatedAt || 0) + 1) }); }

  async function setPhoto(id, data) { await put('photos', id, data); await put('dirty', 'photo:' + id, Math.random()); }
  async function getPhoto(p) {
    var local = await get('photos', p.id);
    if (local && (await get('meta', 'photoAt:' + p.id)) === p.photoAt) return local;
    if (!sync.passcode) return local;
    try {
      var r = await api('photo?id=' + encodeURIComponent(p.id));
      if (r.data) { await put('photos', p.id, r.data); await put('meta', 'photoAt:' + p.id, p.photoAt); return r.data; }
    } catch (e) { /* offline: use what we have */ }
    return local;
  }
  function showPhotos(el) {
    el.querySelectorAll('img[data-photo]').forEach(async function (img) {
      var p = pairs.filter(function (x) { return x.id === img.dataset.photo; })[0];
      var data = p && await getPhoto(p);
      if (safeUrl(data)) img.src = data;
    });
  }

  // ---------- cloud sync ----------
  async function api(path, body) {
    var r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Passcode': encodeURIComponent(sync.passcode) }, body: body ? JSON.stringify(body) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(j.error || 'The server did not answer (HTTP ' + r.status + ').'); e.status = r.status; throw e; }
    return j;
  }
  var syncTimer, syncing = null, again = false;
  function syncSoon() { clearTimeout(syncTimer); if (sync.passcode) syncTimer = setTimeout(syncNow, 1200); }
  function syncNow() {
    if (!sync.passcode) return Promise.resolve();
    if (syncing) { again = true; return syncing; }
    syncing = doSync().then(function () { sync.state = 'ok'; sync.message = ''; }, function (e) { sync.state = 'error'; sync.message = navigator.onLine === false ? 'You are offline. Changes are saved here and will sync later.' : e.message; })
      .then(function () { syncing = null; var s = $('#syncState'); if (s) s.innerHTML = syncText(); if (again) { again = false; syncSoon(); } });
    return syncing;
  }
  async function pull() {
    var remote = await api('collection');
    if (remote.settings && remote.settings.updatedAt > settings.updatedAt) { settings = remote.settings; await put('meta', 'settings', settings); }
    var byId = {}; pairs.forEach(function (p) { byId[p.id] = p; });
    var before = JSON.stringify(pairs);
    await savePairs(remote.pairs.map(function (r) { return P.mergePair(byId[r.id], r); }), true);
    var moved = P.fixDuplicateSerials(pairs);
    if (moved.length) {
      await savePairs(moved.map(function (p) { return edit(p, { labelPrinted: false }); }));
      toast('Two pairs had the same number. Print a new label for ' + moved.map(function (p) { return p.serial; }).join(', ') + '.');
    }
    return { remote: remote, changed: before !== JSON.stringify(pairs) };
  }
  async function doSync() {
    var first = await pull();
    var marks = await store('dirty', 'readonly', function (o) { var out = {}; o.openCursor().onsuccess = function (ev) { var c = ev.target.result; if (c) { out[c.key] = c.value; c.continue(); } }; return { get result() { return out; } }; });
    var clear = function (keys) {
      return store('dirty', 'readwrite', function (o) { keys.forEach(function (k) { o.get(k).onsuccess = function (ev) { if (ev.target.result === marks[k]) o.delete(k); }; }); });
    };
    var ids = Object.keys(marks).filter(function (k) { return k.indexOf('photo:') !== 0; });
    for (var i = 0; i < ids.length; i += 100) {
      var part = ids.slice(i, i + 100);
      await api('collection', { pairs: pairs.filter(function (p) { return part.indexOf(p.id) >= 0; }) });
      await clear(part);
    }
    var cloudSettings = first.remote.settings;
    if (settings.updatedAt > (cloudSettings ? cloudSettings.updatedAt : 0)) await api('collection', { pairs: [], settings: settings });
    var photos = Object.keys(marks).filter(function (k) { return k.indexOf('photo:') === 0; });
    for (var n = 0; n < photos.length; n++) {
      var id = photos[n].slice(6);
      await api('photo', { id: id, data: (await get('photos', id)) || null });
      await clear([photos[n]]);
    }
    if (first.changed && /^#\/(pairs)?$/.test(location.hash || '#/') && !view.contains(document.activeElement)) render();
  }

  // ---------- prices ----------
  var prices = {}, updating = null;
  function priceFor(code) {
    return prices[code] || (prices[code] = fetch('/api/price?code=' + encodeURIComponent(code)).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error);
      if (j.shopsTotal && j.shopsFailed === j.shopsTotal) throw new Error('None of the shops could be reached.');
      return j;
    }).catch(function (e) { delete prices[code]; throw e; }));
  }
  async function valuePairs(code) {
    var r = await priceFor(code);
    var mine = P.owned(pairs).filter(function (p) { return p.styleCode === code; });
    await savePairs(mine.map(function (p) { return P.applyPrices(Object.assign({}, p, { history: (p.history || []).slice() }), r, settings, today()); }));
  }
  function updateAll(auto) {
    if (updating) return updating;
    var last = {};
    P.owned(pairs).filter(function (p) { return p.styleCode; }).forEach(function (p) { var t = Date.parse((p.market && p.market.checkedAt) || 0) || 0; last[p.styleCode] = Math.min(t, last[p.styleCode] == null ? t : last[p.styleCode]); });
    var codes = Object.keys(last).sort(function (a, b) { return last[a] - last[b]; });
    if (auto) codes = codes.filter(function (c) { return Date.now() - last[c] > 20 * 3600e3; }).slice(0, 25);
    if (!codes.length) { if (!auto) toast('Add a style code to a pair first, so its price can be looked up.'); return Promise.resolve(); }
    updating = (async function () {
      var failed = 0, problem = '';
      for (var i = 0; i < codes.length; i++) {
        var s = $('#updating'); if (s) s.textContent = 'Checking prices, ' + (i + 1) + ' of ' + codes.length + '…';
        if (!auto) delete prices[codes[i]];
        try { await valuePairs(codes[i]); } catch (e) { problem = e.message; if (++failed >= 3 && failed === i + 1) break; }
      }
      updating = null;
      if (!auto) toast(failed ? 'Some prices could not be updated. ' + problem : 'Values updated.');
      if ((location.hash || '#/') === '#/') render();
    })();
    return updating;
  }

  // ---------- chart ----------
  var RANGES = { '1W': 7, '1M': 30, '3M': 91, '1Y': 365, All: null };
  function rangeStart(list) {
    var first = P.startDay(list, today()), n = RANGES[ui.range];
    var from = n ? P.addDays(today(), -n) : first;
    return from < first ? first : from;
  }
  // points: [{d, v}]. onMove(point or null) lets the headline follow the finger.
  function drawChart(el, points, up, onMove) {
    if (points.length < 2) {
      el.classList.add('empty');
      el.innerHTML = '<div>' + (points.length && points[0].v ? 'Your chart starts today at ' + money(points[0].v) + '.<br>It gets a new point each day.' : 'Your chart starts once a pair has a value.') + '</div>';
      return;
    }
    var W = Math.max(280, el.clientWidth), H = 220, L = 0, R = 8, T = 18, B = 24;
    var vs = points.map(function (p) { return p.v; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    var flat = hi === lo, pad = flat ? (hi * .05 || 1) : (hi - lo) * .06;
    var x = function (i) { return L + i * (W - L - R) / (points.length - 1); };
    var y = function (v) { return T + (hi + pad - v) / (hi - lo + 2 * pad) * (H - T - B); };
    var grid = (flat ? [hi] : [lo, hi]).map(function (v) {
      return '<line x1="0" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)"/><text x="0" y="' + (v === hi ? y(v) - 5 : y(v) + 14) + '">' + money(v) + '</text>';
    }).join('');
    var end = points.length - 1;
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" tabindex="0" aria-label="Value from ' + niceDay(points[0].d) + ' (' + money(vs[0]) + ') to ' + niceDay(points[end].d) + ' (' + money(vs[end]) + '). Use arrow keys to read each day.">' + grid +
      '<path fill="none" stroke="var(--' + (up ? 'up' : 'down') + ')" stroke-width="2" stroke-linejoin="round" d="M' + points.map(function (p, i) { return x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join('L') + '"/>' +
      '<g id="mark"><line stroke="var(--muted)" y1="' + T + '" y2="' + (H - B) + '"/><circle r="5" fill="var(--' + (up ? 'up' : 'down') + ')" stroke="var(--bg)" stroke-width="2"/></g>' +
      '<text id="d0" x="0" y="' + (H - 4) + '">' + niceDay(points[0].d) + '</text><text id="d1" x="' + W + '" y="' + (H - 4) + '" text-anchor="end">' + niceDay(points[end].d) + '</text><text id="dm" y="' + (H - 4) + '" text-anchor="middle"></text></svg>';
    var svg = el.firstChild, line = $('#mark line', svg), dot = $('#mark circle', svg), at = end;
    function show(i, active) {
      at = i;
      line.setAttribute('x1', x(i)); line.setAttribute('x2', x(i)); line.style.display = active ? '' : 'none';
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(points[i].v));
      $('#d0', svg).style.display = $('#d1', svg).style.display = active ? 'none' : '';
      var dm = $('#dm', svg); dm.textContent = active ? niceDay(points[i].d) : ''; dm.setAttribute('x', Math.min(W - 45, Math.max(45, x(i))));
      onMove(active ? points[i] : null);
    }
    var move = function (e) { var b = svg.getBoundingClientRect(); show(Math.max(0, Math.min(end, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * end))), true); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
    ['pointerleave', 'pointercancel', 'blur'].forEach(function (n) { svg.addEventListener(n, function () { show(end, false); }); });
    svg.addEventListener('keydown', function (e) { var s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); show(Math.max(0, Math.min(end, at + s)), true); } });
    show(end, false);
  }
  function rangeButtons() {
    return '<div class="ranges" role="group" aria-label="Time range">' + Object.keys(RANGES).map(function (r) { return '<button data-range="' + r + '" aria-pressed="' + (r === ui.range) + '">' + r + '</button>'; }).join('') + '</div>';
  }
  function chartTable(points) {
    var changes = points.filter(function (p, i) { return !i || p.v !== points[i - 1].v || i === points.length - 1; }).reverse().slice(0, 100);
    return points.length < 2 ? '' : '<details><summary>Show as a table</summary><table><tr><th>Day</th><th>Value</th></tr>' + changes.map(function (p) { return '<tr><td>' + niceDay(p.d) + '</td><td class="num">' + money(p.v) + '</td></tr>'; }).join('') + '</table></details>';
  }
  function onRange() { view.querySelectorAll('[data-range]').forEach(function (b) { b.onclick = function () { ui.range = b.dataset.range; var y = scrollY; render(); scrollTo(0, y); }; }); }

  // ---------- list row ----------
  function boxGroup(p) { return (p.condition === 'New' ? 'New, ' : 'Used, ') + (p.box === 'No box' ? 'no box' : 'with box'); }
  function item(p, right) {
    var v = P.currentValue(p), sold = p.status === 'sold';
    return '<a class="item" href="#/p/' + esc(p.serial) + '">' + pic(p) + '<div><div class="t">' + esc(p.nickname || p.name) + '</div>' + (p.nickname ? '<div class="small">' + esc(p.name) + '</div>' : '') + '<div class="muted small">' +
      [p.serial, sizeText(p), boxGroup(p), p.location].filter(Boolean).map(esc).join(' · ') + '</div></div><div class="r small">' +
      (right != null ? right : sold ? 'Sold ' + money(p.soldPrice) : (v == null ? '<span class="muted">No value</span>' : '<span class="num">' + money(v) + '</span>') + (v != null && p.cost != null ? '<br>' + signed(v - p.cost) : '')) + '</div></a>';
  }

  // ---------- screen: portfolio ----------
  function home() {
    if (!P.live(pairs).length) {
      view.innerHTML = '<h1>My Collection</h1><p>Scan a box label and the pair gets its own serial number, a place in your inventory and a value that\'s tracked over time.</p>' +
        '<div class="row"><a class="btn main" href="#/add">Scan your first pair</a><a class="btn" href="#/add/manual">Add one without a box</a></div>' +
        (sync.passcode ? '' : '<div class="note"><p><b>Already added pairs on another device?</b> Turn on sync in <a href="#/settings">Settings</a> to see them here.</p></div>') +
        '<p class="small"><a href="/">Search for sneakers for sale</a></p>';
      return;
    }
    var s = P.summary(pairs), from = rangeStart(pairs), points = P.series(pairs, from, today()), mv = P.movement(pairs, from, today());
    // Start the line on the first day there is a value, not at $0.
    while (points.length > 1 && !points[0].n) points.shift();
    var own = P.owned(pairs), groups = {}, brands = {};
    own.forEach(function (p) {
      [[groups, boxGroup(p)], [brands, p.brand || 'Other']].forEach(function (x) { var g = x[0][x[1]] = x[0][x[1]] || { n: 0, v: 0 }; g.n++; g.v += P.currentValue(p) || 0; });
    });
    var bars = function (set, link) {
      var names = Object.keys(set).sort(function (a, b) { return set[b].v - set[a].v; }).slice(0, 8), max = Math.max.apply(null, names.map(function (n) { return set[n].v; })) || 1;
      return names.map(function (n) { return '<a class="group" href="#/pairs" data-' + link + '="' + esc(n) + '"><span>' + esc(n) + ' <span class="muted small">' + plural(set[n].n, 'pair') + '</span></span><b class="num">' + money(set[n].v) + '</b><span class="bar"><i style="width:' + (set[n].v / max * 100) + '%"></i></span></a>'; }).join('');
    };
    var movers = own.map(function (p) { return { p: p, m: P.movement([p], from, today()) }; }).filter(function (x) { return x.m.change; })
      .sort(function (a, b) { return Math.abs(b.m.change) - Math.abs(a.m.change); }).slice(0, 5);
    var period = '<span class="muted"> ' + (ui.range === 'All' ? 'since you started' : 'past ' + { '1W': 'week', '1M': 'month', '3M': '3 months', '1Y': 'year' }[ui.range]) + '</span>';
    view.innerHTML = '<div class="muted">Collection value</div><div class="total num" id="total"></div><div class="delta" id="delta"></div>' +
      '<div class="chart" id="chart"></div>' + (P.startDay(pairs, today()) < today() ? rangeButtons() : '') +
      '<p class="small muted">Price changes only. Adding or selling a pair moves the line but isn\'t counted as a gain or loss.</p>' + chartTable(points) +
      '<dl class="facts"><div><dt>Pairs</dt><dd class="num">' + s.count + '</dd></div><div><dt>You paid</dt><dd class="num">' + money(s.paid) + '</dd></div>' +
      '<div><dt>Gain vs. paid</dt><dd>' + (s.gainPct == null ? '—' : signed(s.gain, s.gainPct)) + '</dd></div><div><dt>Profit on ' + s.sold + ' sold</dt><dd>' + (s.sold ? signed(s.soldProfit) : '—') + '</dd></div></dl>' +
      (s.noValue || s.noCost ? '<div class="note"><p>' + [s.noValue ? '<a href="#/pairs" data-status="novalue">' + plural(s.noValue, 'pair') + ' without a value</a>, left out of the total' : '', s.noCost ? '<a href="#/pairs" data-status="nocost">' + plural(s.noCost, 'pair') + ' without a price paid</a>, left out of the gain' : ''].filter(Boolean).join('.<br>') + '.</p></div>' : '') +
      '<div class="row" style="margin-top:16px"><button id="refresh">Update values</button><span class="muted small" id="updating" role="status">Based on what shops are asking today, not final sale prices.</span></div>' +
      (movers.length ? '<h2>Biggest moves, ' + ui.range + '</h2>' + movers.map(function (x) { return item(x.p, '<span class="num">' + money(P.currentValue(x.p)) + '</span><br>' + signed(x.m.change, x.m.pct)); }).join('') : '') +
      '<h2>By condition</h2>' + bars(groups, 'cond') + '<h2>By brand</h2>' + bars(brands, 'q') +
      '<p class="small" style="margin-top:24px"><a href="/">Search for sneakers for sale</a></p>';
    var head = function (pt) {
      $('#total').textContent = money(pt ? pt.v : s.value);
      $('#delta').innerHTML = pt ? '<span class="muted">' + niceDay(pt.d) + ' · ' + plural(pt.n, 'pair') + '</span>' : signed(mv.change, mv.pct) + period;
    };
    head(null);
    drawChart($('#chart'), points, mv.change >= 0, head);
    onRange();
    $('#refresh').onclick = function () { $('#refresh').disabled = true; updateAll(false).then(function () { var b = $('#refresh'); if (b) b.disabled = false; }); };
    view.querySelectorAll('[data-cond],[data-q],[data-status]').forEach(function (a) {
      a.addEventListener('click', function () { ui.cond = a.dataset.cond || ''; ui.q = a.dataset.q === 'Other' ? '' : a.dataset.q || ''; ui.status = a.dataset.status || 'owned'; });
    });
    showPhotos(view);
  }

  // ---------- screen: all pairs ----------
  var STATUS = [['owned', 'Owned'], ['sold', 'Sold'], ['all', 'Owned and sold'], ['novalue', 'No value yet'], ['nocost', 'No price paid']];
  function matching() {
    var words = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
    var list = P.live(pairs).filter(function (p) {
      if (ui.status === 'sold' ? p.status !== 'sold' : ui.status !== 'all' && p.status === 'sold') return false;
      if (ui.status === 'novalue' && P.currentValue(p) != null || ui.status === 'nocost' && p.cost != null) return false;
      if (ui.cond && boxGroup(p) !== ui.cond) return false;
      var hay = [p.serial, p.name, p.nickname, p.brand, p.colorway, p.styleCode, p.size, 'size ' + p.size, p.location, p.upc, p.notes, p.boughtFrom].join(' ').toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var val = function (p) { var v = P.currentValue(p); return v == null ? -1 : v; };
    var gain = function (p) { var v = P.currentValue(p); return v == null || p.cost == null ? -Infinity : v - p.cost; };
    return list.sort({
      value: function (a, b) { return val(b) - val(a); }, gain: function (a, b) { return gain(b) === gain(a) ? 0 : gain(b) - gain(a); },
      newest: function (a, b) { return b.createdAt - a.createdAt; }, name: function (a, b) { return a.name.localeCompare(b.name); },
      size: function (a, b) { return parseFloat(a.size || 99) - parseFloat(b.size || 99); }
    }[ui.sort]);
  }
  function list() {
    view.innerHTML = '<h1>Pairs</h1><div class="filters"><input type="search" id="q" aria-label="Search your pairs" placeholder="Name, style code, serial, size or shelf" value="' + esc(ui.q) + '">' +
      '<select id="cond" aria-label="Condition">' + options([['', 'Any condition'], 'New, with box', 'New, no box', 'Used, with box', 'Used, no box'], ui.cond) + '</select>' +
      '<select id="status" aria-label="Status">' + options(STATUS, ui.status) + '</select>' +
      '<select id="sort" aria-label="Sort">' + options([['value', 'Highest value'], ['gain', 'Biggest gain'], ['newest', 'Newest first'], ['name', 'Name'], ['size', 'Size']], ui.sort) + '</select></div><p class="muted small" id="count"></p><div id="rows"></div>';
    function rows() {
      var m = matching(), sum = m.reduce(function (t, p) { return t + (p.status === 'sold' ? 0 : P.currentValue(p) || 0); }, 0);
      $('#count').textContent = plural(m.length, 'pair') + (ui.status === 'sold' ? '' : ' · ' + money(sum));
      $('#rows').innerHTML = m.length ? m.map(function (p) { return item(p); }).join('') : '<div class="note">' + (P.live(pairs).length ? 'No pairs match. Try a different search or filter.' : 'No pairs yet. <a href="#/add">Scan your first one</a>.') + '</div>';
      showPhotos($('#rows'));
    }
    $('#q').oninput = function (e) { ui.q = e.target.value; rows(); };
    ['cond', 'status', 'sort'].forEach(function (id) { $('#' + id).onchange = function (e) { ui[id] = e.target.value; rows(); }; });
    rows();
  }

  // ---------- screen: one pair ----------
  var BASIS = {
    size: function (m) { return 'Middle of the ' + (m.count === 1 ? 'only asking price' : m.count + ' lowest asking prices') + ' in this size'; },
    'other-sizes': function (m, p) { return !p.size ? 'Add a size for a closer estimate. This is the middle of ' + plural(m.count, 'asking price') + ' across all sizes' : 'Nobody has this size right now, so this is the middle of ' + plural(m.count, 'asking price') + ' in other sizes'; },
    'from-new': function (m, p) { return 'No used pairs for sale, so this is the new price × ' + (settings.factors[p.condition] || 50) + '% for “' + p.condition + '”'; }
  };
  function detail(serial) {
    var p = bySerial(serial);
    if (!p) { view.innerHTML = '<h1>' + esc(serial) + '</h1><p>This pair isn\'t on this device.' + (sync.passcode ? ' It may have been deleted.' : ' If you added it on another device, turn on sync in <a href="#/settings">Settings</a>.') + '</p>'; return; }
    var sold = p.status === 'sold', v = P.currentValue(p), m = p.market || {}, shown = sold ? p.soldPrice : v;
    var from = rangeStart([p]), points = sold ? [] : P.series([p], from, today()).filter(function (x) { return x.n; }), mv = P.movement([p], from, today());
    var why = p.manualValue != null ? 'Your own value' : m.basis ? BASIS[m.basis](m, p) + (settings.boxFactors[p.box] ? ', then ' + settings.boxFactors[p.box] + '% for “' + p.box.toLowerCase() + '”' : '') + '. From ' + m.shops.join(', ') + ', ' + niceDay(P.dayOf(new Date(m.asOf))) + '.' :
      !p.styleCode ? 'Add a style code to get an estimate, or set your own value.' : m.checkedAt ? 'None of the shops has this shoe right now. Set your own value, or check the links below.' : 'Not checked yet.';
    var facts = [['Serial', p.serial], ['Nickname', p.nickname], ['Size', p.size ? p.size + ' ' + (P.UNITS[p.unit] || '') : ''], ['Condition', p.condition], ['Box', p.box], ['Where it is', p.location], ['Style code', p.styleCode], ['Colorway', p.colorway], ['Brand', p.brand],
      ['You paid', p.cost == null ? '' : money(p.cost)], ['Bought on', p.boughtOn && niceDay(p.boughtOn)], ['Bought from', p.boughtFrom], ['Retail price', p.retail == null ? '' : money(p.retail)], ['Barcode', p.upc], ['Added', niceDay(p.addedOn)], ['Sold on', sold && niceDay(p.soldOn)]];
    var q = encodeURIComponent(p.styleCode || p.name);
    view.innerHTML = '<p><a href="#/pairs">← Pairs</a></p>' + pic(p, 'big') + '<h1 style="margin-bottom:2px">' + esc(p.name) + '</h1><p class="muted">' + esc([p.serial, sizeText(p), boxGroup(p)].join(' · ')) + '</p>' +
      '<div class="muted">' + (sold ? 'Sold for' : 'Value') + '</div><div class="total num" id="total">' + money(shown) + '</div><div class="delta" id="delta"></div>' +
      (sold ? '' : (v == null ? '' : '<div class="chart" id="chart"></div>' + (P.startDay([p], today()) < today() ? rangeButtons() : '')) + '<p class="small muted">' + esc(why) + '</p>') +
      (sold ? '' : '<div class="row"><button id="setValue">Set my own value</button>' + (p.styleCode ? '<button id="check">Check price now</button>' : '') + '<button id="sell">Mark as sold</button></div>') +
      '<h2>Details</h2><dl class="facts" style="margin-top:0">' + facts.filter(function (f) { return f[1]; }).map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join('') + '</dl>' + (p.notes ? '<p style="margin-top:12px;white-space:pre-line">' + esc(p.notes) + '</p>' : '') +
      '<h2>Compare prices</h2><div class="row"><a class="btn" href="/?q=' + encodeURIComponent(p.name) + '">For sale now</a><a class="btn" target="_blank" rel="noopener" href="https://www.ebay.com/sch/i.html?_nkw=' + q + '&LH_Sold=1&LH_Complete=1">eBay sold</a><a class="btn" target="_blank" rel="noopener" href="https://stockx.com/search?s=' + q + '">StockX</a></div>' +
      '<h2>Manage</h2><div class="row"><a class="btn" href="#/edit/' + esc(p.serial) + '">Edit</a><button id="label">Print label</button>' + (sold ? '<button id="unsell">Undo sale</button>' : '') + '<button class="danger" id="del">Delete</button></div>';
    showPhotos(view);
    var base = shown != null && p.cost != null ? signed(shown - p.cost, p.cost ? (shown - p.cost) / p.cost * 100 : null) + '<span class="muted"> vs. what you paid</span>' : '';
    var head = function (pt) { $('#total').textContent = money(pt ? pt.v : shown); $('#delta').innerHTML = pt ? '<span class="muted">' + niceDay(pt.d) + '</span>' : base; };
    head(null);
    if ($('#chart')) { drawChart($('#chart'), points, mv.change >= 0, head); onRange(); }
    var on = function (id, fn) { var b = $('#' + id); if (b) b.onclick = fn; };
    on('label', function () { ui.picked = [p.id]; location.hash = '#/labels'; });
    on('del', async function () {
      if (!confirm('Delete ' + p.serial + ' and its price history? If you sold it, use "Mark as sold" instead.')) return;
      // Keep only the marker, so other devices delete it too and the number isn't reused.
      await savePairs([{ id: p.id, serial: p.serial, deleted: true, createdAt: p.createdAt, updatedAt: edit(p, {}).updatedAt }]);
      if (p.photoAt) await setPhoto(p.id, null);
      toast(p.serial + ' deleted.'); location.hash = '#/pairs';
    });
    on('unsell', async function () { await savePairs([edit(p, { status: 'owned', soldPrice: null, soldOn: null })]); render(); });
    on('check', async function () {
      var b = $('#check'); b.disabled = true; b.textContent = 'Checking…'; delete prices[p.styleCode];
      try { await valuePairs(p.styleCode); toast('Price checked.'); } catch (e) { toast(e.message); }
      if (location.hash === '#/p/' + serial) render();
    });
    on('setValue', function () {
      ask('What is it worth?', '<label class="f">Value in dollars<input name="v" inputmode="decimal" value="' + (v == null ? '' : v) + '"></label><p class="small muted" style="margin-top:8px">Your value replaces the estimate until you clear it. Leave it empty to go back to the estimate.</p>', async function (f) {
        var n = amount(f.v.value);
        if (n === undefined) return 'Enter a number, like 250.';
        await savePairs([P.recordValue(edit(p, { manualValue: n, history: (p.history || []).slice() }), today())]);
      });
    });
    on('sell', function () {
      ask('Mark as sold', '<label class="f">What you got after fees<input name="v" inputmode="decimal" required></label><br><label class="f">Date<input type="date" name="d" required max="' + today() + '" min="' + p.addedOn + '" value="' + today() + '"></label>', async function (f) {
        var n = amount(f.v.value);
        if (n == null) return 'Enter a number, like 250.';
        await savePairs([edit(p, { status: 'sold', soldPrice: n, soldOn: f.d.value })]);
      });
    });
  }
  // "" -> null, "$1,250.50" -> 1250.5, nonsense -> undefined
  function amount(s) { s = String(s).replace(/[$,\s]/g, ''); return !s ? null : /^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(s) ? parseFloat(s) : undefined; }
  function ask(title, body, save) {
    var d = document.createElement('dialog');
    d.innerHTML = '<form><h2 style="margin-top:0">' + title + '</h2>' + body + '<p class="down small" role="alert"></p><div class="row"><button class="main">Save</button><button type="button" id="cancel">Cancel</button></div></form>';
    document.body.append(d); d.showModal();
    d.addEventListener('close', function () { d.remove(); });
    $('#cancel', d).onclick = function () { d.close(); };
    $('form', d).onsubmit = async function (e) {
      e.preventDefault();
      try { var bad = await save(e.target.elements); if (bad) { $('[role=alert]', d).textContent = bad; return; } } catch (err) { $('[role=alert]', d).textContent = err.message; return; }
      d.close(); render();
    };
  }

  // ---------- screen: scan ----------
  function scan() {
    view.innerHTML = '<h1>Scan</h1><div class="cam"><video playsinline muted></video><div class="frame"></div><div class="start"><p>Fit the whole box label in the frame.<br>Your own SNK labels work too.</p><button class="main" id="go">Start camera</button></div></div>' +
      '<p id="msg" class="muted" role="status"></p><div class="row"><button id="read" hidden>No barcode? Read the label</button><button id="photo">Photo of label</button><a class="btn" href="#/add/manual">No box? Add by hand</a></div><input type="file" id="file" accept="image/*" capture="environment" hidden>';
    var msg = $('#msg'), done = false, here = leave = function () { done = true; if (cam) { cam.stop(); cam = null; } };
    var finish = function (codes, canvas, evenWithout) {
      if (done) return true;
      var serial = codes.map(function (c) { return P.serialFromCode(c.text); }).filter(Boolean)[0], bar = codes.filter(function (c) { return P.normalizeUpc(c.text); })[0], upc = bar && P.normalizeUpc(bar.text);
      if (serial) { here(); location.hash = '#/p/' + serial; return true; }
      if (!upc && !evenWithout) return false;
      here(); if (navigator.vibrate) navigator.vibrate(60);
      form(null, { upc: upc || '', code: bar, canvas: canvas, others: codes.filter(function (c) { return c !== bar && P.normalizeUpc(c.text); }).length });
      return true;
    };
    async function start() {
      $('.start').hidden = true; msg.textContent = 'Looking for a barcode…';
      try {
        var c = await Scan.startCamera($('video'), function (codes, canvas) { finish(codes, canvas); });
        if (done) { c.stop(); return; }
        cam = c; ui.camOn = true; $('#read').hidden = false;
        c.onError = function (e) { if (!done) msg.textContent = e.message; };
      } catch (e) {
        if (done) return;
        ui.camOn = false; $('.start').hidden = false;
        msg.textContent = e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser settings, or use "Photo of label".' : e.name === 'NotFoundError' ? 'No camera found. Use "Photo of label" instead.' : e.message;
      }
    }
    $('#go').onclick = start;
    // For labels with a missing, covered or damaged barcode: use the printed style code.
    $('#read').onclick = async function () {
      if (!cam) return;
      var still = cam.grab(); $('#read').disabled = true; msg.textContent = 'Reading the label…';
      try { finish(await Scan.readCodes(still), still, true); } catch (e) { msg.textContent = e.message; $('#read').disabled = false; }
    };
    $('#photo').onclick = function () { if (cam) { cam.stop(); cam = null; $('.start').hidden = false; $('#read').hidden = true; msg.textContent = ''; } $('#file').click(); };
    $('#file').onchange = async function (e) {
      var f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      msg.textContent = 'Reading the photo…';
      try { var canvas = await Scan.fileToCanvas(f, 2400); finish(await Scan.readCodes(canvas), canvas, true); } catch (err) { msg.textContent = err.message; }
    };
    if (ui.camOn) start();
  }

  // ---------- screen: add / edit form ----------
  function form(p, found) {
    var run = ++formRun, isNew = !p, touched = {}, rank = {}, photo; // photo: undefined = unchanged, null = removed
    p = p || { unit: 'M', condition: 'New', box: found ? 'Original box' : 'No box', upc: found ? found.upc : '' };
    if (isNew && !found) p.condition = 'Used - excellent';
    var last = P.live(pairs).sort(function (a, b) { return b.createdAt - a.createdAt; })[0] || {};
    var field = function (name, label, attrs, cls) { return '<label class="f ' + (cls || '') + '">' + label + '<input name="' + name + '" value="' + esc(p[name]) + '" ' + (attrs || '') + '></label>'; };
    var pick = function (name, label, opts, cls) { return '<label class="f ' + (cls || '') + '">' + label + '<select name="' + name + '">' + options(opts, p[name]) + '</select></label>'; };
    view.innerHTML = '<h1>' + (isNew ? 'New pair' : 'Edit ' + esc(p.serial)) + '</h1>' + (found ? '<div class="note"><ul class="steps" id="steps" role="status"></ul></div>' : '') +
      '<form novalidate autocomplete="off"><div class="grid">' + field('name', 'Name', 'required', 'wide') + field('nickname', 'Nickname', 'placeholder="Royals, Red Hemp"', 'wide') + field('styleCode', 'Style code', 'placeholder="DD1391-100" autocapitalize="characters"') + field('brand', 'Brand') +
      field('size', 'Size (US)', 'inputmode="decimal"') + pick('unit', 'Sizing', Object.keys(P.UNITS).map(function (k) { return [k, P.UNITS[k]]; })) +
      pick('condition', 'Condition', P.CONDITIONS) + pick('box', 'Box', P.BOXES) +
      field('cost', 'You paid ($)', 'inputmode="decimal" placeholder="Leave empty if unsure"') + field('location', 'Where it is', 'placeholder="Closet, shelf 2" list="places"') + '</div><datalist id="places">' +
      options(Object.keys(P.live(pairs).reduce(function (o, x) { if (x.location) o[x.location] = 1; return o; }, {}))) + '</datalist>' +
      '<details' + (isNew ? '' : ' open') + '><summary>More details</summary><div class="grid">' + field('colorway', 'Colorway', '', 'wide') + field('boughtOn', 'Bought on', 'type="date" max="' + today() + '"') + field('boughtFrom', 'Bought from') +
      field('retail', 'Retail price ($)', 'inputmode="decimal"') + field('upc', 'Barcode', 'inputmode="numeric"') + '<label class="f wide">Notes<textarea name="notes" rows="3">' + esc(p.notes) + '</textarea></label></div></details>' +
      '<div class="row" style="margin:14px 0"><button type="button" id="addPhoto">' + (p.photoAt ? 'Replace photo' : 'Add a photo of the pair') + '</button>' + (p.photoAt ? '<button type="button" id="noPhoto">Remove photo</button>' : '') + '<img id="shot" class="pic" alt="Your photo" hidden></div><input type="file" id="file" accept="image/*" hidden>' +
      (isNew ? '<label class="f" style="margin-bottom:14px">How many identical pairs?<input name="qty" inputmode="numeric" value="1" style="width:90px"></label>' : '') +
      '<p class="down" role="alert" id="err"></p><div class="row actions"><button class="main" id="save">' + (isNew ? 'Save pair' : 'Save changes') + '</button><a class="btn" href="' + (isNew ? '#/add' : '#/p/' + esc(p.serial)) + '" id="cancel">Cancel</a></div></form>';
    var f = $('form').elements;
    if (isNew && last.location) f.location.placeholder = 'Last used: ' + last.location;
    $('form').addEventListener('input', function (e) { touched[e.target.name] = true; });
    $('#cancel').onclick = function (e) { if (isNew && location.hash === '#/add') { e.preventDefault(); render(); } };
    leave = function () { formRun++; };
    var alive = function () { return run === formRun && f.name.isConnected; };

    // Fill in what was found, never over something typed by hand. Higher rank = more trusted.
    function fill(data, r) {
      if (!alive()) return;
      ['name', 'nickname', 'brand', 'styleCode', 'colorway', 'size', 'unit', 'retail'].forEach(function (k) {
        if (data[k] == null || data[k] === '' || touched[k] || (rank[k] || 0) >= r) return;
        f[k].value = data[k]; rank[k] = r;
      });
      if (safeUrl(data.image) && !(p.image && rank.image >= r)) { p.image = data.image; rank.image = r; }
    }
    function step(id, text) {
      if (!alive()) return;
      var li = $('#' + id) || document.createElement('li');
      li.id = id; li.textContent = text; $('#steps').append(li);
    }
    async function identify() {
      var same = found.upc && P.live(pairs).filter(function (x) { return x.upc === found.upc; });
      if (same && same.length) {
        fill(same[0], 9);
        step('s1', 'You already have ' + plural(same.length, 'pair') + ' with this barcode (' + same.map(function (x) { return x.serial; }).join(', ') + '). Details copied.');
        return;
      }
      step('s1', found.upc ? 'Barcode ' + found.upc + '. Looking it up…' : 'No barcode found. Reading the printed text…');
      var tasks = [];
      if (found.upc) tasks.push(fetch('/api/lookup?upc=' + found.upc).then(function (r) { return r.json(); }).then(function (j) {
        if (j.error) throw new Error(j.error);
        if (j.found) fill(j, 2);
        step('s1', 'Barcode ' + found.upc + (j.found ? ': ' + j.name : ' isn\'t in the free barcode database. That\'s common for sneakers.'));
      }).catch(function (e) { step('s1', 'Barcode ' + found.upc + ' saved. ' + (e.message || 'Lookup failed.')); }));
      if (found.others) step('s0', 'There\'s more than one box in this picture. This is the closest one, so scan the others separately.');
      step('s2', 'Reading the label…');
      tasks.push(Scan.readLabel(found.canvas, found.code, P.parseLabel, function (l) { return l.styleCode && l.size; }).then(function (l) {
        var got = ['styleCode', 'size', 'name'].filter(function (k) { return l[k]; });
        // The printed code and size are the best source; the printed name is often cut short.
        fill({ styleCode: l.styleCode, size: l.size, unit: l.unit, brand: l.brand }, 3); fill({ name: l.name }, 1);
        step('s2', got.length ? 'Read from the label: ' + [l.styleCode, l.size && 'size ' + l.size + (l.unit === 'M' ? '' : l.unit), l.name].filter(Boolean).join(', ') + '. Please check it.' : 'Could not read the label text. Type the style code and size printed on it.');
      }).catch(function () { step('s2', 'Could not read the label text. Type the style code and size printed on it.'); }));
      await Promise.all(tasks);
      nameFromCode();
    }
    // A style code is enough to find the shoe's name, picture and price.
    async function nameFromCode() {
      var code = f.styleCode.value.trim().toUpperCase();
      if (!alive() || !/\d/.test(code) || code.replace(/[^A-Z0-9]/g, '').length < 5) return;
      var mine = P.live(pairs).filter(function (x) { return x.styleCode === code; })[0];
      if (mine) { fill({ name: mine.name, nickname: mine.nickname, brand: mine.brand, colorway: mine.colorway, image: mine.image, retail: mine.retail }, 8); return; }
      try { var r = await priceFor(code); if (alive() && f.styleCode.value.trim().toUpperCase() === code && r.name) fill({ name: r.name, brand: P.brandFrom(r.name), image: r.image }, 4); } catch (e) { /* the pair can still be saved */ }
    }
    f.styleCode.addEventListener('change', nameFromCode);
    if (found) identify();

    $('#addPhoto').onclick = function () { $('#file').click(); };
    if ($('#noPhoto')) $('#noPhoto').onclick = function (e) { photo = null; e.target.disabled = true; e.target.textContent = 'Photo will be removed'; };
    $('#file').onchange = async function (e) {
      if (!e.target.files[0]) return;
      try { photo = (await Scan.fileToCanvas(e.target.files[0], 900)).toDataURL('image/jpeg', .75); $('#shot').src = photo; $('#shot').hidden = false; } catch (err) { $('#err').textContent = err.message; }
    };

    $('form').onsubmit = async function (e) {
      e.preventDefault();
      var bad = function (msg, k) { $('#err').textContent = msg; if (f[k]) { var d = f[k].closest('details'); if (d) d.open = true; f[k].focus(); } };
      var out = {}, t = function (k) { return f[k].value.trim(); };
      ['name', 'nickname', 'brand', 'colorway', 'location', 'boughtFrom', 'boughtOn', 'notes', 'unit', 'condition', 'box'].forEach(function (k) { out[k] = t(k); });
      out.styleCode = t('styleCode').toUpperCase();
      if (!out.name) out.name = out.styleCode;
      if (!out.name) return bad('Give the pair a name, like "Dunk Low Panda", or a style code.', 'name');
      out.size = t('size').replace(',', '.');
      if (out.size && !/^\d{1,2}(\.5)?$/.test(out.size)) return bad('Enter the US size as a number, like 10.5.', 'size');
      out.cost = amount(t('cost')); out.retail = amount(t('retail'));
      if (out.cost === undefined) return bad('Enter what you paid as a number, like 110.', 'cost');
      if (out.retail === undefined) return bad('Enter the retail price as a number, like 110.', 'retail');
      out.upc = t('upc') && (P.normalizeUpc(t('upc')) || '');
      if (t('upc') && !out.upc) return bad('That barcode number isn\'t valid. Check it or leave it empty.', 'upc');
      var qty = isNew ? parseInt(t('qty'), 10) : 1;
      if (!(qty >= 1 && qty <= 50)) return bad('Enter between 1 and 50 pairs.', 'qty');
      if (p.image) out.image = p.image;
      $('#save').disabled = true; $('#save').textContent = 'Saving…';
      try {
        if (isNew && sync.passcode) await Promise.race([pull().catch(function () {}), new Promise(function (r) { setTimeout(r, 4000); })]); // so the next serial is right
        var list = [], now = Date.now();
        if (isNew) for (var i = 0; i < qty; i++) list.push(Object.assign({ id: crypto.randomUUID(), serial: P.nextSerial(pairs.concat(list)), status: 'owned', addedOn: today(), createdAt: now + i, updatedAt: now + i, history: [], labelPrinted: false }, out));
        else {
          var cur = pairs.filter(function (x) { return x.id === p.id; })[0];
          var changed = edit(cur, out);
          if (cur.styleCode !== out.styleCode) { changed.market = null; if (!rank.image) changed.image = ''; } // a different shoe: old estimate no longer applies
          list.push(changed);
        }
        if (photo !== undefined) list.forEach(function (x) { x.photoAt = photo ? now : null; });
        // Photos first: if storage is full, nothing half-saved is left behind.
        if (photo !== undefined) for (var k = 0; k < list.length; k++) { await setPhoto(list[k].id, photo); await put('meta', 'photoAt:' + list[k].id, now); }
        await savePairs(list);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
        if (out.styleCode) valuePairs(out.styleCode).then(function () { if (location.hash === '#/p/' + list[0].serial) render(); }).catch(function () {});
        if (isNew) saved(list); else location.hash = '#/p/' + p.serial;
      } catch (err) { bad('Not saved: ' + err.message); $('#save').disabled = false; $('#save').textContent = isNew ? 'Save pair' : 'Save changes'; }
    };
  }
  function saved(list) {
    formRun++;
    view.innerHTML = '<h1>Saved</h1><div class="preview">' + labelHtml(list[0], 'sheet') + '</div><p style="margin-top:14px">' + (list.length > 1 ? plural(list.length, 'pair') + ' added, ' + list[0].serial + ' to ' + list[list.length - 1].serial + '.' : '<b>' + esc(list[0].name) + '</b> is <b>' + list[0].serial + '</b>.') + ' Labels wait in the Labels tab, so you can print a whole batch at once.</p>' +
      '<div class="row"><button class="main" id="next">Scan next</button><a class="btn" href="#/p/' + list[0].serial + '">View pair</a><a class="btn" href="#/labels">Print labels</a></div>';
    $('#next').onclick = function () { ui.camOn = true; if (location.hash === '#/add') render(); else location.hash = '#/add'; };
    scrollTo(0, 0);
  }

  // ---------- screen: labels ----------
  function labelHtml(p, kind, style) {
    var qr = qrcode(0, 'M');
    qr.addData(location.origin + location.pathname + '#/p/' + p.serial); qr.make();
    return '<div class="lab ' + kind + '"' + (style ? ' style="' + style + '"' : '') + '>' + qr.createSvgTag({ cellSize: 1, margin: 0, scalable: true }) + '<div><b>' + esc(p.serial) + '</b><span class="n">' + esc((p.nickname ? p.nickname + ' · ' : '') + p.name) + '</span><span class="s">' + esc([sizeText(p), p.condition, p.styleCode].filter(Boolean).join(' · ')) + '</span></div></div>';
  }
  function labels() {
    var own = P.owned(pairs).sort(function (a, b) { return a.createdAt - b.createdAt; });
    if (!own.length) { view.innerHTML = '<h1>Labels</h1><p>Each pair you add gets a label with its serial number and a QR code. <a href="#/add">Add your first pair</a>.</p>'; return; }
    var pickSet = {};
    (ui.picked || own.filter(function (p) { return !p.labelPrinted; }).map(function (p) { return p.id; })).forEach(function (id) { pickSet[id] = true; });
    ui.picked = null;
    var chosen = function () { return own.filter(function (p) { return pickSet[p.id]; }); };
    view.innerHTML = '<h1>Labels</h1><p class="muted">Stick one on each box, or on a bag or tag for pairs without a box. Scanning it opens that pair.</p><div class="grid"><label class="f">Label paper<select id="kind">' + options([['sheet', 'Sheet of 30 (Avery 5160)'], ['roll', 'Label printer, 2.25 × 1.25 in']], ui.labelKind) + '</select></label>' +
      '<label class="f" id="startWrap">First empty spot on the sheet<input id="start" inputmode="numeric" value="' + ui.labelStart + '"></label></div><div class="preview" id="prev"></div>' +
      '<div class="row" style="margin:14px 0"><button class="main" id="go"></button><button id="all">Select all</button><button id="none">Select none</button></div><p class="small muted">In the print window, set scale to 100% and margins to none.</p><div id="rows">' +
      own.map(function (p) { return '<label class="item pick"><input type="checkbox" value="' + esc(p.id) + '"><div><div class="t">' + esc(p.serial + ' · ' + p.name) + '</div><div class="muted small">' + esc(sizeText(p) + ' · ' + boxGroup(p)) + '</div></div><div class="r small muted">' + (p.labelPrinted ? 'Printed' : 'Not printed') + '</div></label>'; }).join('') + '</div>';
    function refresh() {
      var c = chosen();
      view.querySelectorAll('#rows input').forEach(function (b) { b.checked = !!pickSet[b.value]; });
      $('#go').textContent = c.length ? 'Print ' + plural(c.length, 'label') : 'Pick pairs to print'; $('#go').disabled = !c.length;
      $('#startWrap').hidden = ui.labelKind !== 'sheet'; $('#prev').innerHTML = labelHtml(c[0] || own[0], ui.labelKind);
    }
    $('#rows').onchange = function (e) { pickSet[e.target.value] = e.target.checked; refresh(); };
    $('#all').onclick = function () { own.forEach(function (p) { pickSet[p.id] = true; }); refresh(); };
    $('#none').onclick = function () { pickSet = {}; refresh(); };
    $('#kind').onchange = function (e) { ui.labelKind = e.target.value; refresh(); };
    $('#start').onchange = function (e) { ui.labelStart = Math.min(30, Math.max(1, parseInt(e.target.value, 10) || 1)); e.target.value = ui.labelStart; };
    $('#go').onclick = function () {
      var c = chosen(), out = '', sheet = ui.labelKind === 'sheet';
      if (sheet) {
        for (var i = 0, spot = ui.labelStart - 1; i < c.length; spot = 0) {
          out += '<div class="page">';
          for (; spot < 30 && i < c.length; spot++, i++) out += labelHtml(c[i], 'sheet', 'left:' + (.1875 + spot % 3 * 2.75) + 'in;top:' + (.5 + Math.floor(spot / 3)) + 'in');
          out += '</div>';
        }
      } else out = c.map(function (p) { return labelHtml(p, 'roll'); }).join('');
      document.getElementById('print').innerHTML = '<style>@page { size: ' + (sheet ? '8.5in 11in' : '2.25in 1.25in') + '; margin: 0; }</style>' + out;
      window.print();
      ask('Did the labels print?', '<p>Save marks ' + plural(c.length, 'label') + ' as printed, so next time only new pairs are selected.</p>', async function () {
        if (sheet) ui.labelStart = (ui.labelStart - 1 + c.length) % 30 + 1;
        await savePairs(c.map(function (p) { return edit(pairs.filter(function (x) { return x.id === p.id; })[0], { labelPrinted: true }); }));
      });
    };
    refresh();
  }

  // ---------- screen: settings ----------
  function syncText() {
    return !sync.passcode ? 'Off. Your collection is saved only in this browser.' : sync.state === 'ok' ? 'On. Everything is saved to your cloud storage.' : sync.state === 'error' ? '<span class="down">Not syncing.</span> ' + esc(sync.message) : 'Syncing…';
  }
  function settingsView() {
    var pct = function (group, k) { return '<label class="f">' + k + ' (%)<input inputmode="numeric" data-g="' + group + '" data-k="' + k + '" value="' + settings[group][k] + '"></label>'; };
    view.innerHTML = '<h1>Settings</h1><h2>Sync and backup</h2><p id="syncState" role="status">' + syncText() + '</p>' +
      (sync.passcode ? '<div class="row"><button id="syncNow">Sync now</button><button id="syncOff">Turn off on this device</button></div>' :
        '<form id="syncForm" class="row"><label class="f" style="flex:1;min-width:200px">Passcode<input type="password" name="pass" autocomplete="current-password" required></label><button class="main" style="align-self:end">Turn on sync</button></form><p class="small muted" style="margin-top:8px">Use the passcode you set in Vercel (README, Part 3). Without sync, clearing your browser data erases your collection, and iPhones can clear it after a week without a visit.</p>') +
      '<div class="row" style="margin-top:14px"><button id="csv">Export spreadsheet</button><button id="backup">Download backup</button><button id="restore">Restore backup</button></div><input type="file" id="file" accept=".json,application/json" hidden>' +
      '<h2>How used pairs are estimated</h2><p class="muted small">When no used pairs are for sale, the estimate is a share of the new price. These are starting guesses, so change them to match what you see.</p><form id="rules"><div class="grid">' +
      Object.keys(P.DEFAULT_SETTINGS.factors).map(function (k) { return pct('factors', k); }).join('') + '</div><p class="muted small">Then the box, for new and used pairs:</p><div class="grid">' + Object.keys(P.DEFAULT_SETTINGS.boxFactors).map(function (k) { return pct('boxFactors', k); }).join('') + '</div><p class="down small" role="alert"></p><button>Save percentages</button></form>';
    if ($('#syncForm')) $('#syncForm').onsubmit = async function (e) {
      e.preventDefault();
      sync.passcode = e.target.elements.pass.value; $('#syncState').textContent = 'Connecting…';
      try { await api('collection'); } catch (err) { sync.passcode = ''; $('#syncState').innerHTML = '<span class="down">' + esc(err.message) + '</span>'; return; }
      await put('meta', 'passcode', sync.passcode); sync.state = 'busy'; render(); syncNow();
    };
    var on = function (id, fn) { var b = $('#' + id); if (b) b.onclick = fn; };
    on('syncNow', function () { $('#syncState').textContent = 'Syncing…'; syncNow(); });
    on('syncOff', async function () { sync.passcode = ''; sync.state = 'off'; await put('meta', 'passcode', ''); render(); });
    on('csv', function () { download('sneakers-' + today() + '.csv', 'text/csv', '\ufeff' + P.toCsv(pairs)); });
    on('backup', async function () {
      var photos = {}, list = P.live(pairs).filter(function (p) { return p.photoAt; });
      for (var i = 0; i < list.length; i++) photos[list[i].id] = await getPhoto(list[i]);
      download('sneakers-backup-' + today() + '.json', 'application/json', JSON.stringify({ app: 'sneaker-collection', pairs: pairs, settings: settings, photos: photos }));
    });
    on('restore', function () { $('#file').click(); });
    $('#file').onchange = async function (e) {
      try {
        var b = JSON.parse(await e.target.files[0].text());
        if (b.app !== 'sneaker-collection' || !Array.isArray(b.pairs)) throw 0;
        var ok = b.pairs.filter(function (p) { return p && typeof p.id === 'string' && /^SNK-\d+$/.test(p.serial) && (p.deleted || typeof p.name === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.addedOn)); });
        for (var id in b.photos || {}) if (safeUrl(b.photos[id]) && !(await get('photos', id))) { await setPhoto(id, b.photos[id]); await put('meta', 'photoAt:' + id, (ok.filter(function (p) { return p.id === id; })[0] || {}).photoAt); }
        await savePairs(ok.map(function (p) { return P.mergePair(pairs.filter(function (x) { return x.id === p.id; })[0], p); }));
        var moved = P.fixDuplicateSerials(pairs); if (moved.length) await savePairs(moved.map(function (p) { return edit(p, { labelPrinted: false }); }));
        toast(plural(ok.filter(function (p) { return !p.deleted; }).length, 'pair') + ' restored.');
      } catch (err) { toast('That isn\'t a backup file from this page.'); }
      e.target.value = '';
    };
    $('#rules').onsubmit = async function (e) {
      e.preventDefault();
      var next = { factors: {}, boxFactors: {}, updatedAt: Date.now() }, bad = false;
      e.target.querySelectorAll('input').forEach(function (i) { var n = Number(i.value); if (!i.value.trim() || !(n >= 1 && n <= 150)) bad = true; next[i.dataset.g][i.dataset.k] = n; });
      $('#rules [role=alert]').textContent = bad ? 'Each one needs a number from 1 to 150.' : '';
      if (bad) return;
      settings = next; await put('meta', 'settings', settings); syncSoon();
      toast('Saved. Used the next time prices are checked.');
    };
  }

  // ---------- moving between screens ----------
  function render() {
    if (leave) { leave(); leave = null; }
    var parts = (location.hash || '#/').slice(2).split('/'), page = parts[0], arg = decodeURIComponent(parts[1] || '');
    if (page === 'pairs') list();
    else if (page === 'add') { if (arg === 'manual') form(null, null); else scan(); }
    else if (page === 'edit') { var p = bySerial(arg); if (p) form(Object.assign({}, p)); else detail(arg); }
    else if (page === 'p') detail(arg);
    else if (page === 'labels') labels();
    else if (page === 'settings') settingsView();
    else { page = 'home'; home(); }
    document.querySelectorAll('#tabs a').forEach(function (a) { if (a.dataset.tab === ({ p: 'pairs', edit: 'pairs' }[page] || page)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  window.addEventListener('hashchange', function () { render(); scrollTo(0, 0); });
  document.getElementById('tabs').addEventListener('click', function (e) { if (e.target.hash && e.target.hash === location.hash) render(); });
  window.addEventListener('online', syncSoon);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) syncSoon();
    else if (cam) { cam.stop(); cam = null; $('.start').hidden = false; $('#read').hidden = true; $('#msg').textContent = ''; } // let go of the camera when the page is hidden
  });
  var width = innerWidth;
  window.addEventListener('resize', function () { if (innerWidth !== width && $('#chart')) { width = innerWidth; render(); } });

  (async function () {
    try {
      db = await openDb();
      pairs = await getAll('pairs');
      settings = (await get('meta', 'settings')) || settings;
      sync.passcode = (await get('meta', 'passcode')) || '';
    } catch (e) {
      view.innerHTML = '<h1>My Collection</h1><p>This browser isn\'t letting the page save anything. Private browsing can cause that. Open it in a normal window.</p>';
      return;
    }
    render();
    await syncNow();
    updateAll(true);
  })();
})();
