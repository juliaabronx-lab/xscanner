/* The only place that changes a paper balance. Panels in every tab send it sizes; it finds the price, applies the rules in
   lib/engine.js one action at a time, and saves before answering, so a refresh or a second tab can't lose or repeat a trade. */
import * as E from './lib/engine.js';
import * as M from './lib/market.js';
import * as C from './lib/calls.js';
import './lib/fmt.js';
import './lib/sites.js';
const {TD, TDSites} = globalThis;

const KEEP_TRADES = 3000, store = chrome.storage.local, now = () => Date.now() / 1000, sleep = ms => new Promise(r => setTimeout(r, ms));
const mem = {books: null, trades: null, done: new Map()};
let queue = Promise.resolve();
/** Run one change at a time. */
const alone = fn => { const p = queue.then(fn); queue = p.catch(() => {}); return p };

async function open() {
  if (mem.books) return;
  const d = await store.get(['book_practice', 'book_hard', 'trades_practice', 'trades_hard']);
  const books = {}, trades = {};
  for (const m of E.MODES) { books[m] = E.upgrade(d['book_' + m] || E.newBook(m, now())); trades[m] = d['trades_' + m] || [] }
  mem.trades = trades; mem.books = books;
}
/** Save first, then show it. If the disk refuses, nothing has happened. */
async function commit(mode, book, fills = []) {
  book.ver++;
  const trades = [...mem.trades[mode], ...fills].slice(-KEEP_TRADES);
  try { await store.set({['book_' + mode]: book, ...(fills.length ? {['trades_' + mode]: trades} : {})}) }
  catch { throw new E.Reject("Your browser couldn't save this, so it was not done. Free some disk space and try again.") }
  mem.books[mode] = book; mem.trades[mode] = trades;
  watchOrders();
}
const copy = mode => structuredClone(mem.books[mode]);
const held = b => [...Object.values(b.positions), ...b.orders];
const quotes = b => Object.fromEntries(held(b).map(t => [t.mint, M.quote(t.token || b.positions[t.mint] || t)]).filter(x => x[1]));
const view = mode => ({...E.view(mem.books[mode], quotes(mem.books[mode]))});
const modeOf = m => E.MODES.includes(m.mode) ? m.mode : 'practice';

function watchOrders() {
  const any = E.MODES.some(m => mem.books[m].orders.length);
  chrome.alarms.get('orders').then(a => any && !a ? chrome.alarms.create('orders', {periodInMinutes: 0.5}) : !any && a ? chrome.alarms.clear('orders') : null);
}
async function runOrders() {
  await alone(async () => {
    await open();
    for (const mode of E.MODES) {
      if (!mem.books[mode].orders.length) continue;
      const b = copy(mode), {trades, changed} = E.runOrders(b, quotes(b), now());
      if (!changed) continue;
      await commit(mode, b, trades);
      for (const t of trades) chrome.notifications.create({type: 'basic', iconUrl: 'icons/128.png', title: 'Paper order filled', message: TD.fillText(t), silent: true}).catch(() => {});
    }
  });
}
async function tick(extra = []) {
  await open();
  await M.refresh([...E.MODES.flatMap(m => held(mem.books[m]).map(t => t.mint)), ...extra]);
  await runOrders();
}

/** Place a market trade the way a real one lands: a short wait, a new price, and a slippage limit that can fail it. */
async function market(mode, tok, side, fill, seen) {
  const wait = E.landing(mem.books[mode], side === 'buy' ? 'b' : 's');
  if (wait) await sleep(wait * 1000);
  const q = await M.freshQuote(tok);
  return alone(async () => {
    const b = copy(mode), t = fill(b, q), cap = E.rules(b, side === 'buy' ? 'b' : 's').slip;
    const worse = seen ? (side === 'buy' ? t.px / seen - 1 : 1 - t.px / seen) * 100 : 0;
    if (worse > cap) throw new E.Reject(`Not filled: the price moved ${worse.toFixed(1)}% against you before it landed, over your ${cap}% slippage.`);
    if (seen) t.slip_pct = worse;
    await commit(mode, b, [t]);
    return {trade: t, book: view(mode)};
  });
}
const change = (mode, fn) => alone(async () => { const b = copy(mode), out = fn(b); await commit(mode, out?.v ? out : b); return {book: view(mode)} });
async function coin(mint) { const t = await M.token(mint, 600); if (!t) throw new E.Reject('No market was found for this coin yet. Try again in a few seconds.'); return t }

