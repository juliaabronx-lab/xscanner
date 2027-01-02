// Rules, site addresses and curve addresses. Run: node --test extension/test
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import * as E from '../lib/engine.js';
import {curveOf} from '../lib/curve.js';
import '../lib/sites.js';
import '../lib/fmt.js';

const A = '9cmXfuC26anZtH9AUWVzpUxU1UJ7PPogYxftYTepump', B = 'BZZQEGic41EBG1KFERV2jz3H6nYmZnWP8Qo9gqGcpump', T0 = 1_800_000_000;
const tok = m => ({mint: m, symbol: m.slice(0, 4), name: 'x', icon: '', supply: 1e9});
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);

test('same results as the Python rules over random trading', () => {
  let seed = 7; const rnd = () => (seed = seed * 1103515245 + 12345 & 0x7fffffff) / 0x7fffffff, ops = []; let px = {[A]: 0.001, [B]: 0.00004};
  for (let i = 0; i < 1500; i++) {
    const m = rnd() < .5 ? A : B; px[m] *= Math.exp((rnd() - .5) * .35); const q = {px: px[m], sol: 100, liq: rnd() < .1 ? null : 40000}, r = rnd();
    ops.push(r < .3 ? ['buy', m, q, +(rnd() * 2).toFixed(3)] : r < .5 ? ['sell', m, q, Math.ceil(rnd() * 100)] : r < .62 ? ['place', m, q, {side: 'buy', type: 'limit', px: q.px * (.6 + rnd() * .8), sol: +(rnd()).toFixed(3)}]
      : r < .8 ? ['place', m, q, {side: 'sell', type: ['tp', 'sl', 'trail'][Math.floor(rnd() * 3)], px: q.px * (.6 + rnd()), trail_pct: 5 + rnd() * 40, pct: Math.ceil(rnd() * 100)}] : r < .83 ? ['cancel', m, q, rnd()] : ['run', m, q, 0]);
  }
  const b = E.newBook('practice', T0, 25); Object.assign(b.settings, {adv: false}); for (const k of ['b', 's']) b.settings.presets[0][k] = {slip: 15, pri: 0.001, bribe: 0}; const out = [];
  ops.forEach(([op, m, q, x], i) => {
    const now = T0 + i * 1800; let r = 'ok';
    try {
      if (op === 'buy') E.buy(b, tok(m), x, q, now); if (op === 'sell') E.sell(b, m, q, now, {pct: x}); if (op === 'place') E.place(b, tok(m), x, q, now); if (op === 'run') r = E.runOrders(b, {[m]: q}, now).trades.length;
      if (op === 'cancel') E.cancel(b, b.orders.length ? b.orders[Math.floor(x * b.orders.length)].id : 'none');
    } catch (e) { if (!(e instanceof E.Reject)) throw e; r = 'no' }
    out.push([r, b.cash, b.reserved, b.realized, b.fees, b.drawdown, b.wins, b.losses, b.held_s, b.orders.length, ...[A, B].map(k => b.positions[k]?.qty ?? 0)]);
  });
  const py = spawnSync('python3', [fileURLToPath(new URL('twin.py', import.meta.url))], {input: JSON.stringify(ops), encoding: 'utf8', maxBuffer: 1e8});
  assert.equal(py.status, 0, py.stderr); const want = JSON.parse(py.stdout); assert.equal(want.length, out.length);
  out.forEach((row, i) => row.forEach((v, k) => typeof v === 'string' ? assert.equal(v, want[i][k], `step ${i}`) : near(v, want[i][k], 1e-6 * Math.max(1, Math.abs(v)))));
  assert.ok(b.wins > 5 && b.losses > 5 && out.filter(r => r[0] === 'no').length > 20);
});

test('money is never created: balance equals start plus closed profit', () => {
  const b = E.newBook('practice', T0), q = {px: .001, sol: 100, liq: 50000, pool: 1.25};
  E.buy(b, tok(A), 2, q, T0); E.sell(b, A, q, T0 + 5, {pct: 40}); E.sell(b, A, {...q, px: .003}, T0 + 9, {pct: 100});
  near(b.cash, 10 + b.realized, 1e-9); near(b.funded, 10);
});

