// Vercel serverless function: /api/refresh, run once a day by vercel.json.
// Updates values even when nobody opens the page, so the chart has no gaps.
// It checks the shoes that have waited longest and stops when time runs out;
// the rest go first the next day. Returns only counts, never your data.
const core = require('../lib/core.js');
const P = require('../lib/portfolio.js');
const cloud = require('../lib/cloud.js');

const TIME_BUDGET_MS = 40000;
const MIN_AGE_MS = 20 * 3600e3;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.CRON_SECRET && req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) {
    res.status(401).json({ error: 'Not allowed.' });
    return;
  }
  if (!cloud.configured()) { res.status(200).json({ skipped: 'Cloud sync is not set up.' }); return; }
  try {
    const started = Date.now();
    const [pairs, saved] = await Promise.all([cloud.loadPairs(), cloud.loadSettings()]);
    const groups = {};
    P.owned(pairs).filter((p) => p.styleCode).forEach((p) => { (groups[p.styleCode] = groups[p.styleCode] || []).push(p); });
    const age = (list) => Math.min(...list.map((p) => Date.parse((p.market && p.market.checkedAt) || 0) || 0));
    const due = Object.keys(groups).filter((c) => started - age(groups[c]) > MIN_AGE_MS).sort((a, b) => age(groups[a]) - age(groups[b]));
    let checked = 0;
    for (const code of due) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const result = await core.priceCheck(code, { fetch });
      if (result.shopsFailed === result.shopsTotal) break; // our side is offline; try tomorrow
      // Re-read just before saving, in case a phone changed these pairs meanwhile.
      const fresh = (await cloud.getPairs(groups[code].map((p) => p.id))).filter((p) => p && !p.deleted && p.status !== 'sold');
      fresh.forEach((p) => P.applyPrices(p, result, saved || P.DEFAULT_SETTINGS, new Date().toISOString().slice(0, 10)));
      await cloud.savePairs(fresh);
      checked++;
    }
    res.status(200).json({ checked, waiting: due.length - checked });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
