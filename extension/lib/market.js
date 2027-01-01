/* Live prices and coin details, straight from public price services to this browser. No server of ours is involved. */
import {num, poolFee} from './engine.js';
import {curveOf} from './curve.js';

const SOL = 'So11111111111111111111111111111111111111112', MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/* Jupiter is retiring lite-api and both addresses have small limits, so a busy or closed one rests while the other answers. */
const JUP = ['https://lite-api.jup.ag', 'https://api.jup.ag'], rest = new Map(), asked = new Map(), GAP = 2.1, DEX = 'https://api.dexscreener.com';
const MAX_AGE = 20;                     // never fill on a price older than this (seconds)
const px = new Map(), info = new Map(), pools = new Map();
let running = null;
const now = () => Date.now() / 1000;

async function get(url) {
  const r = await fetch(url, {signal: AbortSignal.timeout(7000), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'});
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), {status: r.status});
  return r.json();
}

/** Routine price checks (`calm`) take turns between the two, each at most once per GAP seconds. Trades and lookups go straight through. */
async function jup(path, calm) {
  for (const base of JUP) {
    if (now() < (rest.get(base) || 0) || (calm && now() - (asked.get(base) || 0) < GAP)) continue;
    asked.set(base, now()); try { return await get(base + path) } catch (e) { rest.set(base, now() + (e.status === 429 ? 8 : 15)) }
  }
  throw new Error('Jupiter is resting');
}

/* Each coin keeps two numbers. `feed` is the price service's last answer. `px` is what we trade at: the price the open coin
   page itself shows when there is a recent one, and the feed otherwise. */
export function put(mint, p, liq, t) {
  p = num(p); liq = num(liq);
  if (!(p > 0)) return;
  const old = px.get(mint);
  // One reading 3x away from the last is often a bad tick. Wait for a second one before stops and fills can see it.
  if (old && t - old.feedT < 10 && !(p > old.feed / 3 && p < old.feed * 3) && !old.odd) { old.odd = true; return }
  const seen = old && t - old.seenT < 3;
  px.set(mint, {feed: p, feedT: t, px: seen ? old.px : p, t: seen ? old.t : t, seenT: old?.seenT || 0, liq: liq > 0 ? liq : old?.liq ?? null});
  if (px.size > 1000) for (const k of [...px.keys()].slice(0, 300)) if (k !== SOL) px.delete(k);
}
/** A price read from the coin's own page. Believed only while it stays close to a recent answer from the price service. */
export function saw(mint, p) {
  const r = px.get(mint), t = now(); p = num(p);
  if (!r || !(p > 0) || t - r.feedT > 20 || p > r.feed * 1.5 || p < r.feed / 1.5) return false;
  r.px = p; r.t = r.seenT = t; return true;
}

async function dexPrices(mints) {
  for (let i = 0; i < mints.length; i += 30) {
    const part = mints.slice(i, i + 30), pairs = await get(`${DEX}/tokens/v1/solana/${part.join(',')}`).catch(() => []), t = now();
    for (const m of part) {
      const best = (Array.isArray(pairs) ? pairs : []).filter(p => p.baseToken?.address === m).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
      if (best) put(m, best.priceUsd, best.liquidity?.usd, t);
    }
  }
}
async function load(mints, calm) {
  for (let i = 0; i < mints.length; i += 50) {
    const part = mints.slice(i, i + 50);
    try {
      const d = await jup(`/price/v3?ids=${part.join(',')}`, calm), t = now();
      for (const m of part) if (d?.[m]) put(m, d[m].usdPrice, d[m].liquidity, t);
    } catch { /* the backups below fill the gap */ }
    // DexScreener can trail a fast coin by a minute, so it is asked only when nothing better has answered for a while.
    const old = s => part.filter(m => now() - (px.get(m)?.feedT || 0) > s);
    await Promise.all(old(4).filter(m => m !== SOL).slice(0, 3).map(async m => { const c = (await get(`https://datapi.jup.ag/v2/charts/${m}?interval=1_SECOND&to=${Date.now() + 2000}&candles=2&type=price`).catch(() => null))?.candles?.at(-1); if (c && now() - c.time < 30) put(m, c.close, null, now()) }));
    const missing = old(12);
    if (missing.length) await dexPrices(missing);
  }
}
/** Bring these coins (and SOL) to at most `age` seconds old. Callers share one request at a time. */
export async function refresh(mints, age = 1.4) {
  while (running) await running;
  const need = [...new Set([SOL, ...mints])].filter(m => MINT.test(m) && now() - (px.get(m)?.feedT || 0) > age);
  if (!need.length || need.every(m => m === SOL && now() - (px.get(m)?.feedT || 0) < 10)) return;
  running = load(need, age >= 1).finally(() => { running = null });
  await running;
}

export function quote(tok, maxAge = MAX_AGE) {
  const r = px.get(tok.mint), s = px.get(SOL);
  if (!r || !s || now() - r.t > maxAge || now() - s.t > 120) return null;
  return {px: r.px, feed: r.feed, sol: s.px, liq: r.liq, t: r.t, pool: poolFee({...tok, ...(info.get(tok.mint)?.tok || {})}, r.px, s.px)};
}
export const solUsd = () => px.get(SOL)?.px ?? null;
/** A price for a fill: fetched right now, never remembered. */
export async function freshQuote(tok) { await refresh([tok.mint], 0.4); return quote(tok, 6) }

