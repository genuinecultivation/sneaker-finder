// Vercel serverless function: /api/photo  (owner only, needs the passcode)
//   GET ?id=  -> { data }      POST { id, data } -> saves it (data: null removes it)
const cloud = require('../lib/cloud.js');

module.exports = async (req, res) => {
  if (!cloud.allowed(req, res)) return;
  try {
    if (req.method === 'POST') {
      const { id, data } = req.body || {};
      if (typeof id !== 'string' || (data && !/^data:image\/(jpeg|png|webp);base64,/.test(data))) {
        res.status(400).json({ error: 'Not a photo.' });
        return;
      }
      await cloud.savePhoto(id, data);
      res.status(200).json({ ok: true });
      return;
    }
    res.status(200).json({ data: await cloud.loadPhoto(String((req.query || {}).id || '')) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
