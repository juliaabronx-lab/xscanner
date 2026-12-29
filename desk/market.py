"""Live market data. One background loop prices every token someone is watching or has an order on, 50 per request, so the
number of upstream calls does not grow with the number of visitors. Source: Jupiter; DexScreener takes over if it stops answering."""
from __future__ import annotations

import logging
import os
import re
import threading
import time
import urllib.parse
from typing import Callable, Iterable, Optional

import net
import safety
import trader

from .engine import Quote, num

log = logging.getLogger("desk.market")
SOL = "So11111111111111111111111111111111111111112"
MINT_RE = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
KEY = os.environ.get("JUP_API_KEY", "").strip()                       # optional: moves calls to the keyed gateway
JUP = "https://api.jup.ag" if KEY else "https://lite-api.jup.ag"
HEADERS = {"User-Agent": "Mozilla/5.0 (paper trading simulator)", "Accept": "application/json", **({"x-api-key": KEY} if KEY else {})}
TICK_S = float(os.environ.get("DESK_TICK_S", "1.5"))
BATCH = 50
WANT_S = 20            # keep pricing a token this long after the last person asked
TRADE_AGE_S = 4        # refetch before a fill when the price is older than this
MAX_AGE_S = 20         # never fill on a price older than this
TF = {"1s": ("1_SECOND", 1), "15s": ("15_SECOND", 15), "1m": ("1_MINUTE", 60), "5m": ("5_MINUTE", 300), "15m": ("15_MINUTE", 900),
      "1h": ("1_HOUR", 3600), "4h": ("4_HOUR", 14400), "1d": ("1_DAY", 86400)}

_px: dict[str, dict] = {}        # mint -> {px, liq, t}
_info: dict[str, tuple] = {}     # mint -> (t, token)
_want: dict[str, float] = {}
_lock = threading.Lock()
_state = {"ok": 0.0, "source": None, "started": False}


def _get(url: str, fresh_s: float, timeout: float = 6, scope: str = "desk"):
    return net.get_json(url, timeout=timeout, headers=HEADERS, fresh_s=fresh_s, errors="raise", scope=scope)


def valid(mint) -> bool:
    return isinstance(mint, str) and MINT_RE.fullmatch(mint) is not None


def _put(mint: str, px, liq, t: float) -> None:
    px, liq = num(px), num(liq)
    if not px or px <= 0: return
    old = _px.get(mint) or {}
    # One reading 3x away from the last one is often a bad tick. Wait for a second reading before stops and fills can see it.
    if old and t - old["t"] < 10 and not old["px"] / 3 < px < old["px"] * 3 and not old.get("odd"):
        old["odd"] = True
        return
    _px[mint] = {"px": px, "liq": liq if liq and liq > 0 else old.get("liq"), "t": t}
    if len(_px) > 5000:
        for m in sorted(_px, key=lambda m: _px[m]["t"])[:1500]: _px.pop(m, None)


def refresh(mints: Iterable[str]) -> None:
    mints = list(dict.fromkeys([SOL, *mints]))
    for i in range(0, len(mints), BATCH):
        part = mints[i:i + BATCH]
        now = time.time()
        try:
            d = _get(f"{JUP}/price/v3?ids=" + ",".join(part), fresh_s=0.9)
            if not isinstance(d, dict): raise net.UpstreamError(None, "unexpected answer")
            with _lock:
                for m in part:
                    r = d.get(m)
                    if isinstance(r, dict): _put(m, r.get("usdPrice"), r.get("liquidity"), now)
            _state.update(ok=now, source="jupiter")
        except Exception as e:
            log.info("price batch failed: %s", safety.err_name(e))
            _dexscreener([m for m in part if now - (_px.get(m) or {}).get("t", 0) > 6])


def _dexscreener(mints: list[str]) -> None:
    for i in range(0, len(mints), 30):
        part = mints[i:i + 30]
        try:
            pairs = _get("https://api.dexscreener.com/tokens/v1/solana/" + ",".join(part), fresh_s=3)
        except Exception:
            continue
        now = time.time()
        with _lock:
            for m in part:
                p = trader.best_pair(pairs if isinstance(pairs, list) else [], m)
                if p: _put(m, trader.pair_price_usd(p, m), (p.get("liquidity") or {}).get("usd"), now)
        _state.update(ok=now, source="dexscreener")


def watch(*mints: str) -> None:
    now = time.time()
    for m in mints:
        _want[m] = now


def quote(mint: str, max_age: float = MAX_AGE_S) -> Optional[Quote]:
    now = time.time()
    r, s = _px.get(mint), _px.get(SOL)
    if not r or not s or now - r["t"] > max_age or now - s["t"] > 120:
        return None
    return Quote(r["px"], s["px"], r["liq"])


def quotes(mints: Iterable[str], max_age: float = MAX_AGE_S) -> dict[str, Quote]:
    return {m: q for m in mints if (q := quote(m, max_age))}


def fresh_quote(mint: str) -> Optional[Quote]:
    """A price for a fill: recent, or fetched right now."""
    watch(mint)
    q = quote(mint, TRADE_AGE_S)
    if q: return q
    refresh([mint])
    return quote(mint)


