"""Single-coin live lookup ("paste CA to scan").

Reuses Advisor's scoring logic from /workspace/scanner/scan.py WITHOUT importing it as a module
(a normal import would write __pycache__ into the scanner folder). Instead the source is read and
exec'd into a private namespace with bytecode writing disabled. Nothing is ever written to
/workspace/scanner or /workspace/paper. Read-only HTTP calls to DexScreener + RugCheck only.
No wallets, keys, signing or trading.
"""
import json, os, re, threading, time, types
from collections import defaultdict, deque
from datetime import datetime, timezone

import net
import scanpin

SCANNER = os.environ.get("SCANNER_DIR", "/workspace/scanner")
SCAN_PY = os.path.join(SCANNER, "scan.py")   # only an offer: used solely if its SHA-256 matches scanpin.EXPECTED_SHA256
B58_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
CACHE_TTL = 300
PARTIAL_TTL = 20                   # seconds a partial (RugCheck skipped) live scan is reused
STALE_MAX = 6 * 3600               # serve last-good lookup this long if DexScreener is busy
RATE_N, RATE_WIN = 10, 60          # live lookups per IP per minute
GLOBAL_N = 60                      # live lookups per minute, all IPs (protects upstream APIs)
STORE = os.environ.get("LOOKUP_CACHE", "/tmp/xscanner-live/lookup_last.json")

_cache, _cache_lock = {}, threading.Lock()
_hits, _global, _rate_lock = defaultdict(deque), deque(), threading.Lock()
_inflight = defaultdict(threading.Lock)
_scan_mod = {"mod": None, "sig": None}
_xcache = {"sig": None, "raw": None, "enriched": None}
# Fired once per cache miss, after the rate limit allows the scan and before upstream calls.
# The app uses this to start bundle + confidence fetches so they overlap the score, instead of
# running only after it. Callbacks must not raise.
ON_MISS = []


class LookupError_(Exception):
    def __init__(self, status, msg):
        super().__init__(msg); self.status, self.msg = status, msg


def valid_mint(s):
    return bool(B58_RE.match(s or ""))


def load_scan_module():
    """Compiled scan.py, reused until scan.py or config.json changes. NOW is refreshed every call
    so age math stays current. Never writes bytecode. Re-execing the module on every lookup was
    pure overhead (config parse + compile) on the way to the network."""
    try:
        path, src = scanpin.locate(SCANNER)      # hash-verified bytes, or ScanPinError (fail closed)
    except scanpin.ScanPinError:
        _scan_mod["mod"] = _scan_mod["sig"] = None
        raise LookupError_(503, "The scanner is temporarily unavailable. Please try again later.")
    cfg = os.path.join(os.path.dirname(path), "config.json")
    try:
        sig = (path, scanpin.sha256_bytes(src), os.path.getmtime(cfg) if os.path.exists(cfg) else 0)
    except OSError:
        sig = None
    mod = _scan_mod["mod"]
    if mod is not None and sig == _scan_mod["sig"]:
        mod.NOW = datetime.now(timezone.utc)
        return mod
    mod = types.ModuleType("scan_lookup")
    mod.__file__ = path
    exec(compile(src.decode("utf-8"), path, "exec"), mod.__dict__)   # __name__ != "__main__" -> main() not run
    _scan_mod["mod"], _scan_mod["sig"] = mod, sig
    return mod


def _retryable(err):
    e = str(err or "")
    return not ("429" in e or "rate limited" in e or "HTTP 503" in e or e.startswith("HTTP 4") or e == "bad json")


def _use_net(S):
    """Point scan.get at the shared cache. A 429/503 cools the host down (no retry loop); a timeout or 5xx is retried like scan.get's
    tries=N did. Lookups use their own cooldown scope so the background workers' 429s cannot block a person waiting."""
    ua = getattr(S, "UA", None)
    def get(url, timeout=8, tries=1):
        r = None
        for _ in range(max(1, min(int(tries or 1), 2))):
            r = net.get_json(url, timeout=timeout, headers=ua, scope="user")
            if not (isinstance(r, dict) and "_error" in r) or not _retryable(r.get("_error")): break
        return r
    S.get = get


