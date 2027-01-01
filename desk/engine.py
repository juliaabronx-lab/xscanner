"""Paper trading rules. Pure functions over a plain dict ("book"): no I/O, no clock, no price lookups.

The server passes in every price. Nothing here trusts a number a browser chose, except the size of a trade.

Amounts are paper SOL. Prices are USD per token. `Quote` carries the token price, the SOL price and the pool liquidity.

Fills move the price like a constant-product pool does: with half the pool's liquidity on the SOL side, buying for
`u` dollars costs `px * (1 + u / side)` per token on average, and selling receives `px / (1 + u / side)`.
"""
from __future__ import annotations

import copy
import math
import uuid
from datetime import datetime, timezone
from typing import NamedTuple, Optional

PRACTICE, HARD = "practice", "hard"
MODES = (PRACTICE, HARD)
START_SOL = 10.0
MIN_START, MAX_START = 0.1, 100_000.0
CLAIM_SOL = 1.0
CLAIM_EVERY_S = 24 * 3600
MIN_TRADE = 0.01
MAX_POSITIONS, MAX_ORDERS, MAX_CLOSED, MAX_DAYS, MAX_SEEN = 40, 60, 300, 400, 60
CURVE_SIDE_SOL = 30.0          # SOL side assumed when a pool reports no liquidity (a new pump.fun curve starts near this)
DUST = 1e-9

DEFAULTS = {"priority_sol": 0.001, "fee_pct": 1.0, "max_impact_pct": 15.0, "auto_tp_pct": 0.0, "auto_sl_pct": 0.0,
            "buys": [0.1, 0.25, 0.5, 1.0], "sells": [25, 50, 75, 100]}
# Hard mode keeps the costs fixed, so results there are comparable.
LOCKED_IN_HARD = ("priority_sol", "fee_pct")
RANGES = {"priority_sol": (0, 0.1), "fee_pct": (0, 5), "max_impact_pct": (0.5, 90), "auto_tp_pct": (0, 100_000), "auto_sl_pct": (0, 95)}
ORDER_TYPES = ("limit", "tp", "sl", "trail")


class Reject(Exception):
    """A clear reason, safe to show to the person."""


class Quote(NamedTuple):
    px: float
    sol: float
    liq: Optional[float] = None


def num(v) -> Optional[float]:
    if isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _r(v: float) -> float:
    return float(f"{v:.12g}")


def new_book(mode: str, now: float, start: float = START_SOL) -> dict:
    cash = float(start) if mode == PRACTICE else 0.0
    return {"v": 1, "ver": 1, "mode": mode, "epoch": 0, "cash": cash, "reserved": 0.0, "funded": cash, "realized": 0.0, "fees": 0.0,
            "wins": 0, "losses": 0, "won": 0.0, "lost": 0.0, "peak": 0.0, "drawdown": 0.0, "held_s": 0,
            "positions": {}, "orders": [], "closed": [], "daily": {}, "seen": [], "last_claim": 0,
            "settings": copy.deepcopy(DEFAULTS), "created": int(now)}


def _check_quote(q: Quote) -> None:
    if not q or not q.px or q.px <= 0 or not q.sol or q.sol <= 0:
        raise Reject("There is no live price for this token right now. Try again in a moment.")


def _side_usd(q: Quote) -> float:
    return q.liq / 2 if q.liq and q.liq > 0 else CURVE_SIDE_SOL * q.sol


def worth(v: float, own: float, side: float) -> float:
    """What a sale brings in SOL before fees: the pool as it would be with our own buy in it, never above the chart price."""
    if side <= 0 or v <= 0:
        return v
    x = side + max(0.0, own)
    return min(v, x * (1 - 1 / (1 + v * x / (side * side))))


def _costs(book: dict, sol: float) -> tuple[float, float]:
    s = book["settings"]
    pri = min(s["priority_sol"], sol)
    return pri, (sol - pri) * s["fee_pct"] / 100