// ---------------------------------------------------------------- moving between the coin and the portfolio without piling up tabs
// the fixed address: getURL would give the changing one that only works for the window inside a trading page
const PAGE = `chrome-extension://${chrome.runtime.id}/portfolio.html`, memo = async () => ({tabs: {}, folio: null, ...(await chrome.storage.session.get('nav')).nav});
let noting = Promise.resolve();
const note = fn => noting = noting.then(async () => { const n = await memo(); fn(n); await chrome.storage.session.set({nav: n}) }).catch(() => {});
const show = async (id, to = {}) => { const t = await chrome.tabs.update(id, {active: true, ...to}); await chrome.windows.update(t.windowId, {focused: true}).catch(() => {}) };
/** The trading tab used last (on one site if named), only if our panel still answers there. */
async function trading(site) {
  await noting; const {tabs} = await memo(), ids = (site ? [tabs[site]] : Object.values(tabs)).filter(Boolean).sort((a, b) => b.t - a.t);
  for (const {id} of ids) { const w = await chrome.tabs.sendMessage(id, {op: 'where'}, {frameId: 0}).catch(() => null); if (w && (!site || w.site === site)) return {id, ...w} }
  return null;
}
/** Bring the portfolio page forward, or open it once: in a small window of its own, or in a tab for the first welcome. */
async function folio(hash = '', from) {
  await noting; const {folio: id} = await memo(), t = id && await chrome.tabs.get(id).catch(() => null);
  if (t && (t.pendingUrl || t.url || '').startsWith(PAGE)) {
    const big = from && from.id !== id && (await chrome.windows.get(t.windowId)).type === 'normal'; if (!big) return show(id, hash ? {url: PAGE + hash} : {});
    await chrome.tabs.remove(id);                                                // a full tab gives way to the small window
  }
  const made = from ? (await chrome.windows.create({url: PAGE + hash, type: 'popup', width: 900, height: 680})).tabs[0] : await chrome.tabs.create({url: PAGE + hash}); await note(n => { n.folio = made.id });
}

/* World currency rates, for display only. Published once a day; the copy in the extension covers the time before the first download. */
const RATES = ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json', 'https://latest.currency-api.pages.dev/v1/currencies/usd.min.json'];
let fx = null, fxTry = 0;
async function rates() {
  fx ||= (await store.get('fx')).fx || {...await (await fetch(chrome.runtime.getURL('lib/rates.json'))).json(), got: 0};
  if (Date.now() - fx.got > 6 * 36e5 && Date.now() - fxTry > 6e5) {
    fxTry = Date.now(); const own = await (await fetch(chrome.runtime.getURL('lib/rates.json'))).json();
    for (const url of RATES) try {
      const r = await fetch(url, {signal: AbortSignal.timeout(7000), credentials: 'omit', referrerPolicy: 'no-referrer'}), d = r.ok && await r.json(), usd = {};
      for (const c of Object.keys(own.usd)) { const v = E.num(d.usd?.[c.toLowerCase()]); if (v > 0) usd[c] = v }
      if (Object.keys(usd).length < 100 || Math.abs(usd.USD - 1) > 1e-6 || !/^\d{4}-\d\d-\d\d$/.test(d.date)) continue;
      fx = {date: d.date, usd, got: Date.now()}; await store.set({fx}); break;
    } catch {}
  }
  return {date: fx.date, usd: fx.usd};
}

