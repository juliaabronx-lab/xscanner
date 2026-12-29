# Larping extension

Paper trading on top of Axiom, GMGN and Pump.fun, with live prices and play money. No server, wallet or sign-up.

- `background.js` is the only place that changes a balance. It runs one action at a time and saves before it answers.
- `lib/engine.js` holds the trading rules, the twin of `desk/engine.py`. `lib/market.js` gets prices. `lib/curve.js` proves which coin an Axiom link belongs to.
- `lib/sites.js` reads the coin from the page address. Nothing depends on a site's layout.
- `lib/theme.js` is the look and `lib/cards.js` the PnL card, share window and calendar, shared by both screens. `art/` holds our own card backgrounds.
- The name is set in `lib/fmt.js` (`BRAND`) and `manifest.json`, the logo in `lib/fmt.js` (`LOGO`) and `icons/`.
- `panel.js` is the panel on the page. `portfolio.*` is the results page.

**Try it:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and pick this folder.
**Test:** `node --test extension/test/engine.test.js` (needs `python3`).
**Package:** `sh extension/pack.sh out.zip`.

A fill waits for the landing time, takes a new price, and adds price impact from the pool's liquidity, the site fee, the pool's own fee, the priority fee and the bribe. It fails if the price moves past the slippage limit. Pump.fun pool fees follow its published tiers approximately. Orders are checked every 1.5 seconds with a trading page open and every 30 seconds otherwise, and only while the browser is running.