test('pool fees make a flat round trip cost what it costs for real', () => {
  const b = E.newBook('practice', T0), q = {px: .00004, sol: 100, liq: 1e9, pool: 1.25};
  E.buy(b, tok(A), 1, q, T0); const t = E.sell(b, A, q, T0, {pct: 100}); near(t.pnl, -0.0483, 0.001);
});
test('PnL before fees follows the price, and automatic exits sit where the chart shows them', () => {
  const b = E.newBook('practice', T0), q = {px: .001, sol: 100, liq: 1e9, pool: 1}; Object.assign(b.settings, {adv: true, auto_tp_pct: 50, auto_sl_pct: 20});
  E.buy(b, tok(A), 1, q, T0); near(b.orders[0].px, .0015); near(b.orders[1].px, .0008); const up = {...q, px: .00103};
  let v = E.view(b, {[A]: up}); near(TD.pnlPct(TD.book(v).positions[0]), 3, .001); assert.ok(TD.pnlPct(v.positions[0]) < 1);
  E.sell(b, A, up, T0, {pct: 50}); near(TD.pnlPct(TD.book(E.view(b, {[A]: up})).positions[0]), 3, .001); const t = E.sell(b, A, up, T0, {pct: 100}); near(t.gross_pct, 3, .001); near(TD.book(E.view(b, {})).closed[0].pnl_pct, 3, .001);
  near(b.cash, 10 + b.realized, 1e-9);
});
test('the profit shown is the profit a sale gives, also in a small pool', () => {
  const liq = 2 * 26 * 61, q = {px: 3.5e-6, sol: 61, liq, pool: 1}, b = E.newBook('practice', T0); E.settings(b, {fee_pct: 0, preset: {i: 0, b: {pri: 0, bribe: 0}, s: {pri: 0, bribe: 0}}}); q.pool = 0;
  E.buy(b, tok(A), 4, q, T0); near(E.view(b, {[A]: q}).positions[0].pnl, 0); const same = structuredClone(b); E.sell(same, A, q, T0, {pct: 100}); near(same.cash, 10, 1e-9);      // in and out costs nothing but fees
  for (const k of [.3, .8, 1.05, 1.47, 2, 5, 20, 200]) { const c = structuredClone(b), now = {...q, px: q.px * k, liq: liq * Math.sqrt(k)}, r = E.view(c, {[A]: now}).positions[0], t = E.sell(c, A, now, T0, {pct: 100}); near(t.sol, r.value, 1e-9); near(t.pnl, r.pnl, 1e-9);
    near(r.value, TD.worth(4 * k, 4, r.side), 1e-9); assert.ok(r.value <= 4 * k + 1e-9); if (k <= 1.5) near(r.value, 4 * k, 1e-9); assert.ok(r.value < r.side + 4) }
  const c = structuredClone(b), up = {...q, px: q.px * 1.3}; for (const pct of [25, 50, 100]) E.sell(c, A, up, T0, {pct}); near(c.cash, 10 + 1.2, 1e-6);      // selling in parts gives the same
});
test('bigger tips land faster', () => {
  const b = E.newBook('practice', T0), at = v => { E.settings(b, {preset: {i: 0, b: {pri: v / 2, bribe: v / 2}}}); return E.landing(b, 'b') };
  assert.deepEqual([at(.002), at(.02), at(.0002), at(0)], [.8, .3, 2.5, 3]); E.settings(b, {auto_delay: false, delay_s: 1.5}); assert.equal(E.landing(b, 'b'), 1.5);
});
test('a deposit adds money without changing profit', () => { const b = E.newBook('practice', T0); E.deposit(b, 5); assert.deepEqual([b.cash, b.funded], [15, 15]); assert.throws(() => E.deposit(b, -1), E.Reject); assert.throws(() => E.deposit(E.newBook('hard', T0), 1), E.Reject) });
test('prices in tab titles', () => {
  const f = TDSites.shown; const a = f('TWO $382K | Pump'); assert.deepEqual([a.v, a.lo, a.hi], [382000, 381500, 382500]); near(f('x $4.25M · Axiom').v, 4.25e6); near(f('CAT $0.0₃39 GMGN').v, .00039, 1e-9); near(f('CAT $1,234.5').v, 1234.5); assert.equal(f('Axiom'), null); assert.equal(f('$PEPE to $5coin'), null);
  assert.equal(TDSites.find(`https://trade.padre.gg/trade/solana/${A}`).key, A); for (const s of ['Axiom', 'GMGN', 'Pump.fun', 'Terminal']) assert.equal(TDSites.find(TDSites.link(s, A)).key, A);
});
test('pump.fun fee tiers fall as a coin grows', () => {
  const f = mc => E.poolFee({pad: 'pump.fun', supply: 1e9}, mc * 100 / 1e9, 100);
  assert.equal(f(100), 1.25); near(f(9820), .95); near(f(34380), .7); assert.equal(f(1e6), .3); assert.ok(f(20000) < f(12000));
  assert.equal(E.poolFee({pad: 'met-dbc', grad: false}, 1, 1), 1); assert.equal(E.poolFee({pad: 'met-dbc', grad: true}, 1, 1), .3);
});
test('hard mode: one claim a day, fixed costs, no resets', () => {
  const b = E.newBook('hard', T0); assert.equal(b.cash, 0); E.claim(b, T0); assert.equal(b.cash, 1);
  assert.throws(() => E.claim(b, T0 + 100), /23h 59m/); E.claim(b, T0 + 86400); assert.equal(b.cash, 2);
  E.settings(b, {fee_pct: 0, delay_s: 0, preset: {i: 0, b: {slip: 30, pri: 0, bribe: 0}}}); assert.deepEqual([b.settings.fee_pct, b.settings.delay_s, E.rules(b, 'b')], [1, .8, {slip: 30, pri: .001, bribe: .001}]); assert.throws(() => E.reset(b, 10, T0), E.Reject);
});
test('settings are checked', () => {
  const b = E.newBook('practice', T0), was = JSON.stringify(b), eight = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const s of [{fee_pct: 9}, {fee_pct: ''}, {active: 3}, {preset: {i: 5}}, {preset: {i: 0, buys: [1, 2, 3]}}, {preset: {i: 0, buys: [0, ...eight.slice(1)]}}, {preset: {i: 0, sells: [...eight.slice(1), 101]}}, {fee_pct: 2, preset: {i: 0, b: {slip: 99}}}]) assert.throws(() => E.settings(b, s), E.Reject);
  assert.equal(JSON.stringify(b), was);
  E.settings(b, {active: 1, preset: {i: 1, buys: eight.map(String), s: {bribe: '0.01'}}}); assert.deepEqual([b.settings.presets[1].buys, E.rules(b, 's').bribe, b.settings.presets[0].buys[0]], [eight, .01, .1]);
});
test('a wallet from the first version keeps its settings', () => {
  const b = E.newBook('practice', T0); b.settings = {priority_sol: .001, fee_pct: 2, max_impact_pct: 15, auto_tp_pct: 0, auto_sl_pct: 20, delay_s: 0, buys: [.2, .3, .4, .5], sells: [20, 40, 60, 100]}; E.upgrade(b);
  assert.deepEqual([b.settings.fee_pct, b.settings.adv, b.settings.auto_sl_pct, b.settings.presets[0].buys.slice(0, 4)], [2, true, 20, [.2, .3, .4, .5]]); assert.equal(b.settings.buys, undefined);
  E.buy(b, tok(A), 1, {px: .001, sol: 100, liq: 1e9}, T0); assert.equal(b.orders.length, 1); assert.deepEqual(E.upgrade(structuredClone(b)), b);
});

