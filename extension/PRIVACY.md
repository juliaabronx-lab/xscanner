# Larping privacy policy

Last updated: 2 January 2027

Larping is a browser extension for paper trading. It has no server, no accounts and no analytics. The developer never receives your data, and nothing is sold.

- **Kept in your browser:** paper balances, positions, orders, trades, settings and any picture you add as a card background. Removing the extension deletes them. You can save a copy yourself with Portfolio > Backup.
- **Sent to price services:** the addresses of coins and pools you open or hold go to Jupiter (jup.ag) and DexScreener (dexscreener.com) to get prices, coin details and charts. Like any website, they also see your IP address. Coin pictures load from the addresses those services list, so those picture hosts see your IP address too.
- **Currency rates:** a public list of exchange rates is downloaded a few times a day from jsDelivr, or Cloudflare Pages as a backup. Nothing about you or your trades is sent, but they see your IP address.
- **Callouts, only if you connect GMGN:** the key you make on GMGN is kept in your browser and sent only to GMGN's API (openapi.gmgn.ai) to download the latest callouts while the callout list is open. GMGN also sees your IP address. The key is left out of backups, and Disconnect or removing the extension deletes it. Prices of the listed coins are looked up at the price services above.
- **Read from pages:** on Axiom, GMGN, Pump.fun and Terminal only, Larping reads the page address to find the coin, and the tab title and price chart to match the price shown. It can draw your paper trades on that chart. On Axiom it may also look in the page for coin addresses to match a pool to its coin, and may send a few of them to Jupiter to check the match.
- **Never touched:** wallets, private keys, passwords, or your real orders and balances.

## How the data is used

The use of information received from Chrome APIs and from web pages complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements. Data is used only to show prices and run your paper trades. It is not used for advertising or credit decisions, and no person reads it.

## Changes and contact

Changes to this policy appear on this page with a new date. Questions: [open an issue](https://github.com/juliaabronx-lab/xscanner/issues), or write to the contact address on Larping's Chrome Web Store page.
