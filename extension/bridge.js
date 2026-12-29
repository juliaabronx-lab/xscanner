/* Runs in the site's own page, only to reach its TradingView chart: it reads the last price drawn there and adds the person's
   paper trades as marks and lines. It never sees the paper wallet, and everything it adds is taken off again when told to. */
(() => {
  if (window.__lpBridge) return; Object.defineProperty(window, '__lpBridge', {value: true});
  let drawn = [], on = null, want = null, last = 0, busy = false;
  function chart() {
    for (const f of document.querySelectorAll('iframe')) try { const c = f.contentWindow?.tradingViewApi?.activeChart?.(); if (c) return c } catch { /* another site's frame, or a chart still loading */ }
    return null;
  }
  async function price(c) {
    const opt = {includeTime: true, includeSeries: true, includedStudies: []}; let d = await c.exportData({...opt, from: Date.now() / 1000 - 7200}).catch(() => null); if (!d?.data?.length) d = await c.exportData(opt);
    const i = d.schema.findIndex(s => s.type === 'value' && /^close$/i.test(s.plotTitle || '')), row = d.data.at(-1); return row?.[i];
  }
  const wipe = () => { for (const id of drawn) try { on?.removeEntity(id, {disableUndo: true}) } catch {} drawn = [] };
  async function draw(c) {
    wipe(); on = c; const w = want, base = {lock: true, disableSelection: true, disableSave: true, disableUndo: true, showInObjectsTree: false}, add = async (p, o) => { try { const id = await c.createShape(p, {...base, ...o}); if (id != null) { if (w === want) drawn.push(id); else c.removeEntity(id, {disableUndo: true}) } } catch {} };
    for (const m of w?.marks || []) await add({time: m.t, price: m.p}, {shape: m.buy ? 'arrow_up' : 'arrow_down', text: m.text, overrides: {color: m.color, arrowColor: m.color, fontsize: 11, bold: true}});
    for (const l of w?.lines || []) await add({time: Date.now() / 1000 | 0, price: l.p}, {shape: 'horizontal_line', text: l.text, overrides: {linecolor: l.color, linestyle: 2, linewidth: 1, showLabel: true, textcolor: l.color, fontsize: 10, horzLabelsAlign: 'right', vertLabelsAlign: 'top', showPrice: true}});
  }
  document.addEventListener('lp-draw', e => { try { want = JSON.parse(e.detail); on = null } catch {} });
  setInterval(async () => {
    if (busy || document.hidden) return; busy = true;
    try {
      const c = chart(); if (!c) return;
      const v = await price(c); if (v > 0) document.dispatchEvent(new CustomEvent('lp-chart', {detail: String(v)}));
      if (want && (on !== c || Date.now() - last > 3e5)) { last = Date.now(); await draw(c) }
    } catch { /* the chart is rebuilding */ } finally { busy = false }
  }, 700);
})();
