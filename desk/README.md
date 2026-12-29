# TrenchDojo

A memecoin paper trading website: live Solana prices, play money, no sign-up and no wallet connection. It is separate from xScanner and shares only helper modules (`net`, `safety`, `accounts`, `trader`), fonts and the chart library. The name comes from `DESK_BRAND`, so it can be changed without touching code.

## Run

    pip install -r requirements.txt
    uvicorn desk.app:app --host 0.0.0.0 --port 8000

Tests: `python -m pytest tests/test_desk.py` (no network needed).

## How it works

- `engine.py`: all trading rules as pure functions (fills, price impact, fees, orders, hard mode, statistics).
- `market.py`: one background loop prices every watched token in batches of 50. Jupiter first, DexScreener if it stops answering.
- `store.py`: wallets, books and trades in Postgres or SQLite.
- `app.py`: the API, plus the worker that fills orders after every price update.
- `web/`: the page, with no build step.

**Prices are decided by the server.** The browser sends only a coin and a size. Without a price under 20 seconds old, nothing fills.

**Fills** use pool depth: buying `u` dollars against a pool with `side` dollars of SOL costs `price * (1 + u / side)`. A stop that is jumped over fills at the lower price actually seen. When a pool reports no liquidity, 30 SOL per side is assumed.

**Wallets** are a random code in an HttpOnly cookie. Only its hash is stored; the same code recovers the wallet elsewhere.

## Hosting

`render.yaml` here describes a Render web service and database. Things that matter:

- Use an instance that **does not sleep**: orders are filled by this process, so a sleeping server fills nothing.
- Run **one** instance with one worker. Books are cached in memory.
- Set `DATABASE_URL` to a lasting Postgres. Without it, data sits in a local file that most hosts erase on restart.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | Postgres address |
| `DESK_BRAND` | Name shown on the site |
| `JUP_API_KEY` | Optional Jupiter key; moves price calls from the keyless address, which Jupiter plans to retire, to `api.jup.ag` |
| `DESK_TICK_S` | Seconds between price updates (default 1.5; use 3 or more with a free Jupiter key) |
