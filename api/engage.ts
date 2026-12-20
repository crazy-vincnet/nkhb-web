import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Views / likes for programs and episodes.
 *
 * Abuse layers (all enforced server-side, the browser can't bypass them):
 *  1. IP: Vercel sets x-real-ip / x-forwarded-for itself; we store only sha256(secret+ip).
 *     One like per target per IP, one counted view per target per IP per day.
 *  2. Device: HMAC-signed httpOnly cookie. One like per target per device, so changing
 *     networks (e.g. wifi -> LTE) doesn't grant a second like. Forged cookies are rejected.
 *  3. Rate limit: 30 writes / minute / IP (in the DB function).
 *  4. Origin must be this site; obvious bots / empty user agents are refused.
 *
 * POST { action: 'view'|'like'|'unlike'|'status', type: 'program'|'episode', id: uuid }
 * -> { liked, like_count, view_count }
 * POST { action: 'liked', type, ids: uuid[] } -> { ids: uuid[] }  (which of these this device liked)
 *
 * Env (server only): SUPABASE_SERVICE_ROLE_KEY, ENGAGE_SECRET (any long random string).
 */

const COOKIE = 'nkhb_did';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOT_RE = /bot|crawl|spider|slurp|curl|wget|python|httpclient|axios|node-fetch|go-http|headless|phantom|scrapy/i;

const sign = (v: string, secret: string) => createHmac('sha256', secret).update(v).digest('base64url');

function readDevice(req: VercelRequest, secret: string): string | null {
  const raw = (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  const [id, sig] = decoded.split('.');
  if (!id || !sig || !UUID_RE.test(id)) return null;
  const expected = Buffer.from(sign(id, secret));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

function clientIp(req: VercelRequest): string {
  const h = (k: string) => {
    const v = req.headers[k];
    return (Array.isArray(v) ? v[0] : v)?.split(',')[0].trim();
  };
  const ip = h('x-real-ip') || h('x-vercel-forwarded-for') || h('x-forwarded-for') || req.socket?.remoteAddress || '';
  // An IPv6 client controls a whole /64, so key on the /64 prefix or every request gets a fresh "IP".
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.split('::');
  const groups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const full = ip.includes('::')
    ? [...groups, ...Array(Math.max(8 - groups.length - tailGroups.length, 0)).fill('0'), ...tailGroups]
    : groups;
  return full.slice(0, 4).map(g => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.ENGAGE_SECRET;
  if (!supabaseUrl || !serviceKey || !secret) {
    console.error('engage: SUPABASE_SERVICE_ROLE_KEY / ENGAGE_SECRET missing');
    return res.status(500).json({ error: 'Not configured' });
  }

  // Same-origin only.
  const origin = req.headers.origin || req.headers.referer || '';
  let originHost = '';
  try { originHost = new URL(origin).host; } catch { /* empty / invalid */ }
  if (!originHost || originHost !== req.headers.host) return res.status(403).json({ error: 'Forbidden' });

  const ua = req.headers['user-agent'] || '';
  if (ua.length < 10 || BOT_RE.test(ua)) return res.status(403).json({ error: 'Forbidden' });

  const { action, type, id, ids } = req.body || {};
  if (!['view', 'like', 'unlike', 'status', 'liked', 'play'].includes(action)) return res.status(400).json({ error: 'Invalid action' });
  // Plays: episodes and today's broadcast tracks. Everything else: programs and episodes.
  const types = action === 'play' ? ['episode', 'track'] : ['program', 'episode'];
  if (!types.includes(type)) return res.status(400).json({ error: 'Invalid type' });
  if (action === 'liked') {
    if (!Array.isArray(ids) || ids.length > 300 || !ids.every(x => typeof x === 'string' && UUID_RE.test(x))) {
      return res.status(400).json({ error: 'Invalid ids' });
    }
  } else if (typeof id !== 'string' || !UUID_RE.test(id)) {
    return res.status(400).json({ error: 'Invalid id' });
  }

  const ip = clientIp(req);
  if (!ip) return res.status(400).json({ error: 'No client address' });
  const ipHash = createHash('sha256').update(`${secret}:${ip}`).digest('hex');

  let device = readDevice(req, secret);
  if (!device) {
    device = randomUUID();
    res.setHeader('Set-Cookie',
      `${COOKIE}=${encodeURIComponent(`${device}.${sign(device, secret)}`)}; Path=/api; Max-Age=63072000; HttpOnly; Secure; SameSite=Strict`);
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  if (action === 'liked') {
    // Read-only: no cookie means nothing liked yet.
    if (res.getHeader('Set-Cookie')) return res.status(200).json({ ids: [] });
    const { data, error } = await db.rpc('liked_targets', { p_target_type: type, p_ids: ids, p_device_id: device });
    if (error) {
      console.error('engage liked error:', error.message);
      return res.status(500).json({ error: 'Server error' });
    }
    return res.status(200).json({ ids: data ?? [] });
  }

  if (action === 'play') {
    // One counted play per IP per target per day (record_play dedupes and rate-limits).
    const { data, error } = await db.rpc('record_play', { p_target_type: type, p_target_id: id, p_ip_hash: ipHash });
    if (error) {
      console.error('engage play error:', error.message);
      return res.status(500).json({ error: 'Server error' });
    }
    if (!data?.ok) return res.status(data?.error === 'rate_limited' ? 429 : data?.error === 'not_found' ? 404 : 400).json({ error: data?.error || 'Failed' });
    return res.status(200).json({ play_count: data.play_count });
  }

  const { data, error } = await db
    .rpc('record_engagement', { p_action: action, p_target_type: type, p_target_id: id, p_ip_hash: ipHash, p_device_id: device });

  if (error) {
    console.error('engage rpc error:', error.message);
    return res.status(500).json({ error: 'Server error' });
  }
  if (!data?.ok) {
    const status = data?.error === 'rate_limited' || data?.error === 'ip_limit' ? 429 : data?.error === 'not_found' ? 404 : 400;
    return res.status(status).json({ error: data?.error || 'Failed' });
  }
  return res.status(200).json({ liked: data.liked, like_count: data.like_count, view_count: data.view_count });
}
