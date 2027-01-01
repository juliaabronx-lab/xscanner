/* Paper trading rules. Pure functions over a plain object ("book"): no storage, no clock, no price lookups.
   The JavaScript twin of desk/engine.py (test/engine.test.js replays random trades through both).

   Amounts are paper SOL. Prices are USD per token. A quote is {px, sol, liq, pool}: token price, SOL price, pool
   liquidity in USD, and the pool's own fee in %.

   Fills happen at the price on the chart. A real buy pushes the price up and the real sale gives that push back, so charging
   for both would take money no exchange takes: buying and selling straight away costs the fees and nothing else. Only when a
   position has grown big next to its pool does a sale bring less than the chart says (see worth), and the position is shown
   at that lower value all along, so the profit on screen is the profit a sale gives. */

export const MODES = ['practice', 'hard'];
export const START_SOL = 10, MIN_START = 0.1, MAX_START = 100000, CLAIM_SOL = 1, CLAIM_EVERY_S = 86400, MIN_TRADE = 0.01;
const MAX_POSITIONS = 40, MAX_ORDERS = 60, MAX_CLOSED = 300, MAX_DAYS = 400;
const CURVE_SIDE_SOL = 30;            // SOL side assumed when a pool reports no liquidity (a new pump.fun curve starts near this)
const DUST = 1e-9;

const side = (slip, pri) => ({slip, pri, bribe: pri});
const preset = (slip, pri) => ({buys: [0.1, 0.25, 0.5, 1, 2, 3, 5, 10], sells: [10, 25, 50, 100, 5, 15, 75, 90], b: side(slip, pri), s: side(slip, pri)});
/** Three presets, each with its own buttons and its own slippage, priority fee and bribe for buys (b) and sells (s). */
export const DEFAULTS = {fee_pct: 1, delay_s: 0.8, auto_delay: true, adv: false, auto_tp_pct: 100, auto_sl_pct: 30, active: 0, presets: [preset(20, 0.001), preset(30, 0.003), preset(40, 0.005)]};
// Hard mode keeps the costs fixed, so results there are comparable.
const LOCKED_IN_HARD = ['fee_pct', 'delay_s', 'auto_delay'], HARD_TIP = 0.001;
const RANGES = {fee_pct: [0, 5, 'Site fee'], auto_tp_pct: [0, 100000, 'Take profit'], auto_sl_pct: [0, 95, 'Stop loss'], delay_s: [0, 5, 'Landing time']};
const SIDE_RANGES = {slip: [0.5, 90, 'Slippage'], pri: [0, 0.1, 'Priority fee'], bribe: [0, 0.1, 'Bribe']};
/** The costs in force for a buy ('b') or a sell ('s'). */
export function rules(book, k) {
  const r = book.settings.presets[book.settings.active][k];
  return book.mode === 'hard' ? {slip: r.slip, pri: HARD_TIP, bribe: HARD_TIP} : r;
}
/** Seconds until a trade lands. Bigger tips land faster, as on the real network: 0.002 SOL takes 0.8s, within 0.3s to 3s. */
export function landing(book, k) {
  const s = book.settings; if (!s.auto_delay && book.mode !== 'hard') return s.delay_s;
  const r = rules(book, k); return Math.round(Math.min(3, Math.max(.3, .8 * Math.sqrt(.002 / Math.max(1e-6, r.pri + r.bribe)))) * 10) / 10;
}
/** Bring a book saved by an earlier version up to date. */
export function upgrade(book) {
  const o = book.settings || {}, d = clone(DEFAULTS), s = book.settings = {...d, ...Object.fromEntries(Object.keys(d).filter(k => k in o).map(k => [k, o[k]]))};
  if (!('auto_delay' in o) && o.delay_s != null && o.delay_s !== d.delay_s) s.auto_delay = false;
  if (!o.presets && o.buys) {
    s.adv = o.auto_tp_pct > 0 || o.auto_sl_pct > 0; if (!s.adv) { s.auto_tp_pct = d.auto_tp_pct; s.auto_sl_pct = d.auto_sl_pct }
    s.presets[0].buys.splice(0, 4, ...o.buys); s.presets[0].sells.splice(0, 4, ...o.sells);
  }
  for (const p of Object.values(book.positions || {})) if (p.gb == null) { p.gb = p.bought; p.gs = p.sold; p.gc = p.cost; p.entry ??= p.avg }
  return book;
}

/** A clear reason, safe to show to the person. */
export class Reject extends Error {}
const no = m => { throw new Reject(m) };

