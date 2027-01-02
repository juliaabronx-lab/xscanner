/* The callout tracker: a list at the side of the trading page. Closed until it is opened from the small bar, and it stays closed after that.
   panel.js hands it what it needs; prices, buying and the key all live in the background worker. */
(() => {
  const {esc, ICON, ask, now, ago, pct, cls} = TD;
  const CSS = `
.trk{position:fixed;top:0;bottom:0;right:0;width:312px;max-width:100vw;display:flex;flex-direction:column;background:var(--bg);border-left:1px solid var(--line2);box-shadow:0 0 50px #0009;contain:layout style;user-select:none}.trk.l{right:auto;left:0;border:0;border-right:1px solid var(--line2)}
.t-glass .trk{--bg:#1a2a2ff5}.t-liquid .trk{--bg:#0d141cf2}
.trk .th{display:flex;align-items:center;gap:3px;height:42px;padding:0 8px 0 12px;flex:none}.trk .th b{font-weight:600;font-size:14px;margin-left:4px}.trk .th .i{flex:none}
.trk .tb .ct{color:var(--t3);margin-left:4px}.trk .fl{display:flex;gap:6px;padding:8px 10px;flex:none;border-bottom:1px solid var(--line)}.lp .trk .fl .chip.on{color:var(--acct);border-color:var(--acc)}
.trk .ls{flex:1;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}.trk .wr{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.lp .trk .more{position:absolute;left:50%;top:8px;transform:translateX(-50%);z-index:1;height:26px;padding:0 13px;border-radius:99px;background:var(--acc);color:var(--ink);font-weight:700}
.trk article{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:3px 9px;padding:10px 12px;border-bottom:1px solid var(--line)}.trk article:hover{background:var(--hov)}.trk .pic{width:30px;height:30px;font-size:13px;grid-row:1/3}
.trk .l1{display:flex;align-items:baseline;gap:6px;min-width:0;white-space:nowrap}.lp .trk .sy{font-weight:600;font-size:13.5px;overflow:hidden;text-overflow:ellipsis}.lp .trk .sy:hover{text-decoration:underline}.trk .l1 small,.trk .l2{color:var(--t3);font-size:11px}.trk .r{text-align:right;white-space:nowrap;font-size:12.5px}
.trk .l2{grid-column:2/4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.trk .l2 em{font-style:normal;color:var(--t2)}.trk p{grid-column:1/4;margin:5px 0 0;color:var(--t2);font-size:12.5px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;user-select:text}
.trk .l3{grid-column:1/4;display:flex;align-items:center;gap:8px;margin-top:6px;color:var(--t3);font-size:11px;white-space:nowrap}.trk .l3>span:first-child{overflow:hidden;text-overflow:ellipsis}.lp .trk .pb{margin-left:auto;flex:none;height:25px;padding:0 11px;border-radius:99px;border:1px solid color-mix(in srgb,var(--up) 60%,transparent);color:var(--up);font-weight:600;display:inline-flex;align-items:center;gap:4px}.lp .trk .pb .i{width:11px;height:11px}.lp .trk .pb:hover:not(:disabled){background:color-mix(in srgb,var(--up) 15%,transparent)}.trk .kol{color:var(--warn);font-weight:600}
.trk .tf{display:flex;align-items:center;justify-content:space-between;gap:8px;height:34px;padding:0 12px;border-top:1px solid var(--line);color:var(--t3);font-size:11px;flex:none}.lp .trk .tf button{color:var(--acct)}.lp .trk .tf button:hover{text-decoration:underline}.trk .er{padding:8px 12px;color:var(--warn);font-size:11.5px;border-bottom:1px solid var(--line);flex:none}.trk .empty .cta{margin-top:14px}`;
  const HOLDS = [0, 50, 500], HOUR = 3600;

  /** api: {root, home, ui, save, toast, rate(), amount(), busy(mint), stamp(), buy(mint), open(mint)} */
  TD.tracker = api => {
    const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); api.root.adoptedStyleSheets = [...api.root.adoptedStyleSheets, sheet];
    const el = document.createElement('section'); el.className = 'trk'; el.hidden = true; el.setAttribute('aria-label', 'Callout tracker'); el.innerHTML = '<div class="th"></div><div class="tb"></div><div class="fl"></div><div class="wr"><div class="ls"></div></div><div class="tf"></div>'; api.home.append(el);
    const $ = s => el.querySelector(s), LS = $('.ls'), UI = api.ui, dead = new Set(), put = (s, html) => { const e = $(s); if (e._h !== html) { e._h = html; TD.patch(e, html) } };
    let D = null, asking = false, over = false, shown = [], was = '';                          // shown: the rows on screen, in their order
    const BASE = {on: false, left: false, tab: 'new', safe: true, kol: false, hold: 0}, T = () => { UI.calls ||= {}; for (const k in BASE) UI.calls[k] ??= BASE[k]; return UI.calls };

    const fits = c => (!T().safe || c.safe >= 0) && (!T().kol || c.kol) && (!T().hold || c.hold >= T().hold);
    /** What the list should show now: callouts one by one, or coins with the most different callers in the last hour. */
    function wanted() {
      const all = (D?.list || []).filter(fits); if (T().tab === 'new') return all.slice(0, 100).map(c => ({id: c.id, c}));
      const by = new Map(); for (const c of all) if (now() - c.t < HOUR) { const g = by.get(c.mint) || {id: c.mint, c, who: new Set()}; g.who.add(c.by); by.set(c.mint, g) }
      return [...by.values()].sort((a, b) => b.who.size - a.who.size || b.c.t - a.c.t).slice(0, 50).map(g => ({...g, n: g.who.size}));
    }
    const row = ({id, c, n}) => {
      const p = D.px?.[c.mint] ?? c.px, x = p && c.px0 ? p / c.px0 : null, top = Math.max(c.top || 0, x || 0), busy = api.busy(c.mint), at = c.px0 && c.supply ? TD.usd(c.px0 * c.supply) : c.px0 ? TD.price(c.px0) : '–';
      return `<article data-id="${esc(id)}">${c.icon && !dead.has(c.icon) ? `<img class="pic" src="${esc(c.icon)}" alt="" referrerpolicy="no-referrer" data-ch="${esc(c.symbol[0])}">` : `<span class="pic">${esc(c.symbol[0])}</span>`}
        <span class="l1"><button type="button" class="sy" data-coin="${esc(c.mint)}" title="Open ${esc(c.symbol)}">${esc(c.symbol)}</button><small>${ago(now() - c.t)}</small>${c.safe < 0 ? '<small class="down">Risky</small>' : ''}</span><span class="r ${cls(x ? x - 1 : 0)}">${x ? pct((x - 1) * 100) : '–'}</span>
        <span class="l2">${n ? `<em>${n} ${n === 1 ? 'caller' : 'callers'}</em> in the last hour` : `<em>${esc(c.who)}</em>${c.kol ? ' <span class="kol">KOL</span>' : ''}${c.hold >= 1 ? ` holds ${TD.usd(c.hold)}` : ''}`}</span>
        ${c.text ? `<p${c.own ? ` title="${esc(c.own)}"` : ''}>${esc(c.text)}</p>` : ''}
        <span class="l3"><span title="Market cap when it was called, now, and the highest since">At ${at}${p && c.supply ? `, now ${TD.usd(p * c.supply)}` : ''}${top >= 1.1 && top > (x || 0) * 1.05 ? `, top ${top.toFixed(1)}x` : ''}</span><button type="button" class="pb" data-pay="${esc(c.mint)}" ${busy ? 'disabled' : ''} title="Buy ${esc(c.symbol)} with paper SOL">${ICON.bolt}${busy ? 'Buying…' : `Paper ${api.amount()}`}</button></span></article>`;
    };
    /** New rows wait behind a button while the mouse is on the list or it is scrolled, so a coin never moves under a click. */
    let last = '';
    function paint() {
      last = key(); const t = T(); if (el.hidden !== !t.on) { el.hidden = !t.on; if (t.on) pull() } if (el.hidden) return; el.classList.toggle('l', t.left);
      const ib = (d, i, l) => `<button type="button" class="ib" data-t="${d}" title="${l}" aria-label="${l}">${ICON[i]}</button>`, setup = D?.state === 'setup';
      put('.th', `${ICON.horn}<b>Callouts</b><span class="sp"></span>${ib('side', t.left ? 'right' : 'left', `Move to the ${t.left ? 'right' : 'left'}`)}${ib('close', 'x', 'Close callouts')}`);
      put('.tb', [['new', 'Latest'], ['hot', 'Most called']].map(([k, l]) => `<button type="button" data-list="${k}" class="${t.tab === k ? 'on' : ''}" aria-pressed="${t.tab === k}">${l}</button>`).join(''));
      const chip = (d, on, l, title) => `<button type="button" class="chip ${on ? 'on' : ''}" data-t="${d}" aria-pressed="${!!on}" title="${title}">${l}</button>`;
      put('.fl', chip('safe', t.safe, 'Hide risky', "Leave out coins GMGN marks as risky") + chip('kol', t.kol, 'KOLs', 'Only callers GMGN marks as KOLs') + chip('hold', t.hold, t.hold ? `Holds $${t.hold}+` : 'Any holding', 'How much of the coin the caller still holds'));
      put('.tf', `<span>From GMGN</span><button type="button" data-t="radar" title="Pump.fun, Axiom and Fomo callouts too, on GMGN's own page">All sources on GMGN</button>`);
      const wrap = $('.wr'); let er = $('.er'); if (D?.error && !setup) { if (!er) { er = document.createElement('div'); er.className = 'er'; er.setAttribute('role', 'status'); wrap.before(er) } er.textContent = D.error } else er?.remove();
      let more = $('.more'), fresh = 0;
      if (!D || setup) { shown = []; LS._h = null; TD.patch(LS, !D ? '<div class="empty">Loading callouts…</div>' : `<div class="empty"><b>${D.error ? 'Connect GMGN again' : 'Connect GMGN to see callouts'}</b>${esc(D.error || 'It needs a free key from GMGN. Takes about a minute, once.')}<button type="button" class="cta" data-t="setup">Connect GMGN</button></div>`) }
      else {
        const want = wanted(), key = [t.tab, t.safe, t.kol, t.hold].join(), held = key === was && shown.length && (over || LS.scrollTop > 30); was = key;
        if (held) { const at = new Map(want.map(r => [r.id, r])), on = new Set(shown.map(r => r.id)); fresh = t.tab === 'new' ? want.findIndex(r => on.has(r.id)) : 0; if (fresh < 0) fresh = want.length; shown = shown.map(r => at.get(r.id) || r) } else shown = want;
        TD.patch(LS, shown.length ? shown.map(row).join('') : `<div class="empty"><b>No callouts here yet</b>${D.list.length ? 'None fit these filters.' : 'New ones appear by themselves.'}</div>`);
      }
      if (fresh && !more) { more = document.createElement('button'); more.type = 'button'; more.className = 'more'; more.dataset.t = 'top'; wrap.append(more) } if (more) { more.hidden = !fresh; more.textContent = `${fresh} new` }
    }
    async function pull() {
      if (asking || !T().on || document.hidden) return; asking = true;
      try { const r = await ask('calls', {ver: D?.ver}); D = r.list || r.state === 'setup' ? r : {...D, ...r} } catch (e) { if (e.gone) return; D = {...(D || {state: 'on', list: []}), error: e.message} } finally { asking = false } paint();
    }
    const key = () => JSON.stringify([UI.calls, TD.cur, api.amount(), api.stamp()]);
    const keep = () => { api.save(); paint() };
    const DO = {
      close: () => { over = false; T().on = false; keep() }, side: () => { T().left = !T().left; keep() }, safe: () => { T().safe = !T().safe; keep() }, kol: () => { T().kol = !T().kol; keep() }, hold: () => { const t = T(); t.hold = HOLDS[(HOLDS.indexOf(t.hold) + 1) % HOLDS.length]; keep() },
      top: () => { over = false; LS.scrollTop = 0; shown = []; paint() }, setup: () => ask('callsSetup').catch(e => api.toast(e.message, 'bad')), radar: () => ask('radar').catch(e => api.toast(e.message, 'bad')),
    };
    el.addEventListener('click', e => { const d = e.target.closest('button')?.dataset; if (!d) return; if (d.t) DO[d.t](); else if (d.list) { T().tab = d.list; LS.scrollTop = 0; keep() } else if (d.coin) api.open(d.coin); else if (d.pay) api.buy(d.pay) });
    LS.addEventListener('pointerenter', () => { over = true }); LS.addEventListener('pointerleave', () => { over = false; paint() }); LS.addEventListener('scroll', () => { if (LS.scrollTop <= 30 && !over) paint() }, {passive: true});
    el.addEventListener('error', e => { if (e.target.matches?.('img.pic')) { dead.add(e.target.getAttribute('src')); paint() } }, true);
    setInterval(pull, 4000); document.addEventListener('visibilitychange', pull);
    /** The panel redraws many times a second while a price moves; the list only when something on it changed. */
    return {paint: () => { if (key() !== last) paint() }, toggle: () => { T().on = !T().on; keep() }, get on() { return T().on }};
  };
})();
