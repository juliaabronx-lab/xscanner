/* The paper trading panel that sits on top of the trading site. It reads the coin from the page address and never touches the
   site's own buttons, wallet or orders. Everything it shows comes from the background worker. */
(() => {
  if (globalThis.__lpPanel) return; globalThis.__lpPanel = true;
  const {esc, price, sol, pct, qty, cls, now, cap, ask, amt, money, ICON, SOLM, LOGO, BRAND, Cards} = TD, Sites = globalThis.TDSites;
  const SITE = Sites.find(location.href)?.site; if (!SITE) return;
  const UI = {mode: 'practice', min: false, pos: {}, sound: true, quick: true, unit: 'sol', card: {}, live: false, livePos: null, liveW: 300, liveX: 1, liveY: 1, scale: 1, panW: 324, panH: 0, full: false, bar: true, barPos: null, barScale: 1, fees: false, marks: true, feel: true, theme: 'armory', tint: '', cur: 'USD', fx: {}, tone: 'laser', laser: true};
  const S = {href: '', key: null, tok: null, px: null, now: null, feed: null, raw: null, rate: null, err: '', book: null, tab: 'instant', busy: '', seen: null, edit: false, gone: false, fails: 0,
    form: {side: 'buy', type: 'market', by: 'mc', px: '', buy: '', sell: ''}};

  // ------------------------------------------------------------ frame
  const host = document.createElement(BRAND.toLowerCase() + '-panel'), root = host.attachShadow({mode: 'closed'});
  const css = new CSSStyleSheet(); css.replaceSync(TD.CSS + `
:host{all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483000!important;color-scheme:dark}
.p,.bar,.lc{left:0;top:0;transform-origin:0 0;contain:layout style}.lp [data-grab]{will-change:transform}
.p{position:fixed;width:324px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--line2);border-radius:8px;box-shadow:0 16px 50px #000b;overflow:hidden;user-select:none}
.hd{display:flex;align-items:center;gap:3px;height:36px;padding:0 6px 0 10px;cursor:grab;touch-action:none;border-bottom:1px solid var(--line);flex:none}.hd:active{cursor:grabbing}.hd .logo{margin-right:5px}
.lp .pre{height:24px;padding:0 5px;color:var(--t2);border-radius:5px}.lp .pre:hover{background:var(--raise)}.lp .pre.on{color:var(--acc);font-weight:700}.lp .chip.hard{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 33%,transparent)}
.cn{display:flex;align-items:center;gap:7px;height:36px;padding:0 6px 0 10px;border-bottom:1px solid var(--line);flex:none}.cn>b{font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cn .mc{color:var(--t3);white-space:nowrap}.pic{width:20px;height:20px;border-radius:4px;object-fit:cover;background:var(--raise);display:grid;place-items:center;color:var(--t2);font-size:11px;flex:none}
.tb{display:flex;gap:15px;padding:0 10px;border-bottom:1px solid var(--line);flex:none}.lp .tb button{height:32px;color:var(--t3);border-bottom:2px solid transparent;white-space:nowrap;margin-bottom:-1px}.lp .tb button:hover{color:var(--t2)}.lp .tb .on{color:var(--t1);border-color:var(--t1)}
.bd{overflow:auto;padding:10px;scrollbar-width:thin;overscroll-behavior:contain;flex:1}
.h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;white-space:nowrap}.h>b{font-weight:600;font-size:13px}.h>span{overflow:hidden;text-overflow:ellipsis;color:var(--t2)}
.gd{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}.bd:has(>.gd){display:flex;flex-direction:column}.bd>*{flex:none}.bd>.gd{flex:1 0 auto;grid-auto-rows:minmax(28px,1fr)}.lp .gd button{height:auto;min-height:28px;border-radius:14px;border:1px solid;font-weight:600;position:relative;overflow:hidden}.lp .gd .gb{color:var(--up);border-color:color-mix(in srgb,var(--up) 60%,transparent)}.lp .gd .gs{color:var(--down);border-color:color-mix(in srgb,var(--down) 60%,transparent)}.lp .gd .gb:hover:not(:disabled){background:color-mix(in srgb,var(--up) 15%,transparent)}.lp .gd .gs:hover:not(:disabled){background:color-mix(in srgb,var(--down) 15%,transparent)}.lp .gd button:active:not(:disabled){transform:scale(.93)}.lp .gd button sup{font-size:9px;margin-left:3px;line-height:0}
.lp .land::after{content:'';position:absolute;inset:0;background:currentColor;opacity:.24;transform-origin:0 0;animation:lp-land var(--land,.8s) linear both}.lp .rl .land{opacity:.6}.bd.new{animation:lp-in .14s ease-out}
.lp .gd input{height:auto;min-height:28px;border-radius:14px;text-align:center;padding:0 4px}
.rl{display:flex;align-items:center;gap:12px;margin-top:9px;height:18px;color:var(--t2);white-space:nowrap}.rl span,.lp .rl button,.rl label{display:inline-flex;align-items:center;gap:4px}.rl .i{width:12px;height:12px}.rl .e{margin-left:auto}.rl label{cursor:pointer;gap:6px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:7px}.fld{display:flex;align-items:center;background:var(--field);border:1px solid var(--line);border-radius:6px;padding-left:9px;color:var(--t3);white-space:nowrap;height:32px}.fld:focus-within{border-color:var(--acc)}.lp .fld input{border:0;background:none;text-align:right;color:var(--t1);height:30px}
.tpsl{margin-top:9px}.tb.in{padding:0;margin-top:4px}.sep{border-top:1px solid var(--line);margin:11px -10px}
.ft{display:grid;grid-template-columns:repeat(3,1fr) 1.75fr;border-top:1px solid var(--line);flex:none;width:100%;text-align:center}.lp .ft{height:44px}.ft>span{display:grid;align-content:center;border-left:1px solid var(--line);min-width:0;font-size:12px;white-space:nowrap}.ft>span:first-child{border:0}.ft em{font-style:normal}.ft small{font-size:10.5px;color:var(--t3)}.lp .ft:hover{background:var(--hov)}
.box{border:1px solid var(--line);border-radius:7px;overflow:hidden;margin:10px 0 0}.box .am{white-space:nowrap;display:flex;align-items:center;padding:0 10px;color:var(--t3);font-size:11px;gap:8px}.lp .box .am input{border:0;background:none;text-align:right;height:36px;font-size:14px;padding:0}.box .q{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--line)}.lp .box .q button{height:27px;color:var(--t2);border-left:1px solid var(--line)}.lp .box .q button:first-child{border:0}.lp .box .q button:hover{background:var(--raise);color:var(--t1)}.lp .box select{appearance:none;border:0;background:var(--raise);border-radius:4px;height:22px;padding:0 7px;color:var(--t2);cursor:pointer}.lp select option{background:var(--bg)}
.hint{color:var(--t3);margin:8px 0 10px;min-height:16px}.hint.sold{margin:0 0 8px}
.li{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid var(--line)}.li:first-child{border:0;padding-top:0}.li>span{flex:1;min-width:0}.li>.pic{flex:none}.li b{font-weight:600}.li small{display:block;color:var(--t3);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.li .r{flex:none;text-align:right}.lp .pill{height:24px;padding:0 10px;border-radius:99px;border:1px solid color-mix(in srgb,var(--down) 60%,transparent);color:var(--down);font-weight:600;white-space:nowrap}.lp .pill:hover:not(:disabled){background:color-mix(in srgb,var(--down) 15%,transparent)}.lp .pill.n{border-color:var(--line2);color:var(--t2)}.lp .pill.n:hover{background:var(--raise)}
/* invisible grips along every edge of the PnL card; the corners light up under the mouse */
:is(.lc,.p) .gr{position:absolute;z-index:1;touch-action:none}:is(.lc,.p) [data-c=n],:is(.lc,.p) [data-c=s]{left:0;right:0;height:9px;cursor:ns-resize}:is(.lc,.p) [data-c=e],:is(.lc,.p) [data-c=w]{top:0;bottom:0;width:9px;cursor:ew-resize}:is(.lc,.p) [data-c=n]{top:0}:is(.lc,.p) [data-c=s]{bottom:0}:is(.lc,.p) [data-c=e]{right:0}:is(.lc,.p) [data-c=w]{left:0}:is(.lc,.p) :is([data-c=nw],[data-c=ne],[data-c=sw],[data-c=se]){width:24px;height:24px;z-index:2}:is(.lc,.p) [data-c=nw]{left:0;top:0;cursor:nwse-resize}:is(.lc,.p) [data-c=se]{right:0;bottom:0;cursor:nwse-resize}:is(.lc,.p) [data-c=ne]{right:0;top:0;cursor:nesw-resize}:is(.lc,.p) [data-c=sw]{left:0;bottom:0;cursor:nesw-resize}
:is(.lc,.p) .gr::after{content:'';position:absolute;inset:4px;opacity:0;transition:opacity .12s;border:0 solid var(--t1)}:is(.lc,.p):hover .gr::after{opacity:.55}:is(.lc,.p) .gr:hover::after{opacity:1}:is(.lc,.p) [data-c=nw]::after{border-width:2px 0 0 2px}:is(.lc,.p) [data-c=ne]::after{border-width:2px 2px 0 0}:is(.lc,.p) [data-c=sw]::after{border-width:0 0 2px 2px}.lp .p :is([data-c=e],[data-c=w]){width:5px}.lp .p :is([data-c=n],[data-c=s]){height:5px}.lc .rz{width:24px;height:24px;background-size:16px 16px;background-position:100% 100%;background-repeat:no-repeat}.lc>div{z-index:3}
.bar{position:fixed;display:flex;align-items:center;gap:14px;height:42px;padding:0 18px 0 11px;background:var(--bg);border:1px solid var(--line2);border-radius:8px;box-shadow:0 12px 40px #000a;cursor:grab;touch-action:none;user-select:none;white-space:nowrap}.bar:active{cursor:grabbing}.bar .in{display:contents}.bar .st{display:flex;gap:6px;align-items:center}.bar .st small{color:var(--t3);font-size:11px}.bar .st b{font-weight:600;font-size:13px}.bar .ps{display:flex;gap:5px}.bar .ps:empty{display:none}.lp .bar .ps .chip{gap:5px;color:var(--t1)}.bar .ic{display:flex;gap:1px}
.pick{position:relative;display:inline-flex;align-items:center;gap:3px;flex:none;height:20px;padding:0 5px 0 7px;border:1px solid var(--line2);border-radius:99px;color:var(--t2);font-size:11px;font-weight:600;overflow:hidden}.pick:hover,.pick:focus-within{color:var(--t1);border-color:var(--t3)}.pick .i{width:10px;height:10px}.lp .pick [data-pick]{position:absolute;inset:0}.lp .pick select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:13px}.tb .pick{align-self:center}.tb:has(.pick){gap:12px}
.h .cm{color:var(--t3);font-weight:500;font-size:12px}
.lc{position:fixed;width:300px;border-radius:8px;overflow:hidden;border:1px solid var(--line2);box-shadow:0 16px 50px #000b;cursor:grab;touch-action:none}.lc canvas{display:block;width:100%;height:100%}.lc div{position:absolute;right:20px;bottom:6px;display:flex;gap:2px;background:#0b0c0fcc;border-radius:6px;opacity:0;transition:opacity .15s}.lc:hover div,.lc:focus-within div{opacity:1}
.lp .ov.light{background:#0000004d}.fol{position:relative;width:min(820px,calc(100vw - 120px));height:min(580px,calc(100vh - 120px))}.fol iframe{display:block;width:100%;height:100%;border:0;opacity:0;transition:opacity .12s;color-scheme:dark}.fol iframe.on{opacity:1}.lp .fol>.ib{position:absolute;right:10px;top:8px;width:30px;height:30px;z-index:1;color:var(--t1);background:var(--raise)}
.set{width:400px}.set .in{padding:12px;display:flex;flex-direction:column;gap:12px;min-height:min(500px,calc(100vh - 140px))}.set .in>.cta{margin-top:auto}.set .tb{padding:0 14px}.lp .set .tb button{font-size:13px;height:34px}.bk b{display:block;font-weight:600;font-size:13.5px;margin-bottom:5px}.lp .set .in .btn{height:36px;justify-content:center}.set .three{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.set .tri{border:1px solid var(--line2);border-radius:8px;overflow:hidden;text-align:center}.set .tri:focus-within{border-color:var(--acc)}.lp .set .tri input{border:0;border-radius:0;background:none;text-align:center;height:38px;font-size:14px}.set .tri span{display:flex;justify-content:center;gap:5px;align-items:center;border-top:1px solid var(--line);height:28px;font-size:10.5px;color:var(--t3);background:var(--bg2)}.set .ck{display:flex;align-items:center;gap:8px;color:var(--t2);cursor:pointer}.set p{margin:0;color:var(--t3)}.set .cap{color:var(--t3);font-size:11px;margin:0 0 6px}.set .in>*{min-width:0}.set .cur{display:grid;grid-template-columns:1fr 1fr;gap:10px}.lp .set select{width:100%;min-width:0;height:32px;background:var(--field);border:1px solid var(--line);border-radius:6px;padding:0 8px;color:var(--t1);cursor:pointer}.set .cur label{display:flex;align-items:center;gap:7px;color:var(--t2);white-space:nowrap}.set .cap.b{margin:6px 0 0}.lp .cap button{color:var(--acc);text-decoration:underline}.lp select optgroup{background:var(--bg);color:var(--t3)}.lp select option{color:var(--t1)}
.set .tints{display:flex;gap:5px;align-items:center}.lp .tints button{width:25px;height:25px;border:1px solid var(--line2);flex:none;border-radius:7px}.lp .tints button.on{outline:2px solid var(--t1);outline-offset:1px}.tints label{margin-left:auto;display:flex;align-items:center;gap:8px;color:var(--t2);white-space:nowrap}.lp .tints input{width:36px;height:26px}
.set .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.lp .ov{z-index:2147483001}.toasts{position:fixed;left:50%;top:18px;transform:translateX(-50%);display:grid;gap:6px;width:max-content;max-width:360px;z-index:2147483002}.toast{background:var(--bg);border:1px solid var(--line2);border-radius:7px;padding:9px 12px;box-shadow:0 10px 30px #000a;display:flex;gap:8px;align-items:center}.toast .i{color:var(--acc)}.toast.good .i{color:var(--up)}.toast.bad .i,.toast.loss .i{color:var(--down)}
.lp .quick{position:fixed;left:0;top:0;transition:none;height:26px;border-radius:99px;padding:0 10px;font-weight:700;color:var(--ink);background:var(--acc);box-shadow:0 6px 18px #0009;white-space:nowrap;display:inline-flex;align-items:center;gap:4px}.lp .quick .i{width:12px;height:12px}.lp .quick:hover{filter:brightness(1.12)}
.lp:not(.t-classic) .bar{height:46px}:is(.t-glass,.t-liquid,.t-neon){--lb:transparent;--lf:#fff}:is(.t-glass,.t-liquid,.t-neon) .rz{right:5px;bottom:5px}
.lp .looks{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.lp .lookb{height:72px;border-radius:8px;border:1px solid var(--line2);background:var(--bg2);color:var(--t2);display:grid;place-items:center;align-content:center;gap:7px}.lp .lookb:hover{color:var(--t1)}.lp .lookb.on{background:var(--raise);color:var(--t1);box-shadow:inset 0 -2px 0 var(--acc)}.lookb svg{display:block}
.t-armory{--lb:transparent;--lf:#b9f227}.t-armory .rz{right:5px;bottom:5px}.t-armory .toast .i{flex:none}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`);
  root.adoptedStyleSheets = [css];
  root.innerHTML = '<div class="lp t-classic"><section class="p" aria-label="Paper trading"></section></div><div class="lp">' + TD.DEFS + '<section class="lc" aria-label="Live PnL card" hidden><canvas width="1200" height="808"></canvas><div></div>' + ['n', 'e', 's', 'w', 'nw', 'ne', 'sw'].map(c => `<span class="gr" data-rz="card" data-c="${c}"></span>`).join('') + '<button type="button" class="rz" data-rz="card" data-c="se"></button></section><section class="bar" aria-label="Paper balance" hidden><span class="in"></span><button type="button" class="rz" data-rz="bar"></button></section><button type="button" class="quick" hidden></button><div class="toasts" role="status"></div></div>';
  const PW = root.firstElementChild, LP = root.lastElementChild, P = root.querySelector('.p'), Q = root.querySelector('.quick'), LC = root.querySelector('.lc'), BAR = root.querySelector('.bar'), $ = s => P.querySelector(s);
  LC.querySelector('div').innerHTML = [['share', 'up', 'Share or customize'], ['live', 'x', 'Hide this card']].map(([d, i, l]) => `<button type="button" class="ib" data-do="${d}" title="${l}" aria-label="${l}">${ICON[i]}</button>`).join('');
  // typing in the panel must not trigger the site's own keyboard shortcuts
  for (const ev of ['keydown', 'keyup', 'keypress', 'paste', 'wheel']) host.addEventListener(ev, e => e.stopPropagation(), {passive: true});
  const dead = new Set();
  P.addEventListener('error', e => { if (e.target.matches?.('img.pic')) { const s = document.createElement('span'); s.className = 'pic'; s.textContent = e.target.dataset.ch; dead.add(e.target.getAttribute('src')); e.target.replaceWith(s) } }, true);
  const LK = () => TD.LOOKS[UI.theme = TD.look(UI.theme)], dress = () => Promise.all([Cards.font(UI.theme), Cards.font('classic')]).then(() => { drawn = ''; paint() });
  /** Today's rates, and the currency picked from them. A target typed in the old currency is cleared, so it can't be misread. */
  let fx = null;
  function coinage() { const was = TD.cur.code + TD.cur.rate; TD.currency(UI, fx); if (was !== TD.cur.code + TD.cur.rate && S.form.by !== 'pct') S.form.px = '' }
  const rates = () => ask('rates').then(r => { fx = r; coinage(); paint() }).catch(() => {});
  let saving = 0;
  const saveUI = () => { saving++; chrome.storage.local.set({ui: UI}).catch(() => {}).finally(() => { saving-- }); paint() };
  /** The currency picker on the cards. It is the same choice as the one in the portfolio. The long list is filled in when it is about to open. */
  const pick = () => `<span class="pick" title="Currency, the same as in your portfolio"><span class="code">${TD.unitName(UI.unit)}</span>${ICON.drop}<span data-pick data-keep tabindex="0" role="button" aria-label="Currency"></span></span>`;
  LC.querySelector('div').insertAdjacentHTML('afterbegin', pick());
  // the real list exists only while the mouse or the keyboard is on it: a list that is always there makes every move of the card heavier
  const slot = e => e.target.closest?.('.pick')?.querySelector('[data-pick]');
  for (const ev of ['pointerover', 'focusin']) root.addEventListener(ev, e => {
    const s = slot(e); if (!s || s.firstChild) return; s.innerHTML = `<select aria-label="Currency">${TD.currencies(UI, fx)}</select>`; if (ev === 'focusin') s.firstChild.focus({preventScroll: true});
  });
  for (const ev of ['pointerout', 'focusout']) root.addEventListener(ev, e => { const s = slot(e), l = s?.firstChild; if (l && !s.parentNode.contains(e.relatedTarget) && (ev === 'focusout' || root.activeElement !== l)) setTimeout(() => l.remove()) });
  root.addEventListener('change', e => { if (!e.target.matches('.pick select')) return; TD.pickCurrency(UI, e.target.value); e.target.blur(); coinage(); saveUI() });

  // ------------------------------------------------------------ feedback
  function toast(msg, kind = '') { const box = root.querySelector('.toasts'), d = document.createElement('div'); d.className = 'toast ' + kind; d.innerHTML = ICON[kind === 'bad' ? 'x' : 'ok'] + `<span>${esc(msg)}</span>`; box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => { d.animate?.([{}, {opacity: 0, transform: 'translateY(-8px)'}], {duration: 160, fill: 'forwards'}); setTimeout(() => d.remove(), 170) }, 4300) }
  let audio;
  function beep(kind) {
    if (!UI.sound) return;
    if (UI.tone === 'laser' && kind !== 'bad') { try { audio ||= new AudioContext(); audio.resume(); TD.laser(audio, kind === 'buy' ? 'buy' : 'sell') } catch {} return }
    const [wave, vol, len] = {soft: ['triangle', .08, .16], chime: ['sine', .1, .45], arcade: ['square', .025, .1]}[UI.tone] || ['triangle', .08, .16];
    try { audio ||= new AudioContext(); audio.resume(); ({buy: [440, 660], win: [523, 659, 784], loss: [392, 294], bad: [180]})[kind].forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .08; o.type = wave; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + .01) }) } catch {}
  }
  const tell = t => { const won = (UI.fees ? t.pnl : t.gross_pct ?? t.pnl) >= 0; S.seen?.add(t.id); toast(TD.fillText(t), t.side === 'buy' || won ? 'good' : 'loss'); beep(t.side === 'buy' ? 'buy' : won ? 'win' : 'loss'); bump(LC, .95); bump(BAR, .95) };
  const bump = (el, k) => { if (UI.feel && gesture !== el) TD.bump(el, k) };

  // ------------------------------------------------------------ talking to the background
  function setBook(b) { if (b && b.mode === UI.mode && !(S.book?.mode === b.mode && b.ver < S.book.ver)) { S.raw = b; mark(); paint(); sendMarks() } }
  /* A trade takes its time to land, like a real one, and the panel stays usable meanwhile: the same button can be pressed again
     and each press is its own trade. Only selling everything counts once. */
  const landing = new Map();
  async function act(op, body = {}, label = '', done) {
    const trade = op === 'buy' || op === 'sell', id = label || op + (body.mint || ''), n = landing.get(id) || 0;
    if (trade) { if (n > 4 || (n && op === 'sell' && (body.initials || +body.pct >= 100))) return; landing.set(id, n + 1) } else { if (S.busy) return; S.busy = id } paint();
    try { const r = await ask(op, {mode: UI.mode, rid: crypto.randomUUID(), ...body}); setBook(r.book); if (r.trade) tell(r.trade); done?.(r) }
    catch (e) { toast(e.message, 'bad'); beep('bad'); if (e.gone) S.gone = true }
    finally { if (trade) { const m = landing.get(id) - 1; if (m) landing.set(id, m); else landing.delete(id) } else S.busy = ''; paint() }
  }
  let polling = false, last = 0;
  async function live() {
    if (polling || S.gone) return;
    if (document.hidden && (!S.book?.orders.length || Date.now() - last < 5000)) return;
    polling = true; last = Date.now(); const mint = S.tok?.mint, mode = UI.mode;
    try {
      const r = await ask('live', {mode, mint, info: true}); S.fails = 0; S.rate = r.sol_usd ?? S.rate;
      if (mode !== UI.mode) return;
      if (mint && mint === S.tok?.mint) { S.feed = r.q?.feed ?? null; S.sol = r.q?.sol ?? S.sol; price_to(pagePrice() ?? r.q?.px ?? null); if (r.token) S.tok = {...S.tok, ...r.token} }
      if (!S.seen) S.seen = new Set(r.recent.map(t => t.id));
      else for (const t of r.recent) if (!S.seen.has(t.id)) { if (t.kind !== 'market' && now() - t.ts < 90) tell(t); S.seen.add(t.id) }
      setBook(r.book);
    } catch (e) { if (e.gone) { S.gone = true; paint() } else if (++S.fails === 4) toast(e.message, 'bad') } finally { polling = false }
  }

  // ------------------------------------------------------------ which coin is open
  let hunt = 0;
  /** Coin addresses on an Axiom page, from its links and pictures. The whole page is read only if that finds nothing, and when the page is idle. */
  async function seen(deep) {
    if (SITE !== 'Axiom') return []; if (deep) await new Promise(r => requestIdleCallback(r, {timeout: 800}));
    return Sites.mentioned(deep ? document.documentElement.innerHTML : [...document.querySelectorAll('a[href],img[src]')].map(e => e.getAttribute('href') || e.getAttribute('src')).filter(u => u.length < 600).join(' '));
  }
  async function open(key) {
    const n = ++hunt; Object.assign(S, {key, tok: null, px: null, feed: null, err: ''}); price_to(null); S.form.px = ''; if (key && !['instant', 'order'].includes(S.tab)) S.tab = 'instant'; paint();
    for (let i = 0; key && n === hunt && i < 12; i++) {
      try {
        const t = await ask('resolve', {key, seen: await seen(i)});
        if (n !== hunt) return;
        if (t) { S.tok = t; S.feed = t.px; price_to(t.px); S.err = ''; paint(); live(); return }
      } catch (e) { if (e.gone) { S.gone = true; paint(); return } }
      if (i === 3) { S.err = "This coin isn't listed by the price service yet. Still trying."; paint() }
      await new Promise(r => setTimeout(r, Math.min(1000 + i * 700, 5000)));
    }
    if (n === hunt && key) { S.err = "Couldn't find a live price for this coin."; paint() }
  }
  // The portfolio page asks where this tab is, so it can bring the person back here instead of opening another one.
  chrome.runtime.onMessage.addListener((m, _, reply) => { if (m?.op === 'where') reply({site: SITE, mint: S.tok?.mint || null, symbol: S.tok?.symbol || null}); else if (m?.op === 'folio') { if (m.say === 'open') folio(); else if (m.say === 'ready') folioWin?.ready(); else folioWin?.close(); reply(true) } });
  /* After an update the old panel can't trade any more, so the page is refreshed: at once in a tab that is out of sight, else only
     after 15 quiet seconds, and never while something is typed on the site or its chart is in use. */
  let quiet = Date.now(); for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(ev, () => { quiet = Date.now() }, {capture: true, passive: true});
  setInterval(() => {
    if (chrome.runtime?.id) return; if (!S.gone) { S.gone = true; folioWin?.close(); paint() }
    const el = document.activeElement, using = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(el.tagName)); if (document.hidden || (!using && Date.now() - quiet > 15000)) location.reload();
  }, 2000);
  chrome.storage.local.get('updated').then(d => { if (d.updated && !document.hidden) { toast(`${BRAND} updated to ${d.updated}. Your trades are all here.`, 'good'); chrome.storage.local.remove('updated') } }).catch(() => {});
  let told = '';
  const here = () => { if (document.hidden) return void (told = ''); if (told !== 'y') { told = 'y'; ask('here', {site: SITE}).catch(() => {}) } };
  document.addEventListener('visibilitychange', here); here();
  let heading = null; const eye = new MutationObserver(() => follow());      // the tab title carries the price, so a change there is shown at once
  function watch() {
    if (location.href !== S.href) { S.href = location.href; const key = Sites.find(S.href)?.key || null; if (key !== S.key) open(key) }
    const el = document.querySelector('title'); if (el !== heading) { heading = el; eye.disconnect(); if (el) eye.observe(el, {childList: true, characterData: true, subtree: true}) }
    if (!host.isConnected) document.documentElement.append(host);         // some sites rebuild the page and drop it
  }

  // ------------------------------------------------------------ the price the page itself shows
  /* The site's tab title and chart move with every trade. When they are live, the panel follows them, so it never shows or
     fills at a different price from the page. The price service checks that both are talking about the same thing. */
  let title = {raw: null, t: 0, got: null}, chartPx = {v: null, t: 0, k: null}, sent = {px: null, t: 0};
  const UNITS = () => { const s = S.tok?.supply, q = S.sol || S.rate; return [1, s, q && 1 / q, s && q && s / q].filter(Boolean) };
  const unitOf = v => S.feed ? UNITS().find(k => v / k / S.feed < 1.5 && v / k / S.feed > 1 / 1.5) : null;
  document.addEventListener('lp-chart', e => { const v = +e.detail; if (v > 0 && v !== chartPx.v) { chartPx = {v, t: Date.now(), k: chartPx.k}; follow() } });
  function pagePrice() {
    if (!S.tok || !S.feed) return null; const t = Date.now();
    const k = chartPx.v && unitOf(chartPx.v); if (k !== chartPx.k) { chartPx.k = k; if (k) sendMarks(true) }
    if (k && t - chartPx.t < 6000) return chartPx.v / k;
    if (document.title !== title.raw) title = {raw: document.title, t: title.raw === null ? 0 : t, got: Sites.shown(document.title)};
    const g = t - title.t < 6000 && title.got, u = g && unitOf(g.v); return u ? Math.min(g.hi / u, Math.max(g.lo / u, S.feed)) : null;
  }
  function follow() {
    const p = pagePrice(); if (!p || S.gone) return; const t = Date.now();
    if (p !== sent.px || t - sent.t > 1000) { sent = {px: p, t}; ask('tick', {mint: S.tok.mint, px: p}).catch(() => {}) }
    if (p !== S.px) price_to(p);
  }
  /* The price on screen glides to a new one in a sixth of a second instead of jumping. S.px is the true price and the one that
     trades use; S.now is what is drawn. On a slow computer the glide is left out. */
  let glide = 0, cost = 0; const calm = matchMedia('(prefers-reduced-motion:reduce)');
  function price_to(p) {
    const from = S.now; S.px = p; const id = ++glide; if (p === from) return;
    if (!p || !from || document.hidden || calm.matches || cost > 4 || gesture || Math.abs(p / from - 1) > .25) { S.now = p; mark(); return paint() }
    const t0 = performance.now(); let n = 0;
    const step = () => { if (id !== glide) return; const t = Math.min(1, (performance.now() - t0) / 160); if (t === 1 || n++ % 3 === 0) { S.now = t === 1 ? p : from + (p - from) * (1 - (1 - t) ** 3); mark(); render() } if (t < 1) requestAnimationFrame(step) };
    requestAnimationFrame(step);
  }
  /** The wallet as shown: the open coin valued at the price on screen right now, and PnL counted the way the person chose. */
  function mark() {
    const b = S.raw, q = S.sol || S.rate; TD.fees = UI.fees; if (!b) return; let d = 0;
    const positions = b.positions.map(p => { if (p.mint !== S.tok?.mint || !S.now || !q || p.value == null) return p; const v = TD.worth(p.qty * S.now / q, p.gc, p.side); d = v - p.value; return {...p, px: S.now, value: v, pnl: v + p.sold - p.bought} });
    S.book = TD.book({...b, positions, equity: b.equity + d, open_pnl: b.open_pnl + d});
  }

  // ------------------------------------------------------------ your trades on the site's chart
  let marked = '';
  async function sendMarks(force) {
    const k = chartPx.k, t = S.tok, b = S.raw; if (!k || !t || !b) return;
    const key = UI.marks ? [t.mint, b.mode, b.ver, k, UI.theme].join() : 'off'; if (key === marked && !force) return; marked = key;
    let marks = [], lines = []; const {up, down} = LK();
    if (UI.marks) try {
      const {trades} = await ask('marks', {mode: b.mode, mint: t.mint}), s = k === 1 || k === t.supply ? null : k * (S.sol || S.rate), at = (px, sol) => s ? px * s / sol : px * k, p = b.positions.find(p => p.mint === t.mint);
      marks = trades.map(x => ({t: x.t, p: at(x.px, x.usd), buy: x.side === 'buy', sol: x.sol, color: x.side === 'buy' ? up : down}));
      const now_sol = S.sol || S.rate, line = (px, text, color) => px > 0 && lines.push({p: at(px, now_sol), text, color});
      // Entry and Exit stay after everything is sold: they then belong to the last round on this coin, until the next buy starts a new one
      const last = p ? {from: p.opened, to: Infinity} : (c => c && {from: c.opened, to: c.closed})(b.closed.findLast(c => c.mint === t.mint));
      const mine = last ? trades.filter(x => x.t >= Math.floor(last.from) - 1 && x.t <= last.to + 1) : [], ins = mine.filter(x => x.side === 'buy'), out = mine.filter(x => x.side === 'sell');
      line(p ? p.entry || p.avg : ins.reduce((a, x) => a + x.sol, 0) / ins.reduce((a, x) => a + x.sol / x.px, 0), 'Entry', up);
      if (out.length) line(out.reduce((a, x) => a + x.px * x.sol, 0) / out.reduce((a, x) => a + x.sol, 0), 'Exit', down);
      for (const o of b.orders) if (o.mint === t.mint) line(o.px, TD.KIND[o.type], '#6d86ff');
    } catch { marked = ''; return }
    document.dispatchEvent(new CustomEvent('lp-draw', {detail: JSON.stringify({marks, lines})}));
  }

  // ------------------------------------------------------------ painting
  const pic = t => t.icon && !dead.has(t.icon) ? `<img class="pic" src="${esc(t.icon)}" alt="" referrerpolicy="no-referrer" data-ch="${esc((t.symbol || '?')[0])}">` : `<span class="pic">${esc((t.symbol || '?')[0])}</span>`;
  const holding = () => S.tok && S.book?.positions.find(p => p.mint === S.tok.mint);
  const cash = (v, plus) => money(v, UI.unit, S.rate, plus), set = () => S.book.settings, now_p = () => set().presets[set().active];
  const LINES = {market: 'Market', limit: 'Limit', tp: 'Target', sl: 'Stop', trail: 'Trail'};
  function target() {
    const f = S.form, v = parseFloat(f.px); if (!Number.isFinite(v)) return null;
    if (f.by === 'pct') { const down = f.type === 'limit' || f.type === 'sl', base = f.type === 'limit' ? S.px : holding()?.entry || holding()?.avg || S.px; return base * (1 + (down ? -Math.abs(v) : v) / 100) }
    return (f.by === 'mc' ? (S.tok?.supply ? v * 1000 / S.tok.supply : null) : v) / TD.cur.rate;
  }
  // The trade card's background can be any colour. Everything on it is worked out from that colour so it stays readable.
  const TINTS = ['#101114', '#000000', '#0c1222', '#160f1e', '#0d1a14', '#1e2118', '#240f14', '#2a1c0c'];
  /** Two looks dress the trade card too, unless it has a background of its own. */
  const COAT = {liquid: 'glass', neon: 'neon'}, COATS = {glass: ['Liquid glass', 'linear-gradient(135deg,#dff1ff,#5f8fe0 38%,#6a4bd0 68%,#ffc4de)'], neon: ['Neon', 'linear-gradient(135deg,#00f0ff,#2b6bff 34%,#8a2cff 62%,#ff00e5)']};
  let tinted = '';
  /** Liquid glass is on for the bar and the windows with its look, and for the trade card with its own background choice. */
  function glass() { const on = UI.theme === 'liquid'; for (const [el, yes] of [[BAR, on], [P, UI.tint === 'glass'], ...[...LP.querySelectorAll('.ov>.dlg')].map(d => [d, on])]) if (yes) TD.lens(el, el === P ? PW : LP); else el._lens?.() }
  function tint() {
    if (UI.tint === tinted) return; tinted = UI.tint; const set = (k, v) => v ? PW.style.setProperty('--' + k, v) : PW.style.removeProperty('--' + k), keys = ['bg', 'bg2', 'field', 'raise', 'raise2', 'hov', 'line', 'line2', 't1', 't2', 't3', 'up', 'down', 'acc', 'acct', 'warn', 'ink'];
    keys.forEach(k => set(k)); if (!/^#[0-9a-f]{6}$/i.test(tinted) || tinted === TINTS[0]) return;
    let c = [1, 3, 5].map(i => parseInt(tinted.slice(i, i + 2), 16)); const lum = () => c.reduce((a, v, i) => a + [.2126, .7152, .0722][i] * ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0), light = lum() > .4;
    // middling colours can't carry both green and pink text, so they are taken a little darker or lighter
    for (let i = 0; i < 60 && (light ? lum() < .72 : lum() > .085); i++) c = c.map(v => light ? v + (255 - v) * .06 : v * .96);
    const bg = `rgb(${c.map(Math.round)})`, mix = p => `color-mix(in srgb,${bg},${light ? '#000' : '#fff'} ${p}%)`, soft = p => `color-mix(in srgb,${light ? '#0b0c0f' : '#fff'} ${p}%,${bg})`;
    Object.entries({bg, bg2: mix(light ? 4 : 2), field: mix(4), raise: mix(8), raise2: mix(15), hov: mix(4), line: mix(10), line2: mix(17), t1: soft(100), t2: soft(82), t3: soft(light ? 66 : 60)}).forEach(e => set(...e));
    if (light) Object.entries({up: '#04694a', down: '#b3124b', acc: '#3049d6', acct: '#3049d6', warn: '#7a5a00', ink: '#fff'}).forEach(e => set(...e)); else if (lum() > .025) Object.entries({up: '#6ff5cb', down: '#ff9dbd', acc: '#aebcff', acct: '#aebcff', warn: '#f2dc6b'}).forEach(e => set(...e));
  }
  const btn = (d, icon, label, on) => `<button type="button" class="ib ${on ? 'on' : ''}" data-do="${d}" title="${label}" aria-label="${label}">${ICON[icon]}</button>`;
  let shell = '', bodyKey = '', bodyTab = '';
  function put(sel, html) { const el = $(sel); if (el && el._h !== html) { el._h = html; TD.patch(el, html) } }
  let queued = false, spot = '';
  /** Ask for a redraw. However many things change at once, the screen is drawn once, just before the next frame. */
  function paint() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; const t = performance.now(); render(); cost = cost * .9 + (performance.now() - t) * .1 }) } }
  function render() {
    const b = S.book, p = holding(), t = S.tok; P.hidden = UI.min; LK(); const bo = UI.feel ? ' bo' : ''; LP.className = `lp t-${UI.theme}${bo}`; PW.className = `lp t-classic${bo}${{glass: ' gl', neon: ' ne'}[UI.tint] || ''}`; glass(); tint(); if (!UI.full) S.tab = 'instant'; paintBar(b);
    const sk = String(UI.full); if (sk !== shell) { shell = sk; bodyKey = bodyTab = ''; P.innerHTML = '<div class="hd"></div>' + (UI.full ? '<div class="cn"></div><div class="tb"></div>' : '') + '<div class="bd"></div><button type="button" class="ft" data-do="unit" title="Switch between SOL and your currency"></button><button type="button" class="rz" data-rz="panel"></button>' + ['n', 'e', 's', 'w'].map(c => `<span class="gr" data-rz="panel" data-c="${c}"></span>`).join(''); label() }
    if (UI.min) { settle(); return live_card() }
    const hard = UI.mode === 'hard';
    put('.hd', LOGO(18) + [0, 1, 2].map(i => `<button type="button" class="pre ${b?.settings.active === i ? 'on' : ''}" data-pre="${i}" aria-pressed="${b?.settings.active === i}">P${i + 1}</button>`).join('') + btn('edit', S.edit ? 'ok' : 'pen', S.edit ? 'Save amounts' : 'Edit button amounts', S.edit) + btn('settings', 'gear', 'Settings, looks and backup') + `<span class="sp"></span><button type="button" class="chip ${hard ? 'hard' : ''}" data-do="mode" title="Play money. Click to switch between practice and hard mode.">${ICON.wallet}${hard ? 'Hard' : 'Practice'}</button>` + btn('full', UI.full ? 'less' : 'more', UI.full ? 'Show only instant trade' : 'Show orders and positions') + btn('min', 'x', 'Hide the panel'));
    put('.cn', (t ? `${pic(t)}<b title="${esc(t.name)}">${esc(t.symbol)}</b><span class="mc">${S.now ? cap(S.now, t.supply) + (t.supply ? ' MC' : '') : 'No price'}</span>` : `<b>${SITE}</b><span class="mc">no coin open</span>`) + '<span class="sp"></span>' + btn('live', 'card', 'Live PnL card', UI.live) + btn('share', 'up', 'Share PnL') + btn('cal', 'cal', 'PnL calendar') + btn('portfolio', 'list', 'Portfolio'));
    put('.tb', [['instant', 'Instant'], ['order', 'Order'], ['orders', 'Orders', b?.orders.length], ['positions', 'Positions', b?.positions.length]].map(([k, l, n]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? 'on' : ''}" aria-pressed="${S.tab === k}">${l}${n ? ` <span class="dim">${n}</span>` : ''}</button>`).join('') + `<span class="sp"></span>${pick()}`);
    const last = t && TD.coin(b, t.mint), cell = (l, v, c = '') => `<span class="${c}"><small>${l}</small><em>${v}</em></span>`;
    put('.ft', cell('Bought', cash(last?.bought ?? 0), 'up') + cell('Sold', cash(last?.sold ?? 0), 'down') + cell('Holding', cash(last?.value ?? 0)) + cell('PnL', last ? `${cash(last.pnl, true)} (${pct(TD.pnlPct(last))})` : cash(0), cls(last?.pnl)));
    if (S.gone) { bodyKey = ''; put('.bd', `<div class="empty"><b>${BRAND} was updated</b>This page refreshes by itself in a moment. Your balance and trades are safe.</div><button type="button" class="cta" data-do="refresh">Refresh now</button>`); return settle() }
    if (b) ({instant: paintInstant, order: paintOrder, positions: paintPositions, orders: paintOrders})[S.tab](b, p);
    settle(); live_card();
  }
  function paintBar(b) {
    BAR.hidden = !(UI.bar || UI.min) || !b; if (BAR.hidden) return; const all = b.equity - b.funded, el = BAR.firstElementChild, top = [...b.positions].sort((x, y) => (y.value || 0) - (x.value || 0));
    const html = `${LOGO(20)}<span class="st"><small>Balance</small><b>${cash(b.equity)}</b></span><span class="st"><small>PnL</small><b class="${cls(all)}">${cash(all, true)} (${pct(b.funded ? all / b.funded * 100 : 0)})</b></span><span class="ps">${top.slice(0, 3).map(p => `<button type="button" class="chip" data-go="${esc(p.mint)}" title="Open ${esc(p.symbol)}">${esc(p.symbol)} <span class="${cls(p.pnl)}">${pct(TD.pnlPct(p))}</span></button>`).join('')}${top.length > 3 ? `<span class="chip">+${top.length - 3}</span>` : ''}</span><span class="ic">${UI.min ? btn('min', 'panel', 'Show the trade panel') : ''}${btn('live', 'card', 'Live PnL card', UI.live)}${btn('share', 'up', 'Share PnL')}${btn('cal', 'cal', 'PnL calendar')}${btn('portfolio', 'list', 'Portfolio')}</span>`;
    if (el._h !== html) { el._h = html; TD.patch(el, html) }
  }
  /** Rebuild the body only when its structure changes, so typing and focus survive the live updates. */
  function body(key, html) {
    key = [S.tab, TD.cur.code, TD.cur.rate] + JSON.stringify(key); if (key === bodyKey) return false; const was = bodyKey; bodyKey = key;
    const el = $('.bd'), where = [S.tab, S.key, !!S.tok].join(), force = was === '';
    if (where === bodyTab) TD.patch(el, html(), force);
    else { const id = root.activeElement?.id; bodyTab = where; el.innerHTML = html(); el.scrollTop = 0; el.classList.remove('new'); void el.offsetWidth; el.classList.add('new'); if (id) P.querySelector('#' + CSS.escape(id))?.focus({preventScroll: true}) }
    el._h = null; el.querySelectorAll('[id]').forEach(x => { x._h = null }); return true;
  }
  const canClaim = b => UI.mode === 'hard' && b.cash < 0.01 && now() - b.last_claim > 86400;
  const claimBox = b => canClaim(b) ? '<div class="empty"><b>Hard mode</b>1 paper SOL a day, no resets.</div><button type="button" class="cta" data-do="claim">Claim 1 SOL</button><div class="sep"></div>' : '';
  function none(b) {
    if (S.tok) return false;
    body([S.key, S.err, canClaim(b)], () => claimBox(b) + (S.key ? `<div class="empty">${S.err ? `<b>${esc(S.err)}</b>` : 'Finding this coin…'}</div>` : `<div class="empty"><b>Open a coin to trade it</b>The panel follows the coin you open on ${SITE}.</div>`) + `<form id="paste"><input id="addr" autocomplete="off" spellcheck="false" placeholder="Or paste a coin address" aria-label="Coin address"></form>`);
    return true;
  }
  const ruleLine = r => `<span title="Slippage limit">${ICON.slip}${r.slip}%</span><span class="warn" title="Priority fee in SOL">${ICON.gas}${amt(r.pri)}</span><span class="warn" title="Bribe in SOL">${ICON.coin}${amt(r.bribe)}</span>`;
  const speed = (k, s = set(), i = s.active) => { if (!s.auto_delay && UI.mode !== 'hard') return s.delay_s; const r = UI.mode === 'hard' ? {pri: .001, bribe: .001} : s.presets[i][k]; return Math.round(Math.min(3, Math.max(.3, .8 * Math.sqrt(.002 / Math.max(1e-6, +r.pri + +r.bribe)))) * 10) / 10 };
  const costs = k => UI.mode === 'hard' ? {slip: now_p()[k].slip, pri: .001, bribe: .001} : now_p()[k];
  function paintInstant(b, p) {
    if (none(b)) return;
    const s = b.settings, w = now_p(), off = !S.px ? 'disabled' : '', offS = off || (p ? '' : 'disabled'), on = k => landing.has(k) ? 'land' : '', more = k => landing.get(k) > 1 ? `<sup>${landing.get(k)}x</sup>` : '';
    body([S.tok.mint, TD.unitName(UI.unit), !!p, off, [...landing], S.edit, s, canClaim(b), UI.full], () => claimBox(b) + `
      <div class="h"><b>Buy</b><span class="cm" id="cm"></span><span class="sp"></span>${UI.full ? '' : pick()}<span id="free"></span></div><div class="gd">${w.buys.map((v, i) => S.edit ? `<input type="number" step="any" id="b${i}" data-b value="${v}" aria-label="Buy button ${i + 1} in SOL">` : `<button type="button" class="gb ${on('b' + v)}" data-buy="${v}" ${off}>${v}${more('b' + v)}</button>`).join('')}</div>
      <div class="rl">${ruleLine(costs('b'))}<span title="Time to land">${ICON.clock}${speed('b')}s</span><label class="e" title="Add a take profit and stop loss to every buy"><input type="checkbox" id="adv" ${s.adv ? 'checked' : ''}>Adv.</label></div>
      ${s.adv ? `<div class="pair tpsl"><label class="fld up">TP %<input type="number" step="any" id="tp" value="${s.auto_tp_pct}"></label><label class="fld down">SL %<input type="number" step="any" id="sl" value="${s.auto_sl_pct}"></label></div>` : ''}
      <div class="sep"></div>
      <div class="h"><b>Sell</b><span id="have"></span></div><div class="gd">${w.sells.map((v, i) => S.edit ? `<input type="number" step="any" id="s${i}" data-s value="${v}" aria-label="Sell button ${i + 1} in percent">` : `<button type="button" class="gs ${on('s' + v)}" data-sell="${v}" ${offS}>${v}%${more('s' + v)}</button>`).join('')}</div>
      <div class="rl">${ruleLine(costs('s'))}<button type="button" class="down e ${on('initials')}" data-do="initials" ${offS} title="Sell just enough to get back what you paid">Sell Init.</button></div>`);
    put('#free', (UI.unit === 'usd' && S.rate ? cash(b.cash) + ' • ' : '') + SOLM + amt(b.cash)); put('#cm', UI.full ? '' : `${esc(S.tok.symbol)} ${S.now ? cap(S.now, S.tok.supply) : 'No price'}`);
    put('#have', p ? `${qty(p.qty)} ${esc(S.tok.symbol)} • ${S.rate && p.value != null ? TD.usd(p.value * S.rate) : '–'} • ${SOLM}${amt(p.value)}` : TD.coin(b, S.tok.mint) ? 'Sold all' : 'No position');
  }
  function paintOrder(b, p) {
    if (none(b)) return;
    const f = S.form, buying = f.side === 'buy', w = now_p(), mk = f.type === 'market', busy = S.busy === 'order' || landing.has('order'), off = S.busy === 'order' || !S.px || (!buying && !p) ? 'disabled' : '', sym = esc(S.tok.symbol), tr = f.type === 'trail';
    const quick = buying ? w.buys.slice(0, 4) : w.sells.slice(0, 4), near = {limit: [10, 25, 50, 75], tp: [50, 100, 200, 500], sl: [10, 25, 50, 75], trail: [10, 15, 25, 40]}[f.type];
    body([S.tok.mint, S.tok.symbol, !!p, off, busy, f.side, f.type, f.by, b.settings], () => `
      <div class="sg"><button type="button" data-side="buy" class="g ${buying ? 'on' : ''}">Buy</button><button type="button" data-side="sell" class="r ${buying ? '' : 'on'}">Sell</button></div>
      <div class="tb in">${(buying ? ['market', 'limit'] : ['market', 'tp', 'sl', 'trail']).map(k => `<button type="button" data-type="${k}" class="${f.type === k ? 'on' : ''}">${LINES[k]}</button>`).join('')}</div>
      <form id="orderForm">${mk ? '' : `<div class="box"><label class="am">${tr ? 'FALL FROM HIGH, %' : f.by === 'mc' ? `MARKET CAP, ${TD.cur.sym.trim()} K` : f.by === 'px' ? `PRICE, ${TD.cur.sym.trim()}` : buying || f.type === 'sl' ? (buying ? 'BELOW NOW, %' : 'BELOW ENTRY, %') : 'ABOVE ENTRY, %'}<input id="oPx" type="number" step="any" placeholder="0" value="${esc(f.px)}">${tr ? '' : `<select id="oBy" aria-label="Measure the target in">${[['mc', 'MC'], ['px', TD.cur.sym.trim()], ['pct', '%']].map(([v, l]) => `<option value="${v}" ${v === f.by ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</label><div class="q">${near.map(v => `<button type="button" data-near="${v}">${f.type === 'tp' ? '+' : '-'}${v}%</button>`).join('')}</div></div>`}
        <div class="box"><label class="am">AMOUNT<input id="oAmt" type="number" step="any" min="0" placeholder="0" value="${esc(f[f.side])}">${buying ? SOLM : '%'}</label><div class="q">${quick.map(v => `<button type="button" data-amt="${v}">${v}${buying ? '' : '%'}</button>`).join('')}</div></div>
        <p class="hint" id="oHint"></p><button class="cta ${buying ? 'g' : 'r'}" ${off}>${busy ? 'Landing…' : mk ? `${buying ? 'Buy' : 'Sell'} ${sym}` : 'Place order'}</button></form>
      <div class="rl">${ruleLine(costs(buying ? 'b' : 's'))}<span class="e" id="free"></span></div>`);
    put('#free', buying ? SOLM + amt(b.cash) : p ? `${qty(p.qty)} ${sym}` : 'No position'); hint();
  }
  function hint() {
    const el = $('#oHint'), f = S.form; if (!el) return; const px = f.type === 'market' || f.type === 'trail' ? null : target();
    el.textContent = f.type === 'market' ? `At the live price, ${price(S.px)}` : f.type === 'trail' ? 'The stop rises with the price and never moves down.' : px > 0 && S.px ? `Fills at ${cap(px, S.tok?.supply)}, ${pct((px / S.px - 1) * 100)} from now.` : 'Orders fill while your browser is open.';
  }
  function paintPositions(b) {
    const rows = b.positions, done = [...b.closed].reverse().slice(0, 15); body([rows.map(p => [p.mint, amt(p.value), pct(TD.pnlPct(p))]), done.map(c => [c.id, amt(c.pnl)]), UI.unit === 'usd' && Math.round(S.rate), [...landing], UI.unit, canClaim(b)], () => claimBox(b) + (rows.length ? rows.map(p => `<div class="li">${pic(p)}<span><button type="button" data-go="${esc(p.mint)}"><b>${esc(p.symbol)}</b></button><small>${cash(p.value)} held</small></span><span class="r"><span class="${cls(p.pnl)}">${cash(p.pnl, true)}</span><small class="${cls(p.pnl)}">${pct(TD.pnlPct(p))}</small></span><button type="button" class="pill" data-sellall="${esc(p.mint)}" ${landing.has('sell' + p.mint) ? 'disabled' : ''}>Sell</button></div>`).join('') : '<div class="empty"><b>No open positions</b>They stay here on every site and after a refresh.</div>')
      + (done.length ? `<div class="sep"></div><p class="hint sold">Sold</p>${done.map(c => `<div class="li">${pic(c)}<span><button type="button" data-go="${esc(c.mint)}"><b>${esc(c.symbol)}</b></button><small>Bought ${cash(c.bought)} · Sold ${cash(c.sold)}</small></span><span class="r"><span class="${cls(c.pnl)}">${cash(c.pnl, true)}</span><small class="${cls(c.pnl)}">${pct(c.pnl_pct)}</small></span></div>`).join('')}` : ''));
  }
  function paintOrders(b) {
    body(b.orders, () => b.orders.length ? b.orders.map(o => `<div class="li"><span><b>${esc(o.symbol)}</b> ${TD.orderText(o)}<small>at ${TD.orderAt(o)}${o.auto ? ', automatic' : ''}</small>${o.note ? `<small class="down" title="${esc(o.note)}">${esc(o.note)}</small>` : ''}</span><button type="button" class="pill n" data-cancel="${esc(o.id)}">Cancel</button></div>`).join('') + '<p class="hint">Orders fill while your browser is open, even with this tab closed.</p>' : '<div class="empty"><b>No open orders</b>Set a limit, target or stop in Order.</div>');
  }

  // ------------------------------------------------------------ PnL cards, calendar and settings windows
  const traded = () => S.tok && TD.coin(S.book, S.tok.mint);
  /** The coin on screen with all its trades, still there after selling out, or an empty card. */
  function cardNow() { return Cards.position(traded() || {symbol: S.tok?.symbol || 'No coin open', pnl: 0, bought: 0, sold: 0, value: 0}) }
  let rows = [], drawn = '', drawing = false, late = 0, drawT = 0;
  const ctx = {root: LP, ui: UI, saveUI, toast, rate: () => S.rate, trades: () => rows, tag: () => TD.TAG + (UI.mode === 'hard' ? ' · Hard' : '')};
  async function live_card() {
    const off = !UI.live || !S.book; if (LC.hidden !== off) { LC.hidden = off; if (!off) { placeCard(); bump(LC, .88) } } if (off || drawing) return;
    // drawn as sharp as it is shown, and no more often than eight times a second
    const size = (gesture === LC || LC._j?.on) && LC._size || Math.min(3840, Math.ceil(UI.liveW * devicePixelRatio / 100) * 100); LC._size = size;
    const c = cardNow(), k = JSON.stringify([size, UI.liveX, UI.liveY, c.title, amt(c.pnl), c.rows.map(r => typeof r[1] === 'number' ? amt(r[1]) : r[1]), UI.unit, TD.cur, UI.card, UI.theme, UI.mode, Math.round(S.rate)]);
    if (k === drawn) return; const wait = drawn && drawT + (gesture === LC || LC._j?.on ? 24 : 120) - Date.now(); if (wait > 0) { late ||= setTimeout(() => { late = 0; live_card() }, wait); return }
    LC.querySelector('.code').textContent = TD.unitName(UI.unit); drawing = true; drawT = Date.now(); try { await Cards.draw(LC.firstElementChild, c, {unit: UI.unit, rate: S.rate, look: UI.card, theme: UI.theme, tag: ctx.tag(), size, wide: UI.liveX, tall: UI.liveY}); drawn = k } finally { drawing = false }
  }
  const getTrades = async () => { rows = (await ask('trades', {mode: UI.mode})).rows };
  async function shareNow() {
    if (!S.book) return;
    if (traded()) return Cards.share(ctx, cardNow);
    await getTrades(); Cards.share(ctx, k => Cards.period(rows, k), {periods: true});
  }
  let page = 'trade', copy = null;       // the settings tab last used, and a backup waiting for a yes
  function settingsWindow() {
    if (!S.book) return; const D = structuredClone(set()), hard = UI.mode === 'hard', lock = hard ? 'disabled title="Fixed in hard mode"' : ''; let i = D.active, k = 'b'; copy = null;
    const {el, close} = Cards.overlay(LP, '<form class="dlg set"></form>', 'Settings'), box = el.firstElementChild;
    const tri = (f, l, icon, v, x = '') => `<label class="tri"><input type="number" step="any" data-f="${f}" value="${v}" ${x}><span>${icon ? ICON[icon] : ''}${l}</span></label>`;
    const ck = (d, on, l, x = '') => `<label class="ck"><input type="checkbox" ${d} ${on ? 'checked' : ''} ${x}>${l}</label>`;
    const draw = () => {
      const r = D.presets[i][k];
      box.innerHTML = `<div class="ch"><h2>Settings</h2><span class="sp"></span><button type="button" class="ib" data-x="close" aria-label="Close">${ICON.x}</button></div><div class="tb" role="tablist">${[['trade', 'Trading'], ['look', 'Look'], ['backup', 'Backup']].map(([v, l]) => `<button type="button" role="tab" data-page="${v}" class="${page === v ? 'on' : ''}" aria-selected="${page === v}">${l}</button>`).join('')}</div><div class="in">${page === 'trade' ? `<div class="sg">${[0, 1, 2].map(n => `<button type="button" data-i="${n}" class="${n === i ? 'on' : ''}">PRESET ${n + 1}</button>`).join('')}</div><div class="sg"><button type="button" data-k="b" class="g ${k === 'b' ? 'on' : ''}">Buy Settings</button><button type="button" data-k="s" class="r ${k === 's' ? 'on' : ''}">Sell Settings</button></div>
        <div class="three">${tri('slip', '% SLIPPAGE', 'slip', r.slip)}${tri('pri', 'PRIORITY', 'gas', hard ? .001 : r.pri, lock)}${tri('bribe', 'BRIBE', 'coin', hard ? .001 : r.bribe, lock)}</div>
        <div class="two">${tri('fee_pct', '% SITE FEE', '', D.fee_pct, lock)}${tri('delay_s', 'SECONDS TO LAND', '', D.auto_delay || hard ? speed(k, D, i) : D.delay_s, D.auto_delay || hard ? 'disabled' : '')}</div>
        <div class="two">${ck('data-d="auto_delay"', D.auto_delay || hard, 'Higher fees land faster', lock)}${[['fees', 'Count fees in PnL'], ['marks', 'My trades on the chart'], ['quick', 'Quick buy on coin lists']].map(([u, l]) => ck(`data-u="${u}"`, UI[u], l)).join('')}</div>
        <div><p class="cap">Currency</p><div class="cur"><select data-cur aria-label="Currency">${TD.currencies(UI, fx)}</select>${UI.unit === 'usd' && TD.cur.code !== 'USD' ? `<label>1 USD =<input type="number" step="any" min="0" data-rate value="${+TD.cur.rate.toPrecision(6)}" aria-label="${TD.cur.code} for 1 US dollar">${TD.cur.code}</label>` : ''}</div>${UI.unit === 'usd' && TD.cur.code !== 'USD' ? `<p class="cap b">${UI.fx[TD.cur.code] ? '<button type="button" data-live>Your own rate. Use the market rate</button>' : `Market rate from ${fx.date}. Type over it to use your own.`}</p>` : ''}</div>
        <p>Your balance always pays the site, pool and tip fees.</p>` : page === 'look' ? `<div><p class="cap">Look of the PnL card, calendar, bar and portfolio</p><div class="looks" role="group" aria-label="Look">${Object.entries(TD.LOOKS).map(([v, l]) => `<button type="button" data-theme="${v}" class="lookb ${UI.theme === v ? 'on' : ''}" aria-pressed="${UI.theme === v}"><svg width="66" height="21" viewBox="0 0 44 14" aria-hidden="true"><rect width="44" height="14" fill="${l.page}"/><rect x="4" y="4" width="22" height="6" fill="${l.up}"/><rect x="30" y="4" width="10" height="6" fill="${l.down}"/></svg>${l.name}</button>`).join('')}</div></div>
        <div><p class="cap">Trade card background</p><div class="tints" role="group" aria-label="Trade card background">${TINTS.map((v, n) => `<button type="button" data-tint="${v}" class="${(UI.tint || TINTS[0]) === v ? 'on' : ''}" title="${n ? 'Use this color' : 'Original'}" aria-label="${n ? 'Color ' + v : 'Original color'}"></button>`).join('')}${Object.entries(COATS).map(([v, [l]]) => `<button type="button" data-tint="${v}" class="${UI.tint === v ? 'on' : ''}" title="${l}" aria-label="${l}"></button>`).join('')}<label>Any<input type="color" aria-label="Any color" data-tintc value="${esc(COATS[UI.tint] ? TINTS[0] : UI.tint || TINTS[0])}"></label></div></div>
        <div><p class="cap">Sound and feel</p><div class="sg" role="group" aria-label="Sound">${[['', 'No sound'], ['laser', 'Laser'], ['soft', 'Soft'], ['chime', 'Chime'], ['arcade', 'Arcade']].map(([v, l]) => `<button type="button" data-tone="${v}" class="${(UI.sound ? UI.tone : '') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div><div class="two">${[['feel', 'Bouncy feel'], ['bar', 'PnL bar']].map(([u, l]) => ck(`data-u="${u}"`, UI[u], l)).join('')}</div>` : copy ? `<div class="bk"><b>Replace what is here?</b><p>This copy was saved ${esc(copy.at ? new Date(copy.at).toLocaleString() : 'earlier')}. Your balance, coins, orders and trades here, in Practice and Hard, will be replaced by the ones in it.</p></div><div class="two"><button type="button" class="btn" data-bk="no">Keep what I have</button><button type="button" class="btn on" data-bk="yes">Replace</button></div>` : `<div class="bk"><b>Keep your trades safe</b><p>Closing ${TD.BRAND} or Chrome deletes nothing. Removing ${TD.BRAND} from Chrome does, so save a copy first. It holds your balance, coins, orders and trades.</p></div><div class="two"><button type="button" class="btn on" data-bk="save">${ICON.down}Save a copy</button><button type="button" class="btn" data-bk="open">${ICON.up}Open a copy</button></div><input type="file" accept="application/json,.json" hidden>`}${page === 'backup' ? '' : '<button class="cta">Continue</button>'}</div>`;
      box.querySelectorAll('[data-tint]').forEach(b => { b.style.background = COATS[b.dataset.tint]?.[1] || b.dataset.tint });      // from script, because a site's rules can block inline styles
    };
    box.addEventListener('input', e => { if ('tintc' in e.target.dataset) { UI.tint = e.target.value; tint(); return } const f = e.target.dataset.f; if (f) { if (f in D) D[f] = e.target.value; else D.presets[i][k][f] = e.target.value } });
    box.addEventListener('change', e => { if ('cur' in e.target.dataset) { TD.pickCurrency(UI, e.target.value); coinage(); saveUI(); draw(); return box.querySelector('[data-cur]').focus() } if ('rate' in e.target.dataset) { const v = +e.target.value, c = TD.cur.code; UI.fx = {...UI.fx}; if (v > 0 && v < 1e9) UI.fx[c] = v; else delete UI.fx[c]; coinage(); saveUI(); return draw() } if ('tintc' in e.target.dataset) { saveUI(); return draw() } const u = e.target.dataset.u; if (u) { UI[u] = e.target.checked; mark(); saveUI(); sendMarks() } if (e.target.dataset.d) { D.auto_delay = e.target.checked; draw() } });
    box.addEventListener('click', e => { const d = e.target.closest('button')?.dataset; if (!d) return; if (d.x) close(); if (d.page) { page = d.page; copy = null; draw(); box.querySelector(`[data-page=${page}]`).focus() } if (d.bk) backup(d.bk); if ('live' in d) { UI.fx = {...UI.fx}; delete UI.fx[TD.cur.code]; coinage(); saveUI(); draw() } if (d.i) { i = +d.i; draw() } if (d.k) { k = d.k; draw() } if (d.tint) { UI.tint = d.tint === TINTS[0] ? '' : d.tint; saveUI(); draw() } if (d.theme) { if (UI.tint === COAT[UI.theme]) UI.tint = ''; UI.tint ||= COAT[d.theme] || ''; UI.theme = d.theme; saveUI(); draw(); dress(); sendMarks() } if ('tone' in d) { UI.sound = !!d.tone; UI.tone = d.tone || UI.tone; saveUI(); beep('buy'); draw() } });
    const backup = async a => {
      try {
        if (a === 'open') return box.querySelector('[type=file]').click(); if (a === 'no') { copy = null; return draw() }
        if (a === 'save') { const u = URL.createObjectURL(new Blob([JSON.stringify(await ask('export'))], {type: 'application/json'})), l = document.createElement('a'); l.href = u; l.download = `${TD.BRAND.toLowerCase()}-backup.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); return toast('Copy saved in your downloads', 'good') }
        await ask('import', {data: copy}); copy = null; S.book = S.raw = null; S.seen = null; await live(); close(); toast('Your copy is open', 'good');
      } catch (x) { toast(x.message, 'bad') }
    };
    box.addEventListener('change', async e => { const f = e.target.type === 'file' && e.target.files[0]; if (!f) return; try { copy = JSON.parse(await f.text()); if (copy?.app !== 'larping' && copy?.app !== 'trenchdojo') throw 0; draw() } catch { copy = null; toast(`That file isn't a ${TD.BRAND} backup.`, 'bad') } });
    box.addEventListener('submit', async e => {
      e.preventDefault(); if (S.busy) return;
      try { let r; for (const n of [0, 1, 2]) r = await ask('settings', {mode: UI.mode, settings: n ? {preset: {i: n, b: D.presets[n].b, s: D.presets[n].s}} : {fee_pct: D.fee_pct, delay_s: D.delay_s, auto_delay: D.auto_delay, active: i, preset: {i: 0, b: D.presets[0].b, s: D.presets[0].s}}}); setBook(r.book); close(); toast('Settings saved', 'good') } catch (x) { toast(x.message, 'bad') }
    });
    draw();
  }

  // ------------------------------------------------------------ clicks
  const land = k => P.style.setProperty('--land', speed(k) + .15 + 's');
  /** A setting shows at once and is saved behind it. */
  const tune = (settings, done) => { if (S.raw && !S.busy && !settings.preset) { S.raw = {...S.raw, settings: {...S.raw.settings, ...settings}}; mark() } return act('settings', {settings}, 'set', done) };
  function saveAmounts() { const list = q => [...P.querySelectorAll(q)].map(i => i.value); tune({preset: {i: set().active, buys: list('[data-b]'), sells: list('[data-s]')}}, () => { S.edit = false; toast('Amounts saved', 'good') }) }
  const DO = {
    refresh: () => location.reload(), min: () => { UI.min = !UI.min; saveUI() }, full: () => { UI.full = !UI.full; UI.panH = 0; saveUI() }, unit: () => { UI.unit = UI.unit === 'usd' ? 'sol' : 'usd'; saveUI() }, live: () => { UI.live = !UI.live; drawn = ''; saveUI() }, share: shareNow, settings: settingsWindow,
    cal: async () => { if (S.book) { await getTrades(); Cards.calendar(ctx, () => S.book) } },
    mode: () => { if (S.busy) return; UI.mode = UI.mode === 'hard' ? 'practice' : 'hard'; S.book = S.raw = null; S.seen = null; S.edit = false; saveUI(); toast(UI.mode === 'hard' ? 'Hard mode: 1 SOL a day, no resets' : 'Practice mode'); live() },
    edit: () => { if (!S.edit) { S.edit = true; S.tab = 'instant'; paint() } else if (P.querySelector('[data-b]')) saveAmounts(); else { S.edit = false; paint() } },
    initials: () => act('sell', {mint: S.tok.mint, initials: true}, 'initials'), claim: () => act('claim', {}, 'claim', () => toast('1 paper SOL added', 'good')), portfolio: () => folio(),
  };
  root.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || t.disabled || t.closest('.ov') || t.matches('.rz')) return; const d = t.dataset, f = S.form;
    if (d.do) Promise.resolve(DO[d.do]()).catch(x => toast(x.message, 'bad')); else if (d.pre) { if (+d.pre !== S.book?.settings.active) { S.edit = false; tune({active: +d.pre}) } }
    else if (d.tab) { S.tab = d.tab; $('.bd').scrollTop = 0; paint() } else if (d.buy) (land('b'), act('buy', {mint: S.tok.mint, sol: +d.buy}, 'b' + d.buy)); else if (d.sell) (land('s'), act('sell', {mint: S.tok.mint, pct: +d.sell}, 's' + d.sell)) ;
    else if (d.sellall) act('sell', {mint: d.sellall, pct: 100}); else if (d.cancel) act('cancel', {id: d.cancel}, '', () => toast('Order cancelled')); else if (d.go) { if (d.go !== S.tok?.mint) location.href = Sites.link(SITE, d.go) }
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
  /* Cards are moved and sized with transforms only, so the browser slides a finished picture and the page under it has nothing to
     work out again. Their own sizes come from an observer instead of being measured on every move. */
  let gesture = null, VW = innerWidth, VH = innerHeight;
  const fit = (el, k, at, low = 8) => {
    const w = (el._w ?? el.offsetWidth) * k, h = (el._h2 ?? el.offsetHeight) * k, n = gesture === el ? v => +v.toFixed(2) : Math.round, x = n(Math.max(8, Math.min(at.x, VW - w - 8))), y = n(Math.max(8, Math.min(at.y, VH - h - low))), t = `translate3d(${x}px,${y}px,0) scale(${k})` + (el._j?.on ? bend(el._j, w / k, h / k) : '');
    el._at = {x, y}; if (el._t !== t) { el._t = t; el.style.transform = t }
  };
  const low = () => !BAR.hidden && !UI.barPos ? 66 : 8;
  /** A card's own width and height before scaling. Said here as well, so nothing waits for the browser to measure it. */
  const measure = (el, w, h, css) => { const id = w + ' ' + h; if (el._wh === id) return; el._wh = id; el.style.width = w + 'px'; el.style[css] = h ? h + 'px' : ''; el._w = w; if (h) el._h2 = h };
  function place() { measure(P, UI.panW, UI.panH, 'minHeight'); const m = Math.round((VH - 8 - low()) / UI.scale) + 'px'; if (P._m !== m && gesture !== P) { P._m = m; P.style.maxHeight = m } fit(P, UI.scale, UI.pos[SITE] || {x: VW - 650, y: VH}, low()) }
  function placeBar() { fit(BAR, UI.barScale, UI.barPos || {x: (VW - (BAR._w ?? BAR.offsetWidth) * UI.barScale) / 2, y: VH - 58}) }
  function placeCard() { measure(LC, +(300 * UI.liveX).toFixed(1), +(202 * UI.liveY).toFixed(1), 'height'); fit(LC, UI.liveW / 300, UI.livePos || {x: VW - 980, y: 90}) }
  const placeAll = () => { place(); placeBar(); placeCard() };
  /** After a redraw: put things in their place only if something about their place changed. */
  function settle() { const k = JSON.stringify([UI.scale, UI.pos[SITE], UI.barScale, UI.barPos, UI.liveW, UI.liveX, UI.liveY, UI.panW, UI.panH, UI.livePos, BAR.hidden, P.hidden, LC.hidden]); if (k !== spot) { spot = k; placeAll() } }
  const sizes = new ResizeObserver(list => { for (const {target: el, borderBoxSize: [b]} of list) if (b.inlineSize) { el._w = b.inlineSize; el._h2 = b.blockSize; (el === P ? place : el === BAR ? placeBar : placeCard)() } }); for (const el of [P, BAR, LC]) sizes.observe(el);
  /* Jelly. On top of its real place and size a card has a stretch sideways, a stretch up and down and a lean, each on a soft spring. The hand pulls them,
     letting go sets them free, and they swing out around the point that is held still (ox, oy). It is all in the transform. */
  const bend = (j, w, h) => ` translate(${(w * j.ox).toFixed(2)}px,${(h * j.oy).toFixed(2)}px) skewX(${j.s.p.toFixed(5)}rad) scale(${j.x.p.toFixed(5)},${j.y.p.toFixed(5)}) translate(${(-w * j.ox).toFixed(2)}px,${(-h * j.oy).toFixed(2)}px)`;
  const still = matchMedia('(prefers-reduced-motion:reduce)'), again = el => (el === P ? place : el === BAR ? placeBar : placeCard)();
  function jelly(el, ox, oy) {
    if (!UI.feel || still.matches) return null; const j = el._j ||= {x: {p: 1, v: 0, g: 1, r: 1, m: .3}, y: {p: 1, v: 0, g: 1, r: 1, m: .3}, s: {p: 0, v: 0, g: 0, r: 0, m: .12}, raf: 0, last: 0}, all = [j.x, j.y, j.s]; j.ox = ox; j.oy = oy;
    const step = t => {
      let dt = Math.min(.04, j.last ? (t - j.last) / 1000 : .016); j.last = t; const drag = gesture === el ? 18 : 8.5;
      for (; dt > 0; dt -= .004) { const d = Math.min(dt, .004); for (const q of all) { q.v += (-430 * (q.p - q.g) - drag * q.v) * d; q.p = Math.max(q.r - q.m, Math.min(q.r + q.m, q.p + q.v * d)) } }
      j.on = gesture === el || all.some(q => Math.abs(q.p - q.r) > .0008 || Math.abs(q.v) > .012); if (j.on) j.raf = requestAnimationFrame(step); else { j.raf = j.last = 0; for (const q of all) { q.p = q.r; q.v = 0 } delete el.dataset.grab }
      again(el); if (!j.on) live_card();
    };
    j.on = true; j.raf ||= requestAnimationFrame(step); return j;
  }
  const hold = el => { gesture = el; el.dataset.grab = '' }, letGo = () => { const el = gesture, j = el?._j; gesture = null; if (j?.on) { j.x.g = j.y.g = 1; j.s.g = 0 } else if (el) delete el.dataset.grab; place(); live_card() };
  /* A corner makes the trade card, the bar or the PnL card bigger or smaller in its own shape. An edge of the two cards pulls that side alone, wider or taller.
     A size is k, how big everything inside is, and w and h, the card's own width and height at that k. base is the smallest w and h its contents fit in,
     most how many times that it can be pulled out to. Double-click puts it back. */
  const SIZE = {
    panel: {el: P, min: .65, max: 1.8, most: 2, base: () => { const was = P.style.minHeight; P.style.minHeight = ''; const h = P.offsetHeight; P.style.minHeight = was; return {w: 324, h} }, get: () => ({k: UI.scale, w: UI.panW, h: P._h2 ?? P.offsetHeight}), set: (s, at) => { UI.scale = s.k; UI.panW = s.w; UI.panH = s.h > s.base.h + 1 ? s.h : 0; UI.pos[SITE] = at; place() }},
    bar: {el: BAR, min: .65, max: 1.8, most: 1, base: () => ({w: BAR._w ?? BAR.offsetWidth, h: BAR._h2 ?? BAR.offsetHeight}), get: () => ({k: UI.barScale, ...SIZE.bar.base()}), set: (s, at) => { UI.barScale = s.k; UI.barPos = at; placeBar() }},
    card: {el: LC, min: .5, max: 4, most: 2.2, base: () => ({w: 300, h: 202}), get: () => ({k: UI.liveW / 300, w: 300 * UI.liveX, h: 202 * UI.liveY}), set: (s, at) => { const x = +(s.w / 300).toFixed(3), y = +(s.h / 202).toFixed(3), new_shape = x !== UI.liveX || y !== UI.liveY; Object.assign(UI, {liveW: s.k * 300, liveX: x, liveY: y, livePos: at}); placeCard(); if (new_shape) live_card() }}};
  /** Start sizing a card. The point (ox, oy) of it stays where it is: 0 is its left or top edge, 1 the right or bottom one. The size glides after the hand. */
  let growing = null;
  function grow(z, ox, oy) {
    growing?.stop(); TD.still(z.el); const s0 = z.get(), base = z.base(), w0 = s0.w * s0.k, h0 = s0.h * s0.k, at = z.el._at, ax = at.x + w0 * ox, ay = at.y + h0 * oy, clip = (v, a, b) => Math.max(a, Math.min(b, v)); hold(z.el); const j = jelly(z.el, ox, oy);
    const roomW = Math.min(ox < 1 ? (VW - 8 - ax) / (1 - ox) : 1e9, ox > 0 ? (ax - 8) / ox : 1e9), roomH = Math.min(oy < 1 ? (VH - 8 - ay) / (1 - oy) : 1e9, oy > 0 ? (ay - 8) / oy : 1e9);
    /** The nearest size there is to w by h on the screen. */
    const near = (w, h) => { const k = clip(Math.min(w / base.w, h / base.h), z.min, z.max), side = (v, b, was) => { v = clip(v, b, b * z.most); return Math.abs(v - was) < .7 ? was : Math.abs(v - b) < .7 ? b : +v.toFixed(1) }; return {k, base, w: side(w / k, base.w, s0.w), h: side(h / k, base.h, s0.h)} };
    let w = w0, h = h0, tw = w0, th = h0, raf = 0, last = 0, over = false;
    const show = () => { const s = near(w, h); z.set(s, {x: ax - s.w * s.k * ox, y: ay - s.h * s.k * oy}) }, done = () => { cancelAnimationFrame(raf); raf = 0; if (growing === g) growing = null; letGo(); saveUI() };
    const step = t => { raf = 0; const a = still.matches ? 1 : 1 - Math.exp(-(last ? Math.min(50, t - last) : 16) / 38); last = t; w += (tw - w) * a; h += (th - h) * a; if (Math.abs(tw - w) + Math.abs(th - h) < .2) { w = tw; h = th } show(); if (w !== tw || h !== th) go(); else { last = 0; if (over) done() } }, go = () => { raf ||= requestAnimationFrame(step) };
    const g = {w0, h0, j, stop: done, end: () => { over = true; go() },
      room: (w, h) => { const s = near(Math.max(40, Math.min(w, roomW)), Math.max(30, Math.min(h, roomH))); return [s.w * s.k, s.h * s.k] },
      whole: f => Math.min(Math.max(f, z.min / s0.k), z.max / s0.k, roomW / w0, roomH / h0),
      // every change of size also gives the jelly a push, and what grows one way gets thinner the other way
      to(a, b) { if (j) { const x = Math.log(a / tw), y = Math.log(b / th); j.x.v += 30 * x - 13 * y; j.y.v += 30 * y - 13 * x } tw = a; th = b; go() }};
    return growing = g;
  }
  /* The portfolio in a small window over the page, so the coin stays in sight. Closes with the cross, Escape or a click outside. */
  let folioWin = null;
  function folio() {
    if (folioWin) return; const {el, close} = Cards.overlay(LP, `<div class="dlg fol"><button type="button" class="ib" title="Close" aria-label="Close the portfolio">${ICON.x}</button><iframe title="Portfolio"></iframe></div>`, 'Portfolio', () => { clearTimeout(late); folioWin = null }), f = el.querySelector('iframe');
    // a site that won't show a window inside it gets a small browser window instead
    const late = setTimeout(() => { close(); ask('portfolio', {mode: UI.mode}).catch(() => {}) }, 2500);
    el.classList.add('light'); el.querySelector('button').onclick = close; f.src = chrome.runtime.getURL('portfolio.html') + `?window#${UI.mode}`; folioWin = {close, ready: () => { clearTimeout(late); f.classList.add('on'); f.focus() }};
  }
  function label() { root.querySelectorAll('.rz').forEach(b => { b.title = 'Drag to resize, or pull an edge. Double-click to reset'; b.setAttribute('aria-label', 'Resize with the arrow keys') }) }
  root.addEventListener('pointerdown', e => { if (UI.feel && e.target.closest('button:not(:disabled)')) TD.tap() }, true);
  root.addEventListener('pointerdown', e => {
    const h = e.target.closest('[data-rz]'), z = h && SIZE[h.dataset.rz]; if (!z || e.button) return; e.preventDefault(); e.stopPropagation(); h.focus?.({preventScroll: true}); h.setPointerCapture(e.pointerId);
    const c = h.dataset.c || 'se', sx = c.includes('w') ? -1 : c.includes('e') ? 1 : 0, sy = c.includes('n') ? -1 : c.includes('s') ? 1 : 0, g = grow(z, sx < 0 ? 1 : sx ? 0 : .5, sy < 0 ? 1 : sy ? 0 : .5), {w0, h0, j} = g; let goal = [w0, h0];
    const soft = v => .24 * Math.tanh(v / .24), ln = (a, b) => Math.log(Math.max(.2, a / b));
    const go = m => {
      const dx = (m.clientX - e.clientX) * sx, dy = (m.clientY - e.clientY) * sy, both = sx && sy, hw = w0 + dx, hh = h0 + dy;
      if (both) { const f = g.whole(1 + (z.el === BAR ? dx / w0 : (dx * w0 + dy * h0) / (w0 * w0 + h0 * h0))); goal = [w0 * f, h0 * f] } else goal = g.room(hw, hh);
      if (!j) return g.to(...goal);
      // the pulled side stays with the hand: part of the pull is stretch, and the card itself catches up when it is let go
      const [w, h] = goal, lx = soft(.3 * ln(w, w0)), ly = soft(.3 * ln(h, h0)), thin = both ? 0 : .4;
      j.x.g = Math.exp(lx + (z.el === BAR && !dx ? 0 : soft(ln(hw, w))) - thin * ly); j.y.g = Math.exp(ly + (z.el === BAR ? 0 : soft(ln(hh, h))) - thin * lx); g.to(w * Math.exp(-lx), h * Math.exp(-ly));
    };
    const end = () => { for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) h.removeEventListener(n, f); if (growing === g) { if (j) j.x.g = j.y.g = 1; g.to(...goal); g.end() } }; for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) h.addEventListener(n, f);
  });
  const nudge = (z, f) => { const g = grow(z, 0, 0), k = g.whole(f); g.to(g.w0 * k, g.h0 * k); g.end() };
  root.addEventListener('dblclick', e => { const z = SIZE[e.target.closest('[data-rz]')?.dataset.rz]; if (z) { const g = grow(z, 0, 0), b = z.base(); g.to(b.w, b.h); g.end() } });
  root.addEventListener('keydown', e => { const z = SIZE[e.target.closest?.('.rz')?.dataset.rz], d = {ArrowRight: .1, ArrowUp: .1, ArrowLeft: -.1, ArrowDown: -.1}[e.key]; if (z && d) { e.preventDefault(); nudge(z, 1 + d / z.get().k) } });
  // two fingers pinched on the trackpad, or Ctrl and the wheel, size the card under the mouse
  let pinch = null;
  root.addEventListener('wheel', e => {
    const z = e.ctrlKey && Object.values(SIZE).find(z => z.el.contains(e.target)); if (!z) return; e.preventDefault();
    if (!pinch || pinch.z !== z || growing !== pinch.g) { clearTimeout(pinch?.t); pinch = {z, g: grow(z, .5, .5), f: 1} } const p = pinch; p.f = p.g.whole(p.f * Math.exp(-Math.max(-40, Math.min(40, e.deltaY)) * .01)); p.g.to(p.g.w0 * p.f, p.g.h0 * p.f);
    clearTimeout(p.t); p.t = setTimeout(() => { p.g.end(); if (pinch === p) pinch = null }, 160);
  }, {passive: false});
  function drag(el, grip, move, done) {
    el.addEventListener('pointerdown', e => {
      const h = e.target.closest(grip); if (!h || e.target.closest('[data-rz]') || e.button) return; const onButton = e.target.closest('button,select'); if (!onButton) e.preventDefault();
      TD.still(el); const r = {left: el._at.x, top: el._at.y}, dx = e.clientX - r.left, dy = e.clientY - r.top; let moved = false, j = null, px = e.clientX, py = e.clientY;
      // a press on a button is a click until the pointer travels a few pixels, then it moves the card instead
      const go = m => { if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return; if (!moved) { moved = true; h.setPointerCapture(e.pointerId); growing?.stop(); hold(el); const b = el.getBoundingClientRect(); j = jelly(el, dx / b.width, dy / b.height) } move({x: m.clientX - dx, y: m.clientY - dy}); if (j) { j.s.v -= (m.clientX - px) * .026; j.y.v -= (m.clientY - py) * .02 } px = m.clientX; py = m.clientY };
      const end = () => {
        for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) removeEventListener(n, f, true); if (!moved) return; letGo();
        const stop = c => { c.stopPropagation(); c.preventDefault() }; root.addEventListener('click', stop, {capture: true, once: true}); setTimeout(() => root.removeEventListener('click', stop, true), 50);
        done({...el._at}); saveUI();
      };
      for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) addEventListener(n, f, true);
    });
  }
  drag(P, '.hd', at => { UI.pos[SITE] = at; place() }, at => { UI.pos[SITE] = at }); drag(BAR, '.bar', at => { UI.barPos = at; placeBar() }, at => { UI.barPos = at }); drag(LC, '.lc', at => { UI.livePos = at; placeCard() }, at => { UI.livePos = at });
  addEventListener('resize', () => { VW = innerWidth; VH = innerHeight; placeAll() }); label();
  // whatever was touched last sits on top
  let top = 1; for (const el of [P, BAR, LC]) el.addEventListener('pointerdown', () => { el.style.zIndex = ++top }, true);

  // ------------------------------------------------------------ paper buy from a list of coins
  let hot = null, off, link = null;
  document.addEventListener('mouseover', e => {
    if (e.target === host) return clearTimeout(off);
    const a = UI.quick && e.target.closest?.('a[href]'); if (a && a === link && !Q.hidden) return clearTimeout(off); link = a; const key = a && Sites.find(a.href)?.key;
    if (!key || key === S.key) { clearTimeout(off); off = setTimeout(() => { Q.hidden = true }, 350); return }
    clearTimeout(off); hot = key; const r = a.getBoundingClientRect(), v = S.book ? now_p().buys[0] : 0.1;
    const say = `${ICON.bolt}Paper ${v}`; if (Q._h !== say) { Q._h = say; Q.innerHTML = say; Q._w = 0 } Q.hidden = false; const w = Q._w ||= Q.offsetWidth; Q.style.transform = `translate3d(${Math.round(Math.max(8, Math.min(r.right - w - 6, innerWidth - w - 8)))}px,${Math.round(Math.max(8, Math.min(r.top + 6, innerHeight - 40)))}px,0)`;
  }, {passive: true});
  addEventListener('scroll', () => { if (!Q.hidden) Q.hidden = true }, {capture: true, passive: true});
  Q.addEventListener('click', async e => {
    e.stopPropagation(); if (S.busy) return; const key = hot, v = S.book ? now_p().buys[0] : 0.1; Q.textContent = 'Buying…'; Q._h = '';
    try { const t = await ask('resolve', {key, seen: await seen(0)}); if (!t) throw new Error('No live price for this coin yet.'); await act('buy', {mint: t.mint, sol: v}) }
    catch (x) { toast(x.message, 'bad') } finally { Q.hidden = true }
  });

  // ------------------------------------------------------------ start
  chrome.storage.onChanged.addListener((c, area) => { const n = area === 'local' && c.ui?.newValue; if (!n || saving) return; if (document.hasFocus()) { for (const k of ['unit', 'cur', 'fx']) if (n[k]) UI[k] = n[k]; coinage(); return paint() } const m = UI.mode, th = UI.theme; Object.assign(UI, n); coinage(); if (th !== UI.theme) dress(); if (m !== UI.mode) { S.book = S.raw = null; S.seen = null; live() } paint() });
  chrome.storage.local.get('ui').then(d => {
    Object.assign(UI, d.ui || {}); if (d.ui && !d.ui.laser) { UI.sound = true; UI.tone = 'laser'; saveUI() } TD.fees = UI.fees; Cards.tidy(UI); dress(); rates(); setInterval(rates, 36e5); document.documentElement.append(host); paint(); watch(); live(); setInterval(watch, 300); globalThis.navigation?.addEventListener('currententrychange', () => setTimeout(watch)); setInterval(live, 1500); setInterval(follow, 400); document.addEventListener('visibilitychange', () => { if (!document.hidden) live() });
  });
})();
