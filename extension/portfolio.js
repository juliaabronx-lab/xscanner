/* The portfolio page. Shows what the background worker holds; every change goes through it. */
'use strict';
const {esc, price, usd, sol, pct, amt, money, cls, ago, now, ask, KIND, BRAND, TAG, ICON, LOGO, SOLM, Cards} = TD, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const S = {mode: location.hash === '#hard' ? 'hard' : 'practice', b: null, rows: [], rate: null, per: 'MAX', tab: 'positions', welcome: location.hash === '#welcome', busy: false};
const UI = {unit: 'sol', card: {}, theme: 'armory', cur: 'USD', fx: {}, feel: true}, sheet = new CSSStyleSheet(); sheet.replaceSync(TD.CSS); document.adoptedStyleSheets = [sheet];
document.body.insertAdjacentHTML('beforeend', TD.DEFS); document.title = `Portfolio · ${BRAND}`; $('#brand').innerHTML = `${LOGO(26)}${BRAND}<small>${TAG}</small>`; $('.x').innerHTML = ICON.x;
const WIN = location.search === '?window' && parent !== window; if (WIN) { document.documentElement.classList.add('win'); ask('inside', {say: 'ready'}).catch(() => {}) }
/** In the small window: close it, back to the coin. */
const shut = () => ask('inside', {say: 'shut'}).catch(() => {});
const LK = () => TD.LOOKS[UI.theme], dress = () => { UI.theme = TD.look(UI.theme); document.body.className = `lp t-${UI.theme}${UI.feel ? ' bo' : ''}`; Cards.font(UI.theme) };
const saveUI = async () => { const d = await chrome.storage.local.get('ui'); await chrome.storage.local.set({ui: {...d.ui, unit: UI.unit, card: UI.card, cur: UI.cur, shareK: UI.shareK}}); if (S.b) paint() };
const ctx = {root: document.body, ui: UI, saveUI, toast, rate: () => S.rate, trades: () => S.rows, tag: () => TAG + (S.mode === 'hard' ? ' · Hard' : '')}, cash = (v, plus) => money(v, UI.unit, S.rate, plus);

function toast(msg, kind = '') { const d = document.createElement('div'); d.className = 'toast ' + kind; d.innerHTML = ICON[kind === 'bad' ? 'x' : 'ok'] + `<span>${esc(msg)}</span>`; $('#toasts').append(d); setTimeout(() => d.remove(), 4500) }
async function load() {
  if (document.hidden && S.b) return; const mode = S.mode;
  try { const [l, t] = await Promise.all([ask('live', {mode}), ask('trades', {mode})]); if (mode !== S.mode) return; S.b = TD.book(l.book); S.rows = t.rows; S.rate = l.sol_usd ?? S.rate; paint() } catch (e) { if (!S.b) $('#main').innerHTML = `<p class="empty">${esc(e.message)}</p>` }
}
async function act(op, body = {}, done) { if (S.busy) return; S.busy = true; try { await ask(op, {mode: S.mode, rid: crypto.randomUUID(), ...body}); await load(); done?.() } catch (e) { toast(e.message, 'bad') } finally { S.busy = false } }