// ---------------------------------------------------------------- callouts
let priced = 0; const calls = C.tracker(async () => (await store.get('gmgn_key')).gmgn_key || ''), OWN = `chrome-extension://${chrome.runtime.id}/`;
/** A small window of its own, brought forward if it is already open. */
async function aside(url, width, height, from) {
  const id = (await chrome.storage.session.get('aside')).aside?.[url]; if (id && await chrome.windows.update(id, {focused: true}).catch(() => null)) return {};
  const w = from?.tab && await chrome.windows.get(from.tab.windowId).catch(() => null), box = {url, type: 'popup', width, height};
  // Chrome refuses a place that is mostly off the screen, and then picks one itself
  const made = await (w ? chrome.windows.create({...box, left: Math.max(0, w.left + w.width - width - 20), top: w.top + 60}).catch(() => chrome.windows.create(box)) : chrome.windows.create(box));
  await chrome.storage.session.set({aside: {...(await chrome.storage.session.get('aside')).aside, [url]: made.id}}); return {};
}

const OPS = {
  /** The callouts, whole only when they changed, with a fresh price for the coins called last. */
  calls: async m => {
    const r = await calls.get(); if (r.state !== 'on') return r; const mints = [...new Set(r.list.map(c => c.mint))].slice(0, 40);
    if (mints.length && Date.now() - priced > 12000) { priced = Date.now(); await Promise.race([M.refresh(mints, 12), sleep(1500)]).catch(() => {}) }
    const {list, ...rest} = r; return {...rest, px: Object.fromEntries(mints.map(k => [k, M.quote({mint: k}, 60)?.px]).filter(x => x[1])), ...(m.ver === r.ver ? {} : {list})};
  },
  callsSetup: (m, from) => aside(OWN + 'callouts.html', 520, 620, from),
  /** GMGN's own page, which also lists Pump.fun, Axiom, Fomo and X callouts. Opened for the person to read, never read by us. */
  radar: (m, from) => aside('https://gmgn.ai/callout-radar?chain=sol', 460, 820, from),
  /** Save, check or drop the GMGN key. Only our own pages may, and the key is never handed back. */
  callsKey: async (m, from) => {
    if (!from.url?.startsWith(OWN)) throw new E.Reject('Not allowed here.'); if (m.key === undefined) return {key: !!(await store.get('gmgn_key')).gmgn_key};
    if (!m.key) { await store.remove('gmgn_key'); calls.forget(); return {key: false} }
    try { await C.call(String(m.key), {chains: ['sol'], limit: 1}) } catch (e) { throw new E.Reject(e.key ? "GMGN doesn't accept this key. Copy it again and paste it whole." : e.message) }
    await store.set({gmgn_key: String(m.key)}); calls.forget(); return {key: true};
  },
  rates,
  here: async (m, from) => { if (from.tab) await note(n => { n.tabs[m.site] = {id: from.tab.id, t: Date.now()} }); return {} },
  /** Where "back" would lead, for the portfolio's button. */
  back: async () => trading(),
  /** Go to the open trading tab, on another coin if asked. ok is false when there is none, and the page then goes there itself. */
  go: async (m, from) => {
    // from the small window, "the trading tab" is the one it is open in
    const own = from.tab && from.frameId > 0 && await chrome.tabs.sendMessage(from.tab.id, {op: 'where'}, {frameId: 0}).catch(() => null), w = own ? {id: from.tab.id, ...own} : await trading(m.site); if (!w) return {ok: false}; const mint = m.mint && String(m.mint);
    await show(w.id, mint && mint !== w.mint && TDSites.valid(mint) ? {url: TDSites.link(w.site, mint)} : {}); return {ok: true};
  },
  resolve: async m => { const t = await M.resolve(String(m.key), Array.isArray(m.seen) ? m.seen.map(String) : []); if (t) { await M.refresh([t.mint]); t.px = M.quote(t)?.px ?? t.px } return t },
  live: async m => {
    const mode = modeOf(m), mint = m.mint || null;
    await tick(mint ? [mint] : []);
    const q = mint && M.quote({mint});
    return {book: view(mode), q, sol_usd: M.solUsd(), recent: mem.trades[mode].slice(-8), token: mint && m.info ? await M.token(mint) : null};
  },
  buy: async m => { const mode = modeOf(m), t = await coin(m.mint); const seen = M.quote(t)?.px; return market(mode, t, 'buy', (b, q) => E.buy(b, t, m.sol, q, now()), seen) },
  sell: async m => {
    const mode = modeOf(m), p = mem.books[mode].positions[m.mint]; if (!p) throw new E.Reject("You don't hold this coin.");
    const seen = M.quote(p)?.px;
    return market(mode, p, 'sell', (b, q) => {
      if (!m.initials) return E.sell(b, m.mint, q, now(), {pct: m.pct});
      const pos = b.positions[m.mint], need = pos ? pos.bought - pos.sold : 0; if (!pos) throw new E.Reject("You don't hold this coin.");
      if (need <= 0) throw new E.Reject('You already took out what you paid.');
      let lo = 0, hi = pos.qty;                              // the smallest sale that returns the money after fees and impact
      if (E.previewSell(b, hi, q, pos.gc).sol <= need) throw new E.Reject('This coin is not in profit after fees, so that would sell everything.');
      for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (E.previewSell(b, mid, q, pos.gc).sol < need) lo = mid; else hi = mid }
      return E.sell(b, m.mint, q, now(), {qty: hi});
    }, seen);
  },
  order: async m => {
    const mode = modeOf(m), held = mem.books[mode].positions[m.mint], t = held && m.side === 'sell' ? held : await coin(m.mint), q = await M.freshQuote(t);
    return change(mode, b => { E.place(b, t, m, q, now()) });
  },
  cancel: m => change(modeOf(m), b => { E.cancel(b, m.id) }),
  settings: m => change(modeOf(m), b => { E.settings(b, m.settings || {}) }),
  /** The open coin page showed this price. */
  tick: async m => { const mint = String(m.mint), ok = M.saw(mint, m.px); if (ok && E.MODES.some(k => mem.books[k].orders.some(o => o.mint === mint))) await runOrders(); return {ok} },
  /** What to draw on the site's chart for one coin. */
  marks: async m => { const b = mem.books[modeOf(m)]; return {trades: mem.trades[modeOf(m)].filter(t => t.mint === m.mint && t.epoch === b.epoch).slice(-80).map(t => ({t: t.ts, side: t.side, px: t.fill, sol: t.sol, usd: t.sol_usd, pct: t.pnl_pct}))} },
  deposit: m => change(modeOf(m), b => { E.deposit(b, m.sol) }),
  claim: m => change(modeOf(m), b => { E.claim(b, now()) }),
  reset: m => alone(async () => {
    const b = E.reset(copy('practice'), m.sol, now()), keep = mem.trades.practice; mem.trades.practice = [];
    try { await commit('practice', b); await store.set({trades_practice: []}) } catch (e) { mem.trades.practice = keep; throw e }
    return {book: view('practice')};
  }),
  trades: async m => ({rows: [...mem.trades[modeOf(m)]].reverse()}),
  /** Our own font and card artwork, handed to the panel as text because a trading site can't load extension files itself. */
  asset: async m => {
    const file = {font: 'fonts/geist-latin.woff2', chakra5: 'fonts/chakra-500.woff2', chakra6: 'fonts/chakra-600.woff2', chakra7: 'fonts/chakra-700.woff2', onest: 'fonts/onest-latin.woff2'}[m.name] || /^(4k\/)?[1-8]$/.test(m.name) && `art/${m.name}.webp`; if (!file) return null;
    const a = new Uint8Array(await (await fetch(chrome.runtime.getURL(file))).arrayBuffer()); let s = '';
    for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
    return btoa(s);
  },
  candles: m => M.candles(String(m.mint), +m.from, +m.to),
  /** The portfolio's small window talking to the panel around it. */
  inside: async (m, from) => { if (from.tab) await chrome.tabs.sendMessage(from.tab.id, {op: 'folio', say: m.say}, {frameId: 0}).catch(() => {}); return {} },
  portfolio: async (m, from) => { await folio(m.mode === 'hard' ? '#hard' : '#practice', from.tab); return {} },
  export: async () => ({app: 'larping', v: 1, at: new Date().toISOString(), books: mem.books, trades: mem.trades}),
  import: m => alone(async () => {
    const d = m.data, ok = ['larping', 'trenchdojo'].includes(d?.app) && d.v === 1 && E.MODES.every(k => {
      const b = d.books?.[k]; return b?.mode === k && Array.isArray(d.trades?.[k]) && Array.isArray(b.orders) && Array.isArray(b.closed) && b.positions && b.daily && b.settings
        && ['cash', 'reserved', 'funded', 'realized', 'fees', 'wins', 'losses', 'won', 'lost', 'peak', 'drawdown', 'held_s', 'ver', 'last_claim'].every(f => E.num(b[f]) !== null)
        && Object.values(b.positions).every(p => ['qty', 'cost', 'avg', 'bought', 'sold', 'opened'].every(f => E.num(p[f]) !== null));
    });
    if (!ok) throw new E.Reject(`That file isn't a ${TD.BRAND} backup.`);
    for (const k of E.MODES) { mem.trades[k] = []; const b = E.upgrade(d.books[k]); b.ver = Math.max(b.ver, mem.books[k].ver); await commit(k, b, d.trades[k]) }
    return {};
  }),
};

