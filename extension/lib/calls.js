/* Callouts: what people say about a coin on GMGN, read through GMGN's own Callout API with the free key each person makes there.
   docs.gmgn.ai/index/gmgn-callout-openapi. Their terms allow no other way in, so the website's private feed is never used.
   Every open tab shares one list here, and GMGN is asked only while somebody has the tracker open. */
import {num} from './engine.js';

export const HOST = 'https://openapi.gmgn.ai', ORIGINS = [HOST + '/*'];
const GAP = 3.5, KEEP = 300, MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const now = () => Date.now() / 1000, text = (s, n) => String(s ?? '').replace(/[\p{C}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const picture = u => { try { return new URL(u).protocol === 'https:' ? String(u).slice(0, 400) : '' } catch { return '' } };

/** One callout the way the tracker uses it, or null when it isn't a Solana coin with a time. Everything in it was written by strangers. */
export function read(r) {
  const t = num(r?.create_time), id = text(r?.ulid, 40); if (!id || !(t > 0) || !MINT.test(r.call_token) || (r.chain && r.chain !== 'sol')) return null;
  const px0 = num(r.call_price), mc0 = num(r.call_mc), px = num(r.token_price), th = r.call_thesis, own = text(typeof th === 'string' ? th : th?.source_content, 600), en = text(th?.translation_content?.en, 600), x = String(r.twitter_username ?? '').replace(/^@/, '');
  const wallet = MINT.test(r.call_wallet) ? r.call_wallet : '', handle = /^\w{1,15}$/.test(x) ? x : '';
  return {id, t: t / 1000, mint: r.call_token, symbol: text(r.token_symbol, 16) || '?', icon: picture(r.token_logo), px0: px0 > 0 ? px0 : null, supply: px0 > 0 && mc0 > 0 ? mc0 / px0 : null, px: px > 0 ? px : null, top: num(r.multiplier),
    safe: r.is_safe === 'safe' ? 1 : r.is_safe === 'risk' ? -1 : 0, kol: r.is_kol === true, who: handle ? '@' + handle : wallet ? wallet.slice(0, 4) + '…' + wallet.slice(-4) : 'Someone', by: wallet || handle || id, hold: num(r.current_holding_usd), text: en || own, own: en && en !== own ? own : ''};
}

const SAY = {AUTH_KEY_INVALID: 'GMGN no longer accepts this key. Connect again with a new one.', AUTH_KEY_BLOCKED: 'GMGN has blocked this key. Connect again with a new one.', AUTH_IP_BLOCKED: "GMGN doesn't accept this internet connection. Its service needs IPv4, so a VPN or an IPv6-only network can cause this.",
  AUTH_TIMESTAMP_EXPIRED: "Your computer's clock is off. Set it to automatic and try again.", AUTH_TIMESTAMP_SKEW: "Your computer's clock is off. Set it to automatic and try again."};
export class Refused extends Error { constructor(code, wait) { super(SAY[code] || "GMGN's callouts are not answering. Trying again by itself."); this.code = code; this.wait = wait; this.key = /^AUTH_KEY/.test(code) } }

/** One question to GMGN. Throws Refused with a sentence that can be shown and the seconds to stay quiet. */
export async function call(key, body) {
  let r, d; const q = `timestamp=${Math.floor(now())}&client_id=${crypto.randomUUID()}`;
  try { r = await fetch(`${HOST}/v1/callout/global?${q}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-APIKEY': key}, body: JSON.stringify(body), signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'}); d = await r.json().catch(() => null) } catch { throw new Refused('OFFLINE', 15) }
  if (r.ok && Array.isArray(d?.data?.list)) return d.data;
  // asking again during a ban makes it longer, so the wait GMGN names is always kept
  const until = Math.max(num(r.headers.get('retry-after')) || 0, (num(d?.reset_at) || num(r.headers.get('x-ratelimit-reset')) || 0) - now());
  throw new Refused(String(d?.error || 'HTTP_' + r.status), Math.min(600, Math.max(r.status === 429 ? 10 : r.status === 401 || r.status === 403 ? 60 : 15, until)));
}

/** The shared list. `key` gives the saved key; everything else is kept in memory only. */
export function tracker(key) {
  let rows = new Map(), list = [], newest = 0, ver = Date.now(), quiet = 0, error = '', bad = false, running = null, used = null;
  const forget = () => { rows = new Map(); list = []; newest = quiet = 0; error = ''; bad = false; ver++ };
  async function pull(k) {
    // a callout can arrive some seconds after its own time, so each round looks 30 seconds back and skips what it has
    const since = newest && Date.now() - newest < 6e5 ? newest - 30000 : 0; let body = {chains: ['sol'], limit: 50, ...(since ? {since} : {})}, fresh = 0;
    for (let page = 0; page < 2; page++) {
      if (page) await new Promise(r => setTimeout(r, 2000));                     // a free key allows about one question a second
      const d = await call(k, body); if (k !== used) return;
      for (const r of d.list) { const c = read(r); if (!c) continue; if (!rows.has(c.id)) fresh++; rows.set(c.id, c); newest = Math.max(newest, c.t * 1000) }
      if (!d.next_page_token || !since) break; body = {page_token: d.next_page_token, chains: ['sol'], limit: 50};
    }
    if (fresh) { list = [...rows.values()].sort((a, b) => b.t - a.t).slice(0, KEEP); rows = new Map(list.map(c => [c.id, c])); ver++ }
  }
  return {
    forget,
    async get() {
      const k = await key(); if (k !== used) { forget(); used = k } if (!k) return {state: 'setup'};
      if (!running && now() > quiet) { quiet = now() + GAP; running = pull(k).then(() => { error = ''; bad = false }, e => { if (k !== used) return; error = e instanceof Refused ? e.message : 'Something went wrong with the callouts.'; bad = !!e.key; quiet = now() + (e.wait || 15) }).finally(() => { running = null }) }
      if (running && !list.length) await running; return {state: bad ? 'setup' : 'on', error, ver, list};
    },
  };
}