// ------------------------------------------------------------ page
const dead = new Set(), table = (heads, rows, empty) => rows.length ? `<table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<div class="empty">${empty}</div>`;
const icon = (d, v, i, l) => `<button type="button" class="ib" data-${d}="${esc(v)}" title="${l}" aria-label="${l}">${ICON[i]}</button>`, tint = (v, t) => `<span class="${cls(v)}">${t}</span>`;
const coin = (o, sub = '') => `<span class="tk">${o.icon && !dead.has(o.icon) ? `<img class="pic" src="${esc(o.icon)}" alt="" referrerpolicy="no-referrer" data-ch="${esc((o.symbol || '?')[0])}">` : `<span class="pic">${esc((o.symbol || '?')[0])}</span>`}<span><a href="https://pump.fun/coin/${esc(o.mint)}" data-coin="${esc(o.mint)}">${esc(o.symbol)}</a>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
const pnl = (v, p) => tint(v, `${cash(v, true)}<small class="${cls(v)}">${pct(p)}</small>`);
document.addEventListener('error', e => { if (e.target.matches?.('img.pic')) { const s = document.createElement('span'); s.className = 'pic'; s.textContent = e.target.dataset.ch; dead.add(e.target.getAttribute('src')); e.target.replaceWith(s) } }, true);
const TABLES = {
  positions: b => table(['Token', 'Bought', 'Sold', 'Remaining', 'PnL', 'Action'], b.positions.map(p => [coin(p, `Entry ${TD.cap(p.entry || p.avg, p.supply)}`), cash(p.bought), cash(p.sold), `${cash(p.value)}<small>${TD.qty(p.qty)}</small>`, pnl(p.pnl, TD.pnlPct(p)), `<span class="act">${icon('review', p.mint, 'card', 'See on chart')}${icon('share', p.mint, 'up', 'Share PnL')}<button type="button" class="pill" data-sellall="${esc(p.mint)}">Sell all</button></span>`]), '<b>No open positions</b>Coins you buy show up here with live PnL.')
    + (b.closed.length ? `<h3 class="past">Sold</h3>${TABLES.history(b, 10)}` : ''),
  orders: b => table(['Token', 'Order', 'Trigger', 'Placed', 'Action'], b.orders.map(o => [coin(o), TD.orderText(o) + (o.note ? `<small class="down">${esc(o.note)}</small>` : ''), TD.orderAt(o), ago(now() - o.created) + ' ago', `<button type="button" class="pill n" data-cancel="${esc(o.id)}">Cancel</button>`]), '<b>No open orders</b>They fill while your browser is open.'),
  history: (b, n = 100) => table(['Token', 'Bought', 'Sold', 'Held', 'PnL', 'Action'], [...b.closed].reverse().slice(0, n).map(c => [coin(c, ago(now() - c.closed) + ' ago'), cash(c.bought), cash(c.sold), ago(c.closed - c.opened), pnl(c.pnl, c.pnl_pct), `<span class="act">${icon('reviewclosed', c.id, 'card', 'See on chart')}${icon('shareclosed', c.id, 'up', 'Share PnL')}</span>`]), '<b>Nothing closed yet</b>Finished trades show up here.'),
  trades: () => table(['Token', 'Type', 'Amount', 'Price', 'Slippage', 'Fees', 'PnL after fees', 'Age'], S.rows.slice(0, 150).map(t => [coin(t), tint(t.side === 'buy' ? 1 : -1, (t.side === 'buy' ? 'Buy' : 'Sell') + (t.kind === 'market' ? '' : ' · ' + KIND[t.kind])), cash(t.sol), price(t.fill), pct(t.slip_pct ?? t.impact_pct, false), cash(t.fees), t.side === 'sell' ? pnl(t.pnl, t.pnl_pct) : '–', ago(now() - t.ts)]), '<b>No trades yet</b>Every fill is listed here with its real cost.'),
};
let painted = '', fx = null;
const rates = () => ask('rates').then(r => { fx = r; TD.currency(UI, fx); if (S.b) paint() }).catch(() => {});
$('#cur').addEventListener('change', e => { TD.pickCurrency(UI, e.target.value); TD.currency(UI, fx); saveUI() });
function paint() {
  const b = S.b, hard = S.mode === 'hard'; $$('.mode button').forEach(x => { x.classList.toggle('on', x.dataset.mode === S.mode); x.setAttribute('aria-pressed', x.dataset.mode === S.mode) }); $('#unit').innerHTML = ICON.swap + TD.unitName(UI.unit); const k = UI.unit + TD.cur.code + !!fx; if ($('#cur').dataset.k !== k) { $('#cur').dataset.k = k; $('#cur').innerHTML = TD.currencies(UI, fx) }
  const s = b.stats, total = b.equity - b.funded, wait = b.last_claim + 86400 - now(), claimed = b.last_claim && wait > 0, row = (l, v, c = '') => `<span><small>${l}</small><b class="${c}">${v}</b></span>`, big = row;
  const from = now() - Cards.SPAN[S.per], t = Cards.totals(S.rows, from), real = S.per === 'MAX' ? b.realized : t.pnl, done = b.closed.filter(c => c.closed >= from), n = f => done.filter(c => f(c.pnl_pct)).length, win = n(v => v > 0), best = done.length ? Math.max(...done.map(c => c.pnl_pct)) : null;
  const html = (S.welcome ? `<section class="card welcome"><div><h2>Ready to trade with play money</h2><ol><li>Open a coin on Axiom, GMGN, Pump.fun or Terminal. Reload the page if it was already open.</li><li>Buy and sell in the ${BRAND} panel. Drag it by its top bar.</li><li>Come back here for your results.</li></ol><p>The sites' own buy and sell buttons still use real money.</p><p>To get prices, ${BRAND} sends the addresses of coins you open or hold to Jupiter and DexScreener. Your trades and balance stay in this browser. <a href="${TD.PRIVACY}" target="_blank" rel="noopener">Privacy policy</a></p></div><button type="button" class="cta" data-do="hello">Got it</button></section>` : '')
    + `<div class="head"><h1>Portfolio</h1><div class="per">${Object.keys(Cards.SPAN).map(k => `<button type="button" data-per="${k}" class="${k === S.per ? 'on' : ''}">${k}</button>`).join('')}</div><button type="button" class="btn" data-do="csv">${ICON.down}Export trades</button><button type="button" class="btn" data-do="backup">Backup</button>${hard ? `<button type="button" class="btn ${claimed ? '' : 'on'}" data-do="claim" ${claimed ? 'disabled' : ''}>${claimed ? `Next claim in ${ago(wait)}` : 'Claim 1 SOL'}</button>` : '<button type="button" class="btn" data-do="deposit">Deposit</button><button type="button" class="btn" data-do="reset">Reset</button>'}</div>
    <div class="duo"><section class="card hero"><small>Balance</small><div class="big">${cash(b.equity)}</div><p>${tint(total, cash(total, true))} since you started${b.funded && total ? `, ${total > 0 ? 'up' : 'down'} ${pct(Math.abs(total / b.funded * 100), false)}` : ''}</p>
      <div class="mini">${row('Available', cash(b.cash))}${row('In orders', cash(b.reserved))}${row('Open profit', cash(b.open_pnl, true), cls(b.open_pnl))}${row(S.per === 'MAX' ? 'Profit taken' : `Profit taken, ${S.per}`, cash(real, true), cls(real))}${row('Fees paid', cash(b.fees))}</div>${b.unpriced ? `<p>${b.unpriced} without a live price, counted at cost.</p>` : ''}${curve(b, from)}</section>
    <div class="side"><section class="card"><h2>Results<button type="button" class="ib" data-do="sharepnl" title="Share" aria-label="Share performance">${ICON.up}</button></h2><div class="k">${big('Win rate', done.length ? pct(win / done.length * 100, false) : '–')}${big('Best coin', best == null ? '–' : pct(best), cls(best))}${big('Coins sold', done.length)}${big('Average hold', s.avg_held_s != null ? ago(s.avg_held_s) : '–')}${big('Buys', t.buys)}${big('Sells', t.sells)}</div></section>
    <section class="card"><h2>${new Date().toLocaleString('en-US', {month: 'long'})}<button type="button" class="ib" data-do="cal" title="PnL calendar" aria-label="Open the PnL calendar">${ICON.cal}</button></h2>${month(b)}</section></div></div>
    <div class="dist">${[['Over 500%', n(v => v > 500)], ['200% to 500%', n(v => v > 200 && v <= 500)], ['0% to 200%', n(v => v > 0 && v <= 200)], ['0% to -50%', n(v => v <= 0 && v >= -50), 1], ['Below -50%', n(v => v < -50), 1]].map(([l, v, r]) => `<div class="card"><span>${l}</span><b class="${v ? r ? 'down' : 'up' : 'dim'}">${v}</b></div>`).join('')}</div>
    <section class="list"><div class="tabs">${[['positions', 'Active Positions', b.positions.length], ['orders', 'Orders', b.orders.length], ['history', 'History'], ['trades', 'Trades']].map(([k, l, c]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}${c ? ` <span class="dim">${c}</span>` : ''}</button>`).join('')}</div><div class="scroll">${TABLES[S.tab](b)}</div></section>`;
  if (html !== painted) { painted = html; TD.patch($('#main'), html) }
}
/** This month at a glance. A day with trades opens the calendar. */
function month(b) {
  const today = TD.dayOf(now()), [Y, M] = today.split('-').map(Number), days = Array.from({length: new Date(Y, M, 0).getDate()}, (_, i) => `${today.slice(0, 8)}${String(i + 1).padStart(2, '0')}`), top = Math.max(1e-9, ...days.map(d => Math.abs(b.daily[d] || 0)));
  return `<div class="mc">${'<i></i>'.repeat((new Date(Y, M - 1, 1).getDay() + 6) % 7)}${days.map((d, i) => { const v = b.daily[d] || 0, on = Math.abs(v) > 1e-12; return `<button type="button" data-do="cal" class="${d === today ? 'today' : ''}" ${on ? `style="background:color-mix(in srgb,var(--${v > 0 ? 'up' : 'down'}) ${Math.round(18 + 42 * Math.sqrt(Math.abs(v) / top))}%,var(--bg2))" title="${v > 0 ? '+' : ''}${sol(v)} SOL"` : 'disabled'}>${i + 1}</button>` }).join('')}</div>`;
}
/** Realized profit added up over the chosen time. */
function curve(b, from) {
  const sells = S.rows.filter(t => t.side === 'sell' && t.ts >= from).reverse(); if (sells.length < 2) return '<div class="empty"><b>No curve yet</b>Sell twice in this period to see it.</div>';
  let sum = S.per === 'MAX' ? b.realized - sells.reduce((a, t) => a + t.pnl, 0) : 0; const v = [sum, ...sells.map(t => sum += t.pnl)], lo = Math.min(0, ...v), hi = Math.max(0, ...v), y = x => 172 - (x - lo) / (hi - lo || 1) * 164, up = v.at(-1) >= 0, c = up ? LK().up : LK().down, pts = v.map((x, i) => `${(i / (v.length - 1) * 600).toFixed(1)},${y(x).toFixed(1)}`).join(' ');
  return `<svg class="curve" viewBox="0 0 600 178" preserveAspectRatio="none" role="img" aria-label="Realized profit, now ${sol(v.at(-1))} SOL"><defs><linearGradient id="cv" x1="0" y1="${up ? 0 : 1}" x2="0" y2="${up ? 1 : 0}"><stop stop-color="${c}" stop-opacity=".4"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><polygon points="0,${y(0)} ${pts} 600,${y(0)}" fill="url(#cv)"/><line x1="0" x2="600" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

