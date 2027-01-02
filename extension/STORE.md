# Chrome Web Store submission

Copy each part into the matching box in the [developer dashboard](https://chrome.google.com/webstore/devconsole). Pictures are made by `tools/store-shots.cjs`.

## Store listing tab

**Name and summary** come from `manifest.json`.

**Description**

Practise memecoin trading on the sites you already use, at live prices, with play money. Larping adds a paper trading panel next to the coin you have open, so you can learn without risking anything.

TRADE LIKE IT'S REAL
- One-click buy and sell buttons in a panel that follows the coin you open
- Three presets, each with its own amounts, slippage, priority fee and bribe
- Limit buys, take profits, stop losses and trailing stops
- Fills include fees, landing time and slippage limits, so results are closer to real trading

FOLLOW CALLOUTS
- See the latest GMGN callouts at the side of the page, with the price since each call
- Needs your own free GMGN key

SEE HOW YOU ARE DOING
- Your entries and exits marked on the site's own chart, where the chart allows it
- A portfolio with your win rate, best coin, average hold and a PnL calendar
- PnL cards you can customize and share, always marked as paper trades
- Amounts in SOL or more than 150 currencies

TWO WAYS TO PLAY
- Practice: start with any balance, add more or reset whenever you like
- Hard: 1 paper SOL a day and no resets

PRIVATE
- No wallet, no sign-up, no analytics. Your trades stay in your browser.

Works with Solana coins on Axiom, GMGN, Pump.fun and Terminal. Orders are checked only while your browser is running.

All trades are simulated. Paper results don't predict real ones. The trading sites' own buttons still use real money. Not affiliated with or endorsed by any of the sites above. Not financial advice.

**Category:** Tools
**Language:** English
**Support URL:** https://github.com/juliaabronx-lab/xscanner/issues
**Homepage URL:** leave empty until there is a website
**Mature content:** no

## Privacy tab

**Single purpose:** Practise trading Solana memecoins with play money while viewing coins on Axiom, GMGN, Pump.fun and Terminal.

**Why each permission is needed**

- `storage`: keeps the paper balance, trades and settings in the browser.
- `alarms`: checks waiting paper orders every 30 seconds when no trading page is open.
- `notifications`: says when a paper order fills.
- Host permissions: the content scripts run only on Axiom, GMGN, Pump.fun and Terminal. They read which coin is open and the price shown, and add the paper trading panel, the portfolio window and the trade marks on the chart. Requests to Jupiter and DexScreener fetch live prices and coin details.

- Optional host permission `openapi.gmgn.ai`: asked for only when a person connects their own GMGN key, to download the public callouts shown in the callout list.

**Remote code:** No. All code is in the package. Only price, currency and callout data is downloaded.

**Data collected:** tick "Web history" (the address of the coin page that is open is used to ask for its price) and "Website content" (the price and coin addresses shown on the page). Also tick "Authentication information" (the GMGN key a person may choose to save; it goes only to GMGN). Tick nothing else. Then tick all three statements: not sold, not used for unrelated purposes, not used for creditworthiness.

**Privacy policy URL:** https://github.com/juliaabronx-lab/xscanner/blob/main/extension/PRIVACY.md (works once this is on `main`)

## Test instructions tab

No account or wallet is needed.
1. Open pump.fun and click any coin. The Larping panel appears on the page.
2. Press 0.1 under Buy. A paper position opens after about a second.
3. Press 100% under Sell to close it.
4. Click the Larping icon in the toolbar to see the portfolio.
No real order is ever sent.

## Distribution tab

Free, public, all regions.

## After publishing

- The dashboard shows installs, uninstalls and weekly users. Larping itself sends no usage data.
- Every update goes through review. Raise the version, run `sh extension/pack.sh`, and upload the new file.
- Adding a new website to `manifest.json` later makes Chrome switch Larping off for everyone until they accept it, so avoid that.
