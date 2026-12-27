// Vercel serverless function: /api/price?code=DD1391-100
// What the shops in lib/stores.js are asking for that exact shoe right now.
const core = require('../lib/core.js');

module.exports = async (req, res) => {
  const code = String((req.query && req.query.code) || '').trim().slice(0, 30);
  if (code.replace(/[^a-z0-9]/gi, '').length < 5 || !/\d/.test(code)) {
    res.status(400).json({ error: 'That does not look like a style code.' });
    return;
  }
  try {
    const data = await core.priceCheck(code, { fetch });
    // Reuse the same answer for 6 hours, unless every shop failed.
    if (data.shopsFailed < data.shopsTotal) res.setHeader('Cache-Control', 'public, s-maxage=21600');
    res.status(200).json(data);
  } catch (e) {
    res.status(500).json({ error: 'Price check failed: ' + e.message });
  }
};
