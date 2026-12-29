"""TrenchDojo web app.  Run: uvicorn desk.app:app --host 0.0.0.0 --port $PORT

One process only: books are cached in memory and orders run in a background thread here."""
from __future__ import annotations

import copy
import csv
import io
import json
import logging
import os
import threading
import time
from html import escape
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware

import accounts
import safety

from . import engine, market, store
from .engine import Reject

log = logging.getLogger("desk")
BRAND = os.environ.get("DESK_BRAND", "TrenchDojo").strip() or "TrenchDojo"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "desk", "web")
COOKIE = "pt_wallet"
VERSION = "1"
_LIM = accounts.Limiter()
LIMITS = {"write": (60, 60), "read": (400, 60), "new": (20, 3600), "restore": (10, 600)}
ORDER_MAX_AGE_S = 6

app = FastAPI(title=BRAND, docs_url=None, redoc_url=None, openapi_url=None)
_store: Optional[store.Store] = None
_store_lock = threading.Lock()


def db() -> store.Store:
    global _store
    with _store_lock:
        if _store is None: _store = store.from_env()
        return _store


# ---------------------------------------------------------------- middleware

CSP = "; ".join(["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:", "font-src 'self'",
                 "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"])


@app.middleware("http")
async def _guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and path != "/api/health":
        who = safety.client_key(request.headers, request.client.host if request.client else None)
        write = request.method not in ("GET", "HEAD")
        if write and (safety.cross_site(request.headers) or request.headers.get("x-desk") != "1"):
            return JSONResponse({"error": "This request came from another site."}, status_code=403)
        kind = "write" if write else "read"
        if not _LIM.hit(f"{kind}:{who}", *LIMITS[kind]):
            return JSONResponse({"error": "Too many requests. Wait a few seconds."}, status_code=429, headers={"Retry-After": "5"})
    r = await call_next(request)
    r.headers["Content-Security-Policy"] = CSP
    for k, v in safety.security_headers(safety._is_https(request.scope, safety.scope_headers(request.scope))):
        if k != b"content-security-policy": r.headers[k.decode()] = v.decode()
    if path.startswith("/api/"): r.headers.setdefault("Cache-Control", "no-store")
    return r


app.add_middleware(GZipMiddleware, minimum_size=800)
app.add_middleware(safety.BodyLimit)


@app.exception_handler(Reject)
async def _reject(request: Request, exc: Reject):
    return JSONResponse({"error": str(exc)}, status_code=400)


@app.exception_handler(StarletteHTTPException)
async def _http(request: Request, exc: StarletteHTTPException):
    if request.url.path.startswith("/api/"): return JSONResponse({"error": exc.detail}, status_code=exc.status_code, headers=exc.headers)
    if exc.status_code == 404: return page("Page not found", "<p>That page doesn't exist.</p>", 404)
    return await http_exception_handler(request, exc)