export function num(v) {
  if (typeof v === 'string') v = v.trim() === '' ? NaN : Number(v);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
const r12 = v => Number(v.toPrecision(12));
const uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 14);
const clone = o => JSON.parse(JSON.stringify(o));
const pick = t => ({mint: t.mint, symbol: t.symbol || '?', name: t.name || '', icon: t.icon || '', supply: t.supply ?? null, pad: t.pad || '', grad: !!t.grad});

/** What the pool itself charges, in %. Pump.fun coins follow its published market-cap tiers (joined up between the
    known steps); other launchpads charge about 1% before they graduate and ordinary pools about 0.3%. */
const PUMP = [[420, 1.25], [421, 1.2], [9820, 0.95], [34380, 0.7], [63860, 0.475], [98240, 0.3]];
export function poolFee(tok, px, sol) {
  if (!/pump/i.test(tok.pad || '')) return tok.pad && !tok.grad ? 1 : 0.3;
  const cap = tok.supply && px && sol ? px * tok.supply / sol : 0;
  if (cap <= PUMP[0][0]) return PUMP[0][1];
  for (let i = 1; i < PUMP.length; i++) {
    const [a, fa] = PUMP[i - 1], [b, fb] = PUMP[i];
    if (cap < b) return fa + (fb - fa) * (cap - a) / (b - a);
  }
  return PUMP.at(-1)[1];
}

/** The calendar day of a moment, in this computer's own time zone. */
export function dayOf(t) { const d = new Date(t * 1000), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }

export function newBook(mode, now, start = START_SOL) {
  const cash = mode === 'practice' ? start : 0;
  return {v: 1, ver: 1, mode, epoch: 0, cash, reserved: 0, funded: cash, realized: 0, fees: 0, wins: 0, losses: 0, won: 0, lost: 0, peak: 0,
    drawdown: 0, held_s: 0, positions: {}, orders: [], closed: [], daily: {}, last_claim: 0, settings: clone(DEFAULTS), created: Math.floor(now)};
}

const checkQuote = q => { if (!q || !(q.px > 0) || !(q.sol > 0)) no('There is no live price for this coin right now. Try again in a moment.') };
const sideUsd = q => q.liq > 0 ? q.liq / 2 : CURVE_SIDE_SOL * q.sol;
/** What a sale brings in SOL before fees. v: value at the chart price. own: paper SOL still in the coin. side: SOL in the pool now.
    The pool is taken as it would be with our own buy in it, x = side + own, and never pays more than the chart price.
    lib/fmt.js has the same rule for the price shown between two answers. */
export function worth(v, own, side) {
  if (!(side > 0) || !(v > 0)) return v; const x = side + Math.max(0, own || 0);
  return Math.min(v, x * (1 - 1 / (1 + v * x / (side * side))));
}
function costs(book, sol, q, k) {
  const r = rules(book, k), pri = Math.min(r.pri + r.bribe, sol);
  return [pri, (sol - pri) * (book.settings.fee_pct + (q.pool || 0)) / 100];
}

export function previewBuy(book, sol, q) {
  checkQuote(q);
  const [pri, fee] = costs(book, sol, q, 'b'), usd = (sol - pri - fee) * q.sol;
  if (usd <= 0) no('That amount is smaller than the fees.');
  return {qty: usd / q.px, fill: q.px, impact_pct: 0, push_pct: usd / sideUsd(q) * 100, fees: pri + fee};
}
export function previewSell(book, qty, q, own = 0) {
  checkQuote(q);
  const v = qty * q.px / q.sol, gross = worth(v, own, sideUsd(q) / q.sol), fill = v > 0 ? q.px * gross / v : q.px, [pri, fee] = costs(book, gross, q, 's');
  return {sol: gross - pri - fee, gross, fill, impact_pct: (1 - fill / q.px) * 100, fees: pri + fee};
}
function tooMuchImpact(book, pct, k) {
  const cap = rules(book, k).slip;
  if (pct > cap) no(`This trade would move the price ${pct.toFixed(1)}%, over your ${cap}% slippage. Use a smaller size, or raise your slippage.`);
}
const trade = (book, side, kind, tok, now, x) => ({id: uid(), ts: Math.floor(now), epoch: book.epoch, side, kind, mint: tok.mint, symbol: tok.symbol || '?',
  ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'number' ? r12(v) : v]))});

