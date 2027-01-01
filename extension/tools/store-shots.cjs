// Makes the Chrome Web Store pictures from the real extension with made-up results.
// Run: NODE_PATH=$(npm root -g) node extension/tools/store-shots.cjs out-folder [pump.fun coin address]
const fs = require('fs'), os = require('os'), path = require('path'), {chromium} = require('playwright');
const EXT = path.resolve(__dirname, '..'), OUT = path.resolve(process.argv[2] || 'store'), COIN = process.argv[3];
const RAW = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const data = f => 'data:image/' + (f.endsWith('svg') ? 'svg+xml' : 'png') + ';base64,' + fs.readFileSync(f).toString('base64');

// Early in a month the calendar would be nearly empty, so the sample then ends on the last day of the month before.
const at = new Date(); if (at.getDate() < 20) at.setDate(0); at.setHours(15, 0, 0, 0);

async function sample(E) {
  const now = at / 1000, b = E.newBook('practice', now - 40 * 86400), trades = [], names = ['GOBLIN', 'MOTH', 'KNIGHT', 'TURNIP', 'LAVA', 'CHEESE'];
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const t = now - (25.6 - i) * 86400, tok = {mint: 'Sample' + 'ABCDEFGHJKLMNPQRSTUVWXYZabc'[i].repeat(32), symbol: names[i % 6], name: names[i % 6], supply: 1e9}, px = 1e-5 * (1 + rnd() * 20), q = {px, sol: 60, liq: 4e5, pool: .3};
    if (rnd() < .15) continue;
    trades.push(E.buy(b, tok, +(0.4 + rnd() * 1.4).toFixed(2), q, t)); const x = rnd() < .52 ? 1.2 + rnd() * 1.5 : .55 + rnd() * .4;
    trades.push(E.sell(b, tok.mint, {...q, px: px * x}, t + 300 + rnd() * 2400, {pct: 100}));
  }
  return {book_practice: b, trades_practice: trades};
}