def preview_buy(book: dict, sol: float, q: Quote) -> dict:
    _check_quote(q)
    pri, fee = _costs(book, sol)
    usd = (sol - pri - fee) * q.sol
    if usd <= 0:
        raise Reject("That amount is smaller than the fees.")
    return {"qty": usd / q.px, "fill": q.px, "impact_pct": 0.0, "push_pct": usd / _side_usd(q) * 100, "fees": pri + fee}


def preview_sell(book: dict, qty: float, q: Quote, own: float = 0.0) -> dict:
    _check_quote(q)
    v = qty * q.px / q.sol
    gross = worth(v, own, _side_usd(q) / q.sol)
    fill = q.px * gross / v if v > 0 else q.px
    pri, fee = _costs(book, gross)
    return {"sol": gross - pri - fee, "gross": gross, "fill": fill, "impact_pct": (1 - fill / q.px) * 100, "fees": pri + fee}


def _too_much_impact(book: dict, pct: float) -> None:
    cap = book["settings"]["max_impact_pct"]
    if pct > cap:
        raise Reject(f"This trade would move the price {pct:.1f}%, over your {cap:g}% limit. Use a smaller size, or raise the limit in settings.")


def _trade(book, side, kind, token, now, **kw) -> dict:
    return {"id": uuid.uuid4().hex[:16], "ts": int(now), "epoch": book["epoch"], "side": side, "kind": kind, "mint": token["mint"],
            "symbol": token.get("symbol") or "?", **{k: (_r(v) if isinstance(v, float) else v) for k, v in kw.items()}}


def buy(book: dict, token: dict, sol, q: Quote, now: float, *, kind="market", funded=False) -> dict:
    sol = num(sol)
    if sol is None or sol < MIN_TRADE:
        raise Reject(f"The smallest buy is {MIN_TRADE} SOL.")
    if not funded and sol > book["cash"] + DUST:
        raise Reject("You don't have enough free paper SOL for this buy.")
    mint = token["mint"]
    pos = book["positions"].get(mint)
    if pos is None and len(book["positions"]) >= MAX_POSITIONS:
        raise Reject(f"You can hold {MAX_POSITIONS} tokens at once. Close one first.")
    p = preview_buy(book, sol, q)
    _too_much_impact(book, p["push_pct"])
    if funded:
        book["reserved"] = _r(max(0.0, book["reserved"] - sol))
    else:
        book["cash"] = _r(max(0.0, book["cash"] - sol))
    if pos is None:
        pos = book["positions"][mint] = {"mint": mint, "symbol": token.get("symbol") or "?", "name": token.get("name") or "", "icon": token.get("icon") or "",
                                         "supply": token.get("supply"), "qty": 0.0, "cost": 0.0, "avg": 0.0, "bought": 0.0, "sold": 0.0, "opened": int(now)}
    paid_px = sol * q.sol / p["qty"]                     # entry price including fees, so break-even is really break-even
    pos["avg"] = _r((pos["avg"] * pos["qty"] + paid_px * p["qty"]) / (pos["qty"] + p["qty"]))
    pos["qty"] = _r(pos["qty"] + p["qty"])
    pos["gc"] = _r(pos.get("gc", pos["cost"]) + sol - p["fees"])
    pos["cost"] = _r(pos["cost"] + sol)
    pos["bought"] = _r(pos["bought"] + sol)
    book["fees"] = _r(book["fees"] + p["fees"])
    _auto_exits(book, pos, now)
    return _trade(book, "buy", kind, token, now, qty=p["qty"], sol=sol, px=q.px, fill=p["fill"], impact_pct=p["impact_pct"], fees=p["fees"], sol_usd=q.sol)


