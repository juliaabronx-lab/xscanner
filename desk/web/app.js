'use strict';
/* TrenchDojo page. The server owns every price, balance and fill; this file only shows them and sends sizes. */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('td_' + k)) ?? d } catch { return d } };
const save = (k, v) => { try { localStorage.setItem('td_' + k, JSON.stringify(v)) } catch {} };
const TFS = {'1s': 1, '15s': 15, '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400};
const KIND = {market: 'Market', limit: 'Limit', tp: 'Take profit', sl: 'Stop loss', trail: 'Trailing stop'};
const S = {view: 'trade', mode: load('mode', 'practice'), wallet: null, books: {}, mint: null, tok: null, px: null, sol: null, trades: [], tab: 'positions',
  tf: load('tf', '1m'), unit: load('unit', 'mc'), kind: 'trending', sound: load('sound', true), form: {type: 'limit', by: 'mc', px: '', amt: '', trail: '20'}, buyAmt: '', busy: false, startSol: 10, cal: null, seen: new Set(), claim: 1};
const book = () => S.books[S.mode];
const pos = m => book()?.positions.find(p => p.mint === m);

// ------------------------------------------------------------ numbers
const SUB = '₀₁₂₃₄₅₆₇₈₉';
function price(v) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v), sign = v < 0 ? '-' : '';
  if (a === 0) return '$0';
  if (a >= 1) return sign + '$' + a.toLocaleString('en-US', {maximumFractionDigits: a >= 1000 ? 0 : a >= 10 ? 2 : 4});
  const z = -Math.floor(Math.log10(a)) - 1, d = Math.round(a * 10 ** (z + 4)).toString().slice(0, 4).replace(/0+$/, '') || '0';
  return sign + '$0.' + (z > 3 ? '0' + [...String(z)].map(c => SUB[c]).join('') : '0'.repeat(z)) + d;
}
function usd(v) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v), sign = v < 0 ? '-' : '';
  for (const [n, s] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= n * .9995) return sign + '$' + (a / n).toFixed(a / n >= 100 ? 0 : a / n >= 10 ? 1 : 2) + s;
  return sign + '$' + a.toFixed(a >= 100 ? 0 : 2);
}
function sol(v, plus) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v), t = a.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: a >= 100 ? 2 : a >= 1 ? 3 : 4});
  return (Number(t.replace(/,/g, '')) === 0 ? '' : v < 0 ? '-' : plus ? '+' : '') + t;
}
const pct = (v, plus = true) => v == null || !isFinite(v) ? '–' : (v > 0 && plus ? '+' : '') + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) >= 100 ? 0 : 1)) + '%';
const cls = v => v > 1e-9 ? 'up' : v < -1e-9 ? 'down' : '';
const qty = v => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : (+v).toPrecision(3);
const ago = s => s < 60 ? Math.max(0, s | 0) + 's' : s < 3600 ? (s / 60 | 0) + 'm' : s < 86400 ? (s / 3600 | 0) + 'h' : (s / 86400 | 0) + 'd';
const now = () => Date.now() / 1000;
const pic = (t, big) => t.icon ? `<img class="pic ${big ? 'big' : ''}" src="${esc(t.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-ch="${esc((t.symbol || '?')[0])}">` : `<span class="pic ${big ? 'big' : ''}">${esc((t.symbol || '?')[0])}</span>`;
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('img.pic')) { const s = document.createElement('span'); s.className = i.className; s.textContent = i.dataset.ch; i.replaceWith(s) } }, true);

// ------------------------------------------------------------ talking to the server
async function api(path, body) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch('/api/' + path, body ? {method: 'POST', headers: {'content-type': 'application/json', 'x-desk': '1'}, body: JSON.stringify(body), signal: ac.signal} : {signal: ac.signal});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), {status: r.status});
    return j;
  } catch (e) { if (e.status) throw e; throw new Error("Can't reach the server. Check your connection and try again.") } finally { clearTimeout(timer) }
}
const rid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 14);
function setBook(b) { if (!b) return; const old = S.books[b.mode]; if (old && b.ver < old.ver) return; S.books[b.mode] = b; paintBook() }
async function act(path, body, done) {
  if (S.busy) return; S.busy = true; document.body.classList.add('busy');
  try { const r = await api(path, {mode: S.mode, rid: rid(), ...body}); if (r.trade) S.seen.add(r.trade.id); setBook(r.book); await done?.(r); return r }
  catch (e) { toast(e.message, 'bad'); beep('bad') } finally { S.busy = false; document.body.classList.remove('busy'); paintPanel() }
}

// ------------------------------------------------------------ feedback
function toast(msg, kind = '') { const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; $('#toasts').append(d); while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove(); setTimeout(() => d.remove(), 4500) }
let audio;
function beep(kind) {
  if (!S.sound) return;
  try {
    audio ||= new AudioContext(); audio.resume();
    ({buy: [440, 660], win: [523, 659, 784], loss: [392, 294], bad: [180]})[kind].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .08; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.09, t); g.gain.exponentialRampToValueAtTime(.001, t + .16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .17) });
  } catch {}
}
function tell(t) {
  const how = t.kind === 'market' ? '' : KIND[t.kind] + ': ';
  if (t.side === 'buy') { toast(`${how}Bought ${qty(t.qty)} ${t.symbol} for ${sol(t.sol)} SOL`, 'good'); beep('buy') }
  else { toast(`${how}Sold ${t.symbol} for ${sol(t.sol)} SOL (${pct(t.pnl_pct)})`, t.pnl >= 0 ? 'good' : 'bad'); beep(t.pnl >= 0 ? 'win' : 'loss') }
}

