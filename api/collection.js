// Vercel serverless function: /api/collection  (owner only, needs the passcode)
//   GET  -> every pair + settings
//   POST { pairs: [changed ones], settings } -> merges them, returns the merged versions
const P = require('../lib/portfolio.js');
const cloud = require('../lib/cloud.js');

module.exports = async (req, res) => {
  if (!cloud.allowed(req, res)) return;
  try {
    if (req.method === 'POST') {
      const body = req.body || {};
      const incoming = Array.isArray(body.pairs) ? body.pairs.filter((p) => p && typeof p.id === 'string') : [];
      const existing = await cloud.getPairs(incoming.map((p) => p.id));
      const merged = incoming.map((p, i) => P.mergePair(existing[i], p));
      await cloud.savePairs(merged);
      if (body.settings) {
        const cur = await cloud.loadSettings();
        if (!cur || body.settings.updatedAt > cur.updatedAt) await cloud.saveSettings(body.settings);
      }
      res.status(200).json({ pairs: merged });
      return;
    }
    const [pairs, settings] = await Promise.all([cloud.loadPairs(), cloud.loadSettings()]);
    res.status(200).json({ pairs, settings });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
