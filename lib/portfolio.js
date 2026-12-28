/*
  My Collection: the rules, with no screen or network code.
  Used by the page (collection.js) and by the server functions in /api.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Portfolio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONDITIONS = ['New', 'Used - like new', 'Used - excellent', 'Used - good', 'Used - fair'];
  var BOXES = ['Original box', 'Replacement box', 'No box'];
  var UNITS = { M: "Men's", W: "Women's", Y: 'Youth', C: 'Toddler' };

  // Rules of thumb, used only when shops have no better evidence. Editable in Settings.
  var DEFAULT_SETTINGS = {
    factors: { 'Used - like new': 80, 'Used - excellent': 65, 'Used - good': 50, 'Used - fair': 30 },
    boxFactors: { 'Replacement box': 95, 'No box': 90 },
    updatedAt: 0
  };

  // ---------- dates (plain YYYY-MM-DD strings) ----------
  function dayOf(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5); }

  // ---------- serial numbers ----------
  function serialNumber(s) { var m = /^SNK-(\d+)$/.exec(s || ''); return m ? parseInt(m[1], 10) : 0; }
  function formatSerial(n) { return 'SNK-' + String(n).padStart(4, '0'); }
  // Deleted pairs still count, so a number on an old label is never reused.
  function nextSerial(pairs) {
    return formatSerial(pairs.reduce(function (m, p) { return Math.max(m, serialNumber(p.serial)); }, 0) + 1);
  }
  function serialFromCode(text) {
    var m = /(?:^|\/)(SNK-\d{4,})$/i.exec(String(text || '').trim());
    return m ? m[1].toUpperCase() : null;
  }
  // Two phones adding pairs while offline can hand out the same number.
  // The older pair keeps it; returns the pairs that were given a new one.
  function fixDuplicateSerials(pairs) {
    var seen = {}, changed = [];
    pairs.slice().sort(function (a, b) { return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1); }).forEach(function (p) {
      if (seen[p.serial]) changed.push(p); else seen[p.serial] = true;
    });
    changed.forEach(function (p) { p.serial = nextSerial(pairs); });
    return changed;
  }

  // ---------- barcodes and label text ----------
  // Returns a clean 12-digit UPC (or 13-digit EAN), or null if it isn't one.
  function normalizeUpc(text) {
    var t = String(text || '').replace(/[\s-]/g, '');
    if (!/^\d{12,13}$/.test(t)) return null;
    if (t.length === 13 && t[0] === '0') t = t.slice(1);
    var digits = t.split('').map(Number), check = digits.pop(), sum = 0;
    digits.reverse().forEach(function (d, i) { sum += d * (i % 2 ? 1 : 3); });
    return (10 - sum % 10) % 10 === check ? t : null;
  }

  var BRANDS = [['Jordan', /\bJORDAN\b/i], ['Nike', /\bNIKE\b/i], ['Yeezy', /\bYEEZY\b/i], ['adidas', /\bADIDAS\b/i],
    ['New Balance', /\bNEW BALANCE\b/i], ['ASICS', /\bASICS\b/i], ['Puma', /\bPUMA\b/i], ['Reebok', /\bREEBOK\b/i],
    ['Converse', /\bCONVERSE\b/i], ['Vans', /\bVANS\b/i], ['Saucony', /\bSAUCONY\b/i], ['Salomon', /\bSALOMON\b/i], ['On', /\bON (?:CLOUD|RUNNING)/i], ['Hoka', /\bHOKA\b/i]];
  function brandFrom(text) {
    var b = BRANDS.filter(function (x) { return x[1].test(text || ''); })[0];
    return b ? b[0] : '';
  }

  // Nike's own size chart, men's US -> EUR. UK is US - 1 and CM is US + 18.
  // Women's sizes are 1.5 higher for the same foot.
  var EUR = { 6: 38.5, 6.5: 39, 7: 40, 7.5: 40.5, 8: 41, 8.5: 42, 9: 42.5, 9.5: 43, 10: 44, 10.5: 44.5, 11: 45, 11.5: 45.5, 12: 46, 12.5: 47, 13: 47.5, 14: 48.5, 15: 49.5 };
  // Many Nike boxes print the US size as a big bare number. Only trust it when
  // it agrees with the UK, EUR or CM size printed next to it.
  function sizeFromChart(text) {
    var near = function (word, lo, hi) {
      var m = text.match(new RegExp('\\b' + word + '[\\s_.:]*(\\d{1,3}(?:[.,]5)?)(?!\\d)'));
      if (!m) return null;
      var n = parseFloat(m[1].replace(',', '.'));
      if (n > hi) n = n / 10; // lost dot
      return n >= lo && n <= hi ? n : null;
    };
    var uk = near('UK', 3, 17), eur = near('EURO?', 34, 52), cm = near('CM', 21, 35);
    // Bare numbers, alone or in a table row like "13 475 12 310".
    var bare = [];
    (text.match(/^[\d.,\s|\[\]]+$/gm) || []).forEach(function (row) { (row.match(/\d+(?:[.,]\d)?/g) || []).forEach(function (n) { bare.push(parseFloat(n.replace(',', '.'))); }); });
    var has = function (labelled, n) { return labelled === n || labelled == null && (bare.indexOf(n) >= 0 || n > 18 && bare.indexOf(n * 10) >= 0) ? 1 : 0; };
    var score = {};
    Object.keys(EUR).forEach(function (us) { us = parseFloat(us); score[us] = has(uk, us - 1) + has(eur, EUR[us]) + has(cm, us + 18); });
    var best = Object.keys(score).map(Number).sort(function (a, b) { return score[b] - score[a]; });
    var womens = /\b(WMNS|WOMENS|WOMEN'S|W)\b/.test(text);
    for (var i = 0; i < best.length && score[best[i]] >= (uk || eur || cm ? 1 : 2); i++) {
      var men = best[i];
      if (bare.indexOf(men) >= 0 && !womens) return { size: String(men), unit: 'M' };
      if (bare.indexOf(men + 1.5) >= 0) return { size: String(men + 1.5), unit: 'W' };
    }
    // Big number unreadable, but two others agree on a size only men's shoes come in.
    if (score[best[0]] >= 2 && best[0] >= 12 && !womens) return { size: String(best[0]), unit: 'M' };
    return {};
  }

  // Read what we can from the words printed on a box label. Anything not
  // clearly there is left out, so the person fills it in.
  function parseLabel(raw) {
    var text = String(raw || '').toUpperCase().replace(/[—–]/g, '-');
    var out = {}, m, n3;
    var brand = brandFrom(text);
    if ((m = text.match(/\b([A-Z]{2}\d{4}|\d{6})[ ]*[- ][ ]*(\d{3})\b/))) out.styleCode = m[1] + '-' + m[2];       // Nike / Jordan
    else if ((m = text.match(/\b([A-Z])[1L](\d{4})[ ]*[- ][ ]*(\d{3})\b/))) out.styleCode = m[1] + 'I' + m[2] + '-' + m[3]; // "CI1173" read as "C11173"
    // Older SB boxes print the two halves in separate boxes: 304292 | 741
    else if ((m = text.match(/(?:^|\s)(\d{6})\s*$/m)) && (n3 = text.match(/^\W*(\d{3})\W*$/m)) && !/^(000|999)$/.test(n3[1])) out.styleCode = m[1] + '-' + n3[1];
    else if ((m = text.match(/\b(1\d{3}[A-Z]\d{3})\s?[-.\s]\s?(\d{3})\b/))) out.styleCode = m[1] + '-' + m[2];    // ASICS
    else if (brand === 'New Balance' && (m = text.match(/\b([MWUBGP][A-Z]{0,2}\d{3,4}[A-Z][A-Z0-9]{1,3})\b/))) out.styleCode = m[1];
    else if (brand === 'Puma' && (m = text.match(/\b(\d{6})\s?[-\s]\s?(\d{2})\b/))) out.styleCode = m[1] + '-' + m[2];
    else if ((m = text.match(/\b([A-Z]{2}\d{4}|[A-Z]\d{5})\b/))) out.styleCode = m[1];                              // adidas / Yeezy

    m = text.match(/\bUSA?(?![A-Z]{2})[\s:.]*(?:SIZE\s*)?([MWYC](?=[\s:]*\d))?[\s:]*(\d{1,2}[., ]5\b|\d{1,3})\s?([MWYC]\b)?/);
    if (m) {
      var n = parseFloat(m[2].replace(/[, ]/, '.'));
      if (n > 18 && n % 10 === 5) n = n / 10; // the reader often loses the dot in "10.5"
      if (n >= 1 && n <= 18 && n * 2 % 1 === 0) {
        out.size = String(n);
        out.unit = m[1] || m[3] || (/\b(WMNS|WOMENS|WOMEN'S)\b/.test(text) ? 'W' : 'M');
      }
    }
    if (!out.size) Object.assign(out, sizeFromChart(text));
    m = text.match(/^.*?\b((?:WMNS |W )?(?:AIR JORDAN|JORDAN|NIKE|YEEZY|ADIDAS|NEW BALANCE|ASICS|AIR (?:MAX|FORCE)|DUNK|PUMA|REEBOK|SAUCONY|SALOMON|HOKA)\b(?!\.COM|SKATE)[A-Z0-9 '&/()"-]{2,45})/m);
    if (m) {
      var next = text.slice(m.index + m[0].length).match(/^[^\n]*\n+((?:RETRO|HIGH|LOW|MID)\b[A-Z0-9 ]{0,24})/);
      if (next) m[1] += ' ' + next[1]; // Jordan labels wrap the name
      out.name = m[1].trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s(/"-])([a-z])/g, function (_, a, b) { return a + b.toUpperCase(); })
        .replace(/\b(Og|Sb|Se|Qs|Prm|Dls|Sp|Gs|Ps|Td|Nyc|Wmns)\b/g, function (x) { return x.toUpperCase(); });
    }
    if (brand) out.brand = brand;
    return out;
  }

  // ---------- valuing one pair ----------
  function median(a) {
    a = a.slice().sort(function (x, y) { return x - y; });
    var i = Math.floor(a.length / 2);
    return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
  }
  function sizeMatches(pair, offerSize) {
    var m = /^(\d+(?:\.\d+)?)([A-Z]?)$/.exec(String(offerSize || '').toUpperCase());
    if (!m || parseFloat(m[1]) !== parseFloat(pair.size)) return false;
    var unit = pair.unit || 'M';
    // Shops often leave the letter off, so a bare number is taken as this shoe's own sizing.
    if (!m[2]) return true;
    if (m[2] === 'Y' || m[2] === 'C') return unit === 'Y' || unit === 'C';
    return m[2] === unit;
  }
  /* Estimate from shops' asking prices, best evidence first:
     1. same size, same new/used  -> middle of the 3 cheapest asks
     2. other sizes, same new/used -> middle of all asks
     3. used pair, only new ones for sale -> new price x condition %
     Then the box adjustment. Returns null when there's nothing to go on. */
  function estimate(pair, offers, settings) {
    var s = settings || DEFAULT_SETTINGS;
    var from = function (kind) {
      var all = (offers || []).filter(function (o) { return o.condition === kind && o.price > 0; });
      var mine = all.filter(function (o) { return sizeMatches(pair, o.size); }).sort(function (a, b) { return a.price - b.price; });
      var used = mine.length ? mine.slice(0, 3) : all;
      return used.length ? { value: median(used.map(function (o) { return o.price; })), basis: mine.length ? 'size' : 'other-sizes', offers: used } : null;
    };
    var isNew = pair.condition === 'New';
    var r = from(isNew ? 'New' : 'Used');
    if (!r && !isNew && (r = from('New'))) {
      r.value *= (s.factors[pair.condition] || 50) / 100;
      r.basis = 'from-new';
    }
    if (!r) return null;
    r.value *= (s.boxFactors[pair.box] || 100) / 100;
    var shops = {};
    r.offers.forEach(function (o) { shops[o.source] = 1; });
    return { value: Math.round(r.value), basis: r.basis, count: r.offers.length, shops: Object.keys(shops) };
  }

  // The number shown for a pair. Your own value always beats the estimate.
  function currentValue(pair) {
    if (pair.manualValue != null) return pair.manualValue;
    return pair.market && pair.market.value != null ? pair.market.value : null;
  }
  // History only stores days when the value changed; it carries forward between.
  function recordValue(pair, day) {
    var v = currentValue(pair);
    var h = pair.history = (pair.history || []).filter(function (x) { return x.d !== day; });
    if (v != null && (!h.length || h[h.length - 1].v !== v)) h.push({ d: day, v: v });
    h.sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    return pair;
  }
  function applyPrices(pair, result, settings, day) {
    var est = estimate(pair, result.offers, settings);
    // Nothing for sale today: keep the last estimate and its date.
    if (est) { est.asOf = result.checkedAt; pair.market = est; }
    else pair.market = Object.assign({}, pair.market);
    pair.market.checkedAt = result.checkedAt;
    if (!pair.image && result.image) pair.image = result.image;
    return recordValue(pair, day);
  }

  // ---------- the whole collection ----------
  function live(pairs) { return pairs.filter(function (p) { return !p.deleted; }); }
  function owned(pairs) { return live(pairs).filter(function (p) { return p.status !== 'sold'; }); }
  function valueOn(pair, day) {
    if (day < pair.addedOn || (pair.status === 'sold' && day >= pair.soldOn)) return null;
    return lastValue(pair, day);
  }
  function lastValue(pair, day) {
    var v = null;
    (pair.history || []).forEach(function (h) { if (h.d <= day) v = h.v; });
    return v;
  }
  function startDay(pairs, today) {
    return live(pairs).reduce(function (m, p) { var h = (p.history || [])[0]; return h && h.d < m ? h.d : m; }, today);
  }
  function series(pairs, from, to) {
    var out = [], list = live(pairs);
    for (var d = from; d <= to; d = addDays(d, 1)) {
      var total = 0, n = 0;
      list.forEach(function (p) { var v = valueOn(p, d); if (v != null) { total += v; n++; } });
      out.push({ d: d, v: total, n: n });
    }
    return out;
  }
  // How much prices moved. Adding or selling a pair is not a gain or loss.
  function movement(pairs, from, to) {
    var start = 0, end = 0;
    live(pairs).forEach(function (p) {
      var h = p.history || [];
      if (!h.length || p.status === 'sold' && p.soldOn <= from) return;
      var a = lastValue(p, from), b = lastValue(p, to);
      if (a == null) a = h[0].v;
      if (b == null) return;
      start += a; end += b;
    });
    return { change: end - start, pct: start ? (end - start) / start * 100 : 0 };
  }
  function summary(pairs) {
    var own = owned(pairs), sold = live(pairs).filter(function (p) { return p.status === 'sold'; });
    var r = { count: own.length, value: 0, noValue: 0, paid: 0, noCost: 0, gain: 0, gainCost: 0, sold: sold.length, soldProfit: 0, soldNoCost: 0 };
    own.forEach(function (p) {
      var v = currentValue(p);
      if (v == null) r.noValue++; else r.value += v;
      if (p.cost == null) r.noCost++; else r.paid += p.cost;
      if (v != null && p.cost != null) { r.gain += v - p.cost; r.gainCost += p.cost; }
    });
    r.gainPct = r.gainCost ? r.gain / r.gainCost * 100 : null;
    sold.forEach(function (p) { if (p.cost == null || p.soldPrice == null) r.soldNoCost++; else r.soldProfit += p.soldPrice - p.cost; });
    return r;
  }

  // ---------- syncing ----------
  // Newest edit wins, but price history and the latest price check are kept
  // from both sides, so an edit on the phone can't erase the nightly update.
  function mergePair(a, b) {
    if (!a) return b;
    if (!b) return a;
    var newer = b.updatedAt > a.updatedAt ? b : a, older = newer === a ? b : a;
    if (newer.deleted) return newer;
    var out = Object.assign({}, newer);
    var days = {};
    (older.history || []).concat(newer.history || []).forEach(function (h) { days[h.d] = h.v; });
    out.history = Object.keys(days).sort().map(function (d) { return { d: d, v: days[d] }; });
    var at = function (p) { return (p.market && p.market.checkedAt) || ''; };
    if (at(older) > at(newer) && older.styleCode === newer.styleCode) {
      out.market = older.market;
      // Same day, two values: trust the most recent price check, unless you set your own.
      var last = (older.history || []).slice(-1)[0];
      if (last && out.manualValue == null) out.history.forEach(function (h) { if (h.d === last.d) h.v = last.v; });
    }
    if (!out.image && older.image) out.image = older.image;
    return out;
  }

  // ---------- spreadsheet export ----------
  function toCsv(pairs) {
    var cols = [['Serial', 'serial'], ['Status', 'status'], ['Brand', 'brand'], ['Name', 'name'], ['Nickname', 'nickname'], ['Colorway', 'colorway'], ['Style code', 'styleCode'],
      ['Size', 'size'], ['Sizing', function (p) { return UNITS[p.unit] || ''; }], ['Condition', 'condition'], ['Box', 'box'], ['Where it is', 'location'], ['Barcode', 'upc'],
      ['Paid', 'cost'], ['Bought on', 'boughtOn'], ['Bought from', 'boughtFrom'], ['Retail price', 'retail'],
      ['Value now', currentValue], ['Value source', function (p) { return p.manualValue != null ? 'My value' : (p.market && p.market.basis) || ''; }],
      ['Gain', function (p) { var v = p.status === 'sold' ? p.soldPrice : currentValue(p); return v != null && p.cost != null ? v - p.cost : ''; }],
      ['Sold on', 'soldOn'], ['Sold for', 'soldPrice'], ['Added on', 'addedOn'], ['Notes', 'notes']];
    var cell = function (v) {
      if (typeof v === 'number') return String(v);
      v = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // stop spreadsheets running it as a formula
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return [cols.map(function (c) { return c[0]; }).join(',')].concat(live(pairs).map(function (p) {
      return cols.map(function (c) { return cell(typeof c[1] === 'function' ? c[1](p) : p[c[1]]); }).join(',');
    })).join('\r\n');
  }

  return { CONDITIONS: CONDITIONS, BOXES: BOXES, UNITS: UNITS, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    dayOf: dayOf, addDays: addDays, daysBetween: daysBetween, nextSerial: nextSerial, serialFromCode: serialFromCode, fixDuplicateSerials: fixDuplicateSerials,
    normalizeUpc: normalizeUpc, brandFrom: brandFrom, parseLabel: parseLabel, estimate: estimate, currentValue: currentValue, recordValue: recordValue,
    applyPrices: applyPrices, live: live, owned: owned, lastValue: lastValue, startDay: startDay, series: series, movement: movement, summary: summary,
    mergePair: mergePair, toCsv: toCsv };
});
