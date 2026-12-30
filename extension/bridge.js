/* Runs in the site's own page, only to reach its TradingView chart: it reads the last price drawn there and adds the person's
   paper trades as marks and lines. It never sees the paper wallet, and everything it adds is taken off again when told to. */
(() => {
  if (window.__lpBridge) return; Object.defineProperty(window, '__lpBridge', {value: true});
  let drawn = [], on = null, want = null, raw = '', fresh = false, step = 0, last = 0, busy = false;
  function chart() {
    for (const f of document.querySelectorAll('iframe')) try { const c = f.contentWindow?.tradingViewApi?.activeChart?.(); if (c) return c } catch { /* another site's frame, or a chart still loading */ }
    return null;
  }
  async function price(c) {
    const opt = {includeTime: true, includeSeries: true, includedStudies: []}; let d = await c.exportData({...opt, from: Date.now() / 1000 - 7200}).catch(() => null); if (!d?.data?.length) d = await c.exportData(opt);
    const i = d.schema.findIndex(s => s.type === 'value' && /^close$/i.test(s.plotTitle || '')), row = d.data.at(-1); return row?.[i];
  }
  const wipe = () => { for (const id of drawn) try { on?.removeEntity(id, {disableUndo: true}) } catch {} drawn = [] };
  /** Seconds in one candle on the chart now. */
  function candle(c) { try { const m = /^(\d*)([STHDWM]?)$/i.exec(c.resolution()); return (+m[1] || 1) * ({S: 1, T: 1, H: 3600, D: 86400, W: 604800, M: 2592000}[m[2].toUpperCase()] || 60) } catch { return 60 } }
  /** Buys (or sells) in a row within three candles become one mark with their total, and only the newest 16 marks stay. */
  function group(marks, s) {
    const out = []; for (const m of [...marks].sort((a, b) => a.t - b.t)) {
      const g = out.at(-1); if (g && g.buy === m.buy && m.t - g.t < s * 3) { g.p = (g.p * g.sol + m.p * m.sol) / (g.sol + m.sol || 1); g.sol += m.sol; g.n++ } else out.push({...m, n: 1});
    }
    return out.slice(-16).map(g => ({...g, text: `${g.buy ? 'B' : 'S'} ${+g.sol.toPrecision(3)}${g.n > 1 ? ` (${g.n}x)` : ''}`}));
  }
  async function draw(c) {
    wipe(); on = c; fresh = false; step = candle(c); const w = want, base = {lock: true, disableSelection: true, disableSave: true, disableUndo: true, showInObjectsTree: false}, add = async (p, o) => { try { const id = await c.createShape(p, {...base, ...o}); if (id != null) { if (w === want) drawn.push(id); else c.removeEntity(id, {disableUndo: true}) } } catch {} };
    for (const m of group(w?.marks || [], step)) await add({time: m.t, price: m.p}, {shape: m.buy ? 'arrow_up' : 'arrow_down', text: m.text, overrides: {color: m.color, arrowColor: m.color, fontsize: 11, bold: true}});
    for (const l of w?.lines || []) await add({time: Date.now() / 1000 | 0, price: l.p}, {shape: 'horizontal_line', text: l.text, overrides: {linecolor: l.color, linestyle: 2, linewidth: 1, showLabel: true, textcolor: l.color, fontsize: 10, horzLabelsAlign: 'right', vertLabelsAlign: 'top', showPrice: true}});
  }
  document.addEventListener('lp-draw', e => { try { if (e.detail !== raw) { want = JSON.parse(e.detail); raw = e.detail; fresh = true } } catch {} });
  setInterval(async () => {
    if (busy || document.hidden) return; busy = true;
    try {
      const c = chart(); if (!c) return;
      const v = await price(c); if (v > 0) document.dispatchEvent(new CustomEvent('lp-chart', {detail: String(v)}));
      if (want && (fresh || on !== c || candle(c) !== step || Date.now() - last > 3e5)) { last = Date.now(); await draw(c) }
    } catch { /* the chart is rebuilding */ } finally { busy = false }
  }, 700);
})();