export function buy(book, tok, sol, q, now, {kind = 'market', funded = false} = {}) {
  sol = num(sol);
  if (sol === null || sol < MIN_TRADE) no(`The smallest buy is ${MIN_TRADE} SOL.`);
  if (!funded && sol > book.cash + DUST) no("You don't have enough free paper SOL for this buy.");
  let pos = book.positions[tok.mint];
  if (!pos && Object.keys(book.positions).length >= MAX_POSITIONS) no(`You can hold ${MAX_POSITIONS} coins at once. Close one first.`);
  const p = previewBuy(book, sol, q);
  tooMuchImpact(book, p.push_pct, 'b');
  if (funded) book.reserved = r12(Math.max(0, book.reserved - sol)); else book.cash = r12(Math.max(0, book.cash - sol));
  pos ??= book.positions[tok.mint] = {...pick(tok), qty: 0, cost: 0, avg: 0, entry: 0, bought: 0, sold: 0, gb: 0, gs: 0, gc: 0, opened: Math.floor(now)};
  const paid = sol * q.sol / p.qty;                    // entry price including fees, so break-even is really break-even
  pos.avg = r12((pos.avg * pos.qty + paid * p.qty) / (pos.qty + p.qty));
  pos.entry = r12(((pos.entry || pos.avg) * pos.qty + p.fill * p.qty) / (pos.qty + p.qty));      // the price on the chart, without fees
  pos.qty = r12(pos.qty + p.qty); pos.cost = r12(pos.cost + sol); pos.bought = r12(pos.bought + sol);
  pos.gb = r12(pos.gb + sol - p.fees); pos.gc = r12(pos.gc + sol - p.fees);      // the same amounts before fees, for PnL that follows the price
  book.fees = r12(book.fees + p.fees);
  autoExits(book, pos, now);
  return trade(book, 'buy', kind, tok, now, {qty: p.qty, sol, px: q.px, fill: p.fill, impact_pct: p.impact_pct, fees: p.fees, sol_usd: q.sol});
}

export function sell(book, mint, q, now, {pct = null, qty = null, kind = 'market'} = {}) {
  const pos = book.positions[mint];
  if (!pos) no("You don't hold this coin.");
  if (qty === null) {
    pct = num(pct);
    if (pct === null || !(pct > 0 && pct <= 100)) no('Choose between 1% and 100% to sell.');
    qty = pct >= 100 ? pos.qty : pos.qty * pct / 100;
  }
  qty = Math.min(qty, pos.qty);
  if (pos.qty - qty <= pos.qty * 1e-9) qty = pos.qty;
  const p = previewSell(book, qty, q, pos.gc);
  const share = qty / pos.qty, cost = pos.cost * share, pnl = p.sol - cost;
  const gc = pos.gc * share; pos.gc = r12(pos.gc - gc); pos.gs = r12(pos.gs + p.gross);
  pos.qty = r12(pos.qty - qty); pos.cost = r12(pos.cost - cost); pos.sold = r12(pos.sold + p.sol);
  book.cash = r12(book.cash + p.sol); book.fees = r12(book.fees + p.fees); book.realized = r12(book.realized + pnl);
  book.peak = Math.max(book.peak, book.realized); book.drawdown = r12(Math.max(book.drawdown, book.peak - book.realized));
  const day = dayOf(now);
  book.daily[day] = r12((book.daily[day] || 0) + pnl);
  for (const old of Object.keys(book.daily).sort().slice(0, -MAX_DAYS)) delete book.daily[old];
  const t = trade(book, 'sell', kind, pos, now, {qty, sol: p.sol, px: q.px, fill: p.fill, impact_pct: p.impact_pct, fees: p.fees, sol_usd: q.sol,
    cost, pnl, pnl_pct: cost > 0 ? pnl / cost * 100 : 0, gross_pct: gc > 0 ? (p.gross / gc - 1) * 100 : 0});
  if (share === 1) close(book, pos, now);
  return t;
}

function close(book, pos, now) {
  const pnl = pos.sold - pos.bought;
  if (pnl > 0) { book.wins++; book.won = r12(book.won + pnl) } else { book.losses++; book.lost = r12(book.lost - pnl) }
  book.held_s += Math.max(0, Math.floor(now) - pos.opened);
  book.closed.push({id: uid(), mint: pos.mint, symbol: pos.symbol, icon: pos.icon, supply: pos.supply, bought: pos.bought, sold: pos.sold, gb: pos.gb, gs: pos.gs, pnl: r12(pnl),
    pnl_pct: r12(pos.bought ? pnl / pos.bought * 100 : 0), opened: pos.opened, closed: Math.floor(now)});
  book.closed = book.closed.slice(-MAX_CLOSED);
  delete book.positions[pos.mint];
  book.orders = book.orders.filter(o => o.mint !== pos.mint || o.side === 'buy');
}

// ---------------------------------------------------------------- orders

const order = (side, type, tok, now, x) => ({id: uid(), side, type, mint: tok.mint, symbol: tok.symbol || '?', icon: tok.icon || '', supply: tok.supply ?? null, created: Math.floor(now), ...x});

