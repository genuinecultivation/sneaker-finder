// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/portfolio.js');
const core = require('../lib/core.js');

const pair = (o) => Object.assign({ id: 'a', serial: 'SNK-0001', size: '10.5', unit: 'M', condition: 'New', box: 'Original box', status: 'owned', addedOn: '2026-01-01', createdAt: 1, updatedAt: 1, history: [] }, o);
const ask = (price, size, condition = 'New', source = 'Shop') => ({ price, size, condition, source });

test('barcodes: valid UPC/EAN only', () => {
  assert.equal(P.normalizeUpc('036000291452'), '036000291452');
  assert.equal(P.normalizeUpc('0036000291452'), '036000291452');
  assert.equal(P.normalizeUpc('036000291453'), null);
  assert.equal(P.normalizeUpc('hello'), null);
});
test('serials: never reused, read from our QR codes', () => {
  assert.equal(P.nextSerial([]), 'SNK-0001');
  assert.equal(P.nextSerial([pair({ serial: 'SNK-0041', deleted: true })]), 'SNK-0042');
  assert.equal(P.serialFromCode('https://x.app/collection.html#/p/SNK-0007'), 'SNK-0007');
  assert.equal(P.serialFromCode('https://example.com/'), null);
  const a = pair({ id: 'a', createdAt: 1 }), b = pair({ id: 'b', createdAt: 2 });
  assert.deepEqual(P.fixDuplicateSerials([b, a]), [b]);
  assert.equal(a.serial, 'SNK-0001'); assert.equal(b.serial, 'SNK-0002');
});
test('label text', () => {
  const l = P.parseLabel('NIKE DUNK LOW RETRO\nWHITE/BLACK-WHITE\nDD1391-100\nUS 105  UK 9.5 EUR 44.5 CM 28.5\n1 95866 13745 5');
  assert.deepEqual(l, { styleCode: 'DD1391-100', size: '10.5', unit: 'M', name: 'Nike Dunk Low Retro', brand: 'Nike' });
  assert.equal(P.parseLabel('DD1391-100\nUS10.5 UK9.5').size, '10.5');
  assert.equal(P.parseLabel('us 10 5 UK 9.5').size, '10.5');
  assert.equal(P.parseLabel('ADIDAS SAMBA OG\nB75806\nUS 9').styleCode, 'B75806');
  assert.equal(P.parseLabel('WMNS AIR JORDAN 1\nDB4612 105\nUS 8 W').unit, 'W');
  assert.equal(P.parseLabel('ASICS GEL-KAYANO 14\n1201A019-108\nUS 11').styleCode, '1201A019-108');
  assert.deepEqual(P.parseLabel('blurry nonsense'), {});
});
test('real Nike labels: bare US size is checked against UK/EUR/CM', () => {
  const l = P.parseLabel('NIKE DUNK LOW PRM DLS SB QS\nUK_12\ncm_31\n13\nBR_46\nEUR_47.5\n789841 332');
  assert.deepEqual(l, { styleCode: '789841-332', size: '13', unit: 'M', name: 'Nike Dunk Low PRM DLS SB QS', brand: 'Nike' });
  const j = P.parseLabel('AIR JORDAN 1\nRETRO HIGH OG\nUSA EURO UK Cm\n555088 041\n13 475 12 310');
  assert.equal(j.size, '13'); assert.equal(j.styleCode, '555088-041'); assert.equal(j.name, 'Air Jordan 1 Retro High OG');
  // Size printed under a sticker, style code still readable
  const s = P.parseLabel('WWW.NIKE.COM\nNIKE DUNK HI PREMIUM\n12\n47.5\n31\n306799 011');
  assert.equal(s.styleCode, '306799-011'); assert.equal(s.size, '13'); assert.equal(s.name, 'Nike Dunk Hi Premium');
  assert.equal(P.parseLabel('304292\n741').styleCode, '304292-741');
  assert.equal(P.parseLabel('WMNS NIKE DUNK\n8.5\nUK 6\nEUR 40').unit, 'W');
  assert.equal(P.parseLabel('NIKE\n31').size, undefined);
});
test('estimate: best evidence first', () => {
  const offers = [ask(200, '10.5'), ask(220, '10.5'), ask(900, '10.5'), ask(1000, '10.5'), ask(150, '9')];
  assert.equal(P.estimate(pair(), offers).value, 220);
  assert.equal(P.estimate(pair({ size: '12' }), offers).basis, 'other-sizes');
  const used = pair({ condition: 'Used - good', box: 'No box' });
  assert.equal(P.estimate(used, offers).value, 99); // 220 x 50% x 90%
  assert.equal(P.estimate(used, offers.concat(ask(120, '10.5', 'Used'))).value, 108);
  assert.equal(P.estimate(pair(), []), null);
});
test("estimate: women's and kids' sizes don't mix with men's", () => {
  assert.equal(P.estimate(pair(), [ask(90, '10.5W')]).basis, 'other-sizes');
  assert.equal(P.estimate(pair({ unit: 'W' }), [ask(90, '10.5W')]).basis, 'size');
  assert.equal(P.estimate(pair({ size: '6' }), [ask(90, '6Y')]).basis, 'other-sizes');
});
test('no offers today keeps the last value; own value wins', () => {
  const p = pair();
  P.applyPrices(p, { offers: [ask(200, '10.5')], checkedAt: '2026-01-01T00:00:00Z' }, null, '2026-01-01');
  P.applyPrices(p, { offers: [], checkedAt: '2026-01-02T00:00:00Z' }, null, '2026-01-02');
  assert.equal(P.currentValue(p), 200);
  assert.equal(p.market.asOf, '2026-01-01T00:00:00Z');
  assert.deepEqual(p.history, [{ d: '2026-01-01', v: 200 }]);
  p.manualValue = 300; P.recordValue(p, '2026-01-03');
  assert.equal(P.currentValue(p), 300);
});
test('adding or selling a pair changes the total but is not a gain', () => {
  const a = pair({ history: [{ d: '2026-01-01', v: 100 }, { d: '2026-01-05', v: 130 }] });
  const b = pair({ id: 'b', addedOn: '2026-01-03', history: [{ d: '2026-01-03', v: 500 }], status: 'sold', soldOn: '2026-01-06' });
  assert.deepEqual(P.series([a, b], '2026-01-01', '2026-01-06').map((x) => x.v), [100, 100, 600, 600, 630, 130]);
  assert.equal(P.movement([a, b], '2026-01-01', '2026-01-06').change, 30);
});
test('summary leaves unknown costs and values out of the gain', () => {
  const s = P.summary([pair({ cost: 100, manualValue: 150 }), pair({ manualValue: 80 }), pair({ cost: 60 }), pair({ status: 'sold', cost: 50, soldPrice: 90 })]);
  assert.equal(s.value, 230); assert.equal(s.gain, 50); assert.equal(s.gainPct, 50);
  assert.equal(s.noValue, 1); assert.equal(s.noCost, 1); assert.equal(s.soldProfit, 40);
});
test('merge: newest edit wins, price history is never lost', () => {
  const server = pair({ location: 'old', market: { value: 210, checkedAt: '2026-01-02' }, history: [{ d: '2026-01-01', v: 200 }, { d: '2026-01-02', v: 210 }] });
  const phone = pair({ location: 'closet', updatedAt: 5, market: { value: 200, checkedAt: '2026-01-01' }, history: [{ d: '2026-01-01', v: 200 }] });
  [P.mergePair(server, phone), P.mergePair(phone, server)].forEach((m) => {
    assert.equal(m.location, 'closet'); assert.equal(m.market.value, 210); assert.equal(m.history.length, 2);
  });
});
test('csv is safe and quoted', () => {
  const csv = P.toCsv([pair({ name: 'Dunk "Panda", Low', notes: '=1+1', cost: 100, manualValue: 80 })]);
  assert.match(csv, /"Dunk ""Panda"", Low"/); assert.match(csv, /'=1\+1/); assert.match(csv, /,-20,/);
});

const shop = (products, details) => async (u) => {
  const body = u.includes('suggest.json') ? { resources: { results: { products } } } : details[u.match(/products\/(.+)\.js/)[1]];
  return { ok: true, headers: { get: () => 'application/json' }, json: async () => body };
};
const variants = (sku) => ({ options: ['Size'], variants: [{ id: 1, available: true, options: ['10.5'], title: '10.5', price: 21000, sku }] });
test('price check keeps only the exact style code', async () => {
  const r = await core.priceCheck('DD1391-100', { stores: [{ id: 's', name: 'S', domain: 's.com', condition: 'New' }],
    fetch: shop([{ id: 1, title: 'Dunk Low Panda', handle: 'a' }, { id: 2, title: 'Dunk Low Grey', handle: 'b' }, { id: 3, title: 'Dunk laces', handle: 'c' }],
      { a: variants('DD1391 100-10.5'), b: variants('DD1391-103') }) });
  assert.equal(r.offers.length, 1); assert.equal(r.offers[0].price, 210); assert.equal(r.name, 'Dunk Low Panda');
  assert.ok(!core.hasCode('XDD1391-1009', 'DD1391-100'));
});
test('finder search still matches by title', async () => {
  const r = await core.search('dunk low panda', { stores: [{ id: 's', name: 'S', domain: 's.com', condition: 'New' }],
    fetch: shop([{ id: 1, title: 'Dunk Low Panda', handle: 'a' }], { a: variants('x') }) });
  assert.equal(r.listings.length, 1);
});
