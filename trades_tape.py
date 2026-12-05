"""Live trades tape for GET /api/trades/{pool}.

GeckoTerminal is the usual source (trader.trades). When it is rate-limited,
cooling down, or otherwise unavailable, this falls back to a read-only Solana
RPC read: getSignaturesForAddress on the pool, then getTransaction, and a
small swap parse (token-balance deltas). No wallet, no signature, no send.

Concurrent viewers of one pool share a single upstream fetch. A recent answer
is served as-is for a few seconds, then stale-while-revalidate until it is
too old to be honest. The JSON keys match the token page: available, reason,
trades (t, k, usd, px, amt, w, sig, anom, tok), traders, n_seen, span_s,
fetched_at, note, stale, stale_reason. `source` is extra and safe to ignore.
"""
import json, os, threading, time, urllib.request
import safety as _safe_net

FRESH_S = 8.0
SWR_S = 90.0
NEGATIVE_S = 8.0
SIG_LIMIT = 40        # fix19: look further back; parsed swaps are remembered per pool so the tape deepens over refreshes
TX_LIMIT = 8          # new getTransaction calls per refresh (public RPC budget)
TX_FIRST = 16         # fix22: first fill (vault-filtered signatures are almost all swaps, so fewer reads are needed)
TX_WORKERS = 4
TX_BUDGET_S = 6.0      # fix20b: max wait for the parallel first fill (fix22: foreground only; the background fill keeps going)
WAIT_S = 4.0          # fix22: a viewer's request never waits longer than this; the fetch continues in the background
HANDLER_S = 5.0      # fix23: HTTP handler hard cap, well under TX_BUDGET_S 6s; always return JSON, never 502
BG_BUDGET_S = 22.0    # fix22: how long a background fill may keep reading transactions
OLD_S = 900           # fix22: a trade older than this AND >30% off the live price is dropped as pre-move history
PERSIST_AGE_S = 12 * 3600   # fix22: last-good rows older than this are not shown at all
LIVE_DIR = os.environ.get("LIVE_DIR", "/tmp/xscanner-live")
STORE = os.environ.get("TAPE_CACHE", os.path.join(LIVE_DIR, "tape_cache.json"))
SEED = os.environ.get("CACHE_SEED", os.path.join(os.path.dirname(os.path.abspath(__file__)), "deploy", "data", "seed_caches.json"))
KEEP_ROWS = 80
DUST_USD = 0.01
BAND = 2.0            # fix20: a swap priced outside 0.5x-2x of the live tick price is a mis-parse (fees, rent, routing), dropped
WSOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
QUOTES = {WSOL, USDC, USDT}
STABLES = {USDC, USDT}
NOTE_RPC = ("Recent swaps read from the Solana RPC (getSignaturesForAddress + getTransaction) "
            "because GeckoTerminal was unavailable. Top traders are summed from those swaps only: not full on-chain PnL.")

_lock = threading.Lock()

class _PoolMap(dict):
    """Maps keyed by _k(pool, token). A bare pool key resolves when that pool has exactly one entry, so
    existing tests (and a tokenless last-good file) still work, while two different tokens never share a slot."""
    def _resolve(self, k):
        if dict.__contains__(self, k):
            return k
        if not isinstance(k, str):
            return None
        if "|" not in k:
            hits = [key for key in self if key == k or (isinstance(key, str) and key.startswith(k + "|"))]
            if len(hits) == 1:
                return hits[0]
        else:
            bare = k.split("|", 1)[0]
            if dict.__contains__(self, bare):
                return bare
        return None
    def __getitem__(self, k):
        r = self._resolve(k)
        if r is None:
            raise KeyError(k)
        return dict.__getitem__(self, r)
    def __contains__(self, k):
        return self._resolve(k) is not None
    def get(self, k, default=None):
        r = self._resolve(k)
        return dict.__getitem__(self, r) if r is not None else default
    def setdefault(self, k, default=None):
        r = self._resolve(k)
        if r is not None:
            return dict.__getitem__(self, r)
        return dict.setdefault(self, k, default)
    def pop(self, k, *a):
        r = self._resolve(k)
        if r is None:
            if a:
                return a[0]
            raise KeyError(k)
        return dict.pop(self, r)


class _PoolSet(set):
    def _hits(self, k):
        if set.__contains__(self, k):
            return [k]
        if not isinstance(k, str):
            return []
        if "|" not in k:
            return [x for x in self if x == k or (isinstance(x, str) and x.startswith(k + "|"))]
        bare = k.split("|", 1)[0]
        return [bare] if set.__contains__(self, bare) else []
    def __contains__(self, k):
        return bool(self._hits(k))
    def discard(self, k):
        for x in self._hits(k):
            set.discard(self, x)
    def add(self, k):
        set.add(self, k)