// ------------------------------------------------------------ pages
function show(view, push = true) {
  S.view = view; document.body.dataset.view = view;
  $$('[data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === view));
  if (push) history.pushState(null, '', view === 'portfolio' ? '/portfolio' : S.mint ? '/t/' + S.mint : '/');
  if (view === 'portfolio') { paintPortfolio(); loadTrades() } else if (view === 'find') loadBoard();
  document.title = (view === 'portfolio' ? 'Portfolio' : S.tok ? '$' + S.tok.symbol : 'Memecoin paper trading') + ' · ' + $('#brand').textContent;
  scrollTo(0, 0);
}
function setMode(m) { S.mode = m; save('mode', m); document.body.dataset.mode = m; $$('.mode button').forEach(b => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', b.dataset.mode === m) }); S.trades = []; paintBook(); loadTrades() }
async function open(mint, push = true) {
  S.mint = mint; S.tok = null; S.px = null; S.trades = []; Chart.clear(); show('trade', push); paintTok(); paintPanel(); markBoard();
  loadTrades(); Chart.load();
  try { const t = await api('token/' + mint); if (S.mint !== mint) return; S.tok = t; S.px ??= t.px; save('last', mint); show('trade', false) }
  catch (e) { if (S.mint === mint) $('#tok').innerHTML = `<div><b>${esc(e.message)}</b><br><small>${esc(mint)}</small></div>`; return }
  paintTok(); paintPanel(); Chart.scale(); if (S.tab === 'info') paintPane();
}
async function loadTrades() {
  if (!S.wallet) return; const mode = S.mode, mint = S.view === 'portfolio' ? '' : S.mint;
  try { const r = await api(`trades?mode=${mode}&mint=${mint || ''}`); if (mode !== S.mode) return; if (mint === '') S.all = r.rows; else if (mint === S.mint) S.trades = r.rows; r.rows.forEach(t => S.seen.add(t.id)); Chart.marks(); if (S.view === 'portfolio') paintPortfolio(); else if (S.tab === 'trades') paintPane() } catch {}
}

// ------------------------------------------------------------ finding a coin
const age = t => { const c = Date.parse(t.created); return c ? ago((Date.now() - c) / 1000) : '' };
const coin = (t, ch) => `<a class="coin" href="/t/${esc(t.mint)}" data-open="${esc(t.mint)}">${pic(t)}<span><b>${esc(t.symbol)}</b><small>${esc(t.name)}</small></span><span class="r"><b class="num">${usd(t.mc)}</b><small class="${cls(t[ch])}">${t[ch] != null ? pct(t[ch]) : age(t)}</small></span></a>`;
async function loadBoard() {
  const k = S.kind; $$('#kinds button').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
  try { const r = await api('board?kind=' + k); if (k !== S.kind) return; $('#board').innerHTML = r.rows.map(t => coin(t, k === 'new' || k === 'hot' ? 'pc5' : 'pc1')).join('') || '<p class="empty">Nothing here right now.</p>'; markBoard(); if (!S.mint && r.rows[0] && S.view === 'trade') open(r.rows[0].mint, false) }
  catch (e) { if (!$('#board .coin')) $('#board').innerHTML = `<p class="empty">${esc(e.message)}</p>` }
}
const markBoard = () => $$('#board .coin').forEach(a => a.classList.toggle('on', a.dataset.open === S.mint));
let sTimer, sN = 0;
$('#search').addEventListener('input', () => {
  clearTimeout(sTimer); const q = $('#search').value.trim(), n = ++sN, box = $('#results'); if (q.length < 2) { box.hidden = true; return }
  sTimer = setTimeout(async () => { let h; try { const r = await api('search?q=' + encodeURIComponent(q)); h = r.rows.map(t => coin(t, 'pc1')).join('') || '<p class="empty">No coin found. Try pasting its address.</p>' } catch (e) { h = `<p class="empty">${esc(e.message)}</p>` } if (n === sN) { box.innerHTML = h; box.hidden = false; box.querySelector('.coin')?.classList.add('sel') } }, 220);
});
$('#search').addEventListener('keydown', e => {
  const all = $$('#results .coin'), i = all.findIndex(a => a.classList.contains('sel'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[i]?.classList.remove('sel'); const n = all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]; n?.classList.add('sel'); n?.scrollIntoView({block: 'nearest'}) }
  if (e.key === 'Escape') closeSearch();
});
function closeSearch() { sN++; clearTimeout(sTimer); $('#results').hidden = true; $('#search').value = ''; $('#search').blur() }
$('#searchForm').addEventListener('submit', e => { e.preventDefault(); const q = $('#search').value.trim(), m = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q) ? q : $('#results').hidden ? null : $('#results .sel')?.dataset.open; if (m) { closeSearch(); open(m) } });

// ------------------------------------------------------------ token header
const mcOf = px => S.tok?.supply && px ? px * S.tok.supply : S.tok?.mc;
function paintTok() {
  const t = S.tok, el = $('#tok'); if (!t) { el.innerHTML = `<small>${S.mint ? 'Loading coin…' : 'Pick a coin to start.'}</small>`; return }
  const st = (l, v, c = '', id = '') => `<div class="st"><small>${l}</small><b class="${c}" ${id ? `id="${id}"` : ''}>${v}</b></div>`;
  el.innerHTML = `<div class="id">${pic(t, 1)}<div><h1>${esc(t.symbol)}</h1><button type="button" class="copy" data-copy="${esc(t.mint)}" title="Copy address">${esc(t.mint.slice(0, 4) + '…' + t.mint.slice(-4))}</button></div></div>`
    + st('Market cap', usd(mcOf(S.px)), '', 'tMc') + st('Price', price(S.px), '', 'tPx') + st('Liquidity', usd(t.liq)) + st('1h', pct(t.pc1), cls(t.pc1)) + st('24h', pct(t.pc24), cls(t.pc24)) + st('24h volume', usd(t.v24)) + st('Holders', t.holders?.toLocaleString('en-US') ?? '–') + st('Age', age(t) || '–');
}

// ------------------------------------------------------------ chart
const Chart = {
  c: null, s: null, v: null, bars: [], lines: [], mk: null, n: 0, t: 0,
  k() { return S.unit === 'mc' && S.tok?.supply ? S.tok.supply : 1 },
  tz(t) { return t - new Date(t * 1000).getTimezoneOffset() * 60 },
  init() {
    const L = window.LightweightCharts; if (!L) return;
    const cap = v => { const a = Math.abs(v), [n, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, '']; return '$' + (v / n).toPrecision(4) + u };   // four digits, so neighbouring axis labels differ
    const fmt = v => S.unit === 'mc' && S.tok?.supply ? cap(v) : price(v);
    this.c = L.createChart($('#chart'), {autoSize: true, layout: {background: {color: 'transparent'}, textColor: '#979ca3', fontFamily: 'GeistMono, monospace', fontSize: 11, attributionLogo: true}, grid: {vertLines: {color: '#1a1e22'}, horzLines: {color: '#1a1e22'}}, crosshair: {mode: 0}, rightPriceScale: {borderColor: '#272c32', scaleMargins: {top: .1, bottom: .22}}, timeScale: {borderColor: '#272c32', timeVisible: true, secondsVisible: false, rightOffset: 6}, localization: {priceFormatter: fmt}});
    this.s = this.c.addSeries(L.CandlestickSeries, {upColor: '#3fcf8e', downColor: '#ff6675', wickUpColor: '#3fcf8e', wickDownColor: '#ff6675', borderVisible: false, priceFormat: {type: 'custom', formatter: fmt, minMove: 1e-12}});
    this.v = this.c.addSeries(L.HistogramSeries, {priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false, priceFormat: {type: 'custom', formatter: usd, minMove: .01}});
    this.c.priceScale('vol').applyOptions({scaleMargins: {top: .85, bottom: 0}}); this.mk = L.createSeriesMarkers(this.s, []);
  },
  msg(t = '') { $('#chartMsg').textContent = t },
  clear() { this.n++; this.bars = []; this.s?.setData([]); this.v?.setData([]); this.marks(); this.levels(); this.msg('Loading chart…') },
  async load(keep) {
    if (!this.s || !S.mint) return; const n = ++this.n, mint = S.mint, tf = S.tf;
    try { const r = await api(`candles/${mint}?tf=${tf}`); if (n !== this.n) return; this.t = Date.now(); const live = this.bars.at(-1), had = this.bars.length; this.bars = r.candles; if (r.candles.length < 60) this.t -= 11000;   /* the source can answer a first request with only a few candles: ask again soon */ if (keep && live && this.bars.length && live.t > this.bars.at(-1).t) this.bars.push(live); this.msg(this.bars.length ? '' : 'No trades in this timeframe yet.'); this.draw(!keep || this.bars.length > had * 2 + 5) }
    catch (e) { if (n === this.n && !this.bars.length) this.msg(e.message); this.t = Date.now() }
  },
  draw(fit) {
    if (!this.s) return; const k = this.k(), b = this.bars;
    this.s.setData(b.map(x => ({time: this.tz(x.t), open: x.o * k, high: x.h * k, low: x.l * k, close: x.c * k}))); this.v.setData(b.map(x => ({time: this.tz(x.t), value: x.v, color: x.c >= x.o ? '#3fcf8e44' : '#ff667544'})));
    if (fit) { this.c.timeScale().applyOptions({secondsVisible: TFS[S.tf] < 60}); this.c.priceScale('right').applyOptions({autoScale: true}); this.c.timeScale().setVisibleLogicalRange({from: Math.max(-4, b.length - 110), to: b.length + 6}) }
    this.marks(); this.levels();
  },
  scale() { this.draw(true) },
  tick(px, t) {
    const sec = TFS[S.tf], at = Math.floor(t / sec) * sec; let l = this.bars.at(-1); if (!this.s || !l || !px) return;
    if (at > l.t) this.bars.push(l = {t: at, o: l.c, h: Math.max(l.c, px), l: Math.min(l.c, px), c: px, v: 0}); else { l.c = px; l.h = Math.max(l.h, px); l.l = Math.min(l.l, px) }
    const k = this.k(); this.s.update({time: this.tz(l.t), open: l.o * k, high: l.h * k, low: l.l * k, close: l.c * k});
  },
  marks() {
    if (!this.mk) return; const b = this.bars, sec = TFS[S.tf]; if (!b.length) { this.mk.setMarkers([]); return }
    const at = ts => { let lo = 0, hi = b.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; b[m].t <= ts ? lo = m : hi = m - 1 } return b[lo].t };
    this.mk.setMarkers(S.trades.filter(t => t.ts >= b[0].t - sec).map(t => ({time: this.tz(at(t.ts)), position: t.side === 'buy' ? 'belowBar' : 'aboveBar', shape: t.side === 'buy' ? 'arrowUp' : 'arrowDown', color: t.side === 'buy' ? '#3fcf8e' : '#ff6675', text: t.side === 'buy' ? 'B ' + sol(t.sol) : 'S ' + pct(t.pnl_pct)})).sort((a, b) => a.time - b.time));
  },
  levels() {
    if (!this.s) return; const k = this.k(), p = pos(S.mint), want = [];
    if (p) want.push([p.avg, '#efe5cd', 'Entry']); for (const o of book()?.orders || []) if (o.mint === S.mint) want.push([o.px, o.side === 'buy' ? '#6fb7ff' : o.type === 'tp' ? '#3fcf8e' : '#ff6675', o.side === 'buy' ? 'Buy' : {tp: 'Target', sl: 'Stop', trail: 'Trail'}[o.type]]);
    const key = JSON.stringify([want, k]); if (key === this.lk) return; this.lk = key; this.lines.forEach(l => this.s.removePriceLine(l)); this.lines = want.map(([px, color, title]) => this.s.createPriceLine({price: px * k, color, title, lineWidth: 1, lineStyle: 2, axisLabelVisible: true}));
  },
};

// ------------------------------------------------------------ trading panel
function targetPx() {
  const f = S.form, v = parseFloat(f.px); if (!isFinite(v)) return null;
  if (f.by === 'pct') { const base = f.type === 'limit' ? S.px : pos(S.mint)?.avg || S.px; return base * (1 + (f.type === 'sl' ? -Math.abs(v) : v) / 100) }
  if (f.by === 'mc') return S.tok?.supply ? v * 1000 / S.tok.supply : null;
  return v;
}
let panelKey = '';
function paintPanel() {
  const el = $('#panel'), b = book();
  if (!S.wallet) { if (panelKey !== 'new') { panelKey = 'new'; el.innerHTML = startCard() } return }
  if (!b) return; const p = pos(S.mint), orders = b.orders.filter(o => o.mint === S.mint), f = S.form, s = b.settings, sym = esc(S.tok?.symbol || 'coin');
  const key = JSON.stringify([S.mode, S.mint, !!S.tok, !!p, orders.map(o => [o.id, o.px, o.note]), f.type, f.by, s, S.busy, b.last_claim, b.cash === 0]);
  if (key !== panelKey) {
    panelKey = key; const focus = document.activeElement?.id, off = S.busy || !S.tok ? 'disabled' : '', offS = off || (p ? '' : 'disabled');
    el.innerHTML = (S.mode === 'hard' && !b.cash && !b.last_claim ? `<div class="box"><h2>Hard mode</h2><p class="hint">One balance, no resets. You get ${S.claim} paper SOL a day and keep only what you make from it.</p><div class="row"><button type="button" class="btn main wide" data-do="claim">Claim ${S.claim} paper SOL</button></div></div>` : '')
      + `<div class="box" id="holding"></div>
      <div class="box"><h2>Buy <small>Free: <span class="num" id="free"></span> SOL</small></h2><div class="four">${s.buys.map(v => `<button type="button" class="btn b-buy" data-buy="${v}" ${off}>${v}</button>`).join('')}</div>
        <form class="row" id="buyForm"><input id="buyAmt" type="number" step="any" min="0" inputmode="decimal" placeholder="Other amount in SOL" aria-label="Buy amount in SOL" value="${esc(S.buyAmt)}"><button class="btn b-buy" ${off}>Buy</button></form></div>
      <div class="box"><h2>Sell <small>${p ? `${qty(p.qty)} ${sym}` : `You hold no ${sym}`}</small></h2><div class="four">${s.sells.map(v => `<button type="button" class="btn b-sell" data-sell="${v}" ${offS}>${v}%</button>`).join('')}</div>
        <div class="row"><button type="button" class="btn wide" data-do="initials" ${offS} title="Sell just enough to get back what you paid">Take out what I paid</button></div></div>
      <form class="box" id="orderForm"><h2>Automatic order</h2><select id="oType" aria-label="Order type">${[['limit', 'Limit buy'], ['tp', 'Take profit'], ['sl', 'Stop loss'], ['trail', 'Trailing stop']].map(([v, l]) => `<option value="${v}" ${v === f.type ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${f.type === 'trail' ? `<label class="f">Sell when it falls this far from its high (%)<input id="oTrail" type="number" step="any" min="1" max="95" value="${esc(f.trail)}"></label>`
          : `<div class="pair"><label class="f">${f.type === 'limit' ? 'Buy at' : 'Sell at'}<input id="oPx" type="number" step="any" inputmode="decimal" value="${esc(f.px)}" placeholder="${f.by === 'mc' ? 'e.g. 250' : f.by === 'pct' ? (f.type === 'limit' ? 'e.g. -20' : 'e.g. 50') : 'USD price'}"></label><label class="f">Measured in<select id="oBy"><option value="mc" ${f.by === 'mc' ? 'selected' : ''}>Cap, in $K</option><option value="px" ${f.by === 'px' ? 'selected' : ''}>Price, in $</option><option value="pct" ${f.by === 'pct' ? 'selected' : ''}>${f.type === 'limit' ? '% from now' : f.type === 'sl' ? '% below entry' : '% above entry'}</option></select></label></div>`}
        <label class="f">${f.type === 'limit' ? 'Spend (SOL)' : 'Share to sell (%)'}<input id="oAmt" type="number" step="any" min="0" inputmode="decimal" value="${esc(f.amt)}" placeholder="${f.type === 'limit' ? s.buys[0] : '100'}"></label>
        <p class="hint" id="oHint"></p><div class="row"><button class="btn main wide" ${f.type === 'limit' ? off : offS}>Place order</button></div></form>`
      + (orders.length ? `<div class="box"><h2>Waiting orders</h2>${orders.map(orderRow).join('')}</div>` : '');
    if (focus && el.querySelector('#' + CSS.escape(focus))) $('#' + CSS.escape(focus)).focus({preventScroll: true});
  }
  $('#free').textContent = sol(b.cash);
  $('#holding').innerHTML = p ? `<h2>Your ${sym} <button type="button" class="link" data-share="${esc(p.mint)}">Share</button></h2><div class="hold"><div><small>Profit</small><b class="big ${cls(p.pnl)}">${pct(p.pnl != null ? p.pnl / p.bought * 100 : null)}</b></div><div><small>In SOL</small><b class="big ${cls(p.pnl)}">${sol(p.pnl, 1)}</b></div><div><small>Worth now</small><b>${sol(p.value)}</b></div><div><small>${S.tok?.supply ? 'Entry market cap' : 'Entry price'}</small><b>${S.tok?.supply ? usd(p.avg * S.tok.supply) : price(p.avg)}</b></div><div><small>Bought</small><b>${sol(p.bought)}</b></div><div><small>Sold</small><b>${sol(p.sold)}</b></div></div>`
    : `<h2>No position</h2><p class="hint" style="margin:0">Buy some ${sym} with paper SOL to start tracking it.</p>`;
  hint();
}
function hint() {
  const el = $('#oHint'), f = S.form; if (!el) return;
  if (f.type === 'trail') { el.textContent = 'The stop rises with the price and never moves down.'; return }
  const px = targetPx(); el.textContent = px > 0 && S.px ? `${S.tok?.supply ? usd(px * S.tok.supply) + ' market cap' : price(px)}, ${pct((px / S.px - 1) * 100)} from now. Works while you're away.` : 'Orders keep working after you close this page.';
}
const oText = o => o.side === 'buy' ? `Buy ${sol(o.sol)} SOL` : `${KIND[o.type]}, sell ${o.pct >= 100 ? 'all' : +o.pct.toFixed(1) + '%'}`;
const oAt = (o, sup) => (sup ? usd(o.px * sup) : price(o.px)) + (o.type === 'trail' ? ` (${o.trail_pct}% below high)` : '');
const orderRow = o => `<div class="ord"><span>${oText(o)}<small>at ${oAt(o, S.tok?.supply)}${o.auto ? ', automatic' : ''}</small>${o.note ? `<small class="down">${esc(o.note)}</small>` : ''}</span><button type="button" class="link" data-cancel="${esc(o.id)}">Cancel</button></div>`;
const startCard = () => `<div class="box"><h2 style="font-size:17px">Practise on live memecoins</h2><p class="hint">Trade real prices with play money. No sign-up, and nothing to connect.</p><label class="f" for="startSol">Starting balance in paper SOL</label><div class="four" style="margin:6px 0">${[1, 5, 10, 100].map(v => `<button type="button" class="btn" data-start="${v}">${v}</button>`).join('')}</div><input id="startSol" type="number" min="0.1" max="100000" step="any" value="${S.startSol}"><div class="row"><button type="button" class="btn main wide" data-do="start">Start trading</button></div><p class="hint">Been here before? <button type="button" class="link" data-do="restore">Use a recovery code</button></p></div>`;

document.addEventListener('submit', e => {
  if (e.target.id === 'buyForm') { e.preventDefault(); buy($('#buyAmt').value) }
  if (e.target.id === 'orderForm') {
    e.preventDefault(); const f = S.form, body = {side: f.type === 'limit' ? 'buy' : 'sell', type: f.type, mint: S.mint}, px = targetPx();
    if (f.type === 'trail') body.trail_pct = f.trail; else { if (!(px > 0)) return toast('Enter a target first.', 'bad'); body.px = px }
    if (f.type === 'limit') body.sol = f.amt || book().settings.buys[0]; else body.pct = f.amt || 100;
    act('order', body, () => { f.px = ''; f.amt = ''; panelKey = ''; toast('Order placed. It keeps working while you are away.', 'good') });
  }
});
document.addEventListener('input', e => { const m = {oPx: 'px', oAmt: 'amt', oTrail: 'trail'}[e.target.id]; if (m) { S.form[m] = e.target.value; hint() } if (e.target.id === 'buyAmt') S.buyAmt = e.target.value; if (e.target.id === 'startSol') S.startSol = e.target.value });
document.addEventListener('change', e => { if (e.target.id === 'oType') { S.form.type = e.target.value; S.form.px = ''; S.form.amt = ''; paintPanel() } if (e.target.id === 'oBy') { S.form.by = e.target.value; S.form.px = ''; paintPanel() } });
const traded = r => { if (r.repeat) return; tell(r.trade); if (r.trade.mint === S.mint) { S.trades.unshift(r.trade); Chart.marks(); if (S.tab === 'trades') paintPane() } };
const buy = v => act('trade', {side: 'buy', mint: S.mint, sol: v}, traded);
const sell = (v, mint = S.mint) => act('trade', {side: 'sell', mint, pct: v}, traded);

// ------------------------------------------------------------ tables
const link = o => `<a href="/t/${esc(o.mint)}" data-open="${esc(o.mint)}">${esc(o.symbol)}</a>`;
const table = (heads, rows, empty) => rows.length ? `<div class="scroll"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty">${empty}</div>`;
const tint = (v, t) => `<span class="${cls(v)}">${t}</span>`;
const posTable = () => table(['Coin', 'Worth (SOL)', 'Paid', 'Profit', '', ''], (book()?.positions || []).map(p => [link(p), sol(p.value), sol(p.bought), tint(p.pnl, `${sol(p.pnl, 1)} (${pct(p.pnl != null ? p.pnl / p.bought * 100 : null)})`), `<button type="button" class="link" data-share="${esc(p.mint)}">Share</button>`, `<button type="button" class="link" data-sellall="${esc(p.mint)}">Sell all</button>`]), '<b>No open positions</b>Coins you buy show up here with live profit.');
const ordTable = () => table(['Coin', 'Order', 'Trigger price', 'Placed', ''], (book()?.orders || []).map(o => [link(o), oText(o), oAt(o), ago(now() - o.created) + ' ago', `<button type="button" class="link" data-cancel="${esc(o.id)}">Cancel</button>`]), '<b>No waiting orders</b>Limit buys, targets and stops show up here.');
const trTable = (rows, sup) => table(['When', 'Coin', 'Trade', 'SOL', sup ? 'Market cap' : 'Price', 'Impact', 'Profit'], rows.map(t => [ago(now() - t.ts) + ' ago', link(t), tint(t.side === 'buy' ? 1 : -1, (t.side === 'buy' ? 'Buy' : 'Sell') + (t.kind === 'market' ? '' : ' · ' + KIND[t.kind])), sol(t.sol), sup ? usd(t.fill * sup) : price(t.fill), pct(t.impact_pct, false), t.side === 'sell' ? tint(t.pnl, `${sol(t.pnl, 1)} (${pct(t.pnl_pct)})`) : '']), '<b>No trades yet</b>Every fill is listed here with its real cost.');
function paintPane() {
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab)); const b = book();
  $('#tabs [data-tab=positions]').textContent = 'Positions' + (b?.positions.length ? ` ${b.positions.length}` : ''); $('#tabs [data-tab=orders]').textContent = 'Orders' + (b?.orders.length ? ` ${b.orders.length}` : '');
  $('#pane').innerHTML = S.tab === 'positions' ? posTable() : S.tab === 'orders' ? ordTable() : S.tab === 'trades' ? trTable(S.trades, S.tok?.supply) : infoPane();
}
function infoPane() {
  const t = S.tok; if (!t) return ''; const yes = (v, good, bad) => v == null ? 'Unknown' : v ? `<span class="up">${good}</span>` : `<span class="down">${bad}</span>`;
  return `<div class="tiles"><div><small>New coins can be minted</small><b>${yes(t.mint_off, 'No', 'Yes')}</b></div><div><small>Wallets can be frozen</small><b>${yes(t.freeze_off, 'No', 'Yes')}</b></div><div><small>Top 10 holders</small><b>${pct(t.top10, false)}</b></div><div><small>Creator holds</small><b>${pct(t.dev_pct, false)}</b></div><div><small>Launched on</small><b>${esc(t.launchpad || '–')}</b></div><div><small>1h volume</small><b>${usd(t.v1)}</b></div></div><p>${Object.entries(t.links).map(([k, u]) => `<a class="link" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${{twitter: 'X', telegram: 'Telegram', website: 'Website'}[k]}</a>`).join(' &nbsp; ')}</p>`;
}

// ------------------------------------------------------------ portfolio
function paintPortfolio() {
  const el = $('#portfolio'), b = book(); if (!S.wallet) { el.innerHTML = `<div style="max-width:380px;margin:0 auto">${startCard()}</div>`; return } if (!b) return;
  const s = b.stats, total = b.equity - b.funded, tile = (l, v, c = '') => `<div><small>${l}</small><b class="${c}">${v}</b></div>`, wait = b.last_claim + 86400 - now();
  el.innerHTML = `<div class="head"><div><h1>${S.mode === 'hard' ? 'Hard mode' : 'Practice'} balance</h1><div class="huge">${sol(b.equity)} SOL</div><span class="num ${cls(total)}">${sol(total, 1)} SOL (${pct(b.funded ? total / b.funded * 100 : null)}) all time</span></div>
    <div class="acts">${S.mode === 'hard' ? `<button type="button" class="btn main" data-do="claim" ${b.last_claim && wait > 0 ? 'disabled' : ''}>${b.last_claim && wait > 0 ? `Next claim in ${ago(wait)}` : `Claim ${S.claim} paper SOL`}</button>` : '<button type="button" class="btn" data-do="reset">Reset balance</button>'}<a class="btn" style="display:grid;place-items:center;text-decoration:none" href="/api/trades.csv?mode=${S.mode}" download>Download trades</a></div></div>
    ${b.unpriced ? `<p class="hint">${b.unpriced} coin${b.unpriced > 1 ? 's have' : ' has'} no live price right now, so ${b.unpriced > 1 ? 'they are' : 'it is'} counted at cost.</p>` : ''}
    <div class="tiles">${tile('Free', sol(b.cash))}${tile('In orders', sol(b.reserved))}${tile('Open profit', sol(b.open_pnl, 1), cls(b.open_pnl))}${tile('Closed profit', sol(b.realized, 1), cls(b.realized))}${tile('Win rate', s.closed ? `${pct(s.win_rate, false)} of ${s.closed}` : '–')}${tile('Average win', sol(s.avg_win, 1))}${tile('Average loss', sol(s.avg_loss))}${tile('Profit factor', s.profit_factor?.toFixed(2) ?? '–')}${tile('Worst drop', sol(-s.drawdown))}${tile('Average hold', s.avg_held_s != null ? ago(s.avg_held_s) : '–')}${tile('Best trade', b.closed.length ? sol(Math.max(...b.closed.map(c => c.pnl)), 1) : '–')}${tile('Fees paid', sol(b.fees))}</div>
    <div class="two"><div class="box"><h2>Closed profit over time</h2>${curve(b)}</div><div class="box">${calendar(b)}</div></div>
    <div class="box"><h2>Open positions</h2>${posTable()}</div><div class="box"><h2>Waiting orders</h2>${ordTable()}</div>
    <div class="box"><h2>Closed positions</h2>${table(['Coin', 'Paid', 'Got back', 'Profit', 'Held', ''], [...b.closed].reverse().slice(0, 50).map(c => [link(c), sol(c.bought), sol(c.sold), tint(c.pnl, `${sol(c.pnl, 1)} (${pct(c.pnl_pct)})`), ago(c.closed - c.opened), `<button type="button" class="link" data-shareclosed="${esc(c.id)}">Share</button>`]), '<b>Nothing closed yet</b>Finished trades show up here.')}</div>
    <div class="box"><h2>All trades</h2>${trTable((S.all || []).slice(0, 100))}</div>`;
}
function curve(b) {
  let sum = b.realized - b.closed.reduce((a, c) => a + c.pnl, 0); const v = [sum, ...b.closed.map(c => sum += c.pnl)]; if (v.length < 3) return '<div class="empty">Close two positions to see your curve.</div>';
  const lo = Math.min(0, ...v), hi = Math.max(0, ...v), y = x => 200 - (x - lo) / (hi - lo || 1) * 190, pts = v.map((x, i) => `${(i / (v.length - 1) * 600).toFixed(1)},${y(x).toFixed(1)}`).join(' ');
  return `<svg class="curve" viewBox="0 0 600 210" preserveAspectRatio="none" role="img" aria-label="Closed profit from ${sol(v[0])} to ${sol(v.at(-1))} SOL"><line x1="0" x2="600" y1="${y(0)}" y2="${y(0)}" stroke="#3a4047" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/><polyline points="${pts}" fill="none" stroke="${v.at(-1) >= 0 ? '#3fcf8e' : '#ff6675'}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><small>High ${sol(hi, 1)}, low ${sol(lo, 1)}, now ${sol(v.at(-1), 1)} SOL</small>`;
}
function calendar(b) {
  const today = new Date().toISOString().slice(0, 10), m = S.cal ||= today.slice(0, 7), [Y, M] = m.split('-').map(Number), n = new Date(Date.UTC(Y, M, 0)).getUTCDate(), lead = (new Date(Date.UTC(Y, M - 1, 1)).getUTCDay() + 6) % 7; let sum = 0, cells = '';
  for (let d = 1; d <= n; d++) { const k = `${m}-${String(d).padStart(2, '0')}`, v = b.daily[k]; if (v != null) sum += v; cells += `<div class="${v > 0 ? 'g' : v < 0 ? 'l' : ''} ${k === today ? 't' : ''}">${d}${v != null ? `<b class="${cls(v)}">${sol(v, 1)}</b>` : ''}</div>` }
  return `<h2><span>${new Date(Date.UTC(Y, M - 1, 1)).toLocaleString('en', {month: 'long', year: 'numeric', timeZone: 'UTC'})} <span class="num ${cls(sum)}">${sol(sum, 1)}</span></span><span class="calnav"><button type="button" class="icon" data-cal="-1" aria-label="Previous month">‹</button><button type="button" class="icon" data-cal="1" aria-label="Next month">›</button></span></h2><div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}${'<i></i>'.repeat(lead)}${cells}</div><small>Days are in UTC.</small>`;
}

// ------------------------------------------------------------ dialogs
function dialog(html) { $('#dlgBody').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal() }
function menu() {
  if (!S.wallet) return dialog(startCard()); const s = book().settings, hard = S.mode === 'hard' ? 'disabled title="Fixed in hard mode"' : '', f = (id, l, v, x = '') => `<label class="f">${l}<input type="number" step="any" id="${id}" value="${v}" ${x}></label>`;
  dialog(`<h2>Trading settings</h2><p>For ${S.mode === 'hard' ? 'hard' : 'practice'} mode.</p><form id="setForm"><h3>Quick buy (SOL)</h3><div class="four">${s.buys.map((v, i) => `<input type="number" step="any" data-b="${i}" value="${v}" aria-label="Quick buy ${i + 1}">`).join('')}</div><h3>Quick sell (%)</h3><div class="four">${s.sells.map((v, i) => `<input type="number" step="any" data-s="${i}" value="${v}" aria-label="Quick sell ${i + 1}">`).join('')}</div>
    <h3>Added to every buy</h3><div class="pair">${f('sTp', 'Take profit at +% (0 is off)', s.auto_tp_pct)}${f('sSl', 'Stop loss at -% (0 is off)', s.auto_sl_pct)}</div><h3>Costs</h3><div class="pair">${f('sFee', 'Platform fee (%)', s.fee_pct, hard)}${f('sPri', 'Priority fee (SOL)', s.priority_sol, hard)}</div>${f('sImp', 'Refuse trades that move the price more than (%)', s.max_impact_pct)}
    <label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="sSound" ${S.sound ? 'checked' : ''} style="margin:0"> Play sounds when trades fill</label><div class="row"><button class="btn main wide">Save settings</button></div></form>
    <h3>Your paper wallet</h3><p>It lives in this browser. Save the recovery code to open it on another device or after clearing your browser.</p><div class="acts"><button type="button" class="btn" data-do="code">Show recovery code</button><button type="button" class="btn" data-do="restore">Use a code</button><button type="button" class="btn" data-do="delete">Delete wallet</button></div>`);
}
const confirmBox = (title, text, act, label, extra = '') => dialog(`<h2>${title}</h2><p>${text}</p>${extra}<div class="row"><button type="button" class="btn wide" data-do="close">Keep it</button><button type="button" class="btn main wide" data-do="${act}">${label}</button></div>`);
document.addEventListener('submit', e => {
  if (e.target.id === 'setForm') { e.preventDefault(); S.sound = $('#sSound').checked; save('sound', S.sound); act('settings', {settings: {buys: $$('[data-b]').map(i => i.value), sells: $$('[data-s]').map(i => i.value), auto_tp_pct: $('#sTp').value, auto_sl_pct: $('#sSl').value, fee_pct: $('#sFee').value, priority_sol: $('#sPri').value, max_impact_pct: $('#sImp').value}}, () => { $('#dlg').close(); toast('Settings saved', 'good') }) }
  if (e.target.id === 'codeForm') { e.preventDefault(); api('restore', {code: $('#codeIn').value}).then(() => location.reload(), x => toast(x.message, 'bad')) }
});
function share(d) {
  dialog('<h2>Share this trade</h2><canvas id="cv" width="1200" height="675"></canvas><div class="row"><button type="button" class="btn main wide" data-do="saveimg">Save picture</button></div>'); const x = $('#cv').getContext('2d'), good = d.pnl >= 0, c = good ? '#1d8a5b' : '#c43a4a';
  x.fillStyle = '#efe5cd'; x.fillRect(0, 0, 1200, 675); x.strokeStyle = '#15171a14'; x.lineWidth = 2; for (let y = 45; y < 675; y += 45) { x.beginPath(); x.moveTo(0, y); x.lineTo(1200, y); x.stroke() }
  x.strokeStyle = c + '26'; x.lineWidth = 46; x.lineCap = 'round'; for (const [a, b, d, e] of [[800, 210, 1130, 210], [850, 320, 1080, 320], [885, 210, 885, 560], [1045, 210, 1045, 560]]) { x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke() }
  x.fillStyle = '#15171a'; x.font = '700 34px Geist, sans-serif'; x.fillText($('#brand').textContent, 70, 95); x.font = '500 26px Geist, sans-serif'; x.fillStyle = '#5d5a50'; x.fillText('PAPER TRADE · PLAY MONEY', 70, 132);
  x.fillStyle = '#15171a'; x.font = '700 64px Geist, sans-serif'; x.fillText('$' + d.symbol, 70, 262, 700); x.fillStyle = c; x.font = '700 170px Geist, sans-serif'; x.fillText(pct(d.pct), 62, 430, 900);
  x.fillStyle = '#15171a'; x.font = '600 38px Geist, sans-serif'; x.fillText(`${sol(d.pnl, 1)} SOL`, 70, 500); x.font = '500 28px Geist, sans-serif'; x.fillStyle = '#5d5a50'; x.fillText(`Paid ${sol(d.bought)} SOL   ${d.open ? 'Worth' : 'Got back'} ${sol(d.back)} SOL   ${d.mode === 'hard' ? 'Hard mode' : 'Practice'}`, 70, 600);
}

// ------------------------------------------------------------ clicks and keys
const DO = {
  start: async () => { try { const r = await api('start', {sol: S.startSol}); S.wallet = r.wallet; S.books = r.books; $('#dlg').close(); paintBook(); toast('Your paper wallet is ready', 'good') } catch (e) { toast(e.message, 'bad') } },
  claim: () => act('claim', {}, () => toast(`${S.claim} paper SOL added`, 'good')),
  initials: () => { const p = pos(S.mint), need = p.bought - p.sold; if (need <= 0) return toast('You already took out what you paid.'); const v = need / (p.value * .98) * 100; if (!(v < 100)) return toast('Not in profit yet, so this would sell everything.', 'bad'); sell(v) },
  reset: () => confirmBox('Start again?', 'This clears your practice positions, orders and history.', 'reset2', 'Reset', '<label class="f">New balance in paper SOL<input id="resetSol" type="number" step="any" min="0.1" value="10"></label>'),
  reset2: () => act('reset', {sol: $('#resetSol').value}, () => { S.all = S.trades = []; Chart.marks(); $('#dlg').close(); toast('Practice balance reset', 'good') }),
  code: async () => { try { const r = await api('code', {}); dialog(`<h2>Recovery code</h2><p>Anyone with this code can use your paper wallet.</p><div class="code">${esc(r.code)}</div><div class="row"><button type="button" class="btn main wide" data-copy="${esc(r.code)}">Copy code</button></div>`) } catch (e) { toast(e.message, 'bad') } },
  restore: () => dialog(`<h2>Use a recovery code</h2><p>${S.wallet ? 'This replaces the wallet open in this browser. Save its code first if you want it back.' : 'Opens the paper wallet you saved.'}</p><form id="codeForm"><input id="codeIn" type="text" autocomplete="off" spellcheck="false" placeholder="pt_…" aria-label="Recovery code"><div class="row"><button class="btn main wide">Open wallet</button></div></form>`),
  delete: () => confirmBox('Delete this wallet?', 'This removes both modes and all history for good. It cannot be undone.', 'delete2', 'Delete'),
  delete2: () => api('delete', {}).then(() => location.reload(), e => toast(e.message, 'bad')),
  saveimg: () => $('#cv').toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'paper-trade.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }),
  close: () => $('#dlg').close(),
};
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!e.target.closest('.search')) $('#results').hidden = true; if (!t) return; const d = t.dataset;
  if ((d.open || d.nav) && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
  if (d.open) { e.preventDefault(); closeSearch(); open(d.open) } else if (d.nav) { e.preventDefault(); show(d.nav) } else if (d.mode) setMode(d.mode); else if (t.id === 'menuBtn') menu(); else if (d.do) DO[d.do]();
  else if (d.buy) buy(+d.buy); else if (d.sell) sell(+d.sell); else if (d.sellall) sell(100, d.sellall); else if (d.cancel) act('cancel', {id: d.cancel}, () => toast('Order cancelled'));
  else if (d.start) { S.startSol = d.start; $$('#startSol').forEach(i => i.value = d.start) } else if (d.tab) { S.tab = d.tab; paintPane(); if (d.tab === 'trades') loadTrades() } else if (d.kind) { S.kind = d.kind; $('#board').innerHTML = ''; loadBoard() }
  else if (d.tf) { S.tf = d.tf; save('tf', d.tf); paintBars(); Chart.clear(); Chart.load() } else if (d.unit) { S.unit = d.unit; save('unit', d.unit); paintBars(); Chart.scale() }
  else if (d.copy) navigator.clipboard?.writeText(d.copy).then(() => toast('Copied'), () => toast('Copying is blocked in this browser.', 'bad'));
  else if (d.cal) { const [y, m] = S.cal.split('-').map(Number); S.cal = new Date(Date.UTC(y, m - 1 + +d.cal, 1)).toISOString().slice(0, 7); paintPortfolio() }
  else if (d.share) { const p = pos(d.share); share({symbol: p.symbol, pnl: p.pnl, pct: p.pnl / p.bought * 100, bought: p.bought, back: p.value + p.sold, open: true, mode: S.mode}) } else if (d.shareclosed) { const c = book().closed.find(c => c.id === d.shareclosed); share({symbol: c.symbol, pnl: c.pnl, pct: c.pnl_pct, bought: c.bought, back: c.sold, mode: S.mode}) }
});
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !$('#dlg').open) { e.preventDefault(); $('#search').focus() } });
addEventListener('popstate', route);