// ---------------------------------------------------------------- updating itself
/* A copy loaded from a folder restarts when a newer version has been put in that folder. A copy from the Chrome Web Store never
   does this: Chrome updates it. Nothing is downloaded here, and trades are untouched because they live in Chrome's storage. */
const VERSION = chrome.runtime.getManifest().version, newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false };
let working = 0, checking = false;
async function checkFolder() {
  if (checking) return; checking = true;
  try {
    const read = async () => (await (await fetch(chrome.runtime.getURL('manifest.json'), {cache: 'no-store'})).json()).version, v = await read(); if (!newer(v, VERSION)) return;
    await sleep(8000); if (await read() !== v) return;                          // the files may still be on their way
    for (let i = 0; working && i < 20; i++) await sleep(500); if (working) return;      // let a trade finish first; the next check tries again
    await alone(async () => { chrome.runtime.reload(); await sleep(5000) });
  } catch { /* half-written file: look again at the next check */ } finally { checking = false }
}
chrome.management.getSelf().then(me => me.installType === 'development' ? chrome.alarms.create('folder', {periodInMinutes: 0.5}) : chrome.alarms.clear('folder')).catch(() => {});

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(OPS, m?.op)) return false;
  working++; (async () => {
    await open();
    // A repeated click carries the same id and gets the first answer again.
    if (m.rid && mem.done.has(m.rid)) return mem.done.get(m.rid);
    const p = OPS[m.op](m, sender);
    if (m.rid) { mem.done.set(m.rid, p); if (mem.done.size > 100) mem.done.delete(mem.done.keys().next().value) }
    return p;
  })().then(data => reply({data}), e => { if (!(e instanceof E.Reject)) console.error(m.op, e); reply({error: e instanceof E.Reject ? e.message : 'Something went wrong. Try again.'}) }).finally(() => { working-- });
  return true;
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'orders') tick().catch(() => {}); if (a.name === 'folder') checkFolder() });
chrome.action.onClicked.addListener(async t => { if (!await chrome.tabs.sendMessage(t.id, {op: 'folio', say: 'open'}, {frameId: 0}).catch(() => false)) folio('', t) });
chrome.runtime.onInstalled.addListener(d => { if (d.reason === 'install') folio('#welcome'); if (d.reason === 'update') store.set({updated: VERSION}).catch(() => {}) });
open().then(watchOrders);
