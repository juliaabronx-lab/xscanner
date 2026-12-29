/* Number and text formatting, shared by the on-page panel and the portfolio page. */
(() => {
  const SUB = '₀₁₂₃₄₅₆₇₈₉', bad = v => v == null || !Number.isFinite(v);
  const T = globalThis.TD = {
    BRAND: 'TrenchDojo',
    KIND: {market: 'Market', limit: 'Limit', tp: 'Take profit', sl: 'Stop loss', trail: 'Trailing stop'},
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]),
    price(v) {
      if (bad(v)) return '–';
      const a = Math.abs(v), sign = v < 0 ? '-' : '';
      if (a === 0) return '$0';
      if (a >= 1) return sign + '$' + a.toLocaleString('en-US', {maximumFractionDigits: a >= 1000 ? 0 : a >= 10 ? 2 : 4});
      const z = -Math.floor(Math.log10(a)) - 1, d = Math.round(a * 10 ** (z + 4)).toString().slice(0, 4).replace(/0+$/, '') || '0';
      return sign + '$0.' + (z > 3 ? '0' + [...String(z)].map(c => SUB[c]).join('') : '0'.repeat(z)) + d;
    },
    usd(v) {
      if (bad(v)) return '–';
      const a = Math.abs(v), sign = v < 0 ? '-' : '';
      for (const [n, s] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= n * .9995) return sign + '$' + (a / n).toFixed(a / n >= 100 ? 0 : a / n >= 10 ? 1 : 2) + s;
      return sign + '$' + a.toFixed(a >= 100 ? 0 : 2);
    },
    sol(v, plus) {
      if (bad(v)) return '–';
      const a = Math.abs(v), t = a.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: a >= 100 ? 2 : a >= 1 ? 3 : 4});
      return (Number(t.replace(/,/g, '')) === 0 ? '' : v < 0 ? '-' : plus ? '+' : '') + t;
    },
    pct: (v, plus = true) => bad(v) ? '–' : (v > 0 && plus ? '+' : '') + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) >= 100 ? 0 : 1)) + '%',
    qty: v => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : (+v).toPrecision(3),
    cls: v => v > 1e-9 ? 'up' : v < -1e-9 ? 'down' : '',
    ago: s => s < 60 ? Math.max(0, s | 0) + 's' : s < 3600 ? (s / 60 | 0) + 'm' : s < 86400 ? (s / 3600 | 0) + 'h' : (s / 86400 | 0) + 'd',
    now: () => Date.now() / 1000,
    cap: (px, supply) => supply ? T.usd(px * supply) : T.price(px),
    pnlPct: p => p.pnl == null || !p.bought ? null : p.pnl / p.bought * 100,
    orderText: o => o.side === 'buy' ? `Buy ${T.sol(o.sol)} SOL` : `${T.KIND[o.type]}, sell ${o.pct >= 100 ? 'all' : +o.pct.toFixed(1) + '%'}`,
    orderAt: o => T.cap(o.px, o.supply) + (o.type === 'trail' ? ` (${o.trail_pct}% below high)` : ''),
    fillText: t => (t.kind === 'market' ? '' : T.KIND[t.kind] + ': ') + (t.side === 'buy' ? `Bought ${T.qty(t.qty)} ${t.symbol} for ${T.sol(t.sol)} SOL` : `Sold ${t.symbol} for ${T.sol(t.sol)} SOL (${T.pct(t.pnl_pct)})`),
    /** Ask the background worker. Rejects with a sentence that can be shown as is. */
    async ask(op, body = {}) {
      let r;
      try { r = await chrome.runtime.sendMessage({op, ...body}) }
      catch { throw Object.assign(new Error('TrenchDojo was updated. Reload this page to keep trading.'), {gone: !chrome.runtime?.id}) }
      if (!r) throw new Error('No answer from the extension. Try again.');
      if (r.error) throw new Error(r.error);
      return r.data;
    },
  };
})();