_cache = _PoolMap()          # _k(pool, token) -> {ts, payload, retry_at}
_flights = _PoolMap()        # _k(pool, token) -> (Event, box)
_kicked = _PoolSet()      # keys with a stale-while-revalidate refresh already started
_sticky = _PoolSet()      # fix27: already served as stale; stays stale until a complete GeckoTerminal page lands
_sol = {"t": 0.0, "usd": None}
_seen = _PoolMap()           # _k(pool, token) -> {signature: row or None}; None = looked at, not a swap
_vault = {}          # fix22: pool -> the pool's token vault account (swaps always touch it; bot probes of the pool do not)
_persisted = _PoolMap()      # fix22: _k(pool, token) -> {"ts", "rows"}: last-good rows, kept on disk
_disk = {"loaded": False, "saved": 0.0}


def _k(pool, token=None):
    """Cache key. Everything a caller's `token` can shape (parsed swaps, the stale / last-good state, the persisted rows) is keyed
    by (pool, token), so one visitor's token cannot change what another visitor's tape shows. A tokenless call is keyed by the pool."""
    return "%s|%s" % (pool, token) if token else pool


def reset():
    with _lock:
        _cache.clear()
        _flights.clear()
        _kicked.clear()
        _sticky.clear()
        _seen.clear()
        _vault.clear()
        _persisted.clear()
        _disk["loaded"] = True      # tests start from nothing; production loads the disk copy on first use
    _sol["t"] = 0.0
    _sol["usd"] = None


_disk_io = threading.Lock()


def _merge_persisted(d):
    if not isinstance(d, dict):
        return
    for k, v in d.items():
        if isinstance(v, dict) and v.get("rows") and k not in _persisted:
            _persisted[k] = v


def _load_store_only():
    """The on-disk last-good file is small. Never load the huge seed bundle on a request thread."""
    try:
        if os.path.exists(STORE):
            with open(STORE) as f:
                _merge_persisted(json.load(f))
    except Exception:
        pass


def _load_seed_bg():
    try:
        if not os.path.exists(SEED):
            return
        with open(SEED) as f:
            d = json.load(f)
        d = d.get("tape") if isinstance(d, dict) else None
        if d:
            with _lock:
                _merge_persisted(d)
    except Exception:
        pass


def _load_disk():
    if _disk["loaded"]:
        return
    with _disk_io:
        if _disk["loaded"]:
            return
        _load_store_only()
        _disk["loaded"] = True
    threading.Thread(target=_load_seed_bg, name="tape-seed", daemon=True).start()


def _write_disk(snap):
    """Disk I/O happens off `_lock` so a viewer request is never stuck behind a write."""
    try:
        os.makedirs(os.path.dirname(STORE), exist_ok=True)
        tmp = STORE + ".tmp"
        with _disk_io:
            with open(tmp, "w") as f:
                json.dump(snap, f)
            os.replace(tmp, STORE)
    except Exception:
        pass


def _remember(pool, payload, now, token=None):
    """Keep the last good rows in memory. Returns a snapshot to write, or None.

    Caller must hold `_lock`. The file write is done after the lock is released.
    """
    rows = [r for r in (payload.get("trades") or []) if not r.get("hist")][:40]
    if not rows or payload.get("stale"):
        return None
    _persisted[_k(pool, token)] = {"ts": now, "rows": rows, "vault": _vault.get(pool)}
    if len(_persisted) > 150:
        for k in sorted(_persisted, key=lambda k: _persisted[k].get("ts", 0))[:30]:
            _persisted.pop(k, None)
    if now - _disk["saved"] < 20:
        return None
    _disk["saved"] = now
    return {k: dict(v) for k, v in _persisted.items()}


def export(max_pools=60):
    """Seed export (public on-chain swap rows only)."""
    with _lock:
        top = sorted(_persisted.items(), key=lambda kv: -kv[1].get("ts", 0))[:max_pools]
        return {k: {"ts": v["ts"], "rows": v["rows"][:25], "vault": v.get("vault")} for k, v in top}


def _last_good(pool, token):
    """Persisted rows for the pool, re-checked against the live price, labelled stale. None when too old / absent."""
    _load_disk()
    v = _persisted.get(_k(pool, token)) or _persisted.get(pool)
    if not v or time.time() - v.get("ts", 0) > PERSIST_AGE_S:
        return None
    out = _assemble(list(v["rows"]), "Last trades we read for this pool (live sources were busy).", "cache")
    age = int((time.time() - v["ts"]) / 60)
    out["stale"] = True
    out["stale_reason"] = "showing the last swaps we read %s ago; refreshing in the background" % (
        ("%d min" % age) if age < 90 else ("%.1f h" % (age / 60.0)))
    out = _finalize(out, token)
    return out


def _unavailable(reason):
    return {"available": False, "reason": reason, "trades": [], "traders": [], "source": None,
            "n_seen": 0, "span_s": 0, "fetched_at": int(time.time())}


def _rate_limited(*parts):
    text = " ".join(str(p) for p in parts if p).lower()
    return "429" in text or "rate-limited" in text or "rate limited" in text or "busy (budget)" in text