(async () => {
  fs.mkdirSync(OUT, {recursive: true});
  const E = await import(path.join(EXT, 'lib/engine.js')), seed = await sample(E);
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'prof-')), {channel: 'chromium', headless: true, viewport: {width: 1280, height: 800}, deviceScaleFactor: 2, colorScheme: 'dark', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`]});
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'), id = new URL(sw.url()).host;
  await sleep(1500); await sw.evaluate(d => chrome.storage.local.set(d), seed);
  // the worker has already read the empty wallet, so load the sample through Backup's own route
  const p = await ctx.newPage(); await p.clock.install({time: at}); await p.goto(`chrome-extension://${id}/portfolio.html`);
  const full = await p.evaluate(() => chrome.runtime.sendMessage({op: 'export'})); const d = full.data; d.books.practice = seed.book_practice; d.trades.practice = seed.trades_practice;
  const ok = await p.evaluate(d => chrome.runtime.sendMessage({op: 'import', data: d}), d); if (ok.error) throw new Error(ok.error);
  await p.reload(); await sleep(2500);
  const shot = async (pg, n, o = {}) => { const f = path.join(RAW, n + '.png'); await pg.screenshot({path: f, ...o}); return f };
  const raw = {folio: await shot(p, 'folio')};
  await p.click('[data-do=cal]'); await sleep(1200); raw.cal = await shot(p, 'cal'); await p.keyboard.press('Escape'); await p.reload(); await sleep(1500);
  await p.click('[data-tab=history]'); await sleep(400);
  const best = p.locator('#main .list tr, #main .list .row').filter({hasText: /\+1\d\d%/}).first();
  await best.locator('button').last().click(); await sleep(1800); raw.card = await shot(p, 'card');
  if (COIN) {
    const c = await ctx.newPage(); await c.goto('https://pump.fun/coin/' + COIN, {waitUntil: 'domcontentloaded'}).catch(() => {}); await sleep(6000);
    // the site's own welcome and cookie windows are left out of the picture, not answered
    await c.evaluate(() => { const gone = () => document.querySelectorAll('[role=dialog],[data-radix-portal],[class*=cookie i],[id*=cookie i],[data-state=open][class*=fixed]').forEach(e => e.remove()) || [...document.querySelectorAll('button')].filter(b => /reject all/i.test(b.textContent)).forEach(b => { let e = b; while (e && getComputedStyle(e).position !== 'fixed') e = e.parentElement; e?.remove() }); gone(); setInterval(gone, 200); document.body.style.pointerEvents = 'auto' });
    const r = await p.evaluate(m => chrome.runtime.sendMessage({op: 'buy', mint: m, sol: 1}), COIN); console.log('buy', r.error || 'ok'); await c.bringToFront(); await sleep(6000); raw.site = await shot(c, 'site');
  }

  // ---------------------------------------------------------------- put each one on a 1280 x 800 page with a headline
  const face = (n, f, w) => `@font-face{font-family:${n};font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(EXT, 'fonts', f)).toString('base64')})}`;
  const css = `${face('C', 'chakra-700.woff2', 700)}${face('C', 'chakra-500.woff2', 500)}*{box-sizing:border-box;margin:0}body{background:#10130c;color:#f3f6e9;font:500 22px C;overflow:hidden;position:relative}h1{font-size:50px;line-height:1.08;letter-spacing:-.01em}h1 b,.logo b{color:#b9f227}p{color:#a9ae9b}.logo{display:flex;align-items:center;gap:14px;font-weight:700}`;
  const logo = n => `<div class="logo" style="font-size:${n}px"><img src="${data(path.join(EXT, 'icons/128.png'))}" width="${n * 1.5}">Larping</div>`, draw = await ctx.newPage();
  const make = async (name, w, h, body, more = '') => {
    await draw.setViewportSize({width: w, height: h}); await draw.setContent(`<style>${css}body{width:${w}px;height:${h}px}${more}</style>${body}`); await draw.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())])); await sleep(200);
    await draw.screenshot({path: path.join(OUT, name + '.png'), scale: 'css'});
  };
  /** box: [left, top, width] of the picture's part to show, in the 1280 x 800 page it came from */
  const slide = (name, head, sub, file, [x, y, w] = [0, 0, 1280], note = 'Sample results') => { const W = 1088, k = W / w; return make(name, 1280, 800, `<div style="position:absolute;left:96px;right:96px;top:44px;display:flex;justify-content:space-between;align-items:flex-start"><div><h1>${head}</h1><p style="margin-top:10px">${sub}</p></div>${logo(26)}</div>
    <div style="position:absolute;left:96px;top:196px;width:${W}px;height:620px;overflow:hidden;border:1px solid #39402c;border-bottom:0"><img src="${data(file)}" style="position:absolute;width:${1280 * k}px;left:${-x * k}px;top:${-y * k}px"></div>${note ? `<div style="position:absolute;right:96px;bottom:14px;font-size:14px;padding:4px 10px;background:#10130cdd;color:#a9ae9b">${note}</div>` : ''}`) };
  if (raw.site) await slide('1-trade', 'Trade memecoins with <b>play money</b>', 'Live prices, next to the coin you have open', raw.site, [490, 366, 650], 'Shown on Pump.fun. Not affiliated.');
  await slide('2-pnl-card', 'Share your <b>paper</b> wins', 'PnL cards with your pick of background', raw.card, [200, 92, 880]);
  await slide('3-portfolio', 'See how you are <b>really</b> doing', 'Win rate, best coin, average hold and fees', raw.folio);
  await slide('4-calendar', 'Every day on your <b>PnL calendar</b>', 'Spot your good days and your bad habits', raw.cal, [200, 92, 880]);
  const art = `<img src="data:image/webp;base64,${fs.readFileSync(path.join(EXT, 'art/1.webp')).toString('base64')}" style="position:absolute;right:0px;top:0;height:100%;-webkit-mask:linear-gradient(90deg,#0000,#000 45%)">`;
  await make('promo-440x280', 440, 280, `${art.replace('right:0px', 'right:-62px')}<div style="position:absolute;left:24px;top:88px">${logo(33)}<p style="margin-top:14px;font-size:19px;color:#f3f6e9">Memecoin<br>paper trading</p></div>`);
  await make('promo-1400x560', 1400, 560, `${art}<div style="position:absolute;left:96px;top:160px">${logo(84)}<p style="margin-top:26px;font-size:36px;color:#f3f6e9">Memecoin paper trading<br>at live prices</p></div>`);
  await ctx.close(); fs.rmSync(RAW, {recursive: true});
})().catch(e => { console.error(e); process.exit(1) });