@app.exception_handler(Exception)
async def _oops(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse({"error": "Something went wrong on our side. Try again."}, status_code=500)


# ---------------------------------------------------------------- helpers

def _wallet(request: Request) -> Optional[str]:
    return db().find(request.cookies.get(COOKIE))


def _need_wallet(request: Request) -> str:
    w = _wallet(request)
    if not w: raise HTTPException(401, "Open a paper wallet first.")
    return w


def _mode(v) -> str:
    if v not in engine.MODES: raise HTTPException(400, "Unknown mode.")
    return v


def _mint(v) -> str:
    if not market.valid(v): raise HTTPException(400, "That is not a Solana token address.")
    return v


def _set_cookie(request: Request, r: Response, code: str) -> None:
    https = safety._is_https(request.scope, safety.scope_headers(request.scope))
    r.set_cookie(COOKIE, code, max_age=400 * 86400, httponly=True, secure=https, samesite="lax", path="/")


async def _body(request: Request) -> dict:
    try: d = json.loads(await request.body() or b"{}")
    except (ValueError, UnicodeDecodeError): d = None
    if not isinstance(d, dict): raise HTTPException(400, "Bad request.")
    return d


def _view(wallet: str, mode: str) -> dict:
    b = db().book(wallet, mode)
    mints = list(b["positions"])
    if mints:
        market.watch(*mints)
        if missing := [m for m in mints if not market.quote(m)]: market.refresh(missing)
    return engine.view(b, market.quotes(mints))


def _token(mint: str) -> dict:
    t = market.info(mint)
    if not t: raise HTTPException(404, "No market was found for this token.")
    return t


def _act(wallet: str, mode: str, d: dict, fn) -> dict:
    """Run `fn(book)` on a copy and save it only if it succeeds. `rid` makes a retried click safe."""
    rid = d.get("rid")
    with db().lock(wallet):
        b = copy.deepcopy(db().book(wallet, mode))
        if isinstance(rid, str) and rid in b["seen"]: return {"repeat": True, "book": _view(wallet, mode)}
        out, trades, nb = fn(b)
        nb = nb or b
        if isinstance(rid, str) and 8 <= len(rid) <= 40: nb["seen"] = [*nb["seen"], rid][-engine.MAX_SEEN:]
        db().save(wallet, nb, trades)
    return {**out, "book": _view(wallet, mode)}


# ---------------------------------------------------------------- wallet

@app.get("/api/boot")
def boot(request: Request):
    w = _wallet(request)
    return {"brand": BRAND, "wallet": w[:6] if w else None, "books": {m: _view(w, m) for m in engine.MODES} if w else None,
            "start_sol": engine.START_SOL, "claim_sol": engine.CLAIM_SOL, "t": time.time()}


@app.post("/api/start")
async def start(request: Request):
    d = await _body(request)

    def run():
        w, code = _wallet(request), None
        if not w:
            who = safety.client_key(request.headers, request.client.host if request.client else None)
            if not _LIM.hit("new:" + who, *LIMITS["new"]): raise HTTPException(429, "Too many new wallets from here. Try again later.")
            sol = engine.num(d.get("sol", engine.START_SOL))
            if sol is None or not engine.MIN_START <= sol <= engine.MAX_START: raise Reject(f"Choose a balance between {engine.MIN_START:g} and {engine.MAX_START:,.0f} SOL.")
            w, code = db().create()
            db().save(w, engine.new_book(engine.PRACTICE, time.time(), sol))
        return {"wallet": w[:6], "books": {m: _view(w, m) for m in engine.MODES}}, code
    out, code = await run_in_threadpool(run)
    r = JSONResponse(out)
    if code: _set_cookie(request, r, code)
    return r


@app.post("/api/code")
def code(request: Request):
    _need_wallet(request)
    return {"code": request.cookies[COOKIE]}


@app.post("/api/restore")
async def restore(request: Request):
    d = await _body(request)
    who = safety.client_key(request.headers, request.client.host if request.client else None)
    if not _LIM.hit("restore:" + who, *LIMITS["restore"]): raise HTTPException(429, "Too many tries. Wait a few minutes.")
    c = str(d.get("code") or "").strip()
    if not await run_in_threadpool(db().find, c): raise Reject("That recovery code doesn't match a wallet.")
    r = JSONResponse({"ok": True})
    _set_cookie(request, r, c)
    return r


@app.post("/api/delete")
def delete(request: Request):
    w = _need_wallet(request)
    with db().lock(w): db().delete(w)
    r = JSONResponse({"ok": True})
    r.delete_cookie(COOKIE, path="/")
    return r


# ---------------------------------------------------------------- market

def _upstream(fn, *a):
    try: return fn(*a)
    except Exception as e:
        log.info("market data failed: %s", safety.err_name(e))
        raise HTTPException(503, "Market data is slow right now. Retrying.")


@app.get("/api/board")
def board(kind: str = "trending"):
    if kind not in market.LISTS: raise HTTPException(400, "Unknown list.")
    return {"rows": _upstream(market.board, kind)}


@app.get("/api/search")
def search(q: str = ""):
    q = q.strip()[:64]
    return {"rows": _upstream(market.search, q) if len(q) >= 2 else []}


@app.get("/api/token/{mint}")
def token(mint: str):
    market.watch(_mint(mint))
    return _token(mint)


@app.get("/api/candles/{mint}")
def candles(mint: str, tf: str = "1m"):
    _mint(mint)
    if tf not in market.TF: raise HTTPException(400, "Unknown timeframe.")
    return {"tf": tf, "candles": _upstream(market.candles, mint, tf)}


@app.get("/api/live")
def live(request: Request, mint: str = "", mode: str = engine.PRACTICE, ver: int = 0):
    """One small poll for everything that moves: this token's price, and the book when it has positions or changed."""
    out = {"t": time.time()}
    if mint:
        market.watch(_mint(mint))
        if q := market.quote(mint): out.update(px=q.px, liq=q.liq, sol=q.sol)
    w = _wallet(request)
    if w:
        b = db().book(w, _mode(mode))
        if b["ver"] != ver or b["positions"]: out["book"] = _view(w, mode)
    return out


# ---------------------------------------------------------------- trading

@app.post("/api/trade")
async def trade(request: Request):
    d = await _body(request)

    def run():
        w, mode, mint = _need_wallet(request), _mode(d.get("mode")), _mint(d.get("mint"))
        t = _token(mint) if d.get("side") == "buy" else None

        def fn(b):
            q, now = market.fresh_quote(mint), time.time()
            if q is None: raise Reject("There is no live price for this token right now. Try again in a moment.")
            if d.get("side") == "buy": f = engine.buy(b, t, d.get("sol"), q, now)
            elif d.get("side") == "sell": f = engine.sell(b, mint, q, now, pct=d.get("pct"))
            else: raise Reject("Choose buy or sell.")
            return {"trade": f}, [f], None
        return _act(w, mode, d, fn)
    return await run_in_threadpool(run)


@app.post("/api/order")
async def order(request: Request):
    d = await _body(request)

    def run():
        w, mode, mint = _need_wallet(request), _mode(d.get("mode")), _mint(d.get("mint"))
        t = _token(mint)

        def fn(b):
            q = market.fresh_quote(mint)
            if q is None: raise Reject("There is no live price for this token right now. Try again in a moment.")
            return {"order": engine.place(b, t, d, q, time.time())}, [], None
        return _act(w, mode, d, fn)
    return await run_in_threadpool(run)


@app.post("/api/{what}")
async def simple(what: str, request: Request):
    if what not in ("cancel", "settings", "reset", "claim"): raise HTTPException(404, "Not found.")
    d = await _body(request)

    def run():
        w, mode = _need_wallet(request), _mode(d.get("mode"))

        def fn(b):
            now, nb = time.time(), None
            if what == "cancel": engine.cancel(b, str(d.get("id")))
            elif what == "settings": engine.settings(b, d.get("settings"))
            elif what == "reset": nb = engine.reset(b, d.get("sol"), now)
            else: engine.claim(b, now)
            return {"ok": True}, [], nb
        return _act(w, mode, d, fn)
    return await run_in_threadpool(run)


@app.get("/api/trades")
def trades(request: Request, mode: str = engine.PRACTICE, mint: str = ""):
    w = _need_wallet(request)
    b = db().book(w, _mode(mode))
    return {"rows": db().trades(w, mode, b["epoch"], _mint(mint) if mint else "", 200)}


@app.get("/api/trades.csv")
def trades_csv(request: Request, mode: str = engine.PRACTICE):
    w = _need_wallet(request)
    rows = db().trades(w, _mode(mode), db().book(w, mode)["epoch"], "", 100_000)
    buf = io.StringIO()
    c = csv.writer(buf)
    cols = ["time_utc", "side", "kind", "symbol", "mint", "qty", "sol", "px", "fill", "impact_pct", "fees", "sol_usd", "pnl", "pnl_pct"]
    c.writerow(cols)
    for t in reversed(rows):
        t["time_utc"] = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(t["ts"]))
        if t["symbol"][:1] in "=+-@\t\r": t["symbol"] = "'" + t["symbol"]          # a token name must not run as a spreadsheet formula
        c.writerow([t.get(k, "") for k in cols])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="paper-trades-{mode}.csv"'})