def _reason(gt, gt_err, rpc_err):
    bits = []
    if isinstance(gt, dict):
        bits.append(gt.get("reason") or gt.get("stale_reason") or "")
    if gt_err:
        bits.append(str(gt_err))
    if rpc_err:
        bits.append(str(rpc_err))
    # Only say rate-limited when a source actually 429'd *and* this is not a successful empty tape
    # (quiet pool + a busy RPC used to be reported as rate-limited).
    gt_empty_ok = isinstance(gt, dict) and gt.get("available") and not (gt.get("trades") or []) and not _rate_limited(gt.get("reason") or "")
    if _rate_limited(*bits) and not gt_empty_ok:
        return "The trades feed is rate-limited right now."
    if gt_empty_ok:
        return "No recent swaps yet."
    for b in bits:
        if b:
            return str(b)[:300]
    return "No recent swaps yet."


def _assemble(rows, note, source, stale=False, stale_reason=None):
    rows = sorted(rows, key=lambda r: -int(r["t"]))
    agg = {}
    for r in rows:
        if not r.get("w") or r.get("anom"):
            continue
        e = agg.setdefault(r["w"], {"w": r["w"], "buys": 0, "sells": 0, "buy_usd": 0.0, "sell_usd": 0.0,
                                    "first": r["t"], "last": r["t"]})
        if r["k"] == "buy":
            e["buys"] += 1
            e["buy_usd"] += float(r["usd"] or 0)
        else:
            e["sells"] += 1
            e["sell_usd"] += float(r["usd"] or 0)
        e["first"] = min(e["first"], r["t"])
        e["last"] = max(e["last"], r["t"])
    traders = sorted(agg.values(), key=lambda e: -(e["buy_usd"] + e["sell_usd"]))[:20]
    for e in traders:
        e["buy_usd"] = round(e["buy_usd"], 2)
        e["sell_usd"] = round(e["sell_usd"], 2)
        e["net_usd"] = round(e["sell_usd"] - e["buy_usd"], 2)
    out = {"available": True, "trades": rows[:80], "n_seen": len(rows), "traders": traders,
           "span_s": (rows[0]["t"] - rows[-1]["t"]) if len(rows) > 1 else 0,
           "fetched_at": int(time.time()), "note": note, "source": source}
    if stale:
        out["stale"] = True
        if stale_reason:
            out["stale_reason"] = stale_reason
    return out


def _ui(bal):
    ui = (bal or {}).get("uiTokenAmount") or {}
    if ui.get("uiAmount") is not None:
        try:
            return float(ui["uiAmount"])
        except (TypeError, ValueError):
            pass
    try:
        return float(ui.get("uiAmountString"))
    except (TypeError, ValueError):
        return 0.0


def _deltas(meta):
    pre, post = {}, {}
    for key, dest in (("preTokenBalances", pre), ("postTokenBalances", post)):
        for b in meta.get(key) or []:
            owner, mint = b.get("owner"), b.get("mint")
            if not owner or not mint:
                continue
            dest.setdefault(owner, {})
            dest[owner][mint] = dest[owner].get(mint, 0.0) + _ui(b)
    out = {}
    for owner in set(pre) | set(post):
        mints = set((pre.get(owner) or {})) | set((post.get(owner) or {}))
        out[owner] = {m: (post.get(owner) or {}).get(m, 0.0) - (pre.get(owner) or {}).get(m, 0.0) for m in mints}
    return out


def _keys(tx):
    return (((tx.get("transaction") or {}).get("message") or {}).get("accountKeys") or [])


def _pub(key):
    if isinstance(key, dict):
        return key.get("pubkey")
    return key if isinstance(key, str) else None


def _signers(tx):
    out = []
    for i, key in enumerate(_keys(tx)):
        if isinstance(key, dict) and key.get("signer") and key.get("pubkey"):
            out.append(key["pubkey"])
        elif isinstance(key, str) and i == 0:
            out.append(key)
    return out


def _native_sol(tx, meta, user):
    """Absolute SOL the signer swapped, with the tx fee taken out of the change."""
    keys = _keys(tx)
    idx = None
    for i, key in enumerate(keys):
        if _pub(key) == user:
            idx = i
            break
    pre_b, post_b = meta.get("preBalances") or [], meta.get("postBalances") or []
    if idx is None or idx >= len(pre_b) or idx >= len(post_b):
        return None
    delta = int(post_b[idx]) - int(pre_b[idx])
    if idx == 0:
        delta += int(meta.get("fee") or 0)
    sol = abs(delta) / 1e9
    return sol if sol > 0 else None


def _lamport_delta(tx, meta, owner):
    """Native SOL change of one account (e.g. a pump.fun bonding curve, which holds SOL as lamports)."""
    pre_b, post_b = meta.get("preBalances") or [], meta.get("postBalances") or []
    for i, key in enumerate(_keys(tx)):
        if _pub(key) == owner and i < len(pre_b) and i < len(post_b):
            return int(post_b[i]) - int(pre_b[i])
    return 0