// ------------------------------------------------------------ dialogs
function dialog(html, wide) { $('#dlg').classList.toggle('wide', !!wide); $('#dlgBody').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal() }
/** Look back at a trade: the coin's chart with every buy and sell on it. */
async function review(d) {
  dialog(`<h2>${esc(d.symbol)} <span class="num ${cls(d.pnl)}">${pct(d.pct)}</span></h2><p>Paid ${sol(d.bought)} SOL, ${d.open ? 'worth' : 'got back'} ${sol(d.back)} SOL, held ${ago((d.to || now()) - d.from)}.</p><div id="tv"><p class="empty">Loading chart…</p></div>`, true);
  const box = $('#tv');
  try {
    const to = d.to || Math.floor(now()), r = await ask('candles', {mint: d.mint, from: d.from, to}), mine = S.rows.filter(t => t.mint === d.mint && t.ts >= d.from - 2 && t.ts <= to + 2).reverse();
    if (!box.isConnected) return; if (r.rows.length < 2) { box.innerHTML = '<p class="empty">No chart data for this trade.</p>'; return }
    box.innerHTML = ''; const L = LightweightCharts, k = d.supply || 1, tz = t => t - new Date(t * 1000).getTimezoneOffset() * 60, fmt = v => d.supply ? usd(v) : price(v);
    const c = L.createChart(box, {autoSize: true, layout: {background: {color: 'transparent'}, textColor: '#8f957f', fontFamily: LK().font, fontSize: 11}, grid: {vertLines: {color: '#ffffff0d'}, horzLines: {color: '#ffffff0d'}}, rightPriceScale: {borderColor: '#ffffff1a'}, timeScale: {borderColor: '#ffffff1a', timeVisible: true, secondsVisible: r.sec < 60}, localization: {priceFormatter: fmt}});
    const s = c.addSeries(L.CandlestickSeries, {upColor: LK().up, downColor: LK().down, wickUpColor: LK().up, wickDownColor: LK().down, borderVisible: false, lastValueVisible: false, priceLineVisible: false, priceFormat: {type: 'custom', formatter: fmt, minMove: 1e-12}});
    s.setData(r.rows.map(x => ({time: tz(x.time), open: x.open * k, high: x.high * k, low: x.low * k, close: x.close * k})));
    const at = ts => tz((r.rows.findLast(x => x.time <= ts) || r.rows[0]).time);
    L.createSeriesMarkers(s, mine.map(t => ({time: at(t.ts), position: t.side === 'buy' ? 'belowBar' : 'aboveBar', shape: t.side === 'buy' ? 'arrowUp' : 'arrowDown', color: t.side === 'buy' ? LK().up : LK().down, text: t.side === 'buy' ? 'B ' + sol(t.sol) : 'S ' + pct(t.pnl_pct)})).sort((a, b) => a.time - b.time));
    const span = Math.max(60, to - d.from), i = r.rows.findIndex(x => x.time >= d.from - span * .4), j = r.rows.findLastIndex(x => x.time <= to + span * .4); c.timeScale().setVisibleLogicalRange({from: Math.max(0, i) - 3, to: Math.max(j, i + 20) + 3});
  } catch (e) { if (box.isConnected) box.innerHTML = `<p class="empty">${esc(e.message)}</p>` }
}
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) };
/** The way back to the coin: the trading tab that is already open, and this page closes behind it. */
async function where() { if (WIN) return; const w = await ask('back').catch(() => null); $('#back').hidden = !w; if (w) $('#back').innerHTML = `${ICON.left}Back to ${esc(w.symbol || w.site)}` }
const DO = {
  back: async () => { if (!(await ask('go')).ok) return where(); const t = await chrome.tabs.getCurrent(); if (t) chrome.tabs.remove(t.id) },
  hello: () => { S.welcome = false; history.replaceState(null, '', location.pathname); paint() },
  unit: () => { UI.unit = UI.unit === 'usd' ? 'sol' : 'usd'; saveUI() },
  cal: () => Cards.calendar(ctx, () => S.b), sharepnl: () => Cards.share(ctx, k => Cards.period(S.rows, k), {periods: true}),
  claim: () => act('claim', {}, () => toast('1 paper SOL added', 'good')),
  deposit: () => dialog('<h2>Add paper SOL</h2><p>Your trades and history stay as they are.</p><label class="f">Amount<input id="depSol" type="number" step="any" value="10"></label><div class="row"><button type="button" class="cta" data-do="deposit2">Deposit</button></div>'),
  deposit2: () => act('deposit', {sol: $('#depSol').value}, () => { $('#dlg').close(); toast('Paper SOL added', 'good') }),
  reset: () => dialog('<h2>Start again?</h2><p>This clears your practice positions, orders and history. It cannot be undone.</p><label class="f">New balance in paper SOL<input id="resetSol" type="number" step="any" value="10"></label><div class="row"><button type="button" class="cta q" data-do="close">Keep it</button><button type="button" class="cta r" data-do="reset2">Reset</button></div>'),
  reset2: () => act('reset', {sol: $('#resetSol').value}, () => { $('#dlg').close(); toast('Practice balance reset', 'good') }),
  csv: () => {
    const cols = ['ts', 'side', 'kind', 'symbol', 'mint', 'sol', 'qty', 'px', 'fill', 'impact_pct', 'slip_pct', 'fees', 'pnl', 'pnl_pct'], cell = v => { v = String(v ?? ''); if (/^[=+@\t\r]|^-(?![\d.])/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v };
    save(new Blob([['time', ...cols.slice(1)].join(',') + '\n' + S.rows.map(t => cols.map(c => cell(c === 'ts' ? new Date(t.ts * 1000).toISOString() : t[c])).join(',')).join('\n')], {type: 'text/csv'}), `paper-trades-${S.mode}.csv`);
  },
  backup: () => dialog('<h2>Backup</h2><p>Everything is kept in this browser only. Removing the extension deletes it, so save a copy first or to move to another computer.</p><div class="row"><button type="button" class="cta q" data-do="pick">Open a copy</button><button type="button" class="cta" data-do="savebackup">Save a copy</button></div>'),
  savebackup: async () => { try { save(new Blob([JSON.stringify(await ask('export'))], {type: 'application/json'}), BRAND.toLowerCase() + '-backup.json') } catch (e) { toast(e.message, 'bad') } },
  pick: () => $('#file').click(), close: () => $('#dlg').close(),
  import: () => act('import', {data: S.pending}, () => { S.pending = null; $('#dlg').close(); toast('Backup opened', 'good') }),
};
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; let data; try { data = JSON.parse(await f.text()) } catch { return toast(`That file isn't a ${BRAND} backup.`, 'bad') }
  S.pending = data; dialog('<h2>Replace what is here?</h2><p>Both modes in this browser will be replaced by the copy.</p><div class="row"><button type="button" class="cta q" data-do="close">Keep what I have</button><button type="button" class="cta" data-do="import">Replace</button></div>');
});
// links to a site or a coin use the trading tab that is open; without one they open right here
document.addEventListener('click', async e => {
  const a = e.target.closest('a[data-site],a[data-coin]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault();
  const r = await ask('go', {site: a.dataset.site, mint: a.dataset.coin}).catch(() => null); if (r?.ok) return WIN && shut(); if (!WIN) location.href = a.href;
});
if (WIN) document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#dlg').open) shut() });
addEventListener('hashchange', () => { where(); const m = {'#hard': 'hard', '#practice': 'practice'}[location.hash]; if (m && m !== S.mode) { S.mode = m; load() } });
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t || t.disabled || t.closest('.ov')) return; const d = t.dataset, b = S.b, held = m => b.positions.find(p => p.mint === m), past = id => b.closed.find(c => c.id === id);
  if (d.mode) { S.mode = d.mode; load() } else if (d.do) DO[d.do](); else if (d.tab) { S.tab = d.tab; paint() } else if (d.per) { S.per = d.per; paint() }
  else if (d.sellall) act('sell', {mint: d.sellall, pct: 100}, () => toast('Sold', 'good')); else if (d.cancel) act('cancel', {id: d.cancel}, () => toast('Order cancelled'));
  else if (d.review) { const p = held(d.review); if (p) review({...p, open: true, pct: TD.pnlPct(p), back: p.value + p.sold, from: p.opened}) }
  else if (d.reviewclosed) { const c = past(d.reviewclosed); if (c) review({...c, pct: c.pnl_pct, back: c.sold, from: c.opened, to: c.closed}) }
  else if (d.share) { let p = held(d.share); Cards.share(ctx, () => Cards.position(p = held(d.share) || p)) } else if (d.shareclosed) { const c = past(d.shareclosed); if (c) Cards.share(ctx, () => Cards.position({...c, closed: true, ended: c.closed})) }
});
dress(); chrome.storage.local.get('ui').then(d => { TD.fees = !!d.ui?.fees; for (const k of ['unit', 'card', 'theme', 'cur', 'fx', 'shareK']) if (d.ui?.[k]) UI[k] = d.ui[k]; UI.feel = d.ui?.feel !== false; Cards.tidy(UI); dress(); rates(); load() }); setInterval(rates, 36e5);
chrome.storage.onChanged.addListener((c, area) => { const n = area === 'local' && c.ui?.newValue; if (!n) return; const was = UI.theme; for (const k of ['unit', 'theme', 'cur', 'fx']) if (n[k]) UI[k] = n[k]; const feel = n.feel !== false, swap = feel !== UI.feel; UI.feel = feel; TD.currency(UI, fx); if (was !== UI.theme || swap) { painted = ''; dress() } if (S.b) paint() }); setInterval(() => { load(); if (!document.hidden) where() }, 2000); document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); where() } }); where();
document.addEventListener('pointerdown', e => { if (UI.feel && e.target.closest('button:not(:disabled)')) TD.tap() }, true);