# ---------------------------------------------------------------- order worker

def _order_mints() -> set:
    return set().union(*list(db().live.values()))


def run_orders() -> int:
    """After every price update: fill triggered orders for every wallet, whether or not its page is open."""
    n, s = 0, db()
    for (w, mode), mints in list(s.live.items()):
        qs = market.quotes(mints, ORDER_MAX_AGE_S)
        if not qs: continue
        try:
            with s.lock(w):
                if (w, mode) not in s.live: continue
                b = copy.deepcopy(s.book(w, mode))
                done, changed = engine.run_orders(b, qs, time.time())
                if changed: s.save(w, b, done)
                n += len(done)
        except Exception:
            log.exception("order run failed for one wallet")
    return n


@app.on_event("startup")
def _startup():
    db()
    if os.environ.get("DESK_WORKER", "1") != "0": market.start(run_orders, _order_mints)


@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION, "storage": db().db.kind, "wallets_with_orders": len(db().live), "market": market.health()}


# ---------------------------------------------------------------- pages

def page(title: str, body: str, status: int = 200) -> HTMLResponse:
    b = escape(BRAND)
    return HTMLResponse(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title} · {b}</title>'
                        f'<link rel="icon" href="/web/icon.svg"><link rel="stylesheet" href="/web/style.css?v={VERSION}"></head><body class="doc"><main><p><a href="/">← {b}</a></p><h1>{title}</h1>{body}'
                        f'<p class="dim"><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p></main></body></html>', status_code=status)