def _ref_price(token):
    """Freshest live tick we already hold (Jupiter/Dex tick cache or the Pulse row), for the sanity band.

    fix24: a stale tick (up to 300s) used to beat a fresher Pulse price and let a 0.378× print
    look in-band. Pick the newest candidate; ignore quotes older than 90s when a newer one exists.
    """
    if not token:
        return None
    cands = []  # (age_s, px)
    try:
        import trader
        c = trader._tick_cache.get(token)
        if c and c[1].get("px"):
            px = float(c[1]["px"])
            if px > 0:
                cands.append((max(0.0, time.time() - c[0]), px))
    except Exception:
        pass
    try:
        import pulse
        r = pulse.get_row(token)
        if r and r.get("px"):
            px = float(r["px"])
            if px > 0:
                ts = r.get("t") or r.get("px_t") or r.get("updated") or 0
                try:
                    ts = float(ts)
                except (TypeError, ValueError):
                    ts = 0
                # Pulse board is the live scan; if it has no timestamp, treat it as a few seconds old
                # so it wins over a minutes-old tick cache.
                age = (time.time() - ts) if ts and ts > 1e9 else 5.0
                cands.append((max(0.0, age), px))
    except Exception:
        pass
    try:
        import trader
        q = trader._quote_cache.get(token)
        if q and q[1].get("px"):
            px = float(q[1]["px"])
            if px > 0:
                cands.append((max(0.0, time.time() - q[0]), px))
    except Exception:
        pass
    if not cands:
        return None
    cands.sort(key=lambda x: x[0])
    age, px = cands[0]
    # If the freshest quote is itself ancient, still return it (better than a row-median) but
    # _finalize will label hist when everything is far from it.
    return px


def parse_swap(tx, pool, token, signature, sol_usd):
    """One successful transaction -> one tape row, or None when it is not a priced swap.

    Dollar size comes from a USDC/USDT delta, or from a WSOL / native SOL delta
    times a SOL/USD price that was actually fetched. No price, no row.
    """
    if not isinstance(tx, dict):
        return None
    meta = tx.get("meta") or {}
    if meta.get("err"):
        return None
    ts = tx.get("blockTime")
    if not ts:
        return None
    deltas = _deltas(meta)
    signers = [s for s in _signers(tx) if s and s != pool]
    user = None
    for s in signers:
        d = deltas.get(s) or {}
        if token and d.get(token):
            user = s
            break
        if any(m not in QUOTES and abs(v) > 0 for m, v in d.items()):
            user = s
            break
    if user is None:
        for owner, d in deltas.items():
            if owner == pool:
                continue
            if token and d.get(token):
                user = owner
                break
            if any(m not in QUOTES and abs(v) > 0 for m, v in d.items()):
                user = owner
                break
    if not user:
        return None
    d = deltas.get(user) or {}
    base = token
    if base:
        amt = d.get(base) or 0.0
    else:
        cands = [(m, v) for m, v in d.items() if m not in QUOTES and abs(v) > 0]
        if not cands:
            return None
        base, amt = max(cands, key=lambda kv: abs(kv[1]))
    if not amt:
        return None
    usd = None
    # fix20: price PER UNIT from each counterparty (pool vault) leg, then size = unit price x the trader's amount.
    # Routed swaps split one trade across several pools (e.g. part via a SOL pool, part via an SPCX pool). fix19
    # divided ONE pool's quote leg by the trader's WHOLE amount, so MoonBoy rows came out 0.02x-0.3x of the tick.
    # Legs we cannot price in USD (non SOL/stable quotes) are skipped, never guessed.
    leg_usd, leg_base = 0.0, 0.0
    for owner, od in deltas.items():
        if owner == user:
            continue
        b = od.get(base) or 0.0
        if not b or (b > 0) == (amt > 0):
            continue
        lu = None
        for mint, v in od.items():
            if mint in STABLES and v and (v > 0) == (b < 0):
                lu = abs(float(v)); break
            if mint == WSOL and v and sol_usd and (v > 0) == (b < 0):
                lu = abs(float(v)) * float(sol_usd); break
        if lu is None and sol_usd:
            lam = _lamport_delta(tx, meta, owner)
            if lam and (lam > 0) == (b < 0) and abs(lam) > 5_000_000:   # > 0.005 SOL: not just rent / fees
                lu = abs(lam) / 1e9 * float(sol_usd)
        if lu:
            leg_usd += lu
            leg_base += abs(float(b))
    if leg_usd > 0 and leg_base > 0:
        usd = leg_usd / leg_base * abs(float(amt))
    for mint, v in d.items():
        if usd is not None:
            break
        if mint in STABLES and v:
            usd = abs(float(v))
            break
    if usd is None:
        for mint, v in d.items():
            if mint == WSOL and v and sol_usd:
                usd = abs(float(v)) * float(sol_usd)
                break
    if usd is None and sol_usd:
        sol = _native_sol(tx, meta, user)
        if sol:
            usd = sol * float(sol_usd)
    if usd is None or usd <= DUST_USD:
        return None
    amt_abs = abs(float(amt))
    return {"t": int(ts), "k": "buy" if amt > 0 else "sell", "usd": round(usd, 2),
            "px": round(usd / amt_abs, 12) if amt_abs else None, "amt": amt_abs,
            "w": user, "sig": signature, "anom": False, "tok": base}


