/* The portfolio page. Shows what the background worker holds; every change goes through it. */
'use strict';
const {esc, price, usd, sol, pct, cls, ago, now, ask, KIND, BRAND} = TD, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const S = {mode: location.hash === '#hard' ? 'hard' : 'practice', b: null, rows: [], cal: null, welcome: location.hash === '#welcome', busy: false};

function toast(msg, kind = '') { const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; $('#toasts').append(d); setTimeout(() => d.remove(), 4500) }
async function load() {
  if (document.hidden && S.b) return; const mode = S.mode;
  try { const [l, t] = await Promise.all([ask('live', {mode}), ask('trades', {mode})]); if (mode !== S.mode) return; S.b = l.book; S.rows = t.rows; paint() } catch (e) { if (!S.b) $('#main').innerHTML = `<p class="empty">${esc(e.message)}</p>` }
}
async function act(op, body = {}, done) { if (S.busy) return; S.busy = true; try { await ask(op, {mode: S.mode, rid: crypto.randomUUID(), ...body}); await load(); done?.() } catch (e) { toast(e.message, 'bad') } finally { S.busy = false } }

// ------------------------------------------------------------ page
const table = (heads, rows, empty) => rows.length ? `<div class="scroll"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty">${empty}</div>`;
const tint = (v, t) => `<span class="${cls(v)}">${t}</span>`, btn = (d, v, l) => `<button type="button" class="link" data-${d}="${esc(v)}">${l}</button>`;
const coin = o => `<a href="https://pump.fun/coin/${esc(o.mint)}" target="_blank" rel="noopener">${esc(o.symbol)}</a>`;
let painted = '';
function paint() {
  const b = S.b, hard = S.mode === 'hard'; document.body.dataset.mode = S.mode; $$('.mode button').forEach(x => { x.classList.toggle('on', x.dataset.mode === S.mode); x.setAttribute('aria-pressed', x.dataset.mode === S.mode) });
  const s = b.stats, total = b.equity - b.funded, wait = b.last_claim + 86400 - now(), tile = (l, v, c = '') => `<div><small>${l}</small><b class="${c}">${v}</b></div>`;
  const html = (S.welcome ? `<section class="box welcome"><div><h2>You're ready to practise</h2><ol><li>Open a coin on Axiom, GMGN or Pump.fun. Reload the page if it was already open.</li><li>Use the ${BRAND} panel to buy and sell. Drag it by its top bar.</li><li>Come back here for your results.</li></ol><p class="hint">The panel uses play money. The sites' own buy and sell buttons still use real money.</p></div><button type="button" class="btn main" data-do="hello">Got it</button></section>` : '')
    + `<div class="head"><div><h1>${hard ? 'Hard mode' : 'Practice'} balance</h1><div class="huge">${sol(b.equity)} SOL</div><span class="num ${cls(total)}">${sol(total, 1)} SOL (${pct(b.funded ? total / b.funded * 100 : null)}) all time</span></div>
    <div class="acts">${hard ? `<button type="button" class="btn main" data-do="claim" ${b.last_claim && wait > 0 ? 'disabled' : ''}>${b.last_claim && wait > 0 ? `Next claim in ${ago(wait)}` : 'Claim 1 paper SOL'}</button>` : '<button type="button" class="btn" data-do="reset">Reset balance</button>'}<button type="button" class="btn" data-do="csv">Download trades</button><button type="button" class="btn" data-do="backup">Backup</button></div></div>
    ${b.unpriced ? `<p class="hint" style="margin:0 0 10px">${b.unpriced} coin${b.unpriced > 1 ? 's have' : ' has'} no live price right now, so ${b.unpriced > 1 ? 'they are' : 'it is'} counted at cost.</p>` : ''}
    <div class="tiles">${tile('Free', sol(b.cash))}${tile('In orders', sol(b.reserved))}${tile('Open profit', sol(b.open_pnl, 1), cls(b.open_pnl))}${tile('Closed profit', sol(b.realized, 1), cls(b.realized))}${tile('Win rate', s.closed ? `${pct(s.win_rate, false)} of ${s.closed}` : '–')}${tile('Average win', sol(s.avg_win, 1))}${tile('Average loss', sol(s.avg_loss))}${tile('Profit factor', s.profit_factor?.toFixed(2) ?? '–')}${tile('Worst drop', sol(-s.drawdown))}${tile('Average hold', s.avg_held_s != null ? ago(s.avg_held_s) : '–')}${tile('Best trade', b.closed.length ? sol(Math.max(...b.closed.map(c => c.pnl)), 1) : '–')}${tile('Fees paid', sol(b.fees))}</div>
    <div class="two"><div class="box"><h2>Closed profit over time</h2>${curve(b)}</div><div class="box">${calendar(b)}</div></div>
    <div class="box"><h2>Open positions</h2>${table(['Coin', 'Worth (SOL)', 'Paid', 'Entry', 'Now', 'Profit', '', ''], b.positions.map(p => [coin(p), sol(p.value), sol(p.bought), TD.cap(p.avg, p.supply), p.px ? TD.cap(p.px, p.supply) : '–', tint(p.pnl, `${sol(p.pnl, 1)} (${pct(TD.pnlPct(p))})`), btn('review', p.mint, 'Review'), btn('sellall', p.mint, 'Sell all')]), '<b>No open positions</b>Coins you buy show up here with live profit.')}</div>
    <div class="box"><h2>Waiting orders</h2>${table(['Coin', 'Order', 'Trigger', 'Placed', ''], b.orders.map(o => [coin(o), TD.orderText(o) + (o.note ? `<br><small class="down">${esc(o.note)}</small>` : ''), TD.orderAt(o), ago(now() - o.created) + ' ago', btn('cancel', o.id, 'Cancel')]), '<b>No waiting orders</b>They fill while your browser is open.')}</div>
    <div class="box"><h2>Closed positions</h2>${table(['Coin', 'Paid', 'Got back', 'Profit', 'Held', '', ''], [...b.closed].reverse().slice(0, 50).map(c => [coin(c), sol(c.bought), sol(c.sold), tint(c.pnl, `${sol(c.pnl, 1)} (${pct(c.pnl_pct)})`), ago(c.closed - c.opened), btn('reviewclosed', c.id, 'Review'), btn('share', c.id, 'Share')]), '<b>Nothing closed yet</b>Finished trades show up here.')}</div>
    <div class="box"><h2>All trades</h2>${table(['When', 'Coin', 'Trade', 'SOL', 'Price', 'Slippage', 'Fees', 'Profit'], S.rows.slice(0, 100).map(t => [ago(now() - t.ts) + ' ago', coin(t), tint(t.side === 'buy' ? 1 : -1, (t.side === 'buy' ? 'Buy' : 'Sell') + (t.kind === 'market' ? '' : ' · ' + KIND[t.kind])), sol(t.sol), price(t.fill), pct(t.slip_pct ?? t.impact_pct, false), sol(t.fees), t.side === 'sell' ? tint(t.pnl, `${sol(t.pnl, 1)} (${pct(t.pnl_pct)})`) : '']), '<b>No trades yet</b>Every fill is listed here with its real cost.')}</div>`;
  if (html !== painted) { const y = scrollY, f = document.activeElement, k = f?.closest?.('#main') && Object.entries(f.dataset)[0]; painted = html; $('#main').innerHTML = html; scrollTo(0, y); if (k) $(`#main [data-${k[0]}="${CSS.escape(k[1])}"]`)?.focus({preventScroll: true}) }
}
function curve(b) {
  let sum = b.realized - b.closed.reduce((a, c) => a + c.pnl, 0); const v = [sum, ...b.closed.map(c => sum += c.pnl)]; if (v.length < 3) return '<div class="empty">Close two positions to see your curve.</div>';
  const lo = Math.min(0, ...v), hi = Math.max(0, ...v), y = x => 200 - (x - lo) / (hi - lo || 1) * 190, pts = v.map((x, i) => `${(i / (v.length - 1) * 600).toFixed(1)},${y(x).toFixed(1)}`).join(' ');
  return `<svg class="curve" viewBox="0 0 600 210" preserveAspectRatio="none" role="img" aria-label="Closed profit, now ${sol(v.at(-1))} SOL"><line x1="0" x2="600" y1="${y(0)}" y2="${y(0)}" stroke="#3a4047" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/><polyline points="${pts}" fill="none" stroke="${v.at(-1) >= 0 ? '#3fcf8e' : '#ff6675'}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><small>High ${sol(hi, 1)}, low ${sol(lo, 1)}, now ${sol(v.at(-1), 1)} SOL</small>`;
}
function calendar(b) {
  const today = new Date().toISOString().slice(0, 10), m = S.cal ||= today.slice(0, 7), [Y, M] = m.split('-').map(Number), n = new Date(Date.UTC(Y, M, 0)).getUTCDate(), lead = (new Date(Date.UTC(Y, M - 1, 1)).getUTCDay() + 6) % 7; let sum = 0, cells = '';
  for (let d = 1; d <= n; d++) { const k = `${m}-${String(d).padStart(2, '0')}`, v = b.daily[k]; if (v != null) sum += v; cells += `<div class="${v > 0 ? 'g' : v < 0 ? 'l' : ''} ${k === today ? 't' : ''}">${d}${v != null ? `<b class="${cls(v)}">${sol(v, 1)}</b>` : ''}</div>` }
  return `<h2><span>${new Date(Date.UTC(Y, M - 1, 1)).toLocaleString('en', {month: 'long', year: 'numeric', timeZone: 'UTC'})} <span class="num ${cls(sum)}">${sol(sum, 1)}</span></span><span class="calnav"><button type="button" class="icon" data-cal="-1" aria-label="Previous month">‹</button><button type="button" class="icon" data-cal="1" aria-label="Next month">›</button></span></h2><div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}${'<i></i>'.repeat(lead)}${cells}</div><small>Days are in UTC.</small>`;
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
    const c = L.createChart(box, {autoSize: true, layout: {background: {color: 'transparent'}, textColor: '#979ca3', fontFamily: 'GeistMono, monospace', fontSize: 11}, grid: {vertLines: {color: '#1f2328'}, horzLines: {color: '#1f2328'}}, rightPriceScale: {borderColor: '#272c32'}, timeScale: {borderColor: '#272c32', timeVisible: true, secondsVisible: r.sec < 60}, localization: {priceFormatter: fmt}});
    const s = c.addSeries(L.CandlestickSeries, {upColor: '#3fcf8e', downColor: '#ff6675', wickUpColor: '#3fcf8e', wickDownColor: '#ff6675', borderVisible: false, lastValueVisible: false, priceLineVisible: false, priceFormat: {type: 'custom', formatter: fmt, minMove: 1e-12}});
    s.setData(r.rows.map(x => ({time: tz(x.time), open: x.open * k, high: x.high * k, low: x.low * k, close: x.close * k})));
    const at = ts => tz((r.rows.findLast(x => x.time <= ts) || r.rows[0]).time);
    L.createSeriesMarkers(s, mine.map(t => ({time: at(t.ts), position: t.side === 'buy' ? 'belowBar' : 'aboveBar', shape: t.side === 'buy' ? 'arrowUp' : 'arrowDown', color: t.side === 'buy' ? '#3fcf8e' : '#ff6675', text: t.side === 'buy' ? 'B ' + sol(t.sol) : 'S ' + pct(t.pnl_pct)})).sort((a, b) => a.time - b.time));
    const span = Math.max(60, to - d.from), i = r.rows.findIndex(x => x.time >= d.from - span * .4), j = r.rows.findLastIndex(x => x.time <= to + span * .4); c.timeScale().setVisibleLogicalRange({from: Math.max(0, i) - 3, to: Math.max(j, i + 20) + 3});
  } catch (e) { if (box.isConnected) box.innerHTML = `<p class="empty">${esc(e.message)}</p>` }
}
async function share(d) {
  dialog('<h2>Share this trade</h2><canvas id="cv" width="1200" height="675"></canvas><div class="row"><button type="button" class="btn main wide" data-do="saveimg">Save picture</button><button type="button" class="btn wide" data-do="copyimg">Copy picture</button></div>');
  await Promise.all(['500 28px Geist', '700 28px Geist'].map(f => document.fonts.load(f))); const x = $('#cv')?.getContext('2d'); if (!x) return; const c = d.pnl >= 0 ? '#1d8a5b' : '#c43a4a';
  x.fillStyle = '#efe5cd'; x.fillRect(0, 0, 1200, 675); x.strokeStyle = '#15171a14'; x.lineWidth = 2; for (let y = 45; y < 675; y += 45) { x.beginPath(); x.moveTo(0, y); x.lineTo(1200, y); x.stroke() }
  x.strokeStyle = c + '26'; x.lineWidth = 46; x.lineCap = 'round'; for (const [a, b, e, f] of [[800, 210, 1130, 210], [850, 320, 1080, 320], [885, 210, 885, 560], [1045, 210, 1045, 560]]) { x.beginPath(); x.moveTo(a, b); x.lineTo(e, f); x.stroke() }
  const t = (font, color, s, px, py, w) => { x.font = font + ' Geist, sans-serif'; x.fillStyle = color; x.fillText(s, px, py, w) };
  t('700 34px', '#15171a', BRAND, 70, 95); t('500 26px', '#5d5a50', 'PAPER TRADE · PLAY MONEY', 70, 132); t('700 64px', '#15171a', '$' + d.symbol, 70, 262, 700); t('700 170px', c, pct(d.pct), 62, 430, 900);
  t('600 38px', '#15171a', `${sol(d.pnl, 1)} SOL`, 70, 500); t('500 28px', '#5d5a50', `Paid ${sol(d.bought)} SOL   Got back ${sol(d.back)} SOL   ${S.mode === 'hard' ? 'Hard mode' : 'Practice'}`, 70, 600);
}
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) };
const DO = {
  hello: () => { S.welcome = false; history.replaceState(null, '', location.pathname); paint() },
  claim: () => act('claim', {}, () => toast('1 paper SOL added', 'good')),
  reset: () => dialog('<h2>Start again?</h2><p>This clears your practice positions, orders and history. It cannot be undone.</p><label class="f">New balance in paper SOL<input id="resetSol" type="number" step="any" value="10"></label><div class="row"><button type="button" class="btn wide" data-do="close">Keep it</button><button type="button" class="btn main wide" data-do="reset2">Reset</button></div>'),
  reset2: () => act('reset', {sol: $('#resetSol').value}, () => { $('#dlg').close(); toast('Practice balance reset', 'good') }),
  csv: () => {
    const cols = ['ts', 'side', 'kind', 'symbol', 'mint', 'sol', 'qty', 'px', 'fill', 'impact_pct', 'slip_pct', 'fees', 'pnl', 'pnl_pct'], cell = v => { v = String(v ?? ''); if (/^[=+@\t\r]|^-(?![\d.])/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v };
    save(new Blob([['time', ...cols.slice(1)].join(',') + '\n' + S.rows.map(t => cols.map(c => cell(c === 'ts' ? new Date(t.ts * 1000).toISOString() : t[c])).join(',')).join('\n')], {type: 'text/csv'}), `paper-trades-${S.mode}.csv`);
  },
  backup: () => dialog('<h2>Backup</h2><p>Everything is kept in this browser only. Removing the extension deletes it, so save a copy first or to move to another computer.</p><div class="row"><button type="button" class="btn main wide" data-do="savebackup">Save a copy</button><button type="button" class="btn wide" data-do="pick">Open a copy</button></div>'),
  savebackup: async () => { try { save(new Blob([JSON.stringify(await ask('export'))], {type: 'application/json'}), 'trenchdojo-backup.json') } catch (e) { toast(e.message, 'bad') } },
  pick: () => $('#file').click(),
  saveimg: () => $('#cv').toBlob(b => save(b, 'paper-trade.png')),
  copyimg: () => $('#cv').toBlob(b => navigator.clipboard.write([new ClipboardItem({'image/png': b})]).then(() => toast('Picture copied', 'good'), () => toast("Couldn't copy. Save it instead.", 'bad'))),
  close: () => $('#dlg').close(),
};
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; let data; try { data = JSON.parse(await f.text()) } catch { return toast("That file isn't a TrenchDojo backup.", 'bad') }
  S.pending = data; dialog('<h2>Replace what is here?</h2><p>Both modes in this browser will be replaced by the copy.</p><div class="row"><button type="button" class="btn wide" data-do="close">Keep what I have</button><button type="button" class="btn main wide" data-do="import">Replace</button></div>');
});
DO.import = () => act('import', {data: S.pending}, () => { S.pending = null; $('#dlg').close(); toast('Backup opened', 'good') });
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t || t.disabled) return; const d = t.dataset, b = S.b;
  if (d.mode) { S.mode = d.mode; load() } else if (d.do) DO[d.do]();
  else if (d.sellall) act('sell', {mint: d.sellall, pct: 100}, () => toast('Sold', 'good')); else if (d.cancel) act('cancel', {id: d.cancel}, () => toast('Order cancelled'));
  else if (d.cal) { const [y, m] = S.cal.split('-').map(Number); S.cal = new Date(Date.UTC(y, m - 1 + +d.cal, 1)).toISOString().slice(0, 7); paint() }
  else if (d.review) { const p = b.positions.find(p => p.mint === d.review); if (p) review({...p, open: true, pct: TD.pnlPct(p), back: p.value + p.sold, from: p.opened}) }
  else if (d.reviewclosed || d.share) { const c = b.closed.find(c => c.id === (d.reviewclosed || d.share)); if (c) (d.share ? share : review)({...c, pct: c.pnl_pct, back: c.sold, from: c.opened, to: c.closed}) }
});
load(); setInterval(load, 2000); document.addEventListener('visibilitychange', () => { if (!document.hidden) load() });
