/* The paper trading panel that sits on top of the trading site. It reads the coin from the page address and never touches the
   site's own buttons, wallet or orders. Everything it shows comes from the background worker. */
(() => {
  if (globalThis.__lpPanel) return; globalThis.__lpPanel = true;
  const {esc, price, sol, pct, qty, cls, now, cap, ask, amt, money, ICON, SOLM, LOGO, BRAND, Cards} = TD, Sites = globalThis.TDSites;
  const SITE = Sites.find(location.href)?.site; if (!SITE) return;
  const UI = {mode: 'practice', min: false, pos: {}, sound: true, quick: true, unit: 'sol', card: {}, live: false, livePos: null};
  const S = {href: '', key: null, tok: null, px: null, rate: null, err: '', book: null, tab: 'instant', busy: '', seen: null, edit: false, gone: false, fails: 0,
    form: {side: 'buy', type: 'market', by: 'mc', px: '', buy: '', sell: ''}};

  // ------------------------------------------------------------ frame
  const host = document.createElement(BRAND.toLowerCase() + '-panel'), root = host.attachShadow({mode: 'closed'});
  const css = new CSSStyleSheet(); css.replaceSync(TD.CSS + `
:host{all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483000!important;color-scheme:dark}
.p{position:fixed;width:324px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--line2);border-radius:8px;box-shadow:0 16px 50px #000b;overflow:hidden;user-select:none}
.hd{display:flex;align-items:center;gap:3px;height:36px;padding:0 6px 0 10px;cursor:grab;touch-action:none;border-bottom:1px solid var(--line);flex:none}.hd:active{cursor:grabbing}.hd .logo{margin-right:5px}
.lp .pre{height:24px;padding:0 5px;color:var(--t2);border-radius:5px}.lp .pre:hover{background:var(--raise)}.lp .pre.on{color:var(--acc);font-weight:700}.lp .chip.hard{color:var(--warn);border-color:#dcc13c55}
.cn{display:flex;align-items:center;gap:7px;height:36px;padding:0 6px 0 10px;border-bottom:1px solid var(--line);flex:none}.cn>b{font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cn .mc{color:var(--t3);white-space:nowrap}.pic{width:20px;height:20px;border-radius:4px;object-fit:cover;background:var(--raise);display:grid;place-items:center;color:var(--t2);font-size:11px;flex:none}
.tb{display:flex;gap:15px;padding:0 10px;border-bottom:1px solid var(--line);flex:none}.lp .tb button{height:32px;color:var(--t3);border-bottom:2px solid transparent;white-space:nowrap;margin-bottom:-1px}.lp .tb button:hover{color:var(--t2)}.lp .tb .on{color:var(--t1);border-color:var(--t1)}
.bd{overflow:auto;padding:10px;scrollbar-width:thin;overscroll-behavior:contain;flex:1}
.h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;white-space:nowrap}.h>b{font-weight:600;font-size:13px}.h>span{overflow:hidden;text-overflow:ellipsis;color:var(--t2)}
.gd{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}.lp .gd button{height:28px;border-radius:99px;border:1px solid;font-weight:600;transition:background .1s}.lp .gd .gb{color:var(--up);border-color:#2fe3ac99}.lp .gd .gs{color:var(--down);border-color:#ec397a99}.lp .gd .gb:hover:not(:disabled){background:#2fe3ac26}.lp .gd .gs:hover:not(:disabled){background:#ec397a26}.lp .gd button:active:not(:disabled){transform:scale(.96)}
.lp .gd input{height:28px;border-radius:99px;text-align:center;padding:0 4px}
.rl{display:flex;align-items:center;gap:12px;margin-top:9px;height:18px;color:var(--t2);white-space:nowrap}.rl span,.lp .rl button,.rl label{display:inline-flex;align-items:center;gap:4px}.rl .i{width:12px;height:12px}.rl .e{margin-left:auto}.rl label{cursor:pointer;gap:6px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:7px}.fld{display:flex;align-items:center;background:var(--field);border:1px solid var(--line);border-radius:6px;padding-left:9px;color:var(--t3);white-space:nowrap;height:32px}.fld:focus-within{border-color:var(--acc)}.lp .fld input{border:0;background:none;text-align:right;color:var(--t1);height:30px}
.tpsl{margin-top:9px}.tb.in{padding:0;margin-top:4px}.sep{border-top:1px solid var(--line);margin:11px -10px}
.ft{display:grid;grid-template-columns:repeat(3,1fr) 1.45fr;border-top:1px solid var(--line);flex:none;width:100%;text-align:center}.lp .ft{height:44px}.ft>span{display:grid;align-content:center;border-left:1px solid var(--line);min-width:0;font-size:12px;white-space:nowrap}.ft>span:first-child{border:0}.ft em{font-style:normal}.ft small{font-size:10.5px;color:var(--t3)}.lp .ft:hover{background:#15161a}
.box{border:1px solid var(--line);border-radius:7px;overflow:hidden;margin:10px 0 0}.box .am{white-space:nowrap;display:flex;align-items:center;padding:0 10px;color:var(--t3);font-size:11px;gap:8px}.lp .box .am input{border:0;background:none;text-align:right;height:36px;font-size:14px;padding:0}.box .q{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--line)}.lp .box .q button{height:27px;color:var(--t2);border-left:1px solid var(--line)}.lp .box .q button:first-child{border:0}.lp .box .q button:hover{background:var(--raise);color:var(--t1)}.lp .box select{appearance:none;border:0;background:var(--raise);border-radius:4px;height:22px;padding:0 7px;color:var(--t2);cursor:pointer}.lp select option{background:var(--bg)}
.hint{color:var(--t3);margin:8px 0 10px;min-height:16px}
.li{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid var(--line)}.li:first-child{border:0;padding-top:0}.li>span{flex:1;min-width:0}.li b{font-weight:600}.li small{display:block;color:var(--t3);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.li .r{flex:none;text-align:right}.lp .pill{height:24px;padding:0 10px;border-radius:99px;border:1px solid #ec397a99;color:var(--down);font-weight:600;white-space:nowrap}.lp .pill:hover:not(:disabled){background:#ec397a26}.lp .pill.n{border-color:var(--line2);color:var(--t2)}.lp .pill.n:hover{background:var(--raise)}
.mini{width:auto}.mini .hd{border:0;gap:10px}.mini .hd span{color:var(--t3)}.mini .hd b{font-weight:600;color:var(--t1);margin-left:4px}.mini .hd b.up{color:var(--up)}.mini .hd b.down{color:var(--down)}
.lc{position:fixed;width:300px;border-radius:8px;overflow:hidden;border:1px solid var(--line2);box-shadow:0 16px 50px #000b;cursor:grab;touch-action:none}.lc canvas{display:block;width:100%;height:auto}.lc div{position:absolute;right:6px;bottom:6px;display:flex;gap:2px;background:#0b0c0fcc;border-radius:6px;opacity:0;transition:opacity .15s}.lc:hover div,.lc:focus-within div{opacity:1}
.set{width:400px}.set .in{padding:12px;display:grid;gap:12px}.set .three{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.set .tri{border:1px solid var(--line2);border-radius:8px;overflow:hidden;text-align:center}.set .tri:focus-within{border-color:var(--acc)}.lp .set .tri input{border:0;border-radius:0;background:none;text-align:center;height:38px;font-size:14px}.set .tri span{display:flex;justify-content:center;gap:5px;align-items:center;border-top:1px solid var(--line);height:28px;font-size:10.5px;color:var(--t3);background:var(--bg2)}.set .ck{display:flex;align-items:center;gap:8px;color:var(--t2);cursor:pointer}.set p{margin:0;color:var(--t3)}.set .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.toasts{position:fixed;left:50%;top:18px;transform:translateX(-50%);display:grid;gap:6px;width:max-content;max-width:360px;z-index:9}.toast{background:var(--bg);border:1px solid var(--line2);border-radius:7px;padding:9px 12px;box-shadow:0 10px 30px #000a;display:flex;gap:8px;align-items:center}.toast .i{color:var(--acc)}.toast.good .i{color:var(--up)}.toast.bad .i,.toast.loss .i{color:var(--down)}
.lp .quick{position:fixed;height:26px;border-radius:99px;padding:0 10px;font-weight:700;color:#0b0c0f;background:var(--acc);box-shadow:0 6px 18px #0009;white-space:nowrap;display:inline-flex;align-items:center;gap:4px}.lp .quick .i{width:12px;height:12px}.lp .quick:hover{filter:brightness(1.12)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}`);
  root.adoptedStyleSheets = [css];
  root.innerHTML = '<div class="lp"><section class="p" aria-label="Paper trading"></section><section class="lc" aria-label="Live PnL card" hidden><canvas width="1200" height="808"></canvas><div></div></section><button type="button" class="quick" hidden></button><div class="toasts" role="status"></div></div>';
  const LP = root.firstElementChild, P = root.querySelector('.p'), Q = root.querySelector('.quick'), LC = root.querySelector('.lc'), $ = s => P.querySelector(s);
  LC.lastElementChild.innerHTML = [['unit', 'swap', 'Switch SOL and USD'], ['share', 'up', 'Share or customize'], ['live', 'x', 'Hide this card']].map(([d, i, l]) => `<button type="button" class="ib" data-do="${d}" title="${l}" aria-label="${l}">${ICON[i]}</button>`).join('');
  // typing in the panel must not trigger the site's own keyboard shortcuts
  for (const ev of ['keydown', 'keyup', 'keypress', 'paste', 'wheel']) host.addEventListener(ev, e => e.stopPropagation(), {passive: true});
  P.addEventListener('error', e => { if (e.target.matches?.('img.pic')) { const s = document.createElement('span'); s.className = 'pic'; s.textContent = e.target.dataset.ch; e.target.replaceWith(s) } }, true);
  const saveUI = () => { chrome.storage.local.set({ui: UI}).catch(() => {}); paint() };

  // ------------------------------------------------------------ feedback
  function toast(msg, kind = '') { const box = root.querySelector('.toasts'), d = document.createElement('div'); d.className = 'toast ' + kind; d.innerHTML = ICON[kind === 'bad' ? 'x' : 'ok'] + `<span>${esc(msg)}</span>`; box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => d.remove(), 4500) }
  let audio;
  function beep(kind) {
    if (!UI.sound) return;
    try { audio ||= new AudioContext(); audio.resume(); ({buy: [440, 660], win: [523, 659, 784], loss: [392, 294], bad: [180]})[kind].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .08; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.08, t); g.gain.exponentialRampToValueAtTime(.001, t + .16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .17) }) } catch {}
  }
  const tell = t => { S.seen?.add(t.id); toast(TD.fillText(t), t.side === 'buy' || t.pnl >= 0 ? 'good' : 'loss'); beep(t.side === 'buy' ? 'buy' : t.pnl >= 0 ? 'win' : 'loss') };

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
      const r = await ask('live', {mode, mint, info: true}); S.fails = 0; S.rate = r.sol_usd ?? S.rate;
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
    const n = ++hunt; Object.assign(S, {key, tok: null, px: null, err: ''}); S.form.px = ''; if (key && !['instant', 'order'].includes(S.tab)) S.tab = 'instant'; paint();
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
  const cash = (v, plus) => money(v, UI.unit, S.rate, plus), set = () => S.book.settings, now_p = () => set().presets[set().active];
  const LINES = {market: 'Market', limit: 'Limit', tp: 'Target', sl: 'Stop', trail: 'Trail'};
  function target() {
    const f = S.form, v = parseFloat(f.px); if (!Number.isFinite(v)) return null;
    if (f.by === 'pct') { const down = f.type === 'limit' || f.type === 'sl', base = f.type === 'limit' ? S.px : holding()?.avg || S.px; return base * (1 + (down ? -Math.abs(v) : v) / 100) }
    return f.by === 'mc' ? (S.tok?.supply ? v * 1000 / S.tok.supply : null) : v;
  }
  const btn = (d, icon, label, on) => `<button type="button" class="ib ${on ? 'on' : ''}" data-do="${d}" title="${label}" aria-label="${label}">${ICON[icon]}</button>`;
  let shell = '', bodyKey = '';
  function put(sel, html) { const el = $(sel); if (el && el._h !== html) { el._h = html; el.innerHTML = html } }
  function paint() {
    const b = S.book, p = holding(), t = S.tok; P.classList.toggle('mini', UI.min);
    const sk = String(UI.min); if (sk !== shell) { shell = sk; bodyKey = ''; P.innerHTML = UI.min ? '<div class="hd"></div>' : '<div class="hd"></div><div class="cn"></div><div class="tb"></div><div class="bd"></div><button type="button" class="ft" data-do="unit" title="Switch between SOL and USD"></button>' }
    const all = b ? b.equity - b.funded : null;
    if (UI.min) { put('.hd', `${LOGO(18)}<span>Balance<b>${b ? cash(b.equity) : '–'}</b></span><span>${p ? esc(t.symbol) : 'PnL'}<b class="${cls(p ? p.pnl : all)}">${p ? pct(TD.pnlPct(p)) : b ? cash(all, true) : '–'}</b></span>${btn('min', 'open', 'Open the paper trading panel')}`); place(); return live_card() }
    const hard = UI.mode === 'hard';
    put('.hd', LOGO(18) + [0, 1, 2].map(i => `<button type="button" class="pre ${b?.settings.active === i ? 'on' : ''}" data-pre="${i}" aria-pressed="${b?.settings.active === i}">P${i + 1}</button>`).join('') + btn('edit', S.edit ? 'ok' : 'pen', S.edit ? 'Save amounts' : 'Edit button amounts', S.edit) + btn('settings', 'gear', 'Trading settings') + `<span class="sp"></span><button type="button" class="chip ${hard ? 'hard' : ''}" data-do="mode" title="Play money. Click to switch between practice and hard mode.">${ICON.wallet}${hard ? 'Hard' : 'Practice'}</button>` + btn('min', 'min', 'Minimise'));
    put('.cn', (t ? `${pic(t)}<b title="${esc(t.name)}">${esc(t.symbol)}</b><span class="mc">${S.px ? cap(S.px, t.supply) + (t.supply ? ' MC' : '') : 'No price'}</span>` : `<b>${SITE}</b><span class="mc">no coin open</span>`) + '<span class="sp"></span>' + btn('live', 'card', 'Live PnL card', UI.live) + btn('share', 'up', 'Share PnL') + btn('cal', 'cal', 'PnL calendar') + btn('portfolio', 'list', 'Portfolio'));
    put('.tb', [['instant', 'Instant'], ['order', 'Order'], ['orders', 'Orders', b?.orders.length], ['positions', 'Positions', b?.positions.length]].map(([k, l, n]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? 'on' : ''}" aria-pressed="${S.tab === k}">${l}${n ? ` <span class="dim">${n}</span>` : ''}</button>`).join(''));
    const last = p || null, cell = (l, v, c = '') => `<span class="${c}"><small>${l}</small><em>${v}</em></span>`;
    put('.ft', cell('Bought', cash(last?.bought ?? 0), 'up') + cell('Sold', cash(last?.sold ?? 0), 'down') + cell('Holding', cash(last?.value ?? 0)) + cell('PnL', last ? `${cash(last.pnl, true)} (${pct(TD.pnlPct(last))})` : cash(0), cls(last?.pnl)));
    if (S.gone) { bodyKey = ''; $('.bd').innerHTML = `<div class="empty"><b>${BRAND} was updated</b>Reload this page to keep trading. Your positions are safe.</div>`; return place() }
    if (b) ({instant: paintInstant, order: paintOrder, positions: paintPositions, orders: paintOrders})[S.tab](b, p);
    place(); live_card();
  }
  /** Rebuild the body only when its structure changes, so typing and focus survive the live updates. */
  function body(key, html) {
    key = S.tab + JSON.stringify(key); if (key === bodyKey) return false; bodyKey = key;
    const el = $('.bd'), id = root.activeElement?.id, top = el.scrollTop; el.innerHTML = html(); el.scrollTop = top; if (id) P.querySelector('#' + CSS.escape(id))?.focus({preventScroll: true}); return true;
  }
  const canClaim = b => UI.mode === 'hard' && b.cash < 0.01 && now() - b.last_claim > 86400;
  const claimBox = b => canClaim(b) ? '<div class="empty"><b>Hard mode</b>1 paper SOL a day, no resets.</div><button type="button" class="cta" data-do="claim">Claim 1 SOL</button><div class="sep"></div>' : '';
  function none(b) {
    if (S.tok) return false;
    body([S.key, S.err, canClaim(b)], () => claimBox(b) + (S.key ? `<div class="empty">${S.err ? `<b>${esc(S.err)}</b>` : 'Finding this coin…'}</div>` : `<div class="empty"><b>Open a coin to trade it</b>The panel follows the coin you open on ${SITE}.</div>`) + `<form id="paste"><input id="addr" autocomplete="off" spellcheck="false" placeholder="Or paste a coin address" aria-label="Coin address"></form>`);
    return true;
  }
  const ruleLine = r => `<span title="Slippage limit">${ICON.slip}${r.slip}%</span><span class="warn" title="Priority fee in SOL">${ICON.gas}${amt(r.pri)}</span><span class="warn" title="Bribe in SOL">${ICON.coin}${amt(r.bribe)}</span>`;
  const costs = k => UI.mode === 'hard' ? {slip: now_p()[k].slip, pri: .001, bribe: .001} : now_p()[k];
  function paintInstant(b, p) {
    if (none(b)) return;
    const s = b.settings, w = now_p(), off = S.busy || !S.px ? 'disabled' : '', offS = off || (p ? '' : 'disabled'), wait = k => S.busy === k ? '…' : null;
    body([S.tok.mint, !!p, off, S.busy, S.edit, s, canClaim(b)], () => claimBox(b) + `
      <div class="h"><b>Buy</b><span id="free"></span></div><div class="gd">${w.buys.map((v, i) => S.edit ? `<input type="number" step="any" id="b${i}" data-b value="${v}" aria-label="Buy button ${i + 1} in SOL">` : `<button type="button" class="gb" data-buy="${v}" ${off}>${wait('b' + v) ?? v}</button>`).join('')}</div>
      <div class="rl">${ruleLine(costs('b'))}<span title="Time to land">${ICON.clock}${s.delay_s}s</span><label class="e" title="Add a take profit and stop loss to every buy"><input type="checkbox" id="adv" ${s.adv ? 'checked' : ''}>Adv.</label></div>
      ${s.adv ? `<div class="pair tpsl"><label class="fld up">TP %<input type="number" step="any" id="tp" value="${s.auto_tp_pct}"></label><label class="fld down">SL %<input type="number" step="any" id="sl" value="${s.auto_sl_pct}"></label></div>` : ''}
      <div class="sep"></div>
      <div class="h"><b>Sell</b><span id="have"></span></div><div class="gd">${w.sells.map((v, i) => S.edit ? `<input type="number" step="any" id="s${i}" data-s value="${v}" aria-label="Sell button ${i + 1} in percent">` : `<button type="button" class="gs" data-sell="${v}" ${offS}>${wait('s' + v) ?? v + '%'}</button>`).join('')}</div>
      <div class="rl">${ruleLine(costs('s'))}<button type="button" class="down e" data-do="initials" ${offS} title="Sell just enough to get back what you paid">${wait('initials') ?? 'Sell Init.'}</button></div>`);
    put('#free', SOLM + amt(b.cash));
    put('#have', p ? `${qty(p.qty)} ${esc(S.tok.symbol)} • ${S.rate && p.value != null ? TD.usd(p.value * S.rate) : '–'} • ${SOLM}${amt(p.value)}` : 'No position');
  }
  function paintOrder(b, p) {
    if (none(b)) return;
    const f = S.form, buying = f.side === 'buy', w = now_p(), mk = f.type === 'market', off = S.busy || !S.px || (!buying && !p) ? 'disabled' : '', sym = esc(S.tok.symbol), tr = f.type === 'trail';
    const quick = buying ? w.buys.slice(0, 4) : w.sells.slice(0, 4), near = {limit: [10, 25, 50, 75], tp: [50, 100, 200, 500], sl: [10, 25, 50, 75], trail: [10, 15, 25, 40]}[f.type];
    body([S.tok.mint, S.tok.symbol, !!p, off, S.busy, f.side, f.type, f.by, b.settings], () => `
      <div class="sg"><button type="button" data-side="buy" class="g ${buying ? 'on' : ''}">Buy</button><button type="button" data-side="sell" class="r ${buying ? '' : 'on'}">Sell</button></div>
      <div class="tb in">${(buying ? ['market', 'limit'] : ['market', 'tp', 'sl', 'trail']).map(k => `<button type="button" data-type="${k}" class="${f.type === k ? 'on' : ''}">${LINES[k]}</button>`).join('')}</div>
      <form id="orderForm">${mk ? '' : `<div class="box"><label class="am">${tr ? 'FALL FROM HIGH, %' : f.by === 'mc' ? 'MARKET CAP, $K' : f.by === 'px' ? 'PRICE, $' : buying || f.type === 'sl' ? (buying ? 'BELOW NOW, %' : 'BELOW ENTRY, %') : 'ABOVE ENTRY, %'}<input id="oPx" type="number" step="any" placeholder="0" value="${esc(f.px)}">${tr ? '' : `<select id="oBy" aria-label="Measure the target in">${[['mc', 'MC'], ['px', '$'], ['pct', '%']].map(([v, l]) => `<option value="${v}" ${v === f.by ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</label><div class="q">${near.map(v => `<button type="button" data-near="${v}">${f.type === 'tp' ? '+' : '-'}${v}%</button>`).join('')}</div></div>`}
        <div class="box"><label class="am">AMOUNT<input id="oAmt" type="number" step="any" min="0" placeholder="0" value="${esc(f[f.side])}">${buying ? SOLM : '%'}</label><div class="q">${quick.map(v => `<button type="button" data-amt="${v}">${v}${buying ? '' : '%'}</button>`).join('')}</div></div>
        <p class="hint" id="oHint"></p><button class="cta ${buying ? 'g' : 'r'}" ${off}>${S.busy ? '…' : mk ? `${buying ? 'Buy' : 'Sell'} ${sym}` : 'Place order'}</button></form>
      <div class="rl">${ruleLine(costs(buying ? 'b' : 's'))}<span class="e" id="free"></span></div>`);
    put('#free', buying ? SOLM + amt(b.cash) : p ? `${qty(p.qty)} ${sym}` : 'No position'); hint();
  }
  function hint() {
    const el = $('#oHint'), f = S.form; if (!el) return; const px = f.type === 'market' || f.type === 'trail' ? null : target();
    el.textContent = f.type === 'market' ? `At the live price, ${price(S.px)}` : f.type === 'trail' ? 'The stop rises with the price and never moves down.' : px > 0 && S.px ? `Fills at ${cap(px, S.tok?.supply)}, ${pct((px / S.px - 1) * 100)} from now.` : 'Orders fill while your browser is open.';
  }
  function paintPositions(b) {
    const rows = b.positions; body([rows.map(p => [p.mint, amt(p.value), pct(TD.pnlPct(p))]), S.busy, UI.unit, canClaim(b)], () => claimBox(b) + (rows.length ? rows.map(p => `<div class="li">${pic(p)}<span><button type="button" data-open="${esc(p.mint)}"><b>${esc(p.symbol)}</b></button><small>${cash(p.value)} held</small></span><span class="r"><span class="${cls(p.pnl)}">${cash(p.pnl, true)}</span><small class="${cls(p.pnl)}">${pct(TD.pnlPct(p))}</small></span><button type="button" class="pill" data-sellall="${esc(p.mint)}" ${S.busy ? 'disabled' : ''}>Sell</button></div>`).join('') : '<div class="empty"><b>No open positions</b>They stay here on every site and after a refresh.</div>'));
  }
  function paintOrders(b) {
    body(b.orders, () => b.orders.length ? b.orders.map(o => `<div class="li"><span><b>${esc(o.symbol)}</b> ${TD.orderText(o)}<small>at ${TD.orderAt(o)}${o.auto ? ', automatic' : ''}</small>${o.note ? `<small class="down" title="${esc(o.note)}">${esc(o.note)}</small>` : ''}</span><button type="button" class="pill n" data-cancel="${esc(o.id)}">Cancel</button></div>`).join('') + '<p class="hint">Orders fill while your browser is open, even with this tab closed.</p>' : '<div class="empty"><b>No open orders</b>Set a limit, target or stop in Order.</div>');
  }

  // ------------------------------------------------------------ PnL cards, calendar and settings windows
  const lastClosed = () => S.tok && S.book?.closed.findLast(c => c.mint === S.tok.mint);
  /** The open position, or the last finished one, or an empty card for the coin on screen. */
  function cardNow() { const p = holding() || (lastClosed() && {...lastClosed(), closed: true}); return Cards.position(p || {symbol: S.tok?.symbol || 'No coin open', pnl: 0, bought: 0, sold: 0, value: 0}) }
  let rows = [], drawn = '', drawing = false;
  const ctx = {root: LP, ui: UI, saveUI, toast, rate: () => S.rate, trades: () => rows};
  async function live_card() {
    LC.hidden = !UI.live || !S.book; if (LC.hidden || drawing) return;
    const c = cardNow(), k = JSON.stringify([c.title, amt(c.pnl), c.rows.map(r => typeof r[1] === 'number' ? amt(r[1]) : r[1]), UI.unit, UI.card, UI.unit === 'usd' && Math.round(S.rate)]);
    const at = UI.livePos || {x: innerWidth - 660, y: 90}; LC.style.left = Math.max(8, Math.min(at.x, innerWidth - LC.offsetWidth - 8)) + 'px'; LC.style.top = Math.max(8, Math.min(at.y, innerHeight - LC.offsetHeight - 8)) + 'px';
    if (k === drawn) return; drawing = true; try { await Cards.draw(LC.firstElementChild, c, {unit: UI.unit, rate: S.rate, look: UI.card}); drawn = k } finally { drawing = false }
  }
  const getTrades = async () => { rows = (await ask('trades', {mode: UI.mode})).rows };
  async function shareNow() {
    if (!S.book) return;
    if (holding() || lastClosed()) return Cards.share(ctx, cardNow);
    await getTrades(); Cards.share(ctx, k => Cards.period(rows, k), {periods: true});
  }
  function settingsWindow() {
    if (!S.book) return; const D = structuredClone(set()), hard = UI.mode === 'hard', lock = hard ? 'disabled title="Fixed in hard mode"' : ''; let i = D.active, k = 'b';
    const {el, close} = Cards.overlay(LP, '<form class="dlg set"></form>', 'Trading settings'), box = el.firstElementChild;
    const tri = (f, l, icon, v, x = '') => `<label class="tri"><input type="number" step="any" data-f="${f}" value="${v}" ${x}><span>${icon ? ICON[icon] : ''}${l}</span></label>`;
    const draw = () => {
      const r = D.presets[i][k];
      box.innerHTML = `<div class="ch"><h2>Trading Settings</h2><span class="sp"></span><button type="button" class="ib" data-x="close" aria-label="Close">${ICON.x}</button></div><div class="in"><div class="sg">${[0, 1, 2].map(n => `<button type="button" data-i="${n}" class="${n === i ? 'on' : ''}">PRESET ${n + 1}</button>`).join('')}</div><div class="sg"><button type="button" data-k="b" class="g ${k === 'b' ? 'on' : ''}">Buy Settings</button><button type="button" data-k="s" class="r ${k === 's' ? 'on' : ''}">Sell Settings</button></div>
        <div class="three">${tri('slip', '% SLIPPAGE', 'slip', r.slip)}${tri('pri', 'PRIORITY', 'gas', hard ? .001 : r.pri, lock)}${tri('bribe', 'BRIBE', 'coin', hard ? .001 : r.bribe, lock)}</div>
        <div class="two">${tri('fee_pct', '% SITE FEE', '', D.fee_pct, lock)}${tri('delay_s', 'SECONDS TO LAND', '', D.delay_s, lock)}</div>
        <div class="two"><label class="ck"><input type="checkbox" data-u="sound" ${UI.sound ? 'checked' : ''}>Sounds</label><label class="ck"><input type="checkbox" data-u="quick" ${UI.quick ? 'checked' : ''}>Quick buy on coin lists</label></div>
        <p>Play money with real costs. The pool's own fee is added for you.</p><button class="cta">Continue</button></div>`;
    };
    box.addEventListener('input', e => { const f = e.target.dataset.f; if (f) { if (f in D) D[f] = e.target.value; else D.presets[i][k][f] = e.target.value } });
    box.addEventListener('change', e => { const u = e.target.dataset.u; if (u) { UI[u] = e.target.checked; saveUI() } });
    box.addEventListener('click', e => { const d = e.target.closest('button')?.dataset; if (!d) return; if (d.x) close(); if (d.i) { i = +d.i; draw() } if (d.k) { k = d.k; draw() } });
    box.addEventListener('submit', async e => {
      e.preventDefault(); if (S.busy) return;
      try { let r; for (const n of [0, 1, 2]) r = await ask('settings', {mode: UI.mode, settings: n ? {preset: {i: n, b: D.presets[n].b, s: D.presets[n].s}} : {fee_pct: D.fee_pct, delay_s: D.delay_s, active: i, preset: {i: 0, b: D.presets[0].b, s: D.presets[0].s}}}); setBook(r.book); close(); toast('Settings saved', 'good') } catch (x) { toast(x.message, 'bad') }
    });
    draw();
  }

  // ------------------------------------------------------------ clicks
  const tune = (settings, done) => act('settings', {settings}, 'set', done);
  function saveAmounts() { const list = q => [...P.querySelectorAll(q)].map(i => i.value); tune({preset: {i: set().active, buys: list('[data-b]'), sells: list('[data-s]')}}, () => { S.edit = false; toast('Amounts saved', 'good') }) }
  const DO = {
    min: () => { UI.min = !UI.min; saveUI() }, unit: () => { UI.unit = UI.unit === 'usd' ? 'sol' : 'usd'; saveUI() }, live: () => { UI.live = !UI.live; drawn = ''; saveUI() }, share: shareNow, settings: settingsWindow,
    cal: async () => { if (S.book) { await getTrades(); Cards.calendar(ctx, () => S.book) } },
    mode: () => { if (S.busy) return; UI.mode = UI.mode === 'hard' ? 'practice' : 'hard'; S.book = null; S.seen = null; S.edit = false; saveUI(); toast(UI.mode === 'hard' ? 'Hard mode: 1 SOL a day, no resets' : 'Practice mode'); live() },
    edit: () => { if (!S.edit) { S.edit = true; S.tab = 'instant'; paint() } else if (P.querySelector('[data-b]')) saveAmounts(); else { S.edit = false; paint() } },
    initials: () => act('sell', {mint: S.tok.mint, initials: true}, 'initials'), claim: () => act('claim', {}, 'claim', () => toast('1 paper SOL added', 'good')), portfolio: () => ask('portfolio', {mode: UI.mode}),
  };
  root.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || t.disabled || t.closest('.ov')) return; const d = t.dataset, f = S.form;
    if (d.do) Promise.resolve(DO[d.do]()).catch(x => toast(x.message, 'bad')); else if (d.pre) { if (+d.pre !== S.book?.settings.active) { S.edit = false; tune({active: +d.pre}) } }
    else if (d.tab) { S.tab = d.tab; $('.bd').scrollTop = 0; paint() } else if (d.buy) act('buy', {mint: S.tok.mint, sol: +d.buy}, 'b' + d.buy); else if (d.sell) act('sell', {mint: S.tok.mint, pct: +d.sell}, 's' + d.sell);
    else if (d.sellall) act('sell', {mint: d.sellall, pct: 100}); else if (d.cancel) act('cancel', {id: d.cancel}, '', () => toast('Order cancelled')); else if (d.open) open(d.open);
    else if (d.side) { Object.assign(f, {side: d.side, type: 'market', px: ''}); paint() } else if (d.type) { Object.assign(f, {type: d.type, px: ''}); paint() }
    else if (d.amt) { f[f.side] = d.amt; $('#oAmt').value = d.amt } else if (d.near) { if (f.type !== 'trail') f.by = 'pct'; f.px = d.near; bodyKey = ''; paint() }
  });
  P.addEventListener('submit', e => {
    e.preventDefault(); const f = S.form;
    if (e.target.id === 'paste') { const a = $('#addr').value.trim(); return Sites.valid(a) ? open(a) : toast('That is not a Solana coin address.', 'bad') }
    const mint = S.tok.mint, v = f[f.side]; if (!(v > 0)) return toast('Enter an amount first.', 'bad');
    if (f.type === 'market') return f.side === 'buy' ? act('buy', {mint, sol: v}, 'order') : act('sell', {mint, pct: v}, 'order');
    const o = {side: f.side, type: f.type, mint}, px = target();
    if (f.type === 'trail') o.trail_pct = f.px; else { if (!(px > 0)) return toast('Enter a target first.', 'bad'); o.px = px }
    if (f.side === 'buy') o.sol = v; else o.pct = v;
    act('order', o, 'order', () => { f.px = ''; bodyKey = ''; toast('Order placed', 'good') });
  });
  P.addEventListener('input', e => { if (e.target.id === 'oPx') { S.form.px = e.target.value; hint() } if (e.target.id === 'oAmt') S.form[S.form.side] = e.target.value });
  P.addEventListener('change', e => {
    const i = e.target; if (i.id === 'oBy') { S.form.by = i.value; S.form.px = ''; paint() } if (i.id === 'adv') tune({adv: i.checked});
    if (i.id === 'tp' || i.id === 'sl') act('settings', {settings: {[`auto_${i.id}_pct`]: i.value}}, 'set').then(() => { const w = $('#' + i.id); if (w) w.value = set()[`auto_${i.id}_pct`] });
  });
  P.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-b],[data-s]')) saveAmounts() });

  // ------------------------------------------------------------ moving things
  function place(x, y) {
    const at = UI.pos[SITE] || {x: innerWidth - 340 - 310, y: Math.max(60, innerHeight - 440)}; x ??= at.x; y ??= at.y;
    P.style.left = Math.max(8, Math.min(x, innerWidth - P.offsetWidth - 8)) + 'px'; P.style.top = Math.max(8, Math.min(y, innerHeight - P.offsetHeight - 8)) + 'px';
  }
  function drag(el, grip, move, done) {
    el.addEventListener('pointerdown', e => {
      const h = e.target.closest(grip); if (!h || e.target.closest('button') || e.button) return; e.preventDefault(); h.setPointerCapture(e.pointerId);
      const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, go = m => move({x: m.clientX - dx, y: m.clientY - dy});
      h.addEventListener('pointermove', go); const end = () => { h.removeEventListener('pointermove', go); h.removeEventListener('pointerup', end); h.removeEventListener('pointercancel', end); const q = el.getBoundingClientRect(); done({x: q.left, y: q.top}); saveUI() }; h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    });
  }
  drag(P, '.hd', at => { UI.pos[SITE] = at; place() }, at => { UI.pos[SITE] = at }); drag(LC, '.lc', at => { UI.livePos = at; live_card() }, at => { UI.livePos = at });
  addEventListener('resize', () => { place(); live_card() });

  // ------------------------------------------------------------ paper buy from a list of coins
  let hot = null, off;
  document.addEventListener('mouseover', e => {
    if (e.target === host) return clearTimeout(off);
    const a = UI.quick && e.target.closest?.('a[href]'), key = a && Sites.find(a.href)?.key;
    if (!key || key === S.key) { clearTimeout(off); off = setTimeout(() => { Q.hidden = true }, 350); return }
    clearTimeout(off); hot = key; const r = a.getBoundingClientRect(), v = S.book ? now_p().buys[0] : 0.1;
    Q.innerHTML = `${ICON.bolt}Paper ${v}`; Q.hidden = false; Q.style.left = Math.max(8, Math.min(r.right - Q.offsetWidth - 6, innerWidth - Q.offsetWidth - 8)) + 'px'; Q.style.top = Math.max(8, Math.min(r.top + 6, innerHeight - 40)) + 'px';
  }, {passive: true});
  addEventListener('scroll', () => { Q.hidden = true }, {capture: true, passive: true});
  Q.addEventListener('click', async e => {
    e.stopPropagation(); if (S.busy) return; const key = hot, v = S.book ? now_p().buys[0] : 0.1; Q.textContent = 'Buying…';
    try { const t = await ask('resolve', {key, seen: SITE === 'Axiom' ? Sites.mentioned(document.documentElement.innerHTML) : []}); if (!t) throw new Error('No live price for this coin yet.'); await act('buy', {mint: t.mint, sol: v}) }
    catch (x) { toast(x.message, 'bad') } finally { Q.hidden = true }
  });

  // ------------------------------------------------------------ start
  chrome.storage.onChanged.addListener((c, area) => { const n = area === 'local' && c.ui?.newValue; if (!n || document.hasFocus()) return; const m = UI.mode; Object.assign(UI, n); if (m !== UI.mode) { S.book = null; S.seen = null; live() } paint() });
  chrome.storage.local.get('ui').then(d => {
    Object.assign(UI, d.ui || {}); Cards.font().then(() => { drawn = ''; paint() }); document.documentElement.append(host); paint(); watch(); live(); setInterval(watch, 300); setInterval(live, 1500); document.addEventListener('visibilitychange', () => { if (!document.hidden) live() });
  });
})();
