// Vercel serverless function: /api/search?q=shoe name
// Secrets (eBay keys) are read from Vercel Environment Variables, never from the page.
const core = require('../lib/core.js');

module.exports = async (req, res) => {
  const q = String((req.query && req.query.q) || '').trim().slice(0, 120);
  if (q.length < 3) {
    res.status(400).json({ error: 'Type at least 3 characters.' });
    return;
  }
  try {
    const data = await core.search(q, { fetch: fetch, env: process.env });
    // Vercel keeps the same answer for 10 minutes, so repeat searches
    // don't send extra traffic to the shops.
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    res.status(200).json(data);
  } catch (e) {
    res.status(500).json({ error: 'Search failed: ' + e.message });
  }
};