def sell(book: dict, mint: str, q: Quote, now: float, *, pct=None, qty=None, kind="market") -> dict:
    pos = book["positions"].get(mint)
    if not pos:
        raise Reject("You don't hold this token.")
    if qty is None:
        pct = num(pct)
        if pct is None or not 0 < pct <= 100:
            raise Reject("Choose between 1% and 100% to sell.")
        qty = pos["qty"] if pct >= 100 else pos["qty"] * pct / 100
    qty = min(qty, pos["qty"])
    if pos["qty"] - qty <= pos["qty"] * 1e-9:
        qty = pos["qty"]
    own = pos.get("gc", pos["cost"])
    p = preview_sell(book, qty, q, own)
    share = qty / pos["qty"]
    pos["gc"] = _r(own - own * share)
    cost = pos["cost"] * share
    pnl = p["sol"] - cost
    pos["qty"], pos["cost"], pos["sold"] = _r(pos["qty"] - qty), _r(pos["cost"] - cost), _r(pos["sold"] + p["sol"])
    book["cash"] = _r(book["cash"] + p["sol"])
    book["fees"] = _r(book["fees"] + p["fees"])
    book["realized"] = _r(book["realized"] + pnl)
    book["peak"] = max(book["peak"], book["realized"])
    book["drawdown"] = _r(max(book["drawdown"], book["peak"] - book["realized"]))
    day = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
    book["daily"][day] = _r(book["daily"].get(day, 0.0) + pnl)
    for old in sorted(book["daily"])[:-MAX_DAYS]:
        del book["daily"][old]
    t = _trade(book, "sell", kind, pos, now, qty=qty, sol=p["sol"], px=q.px, fill=p["fill"], impact_pct=p["impact_pct"], fees=p["fees"],
               sol_usd=q.sol, cost=cost, pnl=pnl, pnl_pct=(pnl / cost * 100 if cost > 0 else 0.0))
    if qty > 0 and share == 1:
        _close(book, pos, now)
    return t


def _close(book, pos, now) -> None:
    pnl = pos["sold"] - pos["bought"]
    if pnl > 0:
        book["wins"] += 1; book["won"] = _r(book["won"] + pnl)
    else:
        book["losses"] += 1; book["lost"] = _r(book["lost"] - pnl)
    held = max(0, int(now) - pos["opened"])
    book["held_s"] += held
    book["closed"].append({"id": uuid.uuid4().hex[:12], "mint": pos["mint"], "symbol": pos["symbol"], "icon": pos["icon"], "bought": pos["bought"], "sold": pos["sold"],
                           "pnl": _r(pnl), "pnl_pct": _r(pnl / pos["bought"] * 100 if pos["bought"] else 0.0), "opened": pos["opened"], "closed": int(now)})
    del book["closed"][:-MAX_CLOSED]
    del book["positions"][pos["mint"]]
    book["orders"] = [o for o in book["orders"] if o["mint"] != pos["mint"] or o["side"] == "buy"]


# ---------------------------------------------------------------- orders

def _order(side, type_, tok, now, **kw) -> dict:
    return {"id": uuid.uuid4().hex[:12], "side": side, "type": type_, "mint": tok["mint"], "symbol": tok.get("symbol") or "?",
            "icon": tok.get("icon") or "", "created": int(now), **kw}


def _auto_exits(book, pos, now) -> None:
    """Refresh the automatic take profit / stop loss after a buy, measured from the new average entry."""
    s = book["settings"]
    book["orders"] = [o for o in book["orders"] if not (o.get("auto") and o["mint"] == pos["mint"])]
    for type_, pct, px in (("tp", s["auto_tp_pct"], pos["avg"] * (1 + s["auto_tp_pct"] / 100)), ("sl", s["auto_sl_pct"], pos["avg"] * (1 - s["auto_sl_pct"] / 100))):
        if pct > 0 and len(book["orders"]) < MAX_ORDERS:
            book["orders"].append(_order("sell", type_, pos, now, px=_r(px), pct=100.0, qty=None, auto=True))