def _x_parts(S):
    """analyse_x walks every stored post. The file changes about hourly; reuse the result until then."""
    path = os.path.join(os.path.dirname(getattr(S, "__file__", "") or scanpin.REPO_SCAN_PY), "x_raw.json")
    try:
        st = os.stat(path)
        sig = (st.st_mtime_ns, st.st_size)
    except OSError:
        sig = None
    if _xcache["sig"] == sig and _xcache["enriched"] is not None:
        return _xcache["raw"], _xcache["enriched"]
    try:
        raw = S.load_x()
    except Exception:
        raw = {"posts": {}, "users": {}, "counts": {}, "trends": []}
    try:
        enriched = S.analyse_x(raw)
    except Exception:
        enriched = {"posts": []}
    _xcache.update(sig=sig, raw=raw, enriched=enriched)
    return raw, enriched


def rate_check(ip):
    now = time.time()
    with _rate_lock:
        q = _hits[ip]
        while q and now - q[0] > RATE_WIN: q.popleft()
        while _global and now - _global[0] > RATE_WIN: _global.popleft()
        if len(q) >= RATE_N:
            raise LookupError_(429, f"Slow down: max {RATE_N} new-coin scans per minute. Try again in {int(RATE_WIN - (now - q[0])) + 1}s.")
        if len(_global) >= GLOBAL_N:
            raise LookupError_(429, "The scanner is busy right now. Try again in a minute.")
        q.append(now); _global.append(now)


def cached(mint, max_age=CACHE_TTL):
    with _cache_lock:
        e = _cache.get(mint)
        # a partial live scan (RugCheck skipped because upstream was slow) is only reused briefly, so the next view re-scores
        # it in full instead of showing the partial score for five minutes
        ttl = min(max_age, PARTIAL_TTL) if (e and e[1].get("partial") and max_age <= CACHE_TTL) else max_age
        if e and time.time() - e[0] < ttl:
            return e[1], int(time.time() - e[0])
        if e and max_age <= CACHE_TTL:
            _cache.pop(mint, None)
    return None, None


def stale_cached(mint):
    """Last-good lookup, even if the fresh TTL has expired."""
    return cached(mint, max_age=STALE_MAX)


def _load_store():
    try:
        d = json.load(open(STORE, encoding="utf-8"))
        if not isinstance(d, dict):
            return
        now = time.time()
        with _cache_lock:
            for mint, e in d.items():
                if not isinstance(e, dict) or not e.get("data"):
                    continue
                ts = float(e.get("ts") or 0)
                if now - ts > STALE_MAX:
                    continue
                cur = _cache.get(mint)
                if not cur or ts > cur[0]:
                    _cache[mint] = (ts, e["data"])
    except Exception:
        pass


def _remember(mint, data):
    ts = time.time()
    with _cache_lock:
        _cache[mint] = (ts, data)
        if len(_cache) > 500:
            for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
                _cache.pop(k, None)
        snap = {k: {"ts": v[0], "data": v[1]} for k, v in _cache.items()}
    try:
        os.makedirs(os.path.dirname(STORE) or ".", exist_ok=True)
        tmp = STORE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(snap, f)
        os.replace(tmp, STORE)
    except Exception:
        pass


_load_store()


