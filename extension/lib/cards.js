/* The PnL card, the window for sharing it, and the PnL calendar. Used by the on-page panel and by the portfolio page. */
(() => {
  const {esc, ask, amt, ICON, SOLM, LOGO, BRAND, TAG} = TD, W = 1200, H = 808, FULL = 3840;       // FULL: as wide as a 4K screen
  /** How a card looks: what the person changed, on top of the chosen look's own colours and background. */
  const style = ui => { const {bg, text, up, down, ink} = TD.LOOKS[TD.look(ui.theme)]; return {bg, text, up, down, ink, name: '', bold: true, box: ui.theme === 'classic', ...ui.card} };
  /** Before 0.6 every colour was saved, changed or not. Only real changes are kept, so the card follows the look. */
  function tidy(ui) {
    const old = {text: '#fcfcfc', up: '#2fe3ac', down: '#ec397a', ink: '#0b0c0f', bold: true, box: true}, c = ui.card = {...ui.card}; if (!TD.LOOKS[ui.theme]) { ui.theme = 'armory'; if (c.bg !== 'mine') delete c.bg; for (const k in old) if (c[k] === old[k]) delete c[k] }
  }
  const files = new Map(), art = new Map(), layers = new Map(), scenes = new Map(), fontsReady = new Set();
  /** The picture file for a background, fetched once. */
  function file(k) {
    if (!files.has(k)) files.set(k, (async () => {
      if (k !== 'mine') return new Blob([TD.bytes(await ask('asset', {name: k}))], {type: 'image/webp'});
      const u = (await chrome.storage.local.get('card_bg')).card_bg; return u ? new Blob([TD.bytes(u.split(',')[1])], {type: 'image/jpeg'}) : null;
    })().catch(() => { files.delete(k); return null }));
    return files.get(k);
  }
  /** The same picture, decoded at the size it is shown at. Only the few used last are kept. */
  function bitmap(k, w = W) {
    if (k === 'none') return null; const id = k + ':' + w;
    if (!art.has(id)) { art.set(id, file(w > W && /^\d$/.test(k) ? '4k/' + k : k).then(f => f && createImageBitmap(f, {resizeWidth: w, resizeHeight: Math.round(w * H / W), resizeQuality: 'high'})).catch(() => { art.delete(id); return null })); if (w > 300 && art.size > 24) art.delete([...art.keys()].find(x => !x.endsWith(':208'))) }
    return art.get(id);
  }
  const forget = k => { files.delete(k); for (const m of [art, layers, scenes]) for (const id of [...m.keys()]) if (id.includes(k)) m.delete(id) };
  /** The biggest pictures take a lot of memory, so only the newest two are kept. */
  const big = () => { const l = [...layers.keys()].filter(id => +id.split(',')[2] > 1600); while (l.length > 1) layers.delete(l.shift()) };
  function solMark(x, X, Y, h, color) {
    const w = h * 1.23, g = x.createLinearGradient(X, Y + h, X + w, Y); g.addColorStop(0, '#9945ff'); g.addColorStop(1, '#19fb9b'); x.fillStyle = color || g; const s = h * .23, t = h / 3.25;
    for (const [i, f] of [[0, 1], [1, -1], [2, 1]]) { const y = Y + i * t * 1.125, a = f > 0 ? s : 0, b = f > 0 ? 0 : s; x.beginPath(); x.moveTo(X + a, y); x.lineTo(X + w - (f > 0 ? 0 : s), y); x.lineTo(X + w - (f > 0 ? s : 0), y + t * .75); x.lineTo(X + b, y + t * .75); x.fill() }
    return w;
  }
  const sword = (x, X, Y, k, color) => { x.save(); x.translate(X, Y); x.scale(k, k); x.rotate(Math.PI / 4); x.fillStyle = color; x.beginPath(); x.moveTo(0, -46); x.lineTo(10, -34); x.lineTo(10, 10); x.lineTo(-10, 10); x.lineTo(-10, -34); x.fill(); x.fillRect(-24, 14, 48, 10); x.fillRect(-5.5, 27, 11, 17); x.restore() };
  /** Shadows ignore a canvas's scale, so a glow is given in card units and made as big as the picture. */
  const glow = (x, color, blur, y = 0) => { const m = x.getTransform(), k = Math.hypot(m.a, m.b); x.shadowColor = color; x.shadowBlur = blur * k; x.shadowOffsetY = y * k };
  /** The card with no picture: just the look's own shapes. */
  function plain(x, theme) {
    x.fillStyle = TD.LOOKS[theme].page; x.fillRect(0, 0, W, H); let g;
    if (theme === 'armory') { x.fillStyle = '#39421f'; x.beginPath(); x.moveTo(790, 0); x.lineTo(W, 0); x.lineTo(W, H); x.lineTo(574, H); x.fill(); x.save(); x.clip(); sword(x, 905, 430, 5.4, '#4b572a'); x.restore() }
    else if (theme === 'glass') { g = x.createRadialGradient(W, 0, 0, W, 0, 1250); g.addColorStop(0, '#1f8f74'); g.addColorStop(.38, '#17514b'); g.addColorStop(.8, '#152a2f'); x.fillStyle = g; x.fillRect(0, 0, W, H) }
    else if (theme === 'liquid') {
      // soft light behind, and clear glass standing in front of it
      const blob = (X, Y, r, col) => { const g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, col + 'ff'); g.addColorStop(.45, col + '90'); g.addColorStop(1, col + '00'); x.fillStyle = g; x.fillRect(-W, -H, 3 * W, 3 * H) };
      const scene = () => { x.fillStyle = '#0a1226'; x.fillRect(-W, -H, 3 * W, 3 * H); blob(1120, 90, 620, '#3d7bff'); blob(700, 760, 560, '#7a3cf0'); blob(1180, 720, 480, '#ff5fa2'); blob(820, 210, 360, '#22c9c0'); blob(80, 60, 520, '#16306e') }; scene();
      for (const [X, Y, w, h, r, a] of [[862, 168, 470, 470, 235, .0], [640, 470, 380, 250, 84, -.38], [1000, 560, 260, 180, 90, .3]]) {
        const box = () => { x.beginPath(); x.roundRect(-w / 2, -h / 2, w, h, r) }, cx = X + w / 2 - 80, cy = Y + h / 2 - 20; x.save(); x.translate(cx, cy); x.rotate(a); x.save(); glow(x, '#0009', 60, 26); box(); x.fillStyle = '#0a1226'; x.fill(); x.restore();
        // the light behind, seen larger and turned over, as through a thick lens
        x.save(); box(); x.clip(); x.rotate(-a); x.scale(-.62, -.62); x.translate(-cx, -cy); scene(); x.restore(); x.save(); box(); x.clip();
        let g = x.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2); g.addColorStop(0, '#ffffff70'); g.addColorStop(.32, '#ffffff14'); g.addColorStop(.68, '#ffffff00'); g.addColorStop(1, '#ffffff42'); x.fillStyle = g; x.fillRect(-w / 2, -h / 2, w, h);
        for (const [lw, al] of [[46, .05], [28, .08], [14, .13], [5, .5]]) { x.lineWidth = lw; x.strokeStyle = `rgba(255,255,255,${al})`; box(); x.stroke() } x.restore(); x.restore();
      }
      g = x.createLinearGradient(0, 0, W * .8, 0); g.addColorStop(0, '#060b18e0'); g.addColorStop(.55, '#060b189c'); g.addColorStop(1, '#060b1800'); x.fillStyle = g; x.fillRect(0, 0, W, H); g = x.createLinearGradient(0, 560, 0, H); g.addColorStop(0, '#060b1800'); g.addColorStop(1, '#060b18d0'); x.fillStyle = g; x.fillRect(0, 560, W, H - 560);
    }
    else if (theme === 'neon') {
      // light tubes on a dark wall: a soft wide glow first, then the coloured tube, then its white-hot middle
      for (const [X, Y, r, col] of [[930, 330, 620, '#5b1fd6'], [1180, 760, 460, '#c400c9'], [640, 800, 420, '#0060d8']]) { g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, col + '8c'); g.addColorStop(1, col + '00'); x.fillStyle = g; x.fillRect(0, 0, W, H) }
      const tube = (trace, a, b, [x0, y0, x1, y1], w = 9) => { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); x.lineJoin = x.lineCap = 'round'; for (const [lw, blur, color, al] of [[w * 2.4, 60, g, .22], [w, 26, g, 1], [w * .32, 6, '#ffffff', .85]]) { x.save(); x.globalAlpha = al; glow(x, blur > 10 ? a : '#fff', blur); x.lineWidth = lw; x.strokeStyle = color; x.beginPath(); trace(); x.stroke(); x.restore() } };
      tube(() => x.arc(942, 372, 248, -.35, 4.05), '#00f0ff', '#8a2cff', [700, 560, 1150, 180]); tube(() => x.arc(942, 372, 248, 4.3, 5.68), '#ff00e5', '#ff4d8d', [800, 110, 1160, 260]);
      x.save(); x.translate(942, 372); x.rotate(Math.PI / 4); tube(() => { x.moveTo(0, -214); x.lineTo(40, -158); x.lineTo(40, 52); x.lineTo(-40, 52); x.lineTo(-40, -158); x.closePath(); x.moveTo(0, -150); x.lineTo(0, 24) }, '#1dffa0', '#12b8ff', [0, -214, 0, 60], 8); tube(() => { x.moveTo(-104, 84); x.lineTo(104, 84); x.moveTo(0, 118); x.lineTo(0, 190) }, '#ff00e5', '#8a2cff', [-104, 84, 104, 190], 11); x.restore();
      g = x.createLinearGradient(0, 560, 0, H); g.addColorStop(0, '#0b0b1c00'); g.addColorStop(1, '#0b0b1ccc'); x.fillStyle = g; x.fillRect(0, 560, W, H - 560);
    }
    else if (theme === 'midnight') { g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0c0f18'); g.addColorStop(1, '#1c2650'); x.fillStyle = g; x.fillRect(0, 0, W, H); sword(x, 930, 430, 5.4, '#25305e') }
  }
  const RANKS = [[1000, 'Mythic'], [300, 'Legendary'], [100, 'Epic'], [25, 'Rare'], [0, 'Common'], [-Infinity, 'Fallen']];
  /** card: {title, pnl, pct, rows: [[label, SOL amount | text, colour]]}. Amounts are paper SOL. */
  async function draw(cv, card, {unit, rate, look, theme, tag = TAG, size = W, wide = 1, tall = 1}) {
    // wide and tall pull the card out of its usual shape: words keep their size and place along the edges, the picture fills what there is
    theme = TD.look(theme); const T = TD.LOOKS[theme], FONT = T.font, l = style({theme, card: look}), CW = W * wide, CH = H * tall, px = size / W, pw = Math.round(CW * px), h = Math.round(CH * px), id = [theme, l.bg, size, wide, tall].join(), fill = Math.max(wide, tall);
    if (!fontsReady.has(FONT)) { await Promise.all([500, 700].map(w => document.fonts.load(`${w} 40px ${FONT}`))).catch(() => {}); if (document.fonts.check('500 40px ' + FONT)) fontsReady.add(FONT) }
    // everything that stays the same between two prices is drawn once and reused
    let layer = layers.get(id);
    if (!layer) {
      const sharp = Math.min(FULL, size * Math.ceil(fill * 2) / 2), key = [theme, l.bg, sharp].join(); let scene = scenes.get(key);
      // the picture itself is drawn once, and laid in again for each new shape
      if (!scene) { const bg = l.bg === 'none' ? null : await bitmap(l.bg, sharp) || await bitmap(T.bg, sharp), s = new OffscreenCanvas(sharp, Math.round(sharp * H / W)), z = s.getContext('2d'); z.scale(sharp / W, sharp / W); plain(z, theme); if (bg) z.drawImage(bg, 0, 0, W, H); scene = {bg: !!bg, cv: s}; art.delete(sharp > 1600 && l.bg + ':' + sharp); if (scenes.size > 2) scenes.delete(scenes.keys().next().value); scenes.set(key, scene) }
      const bg = scene.bg; layer = {bg, cv: new OffscreenCanvas(pw, h)}; const y = layer.cv.getContext('2d'); y.scale(px, px); y.drawImage(scene.cv, CW - W * fill, (CH - H * fill) / 2, W * fill, H * fill); y.globalAlpha = bg ? 1 : Math.min(1, (fill - 1) * 3); shade(y, theme, CW, CH)
      if (size > 1600) { big() } if (layers.size > 3) layers.delete(layers.keys().next().value); layers.set(id, layer);
    }
    if (cv.width !== pw || cv.height !== h) { cv.width = pw; cv.height = h } const x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.drawImage(layer.cv, 0, 0); x.scale(px, px); x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    const usd = unit === 'usd' && rate, f = (w, s) => { x.font = `${w} ${s}px ${FONT}` }, val = (v, plus) => usd ? TD.bucks(v * rate, plus) : amt(v, plus); (theme === 'classic' ? classic : modern)(x, card, {l, usd, rate, tag, f, val, bg: layer.bg, round: theme === 'liquid' || theme === 'neon', lit: theme === 'neon' && T, W: CW, H: CH, drop: Math.round((CH - H) * .45)});
  }
  /** Darkens a picture where the words go. */
  function shade(x, theme, W, H) {
    const run = (x0, y0, x1, y1, stops, box) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach(([at, a]) => g.addColorStop(at, `rgba(0,0,0,${a})`)); x.fillStyle = g; x.fillRect(...box) };
    if (theme === 'classic') run(0, 0, 0, 170, [[0, .72], [1, 0]], [0, 0, W, 170]); else { run(0, 0, W * .72, 0, [[0, .66], [1, 0]], [0, 0, W, H]); run(0, H - 218, 0, H, [[0, 0], [1, .8]], [0, H - 218, W, 218]) }
  }
  function modern(x, card, {l, usd, rate, tag, f, val, bg, round, lit, W, H, drop}) {
    const slab = (X, Y, w, h) => { x.beginPath(); x.roundRect(X, Y, w, h, round ? Math.min(h / 2, 44) : 0); x.fill() };
    const good = card.pnl >= 0, c = good ? l.up : l.down, dim = a => { x.globalAlpha = a }, L = 64, main = card.pct == null ? val(card.pnl, true) : pctText(card.pct);
    sword(x, 84, 84, .62, l.up); x.fillStyle = l.text; f(700, 42); x.fillText(BRAND, 124, 99);
    if (card.pct != null) { const r = RANKS.find(r => card.pct >= r[0])[1]; f(700, 34); const w = x.measureText(r).width + 48; x.fillStyle = c; slab(W - L - w, 56, w, 58); x.fillStyle = l.ink; x.fillText(r, W - L - w + 24, 97) }
    x.fillStyle = l.text; f(500, 50); x.fillText(card.title, L, 236 + drop, 620 + W - 1200);
    let size = 158; const wt = l.bold ? 700 : 500; do f(wt, size); while (x.measureText(main).width > (lit ? 612 : l.box ? 640 : 690) && (size -= 4) > 40); const mk = card.pct == null && !usd ? size * .8 : 0;
    if (l.box) { x.fillStyle = c; slab(L, 268 + drop, x.measureText(main).width + mk + 56, 156) } x.fillStyle = l.box ? l.ink : c; const X = l.box ? L + 28 : L - 4; if (lit && !l.box) { glow(x, c, 34); const side = good ? 'up' : 'down'; if (l[side] === lit[side]) { const g = x.createLinearGradient(X, 0, X + mk + x.measureText(main).width, 0); g.addColorStop(0, c); g.addColorStop(1, lit[side + '2']); x.fillStyle = g } } if (mk) solMark(x, X, 346 + drop - size * .28, size * .56, x.fillStyle); x.fillText(main, X + mk, 346 + drop + size * .36); x.shadowBlur = 0;
    if (card.pct != null) { f(700, 52); let q = L; if (!usd) q += solMark(x, L, 455 + drop, 38) + 16; const t = val(card.pnl, true); x.fillStyle = l.text; x.fillText(t, q, 493 + drop); q += x.measureText(t).width + 24; if (rate) { f(500, 38); dim(.72); x.fillText(usd ? amt(card.pnl, true) + ' SOL' : TD.bucks(card.pnl * rate, true), q, 493 + drop); dim(1) } }
    if (l.name) { x.fillStyle = l.text; f(600, 40); x.fillText('@' + l.name, L, 576 + drop, 520) }
    let X0 = L; for (const [label, v, col] of card.rows.filter(r => r[2] !== 'pnl')) {
      const color = k => k === 'up' ? l.up : k === 'down' ? l.down : l.text; x.fillStyle = l.text; f(500, 28); dim(.72); x.fillText(label, X0, H - 118); dim(1); let w = x.measureText(label).width, q = X0; f(600, 38);
      if (Array.isArray(v)) for (const [t, k] of v) { x.fillStyle = color(k); x.fillText(t, q, H - 70); q += x.measureText(t).width }
      else { if (typeof v === 'number' && !usd) q += solMark(x, X0, H - 97, 27) + 10; const t = typeof v === 'number' ? val(v, !!col) : v; x.fillStyle = color(col); x.fillText(t, q, H - 70); q += x.measureText(t).width }
      X0 = Math.max(X0 + w, q) + 46;
    }
    // "Paper" is always on the card, so it can never pass for a real trade
    x.fillStyle = l.text; f(600, 32); const t = tag.replace(TAG, TAG + ' trade'); if (bg) glow(x, '#000', 14); x.fillText(t, W - L - x.measureText(t).width, H - 70); x.shadowBlur = 0;
  }
  function classic(x, card, {l, usd, tag, f, val, bg, W, H, drop}) {
    const wt = l.bold ? 700 : 500; x.fillStyle = l.text;
    // our mark, and the name with "Paper" beside it, so a card can never pass for a real trade
    sword(x, 92, 88, 1, l.text);
    f(500, 38); const tw = x.measureText(tag).width; x.fillStyle = l.text; x.fillText(tag, W - 54 - tw, 108); f(500, 58); const nw = x.measureText(BRAND.toUpperCase()).width; x.fillText(BRAND.toUpperCase(), W - 62 - tw - nw, 108);
    f(500, 58); x.fillText(card.title, 62, 226 + drop, 600); if (card.note) { f(500, 30); x.fillText(card.note, 90 + Math.min(600, (f(500, 58), x.measureText(card.title).width)), 224 + drop) }
    const good = card.pnl >= 0, c = good ? l.up : l.down, big = val(card.pnl, true); f(wt, 84); const mk = usd ? 0 : 88, bw = Math.max(555, x.measureText(big).width + mk + 56);
    if (l.box) { x.fillStyle = c; x.fillRect(60, 254 + drop, bw, 114) } x.fillStyle = l.box ? l.ink : c; if (!usd) solMark(x, 86, 284 + drop, 54, x.fillStyle); x.fillText(big, 86 + mk, 341 + drop);
    card.rows.forEach(([label, v, col], i) => {
      const y = 456 + drop + i * 59, color = col === 'pnl' ? c : col === 'up' ? l.up : col === 'down' ? l.down : l.text; f(500, 38); x.fillStyle = col === 'pnl' ? c : l.text; x.fillText(label, 86, y);
      if (Array.isArray(v)) { let X = 446; for (const [t, k] of v) { x.fillStyle = k === 'up' ? l.up : k === 'down' ? l.down : l.text; x.fillText(t, X, y); X += x.measureText(t).width } return }
      if (typeof v === 'string') { x.fillStyle = color; x.fillText(v, 446, y); return }
      const m = usd ? 0 : solMark(x, 446, y - 27, 27) + 10; x.fillStyle = color; x.fillText(val(v, !!col), 446 + m, y);
    });
    if (l.name) { x.fillStyle = '#526fff'; x.fillRect(58, H - 172, 68, 68); x.fillStyle = '#fff'; f(700, 42); x.textAlign = 'center'; x.fillText(l.name[0].toUpperCase(), 92, H - 123); x.textAlign = 'left'; x.fillStyle = l.text; f(500, 56); x.fillText('@' + l.name, 148, H - 118, 520) }
    f(500, 27); x.fillStyle = l.text; x.globalAlpha = .8; x.fillText('Paper trade, play money', 58, H - 60); x.globalAlpha = 1;
  }

  // ------------------------------------------------------------ ready-made cards
  const pctText = v => v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : '') + (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) + '%';
  const position = p => ({title: p.symbol, pnl: p.pnl ?? 0, pct: TD.pnlPct(p) ?? 0, rows: [['PNL', pctText(TD.pnlPct(p)), 'pnl'], ['Bought', p.bought], p.closed ? ['Sold', p.sold] : ['Now worth', (p.value ?? 0) + (p.sold || 0)], ...(p.opened ? [['Held', TD.ago((p.ended || TD.now()) - p.opened)]] : [])]});
  const SPAN = {'1D': 86400, '7D': 7 * 86400, '30D': 30 * 86400, MAX: Infinity};
  function totals(trades, from = 0, to = Infinity) {
    const r = {pnl: 0, cost: 0, bought: 0, sold: 0, buys: 0, sells: 0, best: null, worst: null};
    for (const t of trades) { if (t.ts < from || t.ts >= to) continue; if (t.side === 'buy') { r.buys++; r.bought += t.sol } else { r.sells++; r.sold += t.sol; r.pnl += t.pnl; r.cost += t.cost; r.best = Math.max(r.best ?? -Infinity, t.pnl); r.worst = Math.min(r.worst ?? Infinity, t.pnl) } }
    return r;
  }
  const period = (trades, k) => { const r = totals(trades, TD.now() - SPAN[k]); return {title: (k === 'MAX' ? 'All time' : k) + ' Realized', pnl: r.pnl, pct: r.cost ? r.pnl / r.cost * 100 : 0, rows: [['PNL', pctText(r.cost ? r.pnl / r.cost * 100 : 0), 'pnl'], ['Total Bought', r.bought], ['Total Sold', r.sold]]} };
  const start = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime() / 1000 }, next = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime() / 1000 };
  const dayCard = (trades, day, pnl) => { const r = totals(trades, start(day), next(day)); return {title: new Date(start(day) * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}), pnl, rows: [['Transactions', [[String(r.buys), 'up'], [' / ', ''], [String(r.sells), 'down']]], ['Best', r.best ?? '–', r.best == null ? '' : r.best >= 0 ? 'up' : 'down'], ['Worst', r.worst ?? '–', r.worst == null ? '' : r.worst >= 0 ? 'up' : 'down']]} };

  // ------------------------------------------------------------ windows
  /** A window over the page. Closes with Escape, the cross or a click outside. */
  function overlay(root, html, label, gone) {
    const el = document.createElement('div'); el.className = 'ov'; el.innerHTML = html; el.firstElementChild.setAttribute('role', 'dialog'); el.firstElementChild.setAttribute('aria-label', label); const was = root.getRootNode().activeElement; root.append(el); if (root.classList.contains('t-liquid')) TD.lens(el.firstElementChild, root);
    const close = () => { if (!el.isConnected) return; gone?.(); el.firstElementChild._lens?.(); el.remove(); removeEventListener('keydown', key, true); was?.focus?.({preventScroll: true}) }, key = e => { if (e.key === 'Escape' && el === [...root.querySelectorAll('.ov')].at(-1)) { e.stopPropagation(); close() } };
    addEventListener('keydown', key, true); el.addEventListener('pointerdown', e => { if (e.target === el) close() }); el.querySelector('button')?.focus({preventScroll: true}); return {el, close};
  }
  /** A value that glides to where it is sent. set runs once per frame, done once after end() when it has arrived. */
  function ease(from, set, done) {
    let cur = from, goal = from, last = 0, raf = 0, over = false; const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const step = t => { raf = 0; const dt = last ? Math.min(50, t - last) : 16; last = t; cur = calm || Math.abs(goal - cur) < .0006 ? goal : cur + (goal - cur) * (1 - Math.exp(-dt / 38)); set(cur); if (cur !== goal) go(); else { last = 0; if (over) { over = false; done() } } }, go = () => { raf ||= requestAnimationFrame(step) };
    return {to: v => { goal = v; go() }, end: () => { over = true; go() }, stop: () => { cancelAnimationFrame(raf); raf = 0; done() }};
  }
  /** ctx: {root, ui, saveUI, toast, rate(), trades()} */
  async function share(ctx, make, {periods} = {}) {
    const {ui} = ctx; let k = '1D'; ui.card = {...ui.card}; const now = style(ui);
    const {el} = overlay(ctx.root, `<div class="dlg sh"><canvas class="main" width="${W}" height="${H}"></canvas><div class="bgs"></div><div class="cus" hidden><label>Name on card<input data-k="name" maxlength="18" placeholder="none" value="${esc(now.name)}"></label>${[['text', 'Text'], ['up', 'Profit'], ['down', 'Loss'], ['ink', 'Number']].map(([f, l]) => `<label>${l}<input type="color" data-k="${f}" value="${esc(now[f])}"></label>`).join('')}<label class="c"><input type="checkbox" data-k="bold">Bold number</label><label class="c"><input type="checkbox" data-k="box">Colour block</label><button type="button" class="btn" data-a="plain">Start over</button></div>
      <div class="acts"><button type="button" class="btn" data-a="unit"></button>${periods ? Object.keys(SPAN).map(p => `<button type="button" class="btn" data-p="${p}">${p}</button>`).join('') : ''}<button type="button" class="btn" data-a="cus">${ICON.brush}Customize</button><span class="sp"></span><button type="button" class="btn" data-a="save">${ICON.down}Download</button><button type="button" class="btn" data-a="copy">${ICON.copy}Copy</button></div><input type="file" accept="image/*" hidden><button type="button" class="rz" title="Drag to resize, double-click to reset" aria-label="Resize"></button></div>`, 'Share PnL');
    // the whole window grows from its middle, and remembers its size
    const win = el.firstElementChild, room = () => Math.max(.5, Math.min(1.8, (innerWidth - 20) / win.offsetWidth, (innerHeight - 20) / win.offsetHeight)), size = v => { ui.shareK = v; win.style.transform = v === 1 ? '' : `scale(${v})` }, fitted = v => Math.min(room(), Math.max(.5, v)), grip = el.querySelector('.rz');
    const sizer = () => { win.style.willChange = 'transform'; return ease(ui.shareK || 1, size, () => { win.style.willChange = ''; ctx.saveUI(); paint() }) }; if (ui.shareK) size(fitted(ui.shareK));
    grip.addEventListener('pointerdown', e => {
      if (e.button) return; e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); const r = win.getBoundingClientRect(), k = ui.shareK || 1, s = sizer(), w = r.width / 2, h = r.height / 2;
      const go = m => s.to(fitted(k * (1 + ((m.clientX - e.clientX) * w + (m.clientY - e.clientY) * h) / (w * w + h * h)))), end = () => { for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) grip.removeEventListener(n, f); s.end() }; for (const [n, f] of [['pointermove', go], ['pointerup', end], ['pointercancel', end]]) grip.addEventListener(n, f);
    });
    grip.addEventListener('dblclick', () => { const s = sizer(); s.to(fitted(1)); s.end() });
    const cv = el.querySelector('canvas.main'), input = el.querySelector('[type=file]');
    const paint = async () => {
      const s = style(ui); el.querySelector('[data-a=unit]').innerHTML = ICON.swap + TD.unitName(ui.unit); el.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('on', b.dataset.p === k)); el.querySelectorAll('[data-bg]').forEach(b => b.classList.toggle('on', b.dataset.bg === s.bg));
      for (const i of el.querySelectorAll('[data-k]')) if (i.type === 'checkbox') i.checked = s[i.dataset.k]; else if (i !== el.getRootNode().activeElement) i.value = s[i.dataset.k];
      await render(cv, Math.max(W, Math.min(FULL, Math.ceil(cv.offsetWidth * (ui.shareK || 1) * devicePixelRatio / 200) * 200)));       // one dot of the picture for each dot of the screen
    };
    const render = (to, size) => draw(to, make(k), {unit: ui.unit, rate: ctx.rate(), look: ui.card, theme: ui.theme, tag: ctx.tag(), size});
    const thumbs = async () => {
      const mine = (await chrome.storage.local.get('card_bg')).card_bg, keys = ['none', ...'12345678', ...(mine ? ['mine'] : [])], box = el.querySelector('.bgs');
      box.innerHTML = keys.map(x => `<button type="button" data-bg="${x}" aria-label="${x === 'none' ? 'No background' : `Background ${x === 'mine' ? 'from your picture' : x}`}"><canvas width="208" height="140"></canvas>${x === 'none' ? '<span>None</span>' : ''}</button>`).join('') + `<button type="button" class="upl" data-a="upload">${ICON.up}Upload</button>`;
      box.querySelectorAll('[data-bg]').forEach(async b => { const x = b.firstChild.getContext('2d'); if (b.dataset.bg === 'none') { x.scale(208 / W, 140 / H); return plain(x, TD.look(ui.theme)) } const p = await bitmap(b.dataset.bg, 208); if (p) x.drawImage(p, 0, 0) }); paint();
    };
    /* Both stay under the 5 MB that social sites allow for a picture: a download is a 4K JPEG, a copy has to be a PNG, which at 4K would be too heavy. */
    const blob = async (size, type) => { const c = document.createElement('canvas'); await render(c, size); return new Promise(r => c.toBlob(r, type, .95)) }, change = () => { ctx.saveUI(); paint() };
    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
      if (b.dataset.bg) { ui.card.bg = b.dataset.bg; change() } else if (b.dataset.p) { k = b.dataset.p; paint() } else if (a === 'unit') { ui.unit = ui.unit === 'usd' ? 'sol' : 'usd'; change() } else if (a === 'cus') { const c = el.querySelector('.cus'); c.hidden = !c.hidden; b.classList.toggle('on', !c.hidden) }
      else if (a === 'plain') { ui.card = Object.fromEntries(['name', 'bg'].filter(k => ui.card[k]).map(k => [k, ui.card[k]])); change() } else if (a === 'upload') input.click();
      else if (a === 'save') { const u = URL.createObjectURL(await blob(FULL, 'image/jpeg')), l = document.createElement('a'); l.href = u; l.download = `${BRAND.toLowerCase()}-pnl-4k.jpg`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) }
      else if (a === 'copy') navigator.clipboard.write([new ClipboardItem({'image/png': blob(2560, 'image/png').then(p => p.size > 5e6 ? blob(1600, 'image/png') : p)})]).then(() => ctx.toast('Card copied', 'good'), () => ctx.toast("Couldn't copy here. Download it instead.", 'bad'));
    });
    el.addEventListener('input', e => { const i = e.target, f = i.dataset?.k; if (!f) return; ui.card[f] = i.type === 'checkbox' ? i.checked : f === 'name' ? i.value.replace(/^@+/, '').trim() : i.value; change() });
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.value = ''; if (!f) return;
      try {
        const b = await createImageBitmap(f), c = document.createElement('canvas'), w = Math.round(Math.max(W, Math.min(FULL, b.width, b.height * W / H))), h = Math.round(w * H / W); c.width = w; c.height = h; const x = c.getContext('2d'), s = Math.max(w / b.width, h / b.height); x.imageSmoothingQuality = 'high'; x.drawImage(b, (w - b.width * s) / 2, (h - b.height * s) / 2, b.width * s, b.height * s);
        const g = x.createLinearGradient(0, 0, w * .7, 0); g.addColorStop(0, 'rgba(4,5,10,.72)'); g.addColorStop(1, 'rgba(4,5,10,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);      // keeps the numbers readable
        // kept small enough to leave plenty of room for the trades
        let url, q = .92; do url = c.toDataURL('image/jpeg', q); while (url.length > 3e6 && (q -= .1) > .3); await chrome.storage.local.set({card_bg: url}); forget('mine'); ui.card.bg = 'mine'; ctx.saveUI(); thumbs();
      } catch { ctx.toast("That picture couldn't be opened.", 'bad') }
    });
    thumbs(); await paint();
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
      box.innerHTML = `<div class="ch"><h2>PNL Calendar</h2><span class="sp"></span><button type="button" class="ib" data-a="-1" aria-label="Previous month">${ICON.left}</button><span class="m">${new Date(Y, M - 1, 1).toLocaleString('en-US', {month: 'long', year: 'numeric'})}</span><button type="button" class="ib" data-a="1" aria-label="Next month" ${ym >= today.slice(0, 7) ? 'disabled' : ''}>${ICON.right}</button><button type="button" class="chip" data-a="unit">${ICON.swap}${TD.unitName(ui.unit)}</button><button type="button" class="ib up" data-a="share" aria-label="Share this month">${ICON.up}</button><button type="button" class="ib" data-a="x" aria-label="Close">${ICON.x}</button></div>
        <div class="ct"><b class="${TD.cls(W1 - L1)}">${m(W1 - L1)}</b><div class="split"><i data-w="${W1 || L1 ? W1 / (W1 + L1) * 100 : 50}" data-c="up"></i><i data-w="${W1 || L1 ? L1 / (W1 + L1) * 100 : 50}" data-c="down"></i></div><p><span class="up">${win.length} / ${abs(W1)}</span><span class="down">${loss.length} / ${abs(L1)}</span></p></div>
        <div class="dw">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}</div><div class="dg">${cells}</div><div class="cf"><span class="chip">Best Positive Streak in ${new Date(Y, M - 1, 1).toLocaleString('en-US', {month: 'short'})}: <b>${best} day${best === 1 ? '' : 's'}</b></span><span class="wm">${LOGO(18)}${BRAND.toUpperCase()}<small>${TAG}</small></span></div>`;
      // colours are set from script because a trading site's rules can block inline styles
      box.querySelectorAll('.split i').forEach(i => { i.style.flex = `${i.dataset.w} 0 0`; i.style.background = `var(--${i.dataset.c})` }); box.querySelectorAll('[data-d]').forEach(b => { const v = +b.dataset.v; if (v) b.style.background = `color-mix(in srgb,var(--${v > 0 ? 'up' : 'down'}) ${Math.abs(v) * 100}%,transparent)` });
    }
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
      if (a === 'x') close(); else if (a === 'unit') { ui.unit = ui.unit === 'usd' ? 'sol' : 'usd'; ctx.saveUI(); paint() } else if (a === '1' || a === '-1') { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + +a, 1); ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; paint(); box.querySelector(`[data-a="${a}"]:not(:disabled)`)?.focus() }
      else if (a === 'share') { const [y, m] = ym.split('-').map(Number), r = totals(ctx.trades(), new Date(y, m - 1, 1) / 1000, new Date(y, m, 1) / 1000), pnl = days().reduce((s, d) => s + book().daily[d], 0); share(ctx, () => ({title: new Date(y, m - 1, 1).toLocaleString('en-US', {month: 'short', year: 'numeric'}), pnl, pct: r.cost ? r.pnl / r.cost * 100 : 0, rows: [['PNL', pctText(r.cost ? r.pnl / r.cost * 100 : 0), 'pnl'], ['Total Bought', r.bought], ['Total Sold', r.sold]]})) }
      else if (b.dataset.d) share(ctx, () => dayCard(ctx.trades(), b.dataset.d, book().daily[b.dataset.d]));
    });
    paint();
  }
  /** The look's font, loaded from the extension so it works on any site. */
  const faces = new Map();
  const font = theme => Promise.all((TD.LOOKS[TD.look(theme)].files || [['font', 'Larp Geist', '100 900']]).map(([name, family, weight]) => {
    if (!faces.has(name)) faces.set(name, (async () => { const f = new FontFace(family, TD.bytes(await ask('asset', {name})), {weight}); document.fonts.add(await f.load()) })().catch(() => faces.delete(name))); return faces.get(name);
  }));
  TD.Cards = {draw, share, calendar, position, period, totals, font, overlay, ease, tidy, SPAN};
})();