def _default_sol_usd():
    now = time.time()
    if _sol["usd"] and now - _sol["t"] < 120:
        return _sol["usd"]
    try:
        import pulse
        px, ts = pulse._sol.get("usd"), pulse._sol.get("t") or 0
        if px and now - ts < 600:
            _sol.update(t=now, usd=float(px))
            return _sol["usd"]
    except Exception:
        pass
    try:
        req = urllib.request.Request(
            "https://lite-api.jup.ag/price/v3?ids=" + WSOL,
            headers={"Accept": "application/json", "User-Agent": "xScanner read-only"})
        with _safe_net.urlopen(req, timeout=4) as r:
            import json
            d = json.loads(r.read().decode())
        px = float((d.get(WSOL) or {}).get("usdPrice") or 0)
        if px > 0:
            _sol.update(t=now, usd=px)
            return px
    except Exception:
        pass
    return _sol["usd"]


def _default_gt(pool, token):
    import trader
    return trader.trades(pool, token)


def _default_rpc(method, params):
    import sol_rpc
    # gap=0: this is a person waiting. sol_rpc's default gap is for the background scan.
    return sol_rpc.call(method, params, timeout=8, gap=0)


def _learn_vault(tx, pool, token):
    """The pool's token vault, read off a swap we already parsed. Swaps always write to it; bots that merely touch the
    pool account do not, so listing signatures of the vault skips almost all non-swap noise (fix22)."""
    try:
        keys = [k.get("pubkey") if isinstance(k, dict) else k for k in _keys(tx)]
        for b in (tx.get("meta") or {}).get("postTokenBalances") or []:
            if b.get("mint") == token and b.get("owner") == pool and 0 <= b.get("accountIndex", -1) < len(keys):
                return keys[b["accountIndex"]]
    except Exception:
        pass
    return None


def _rpc_tape(pool, token, rpc, sol_usd, ref_px=None, budget=None):
    """Read recent swaps. `budget` (seconds) caps how long this call keeps reading; reads that finish are saved in _seen
    as they land, so a caller that gave up waiting still benefits on the next poll."""
    if sol_usd is None:
        sol_usd = _default_sol_usd()
    budget = TX_BUDGET_S if budget is None else budget
    with _lock:
        vault = _vault.get(pool)
    addr = vault or pool
    sigs = rpc("getSignaturesForAddress", [addr, {"limit": SIG_LIMIT}]) or []
    if not isinstance(sigs, list):
        return None
    sk = _k(pool, token)
    with _lock:
        seen = _seen.setdefault(sk, {})
        have = set(seen)
    limit = TX_FIRST if not have else TX_LIMIT
    todo = [s["signature"] for s in sigs
            if isinstance(s, dict) and not s.get("err") and s.get("signature") and s["signature"] not in have][:limit]

    def one(sig):
        try:
            tx = rpc("getTransaction", [sig, {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 1}])
        except Exception:
            return sig, False            # a failed / rate-limited read is NOT remembered: retried on the next refresh
        row = parse_swap(tx, pool, token, sig, sol_usd)
        if row and not vault:
            v = _learn_vault(tx, pool, token)
            if v:
                with _lock:
                    _vault[pool] = v
        return sig, row

    def record(f):
        try:
            sig, row = f.result()
        except Exception:
            return
        if row is not False:
            with _lock:
                _seen.setdefault(sk, {})[sig] = row

    if len(todo) > 2:
        from concurrent.futures import ThreadPoolExecutor, wait as _wait
        ex = ThreadPoolExecutor(max_workers=TX_WORKERS)
        futs = [ex.submit(one, sig) for sig in todo]
        for f in futs:
            f.add_done_callback(record)       # also records reads that finish after we stop waiting
        _wait(futs, timeout=budget)
        ex.shutdown(wait=False, cancel_futures=False)
    else:
        for sig in todo:
            record_f = one(sig)
            if record_f[1] is not False:
                with _lock:
                    _seen.setdefault(sk, {})[sig] = record_f[1]
    return _assemble_seen(pool, token, sigs, ref_px)


def _assemble_seen(pool, token, sigs=None, ref_px=None):
    sk = _k(pool, token)
    with _lock:
        seen = dict(_seen.get(sk) or {})
    rows = sorted((r for r in seen.values() if r), key=lambda r: -int(r["t"]))[:KEEP_ROWS]
    if sigs is not None:
        keep = {r["sig"] for r in rows} | {s.get("signature") for s in sigs if isinstance(s, dict)}
        with _lock:
            if sk in _seen:
                _seen[sk] = {k: v for k, v in _seen[sk].items() if k in keep}
            if len(_seen) > 300:
                for k in list(_seen)[:100]: _seen.pop(k, None)
    if not rows:
        return None
    return _finalize(_assemble(rows, NOTE_RPC, "solana_rpc"), token, ref_px)


