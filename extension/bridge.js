/* Runs in the site's own page, only to reach its TradingView chart: it reads the last price drawn there and adds the person's
   paper trades as marks and lines. It never sees the paper wallet, and everything it adds is taken off again when told to. */
(() => {
  if (window.__lpBridge) return; Object.defineProperty(window, '__lpBridge', {value: true});
  let drawn = [], on = null, want = null, raw = '', fresh = false, step = 0, last = 0;
  function chart() {
    for (const f of document.querySelectorAll('iframe')) try { const c = f.contentWindow?.tradingViewApi?.activeChart?.(); if (c) return c } catch { /* another site's frame, or a chart still loading */ }
    return null;
  }
  /* Only the newest few candles are read, so the chart has almost nothing to do. When they hold no trades yet it looks further back. */
  let reach = 0, wide = 0;
  async function price(c) {
    const opt = {includeTime: true, includeSeries: true, includedStudies: []}, spans = [candle(c) * 6, 7200, null]; let d; if (reach && Date.now() - wide > 2e4) { reach = 0; wide = Date.now() }
    for (; reach < 3; reach++) { d = await c.exportData(spans[reach] ? {...opt, from: Math.floor(Date.now() / 1000 - spans[reach])} : opt).catch(() => null); if (d?.data?.length) break; wide = Date.now() }
    if (!d?.data?.length) { reach = 0; return null }
    const i = d.schema.findIndex(s => s.type === 'value' && /^close$/i.test(s.plotTitle || '')), row = d.data.at(-1); return row?.[i];
  }
  const wipe = (c, ids) => { for (const id of ids) try { c?.removeEntity(id, {disableUndo: true}) } catch {} };
  /** Are our marks still on the chart? A site may clear its chart when it redraws its own things. null when the chart can't tell. */
  const there = c => { try { const ids = new Set(c.getAllShapes().map(s => s.id)); return drawn.every(id => ids.has(id)) } catch { return null } };
  let sure = false, looked = 0;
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
    const old = drawn, was = on; drawn = []; on = c; fresh = false; step = candle(c); const w = want, base = {lock: true, disableSelection: true, disableSave: true, disableUndo: true, showInObjectsTree: false}, add = async (p, o) => { try { const id = await c.createShape(p, {...base, ...o}); if (id != null) { if (w === want) drawn.push(id); else c.removeEntity(id, {disableUndo: true}) } } catch {} };
    for (const m of group(w?.marks || [], step)) await add({time: m.t, price: m.p}, {shape: m.buy ? 'arrow_up' : 'arrow_down', text: m.text, overrides: {color: m.color, arrowColor: m.color, fontsize: 11, bold: true}});
    for (const l of w?.lines || []) await add({time: Date.now() / 1000 | 0, price: l.p}, {shape: 'horizontal_line', text: l.text, overrides: {linecolor: l.color, linestyle: 2, linewidth: 1, showLabel: true, textcolor: l.color, fontsize: 10, horzLabelsAlign: 'right', vertLabelsAlign: 'top', showPrice: true}});
    wipe(was, old);      // the old ones go last, so nothing blinks
    sure = drawn.length > 0 && there(c) === true;
  }
  document.addEventListener('lp-draw', e => { try { if (e.detail !== raw) { want = JSON.parse(e.detail); raw = e.detail; fresh = true } } catch {} });
  /* About four looks a second, and fewer when the chart is slow to answer, so it never takes more than a small part of the page's time. */
  async function look() {
    let rest = 250;
    if (!document.hidden) try {
      const c = chart(), t = performance.now(); if (!c) rest = 1000; else {
        const v = await price(c); rest = Math.min(2000, Math.max(250, (performance.now() - t) * 12)); if (v > 0) document.dispatchEvent(new CustomEvent('lp-chart', {detail: String(v)}));
        if (sure && (on !== c || Date.now() - looked > 1500)) { looked = Date.now(); const ok = there(c); if (ok) on = c; else if (ok === false) fresh = true }
        if (want && (fresh || on !== c || candle(c) !== step || Date.now() - last > 3e5)) { last = Date.now(); await draw(c) }
      }
    } catch { rest = 700 /* the chart is rebuilding */ } else rest = 1000;
    setTimeout(look, rest);
  }
  look();
})();
