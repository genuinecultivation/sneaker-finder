// Vercel serverless function: /api/lookup?upc=195866137455
// Asks the free UPCitemdb barcode database which shoe a box barcode belongs to.
// The free plan needs no key and allows about 100 lookups a day.
const core = require('../lib/core.js');
const P = require('../lib/portfolio.js');

module.exports = async (req, res) => {
  const upc = P.normalizeUpc(req.query && req.query.upc);
  if (!upc) {
    res.status(400).json({ error: 'Not a valid barcode number.' });
    return;
  }
  try {
    const j = await core.getJSON(fetch, 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + upc);
    const it = (j.items || [])[0];
    res.setHeader('Cache-Control', 'public, s-maxage=86400');
    if (!it) { res.status(200).json({ found: false }); return; }
    const text = [it.title, it.model, it.description].join(' ');
    const label = P.parseLabel(text);
    const size = String(it.size || '').match(/\d{1,2}(\.5)?/);
    res.status(200).json({
      found: true,
      name: it.title || '',
      brand: P.brandFrom(it.title) || it.brand || '',
      styleCode: core.styleCodeFrom(text) || label.styleCode || '',
      colorway: it.color || '',
      size: (size && size[0]) || core.sizeFromTitle(it.title || '') || '',
      image: (it.images || []).filter((u) => /^https:/.test(u))[0] || ''
    });
  } catch (e) {
    const busy = e.status === 429;
    res.status(busy ? 429 : 502).json({ error: busy ? 'Today\'s free barcode lookups are used up.' : 'Barcode database could not be reached.' });
  }
};