// ------------------------------------------------------------ painting and the live loop
function paintBars() { $('#tfs').innerHTML = Object.keys(TFS).map(k => `<button type="button" data-tf="${k}" class="${k === S.tf ? 'on' : ''}">${k}</button>`).join(''); $$('#unit button').forEach(b => b.classList.toggle('on', b.dataset.unit === S.unit)) }
function paintBook() { const b = book(); $('#worthV').textContent = b ? sol(b.equity) + ' SOL' : '–'; $('#worth').hidden = !b; if (S.view === 'portfolio') paintPortfolio(); else { paintPanel(); if (S.tab === 'positions' || S.tab === 'orders') paintPane() } Chart.levels() }
let fails = 0, polling = false;
async function live() {
  if (polling || document.hidden) return; polling = true; const mint = S.view === 'portfolio' ? '' : S.mint || '', mode = S.mode, b = book();
  try {
    const r = await api(`live?mint=${mint}&mode=${mode}&ver=${b?.ver || 0}`); fails = 0; $('#offline').hidden = true;
    if (mint && mint === S.mint && r.px) { S.px = r.px; S.sol = r.sol; if ($('#tPx')) { $('#tPx').textContent = price(r.px); $('#tMc').textContent = usd(mcOf(r.px)) } Chart.tick(r.px, r.t); if (S.form.px) hint() }
    if (r.book && mode === S.mode) { const newer = b && r.book.ver > (book()?.ver || 0); setBook(r.book); if (newer) { const t = (await api(`trades?mode=${mode}`)).rows.filter(t => !S.seen.has(t.id)); t.reverse().forEach(t => { S.seen.add(t.id); if (now() - t.ts < 120) tell(t) }); loadTrades() } }
  } catch (e) { if (++fails >= 3) { $('#offline').textContent = e.message; $('#offline').hidden = false } } finally { polling = false }
  if (S.mint && S.view === 'trade' && Date.now() - Chart.t > 15000) { Chart.t = Date.now(); Chart.load(true) }
}
function route() {
  const m = location.pathname.match(/^\/t\/([1-9A-HJ-NP-Za-km-z]{32,44})$/); if (location.pathname === '/portfolio') show('portfolio', false); else if (m) m[1] === S.mint && S.tok ? show('trade', false) : open(m[1], false); else if (S.mint) show('trade', false); else { const l = load('last', null); l ? open(l, false) : show('trade', false) }
}
(async () => {
  document.body.dataset.mode = S.mode; paintBars(); Chart.init(); paintTok(); paintPanel(); paintPane();
  try { const b = await api('boot'); S.wallet = b.wallet; S.books = b.books || {}; S.claim = b.claim_sol } catch (e) { toast(e.message, 'bad') }
  setMode(S.mode); route(); loadBoard(); setInterval(live, 1500); live(); setInterval(() => { if (!document.hidden && S.view !== 'portfolio') loadBoard() }, 12000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { live(); Chart.load(true) } });
})();