def _ds_pairs(S, mint, timeout=5, tries=2):
    """Pairs where `mint` is the base token. Tries both DexScreener endpoints; filters before deciding,
    so a response holding only quote-side pairs (or an upstream error) still falls through to the second one.
    Returns (pairs, upstream_error)."""
    def keep(ps):
        return [p for p in ps if isinstance(p, dict) and p.get("chainId") == "solana" and (p.get("baseToken") or {}).get("address") == mint]
    errs = []
    r = S.get(f"https://api.dexscreener.com/tokens/v1/solana/{mint}", timeout=timeout, tries=tries)
    if isinstance(r, dict) and "_error" in r: errs.append(r["_error"])
    pairs = keep(r if isinstance(r, list) else [])
    if not pairs:
        r = S.get(f"https://api.dexscreener.com/latest/dex/tokens/{mint}", timeout=timeout, tries=tries)
        if isinstance(r, dict) and "_error" in r: errs.append(r["_error"])
        pairs = keep((r.get("pairs") or []) if isinstance(r, dict) else [])
    return pairs, (errs[0] if errs and not pairs else None)


def _fast_get(S, deadline, default_timeout=5, default_tries=2):
    """Wrap scan.py's get() with a hard deadline so a live lookup stays under ~15s."""
    orig = S.get
    def get(url, timeout=default_timeout, tries=default_tries):
        left = deadline - time.time()
        if left <= 0.3:
            return {"_error": "deadline"}
        to = min(timeout, max(1.5, left - 0.2))
        tr = 1 if left < 4 else max(1, min(tries, 2))
        return orig(url, timeout=to, tries=tr)
    S.get = get
    return orig


def live_scan(mint, deadline=None):
    S = load_scan_module()
    _use_net(S)
    if deadline:
        _fast_get(S, deadline)
    # RugCheck does not need the pair list to start. Kick it off now so it overlaps DexScreener
    # and the copycat search; scan.rugcheck() hits the same URL and joins this request.
    rc_url = f"https://api.rugcheck.xyz/v1/tokens/{mint}/report"
    threading.Thread(target=lambda: S.get(rc_url, timeout=6, tries=1), name="lookup-rc", daemon=True).start()
    left = (deadline or (time.time() + 20)) - time.time()
    pairs, ds_err = _ds_pairs(S, mint, timeout=min(5, max(2, left / 2)), tries=2 if left > 6 else 1)
    if not pairs and ds_err:
        raise LookupError_(429, "DexScreener is busy right now. Please try the scan again in a moment.")
    if not pairs:
        if deadline and deadline - time.time() < 2:
            raise LookupError_(429, "The lookup is taking too long because the market-data APIs are slow. Please try again in a moment.")
        rc_probe = S.get(f"https://api.rugcheck.xyz/v1/tokens/{mint}/report/summary", timeout=5, tries=1)
        if isinstance(rc_probe, dict) and "_error" not in rc_probe and rc_probe.get("score_normalised") is not None:
            raise LookupError_(404, "This token exists on RugCheck but has no trading pair on DexScreener yet, so there is no price/volume to score. Try again in a few minutes.")
        raise LookupError_(404, "No Solana token found for that address on DexScreener or RugCheck. Check that you pasted the token's contract (mint) address, not a wallet or pool address.")
    c = S.summarize_token(mint, pairs)
    partial = []

    # copycats: skip when the deadline is tight (extra DexScreener search)
    c["copycats"], c["primary"] = 0, True
    if not deadline or deadline - time.time() > 4:
        try:
            sym = S.norm_sym(c["symbol"])
            if sym:
                group = defaultdict(list)
                for p in S.ds_search(c["symbol"]):
                    if S.norm_sym(p["baseToken"].get("symbol")) == sym:
                        group[p["baseToken"]["address"]].append(p)
                group[mint] = pairs
                coins = [S.summarize_token(m, ps) if m != mint else c for m, ps in group.items()]
                coins = [x for x in coins if x]
                def rank_key(x):
                    b1, s1 = x["h1"]
                    return (x["is_pump"], (b1 + s1) >= 100 and ((x["liq"] or 0) >= 10000 or not x["liq"]), (x["mcap"] or 0), -(x["age_h"] or 0))
                coins.sort(key=rank_key, reverse=True)
                orig = coins[0]
                if orig is c:
                    c["copycats"] = len(coins) - 1
                else:
                    c["primary"] = False
                    c["is_copy"] = (c["mcap"] or 0) < 0.5 * (orig["mcap"] or 0) or (c["age_h"] or 0) < (orig["age_h"] or 0)
                    c["copy_of"] = {"symbol": orig["symbol"], "mint": orig["mint"], "mcap": orig["mcap"]}
        except Exception:
            pass
    else:
        partial.append("copycat check skipped (slow upstream)")

    # X: no live X search here (needs agent MCP tools). Reuse last scan's stored posts read-only.
    raw, enriched = _x_parts(S)
    c["x"] = S.x_stats(enriched, {mint}, c["symbol"] if c["primary"] else None, c["name"] if c["primary"] else None)
    c["vel"] = S.velocity(raw.get("counts", {}), mint)
    c["trend"] = S.trend_match(c, raw.get("trends", []))
    c["blacklisted"] = S.is_blacklisted(c)
    n24 = c["h24"][0] + c["h24"][1]
    c["fees_est"] = round(n24 * S.CFG["fee_per_trade_sol_est"], 1) if n24 else None

    if not deadline or deadline - time.time() > 3:
        rc = S.rugcheck(mint, [p["pairAddress"] for p in pairs])
        c["rc"] = rc
        if not c["liq"] and rc.get("liq"): c["liq"] = rc["liq"]; c["liq_src"] = "rugcheck"
        if not c["mcap"] and rc.get("mcap"): c["mcap"] = rc["mcap"]; c["mcap_src"] = "rugcheck"
    else:
        c["rc"] = {}
        partial.append("RugCheck skipped (slow upstream)")

    c["score"], c["parts"], c["flags"] = S.score(c)
    c["reason"] = S.reason(c)

    x_avail = c["x"]["mentions"] > 0
    flags = []
    for f in c["flags"]:
        if f.startswith("weak X narrative") and not x_avail:
            flags.append("X data unavailable for live lookups (no paid-shill check) — score can't exceed 50 without an X narrative (same rule as scan.py)")
        else:
            flags.append(f)
    if x_avail:
        flags.append(f"X data from the last scan's stored posts only ({c['x']['mentions']} mentions); no live X search")
    flags += partial
    c["flags"] = flags
    c["x_available"] = x_avail
    c["partial"] = bool(partial)
    return c


