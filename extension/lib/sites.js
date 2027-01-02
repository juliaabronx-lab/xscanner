/* Which coin a page is about, from its address only. The page's layout is never relied on, so a redesign can't break it. */
(() => {
  const B58 = '[1-9A-HJ-NP-Za-km-z]{32,44}';
  // Each pattern captures the coin (or, on Axiom, its pool) from the path.
  const SITES = {
    'axiom.trade': {name: 'Axiom', path: new RegExp(`^/(?:meme|t|token)/(${B58})(?:/|$)`)},
    'gmgn.ai': {name: 'GMGN', path: new RegExp(`^/(?:[a-z]{2}(?:-[a-z]{2})?/)?sol/token/(?:[\\w-]*_)?(${B58})(?:/|$)`, 'i')},
    'pump.fun': {name: 'Pump.fun', path: new RegExp(`^/(?:advanced/)?(?:coin|token)/(${B58})(?:/|$)`)},
  };
  SITES['trade.padre.gg'] = {name: 'Terminal', path: new RegExp(`^/trade/(?:solana|sol)/(${B58})(?:/|$)`)};
  const LINK = {Axiom: m => `https://axiom.trade/t/${m}`, GMGN: m => `https://gmgn.ai/sol/token/${m}`, 'Pump.fun': m => `https://pump.fun/coin/${m}`, Terminal: m => `https://trade.padre.gg/trade/solana/${m}`};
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
  /** The price in a tab title such as "TWO $382K | Pump", with the range it was rounded from. Digits like ₃ stand for repeated zeros. */
  function shown(title) {
    const m = String(title).replace(/0\.0([₀-₉]+)/g, (_, s) => '0.' + '0'.repeat(+[...s].map(c => '₀₁₂₃₄₅₆₇₈₉'.indexOf(c)).join(''))).match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?([KMB])?(?![\w.])/); if (!m) return null;
    const k = {K: 1e3, M: 1e6, B: 1e9}[m[2]] || 1, half = 10 ** -(m[1].split('.')[1]?.length || 0) / 2, v = +m[1].replace(/,/g, ''); return v > 0 ? {v: v * k, lo: (v - half) * k, hi: (v + half) * k} : null;
  }
  globalThis.TDSites = {find, shown, link: (site, mint) => LINK[site](mint), mentioned, valid: s => new RegExp(`^${B58}$`).test(s)};
})();