/** Refresh the automatic take profit and stop loss after a buy, measured from the new average entry on the chart. */
function autoExits(book, pos, now) {
  const s = book.settings;
  book.orders = book.orders.filter(o => !(o.auto && o.mint === pos.mint));
  for (const [type, pct, px] of [['tp', s.auto_tp_pct, pos.entry * (1 + s.auto_tp_pct / 100)], ['sl', s.auto_sl_pct, pos.entry * (1 - s.auto_sl_pct / 100)]])
    if (s.adv && pct > 0 && book.orders.length < MAX_ORDERS) book.orders.push(order('sell', type, pos, now, {px: r12(px), pct: 100, qty: null, auto: true}));
}

/** req: {side, type, px | trail_pct, sol | pct}. Buys reserve their SOL; sells may overlap (a stop and a target). */
export function place(book, tok, req, q, now) {
  checkQuote(q);
  const {side, type} = req;
  if (!(side === 'buy' && type === 'limit') && !(side === 'sell' && ['tp', 'sl', 'trail'].includes(type))) no('That order type is not supported.');
  if (book.orders.length >= MAX_ORDERS) no(`You can have ${MAX_ORDERS} open orders. Cancel one first.`);
  let px = num(req.px), o;
  if (type !== 'trail' && (px === null || px <= 0 || px > 1e12)) no('Enter a target above zero.');
  if (side === 'buy') {
    const sol = num(req.sol);
    if (sol === null || sol < MIN_TRADE) no(`The smallest buy is ${MIN_TRADE} SOL.`);
    if (sol > book.cash + DUST) no("You don't have enough free paper SOL for this order.");
    previewBuy(book, sol, q);
    book.cash = r12(Math.max(0, book.cash - sol)); book.reserved = r12(book.reserved + sol);
    o = order('buy', 'limit', tok, now, {px: r12(px), sol, dir: px <= q.px ? 'below' : 'above', token: pick(tok)});
  } else {
    const pos = book.positions[tok.mint], pct = num(req.pct), extra = {};
    if (!pos) no("You don't hold this coin, so there is nothing to sell.");
    if (pct === null || !(pct > 0 && pct <= 100)) no('Choose between 1% and 100% to sell.');
    if (type === 'tp' && px <= q.px) no('A take profit has to be above the current price.');
    if (type === 'sl' && px >= q.px) no('A stop loss has to be below the current price.');
    if (type === 'trail') {
      const tr = num(req.trail_pct);
      if (tr === null || tr < 1 || tr > 95) no('A trailing stop can follow by 1% to 95%.');
      px = q.px * (1 - tr / 100); extra.trail_pct = tr; extra.high = r12(q.px);
    }
    o = order('sell', type, pos, now, {px: r12(px), pct, qty: pct >= 100 ? null : r12(pos.qty * pct / 100), ...extra});
  }
  book.orders.push(o);
  return o;
}

export function cancel(book, id) {
  const o = book.orders.find(o => o.id === id);
  if (!o) no('That order is already filled or cancelled.');
  book.orders = book.orders.filter(x => x !== o);
  if (o.side === 'buy') { book.reserved = r12(Math.max(0, book.reserved - o.sol)); book.cash = r12(book.cash + o.sol) }
  return o;
}

const hit = (o, px) => o.side === 'buy' ? (o.dir === 'below' ? px <= o.px : px >= o.px) : o.type === 'tp' ? px >= o.px : px <= o.px;

/** Fill every triggered order at the price seen now (a gap through a stop fills lower, as it would for real). */
export function runOrders(book, quotes, now) {
  const trades = []; let changed = false;
  const stop = o => o.type === 'sl' || o.type === 'trail' ? 0 : 1;      // stops first, so one wild tick can never count as the lucky side
  for (const o of [...book.orders].sort((a, b) => stop(a) - stop(b))) {
    const q = quotes[o.mint];
    if (!q || !book.orders.includes(o)) continue;
    if (o.type === 'trail' && q.px > o.high) { o.high = r12(q.px); o.px = r12(q.px * (1 - o.trail_pct / 100)); changed = true }
    if (!hit(o, q.px)) continue;
    try {
      let t;
      if (o.side === 'buy') { t = buy(book, o.token, o.sol, q, now, {kind: 'limit', funded: true}); book.orders = book.orders.filter(x => x !== o) }
      else { book.orders = book.orders.filter(x => x !== o); t = sell(book, o.mint, q, now, {qty: o.qty ?? Infinity, kind: o.type}) }
      trades.push(t); changed = true;
    } catch (e) {
      if (!(e instanceof Reject)) throw e;
      if (book.orders.includes(o) && o.note !== e.message) { o.note = e.message; changed = true }     // keep waiting, and say why
    }
  }
  return {trades, changed};
}