@app.get("/terms", include_in_schema=False)
def terms():
    return page("Terms and risk notice", f"""<p>{escape(BRAND)} is a trading simulator. Every balance is play money: it has no value, can't be withdrawn, and never touches a blockchain.</p>
<h2>Not financial advice</h2><p>Nothing here is advice or a recommendation. Simulated results do not predict real results. Real memecoin trading also involves failed transactions, front-running, scams and tokens you cannot sell, and most memecoins lose nearly all their value.</p>
<h2>Prices</h2><p>Prices come from public third-party sources. They can be late, wrong or missing, and simulated orders fill at the prices we receive.</p>
<h2>Use</h2><p>Don't overload the service or try to get into other people's wallets. We may change, reset or stop the service at any time, and paper wallets can be lost. It is provided as is, without any warranty.</p>
<h2>Keep yourself safe</h2><p>We never ask for a seed phrase, private key, wallet connection or payment. Anyone who does so in our name is trying to rob you.</p>""")


@app.get("/privacy", include_in_schema=False)
def privacy():
    return page("Privacy", """<p>There is no sign-up. We don't ask for your name, email or wallet, and there are no ads or trackers.</p>
<h2>What is stored</h2><ul><li>One necessary cookie that opens your paper wallet. We keep only a scrambled (hashed) copy of its code.</li><li>Your paper balance, positions, orders, trades and settings.</li><li>Display choices, kept in your browser.</li></ul>
<h2>What others see</h2><p>Our hosting provider handles IP addresses to deliver and protect the site. Token pictures load from other websites, which can see your IP address.</p>
<h2>Your choices</h2><p>In the wallet menu you can download your trades or delete the wallet. Deleting removes everything above from our database straight away.</p>""")


@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
@app.api_route("/t/{mint}", methods=["GET", "HEAD"], include_in_schema=False)
@app.api_route("/portfolio", methods=["GET", "HEAD"], include_in_schema=False)
def index(mint: str = ""):
    with open(os.path.join(WEB, "index.html"), encoding="utf-8") as f:
        html = f.read().replace("{{BRAND}}", escape(BRAND)).replace("{{V}}", VERSION)
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


@app.get("/robots.txt", include_in_schema=False)
def robots(): return PlainTextResponse("User-agent: *\nDisallow: /api/\n")


@app.get("/vendor/charts.js", include_in_schema=False)
def vendor(): return FileResponse(os.path.join(ROOT, "static", "vendor", "lightweight-charts.js"), media_type="text/javascript", headers={"Cache-Control": "public, max-age=604800"})


app.mount("/fonts", StaticFiles(directory=os.path.join(ROOT, "static", "fonts")), name="fonts")
app.mount("/web", StaticFiles(directory=WEB), name="web")