def _mark_user():
    try:
        import pace
        return pace.PRIORITY.set("user")
    except Exception:
        return None


def _unmark(token):
    if token is None:
        return
    try:
        import pace
        pace.PRIORITY.reset(token)
    except Exception:
        pass


def in_band(px, ref):
    """fix20: True when a row price is within 0.5x-2x of the live tick (or there is no tick to compare with)."""
    if not ref or ref <= 0:
        return True
    return bool(px) and ref / BAND <= px <= ref * BAND


def _median_px(rows):
    px = sorted(r["px"] for r in sorted(rows, key=lambda r: -int(r["t"]))[:5] if r.get("px"))
    return px[len(px) // 2] if len(px) >= 3 else None


def _finalize(payload, token, ref_px=None):
    """fix22: one honest pass for every source (GeckoTerminal, RPC, cached).

    Rows get `dev` (price vs the live price). Rows outside 0.5x-2x of the live price, or older than OLD_S and more than 30% off,
    are dropped. If that would leave nothing (the coin moved a lot and every trade we can see is old), the rows are kept but
    each is marked `hist` and the tape says so, instead of silently showing an old price as if it were current.
    """
    rows = payload.get("trades") or []
    if not rows:
        return payload
    ref = ref_px if ref_px is not None else _ref_price(token)
    if not ref:
        ref = _median_px(rows)
    if not ref or ref <= 0:
        return payload
    now = time.time()
    rows = [dict(r) for r in rows]
    for r in rows:
        r["dev"] = round(r["px"] / ref - 1.0, 3) if r.get("px") else None
    def ok(r):
        if r.get("anom") or not in_band(r.get("px"), ref):
            return False
        return not (now - int(r["t"]) > OLD_S and abs(r.get("dev") or 0) > 0.30)
    keep = [r for r in rows if ok(r)]
    if keep:
        if len(keep) == len(rows):
            out = dict(payload); out["trades"] = rows
            return out
        out = _assemble(keep, payload.get("note") or "", payload.get("source") or "geckoterminal",
                        stale=payload.get("stale", False), stale_reason=payload.get("stale_reason"))
        out["n_seen"] = payload.get("n_seen", len(keep))
        out["dropped_out_of_band"] = len(rows) - len(keep)
        return out
    for r in rows:
        r["hist"] = True
    out = _assemble(rows, payload.get("note") or "", payload.get("source") or "geckoterminal", stale=True,
                    stale_reason="no recent trades near the live price; these are older swaps at their historical prices")
    out["historical"] = True
    out["live_px"] = ref
    return out


def _banded(payload, token, ref_px=None):      # kept for callers / tests of the fix20 name
    return _finalize(payload, token, ref_px)


def _load(pool, token, gt, rpc, sol_usd, ref_px=None):
    gt_payload, gt_err = None, None
    try:
        gt_payload = (gt or _default_gt)(pool, token)
    except Exception as e:
        gt_err = e
    if isinstance(gt_payload, dict) and gt_payload.get("available") and not gt_payload.get("stale"):
        out = _finalize(dict(gt_payload), token, ref_px)
        out["source"] = out.get("source") or "geckoterminal"
        if out.get("trades"):
            return out
        # Empty "success" from GeckoTerminal is not proof the pool has no swaps — fall through
        # to RPC / last-good rather than publishing 0 rows over a tape we already had.
    rpc_err = None
    rpc_payload = None
    try:
        rpc_payload = _rpc_tape(pool, token, rpc or _default_rpc, sol_usd, ref_px=ref_px, budget=BG_BUDGET_S)
    except Exception as e:
        rpc_err = e
    if isinstance(rpc_payload, dict) and rpc_payload.get("available") and rpc_payload.get("trades"):
        return _finalize(rpc_payload, token, ref_px)
    if isinstance(gt_payload, dict) and gt_payload.get("trades"):
        out = dict(gt_payload)
        out["stale"] = True
        out["available"] = True
        out["source"] = out.get("source") or "geckoterminal"
        out.setdefault("stale_reason", (gt_payload.get("stale_reason") or (str(gt_err) if gt_err else "refresh failed")))
        return _finalize(out, token, ref_px)
    part = _assemble_seen(pool, token, ref_px=ref_px)           # partial reads from an earlier / still-running fill
    if part and part.get("trades"):
        part["stale"] = True
        part["stale_reason"] = "partial: older swaps still loading"
        return part
    lg = _last_good(pool, token)
    if lg:
        return _finalize(lg, token, ref_px)
    return _unavailable(_reason(gt_payload, gt_err, rpc_err))


STALE_DEFAULT = "showing the last swaps we already had; refreshing in the background"
STALE_SHORT = "kept earlier swaps; the latest refresh only returned a shorter slice"


def _ensure_stale_reason(payload, default=STALE_DEFAULT):
    """stale=true must always carry a real sentence, never an empty string."""
    if not isinstance(payload, dict):
        return payload
    if payload.get("stale") and not str(payload.get("stale_reason") or "").strip():
        payload = dict(payload)
        payload["stale_reason"] = default
    return payload


def _looks_complete(payload, prev_n):
    """True when the new set is clearly a full refresh (e.g. a GT page), not a short RPC slice."""
    if not payload or payload.get("stale"):
        return False
    n = len(payload.get("trades") or [])
    src = payload.get("source") or ""
    if n >= prev_n:
        return True
    # A GeckoTerminal first page is complete enough to replace only when it is close to
    # the last-good size or already a full-sized page. A 20-row slice must not wipe 80.
    if src == "geckoterminal" and n >= max(40, int(prev_n * 0.8)):
        return True
    return False


def _merge_trade_rows(prev, new):
    """Union by signature; newer copy wins. Never invents a row."""
    by = {}
    for r in list(prev or []) + list(new or []):
        sig = r.get("sig")
        if not sig or r.get("anom"):
            continue
        by[sig] = r
    return sorted(by.values(), key=lambda r: -int(r.get("t") or 0))[:KEEP_ROWS]


def _tape_sigs(payload):
    return tuple(r.get("sig") for r in (payload or {}).get("trades") or [] if r.get("sig"))


def _stabilize_stale(prev, payload, pool=None):
    """Stop stale true/null flapping.

    A pool that has been served as stale (GeckoTerminal down, rows read from RPC / last-good) stays
    stale, with a real reason, across NEW signature sets too, until a complete GeckoTerminal page
    lands. A first landing is left as-is (honest: it is fresh data). Never invents rows.
    """
    if not isinstance(payload, dict) or not payload.get("trades"):
        return payload
    src = payload.get("source") or ""
    is_gt = src == "geckoterminal" and not payload.get("cached")
    if is_gt and not payload.get("stale") and _looks_complete(payload, len((prev or {}).get("trades") or [])):
        if pool:
            _sticky.discard(pool)
        return payload
    same = bool(prev and _tape_sigs(prev) and _tape_sigs(prev) == _tape_sigs(payload))
    if payload.get("stale") or same or (pool and pool in _sticky):
        payload = dict(payload)
        payload["stale"] = True
        if not str(payload.get("stale_reason") or "").strip():
            payload["stale_reason"] = (prev or {}).get("stale_reason") or STALE_DEFAULT
        if pool:
            _sticky.add(pool)
    return payload


def _store(pool, payload, now, token=None):
    """Never let a transient empty or short refresh erase a larger recent last-good tape."""
    snap = None
    with _lock:
        ck = _k(pool, token)
        prev = ((_cache.get(ck) or {}).get("payload") or {})
        prev_rows = prev.get("trades") or []
        new_rows = (payload or {}).get("trades") or []
        if not new_rows and prev_rows:
            payload = {**prev, "stale": True, "cached": True, "available": True,
                       "stale_reason": ((payload or {}).get("reason") or (payload or {}).get("stale_reason")
                                        or "refresh failed; showing the last swaps we already had")}
        elif prev_rows and new_rows and len(new_rows) < len(prev_rows) and not _looks_complete(payload, len(prev_rows)):
            merged = _merge_trade_rows(prev_rows, new_rows)
            if len(merged) > len(new_rows):
                payload = _assemble(merged, payload.get("note") or prev.get("note") or "",
                                    payload.get("source") or prev.get("source") or "cache",
                                    stale=True, stale_reason=STALE_SHORT)
                payload["cached"] = True
                payload["available"] = True
                payload["n_seen"] = max(payload.get("n_seen") or 0, len(merged), prev.get("n_seen") or 0)
        payload = _stabilize_stale(prev, payload, ck)
        payload = _ensure_stale_reason(payload)
        fresh = bool(payload.get("available") and payload.get("trades") and not payload.get("stale"))
        retry = now + (FRESH_S if fresh or payload.get("trades") else NEGATIVE_S)
        _cache[ck] = {"ts": now, "payload": payload, "retry_at": retry}
        snap = _remember(pool, payload, now, token)
        if len(_cache) > 300:
            for k in sorted(_cache, key=lambda k: _cache[k]["ts"])[:100]:
                _cache.pop(k, None)
    if snap:
        _write_disk(snap)
    return payload


def trades(pool, token=None, *, gt=None, rpc=None, sol_usd=None, allow_kick=True, ref_px=None):
    """One tape for `pool`. See the module docstring for the JSON shape.

    gt(pool, token) and rpc(method, params) are injection points for tests.
    sol_usd, when passed, prices WSOL-quoted swaps without another HTTP call.
    allow_kick is False on the stale-while-revalidate thread so it fetches
    instead of scheduling another copy of itself.
    """
    now = time.time()
    hit = None
    ck = _k(pool, token)
    with _lock:
        c = _cache.get(ck)
        old = c["payload"] if c and c["payload"].get("trades") else None
        if c and now - c["ts"] < FRESH_S:
            hit = c["payload"]
        elif allow_kick and c and old and now - c["ts"] < SWR_S:
            if now >= c.get("retry_at", 0) and ck not in _kicked:
                c["retry_at"] = now + FRESH_S
                _kick_locked(pool, token, gt, rpc, sol_usd)
            hit = {**c["payload"], "stale": True, "cached": True}
            _sticky.add(ck)
        else:
            slot = _flights.get(ck)
            if slot is None:
                ev, box = threading.Event(), {}
                _flights[ck] = (ev, box)
                leader = True
            else:
                ev, box = slot
                leader = False
    if hit is not None:
        return _fresh_out(hit, token, ref_px)
    if leader:
        def work(ev=ev, box=box):
            mark = _mark_user()
            try:
                try:
                    # the shared copy never depends on the caller's px hint: it is applied on the way out (_fresh_out)
                    data = _load(pool, token, gt, rpc, sol_usd, ref_px=None)
                except Exception as e:
                    data = _unavailable("Trades tape unavailable right now (%s)." % type(e).__name__)
                if not data.get("trades") and old:
                    data = {**old, "stale": True, "cached": True, "available": True,
                            "stale_reason": data.get("reason") or "refresh failed"}
                data = _store(pool, data, time.time(), token) or data
                box["data"] = data
            finally:
                _unmark(mark)
                with _lock:
                    _flights.pop(ck, None)
                ev.set()
        threading.Thread(target=work, name="trades-fill", daemon=True).start()
    # fix22: nobody waits longer than WAIT_S. The fill keeps running in the background and the next poll picks it up.
    ev.wait(WAIT_S)
    if "data" in box:
        return _fresh_out(box["data"], token, ref_px)
    return peek(pool, token, ref_px=ref_px)


def _fresh_out(payload, token, ref_px=None):
    """Re-apply the live-price band on the way out so a stale cache cannot show a 0.374× print as current.

    `ref_px` is the live tick the page is already showing (optional query hint). Prefer it over a
    row-median so a 8.37e-7 print is dropped when the header tick is 2.216e-6.
    """
    if payload and payload.get("trades"):
        payload = _finalize(payload, token, ref_px)
    return _ensure_stale_reason(payload)


def peek(pool, token=None, ref_px=None):
    """Best answer without waiting and without starting a fill: cache, partial, last-good, or pending.

    Never blocks long on `_lock` — the HTTP handler uses this after the hard cap.
    """
    c, seen = None, None
    got = _lock.acquire(timeout=0.2)
    try:
        if got:
            c = _cache.get(_k(pool, token))
            seen = dict(_seen.get(_k(pool, token)) or {})
    finally:
        if got:
            _lock.release()
    if c and c["payload"].get("trades"):
        return _fresh_out({**c["payload"], "stale": True, "cached": True}, token, ref_px)
    rows = sorted((r for r in (seen or {}).values() if r), key=lambda r: -int(r["t"]))[:KEEP_ROWS] if seen else []
    if rows:
        part = _finalize(_assemble(rows, NOTE_RPC, "solana_rpc"), token, ref_px)
        if part and part.get("trades"):
            part["stale"] = True
            part["stale_reason"] = "partial: older swaps still loading"
            return part
    lg = _last_good(pool, token)
    if lg:
        return lg
    out = _unavailable("Loading swaps from the chain; the tape fills in a few seconds.")
    out["pending"] = True
    return out


def serve(pool, token=None, *, gt=None, rpc=None, sol_usd=None, allow_kick=True, budget=None, ref_px=None):
    """HTTP entry: always return JSON in well under TX_BUDGET_S (default HANDLER_S=5s). Never raise."""
    cap = HANDLER_S if budget is None else float(budget)
    box, ev = {}, threading.Event()

    def run():
        try:
            box["d"] = trades(pool, token, gt=gt, rpc=rpc, sol_usd=sol_usd, allow_kick=allow_kick, ref_px=ref_px)
        except Exception as e:
            box["e"] = e
        ev.set()

    threading.Thread(target=run, name="trades-serve", daemon=True).start()
    ev.wait(max(0.05, cap))
    if "d" in box:
        return box["d"]
    d = peek(pool, token, ref_px=ref_px)
    if not d:
        d = _unavailable("Loading swaps from the chain; the tape fills in a few seconds.")
        d["pending"] = True
    elif not d.get("trades") and "e" in box:
        d = dict(d)
        d.setdefault("pending", True)
        d["reason"] = d.get("reason") or "Trades tape still loading."
    return d


def _kick_locked(pool, token, gt, rpc, sol_usd):
    """Caller holds _lock. Start one refresh if nobody is already fetching."""
    ck = _k(pool, token)
    if ck in _flights or ck in _kicked:
        return
    _kicked.add(ck)

    def run():
        mark = _mark_user()
        try:
            trades(pool, token, gt=gt, rpc=rpc, sol_usd=sol_usd, allow_kick=False)
        except Exception:
            pass
        finally:
            _unmark(mark)
            with _lock:
                _kicked.discard(ck)

    threading.Thread(target=run, name="trades-refresh", daemon=True).start()