test('the coin is read from each site address', () => {
  const k = u => TDSites.find(u)?.key;
  assert.equal(k(`https://pump.fun/coin/${A}`), A); assert.equal(k(`https://pump.fun/coin/${A}?x=1`), A); assert.equal(k(`https://pump.fun/profile/${A}`), null); assert.equal(k('https://pump.fun/board'), null);
  assert.equal(k(`https://gmgn.ai/sol/token/${A}`), A); assert.equal(k(`https://gmgn.ai/sol/token/abc123_${A}`), A); assert.equal(k(`https://gmgn.ai/sol/address/${A}`), null); assert.equal(k('https://gmgn.ai/bsc/token/0x55d398326f99059ff775485246999027b3197955'), null);
  assert.equal(k(`https://axiom.trade/meme/${B}?chain=sol`), B); assert.equal(k(`https://axiom.trade/meme/${B}?chain=bnb`), null); assert.equal(k('https://axiom.trade/pulse?chain=sol'), null);
  assert.equal(TDSites.find(`https://pump.fun.evil.com/coin/${A}`), null);
});
test('a bonding curve address is worked out from the coin', async () => {
  assert.equal(await curveOf(B), '448jgNkBGQLKA1N2CXExvoXzjGh59MxNukTaXpVf4HhZ'); assert.notEqual(await curveOf(A), '448jgNkBGQLKA1N2CXExvoXzjGh59MxNukTaXpVf4HhZ');
  assert.deepEqual(TDSites.mentioned(`<a href="/x/${B}">${B}</a> So11111111111111111111111111111111111111112`), [B]);
});
test('names from strangers are escaped', () => { assert.equal(TD.esc('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;'); assert.equal(TD.price(0.0000123), '$0.0₄123') });
test('a busy or closed Jupiter address hands over to the other one', async () => {
  const was = globalThis.fetch, asked = []; const coin = 'So11111111111111111111111111111111111111112';
  globalThis.fetch = async url => { const {host} = new URL(url); asked.push(host); return host === 'lite-api.jup.ag' ? {ok: false, status: 429} : {ok: true, json: async () => ({[coin]: {usdPrice: 60, liquidity: 1}})} };
  try {
    const M = await import('../lib/market.js?handover'); await M.refresh([], 0);
    assert.equal(M.solUsd(), 60); assert.deepEqual(asked, ['lite-api.jup.ag', 'api.jup.ag']);
  } finally { globalThis.fetch = was }
});

test('callouts are read, shared between tabs, and a limit from GMGN is respected', async () => {
  const C = await import('../lib/calls.js'), was = globalThis.fetch, asked = [], rec = (ulid, ago, more = {}) => ({ulid, chain: 'sol', call_wallet: B, call_token: A, call_price: '0.001', call_mc: '1000000', token_price: '0.002', multiplier: '3', create_time: Date.now() - ago * 1000, token_symbol: 'AAA', is_safe: 'risk', is_kol: true, twitter_username: 'bob', current_holding_usd: '', call_thesis: {source_content: '你好', translation_content: {en: 'hello'}}, ...more});
  const c = C.read(rec('1', 5)); assert.deepEqual([c.supply, c.who, c.by, c.safe, c.hold, c.text, c.own], [1e9, '@bob', B, -1, null, 'hello', '你好']);
  for (const bad of [{call_token: 'x'}, {chain: 'bsc'}, {create_time: ''}, {ulid: null}]) assert.equal(C.read(rec('2', 5, bad)), null);
  assert.equal(C.read(rec('3', 5, {token_logo: 'javascript:alert(1)'})).icon, ''); assert.equal(C.read(rec('3', 5, {twitter_username: '<b>'})).who, B.slice(0, 4) + '…' + B.slice(-4));
  let answer = {ok: true, status: 200, headers: new Headers(), json: async () => ({code: 0, data: {list: [rec('1', 50), rec('2', 5)], next_page_token: 'more'}})};
  globalThis.fetch = async (url, o) => { asked.push([new URL(url), o]); return answer };
  try {
    let key = ''; const t = C.tracker(async () => key); assert.equal((await t.get()).state, 'setup'); assert.equal(asked.length, 0);
    key = 'k'; const [a, b] = await Promise.all([t.get(), t.get()]); assert.deepEqual(a.list.map(x => x.id), ['2', '1']); assert.equal(a.ver, b.ver); assert.equal(asked.length, 1);
    assert.equal(asked[0][0].origin, C.HOST); assert.equal(asked[0][1].headers['X-APIKEY'], 'k'); assert.match(asked[0][0].searchParams.get('timestamp'), /^\d{10}$/); assert.deepEqual(JSON.parse(asked[0][1].body), {chains: ['sol'], limit: 50});
    key = 'bad'; answer = {ok: false, status: 401, headers: new Headers(), json: async () => ({code: 401, error: 'AUTH_KEY_INVALID'})}; assert.equal((await t.get()).state, 'setup');
    await t.get(); assert.equal(asked.length, 2);      // stays quiet after a refusal
    answer = {ok: false, status: 429, headers: new Headers({'retry-after': '120'}), json: async () => ({error: 'RATE_LIMIT_BANNED'})}; await assert.rejects(C.call('k', {}), e => e.wait === 120 && !e.key);
  } finally { globalThis.fetch = was }
});