def place(book: dict, token: dict, req: dict, q: Quote, now: float) -> dict:
    """req: {side, type, px | trail_pct, sol | pct}. Buys reserve their SOL; sells may overlap (a stop and a target)."""
    _check_quote(q)
    side, type_ = req.get("side"), req.get("type")
    if side not in ("buy", "sell") or type_ not in ORDER_TYPES or (side == "buy" and type_ != "limit") or (side == "sell" and type_ == "limit"):
        raise Reject("That order type is not supported.")
    if len(book["orders"]) >= MAX_ORDERS:
        raise Reject(f"You can have {MAX_ORDERS} open orders. Cancel one first.")
    px = num(req.get("px"))
    if type_ != "trail" and (px is None or px <= 0 or px > 1e12):
        raise Reject("Enter a target price above zero.")
    if side == "buy":
        sol = num(req.get("sol"))
        if sol is None or sol < MIN_TRADE:
            raise Reject(f"The smallest buy is {MIN_TRADE} SOL.")
        if sol > book["cash"] + DUST:
            raise Reject("You don't have enough free paper SOL for this order.")
        preview_buy(book, sol, q)
        book["cash"], book["reserved"] = _r(max(0.0, book["cash"] - sol)), _r(book["reserved"] + sol)
        o = _order("buy", "limit", token, now, px=_r(px), sol=sol, dir="below" if px <= q.px else "above", token={k: token.get(k) for k in ("mint", "symbol", "name", "icon", "supply")})
    else:
        pos = book["positions"].get(token["mint"])
        if not pos:
            raise Reject("You don't hold this token, so there is nothing to sell.")
        pct = num(req.get("pct"))
        if pct is None or not 0 < pct <= 100:
            raise Reject("Choose between 1% and 100% to sell.")
        extra = {}
        if type_ == "tp" and px <= q.px:
            raise Reject("A take profit has to be above the current price.")
        if type_ == "sl" and px >= q.px:
            raise Reject("A stop loss has to be below the current price.")
        if type_ == "trail":
            tr = num(req.get("trail_pct"))
            if tr is None or not 1 <= tr <= 95:
                raise Reject("A trailing stop can follow by 1% to 95%.")
            px, extra = q.px * (1 - tr / 100), {"trail_pct": tr, "high": _r(q.px)}
        o = _order("sell", type_, pos, now, px=_r(px), pct=pct, qty=None if pct >= 100 else _r(pos["qty"] * pct / 100), **extra)
    book["orders"].append(o)
    return o


def cancel(book: dict, oid: str) -> dict:
    o = next((o for o in book["orders"] if o["id"] == oid), None)
    if not o:
        raise Reject("That order is already filled or cancelled.")
    book["orders"].remove(o)
    if o["side"] == "buy":
        book["reserved"], book["cash"] = _r(max(0.0, book["reserved"] - o["sol"])), _r(book["cash"] + o["sol"])
    return o


def _hit(o: dict, px: float) -> bool:
    if o["side"] == "buy":
        return px <= o["px"] if o["dir"] == "below" else px >= o["px"]
    return px >= o["px"] if o["type"] == "tp" else px <= o["px"]


def run_orders(book: dict, quotes: dict[str, Quote], now: float) -> tuple[list[dict], bool]:
    """Fill every triggered order at the price seen now (a gap through a stop fills lower, as it would for real).
    -> (trades, changed)."""
    trades, changed = [], False
    # stops before targets, so one wild tick can never count as the lucky side
    for o in sorted(book["orders"], key=lambda o: {"sl": 0, "trail": 0}.get(o["type"], 1)):
        q = quotes.get(o["mint"])
        if q is None or o not in book["orders"]:
            continue
        if o["type"] == "trail" and q.px > o["high"]:
            o["high"], o["px"], changed = _r(q.px), _r(q.px * (1 - o["trail_pct"] / 100)), True
        if not _hit(o, q.px):
            continue
        try:
            if o["side"] == "buy":
                t = buy(book, o["token"], o["sol"], q, now, kind="limit", funded=True)
                book["orders"] = [x for x in book["orders"] if x["id"] != o["id"]]
            else:
                book["orders"].remove(o)
                t = sell(book, o["mint"], q, now, qty=o["qty"] if o["qty"] is not None else math.inf, kind=o["type"])
            trades.append(t); changed = True
        except Reject as e:
            if o in book["orders"] and o.get("note") != str(e):
                o["note"], changed = str(e), True          # e.g. too much price impact: keep waiting, and say why
    return trades, changed