const text = (s, n) => String(s ?? '').replace(/[\p{C}\u202a-\u202e\u2066-\u2069]/gu, '').trim().slice(0, n);
const link = u => { try { return /^https?:$/.test(new URL(u).protocol) ? String(u).slice(0, 400) : '' } catch { return '' } };
function remember(t) {
  if (!t || !MINT.test(t.id)) return null;
  const p = num(t.usdPrice), mc = num(t.mcap), vol = s => s ? (num(s.buyVolume) || 0) + (num(s.sellVolume) || 0) : null;
  const tok = {mint: t.id, symbol: text(t.symbol, 16) || '?', name: text(t.name, 48), icon: link(t.icon), supply: num(t.circSupply) || (mc && p ? mc / p : null), pad: text(t.launchpad, 24), grad: !!t.graduatedPool,
    px: p, liq: num(t.liquidity), holders: num(t.holderCount), top10: num(t.audit?.topHoldersPercentage), dev: num(t.audit?.devBalancePercentage), mint_off: t.audit?.mintAuthorityDisabled ?? null,
    freeze_off: t.audit?.freezeAuthorityDisabled ?? null, pc5: num(t.stats5m?.priceChange), pc1: num(t.stats1h?.priceChange), pc24: num(t.stats24h?.priceChange), v24: vol(t.stats24h), created: text(t.firstPool?.createdAt || t.createdAt, 40)};
  info.set(tok.mint, {t: now(), tok});
  if (info.size > 500) for (const k of [...info.keys()].slice(0, 150)) info.delete(k);
  return tok;
}
export async function token(mint, age = 30) {
  if (!MINT.test(mint)) return null;
  const hit = info.get(mint);
  if (hit && now() - hit.t < age) return hit.tok;
  try { const rows = await jup(`/tokens/v2/search?query=${mint}`), t = remember((rows || []).find(r => r.id === mint)); if (t) return t } catch { /* try the backup */ }
  if (hit) return hit.tok;
  const pairs = await get(`${DEX}/tokens/v1/solana/${mint}`).catch(() => []), p = (Array.isArray(pairs) ? pairs : []).find(p => p.baseToken?.address === mint);
  return p ? fromPair(p) : null;
}
function fromPair(p) {
  const v = num(p.priceUsd), mc = num(p.marketCap) || num(p.fdv);
  return remember({id: p.baseToken.address, symbol: p.baseToken.symbol, name: p.baseToken.name, icon: p.info?.imageUrl, usdPrice: v, mcap: mc, liquidity: p.liquidity?.usd, launchpad: /^pump/.test(p.dexId) ? 'pump.fun' : '', createdAt: p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString() : ''});
}

/** The coin behind an address from a link: a coin address, or a pool address such as the ones Axiom uses. `seen` are addresses
    found in the page; one is accepted only when it provably owns the pool, so a wrong coin is never traded by guess. */
export async function resolve(key, seen = []) {
  if (!MINT.test(key)) return null;
  if (pools.has(key)) return token(pools.get(key));
  const keep = mint => { if (pools.size > 500) pools.clear(); pools.set(key, mint); return token(mint) };
  // A pump.fun coin whose address is on the page: proved without asking anyone.
  for (const m of seen.filter(m => MINT.test(m) && m !== key).slice(0, 25)) if (await curveOf(m) === key) return keep(m);
  const [asCoin, d] = await Promise.all([token(key), get(`${DEX}/latest/dex/pairs/solana/${key}`).catch(() => null)]);
  const pair = d?.pairs?.[0];
  if (pair?.pairAddress === key) { const m = pair.baseToken?.address === SOL ? pair.quoteToken?.address : pair.baseToken?.address; if (MINT.test(m)) return keep(m) }
  if (asCoin) return asCoin;
  for (const m of seen.filter(m => m !== key).slice(0, 4)) {
    const r = await get(`https://datapi.jup.ag/v1/pools?assetIds=${m}`).catch(() => null);
    if (r?.pools?.some(p => p.id === key)) return keep(m);
  }
  return null;
}

const TF = {'1s': ['1_SECOND', 1], '15s': ['15_SECOND', 15], '1m': ['1_MINUTE', 60], '5m': ['5_MINUTE', 300], '15m': ['15_MINUTE', 900], '1h': ['1_HOUR', 3600], '4h': ['4_HOUR', 14400]};
/** Candles that cover a finished trade, with room either side. */
export async function candles(mint, from, to) {
  if (!MINT.test(mint)) return {rows: [], sec: 60};
  const span = Math.max(60, to - from) * 1.8, [name, sec] = Object.values(TF).find(([, s]) => span / s <= 280) || TF['4h'];
  const end = Math.min(now(), to + (to - from) * .4 + sec * 20), d = await get(`https://datapi.jup.ag/v2/charts/${mint}?interval=${name}&to=${Math.ceil(end) * 1000}&candles=300&type=price`);
  return {sec, rows: (d?.candles || []).filter(k => k.time && k.close > 0).map(k => ({time: k.time, open: +k.open, high: +k.high, low: +k.low, close: +k.close})).sort((a, b) => a.time - b.time)};
}
