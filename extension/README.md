# Larping extension

Paper trading on top of Axiom, GMGN, Pump.fun and Terminal, with live prices and play money. No server, wallet or sign-up.

- `background.js` is the only place that changes a balance. It runs one action at a time and saves before it answers.
- `lib/engine.js` holds the trading rules, the twin of `desk/engine.py`. `lib/market.js` gets prices. `lib/curve.js` proves which coin an Axiom link belongs to.
- `bridge.js` runs in the page itself, to read the last price from the site's TradingView chart and draw your trades on it.
- `lib/sites.js` reads the coin from the page address. Nothing depends on a site's layout.
- `lib/theme.js` is the look and `lib/cards.js` the PnL card, share window and calendar, shared by both screens. `art/` holds our own card backgrounds. `TD.LOOKS` lists the looks for the PnL card, calendar, bar and portfolio (Armory is the default). The trade panel always keeps its original layout; settings change its background color (`tint()` in `panel.js`). `tools/card-art.*` drew the newer card backgrounds.
- `TD.cur` in `lib/fmt.js` is the display currency; amounts stay in paper SOL and prices in US dollars until shown. Rates come daily from the fawazahmed0 currency list, with `lib/rates.json` as the starting copy.
- `tracker.js` is the callout list at the side of the page, `lib/calls.js` reads it from GMGN's [Callout API](https://docs.gmgn.ai/index/gmgn-callout-openapi), and `callouts.*` is where a person saves their own free GMGN key. GMGN's terms (14.9) don't allow an extension to read their website's own feed, so that is never used. Its API has GMGN callouts only. Pump.fun's API costs $10 a month and needs a server, and no official callout API was found for Axiom or Fomo (checked 2 January 2027).
- Fonts in `fonts/`: Geist, Chakra Petch and Onest, all under the SIL Open Font License 1.1; their notices are in `fonts/OFL.txt`.
- The name is set in `lib/fmt.js` (`BRAND`) and `manifest.json`, the logo in `lib/fmt.js` (`LOGO`) and `icons/`.
- `panel.js` is the panel on the page. `portfolio.*` is the results page.

**Try it:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and pick this folder.
**Test:** `node --test extension/test/engine.test.js` (needs `python3`).
**Package:** `sh extension/pack.sh out.zip`.

The panel follows the price the open page shows, from its chart or its tab title, as long as it agrees with Jupiter within 50%. Without one it uses Jupiter, about 1.5 seconds old. DexScreener is a last resort because it can trail a fast coin.

A coin's PnL follows the price, before fees, unless "Count fees in PnL" is on. The balance, calendar and totals always include fees.

A fill waits for the landing time (shorter with bigger tips), takes a new price, and adds the site fee, the pool's own fee, the priority fee and the bribe. A sale brings the chart price, except when a position has grown large next to its pool; then it brings less, and the PnL shows that lower amount all along (`worth` in `lib/engine.js`). It fails if the price moves past the slippage limit. Pump.fun pool fees follow its published tiers approximately. Orders are checked every 1.5 seconds with a trading page open and every 30 seconds otherwise, and only while the browser is running.

## Updates

A copy loaded from a folder looks at its own `manifest.json` every 30 seconds. When the version there is higher, it waits for any trade to finish and restarts, and open coin pages refresh when they are out of sight or quiet. Copy `manifest.json` last, so it never restarts on half an update. Developer mode has to stay on. The Chrome Web Store copy skips all this, because Chrome updates it.