LOOKUP_BUDGET_S = 12   # stay under ~15s end-to-end, including module load


def _busy(msg=None):
    return LookupError_(429, msg or "DexScreener is busy right now. Please try the scan again in a moment.")


def lookup_live(mint, ip):
    hit, age = cached(mint)
    if hit:
        return {**hit, "cached": True, "cache_age_s": age}
    with _inflight[mint]:                       # dedupe concurrent lookups of the same mint
        hit, age = cached(mint)
        if hit:
            return {**hit, "cached": True, "cache_age_s": age}
        try:
            rate_check(ip)
        except LookupError_ as e:
            stale, sage = stale_cached(mint)
            if stale:
                return {**stale, "cached": True, "stale": True, "cache_age_s": sage}
            raise _busy(e.msg) if e.status >= 500 or e.status == 503 else e
        for cb in list(ON_MISS):
            try: cb(mint)
            except Exception: pass
        deadline = time.time() + LOOKUP_BUDGET_S
        try:
            c = live_scan(mint, deadline=deadline)
        except LookupError_ as e:
            stale, sage = stale_cached(mint)
            if stale:
                return {**stale, "cached": True, "stale": True, "cache_age_s": sage}
            raise _busy() if e.status >= 500 or e.status == 503 else e
        except Exception as e:
            stale, sage = stale_cached(mint)
            if stale:
                return {**stale, "cached": True, "stale": True, "cache_age_s": sage}
            if time.time() >= deadline or "deadline" in str(e).lower():
                raise LookupError_(429, "The lookup is taking too long because the market-data APIs are slow. Please try again in a moment.")
            raise _busy(f"Live scan failed ({type(e).__name__}). Please try again in a moment.")
        _remember(mint, c)
        return {**c, "cached": False, "cache_age_s": 0}
