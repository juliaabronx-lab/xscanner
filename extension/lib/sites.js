/* Which coin a page is about, from its address only. The page's layout is never relied on, so a redesign can't break it. */
(() => {
  const B58 = '[1-9A-HJ-NP-Za-km-z]{32,44}';
  // Each pattern captures the coin (or, on Axiom, its pool) from the path.
  const SITES = {
    'axiom.trade': {name: 'Axiom', path: new RegExp(`^/(?:meme|t|token)/(${B58})(?:/|$)`)},
    'gmgn.ai': {name: 'GMGN', path: new RegExp(`^/(?:[a-z]{2}(?:-[a-z]{2})?/)?sol/token/(?:[\\w-]*_)?(${B58})(?:/|$)`, 'i')},
    'pump.fun': {name: 'Pump.fun', path: new RegExp(`^/(?:advanced/)?(?:coin|token)/(${B58})(?:/|$)`)},
  };
  const SOL = new Set(['So11111111111111111111111111111111111111112', '11111111111111111111111111111111']);
  function find(href) {
    let u; try { u = new URL(href) } catch { return null }
    const site = SITES[u.hostname.replace(/^www\./, '')]; if (!site) return null;
    const m = u.pathname.match(site.path), chain = u.searchParams.get('chain');
    return {site: site.name, key: m && !SOL.has(m[1]) && (!chain || /^sol/i.test(chain)) ? m[1] : null};
  }
  /** Coin addresses mentioned in the page, most common first. Used only when a pool address is too new to look up. */
  function mentioned(html, limit = 25) {
    const n = new Map();
    for (const [a] of html.matchAll(new RegExp(`(?<![1-9A-HJ-NP-Za-km-z])${B58}(?![1-9A-HJ-NP-Za-km-z])`, 'g'))) if (!SOL.has(a)) n.set(a, (n.get(a) || 0) + (a.endsWith('pump') ? 5 : 1));
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0]);
  }
  globalThis.TDSites = {find, mentioned, valid: s => new RegExp(`^${B58}$`).test(s)};
})();