# ---------------------------------------------------------------- account

def settings(book: dict, raw: dict) -> None:
    s = book["settings"]
    if not isinstance(raw, dict):
        raise Reject("Those settings are not valid.")
    clean = {}
    for k, (lo, hi) in RANGES.items():
        if k not in raw or (book["mode"] == HARD and k in LOCKED_IN_HARD):
            continue
        v = num(raw[k])
        if v is None or not lo <= v <= hi:
            raise Reject(f"{ {'priority_sol': 'Priority fee', 'fee_pct': 'Platform fee', 'max_impact_pct': 'Price impact limit', 'auto_tp_pct': 'Auto take profit', 'auto_sl_pct': 'Auto stop loss'}[k] } must be between {lo:g} and {hi:g}.")
        clean[k] = v
    for k, lo, hi in (("buys", MIN_TRADE, 10_000), ("sells", 1, 100)):
        if k in raw:
            vals = [num(v) for v in raw[k]] if isinstance(raw[k], list) else []
            if len(vals) != 4 or any(v is None or not lo <= v <= hi for v in vals):
                raise Reject(f"Quick {'buy' if k == 'buys' else 'sell'} buttons need four values between {lo:g} and {hi:g}.")
            clean[k] = vals
    s.update(clean)


def reset(book: dict, start, now: float) -> dict:
    if book["mode"] != PRACTICE:
        raise Reject("Hard mode can't be reset.")
    start = num(start)
    if start is None or not MIN_START <= start <= MAX_START:
        raise Reject(f"Choose a balance between {MIN_START:g} and {MAX_START:,.0f} SOL.")
    fresh = new_book(PRACTICE, now, start)
    fresh.update(ver=book["ver"], epoch=book["epoch"] + 1, settings=book["settings"], created=book["created"])
    return fresh


def claim(book: dict, now: float) -> float:
    if book["mode"] != HARD:
        raise Reject("Daily claims are for hard mode.")
    wait = book["last_claim"] + CLAIM_EVERY_S - now
    if book["last_claim"] and wait > 0:
        h, m = divmod(math.ceil(wait / 60), 60)
        raise Reject(f"You can claim again in {h}h {m}m.")
    book["last_claim"] = int(now)
    book["cash"], book["funded"] = _r(book["cash"] + CLAIM_SOL), _r(book["funded"] + CLAIM_SOL)
    return CLAIM_SOL


def view(book: dict, quotes: dict[str, Quote]) -> dict:
    """The book as the page shows it, valued at live prices. An unpriced token is reported, never counted as zero silently."""
    out = {k: v for k, v in book.items() if k not in ("seen", "v")}
    rows, held, open_pnl, missing = [], 0.0, 0.0, 0
    for pos in book["positions"].values():
        q, r = quotes.get(pos["mint"]), dict(pos)
        if q:
            value = worth(pos["qty"] * q.px / q.sol, pos.get("gc", pos["cost"]), _side_usd(q) / q.sol)
            r.update(px=q.px, value=value, pnl=value + pos["sold"] - pos["bought"], open_pnl=value - pos["cost"], open_pct=(value / pos["cost"] - 1) * 100 if pos["cost"] else 0.0)
            held += value; open_pnl += value - pos["cost"]
        else:
            missing += 1; held += pos["cost"]
        rows.append(r)
    n = book["wins"] + book["losses"]
    out.update(positions=rows, equity=book["cash"] + book["reserved"] + held, open_pnl=open_pnl, unpriced=missing, stats={
        "closed": n, "win_rate": book["wins"] / n * 100 if n else None, "profit_factor": book["won"] / book["lost"] if book["lost"] else None,
        "avg_win": book["won"] / book["wins"] if book["wins"] else None, "avg_loss": -book["lost"] / book["losses"] if book["losses"] else None,
        "drawdown": book["drawdown"], "avg_held_s": book["held_s"] / n if n else None})
    return out
