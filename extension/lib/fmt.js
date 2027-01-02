/* Number and text formatting, shared by the on-page panel and the portfolio page. */
(() => {
  /** Two elements are the same one when they do the same thing: a button for one coin never turns into a button for another. */
  const same = (o, n) => o.nodeType === n.nodeType && (n.nodeType !== 1 || (o.nodeName === n.nodeName && o.id === n.id && [...n.attributes].every(a => !a.name.startsWith('data-') || o.getAttribute(a.name) === a.value)));
  function kids(a, b, force) {
    let o = a.firstChild, n = b.firstChild;
    while (n) {
      const after = n.nextSibling;
      if (o && !same(o, n)) { const x = o.nextSibling; if (x && n.nodeType === 1 && same(x, n)) { o.remove(); o = x } }
      if (!o) a.append(n); else if (!same(o, n)) { if (after && after.nodeType === 1 && same(o, after)) a.insertBefore(n, o); else { const x = o.nextSibling; o.replaceWith(n); o = x } }
      else { if (n.nodeType === 1) { attrs(o, n, force); if (!o.hasAttribute('data-keep')) kids(o, n, force) } else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; o = o.nextSibling }
      n = after;
    }
    while (o) { const x = o.nextSibling; o.remove(); o = x }
  }
  function attrs(o, n, force) {
    const was = o.getAttribute('value'); for (const {name, value} of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value); for (const {name} of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    if (o.nodeName === 'OPTION') o.selected = n.hasAttribute('selected'); else if (o.nodeName === 'INPUT') {
      if (o.type === 'checkbox') return void (o.checked = n.hasAttribute('checked')); const v = n.getAttribute('value') ?? '', busy = o.getRootNode().activeElement === o;
      if (o.value !== v && (force || was !== v || (o.id.startsWith('o') && !busy))) o.value = v;        // something half typed is left alone
    }
  }
  const sold = new WeakMap(), SUB = '₀₁₂₃₄₅₆₇₈₉', bad = v => v == null || !Number.isFinite(v);
  const T = globalThis.TD = {
    PRIVACY: 'https://github.com/juliaabronx-lab/xscanner/blob/main/extension/PRIVACY.md',
    BRAND: 'Larping', TAG: 'Paper',          // the name shown everywhere; manifest.json holds the store name
    LOGO: (n = 20) => `<svg class="logo" width="${n}" height="${n}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--lb,#526fff)"/><g transform="rotate(45 16 16)" fill="var(--lf,#fff)"><path d="M16 1.5l3 3.6V18h-6V5.1z"/><path d="M9 19.2h14v3H9z"/><path d="M14.4 23.2h3.2v4.6h-3.2z"/></g></svg>`,
    ICON: Object.fromEntries(Object.entries({
      pen: 'M10.5 3l2.5 2.5L6 12.5l-3 .5.5-3zM9 14h5', ok: 'M3 8.5l3.2 3.2L13 4.5', gear: 'M8 1.8l5.3 3.1v6.2L8 14.2l-5.3-3.1V4.9zM8 6a2 2 0 100 4 2 2 0 000-4z', x: 'M4 4l8 8M12 4l-8 8', min: 'M4 8h8', open: 'M4 10l4-4 4 4', more: 'M4 6l4 4 4-4M4 2.5h8', less: 'M4 10l4-4 4 4M4 13.5h8', panel: 'M2.5 3h11v10h-11zM5 6h6M5 9h6', up: 'M8 10.5V2.5M5 5l3-3 3 3M3 10v3.5h10V10',
      cal: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v2.5M10.5 2v2.5', swap: 'M5 13V3M2.8 5.2L5 3l2.2 2.2M11 3v10M8.8 10.8L11 13l2.2-2.2', card: 'M2 3.5h12v9H2zM4.5 9.5l2-2.5 2 1.5 3-3', down: 'M8 2.5v8M5 7.8l3 3 3-3M3 13.5h10', copy: 'M5.5 5.5h7.5v8H5.5zM3 10.5v-8h7.5', drop: 'M4 6l4 4 4-4', left: 'M10 3.5L5.5 8l4.5 4.5', right: 'M6 3.5L10.5 8 6 12.5',
      slip: 'M3 13h10M4 4l3 5M8.5 3l1 5M12 6l-2 3', gas: 'M3 13.5V3h6v10.5M2 13.5h8M4.8 5.5h2.4M9 7h2v4.5a1.2 1.2 0 002.4 0V6L11.5 4', coin: 'M2.5 6.5a5.5 2.5 0 0011 0 5.5 2.5 0 00-11 0v3a5.5 2.5 0 0011 0v-3', clock: 'M8 2.2a5.8 5.8 0 100 11.6A5.8 5.8 0 008 2.2zM8 5v3.2l2 1.3', bolt: 'M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z', list: 'M3 4h10M3 8h10M3 12h6', wallet: 'M2.5 4.5h11v8.5h-11zM2.5 4.5L10 2.5v2M10.5 8.8h1', horn: 'M2.5 6.3v3.4h2.3l5.7 3V3.3l-5.7 3zM12.7 6.2a2.6 2.6 0 010 3.6M5 9.7l.8 3.3h1.6l-.6-2.4', brush: 'M3 3h8v3.5H3zM11 4.5h2V8H8v2M7 10h2v4H7z',
    }).map(([k, d]) => [k, `<svg class="i" viewBox="0 0 16 16" fill="${k === 'bolt' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`])),
    DEFS: '<svg width="0" height="0" aria-hidden="true"><defs><linearGradient id="lpsol" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#9945ff"/><stop offset="1" stop-color="#19fb9b"/></linearGradient></defs></svg>',       // the SOL colours, put once on each screen
    SOLM: '<svg class="sm" viewBox="0 0 16 13" aria-label="SOL"><path fill="url(#lpsol)" d="M3 0h13l-3 3H0zM0 5h13l3 3H3zM3 10h13l-3 3H0z"/></svg>',
    KIND: {market: 'Market', limit: 'Limit', tp: 'Take profit', sl: 'Stop loss', trail: 'Trailing stop'},
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]),
    /** The currency everything in money is shown in. Prices come in as US dollars and are turned into it here, for display only. */
    cur: {code: 'USD', sym: '$', rate: 1},
    /** ui.cur is the currency picked, ui.fx a rate the person typed for it. fx: {date, usd: {MYR: 4.1, …}}. */
    currency(ui, fx) {
      const code = Object.keys(fx?.usd || {}).find(c => c === ui.cur) || 'USD', rate = code === 'USD' ? 1 : ui.fx?.[code] > 0 ? +ui.fx[code] : fx.usd[code]; let s = new Intl.NumberFormat('en-US', {style: 'currency', currency: code, currencyDisplay: 'narrowSymbol'}).formatToParts(1).find(p => p.type === 'currency').value;
      if (/^[$£¥]$/.test(s) && !/^(USD|GBP|JPY)$/.test(code)) s = code.slice(0, code === 'SGD' ? 1 : 2) + s; if (/[a-z.]{3}$/i.test(s)) s += '\u00a0';      // "$" alone always means US dollars
      return T.cur = {code, sym: s, rate};
    },
    /** The choices for a currency list, the common ones first. */
    currencies(ui, fx) {
      const top = 'USD MYR SGD EUR GBP IDR INR JPY CNY AUD CAD PHP THB VND KRW BRL NGN AED TRY'.split(' '), names = new Intl.DisplayNames('en', {type: 'currency'}), all = Object.keys(fx?.usd || {USD: 1}), pick = ui.unit === 'usd' ? T.cur.code : 'SOL';
      const opt = c => `<option value="${c}" ${c === pick ? 'selected' : ''}>${c} · ${T.esc(c === 'SOL' ? 'Solana' : names.of(c))}</option>`; return opt('SOL') + `<optgroup label="Common">${top.filter(c => all.includes(c)).map(opt).join('')}</optgroup><optgroup label="All currencies">${all.filter(c => !top.includes(c)).sort().map(opt).join('')}</optgroup>`;
    },
    pickCurrency(ui, c) { if (c === 'SOL') ui.unit = 'sol'; else { ui.unit = 'usd'; ui.cur = c } },
    unitName: unit => unit === 'usd' ? T.cur.code : 'SOL',
    price(v) {
      if (bad(v)) return '–'; v *= T.cur.rate;
      const a = Math.abs(v), sign = (v < 0 ? '-' : '') + T.cur.sym;
      if (a === 0) return sign + '0';
      if (a >= 1) return sign + a.toLocaleString('en-US', {maximumFractionDigits: a >= 1000 ? 0 : a >= 10 ? 2 : 4});
      const z = -Math.floor(Math.log10(a)) - 1, d = Math.round(a * 10 ** (z + 4)).toString().slice(0, 4).replace(/0+$/, '') || '0';
      return sign + '0.' + (z > 3 ? '0' + [...String(z)].map(c => SUB[c]).join('') : '0'.repeat(z)) + d;
    },
    /** US dollars in, short text in the chosen currency out. */
    usd(v) {
      if (bad(v)) return '–'; v *= T.cur.rate;
      const a = Math.abs(v), sign = (v < 0 ? '-' : '') + T.cur.sym;
      for (const [n, s] of [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= n * .9995) return sign + (a / n).toFixed(a / n >= 100 ? 0 : a / n >= 10 ? 1 : 2) + s;
      return sign + a.toFixed(a >= 100 ? 0 : 2);
    },
    sol(v, plus) {
      if (bad(v)) return '–';
      const a = Math.abs(v), t = a.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: a >= 100 ? 2 : a >= 1 ? 3 : 4});
      return (Number(t.replace(/,/g, '')) === 0 ? '' : v < 0 ? '-' : plus ? '+' : '') + t;
    },
    pct: (v, plus = true) => bad(v) ? '–' : (v > 0 && plus ? '+' : '') + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) >= 100 ? 0 : 1)) + '%',
    /** Short amounts the way trading terminals write them: 1.234, 0.052, 0.0₃12. */
    amt(v, plus) {
      if (bad(v)) return '–';
      const a = Math.abs(v), sign = v < 0 ? '-' : plus && v > 0 ? '+' : ''; let t;
      if (a < 1e-9) return '0';
      if (a >= 1e6) t = (a / 1e6).toFixed(2) + 'M'; else if (a >= 1e4) t = (a / 1e3).toFixed(1) + 'K'; else if (a >= 100) t = a.toFixed(1); else if (a >= .01) t = a.toFixed(3);
      else { const z = -Math.floor(Math.log10(a)) - 1; t = '0.0' + [...String(z)].map(c => SUB[c]).join('') + Math.round(a * 10 ** (z + 2)).toString().replace(/0+$/, '') }
      return sign + (/^\d+\.\d+$/.test(t) ? String(+t) : t);
    },
    /** An amount of paper SOL in the unit the person chose. */
    money(v, unit, rate, plus) { if (unit !== 'usd') return T.SOLM + T.amt(v, plus); if (bad(v) || !rate) return '–'; const x = v * rate; return T.bucks(x, plus) },
    /** US dollars in, the chosen currency out, short: $1.23K, $4.10, $0.0₃12. */
    bucks: (x, plus) => (x < 0 ? '-' : plus && x > 0 ? '+' : '') + (Math.abs(x) * T.cur.rate >= .01 || !x ? T.usd(Math.abs(x)) : T.cur.sym + T.amt(Math.abs(x) * T.cur.rate)),
    dayOf(t) { const d = new Date(t * 1000), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` },
    qty: v => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : (+v).toPrecision(3),
    cls: v => v > 1e-9 ? 'up' : v < -1e-9 ? 'down' : '',
    ago: s => s < 60 ? Math.max(0, s | 0) + 's' : s < 3600 ? (s / 60 | 0) + 'm' : s < 86400 ? (s / 3600 | 0) + 'h' : (s / 86400 | 0) + 'd',
    now: () => Date.now() / 1000,
    cap: (px, supply) => supply ? T.usd(px * supply) : T.price(px),
    fees: false,      // whether a coin's PnL counts fees; the balance always does
    /** Positions the way the person wants PnL shown: following the price like trading sites do, or with every fee taken off. */
    book: b => T.fees ? b : {...b, positions: b.positions.map(p => p.gb == null || p.value == null ? p : {...p, bought: p.gb, sold: p.gs, pnl: p.value + p.gs - p.gb}), closed: sold.get(b.closed) || (sold.set(b.closed, b.closed.map(c => c.gb == null ? c : {...c, bought: c.gb, sold: c.gs, pnl: c.gs - c.gb, pnl_pct: c.gb ? (c.gs / c.gb - 1) * 100 : 0})), sold.get(b.closed))},
    /** Everything done with one coin so far: finished rounds plus the open position, so the numbers stay after selling out. */
    coin(b, mint) {
      const p = b?.positions.find(p => p.mint === mint), old = b?.closed.filter(c => c.mint === mint) || []; if (!p && !old.length) return null;
      const sum = k => old.reduce((a, c) => a + c[k], 0);
      return {...(p || old.at(-1)), bought: sum('bought') + (p?.bought || 0), sold: sum('sold') + (p?.sold || 0), value: p ? p.value : 0, pnl: p && p.pnl == null ? null : sum('pnl') + (p?.pnl || 0), closed: !p, ended: p ? null : old.at(-1).closed};
    },
    pnlPct: p => p.pnl == null || !p.bought ? null : p.pnl / p.bought * 100,
    orderText: o => o.side === 'buy' ? `Buy ${T.sol(o.sol)} SOL` : `${T.KIND[o.type]}, sell ${o.pct >= 100 ? 'all' : +o.pct.toFixed(1) + '%'}`,
    orderAt: o => T.cap(o.px, o.supply) + (o.type === 'trail' ? ` (${o.trail_pct}% below high)` : ''),
    /** What a sale brings before fees: the same rule as worth() in lib/engine.js. */
    worth(v, own, side) { if (!(side > 0) || !(v > 0)) return v; const x = side + Math.max(0, own || 0); return Math.min(v, x * (1 - 1 / (1 + v * x / (side * side)))) },
    fillText: t => (t.kind === 'market' ? '' : T.KIND[t.kind] + ': ') + (t.side === 'buy' ? `Bought ${T.qty(t.qty)} ${t.symbol} for ${T.sol(t.sol)} SOL` : `Sold ${t.symbol} for ${T.sol(t.sol)} SOL after ${T.amt(t.fees)} SOL fees (${T.pct(T.fees ? t.pnl_pct : t.gross_pct ?? t.pnl_pct)})`),
    /** Bring a part of the screen up to date by changing only what differs, so buttons under the pointer, pictures and typing stay put. */
    patch(el, html, force) {
      const parts = html.split(/(<[^>]*>)/), tags = parts.filter((_, i) => i % 2).join(''), texts = parts.filter((s, i) => i % 2 === 0 && s), m = force ? null : el._map;
      // most of the time only numbers changed: then just those pieces of text are written
      if (m && m.tags === tags && m.texts.length === texts.length && texts.every((s, i) => el.contains(m.nodes[i]) && (s === m.texts[i] || !s.includes('&')))) { texts.forEach((s, i) => { if (s !== m.texts[i]) m.nodes[i].nodeValue = s }); m.texts = texts; return }
      const t = document.createElement('template'); t.innerHTML = html; kids(el, t.content, force);
      const w = document.createTreeWalker(el, 4), nodes = []; while (w.nextNode()) nodes.push(w.currentNode); el._map = nodes.length === texts.length ? {tags, texts, nodes} : null;
    },
    /** Base64 to bytes, without a callback for every letter. */
    bytes(b64) { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); return a },
    /** Ask the background worker. Rejects with a sentence that can be shown as is. */
    async ask(op, body = {}) {
      let r;
      try { r = await chrome.runtime.sendMessage({op, ...body}) }
      catch { throw Object.assign(new Error(T.BRAND + ' was updated. Reload this page to keep trading.'), {gone: !chrome.runtime?.id}) }
      if (!r) throw new Error('No answer from the extension. Try again.');
      if (r.error) throw new Error(r.error);
      return r.data;
    },
  };
})();
