import { createClient } from 'redis';

const USERS_KEY = 'gem_locations:users';
const MAX_NICK = 24;
const MAX_COUNTRY = 80;

let clientPromise = null;
function getClient() {
  if (!clientPromise) {
    const client = createClient({ url: process.env.REDIS_URL });
    client.on('error', (err) => console.error('redis error', err));
    clientPromise = client.connect().then(() => client);
  }
  return clientPromise;
}

function sanitize(str, max) {
  return String(str ?? '').trim().slice(0, max);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  let client;
  try {
    client = await getClient();
  } catch (err) {
    return res.status(500).json({ error: 'redis_connect_failed', detail: String(err?.message || err) });
  }

  if (req.method === 'GET') {
    try {
      const raw = await client.get(USERS_KEY);
      const users = raw ? JSON.parse(raw) : [];
      return res.status(200).json({ users });
    } catch (err) {
      return res.status(500).json({ error: 'redis_read_failed', detail: String(err?.message || err) });
    }
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const nick = sanitize(body.nick, MAX_NICK);
    const country = sanitize(body.country, MAX_COUNTRY);
    const countryId = sanitize(body.countryId, 8);

    if (!nick || !country) {
      return res.status(400).json({ error: 'nick_and_country_required' });
    }

    try {
      const raw = await client.get(USERS_KEY);
      const users = raw ? JSON.parse(raw) : [];
      const nickLower = nick.toLowerCase();
      if (users.some(u => (u.nick || '').toLowerCase() === nickLower)) {
        return res.status(409).json({ error: 'nick_taken' });
      }
      const entry = { nick, country, countryId, ts: Date.now() };
      users.push(entry);
      await client.set(USERS_KEY, JSON.stringify(users));
      return res.status(201).json({ ok: true, user: entry, total: users.length });
    } catch (err) {
      return res.status(500).json({ error: 'redis_write_failed', detail: String(err?.message || err) });
    }
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}