// ---------------------------------------------------------------- account

const inRange = (v, [lo, hi, label]) => { const n = num(v); if (n === null || n < lo || n > hi) no(`${label} must be between ${lo} and ${hi.toLocaleString('en-US')}.`); return n };
/** raw: any of the plain settings, plus {preset: {i, buys, sells, b, s}} to change one preset. Nothing changes if any value is wrong. */
export function settings(book, raw) {
  const s = clone(book.settings), hard = book.mode === 'hard';
  for (const [k, r] of Object.entries(RANGES)) if (k in raw && !(hard && LOCKED_IN_HARD.includes(k))) s[k] = inRange(raw[k], r);
  if ('adv' in raw) s.adv = !!raw.adv;
  if ('auto_delay' in raw && !hard) s.auto_delay = !!raw.auto_delay;
  if ('active' in raw) { if (![0, 1, 2].includes(raw.active)) no('Choose preset 1, 2 or 3.'); s.active = raw.active }
  const p = raw.preset;
  if (p) {
    const t = s.presets[p.i]; if (!t) no('Choose preset 1, 2 or 3.');
    for (const [k, lo, hi, label] of [['buys', MIN_TRADE, 10000, 'Buy amounts'], ['sells', 1, 100, 'Sell amounts']]) if (p[k]) {
      if (!Array.isArray(p[k]) || p[k].length !== 8) no(`${label} need eight values.`);
      t[k] = p[k].map(v => inRange(v, [lo, hi, label]));
    }
    for (const k of ['b', 's']) for (const [f, r] of Object.entries(SIDE_RANGES)) if (p[k] && f in p[k] && !(hard && f !== 'slip')) t[k][f] = inRange(p[k][f], r);
  }
  book.settings = s;
}

export function reset(book, start, now) {
  if (book.mode !== 'practice') no("Hard mode can't be reset.");
  start = num(start);
  if (start === null || start < MIN_START || start > MAX_START) no(`Choose a balance between ${MIN_START} and ${MAX_START.toLocaleString('en-US')} SOL.`);
  return {...newBook('practice', now, start), ver: book.ver, epoch: book.epoch + 1, settings: book.settings, created: book.created};
}

/** Add play money without losing any history. */
export function deposit(book, sol) {
  if (book.mode !== 'practice') no('Hard mode has no deposits.');
  sol = num(sol);
  if (sol === null || sol < MIN_START || sol > MAX_START || book.funded + sol > MAX_START * 10) no(`Add between ${MIN_START} and ${MAX_START.toLocaleString('en-US')} SOL.`);
  book.cash = r12(book.cash + sol); book.funded = r12(book.funded + sol);
}

export function claim(book, now) {
  if (book.mode !== 'hard') no('Daily claims are for hard mode.');
  const wait = book.last_claim + CLAIM_EVERY_S - now;
  if (book.last_claim && wait > 0) { const m = Math.ceil(wait / 60); no(`You can claim again in ${Math.floor(m / 60)}h ${m % 60}m.`) }
  book.last_claim = Math.floor(now);
  book.cash = r12(book.cash + CLAIM_SOL); book.funded = r12(book.funded + CLAIM_SOL);
  return CLAIM_SOL;
}

/** The book as the panel shows it, valued at live prices. An unpriced coin is reported, never silently counted as zero. */
export function view(book, quotes) {
  const {v, ...out} = book, rows = []; let held = 0, open = 0, unpriced = 0;
  for (const pos of Object.values(book.positions)) {
    const q = quotes[pos.mint], r = {...pos};
    if (q) {
      r.px = q.px; r.side = sideUsd(q) / q.sol; r.value = worth(pos.qty * q.px / q.sol, pos.gc, r.side); r.pnl = r.value + pos.sold - pos.bought;
      held += r.value; open += r.value - pos.cost;
    } else { unpriced++; held += pos.cost }
    rows.push(r);
  }
  const n = book.wins + book.losses;
  return {...out, positions: rows, equity: book.cash + book.reserved + held, open_pnl: open, unpriced, stats: {
    closed: n, win_rate: n ? book.wins / n * 100 : null, profit_factor: book.lost ? book.won / book.lost : null, avg_win: book.wins ? book.won / book.wins : null,
    avg_loss: book.losses ? -book.lost / book.losses : null, drawdown: book.drawdown, avg_held_s: n ? book.held_s / n : null}};
}
