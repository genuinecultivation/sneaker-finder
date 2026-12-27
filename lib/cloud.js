// Server-side storage for My Collection (Upstash Redis over its web API).
// Settings come from Vercel Environment Variables, never from the page.
const crypto = require('crypto');

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const MIN_PASSCODE = 12;

const configured = () => !!(url() && token() && (process.env.COLLECTION_PASSCODE || '').length >= MIN_PASSCODE);

async function redis(...command) {
  const r = await fetch(url(), { method: 'POST', headers: { Authorization: 'Bearer ' + token() }, body: JSON.stringify(command) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('Storage error: ' + (j.error || 'HTTP ' + r.status));
  return j.result;
}

// The page sends the passcode URL-encoded, so any character works in a header.
const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return ''; } };
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();

// Answers the request itself and returns false if the caller isn't the owner.
function allowed(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured()) {
    res.status(503).json({ error: 'Cloud sync is not set up yet. See "Part 3" in README.md. The passcode must be at least ' + MIN_PASSCODE + ' characters.' });
    return false;
  }
  if (!crypto.timingSafeEqual(hash(decode(req.headers['x-passcode'] || '')), hash(process.env.COLLECTION_PASSCODE))) {
    res.status(401).json({ error: 'That passcode is not right.' });
    return false;
  }
  return true;
}

const PAIRS = 'collection:pairs', PHOTOS = 'collection:photos', SETTINGS = 'collection:settings';

async function loadPairs() { return ((await redis('HVALS', PAIRS)) || []).map((s) => JSON.parse(s)); }
async function getPairs(ids) { return ids.length ? (await redis('HMGET', PAIRS, ...ids)).map((s) => (s ? JSON.parse(s) : null)) : []; }
async function savePairs(pairs) { if (pairs.length) await redis('HSET', PAIRS, ...pairs.flatMap((p) => [p.id, JSON.stringify(p)])); }
async function loadSettings() { const s = await redis('GET', SETTINGS); return s ? JSON.parse(s) : null; }
const saveSettings = (s) => redis('SET', SETTINGS, JSON.stringify(s));
const loadPhoto = (id) => redis('HGET', PHOTOS, id);
const savePhoto = (id, data) => (data ? redis('HSET', PHOTOS, id, data) : redis('HDEL', PHOTOS, id));

module.exports = { configured, allowed, loadPairs, getPairs, savePairs, loadSettings, saveSettings, loadPhoto, savePhoto };
