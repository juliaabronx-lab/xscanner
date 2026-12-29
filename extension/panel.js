/* The paper trading panel that sits on top of the trading site. It reads the coin from the page address and never touches the
   site's own buttons, wallet or orders. Everything it shows comes from the background worker. */
(() => {
  if (globalThis.__tdPanel) return; globalThis.__tdPanel = true;
  const {esc, price, usd, sol, pct, qty, cls, ago, now, cap, ask} = TD, Sites = globalThis.TDSites;
  const SITE = Sites.find(location.href)?.site; if (!SITE) return;
  const UI = {mode: 'practice', min: false, pos: {}, sound: true, quick: true};
  const S = {href: '', key: null, tok: null, px: null, err: '', book: null, tab: 'trade', busy: '', seen: null, amt: '', more: false, form: {type: 'limit', by: 'mc', px: '', amt: '', trail: '20'}, gone: false, hist: [], fails: 0};

  // ------------------------------------------------------------ frame
  const host = document.createElement('trenchdojo-panel'), root = host.attachShadow({mode: 'closed'});
  const css = new CSSStyleSheet(); css.replaceSync(`
:host{all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483000!important;color-scheme:dark}
*{box-sizing:border-box}form{margin:0}[hidden]{display:none!important}
.p,.toast,.quick{--bg:#0e1013;--card:#15181c;--raise:#1f2329;--line:#2b3037;--text:#ece8dd;--dim:#9aa0a7;--accent:#efe5cd;--ink:#15171a;--up:#3fcf8e;--down:#ff6675;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text)}
.hard{--accent:#ffa24d}
button,input,select{font:inherit;color:inherit;margin:0}button{cursor:pointer;background:none;border:0;padding:0}button:disabled{opacity:.4;cursor:default}
:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.p{position:fixed;width:292px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 50px #000b;overflow:hidden}
.hd{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 10px;cursor:grab;user-select:none;touch-action:none;border-bottom:1px solid var(--line);background:var(--card)}.hd:active{cursor:grabbing}
.hd svg{flex:none;display:block}.hd .t{flex:1;min-width:0;line-height:1.15}.hd .t b{font:600 14px var(--mono);letter-spacing:-.03em;white-space:nowrap}.hd .t small{display:block;font-size:11px;color:var(--dim);white-space:nowrap}
.seg{display:flex;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:2px}.seg button{padding:3px 7px;border-radius:6px;font-size:12px;color:var(--dim)}.seg .on{background:var(--accent);color:var(--ink);font-weight:600}
.ic{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:var(--dim);flex:none}.ic:hover{background:var(--raise);color:var(--text)}
.tabs{display:flex;padding:6px 8px 0;gap:2px}.tabs button{flex:1;padding:5px 2px;border-radius:7px;color:var(--dim);font-size:12.5px;white-space:nowrap}.tabs .on{background:var(--raise);color:var(--text)}
.bd{overflow:auto;padding:8px;scrollbar-width:thin;overscroll-behavior:contain}
.up{color:var(--up)}.down{color:var(--down)}small,.dim{color:var(--dim);font-size:12px}.n{font-family:var(--mono);font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.coin{display:flex;align-items:center;gap:9px;padding:2px 2px 9px}.coin>div{min-width:0;flex:1}.coin b{display:block;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.25}.coin small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.coin .r{text-align:right;flex:none}
.pic{width:34px;height:34px;border-radius:9px;object-fit:cover;background:var(--raise);display:grid;place-items:center;font-weight:700;color:var(--dim);flex:none}
.box{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:9px;margin-bottom:7px}.box:last-child{margin-bottom:0}
.h{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin:0 0 7px;font-weight:600}.h small{font-weight:400}.h.gap{margin-top:9px}
.four{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}.row{display:flex;gap:5px;margin-top:6px}.row input{flex:1}
.b{height:34px;border-radius:8px;padding:0 11px;font-weight:600;background:var(--raise);border:1px solid var(--line)}.b:hover:not(:disabled){filter:brightness(1.2)}.four .b{padding:0;font-family:var(--mono);letter-spacing:-.03em}
.by{color:var(--up);background:#133126;border-color:#1d4a39}.sl{color:var(--down);background:#351a20;border-color:#532730}.main{background:var(--accent);border-color:var(--accent);color:var(--ink)}.w{width:100%}
input,select{width:100%;min-width:0;height:34px;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:0 9px}input[type=number]{font-family:var(--mono);appearance:textfield;-moz-appearance:textfield}input::-webkit-inner-spin-button{display:none}input::placeholder{color:#7d838a}input[type=checkbox]{width:15px;height:15px;accent-color:var(--accent);flex:none}
.hold{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px}.hold small{display:block;font-size:11.5px}.hold b{font-weight:600}.hold .big{font-size:20px;line-height:1.2}
label{display:block;font-size:12px;color:var(--dim);margin-top:7px}label input,label select{margin-top:3px;color:var(--text);font-size:13px}label.c{display:flex;gap:8px;align-items:center;color:var(--text)}label.c input{margin:0}
.pair select{padding:0 5px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:6px}.hint{font-size:12px;color:var(--dim);margin:7px 0 0}.link{color:var(--dim);text-decoration:underline;text-underline-offset:3px;font-size:12px;white-space:nowrap}.link:hover{color:var(--text)}
.li{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid var(--line)}.li:first-child{border:0;padding-top:0}.li:last-child{padding-bottom:0}.li>span{flex:1;min-width:0}.li b{font-weight:600}.li small{display:block;font-size:11.5px}.li .r{flex:none;text-align:right}
.empty{padding:16px 8px;text-align:center;color:var(--dim)}.empty b{display:block;color:var(--text)}
.ft{padding:0 10px 8px;display:flex;justify-content:space-between;font-size:11.5px;color:var(--dim)}
.pill{width:auto;border-radius:12px}.pill .hd{border:0;padding:7px 8px}
.toasts{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:grid;gap:6px;width:max-content;max-width:340px}
.toast{background:var(--raise);border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:9px;padding:9px 12px;box-shadow:0 10px 30px #000a}.toast.good{border-left-color:var(--up)}.toast.bad{border-left-color:var(--down)}
.quick{position:fixed;height:28px;border-radius:8px;padding:0 9px;font-weight:600;font-size:12px;color:var(--ink);background:#efe5cd;border:1px solid #15171a55;box-shadow:0 6px 18px #0009;white-space:nowrap}.quick:hover{filter:brightness(1.07)}`);
  root.adoptedStyleSheets = [css];
  root.innerHTML = '<section class="p" aria-label="Paper trading"></section><button type="button" class="quick" hidden></button><div class="toasts" role="status"></div>';
  const P = root.querySelector('.p'), Q = root.querySelector('.quick'), $ = s => P.querySelector(s);
  const LOGO = '<svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#efe5cd"/><path d="M7 9.5h18M9.5 14.5h13M11.5 9.5V25M20.5 9.5V25" fill="none" stroke="#15171a" stroke-width="2.8" stroke-linecap="round"/></svg>';
  const ICON = d => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  // typing in the panel must not trigger the site's own keyboard shortcuts
  for (const ev of ['keydown', 'keyup', 'keypress', 'paste', 'wheel']) host.addEventListener(ev, e => e.stopPropagation(), {passive: true});
  P.addEventListener('error', e => { if (e.target.matches?.('img.pic')) { const s = document.createElement('span'); s.className = 'pic'; s.textContent = e.target.dataset.ch; e.target.replaceWith(s) } }, true);
  const saveUI = () => chrome.storage.local.set({ui: UI}).catch(() => {});

  // ------------------------------------------------------------ feedback
  function toast(msg, kind = '') { const box = root.querySelector('.toasts'), d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => d.remove(), 4500) }
  let audio;
  function beep(kind) {
    if (!UI.sound) return;
    try { audio ||= new AudioContext(); audio.resume(); ({buy: [440, 660], win: [523, 659, 784], loss: [392, 294], bad: [180]})[kind].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .08; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.08, t); g.gain.exponentialRampToValueAtTime(.001, t + .16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .17) }) } catch {}
  }
  const tell = t => { S.seen?.add(t.id); toast(TD.fillText(t), t.side === 'buy' || t.pnl >= 0 ? 'good' : 'bad'); beep(t.side === 'buy' ? 'buy' : t.pnl >= 0 ? 'win' : 'loss') };

  // ------------------------------------------------------------ talking to the background
  function setBook(b) { if (b && b.mode === UI.mode && !(S.book?.mode === b.mode && b.ver < S.book.ver)) { S.book = b; paint() } }
  async function act(op, body = {}, label = '', done) {
    if (S.busy) return; S.busy = label || op; paint();
    try { const r = await ask(op, {mode: UI.mode, rid: crypto.randomUUID(), ...body}); setBook(r.book); if (r.trade) tell(r.trade); done?.(r) }
    catch (e) { toast(e.message, 'bad'); beep('bad'); if (e.gone) S.gone = true }
    finally { S.busy = ''; paint() }
  }
  let polling = false, last = 0;
  async function live() {
    if (polling || S.gone) return;
    if (document.hidden && (!S.book?.orders.length || Date.now() - last < 5000)) return;
    polling = true; last = Date.now(); const mint = S.tok?.mint, mode = UI.mode;
    try {
      const r = await ask('live', {mode, mint, info: true}); S.fails = 0;
      if (mode !== UI.mode) return;
      if (mint && mint === S.tok?.mint) { S.px = r.q?.px ?? null; if (r.token) S.tok = {...S.tok, ...r.token} }
      if (!S.seen) S.seen = new Set(r.recent.map(t => t.id));
      else for (const t of r.recent) if (!S.seen.has(t.id)) { if (t.kind !== 'market' && now() - t.ts < 90) tell(t); S.seen.add(t.id) }
      setBook(r.book);
    } catch (e) { if (e.gone) { S.gone = true; paint() } else if (++S.fails === 4) toast(e.message, 'bad') } finally { polling = false }
  }

  // ------------------------------------------------------------ which coin is open
  let hunt = 0;
  async function open(key) {
    const n = ++hunt; Object.assign(S, {key, tok: null, px: null, err: '', amt: '', hist: []}); S.form.px = ''; S.form.amt = ''; if (key) S.tab = 'trade'; paint();
    for (let i = 0; key && n === hunt && i < 12; i++) {
      try {
        const t = await ask('resolve', {key, seen: SITE === 'Axiom' ? Sites.mentioned(document.documentElement.innerHTML) : []});
        if (n !== hunt) return;
        if (t) { S.tok = t; S.px = t.px; S.err = ''; paint(); live(); return }
      } catch (e) { if (e.gone) { S.gone = true; paint(); return } }
      if (i === 3) { S.err = "This coin isn't listed by the price service yet. Still trying."; paint() }
      await new Promise(r => setTimeout(r, Math.min(1000 + i * 700, 5000)));
    }
    if (n === hunt && key) { S.err = "Couldn't find a live price for this coin."; paint() }
  }
  function watch() {
    if (location.href !== S.href) { S.href = location.href; const key = Sites.find(S.href)?.key || null; if (key !== S.key) open(key) }
    if (!host.isConnected) document.documentElement.append(host);         // some sites rebuild the page and drop it
  }

  // ------------------------------------------------------------ painting
  const pic = t => t.icon ? `<img class="pic" src="${esc(t.icon)}" alt="" referrerpolicy="no-referrer" data-ch="${esc((t.symbol || '?')[0])}">` : `<span class="pic">${esc((t.symbol || '?')[0])}</span>`;
  const holding = () => S.tok && S.book?.positions.find(p => p.mint === S.tok.mint);
  function target() {
    const f = S.form, v = parseFloat(f.px); if (!Number.isFinite(v)) return null;
    if (f.by === 'pct') { const base = f.type === 'limit' ? S.px : holding()?.avg || S.px; return base * (1 + (f.type === 'sl' ? -Math.abs(v) : v) / 100) }
    return f.by === 'mc' ? (S.tok?.supply ? v * 1000 / S.tok.supply : null) : v;
  }
  let shell = '', bodyKey = '';
  function paint() {
    const b = S.book, p = holding(); P.classList.toggle('hard', UI.mode === 'hard'); P.classList.toggle('pill', UI.min);
    const sk = JSON.stringify([UI.min, UI.mode]);
    if (sk !== shell) {
      shell = sk; bodyKey = '';
      P.innerHTML = `<div class="hd">${LOGO}<div class="t"><b id="eq">–</b><small id="sub">Paper balance</small></div>${UI.min ? '' : `<div class="seg" role="group" aria-label="Mode">${[['practice', 'Practice'], ['hard', 'Hard']].map(([m, l]) => `<button type="button" data-mode="${m}" class="${m === UI.mode ? 'on' : ''}" aria-pressed="${m === UI.mode}">${l}</button>`).join('')}</div>`}<button type="button" class="ic" data-do="min" aria-label="${UI.min ? 'Open' : 'Minimise'} paper trading panel" title="${UI.min ? 'Open' : 'Minimise'}">${ICON(UI.min ? 'M4 10l4-4 4 4' : 'M4 8h8')}</button></div>`
        + (UI.min ? '' : '<div class="tabs"></div><div class="bd"></div><div class="ft"><span>Play money. The site\'s own buttons use real money.</span><button type="button" class="link" data-do="portfolio">Portfolio</button></div>');
    }
    $('#eq').textContent = b ? sol(b.equity) + ' SOL' : '–';
    const tot = p ? p.pnl : b ? b.equity - b.funded : null, tp = p ? TD.pnlPct(p) : b?.funded ? tot / b.funded * 100 : null;
    $('#sub').innerHTML = UI.min && p ? `${esc(p.symbol)} <span class="${cls(tot)}">${pct(tp)}</span>` : b ? `Paper <span class="${cls(b.equity - b.funded)}">${sol(b.equity - b.funded, 1)}</span>` : 'Paper balance';
    if (UI.min) return place();
    $('.tabs').innerHTML = [['trade', 'Trade'], ['positions', 'Positions', b?.positions.length], ['orders', 'Orders', b?.orders.length], ['settings', 'Settings']].map(([k, l, n]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}${n ? ' ' + n : ''}</button>`).join('');
    if (S.gone) { bodyKey = ''; $('.bd').innerHTML = '<div class="empty"><b>TrenchDojo was updated</b>Reload this page to keep trading. Your positions are safe.</div>'; return place() }
    if (b) ({trade: paintTrade, positions: paintPositions, orders: paintOrders, settings: paintSettings})[S.tab](b, p);
    place();
  }
  /** Rebuild the body only when its structure changes, so typing and focus survive the live updates. */
  function body(key, html) {
    key = S.tab + JSON.stringify(key); if (key === bodyKey) return false; bodyKey = key;
    const el = $('.bd'), id = root.activeElement?.id, top = el.scrollTop; el.innerHTML = html(); el.scrollTop = top; if (id) P.querySelector('#' + CSS.escape(id))?.focus({preventScroll: true}); return true;
  }
  const claimBox = b => UI.mode === 'hard' && b.cash < 0.01 && now() - b.last_claim > 86400 ? '<div class="box"><div class="h">Hard mode</div><p class="hint">You get 1 paper SOL a day and no resets. Grow it from there.</p><div class="row"><button type="button" class="b main w" data-do="claim">Claim 1 paper SOL</button></div></div>' : '';
  function paintTrade(b, p) {
    const t = S.tok, s = b.settings, f = S.form;
    if (!t) return void body([S.key, S.err, !!claimBox(b)], () => claimBox(b) + (S.key ? `<div class="empty">${S.err ? `<b>${esc(S.err)}</b>` : 'Finding this coin…'}</div>` : `<div class="empty"><b>Open a coin to trade it</b>The panel follows whatever coin you open on ${SITE}.</div>`) + `<form class="row" id="paste"><input id="addr" autocomplete="off" spellcheck="false" placeholder="Or paste a coin address" aria-label="Coin address"><button class="b">Open</button></form>`);
    const mine = b.orders.filter(o => o.mint === t.mint), off = S.busy || !S.px ? 'disabled' : '', offS = off || (p ? '' : 'disabled'), wait = k => S.busy === k ? '…' : null, sym = esc(t.symbol);
    body([t.mint, t.symbol, t.icon, !!p, mine.map(o => [o.id, o.px, o.note]), off, S.busy, S.more, f.type, f.by, s, !!claimBox(b)], () => claimBox(b) + `
      <div class="coin">${pic(t)}<div><b>${sym}</b><small>${esc(t.name)}</small></div><div class="r"><b class="n" id="mc"></b><small class="n" id="px"></small></div></div>
      ${p ? '<div class="box hold" id="hold"></div>' : ''}
      <div class="box"><div class="h">Buy <small>Free <span class="n" id="free"></span> SOL</small></div><div class="four">${s.buys.map(v => `<button type="button" class="b by" data-buy="${v}" ${off}>${wait('b' + v) ?? v}</button>`).join('')}</div>
        <form class="row" id="buyForm"><input id="amt" type="number" step="any" min="0" inputmode="decimal" placeholder="Amount in SOL" aria-label="Buy amount in SOL" value="${esc(S.amt)}"><button class="b by" ${off}>${wait('b') ?? 'Buy'}</button></form></div>
      <div class="box"><div class="h">Sell <small id="have"></small></div><div class="four">${s.sells.map(v => `<button type="button" class="b sl" data-sell="${v}" ${offS}>${wait('s' + v) ?? v + '%'}</button>`).join('')}</div>${p ? `<div class="row"><button type="button" class="b w" data-do="initials" ${offS} title="Sell just enough to get back what you paid">Take out what I paid</button></div>` : ''}</div>
      <div class="box">${S.more ? `<form id="orderForm"><div class="h">Automatic order <button type="button" class="link" data-do="more">Hide</button></div><select id="oType" aria-label="Order type">${[['limit', 'Limit buy'], ['tp', 'Take profit'], ['sl', 'Stop loss'], ['trail', 'Trailing stop']].map(([v, l]) => `<option value="${v}" ${v === f.type ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${f.type === 'trail' ? `<label>Sell when it falls this far from its high (%)<input id="oTrail" type="number" step="any" value="${esc(f.trail)}"></label>` : `<div class="pair"><label>${f.type === 'limit' ? 'Buy at' : 'Sell at'}<input id="oPx" type="number" step="any" value="${esc(f.px)}" placeholder="${f.by === 'mc' ? 'e.g. 250' : f.by === 'pct' ? (f.type === 'limit' ? 'e.g. -20' : 'e.g. 50') : 'USD price'}"></label><label>Measured in<select id="oBy">${[['mc', 'Cap, in $K'], ['px', 'Price, in $'], ['pct', f.type === 'limit' ? '% from now' : f.type === 'sl' ? '% below entry' : '% above entry']].map(([v, l]) => `<option value="${v}" ${v === f.by ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`}
        <label>${f.type === 'limit' ? 'Spend (SOL)' : 'Share to sell (%)'}<input id="oAmt" type="number" step="any" value="${esc(f.amt)}" placeholder="${f.type === 'limit' ? s.buys[0] : 100}"></label><p class="hint" id="oHint"></p><div class="row"><button class="b main w" ${f.type === 'limit' ? off : offS}>${wait('order') ?? 'Place order'}</button></div></form>`
        : '<button type="button" class="b w" data-do="more">Limit, target or stop</button>'}${mine.length ? `<div class="row"></div>${mine.map(o => orderRow(o)).join('')}` : ''}</div>`);
    $('#mc').textContent = S.px ? cap(S.px, t.supply) : 'No price'; $('#px').textContent = t.supply ? price(S.px) : ''; $('#free').textContent = sol(b.cash); $('#have').textContent = p ? qty(p.qty) + ' ' + t.symbol : 'Nothing to sell';
    if (p) $('#hold').innerHTML = `<div><small>Profit</small><b class="n big ${cls(p.pnl)}">${pct(TD.pnlPct(p))}</b></div><div><small>In SOL</small><b class="n big ${cls(p.pnl)}">${sol(p.pnl, 1)}</b></div><div><small>Worth now</small><b class="n">${sol(p.value)}</b></div><div><small>Entry</small><b class="n">${cap(p.avg, p.supply)}</b></div><div><small>Bought</small><b class="n">${sol(p.bought)}</b></div><div><small>Sold</small><b class="n">${sol(p.sold)}</b></div>`;
    hint();
  }
  function hint() {
    const el = $('#oHint'), f = S.form; if (!el) return; const px = target();
    el.textContent = f.type === 'trail' ? 'The stop rises with the price and never moves down.' : px > 0 && S.px ? `${cap(px, S.tok?.supply)}, ${pct((px / S.px - 1) * 100)} from now.` : 'Orders fill while your browser is open.';
  }
  const orderRow = (o, name) => `<div class="li"><span>${name ? `<b>${esc(o.symbol)}</b> ` : ''}${TD.orderText(o)}<small>at ${TD.orderAt(o)}${o.auto ? ', automatic' : ''}</small>${o.note ? `<small class="down">${esc(o.note)}</small>` : ''}</span><button type="button" class="link" data-cancel="${esc(o.id)}">Cancel</button></div>`;
  function paintPositions(b) {
    const rows = b.positions; body([rows.map(p => [p.mint, sol(p.value), pct(TD.pnlPct(p))]), S.busy], () => claimBox(b) + (rows.length ? `<div class="box">${rows.map(p => `<div class="li"><span><button type="button" data-open="${esc(p.mint)}"><b>${esc(p.symbol)}</b></button><small>Paid ${sol(p.bought)} SOL</small></span><span class="r n"><span class="${cls(p.pnl)}">${pct(TD.pnlPct(p))}</span><small>${sol(p.pnl, 1)} SOL</small></span><button type="button" class="b sl" data-sellall="${esc(p.mint)}" ${S.busy ? 'disabled' : ''}>Sell all</button></div>`).join('')}</div>` : '<div class="empty"><b>No open positions</b>Coins you buy stay here on every site and after a refresh.</div>'));
  }
  function paintOrders(b) { body(b.orders, () => b.orders.length ? `<div class="box">${b.orders.map(o => orderRow(o, true)).join('')}</div><p class="hint">Orders fill while your browser is open, even with this tab closed.</p>` : '<div class="empty"><b>No waiting orders</b>Set a limit, target or stop from the Trade tab.</div>') }
  function paintSettings(b) {
    const s = b.settings, lock = UI.mode === 'hard' ? 'disabled title="Fixed in hard mode"' : '', f = (id, l, v, x = '') => `<label>${l}<input type="number" step="any" id="${id}" value="${v}" ${x}></label>`;
    body([UI.mode, s, UI.sound, UI.quick], () => `<form id="setForm"><div class="box"><div class="h">Quick buy (SOL)</div><div class="four">${s.buys.map((v, i) => `<input type="number" step="any" data-b id="b${i}" value="${v}" aria-label="Quick buy ${i + 1}">`).join('')}</div><div class="h gap">Quick sell (%)</div><div class="four">${s.sells.map((v, i) => `<input type="number" step="any" data-s id="s${i}" value="${v}" aria-label="Quick sell ${i + 1}">`).join('')}</div></div>
      <div class="box"><div class="h">Added to every buy</div><div class="pair">${f('sTp', 'Take profit % (0 off)', s.auto_tp_pct)}${f('sSl', 'Stop loss % (0 off)', s.auto_sl_pct)}</div></div>
      <div class="box"><div class="h">Real-life costs</div><div class="pair">${f('sFee', 'Site fee (%)', s.fee_pct, lock)}${f('sPri', 'Priority fee (SOL)', s.priority_sol, lock)}${f('sDel', 'Landing time (sec)', s.delay_s, lock)}${f('sImp', 'Slippage limit (%)', s.max_impact_pct)}</div><p class="hint">The pool's own fee is added for you.</p></div>
      <div class="box"><label class="c"><input type="checkbox" id="sSound" ${UI.sound ? 'checked' : ''}>Sounds</label><label class="c"><input type="checkbox" id="sQuick" ${UI.quick ? 'checked' : ''}>Paper buy button on coin lists</label></div><button class="b main w">Save settings</button></form>`);
  }

  // ------------------------------------------------------------ clicks
  const buy = (v, label = 'b') => S.tok && act('buy', {mint: S.tok.mint, sol: v}, label);
  root.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || t.disabled) return; const d = t.dataset;
    if (d.mode) { if (S.busy) return; UI.mode = d.mode; S.book = null; S.seen = null; saveUI(); paint(); live() }
    else if (d.tab) { S.tab = d.tab; $('.bd').scrollTop = 0; paint() } else if (d.buy) buy(+d.buy, 'b' + d.buy); else if (d.sell) act('sell', {mint: S.tok.mint, pct: +d.sell}, 's' + d.sell);
    else if (d.sellall) act('sell', {mint: d.sellall, pct: 100}); else if (d.cancel) act('cancel', {id: d.cancel}, '', () => toast('Order cancelled'));
    else if (d.open) open(d.open);
    else if (d.do === 'min') { UI.min = !UI.min; saveUI(); paint() } else if (d.do === 'more') { S.more = !S.more; if (S.more && holding() && S.form.type === 'limit') { S.form.type = 'tp'; S.form.by = 'pct' } paint() }
    else if (d.do === 'initials') act('sell', {mint: S.tok.mint, initials: true}, 'initials'); else if (d.do === 'claim') act('claim', {}, '', () => toast('1 paper SOL added', 'good'));
    else if (d.do === 'portfolio') ask('portfolio', {mode: UI.mode}).catch(x => toast(x.message, 'bad'));
  });
  P.addEventListener('submit', e => {
    e.preventDefault(); const f = S.form, v = id => $('#' + id).value;
    if (e.target.id === 'buyForm') buy(v('amt'));
    if (e.target.id === 'paste') { const a = v('addr').trim(); Sites.valid(a) ? open(a) : toast('That is not a Solana coin address.', 'bad') }
    if (e.target.id === 'orderForm') {
      const o = {side: f.type === 'limit' ? 'buy' : 'sell', type: f.type, mint: S.tok.mint}, px = target();
      if (f.type === 'trail') o.trail_pct = f.trail; else { if (!(px > 0)) return toast('Enter a target first.', 'bad'); o.px = px }
      if (f.type === 'limit') o.sol = f.amt || S.book.settings.buys[0]; else o.pct = f.amt || 100;
      act('order', o, 'order', () => { f.px = ''; f.amt = ''; bodyKey = ''; toast('Order placed', 'good') });
    }
    if (e.target.id === 'setForm') {
      UI.sound = $('#sSound').checked; UI.quick = $('#sQuick').checked; saveUI(); const list = q => [...P.querySelectorAll(q)].map(i => i.value);
      act('settings', {settings: {buys: list('[data-b]'), sells: list('[data-s]'), auto_tp_pct: v('sTp'), auto_sl_pct: v('sSl'), fee_pct: v('sFee'), priority_sol: v('sPri'), delay_s: v('sDel'), max_impact_pct: v('sImp')}}, '', () => { S.tab = 'trade'; toast('Settings saved', 'good') });
    }
  });
  P.addEventListener('input', e => { const k = {oPx: 'px', oAmt: 'amt', oTrail: 'trail'}[e.target.id]; if (k) { S.form[k] = e.target.value; hint() } if (e.target.id === 'amt') S.amt = e.target.value });
  P.addEventListener('change', e => { if (e.target.id === 'oType') { Object.assign(S.form, {type: e.target.value, px: '', amt: ''}); paint() } if (e.target.id === 'oBy') { S.form.by = e.target.value; S.form.px = ''; paint() } });

  // ------------------------------------------------------------ moving it
  function place(x, y) {
    const at = UI.pos[SITE] || {x: 16, y: Math.max(80, innerHeight - 560)}; x ??= at.x; y ??= at.y;
    P.style.left = Math.max(8, Math.min(x, innerWidth - P.offsetWidth - 8)) + 'px'; P.style.top = Math.max(8, Math.min(y, innerHeight - P.offsetHeight - 8)) + 'px';
  }
  P.addEventListener('pointerdown', e => {
    const h = e.target.closest('.hd'); if (!h || e.target.closest('button') || e.button) return; e.preventDefault(); h.setPointerCapture(e.pointerId);
    const r = P.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, move = m => { UI.pos[SITE] = {x: m.clientX - dx, y: m.clientY - dy}; place() };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', () => { h.removeEventListener('pointermove', move); const q = P.getBoundingClientRect(); UI.pos[SITE] = {x: q.left, y: q.top}; saveUI() }, {once: true});
  });
  addEventListener('resize', () => place());

  // ------------------------------------------------------------ paper buy from a list of coins
  let hot = null, off;
  document.addEventListener('mouseover', e => {
    if (e.target === host) return clearTimeout(off);
    const a = UI.quick && e.target.closest?.('a[href]'), key = a && Sites.find(a.href)?.key;
    if (!key || key === S.key) { clearTimeout(off); off = setTimeout(() => { Q.hidden = true }, 350); return }
    clearTimeout(off); hot = key; const r = a.getBoundingClientRect(), v = S.book?.settings.buys[0] ?? 0.1;
    Q.textContent = `Paper buy ${v}`; Q.hidden = false; Q.style.left = Math.max(8, Math.min(r.right - Q.offsetWidth - 6, innerWidth - Q.offsetWidth - 8)) + 'px'; Q.style.top = Math.max(8, Math.min(r.top + 6, innerHeight - 40)) + 'px';
  }, {passive: true});
  addEventListener('scroll', () => { Q.hidden = true }, {capture: true, passive: true});
  Q.addEventListener('click', async e => {
    e.stopPropagation(); if (S.busy) return; const key = hot, v = S.book?.settings.buys[0] ?? 0.1; Q.textContent = 'Buying…';
    try { const t = await ask('resolve', {key, seen: SITE === 'Axiom' ? Sites.mentioned(document.documentElement.innerHTML) : []}); if (!t) throw new Error('No live price for this coin yet.'); await act('buy', {mint: t.mint, sol: v}) }
    catch (x) { toast(x.message, 'bad') } finally { Q.hidden = true }
  });

  // ------------------------------------------------------------ start
  chrome.storage.onChanged.addListener((c, area) => { const n = area === 'local' && c.ui?.newValue; if (!n) return; const m = UI.mode; Object.assign(UI, n); if (m !== UI.mode) { S.book = null; S.seen = null; live() } paint() });
  chrome.storage.local.get('ui').then(d => { Object.assign(UI, d.ui || {}); document.documentElement.append(host); paint(); watch(); live(); setInterval(watch, 300); setInterval(live, 1500); document.addEventListener('visibilitychange', () => { if (!document.hidden) live() }) });
})();
