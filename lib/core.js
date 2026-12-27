/*
  Sneaker Finder — search engine.
  Runs on the server (Vercel function in /api/search.js). The page also loads
  it, but only for the "search this site" links at the bottom.
  You should not need to edit this file; shops live in lib/stores.js.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stores.js'));
  else root.SneakerCore = factory(root.SneakerStores);
})(typeof self !== 'undefined' ? self : this, function (STORES) {
  'use strict';

  var USER_AGENT = 'SneakerFinder/1.0 (personal shoe search; one request per user search)';
  var TIMEOUT_MS = 8000;
  var MAX_PRODUCTS_PER_STORE = 6;

  // Words that don't have to appear in a listing title to count as a match.
  var OPTIONAL_WORDS = new Set(['nike', 'adidas', 'jordan', 'air', 'the', 'a', 'x', 'and', 'of', 'shoe', 'shoes',
    'sneaker', 'sneakers', 'men', 'mens', 'women', 'womens', 'pro', 'prm', 'premium', 'qs', 'retro', 'og', 'sb',
    'new', 'size', 'sz']);

  // ---------- text helpers ----------
  function normalize(s) {
    return String(s || '').toLowerCase()
      .replace(/[\u2018\u2019\u201c\u201d'"`]/g, '')
      .replace(/[^a-z0-9.]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function stem(w) { return (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) ? w.slice(0, -1) : w; }
  function tokens(s) { return normalize(s).split(' ').filter(Boolean).map(stem); }

  function matcher(query) {
    var all = tokens(query);
    var required = all.filter(function (t) { return !OPTIONAL_WORDS.has(t); });
    if (!required.length) required = all;
    return function score(title) {
      var have = new Set(tokens(title));
      var hit = required.filter(function (t) { return have.has(t); }).length;
      return required.length ? hit / required.length : 0;
    };
  }
  // A listing counts as an exact match if every important word is in its title,
  // and as a "close match" if at least ~70% are (e.g. Dunk Low vs Dunk High).
  var CLOSE_THRESHOLD = 0.7;

  function guessCondition(text, fallback) {
    var t = ' ' + normalize(text) + ' ';
    if (/ (used|pre owned|preowned|worn|vnds|nds|no box|replacement box|missing box|beater|beaters) /.test(t)) return 'Used';
    if (/ (nib|ds|deadstock|brand new|new with box|new in box|bnib) /.test(t)) return 'New';
    return fallback || 'New';
  }

  function sizeFromTitle(title) {
    var m = String(title).match(/\b(?:size|sz|us|mens|men's|m)\s*:?\s*(\d{1,2}(?:\.5)?)\b/i) ||
            String(title).match(/\b(\d{1,2}(?:\.5)?)\s*(?:us|m|mens|men's)\b/i);
    if (!m) return null;
    var n = parseFloat(m[1]);
    return (n >= 3 && n <= 18) ? String(n) : null;
  }

  function withTimeout(fetchFn, url, opts) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    return fetchFn(url, o).finally(function () { if (timer) clearTimeout(timer); });
  }

  async function getJSON(fetchFn, url, opts) {
    var o = Object.assign({ headers: {} }, opts || {});
    o.headers = Object.assign({ 'User-Agent': USER_AGENT, 'Accept': 'application/json' }, o.headers);
    var r = await withTimeout(fetchFn, url, o);
    if (!r.ok) {
      var err = new Error('HTTP ' + r.status);
      err.status = r.status;
      throw err;
    }
    var ct = (r.headers && r.headers.get && r.headers.get('content-type')) || '';
    if (ct && ct.indexOf('json') === -1 && ct.indexOf('javascript') === -1) throw new Error('Not a data response (the site may be blocking automated requests)');
    return r.json();
  }

  // ---------- Shopify shops ----------
  // wantCode (optional): only return products whose text or SKU carries this
  // style code. Used for pricing, where a similar-looking shoe is not good enough.
  async function searchShop(store, query, fetchFn, wantCode) {
    var base = 'https://' + store.domain;
    var url = base + '/search/suggest.json?q=' + encodeURIComponent(query) +
      '&resources%5Btype%5D=product&resources%5Blimit%5D=10&resources%5Boptions%5D%5Bunavailable_products%5D=hide';
    var data = await getJSON(fetchFn, url);
    var products = (((data || {}).resources || {}).results || {}).products || [];
    var score = matcher(query);
    var picked;
    if (wantCode) {
      var inStock = products.filter(function (p) { return p.available !== false && !NOT_SHOES.test(p.title); });
      var sure = inStock.filter(function (p) { return hasCode([p.title, p.handle, p.url, p.body, (p.tags || []).join(' ')].join(' '), wantCode); });
      // Otherwise the code may only be in the SKU, so open the top few to check.
      picked = (sure.length ? sure.slice(0, MAX_PRODUCTS_PER_STORE) : inStock.slice(0, 3)).map(function (p) { return { p: p, s: 1 }; });
    } else {
      picked = products
        .map(function (p) { return { p: p, s: score(p.title) }; })
        .filter(function (x) { return x.s >= CLOSE_THRESHOLD && x.p.available !== false; })
        .sort(function (a, b) { return b.s - a.s; })
        .slice(0, MAX_PRODUCTS_PER_STORE);
    }

    var out = await Promise.all(picked.map(async function (x) {
      var p = x.p;
      var handle = p.handle || String(p.url || '').split('/products/')[1].split('?')[0];
      var link = base + '/products/' + handle;
      var cond = guessCondition(p.title + ' ' + (p.tags || []).join(' '), store.condition);
      var sizes = [];
      var extraText = (p.body || '') + ' ' + (p.tags || []).join(' ');
      try {
        var full = await getJSON(fetchFn, base + '/products/' + handle + '.js');
        var sizeIdx = 0;
        (full.options || []).forEach(function (o, i) {
          var name = typeof o === 'string' ? o : o.name;
          if (/size/i.test(name || '')) sizeIdx = i;
        });
        extraText += ' ' + (full.description || '') + ' ' + (full.variants || []).map(function (v) { return v.sku || ''; }).join(' ');
        (full.variants || []).forEach(function (v) {
          if (!v.available) return;
          var opt = v.options ? v.options[sizeIdx] : v.title;
          sizes.push({
            size: cleanSize(opt || v.title),
            price: v.price / 100,
            condition: guessCondition(v.title || '', cond),
            url: link + '?variant=' + v.id
          });
        });
      } catch (e) { /* fall back to the summary price below */ }

      if (wantCode && !hasCode([p.title, handle, extraText].join(' '), wantCode)) return null;

      var minPrice = sizes.length ? Math.min.apply(null, sizes.map(function (s) { return s.price; })) : parseFloat(p.price);
      return {
        id: store.id + ':' + p.id,
        source: store.name,
        sourceId: store.id,
        sourceKind: store.kind,
        title: p.title,
        styleCode: styleCodeFrom(p.title) || styleCodeFrom(extraText),
        year: yearFrom(p.title),
        url: link,
        image: p.image || (p.featured_image && p.featured_image.url) || null,
        price: minPrice,
        currency: 'USD',
        sizes: sizes.length ? sizes : [{ size: sizeFromTitle(p.title) || '', price: minPrice, condition: cond, url: link }],
        condition: sizes.length ? (sizes.some(function (s) { return s.condition === 'New'; }) ? 'New' : 'Used') : cond,
        location: store.city,
        nyc: !!store.nyc,
        inPerson: !!store.inPerson,
        closeMatch: x.s < 1
      };
    }));
    return out.filter(Boolean);
  }

  var NOT_SHOES = /\b(laces|insoles?|box only|empty box|shoe trees?|hoodie|t-?shirt|tee|socks?|keychain)\b/i;

  // Is this exact style code in the text? Ignores spaces and dashes inside the
  // code, but won't match it inside a longer number.
  function hasCode(text, code) {
    var parts = String(code || '').toUpperCase().match(/[A-Z0-9]+/g);
    if (!parts || parts.join('').length < 5) return false;
    return new RegExp('(^|[^A-Z0-9])' + parts.join('[\\s\\-_./|]*') + '($|[^A-Z0-9])')
      .test(String(text || '').replace(/<[^>]+>/g, ' ').toUpperCase());
  }

  // Asking prices for one exact shoe (by style code) across the shops, for the
  // collection tracker. eBay is left out on purpose: its API license doesn't
  // clearly allow keeping its prices or building valuations from them.
  async function priceCheck(code, opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || fetch;
    var failed = [];
    var lists = await Promise.all((opts.stores || STORES).map(function (st) {
      return searchShop(st, code, fetchFn, code).catch(function () { failed.push(st.name); return []; });
    }));
    var listings = [].concat.apply([], lists);
    var offers = [];
    listings.forEach(function (l) {
      l.sizes.forEach(function (s) {
        if (s.price > 0) offers.push({ size: s.size, price: s.price, condition: s.condition || l.condition, source: l.source, url: s.url || l.url });
      });
    });
    var names = listings.map(function (l) { return l.title; }).sort(function (a, b) { return a.length - b.length; });
    var pic = listings.filter(function (l) { return l.image; })[0];
    return { code: code, name: names[0] || null, image: pic ? pic.image : null, offers: offers,
      shopsFailed: failed.length, shopsTotal: lists.length, checkedAt: new Date().toISOString() };
  }

  // Nike/Jordan style codes look like 748751-177, DD1391-100, HQ6998 600.
  function styleCodeFrom(text) {
    var t = String(text || '').replace(/<[^>]+>/g, ' ');
    var m = t.match(/\b([A-Z]{0,3}\d{4,6})[\s\-|]+(\d{3})\b/i);
    if (!m) return null;
    if (/^(19|20)\d\d$/.test(m[1])) return null; // a year followed by a number, not a code
    return (m[1] + '-' + m[2]).toUpperCase();
  }
  function yearFrom(title) {
    var m = String(title || '').match(/\b(19[89]\d|20[0-3]\d)\b/);
    return m ? m[1] : null;
  }

  // ---------- group listings of the same shoe across stores ----------
  var NOISE_WORDS = new Set(['nike', 'adidas', 'the', 'a', 'x', 'and', 'of', 'shoe', 'shoes', 'sneaker', 'sneakers',
    'men', 'mens', 'women', 'womens', 'wmn', 'wmns', 'pro', 'prm', 'premium', 'qs', 'og', 'sb', 'dl', 'dls', 'sp', 'retro',
    'new', 'used', 'pre', 'owned', 'preowned', 'worn', 'ds', 'vnd', 'vnds', 'nds', 'nib', 'bnib', 'deadstock', 'brand',
    'box', 'no', 'with', 'without', 'size', 'sz', 'us', 'm', 'w', 'authentic', 'rare', 'free', 'shipping', 'ship', 'fast',
    'condition', 'excellent', 'great', 'good', 'mint', 'pair', 'only', 'original', 'lot', 'skate', 'skateboarding', 'in', 'for']);
  function modelWords(title) {
    var code = styleCodeFrom(title);
    var t = String(title || '');
    if (code) t = t.replace(/\b[A-Z]{0,3}\d{4,6}[\s\-|]+\d{3}\b/i, ' ');
    return tokens(t).filter(function (w) {
      return !NOISE_WORDS.has(w) && !/^\d{1,2}(\.5)?$/.test(w) && !/^(19|20)\d\d$/.test(w) && w.length > 0;
    }).sort();
  }
  function isSubset(a, b) { var B = new Set(b); return a.every(function (w) { return B.has(w); }); }

  function groupShoes(listings) {
    var groups = [];
    var byCode = {};
    var byKeyYear = {};
    function newGroup(l, key) {
      var g = { id: 'g' + groups.length, styleCode: l.styleCode || null, year: l.year || null, key: key, words: l._words, listings: [] };
      groups.push(g); return g;
    }
    function add(g, l) {
      g.listings.push(l);
      if (!g.year && l.year) g.year = l.year;
      if (!g.styleCode && l.styleCode) g.styleCode = l.styleCode;
      if (g.styleCode) byCode[g.styleCode] = g;
      if (g.year) byKeyYear[g.key + '|' + g.year] = byKeyYear[g.key + '|' + g.year] || g;
    }
    listings.forEach(function (l) { l._words = modelWords(l.title); l._key = l._words.join(' '); });
    // 1. Same style code = same shoe.
    listings.filter(function (l) { return l.styleCode; }).forEach(function (l) {
      var g = byCode[l.styleCode];
      if (!g) { g = newGroup(l, l._key); }
      add(g, l);
    });
    // 2. No code: same model words + same year as a group that has one.
    var rest = [];
    listings.filter(function (l) { return !l.styleCode; }).forEach(function (l) {
      var g = l.year && (byKeyYear[l._key + '|' + l.year] ||
        groups.filter(function (x) { return x.key === l._key && x.year === l.year; })[0]);
      if (g) add(g, l); else rest.push(l);
    });
    // 3. Still unmatched, with a year: own group by name + year.
    var rest2 = [];
    rest.forEach(function (l) {
      if (!l.year) { rest2.push(l); return; }
      var g = byKeyYear[l._key + '|' + l.year];
      if (!g) { g = newGroup(l, l._key); }
      add(g, l);
    });
    // 4. A coded group with no year + a no-code group with a year and the same name:
    //    merge only when that pairing is the only possible one.
    var keys = {};
    groups.forEach(function (g) { keys[g.key] = 1; });
    Object.keys(keys).forEach(function (k) {
      var codedNoYear = groups.filter(function (g) { return g.key === k && g.styleCode && !g.year && !g.merged; });
      var yearNoCode = groups.filter(function (g) { return g.key === k && !g.styleCode && g.year && !g.merged; });
      if (codedNoYear.length === 1 && yearNoCode.length === 1) {
        var into = codedNoYear[0], from = yearNoCode[0];
        from.listings.forEach(function (l) { add(into, l); });
        from.merged = true;
      }
    });
    groups = groups.filter(function (g) { return !g.merged; });
    // 5. Messy titles (often eBay): join the one group whose name fits inside the title (or the other way round).
    rest2.forEach(function (l) {
      var cands = groups.filter(function (g) {
        return g.words.length >= 2 && (isSubset(g.words, l._words) || isSubset(l._words, g.words)) && (!l.year || !g.year || l.year === g.year);
      });
      // prefer the most specific name; give up if two equally specific shoes fit
      cands.sort(function (a, b) { return b.words.length - a.words.length; });
      if (cands.length === 1 || (cands.length > 1 && cands[0].words.length > cands[1].words.length)) { add(cands[0], l); return; }
      var g = groups.filter(function (x) { return x.key === l._key && !x.styleCode && !x.year; })[0] || newGroup(l, l._key);
      add(g, l);
    });

    return groups.map(function (g) {
      var ls = g.listings;
      // Name: prefer a shop title (cleaner than eBay), with the style code stripped.
      // Pick the plainest shop title (shortest, without codes or shouty caps).
      var clean = function (t) {
        return String(t).replace(/\b[A-Z]{0,3}\d{4,6}[\s\-|]+\d{3}\b/i, '')
          .replace(/\b(?:size|sz|us|mens?|men's)\s*:?\s*\d{1,2}(?:\.5)?\b/gi, '')
          .replace(/\b(?:vnds|nds|ds|nib|bnib|deadstock|pre-?owned|used|brand new|new with box|new in box)\b/gi, '')
          .replace(/\s+/g, ' ').trim();
      };
      var pool = ls.filter(function (l) { return l.sourceKind !== 'marketplace'; });
      if (!pool.length) pool = ls;
      var name = pool.map(function (l) { return clean(l.title); })
        .sort(function (x, y) { return (x === x.toUpperCase()) - (y === y.toUpperCase()) || x.length - y.length; })[0];
      if (g.year && name.indexOf(g.year) === -1) name += ' (' + g.year + ')';
      var withImg = ls.filter(function (l) { return l.image && l.sourceKind !== 'marketplace'; })[0] || ls.filter(function (l) { return l.image; })[0];
      ls.forEach(function (l) { delete l._words; delete l._key; });
      return {
        id: g.styleCode || g.id,
        name: name,
        styleCode: g.styleCode,
        year: g.year,
        image: withImg ? withImg.image : null,
        closeMatch: ls.every(function (l) { return l.closeMatch; }),
        // No style code or year anywhere: we can't tell which release this is.
        unclear: !g.styleCode && !g.year,
        listings: ls
      };
    });
  }

  function cleanSize(s) {
    s = String(s || '').trim();
    var num = function (x) { return String(parseFloat(x)); };
    // "10 Men / 11.5 Women" -> "10" (men's size is the default shown)
    var m = s.match(/(\d{1,2}(?:\.5)?)\s*(?:m|men|mens|men's)\b/i);
    if (m) return num(m[1]);
    m = s.match(/(\d{1,2}(?:\.5)?)\s*(?:w|women|womens|women's|wmns)\b/i);
    if (m) return num(m[1]) + 'W';
    m = s.match(/(\d{1,2}(?:\.5)?)\s*(?:y|c|gs|youth|kids)\b/i);
    if (m) return num(m[1]) + 'Y';
    m = s.match(/(\d{1,2}(?:\.5)?)/);
    return m ? num(m[1]) : s;
  }

  // ---------- eBay (official Browse API) ----------
  var ebayToken = null; // cached between searches while the server stays warm

  async function getEbayToken(fetchFn, env) {
    if (ebayToken && ebayToken.expires > Date.now() + 60000) return ebayToken.value;
    var basic = typeof Buffer !== 'undefined'
      ? Buffer.from(env.EBAY_CLIENT_ID + ':' + env.EBAY_CLIENT_SECRET).toString('base64')
      : btoa(env.EBAY_CLIENT_ID + ':' + env.EBAY_CLIENT_SECRET);
    var r = await withTimeout(fetchFn, 'https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Authorization': 'Basic ' + basic },
      body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope')
    });
    if (!r.ok) throw new Error('eBay sign-in failed (HTTP ' + r.status + '). Check EBAY_CLIENT_ID / EBAY_CLIENT_SECRET in Vercel.');
    var j = await r.json();
    ebayToken = { value: j.access_token, expires: Date.now() + (j.expires_in || 7200) * 1000 };
    return ebayToken.value;
  }

  async function searchEbay(query, fetchFn, env) {
    var token = await getEbayToken(fetchFn, env);
    var zip = env.NYC_ZIP || '10001';
    var headers = {
      'Authorization': 'Bearer ' + token,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
      'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country%3DUS%2Czip%3D' + zip +
        (env.EBAY_CAMPAIGN_ID ? ',affiliateCampaignId=' + env.EBAY_CAMPAIGN_ID : '')
    };
    var base = 'https://api.ebay.com/buy/browse/v1/item_summary/search?category_ids=11450&q=' + encodeURIComponent(query);
    var calls = [
      getJSON(fetchFn, base + '&limit=100', { headers: headers }).then(function (j) { return { j: j, local: false }; }),
      // Same search, only sellers offering local pickup within 50 miles of NYC
      getJSON(fetchFn, base + '&limit=50&filter=' + encodeURIComponent(
        'deliveryOptions:{SELLER_ARRANGED_LOCAL_PICKUP},pickupCountry:US,pickupPostalCode:' + zip +
        ',pickupRadius:50,pickupRadiusUnit:mi'), { headers: headers })
        .then(function (j) { return { j: j, local: true }; }, function () { return { j: {}, local: true }; })
    ];
    var res = await Promise.all(calls);
    var score = matcher(query);
    var byId = {};
    res.forEach(function (r) {
      (r.j.itemSummaries || []).forEach(function (it) {
        var s = score(it.title);
        if (s < CLOSE_THRESHOLD) return;
        var price = it.price ? parseFloat(it.price.value) : NaN;
        if (!(price > 0)) return;
        var loc = it.itemLocation || {};
        var where = [loc.city, loc.stateOrProvince, loc.postalCode].filter(Boolean).join(', ') || (loc.country || 'US');
        var existing = byId[it.itemId];
        if (existing) { if (r.local) { existing.nyc = true; existing.inPerson = true; existing.location = 'Local pickup near NYC · ' + where; } return; }
        var condText = it.condition || '';
        var cond = /pre-owned|used/i.test(condText) ? 'Used' : (/new/i.test(condText) ? 'New' : guessCondition(it.title, 'Used'));
        var size = sizeFromTitle(it.title) || '';
        var ship = (it.shippingOptions || [])[0];
        var url = it.itemAffiliateWebUrl || it.itemWebUrl;
        byId[it.itemId] = {
          id: 'ebay:' + it.itemId,
          source: 'eBay',
          sourceId: 'ebay',
          sourceKind: 'marketplace',
          title: it.title,
          styleCode: styleCodeFrom(it.title),
          year: yearFrom(it.title),
          url: url,
          image: (it.image && it.image.imageUrl) || null,
          price: price,
          currency: (it.price && it.price.currency) || 'USD',
          shipping: ship && ship.shippingCost ? parseFloat(ship.shippingCost.value) : null,
          sizes: [{ size: size, price: price, condition: cond, url: url }],
          condition: cond,
          conditionDetail: condText,
          auction: (it.buyingOptions || []).indexOf('FIXED_PRICE') === -1,
          location: r.local ? 'Local pickup near NYC · ' + where : where,
          nyc: r.local,
          inPerson: r.local,
          closeMatch: s < 1
        };
      });
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  // ---------- main ----------
  async function search(query, opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || fetch;
    var env = opts.env || {};
    var stores = opts.stores || STORES;
    var sources = [];
    var jobs = stores.map(function (st) {
      return searchShop(st, query, fetchFn).then(function (list) {
        sources.push({ id: st.id, name: st.name, status: 'ok', count: list.length, city: st.city });
        return list;
      }, function (e) {
        sources.push({ id: st.id, name: st.name, status: 'error', count: 0, city: st.city, message: e.message });
        return [];
      });
    });
    if (env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) {
      jobs.push(searchEbay(query, fetchFn, env).then(function (list) {
        sources.push({ id: 'ebay', name: 'eBay', status: 'ok', count: list.length });
        return list;
      }, function (e) {
        sources.push({ id: 'ebay', name: 'eBay', status: 'error', count: 0, message: e.message });
        return [];
      }));
    } else {
      sources.push({ id: 'ebay', name: 'eBay', status: 'not_configured', count: 0,
        message: 'Add your free eBay developer keys in Vercel to turn this on (see README).' });
    }
    var lists = await Promise.all(jobs);
    var listings = [].concat.apply([], lists);
    return { query: query, searchedAt: new Date().toISOString(), listings: listings, sources: sources };
  }

  // ---------- "search this site" links for places we can't search automatically ----------
  var SEARCH_LINKS = [
    { name: 'eBay', type: 'New & used marketplace', url: 'https://www.ebay.com/sch/i.html?_nkw={q}' },
    { name: 'eBay — local pickup near NYC', type: 'Used, in person', url: 'https://www.ebay.com/sch/i.html?_nkw={q}&LH_PrefLoc=99&_stpos=10001&_sadis=50&LH_LPickup=1' },
    { name: 'GOAT', type: 'New & used, authenticated', url: 'https://www.goat.com/search?query={q}' },
    { name: 'Flight Club', type: 'Consignment · NYC store (Broadway)', url: 'https://www.flightclub.com/catalogsearch/result?q={q}' },
    { name: 'Stadium Goods', type: 'Consignment · full catalog', url: 'https://www.stadiumgoods.com/search?q={q}' },
    { name: 'Grailed', type: 'Used marketplace', url: 'https://www.grailed.com/shop?query={q}' },
    { name: 'Mercari', type: 'Used marketplace', url: 'https://www.mercari.com/search/?keyword={q}' },
    { name: 'Poshmark', type: 'Used marketplace', url: 'https://poshmark.com/search?query={q}&type=listings' },
    { name: 'Depop', type: 'Used marketplace', url: 'https://www.depop.com/search/?q={q}' },
    { name: 'Facebook Marketplace (NYC)', type: 'Used, in person', url: 'https://www.facebook.com/marketplace/nyc/search?query={q}' },
    { name: 'OfferUp', type: 'Used, in person', url: 'https://offerup.com/search?q={q}' },
    { name: 'Craigslist NYC', type: 'Used, in person', url: 'https://newyork.craigslist.org/search/sss?query={q}' },
    { name: 'StockX', type: 'New (deadstock) marketplace', url: 'https://stockx.com/search?s={q}' },
    { name: 'Google Shopping', type: 'Everything else', url: 'https://www.google.com/search?tbm=shop&q={q}' }
  ];
  function searchLinks(query) {
    var q = encodeURIComponent(query);
    return SEARCH_LINKS.map(function (l) { return { name: l.name, type: l.type, url: l.url.replace('{q}', q) }; });
  }

  return { search: search, priceCheck: priceCheck, hasCode: hasCode, styleCodeFrom: styleCodeFrom, sizeFromTitle: sizeFromTitle, getJSON: getJSON, searchLinks: searchLinks, groupShoes: groupShoes, stores: STORES, _test: { styleCodeFrom: styleCodeFrom, modelWords: modelWords, matcher: matcher, guessCondition: guessCondition, sizeFromTitle: sizeFromTitle, cleanSize: cleanSize } };
});