def token(t: dict) -> Optional[dict]:
    """The fields the page needs from a Jupiter token record. Names and links are chosen by strangers, so they are cleaned."""
    if not isinstance(t, dict) or not valid(t.get("id")): return None
    px, mc = num(t.get("usdPrice")), num(t.get("mcap"))
    au, s5, s1, s24 = (t.get(k) or {} for k in ("audit", "stats5m", "stats1h", "stats24h"))
    vol = lambda s: (num(s.get("buyVolume")) or 0) + (num(s.get("sellVolume")) or 0) if s else None
    out = {"mint": t["id"], "symbol": safety.clean_text(t.get("symbol"), 16) or "?", "name": safety.clean_text(t.get("name"), 48) or "", "icon": safety.clean_url(t.get("icon")) or "",
           "px": px, "mc": mc, "liq": num(t.get("liquidity")), "supply": num(t.get("circSupply")) or (mc / px if mc and px else None),
           "holders": t.get("holderCount"), "top10": num(au.get("topHoldersPercentage")), "mint_off": au.get("mintAuthorityDisabled"), "freeze_off": au.get("freezeAuthorityDisabled"),
           "dev_pct": num(au.get("devBalancePercentage")), "pc5": num(s5.get("priceChange")), "pc1": num(s1.get("priceChange")), "pc24": num(s24.get("priceChange")),
           "v1": vol(s1), "v24": vol(s24), "launchpad": safety.clean_text(t.get("launchpad"), 24), "created": (t.get("firstPool") or {}).get("createdAt") or t.get("createdAt"),
           "links": {k: u for k in ("twitter", "telegram", "website") if (u := safety.clean_url(t.get(k)))}}
    now = time.time()
    with _lock:
        _info[out["mint"]] = (now, out)
        if len(_info) > 5000:
            for m in sorted(_info, key=lambda m: _info[m][0])[:1500]: _info.pop(m, None)
    return out


def memecoin(t) -> bool:
    """The boards also carry stocks, wrapped coins and DeFi tokens. Keep launchpad coins and those tagged as memes."""
    if not isinstance(t, dict): return False
    tags = set(t.get("tags") or [])
    return bool("meme" in tags or t.get("launchpad")) and not tags & {"stocks", "rwa", "defi", "stable"}


LISTS = {"trending": "toptrending/1h", "hot": "toptrending/5m", "volume": "toptraded/1h", "new": "recent"}


def board(kind: str) -> list[dict]:
    rows = _get(f"{JUP}/tokens/v2/{LISTS[kind]}" + ("" if kind == "new" else "?limit=100"), fresh_s=5 if kind == "new" else 12)
    out = [t for r in rows if memecoin(r) and (t := token(r))] if isinstance(rows, list) else []
    return [t for t in out if t["px"] and t["mc"]][:50]


def search(q: str) -> list[dict]:
    rows = _get(f"{JUP}/tokens/v2/search?query=" + urllib.parse.quote(q), fresh_s=15)
    return [t for r in rows if (t := token(r)) and t["px"]][:20] if isinstance(rows, list) else []


def info(mint: str, max_age: float = 20) -> Optional[dict]:
    hit = _info.get(mint)
    if hit and time.time() - hit[0] < max_age: return hit[1]
    try:
        rows = _get(f"{JUP}/tokens/v2/search?query={mint}", fresh_s=10)
        for r in rows if isinstance(rows, list) else []:
            if isinstance(r, dict) and r.get("id") == mint: return token(r)
    except Exception as e:
        log.info("token info failed: %s", safety.err_name(e))
    return hit[1] if hit else None


def candles(mint: str, tf: str) -> list[dict]:
    name, sec = TF[tf]
    slot = 3 if sec < 60 else 10 if sec == 60 else 20
    to = int(time.time() // slot * slot + slot) * 1000          # same URL for everyone inside the slot, so one upstream call
    d = _get(f"https://datapi.jup.ag/v2/charts/{mint}?interval={name}&to={to}&candles=300&type=price", fresh_s=slot, scope="chart")
    out = {}
    for k in (d.get("candles") or []) if isinstance(d, dict) else []:
        o, h, l, c = (num(k.get(x)) for x in ("open", "high", "low", "close"))
        if o and h and l and c and k.get("time"): out[int(k["time"])] = {"t": int(k["time"]), "o": o, "h": h, "l": l, "c": c, "v": num(k.get("volume")) or 0}
    return [out[t] for t in sorted(out)]


def start(on_tick: Callable[[], None], order_mints: Callable[[], Iterable[str]]) -> None:
    if _state["started"]: return
    _state["started"] = True

    def loop():
        while True:
            t0 = time.time()
            try:
                for m in [m for m, t in list(_want.items()) if t0 - t > WANT_S]: _want.pop(m, None)
                need = list(dict.fromkeys([*order_mints(), *_want]))
                if need:
                    refresh(need)
                    on_tick()
            except Exception:
                log.exception("market loop")
            batches = max(1, (len(_want) + BATCH) // BATCH)
            time.sleep(max(0.2, TICK_S * batches - (time.time() - t0)))
    threading.Thread(target=loop, name="desk-market", daemon=True).start()


def health() -> dict:
    s = _px.get(SOL)
    return {"source": _state["source"], "sol_usd": s and s["px"], "last_ok_s": round(time.time() - _state["ok"], 1) if _state["ok"] else None, "watching": len(_want)}
