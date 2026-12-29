/* The PnL card, the window for sharing it, and the PnL calendar. Used by the on-page panel and by the portfolio page. */
(() => {
  const {esc, ask, amt, ICON, SOLM, LOGO, BRAND, TAG} = TD, W = 1200, H = 808, FONT = '"Larp Geist", Geist, system-ui, sans-serif';
  const LOOK = {bg: '1', name: '', text: '#fcfcfc', up: '#2fe3ac', down: '#ec397a', ink: '#0b0c0f', bold: true, box: true};
  const art = new Map();
  async function bitmap(k) {
    if (!art.has(k)) art.set(k, (async () => {
      if (k !== 'mine') { const b = atob(await ask('asset', {name: k})); return createImageBitmap(new Blob([Uint8Array.from(b, c => c.charCodeAt(0))], {type: 'image/webp'})) }
      const u = (await chrome.storage.local.get('card_bg')).card_bg; if (!u) return null;
      return createImageBitmap(new Blob([Uint8Array.from(atob(u.split(',')[1]), c => c.charCodeAt(0))], {type: 'image/jpeg'}));
    })().catch(() => { art.delete(k); return null }));
    return art.get(k);
  }
  function solMark(x, X, Y, h, color) {
    const w = h * 1.23, g = x.createLinearGradient(X, Y + h, X + w, Y); g.addColorStop(0, '#9945ff'); g.addColorStop(1, '#19fb9b'); x.fillStyle = color || g; const s = h * .23, t = h / 3.25;
    for (const [i, f] of [[0, 1], [1, -1], [2, 1]]) { const y = Y + i * t * 1.125, a = f > 0 ? s : 0, b = f > 0 ? 0 : s; x.beginPath(); x.moveTo(X + a, y); x.lineTo(X + w - (f > 0 ? 0 : s), y); x.lineTo(X + w - (f > 0 ? s : 0), y + t * .75); x.lineTo(X + b, y + t * .75); x.fill() }
    return w;
  }
  /** card: {title, note, pnl, rows: [[label, SOL amount | {text}, colour]]}. Amounts are paper SOL. */
  async function draw(cv, card, {unit, rate, look, tag = TAG}) {
    const l = {...LOOK, ...look}, bg = await bitmap(l.bg) || await bitmap('1'); await document.fonts.load('500 40px ' + FONT).catch(() => {});
    if (cv.width !== W) { cv.width = W; cv.height = H } const x = cv.getContext('2d'); x.fillStyle = '#05060b'; x.fillRect(0, 0, W, H); if (bg) x.drawImage(bg, 0, 0, W, H);
    const wt = l.bold ? 700 : 500, usd = unit === 'usd' && rate, f = (w, s) => { x.font = `${w} ${s}px ${FONT}` }, val = (v, plus) => usd ? TD.bucks(v * rate, plus) : amt(v, plus);
    x.textBaseline = 'alphabetic'; x.fillStyle = l.text;
    // our mark, and the name with "Paper" beside it, so a card can never pass for a real trade
    x.save(); x.translate(92, 88); x.rotate(Math.PI / 4); x.fillStyle = l.text; x.beginPath(); x.moveTo(0, -46); x.lineTo(10, -34); x.lineTo(10, 10); x.lineTo(-10, 10); x.lineTo(-10, -34); x.fill(); x.fillRect(-24, 14, 48, 10); x.fillRect(-5.5, 27, 11, 17); x.restore();
    f(500, 38); const tw = x.measureText(tag).width; x.fillStyle = l.text; x.fillText(tag, W - 54 - tw, 108); f(500, 58); const nw = x.measureText(BRAND.toUpperCase()).width; x.fillText(BRAND.toUpperCase(), W - 62 - tw - nw, 108);
    f(500, 58); x.fillText(card.title, 62, 226, 600); if (card.note) { f(500, 30); x.fillText(card.note, 90 + Math.min(600, (f(500, 58), x.measureText(card.title).width)), 224) }
    const good = card.pnl >= 0, c = good ? l.up : l.down, big = val(card.pnl, true); f(wt, 84); const mk = usd ? 0 : 88, bw = Math.max(555, x.measureText(big).width + mk + 56);
    if (l.box) { x.fillStyle = c; x.fillRect(60, 254, bw, 114) } x.fillStyle = l.box ? l.ink : c; if (!usd) solMark(x, 86, 284, 54, x.fillStyle); x.fillText(big, 86 + mk, 341);
    card.rows.forEach(([label, v, col], i) => {
      const y = 456 + i * 59, color = col === 'pnl' ? c : col === 'up' ? l.up : col === 'down' ? l.down : l.text; f(500, 38); x.fillStyle = col === 'pnl' ? c : l.text; x.fillText(label, 86, y);
      if (Array.isArray(v)) { let X = 446; for (const [t, k] of v) { x.fillStyle = k === 'up' ? l.up : k === 'down' ? l.down : l.text; x.fillText(t, X, y); X += x.measureText(t).width } return }
      if (typeof v === 'string') { x.fillStyle = color; x.fillText(v, 446, y); return }
      const m = usd ? 0 : solMark(x, 446, y - 27, 27) + 10; x.fillStyle = color; x.fillText(val(v, !!col), 446 + m, y);
    });
    if (l.name) { x.fillStyle = '#526fff'; x.fillRect(58, 636, 68, 68); x.fillStyle = '#fff'; f(700, 42); x.textAlign = 'center'; x.fillText(l.name[0].toUpperCase(), 92, 685); x.textAlign = 'left'; x.fillStyle = l.text; f(500, 56); x.fillText('@' + l.name, 148, 690, 520) }
    f(500, 27); x.fillStyle = l.text; x.globalAlpha = .8; x.fillText('Paper trade, play money', 58, 748); x.globalAlpha = 1;
  }

  // ------------------------------------------------------------ ready-made cards
  const pctText = v => v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : '') + (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) + '%';
  const position = p => ({title: p.symbol, pnl: p.pnl ?? 0, rows: [['PNL', pctText(TD.pnlPct(p)), 'pnl'], ['Bought', p.bought], p.closed ? ['Sold', p.sold] : ['Position', (p.value ?? 0) + (p.sold || 0)]]});
  const SPAN = {'1D': 86400, '7D': 7 * 86400, '30D': 30 * 86400, MAX: Infinity};
  function totals(trades, from = 0, to = Infinity) {
    const r = {pnl: 0, cost: 0, bought: 0, sold: 0, buys: 0, sells: 0, best: null, worst: null};
    for (const t of trades) { if (t.ts < from || t.ts >= to) continue; if (t.side === 'buy') { r.buys++; r.bought += t.sol } else { r.sells++; r.sold += t.sol; r.pnl += t.pnl; r.cost += t.cost; r.best = Math.max(r.best ?? -Infinity, t.pnl); r.worst = Math.min(r.worst ?? Infinity, t.pnl) } }
    return r;
  }
  const period = (trades, k) => { const r = totals(trades, TD.now() - SPAN[k]); return {title: (k === 'MAX' ? 'All time' : k) + ' Realized', pnl: r.pnl, rows: [['PNL', pctText(r.cost ? r.pnl / r.cost * 100 : 0), 'pnl'], ['Total Bought', r.bought], ['Total Sold', r.sold]]} };
  const start = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime() / 1000 }, next = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime() / 1000 };
  const dayCard = (trades, day, pnl) => { const r = totals(trades, start(day), next(day)); return {title: new Date(start(day) * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}), pnl, rows: [['Transactions', [[String(r.buys), 'up'], [' / ', ''], [String(r.sells), 'down']]], ['Best', r.best ?? '–', r.best == null ? '' : r.best >= 0 ? 'up' : 'down'], ['Worst', r.worst ?? '–', r.worst == null ? '' : r.worst >= 0 ? 'up' : 'down']]} };

  // ------------------------------------------------------------ windows
  /** A window over the page. Closes with Escape, the cross or a click outside. */
  function overlay(root, html, label) {
    const el = document.createElement('div'); el.className = 'ov'; el.innerHTML = html; el.firstElementChild.setAttribute('role', 'dialog'); el.firstElementChild.setAttribute('aria-label', label); const was = root.getRootNode().activeElement; root.append(el);
    const close = () => { el.remove(); removeEventListener('keydown', key, true); was?.focus?.({preventScroll: true}) }, key = e => { if (e.key === 'Escape' && el === [...root.querySelectorAll('.ov')].at(-1)) { e.stopPropagation(); close() } };
    addEventListener('keydown', key, true); el.addEventListener('pointerdown', e => { if (e.target === el) close() }); el.querySelector('button')?.focus({preventScroll: true}); return {el, close};
  }
  /** ctx: {root, ui, saveUI, toast, rate(), trades()} */
  async function share(ctx, make, {periods} = {}) {
    const {ui} = ctx; let k = '1D', bgUp = 0; ui.card = {...LOOK, ...ui.card};
    const {el} = overlay(ctx.root, `<div class="dlg sh"><canvas class="main" width="${W}" height="${H}"></canvas><div class="bgs"></div><div class="cus" hidden><label>Name on card<input data-k="name" maxlength="18" placeholder="none" value="${esc(ui.card.name)}"></label>${[['text', 'Text'], ['up', 'Profit'], ['down', 'Loss'], ['ink', 'Number']].map(([f, l]) => `<label>${l}<input type="color" data-k="${f}" value="${esc(ui.card[f])}"></label>`).join('')}<label class="c"><input type="checkbox" data-k="bold">Bold number</label><label class="c"><input type="checkbox" data-k="box">Colour block</label><button type="button" class="btn" data-a="plain">Start over</button></div>
      <div class="bar"><button type="button" class="btn" data-a="unit"></button>${periods ? Object.keys(SPAN).map(p => `<button type="button" class="btn" data-p="${p}">${p}</button>`).join('') : ''}<button type="button" class="btn" data-a="cus">${ICON.brush}Customize</button><span class="sp"></span><button type="button" class="btn" data-a="save">${ICON.down}Download</button><button type="button" class="btn" data-a="copy">${ICON.copy}Copy</button></div><input type="file" accept="image/*" hidden></div>`, 'Share PnL');
    const cv = el.querySelector('canvas.main'), file = el.querySelector('[type=file]');
    const paint = async () => {
      el.querySelector('[data-a=unit]').innerHTML = ICON.swap + (ui.unit === 'usd' ? 'USD' : 'SOL'); el.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('on', b.dataset.p === k)); el.querySelectorAll('[data-bg]').forEach(b => b.classList.toggle('on', b.dataset.bg === ui.card.bg));
      for (const i of el.querySelectorAll('[data-k]')) if (i.type === 'checkbox') i.checked = ui.card[i.dataset.k]; else if (i !== el.getRootNode().activeElement) i.value = ui.card[i.dataset.k];
      await draw(cv, make(k), {unit: ui.unit, rate: ctx.rate(), look: ui.card, tag: ctx.tag()});
    };
    const thumbs = async () => {
      const n = ++bgUp, keys = ['1', '2', '3', 'mine'], bits = await Promise.all(keys.map(bitmap)); if (n !== bgUp) return; const box = el.querySelector('.bgs');
      box.innerHTML = keys.filter((x, i) => bits[i]).map(x => `<button type="button" data-bg="${x}" aria-label="Background ${x === 'mine' ? 'from your picture' : x}"><canvas width="208" height="140"></canvas></button>`).join('') + `<button type="button" class="upl" data-a="upload">${ICON.up}Upload image</button>`;
      box.querySelectorAll('[data-bg]').forEach(b => b.firstChild.getContext('2d').drawImage(bits[keys.indexOf(b.dataset.bg)], 0, 0, 208, 140)); paint();
    };
    const blob = () => new Promise(r => cv.toBlob(r, 'image/png')), change = () => { ctx.saveUI(); paint() };
    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
      if (b.dataset.bg) { ui.card.bg = b.dataset.bg; change() } else if (b.dataset.p) { k = b.dataset.p; paint() } else if (a === 'unit') { ui.unit = ui.unit === 'usd' ? 'sol' : 'usd'; change() } else if (a === 'cus') { const c = el.querySelector('.cus'); c.hidden = !c.hidden; b.classList.toggle('on', !c.hidden) }
      else if (a === 'plain') { ui.card = {...LOOK, name: ui.card.name, bg: ui.card.bg}; change() } else if (a === 'upload') file.click();
      else if (a === 'save') { const u = URL.createObjectURL(await blob()), l = document.createElement('a'); l.href = u; l.download = `${BRAND.toLowerCase()}-pnl.png`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) }
      else if (a === 'copy') navigator.clipboard.write([new ClipboardItem({'image/png': blob()})]).then(() => ctx.toast('Card copied', 'good'), () => ctx.toast("Couldn't copy here. Download it instead.", 'bad'));
    });
    el.addEventListener('input', e => { const i = e.target, f = i.dataset?.k; if (!f) return; ui.card[f] = i.type === 'checkbox' ? i.checked : f === 'name' ? i.value.replace(/^@+/, '').trim() : i.value; change() });
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      try {
        const b = await createImageBitmap(f), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), s = Math.max(W / b.width, H / b.height); x.drawImage(b, (W - b.width * s) / 2, (H - b.height * s) / 2, b.width * s, b.height * s);
        const g = x.createLinearGradient(0, 0, W * .7, 0); g.addColorStop(0, 'rgba(4,5,10,.72)'); g.addColorStop(1, 'rgba(4,5,10,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H);      // keeps the numbers readable
        await chrome.storage.local.set({card_bg: c.toDataURL('image/jpeg', .86)}); art.delete('mine'); ui.card.bg = 'mine'; ctx.saveUI(); thumbs();
      } catch { ctx.toast("That picture couldn't be opened.", 'bad') }
    });
    await paint(); thumbs();
  }

  function calendar(ctx, book) {
    const {ui} = ctx, today = TD.dayOf(TD.now()); let ym = today.slice(0, 7);
    const {el, close} = overlay(ctx.root, '<div class="dlg cal"></div>', 'PnL calendar'), box = el.firstElementChild, days = () => Object.keys(book().daily).filter(d => d.startsWith(ym) && Math.abs(book().daily[d]) > 1e-12);
    function paint() {
      const [Y, M] = ym.split('-').map(Number), n = new Date(Y, M, 0).getDate(), lead = (new Date(Y, M - 1, 1).getDay() + 6) % 7, daily = book().daily, m = v => TD.money(v, ui.unit, ctx.rate(), true), abs = v => TD.money(Math.abs(v), ui.unit, ctx.rate());
      const list = days(), win = list.filter(d => daily[d] > 0), loss = list.filter(d => daily[d] < 0), sum = a => a.reduce((s, d) => s + daily[d], 0), W1 = sum(win), L1 = -sum(loss), top = Math.max(1e-9, ...list.map(d => Math.abs(daily[d])));
      let cells = '<i></i>'.repeat(lead), run = 0, best = 0;
      for (let d = 1; d <= n; d++) {
        const k = `${ym}-${String(d).padStart(2, '0')}`, v = daily[k] || 0, on = Math.abs(v) > 1e-12, r = totals(ctx.trades(), start(k), next(k)); run = v > 0 ? run + 1 : 0; best = Math.max(best, run); const a = .1 + .3 * Math.sqrt(Math.abs(v) / top);
        cells += `<button type="button" data-d="${k}" data-v="${v > 0 ? a : v < 0 ? -a : 0}" class="${v > 0 ? 'up' : v < 0 ? 'down' : ''} ${k === today ? 'today' : ''}" ${on ? `title="${r.buys} buys, ${r.sells} sells${r.best != null ? `. Best ${TD.sol(r.best, 1)}, worst ${TD.sol(r.worst, 1)} SOL` : ''}"` : 'disabled'}><small>${d}</small>${k > today ? '' : on ? m(v) : TD.money(0, ui.unit, ctx.rate())}</button>`;
      }
      box.innerHTML = `<div class="ch"><h2>PNL Calendar</h2><span class="sp"></span><button type="button" class="ib" data-a="-1" aria-label="Previous month">${ICON.left}</button><span class="m">${new Date(Y, M - 1, 1).toLocaleString('en-US', {month: 'long', year: 'numeric'})}</span><button type="button" class="ib" data-a="1" aria-label="Next month" ${ym >= today.slice(0, 7) ? 'disabled' : ''}>${ICON.right}</button><button type="button" class="chip" data-a="unit">${ICON.swap}${ui.unit === 'usd' ? 'USD' : 'SOL'}</button><button type="button" class="ib up" data-a="share" aria-label="Share this month">${ICON.up}</button><button type="button" class="ib" data-a="x" aria-label="Close">${ICON.x}</button></div>
        <div class="ct"><b class="${TD.cls(W1 - L1)}">${m(W1 - L1)}</b><div class="split"><i data-w="${W1 || L1 ? W1 / (W1 + L1) * 100 : 50}" data-c="up"></i><i data-w="${W1 || L1 ? L1 / (W1 + L1) * 100 : 50}" data-c="down"></i></div><p><span class="up">${win.length} / ${abs(W1)}</span><span class="down">${loss.length} / ${abs(L1)}</span></p></div>
        <div class="dw">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}</div><div class="dg">${cells}</div><div class="cf"><span class="chip">Best Positive Streak in ${new Date(Y, M - 1, 1).toLocaleString('en-US', {month: 'short'})}: <b>${best} day${best === 1 ? '' : 's'}</b></span><span class="wm">${LOGO(18)}${BRAND.toUpperCase()}<small>${TAG}</small></span></div>`;
      // colours are set from script because a trading site's rules can block inline styles
      box.querySelectorAll('.split i').forEach(i => { i.style.flex = `${i.dataset.w} 0 0`; i.style.background = `var(--${i.dataset.c})` }); box.querySelectorAll('[data-d]').forEach(b => { const v = +b.dataset.v; if (v) b.style.background = v > 0 ? `rgba(47,227,172,${v})` : `rgba(236,57,122,${-v})` });
    }
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
      if (a === 'x') close(); else if (a === 'unit') { ui.unit = ui.unit === 'usd' ? 'sol' : 'usd'; ctx.saveUI(); paint() } else if (a === '1' || a === '-1') { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + +a, 1); ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; paint(); box.querySelector(`[data-a="${a}"]:not(:disabled)`)?.focus() }
      else if (a === 'share') { const [y, m] = ym.split('-').map(Number), r = totals(ctx.trades(), new Date(y, m - 1, 1) / 1000, new Date(y, m, 1) / 1000), pnl = days().reduce((s, d) => s + book().daily[d], 0); share(ctx, () => ({title: new Date(y, m - 1, 1).toLocaleString('en-US', {month: 'short', year: 'numeric'}), pnl, rows: [['PNL', pctText(r.cost ? r.pnl / r.cost * 100 : 0), 'pnl'], ['Total Bought', r.bought], ['Total Sold', r.sold]]})) }
      else if (b.dataset.d) share(ctx, () => dayCard(ctx.trades(), b.dataset.d, book().daily[b.dataset.d]));
    });
    paint();
  }
  /** Our font, loaded from the extension so it works on any site. */
  async function font() { try { const f = new FontFace('Larp Geist', Uint8Array.from(atob(await ask('asset', {name: 'font'})), c => c.charCodeAt(0)), {weight: '100 900'}); document.fonts.add(await f.load()) } catch {} }
  TD.Cards = {draw, share, calendar, position, period, totals, font, overlay, SPAN};
})();
