"""Data for the trader token page: one read-only aggregation of free public sources, with honest "pending / unavailable" parts.

Sources: DexScreener (pairs, market data, socials), Jupiter lite token stats (holders, top-10, dev %), the Solana RPC
(mint / freeze authority, pump.fun bonding curve, early-block buyers), RugCheck via bundle.py (holders table, LP lock, insiders).
Never blocks longer than ~8 s: slow parts come back as `pending` and the page asks again. No keys, no signing, no orders.
"""
import json, threading, time

import bundle as bd
import pulse
import trader as tr

_jup_cache = {}
_tok_cache = {}


def _jup_one(mint):
    c = _jup_cache.get(mint)
    if c and time.time() - c[0] < 90: return c[1]
    try:
        d = pulse._jup("search?query=" + mint)
        t = next((x for x in d if x.get("id") == mint), None) if isinstance(d, list) else None
    except Exception:
        t = None
    if t is not None: _jup_cache[mint] = (time.time(), t)
    return t or (c[1] if c else None)


def deep_links(mint, pool):
    p = pool or mint
    return [
        {"k": "jupiter", "label": "Jupiter", "url": "https://jup.ag/swap/SOL-" + mint},
        {"k": "axiom", "label": "Axiom", "url": "https://axiom.trade/meme/%s?chain=sol" % p},
        {"k": "photon", "label": "Photon", "url": "https://photon-sol.tinyastro.io/en/lp/" + p},
        {"k": "dexscreener", "label": "DexScreener", "url": "https://dexscreener.com/solana/" + p},
        {"k": "solscan", "label": "Solscan", "url": "https://solscan.io/token/" + mint},
        {"k": "rugcheck", "label": "RugCheck", "url": "https://rugcheck.xyz/tokens/" + mint},
    ]


def _pair_summary(p):
    return {"pool": p.get("pairAddress"), "dex": p.get("dexId"), "quote": (p.get("quoteToken") or {}).get("symbol"),
            "liq": tr.num((p.get("liquidity") or {}).get("usd")), "vol24": tr.num((p.get("volume") or {}).get("h24")),
            "created": int(p["pairCreatedAt"] / 1000) if p.get("pairCreatedAt") else None}


FAST_S = 2.5          # fix20: first answer as soon as the market sources are in (was: wait up to 8 s for everything)
SWR_S = 90.0          # a cached page up to this old is served at once while a refresh runs in the background
_flights = {}         # mint -> Event set when the full background build is done
_flock = threading.Lock()


def detail(mint, deadline_s=8.0, fast_s=None):
    """Everything the token page shows except our own score / story (those come from /api/lookup). Cached 6 s.

    fix20: upstream calls run in parallel and the FIRST answer returns as soon as DexScreener + Jupiter (header, price,
    pool for the chart) are back, about FAST_S at most; RugCheck holders / authorities finish in the background and are
    listed in `pending` so the page asks again. Repeat calls share one refresh (no 10 s second load)."""
    now = time.time()
    c = _tok_cache.get(mint)
    if c and now - c[0] < 6: return c[1]
    with _flock:
        ev = _flights.get(mint)
        lead = ev is None
        if lead:
            ev = _flights[mint] = threading.Event()
    if not lead:
        if c and now - c[0] < SWR_S:
            return {**c[1], "cached": True}
        ev.wait(fast_s if fast_s is not None else FAST_S)
        c2 = _tok_cache.get(mint)
        if c2: return {**c2[1], "cached": True}
        ev.wait(max(0.1, deadline_s - (time.time() - now)))
        c2 = _tok_cache.get(mint)
        return c2[1] if c2 else {"mint": mint, "found": True, "pending": ["market"], "notes": ["Still loading."], "fetched_at": int(now)}
    if c and now - c[0] < SWR_S:
        threading.Thread(target=_full, args=(mint, deadline_s, ev), daemon=True).start()
        return {**c[1], "cached": True}
    return _full(mint, deadline_s, ev, fast_s=FAST_S if fast_s is None else fast_s)


def _full(mint, deadline_s, ev, fast_s=None):
    t0 = time.time()
    box = {}

    def job(name, fn):
        def run():
            try: box[name] = fn()
            except Exception as e: box[name] = ("__err__", "%s: %s" % (type(e).__name__, e))
        th = threading.Thread(target=run, daemon=True); th.start(); return th

    try:
        row = pulse.get_row(mint)
        ths = {"ds": job("ds", lambda: tr.ds_tokens([mint])),
               "jup": job("jup", lambda: _jup_one(mint)),
               "mint": job("mint", lambda: tr.mint_state(mint)),
               "rc": job("rc", lambda: (bd.fetch_raw(mint, 6), bd.get_raw(mint)))}
        curve_acct = row.get("cp") if row and row.get("cp") else (tr.bonding_curve_pda(mint) if mint.endswith("pump") else None)
        if curve_acct:
            ths["curve"] = job("curve", lambda: tr.curves([curve_acct], ttl=3.0).get(curve_acct))
        if fast_s:
            while time.time() - t0 < deadline_s:
                market = ("ds" in box) + ("jup" in box)
                if market == 2 and ("curve" in box or "curve" not in ths): break
                if time.time() - t0 >= fast_s and (market >= 1 or row or _fallback(mint)): break
                time.sleep(0.05)
            if all(k in box for k in ths):
                out = _build(mint, row, dict(box), curve_acct, t0, store=True)
                return out
            part = _build(mint, row, dict(box), curve_acct, t0, store=False, missing=[k for k in ths if k not in box])
            if part.get("found") and part.get("market"):
                # shared with callers that arrive while the rest finishes (served as stale-while-revalidate, never as fresh)
                _tok_cache[mint] = (time.time() - 6.0, part)

            def finish(ev=ev):
                try:
                    for th in ths.values(): th.join(max(0.1, deadline_s - (time.time() - t0)))
                    _build(mint, row, dict(box), curve_acct, t0, store=True)
                finally:
                    _done(mint, ev)
            threading.Thread(target=finish, daemon=True).start()
            ev = None          # finish() releases the flight
            return part
        for th in ths.values(): th.join(max(0.1, deadline_s - (time.time() - t0)))
        return _build(mint, row, dict(box), curve_acct, t0, store=True)
    finally:
        if ev is not None:
            _done(mint, ev)


PAIR_CHECK_FAILED = "Could not check for a trading pair right now (%s). This is not a claim that no market exists; retrying in the background."


def _why_pair(ds_err):
    msg = str(ds_err[1])[:60] if ds_err and len(ds_err) > 1 else "sources are slow"
    low = msg.lower()
    if "429" in low or "rate" in low:
        return "DexScreener rate-limited: " + msg
    if "timed out" in low or "timeout" in low:
        return "DexScreener timed out"
    return "DexScreener unavailable: " + msg


def _fallback(mint, ds_err=None):
    """fix22: DexScreener / Jupiter did not answer (429, timeout). Never leave the page on a skeleton: serve the newest
    thing we hold (an older full answer, the chain tick, or the cached DexScreener pull) with an honest note, and let the
    background fetch + the page's re-poll upgrade it."""
    why = "DexScreener is rate-limited (%s)" % (str(ds_err[1])[:60] if ds_err else "slow") if ds_err else "Market sources are slow"
    old = _tok_cache.get(mint)
    if old and old[1].get("market") and not old[1].get("fallback"):
        out = {**old[1], "cached": True, "stale": True}
        out["notes"] = [n for n in old[1].get("notes", []) if "retrying" not in n] + \
            ["%s: showing the last full answer from %d s ago; retrying in the background." % (why, int(time.time() - old[0]))]
        out["pending"] = sorted(set(out.get("pending", [])) | {"market details"})
        return out
    px = mc = liq = None
    t = tr._tick_cache.get(mint)
    if t and t[1].get("px"):
        px, mc = tr.num(t[1].get("px")), tr.num(t[1].get("mc"))
    try:
        import confidence as cf
        ds = (cf._cache.get(mint) or {}).get("ds") or {}
        px = px or tr.num(ds.get("price")); mc = mc or tr.num(ds.get("mcap")); liq = tr.num(ds.get("liq"))
    except Exception:
        pass
    lkc = None
    try:                                   # ax2: a recent /api/lookup scan of this mint knows its pool, name and market
        import lookup as lk
        lkc = (lk.stale_cached(mint) or (None, None))[0]
    except Exception:
        lkc = None
    if lkc and lkc.get("pool"):
        mk = {"px": px or tr.num(lkc.get("price_usd")), "mc": mc or tr.num(lkc.get("mcap")), "lq": liq or tr.num(lkc.get("liq")),
              "v24": tr.num(lkc.get("vol24")), "b1": lkc.get("buys1h"), "s1": lkc.get("sells1h"), "b5": lkc.get("buys5"), "s5": lkc.get("sells5"),
              "pc5": tr.num(lkc.get("pc5")), "pc1": tr.num(lkc.get("pc1")), "pc24": tr.num(lkc.get("pc24")), "dex": lkc.get("dex"),
              "flow_src": "lookup"}
        return {"mint": mint, "found": True, "pending": ["market details", "security"], "fetched_at": int(time.time()),
                "notes": ["%s: showing this token from its last scan. Full market details are retrying in the background." % why],
                "name": lkc.get("name"), "symbol": lkc.get("symbol"), "pool": lkc.get("pool"), "stale": True, "fallback": True,
                "market": mk, "pairs": [], "socials": {}, "links": deep_links(mint, lkc.get("pool"))}
    if not px:
        return None
    out = {"mint": mint, "found": True, "pending": ["market details", "security"], "fetched_at": int(time.time()),
           "notes": ["%s: showing the price from our last on-chain/cached read. Full market details are retrying in the background." % why],
           "pool": None, "stale": True, "fallback": True,
           "market": {"px": px, "mc": mc, "lq": liq}, "pairs": [], "socials": {}, "links": deep_links(mint, None)}
    return out


def _done(mint, ev):
    with _flock:
        if _flights.get(mint) is ev:
            _flights.pop(mint, None)
    ev.set()


def _build(mint, row, box, curve_acct, t0, store=True, missing=()):
    out = {"mint": mint, "pending": [], "notes": [], "fetched_at": int(time.time())}
    for k in ("ds", "jup", "mint", "rc", "curve"):
        if isinstance(box.get(k), tuple) and box[k] and box[k][0] == "__err__": out["notes"].append("%s unavailable (%s)" % (k, box[k][1]))
    pairs = box.get("ds") if isinstance(box.get("ds"), list) else []
    best = tr.best_pair(pairs, mint)
    jt = box.get("jup") if isinstance(box.get("jup"), dict) else None
    raw, raw_age = (box.get("rc") or (None, (None, None)))[1] if isinstance(box.get("rc"), tuple) and box["rc"][0] != "__err__" else (None, None)
    ms = box.get("mint") if isinstance(box.get("mint"), dict) else {}
    cv = box.get("curve") if isinstance(box.get("curve"), dict) else None
    if "mint" in missing: out["pending"].append("security")

    # ---- header + market
    ds_err = box.get("ds") if isinstance(box.get("ds"), tuple) else None
    if best is None and row is None and jt is None:
        fb = _fallback(mint, ds_err)
        if fb:
            return fb
        if missing and ("ds" in missing or "jup" in missing):
            out["found"] = True; out["pending"].append("market")
            out["notes"].append("Market data is still loading.")
            return out
        # fix27: only say "no market" when a source ANSWERED and had none. A 429 / timeout / 5xx is
        # "could not check", not "no pair".
        if ds_err or any(isinstance(box.get(k), tuple) and box.get(k) and box[k][0] == "__err__" for k in ("ds", "jup")):
            out["found"] = True; out["pending"].append("market"); out["unverified_pair"] = True
            out["notes"].append(PAIR_CHECK_FAILED % _why_pair(ds_err))
            return out
        # ax2: Jupiter's token search swallows a 429 as 'no result', and DexScreener can lag a fresh PumpSwap pool, so an
        # active graduated coin (r/acc) dead-ended on "No market found". A real recent trade on Jupiter's chart API proves
        # the market exists: show it with the price and let the page re-poll for the rest.
        lp, lt = tr._jup_last_trade(mint)
        if lp:
            out["found"] = True; out["pending"].append("market"); out["unverified_pair"] = True
            out["pool"] = curve_acct
            out["market"] = {"px": lp, "last_trade_t": lt}
            out["links"] = deep_links(mint, curve_acct)
            out["notes"].append("Market sources are slow: showing the latest trade price from Jupiter; pair details are retrying.")
            return out
        out["found"] = False
        out["notes"].append("No market found for this token yet (DexScreener answered and has no pair, and it is not on our board).")
        return out
    out["found"] = True
    bt = (best or {}).get("baseToken") or {}
    out["name"] = bt.get("name") or (jt or {}).get("name") or (row or {}).get("n")
    out["symbol"] = bt.get("symbol") or (jt or {}).get("symbol") or (row or {}).get("s")
    out["img"] = ((best or {}).get("info") or {}).get("imageUrl") or (jt or {}).get("icon") or (row or {}).get("img")
    pool = (best or {}).get("pairAddress") or (row or {}).get("p") or curve_acct
    out["pool"] = pool
    tx, vol, pc = ((best or {}).get("txns") or {}), ((best or {}).get("volume") or {}), ((best or {}).get("priceChange") or {})
    s5, s1 = ((jt or {}).get("stats5m") or {}), ((jt or {}).get("stats1h") or {})
    mc = tr.num((best or {}).get("marketCap"), tr.num((best or {}).get("fdv"))) or (jt or {}).get("mcap") or (row or {}).get("mc")
    out["market"] = {
        "px": tr.num((best or {}).get("priceUsd")) or (jt or {}).get("usdPrice") or (row or {}).get("px"), "mc": mc,
        "lq": _first_real(tr.num(((best or {}).get("liquidity") or {}).get("usd")), (jt or {}).get("liquidity"), (row or {}).get("lq")),
        "v5": tr.num(vol.get("m5")), "v1": tr.num(vol.get("h1")), "v6": tr.num(vol.get("h6")), "v24": tr.num(vol.get("h24")),
        "b5": (tx.get("m5") or {}).get("buys"), "s5": (tx.get("m5") or {}).get("sells"), "b1": (tx.get("h1") or {}).get("buys"), "s1": (tx.get("h1") or {}).get("sells"),
        "b24": (tx.get("h24") or {}).get("buys"), "s24": (tx.get("h24") or {}).get("sells"),
        "pc5": tr.num(pc.get("m5")), "pc1": tr.num(pc.get("h1")), "pc6": tr.num(pc.get("h6")), "pc24": tr.num(pc.get("h24")),
        "dex": (best or {}).get("dexId") or (row or {}).get("d"), "quote": ((best or {}).get("quoteToken") or {}).get("symbol") or (row or {}).get("q"),
        "created": (row or {}).get("cr") or (_iso(jt, "createdAt")) or (int(best["pairCreatedAt"] / 1000) if best and best.get("pairCreatedAt") else None),
        "migrated_at": (row or {}).get("mg"), "ds_url": (best or {}).get("url"),
    }
    _flow_fallback(out["market"], s5, s1, row)
    out["pairs"] = sorted([_pair_summary(p) for p in pairs if (p.get("baseToken") or {}).get("address") == mint], key=lambda x: -(x["liq"] or 0))[:6]
    info = (best or {}).get("info") or {}
    soc = {s.get("type"): s.get("url") for s in info.get("socials") or [] if isinstance(s, dict)}
    webs = [w.get("url") for w in info.get("websites") or [] if isinstance(w, dict)]
    out["socials"] = {"twitter": soc.get("twitter") or (jt or {}).get("twitter") or (row or {}).get("tw"), "telegram": soc.get("telegram") or (jt or {}).get("telegram") or (row or {}).get("tg"),
                      "website": (webs[0] if webs else None) or (jt or {}).get("website") or (row or {}).get("web")}
    out["links"] = deep_links(mint, pool)
    # ---- bonding curve
    dex = out["market"]["dex"]
    if cv and dex in pulse.CURVE_DEX:
        out["curve"] = {"progress": cv["progress"], "complete": cv["complete"], "real_sol": cv["real_sol"], "source": "chain",
                        "note": "Read from the pump.fun bonding-curve account on chain. A curve completes when its real token reserve hits zero, then the pool moves to PumpSwap."}
    elif cv and dex in tr.AMM_DEX:
        out["curve"] = {"progress": 100.0, "complete": True, "source": "chain", "note": "Bonding curve complete: the token has migrated to an AMM pool."}
    elif dex in pulse.CURVE_DEX:
        est = tr.curve_from_mcap(mc, pulse._sol["usd"])
        out["curve"] = {"progress": est, "complete": False, "source": "est" if est is not None else None,
                        "note": "Estimated from market cap (RPC unavailable)." if est is not None else "Curve progress unavailable."}
    # ---- security
    holders_ct = (jt or {}).get("holderCount") if jt else None
    au = (jt or {}).get("audit") or {}
    sec = {}
    ma = ms.get("mint_auth") if "mint_auth" in ms else (raw or {}).get("mint_auth") if raw else None
    fa = ms.get("freeze_auth") if "freeze_auth" in ms else (raw or {}).get("freeze_auth") if raw else None
    known_auth = "mint_auth" in ms or raw is not None or au.get("mintAuthorityDisabled") is not None
    sec["mint_authority"] = {"known": known_auth, "disabled": (ma is None) if ("mint_auth" in ms or raw) else au.get("mintAuthorityDisabled"), "who": ma,
                             "source": "chain" if "mint_auth" in ms else "rugcheck" if raw else "jupiter" if au else None}
    sec["freeze_authority"] = {"known": "freeze_auth" in ms or raw is not None or au.get("freezeAuthorityDisabled") is not None,
                               "disabled": (fa is None) if ("freeze_auth" in ms or raw) else au.get("freezeAuthorityDisabled"), "who": fa,
                               "source": "chain" if "freeze_auth" in ms else "rugcheck" if raw else "jupiter" if au else None}
    sec["token2022"] = ms.get("token2022")
    tf = (raw or {}).get("transfer_fee") or {}
    sec["transfer_fee_pct"] = tf.get("pct") if tf else None
    lp_note, lp_val = None, None
    if dex in pulse.CURVE_DEX:
        lp_note = "Still on the pump.fun bonding curve: there is no LP token to pull. The liquidity sits in the curve until migration."
    elif dex == "pumpswap" or (raw and (raw.get("launchpad") or "").lower().startswith("pump")):
        lp_note = "pump.fun burns the LP tokens when a token migrates to PumpSwap."
    if raw:
        lps = [m["lp"].get("lpLockedPct") for m in raw.get("markets") or [] if m.get("lp") and m["lp"].get("lpLockedPct") is not None]
        lp_val = max(lps) if lps else None
    sec["lp"] = {"locked_pct": lp_val, "note": lp_note, "source": "rugcheck" if lp_val is not None else None}
    sec["top10_pct"] = au.get("topHoldersPercentage") if au.get("topHoldersPercentage") is not None else (row or {}).get("t10")
    dev_pct = au.get("devBalancePercentage")
    if dev_pct is None and (row or {}).get("dv") is not None:
        dev_pct = (row or {}).get("dv")                    # axiom-pro: Pulse already holds Jupiter's dev % for board tokens
    if dev_pct is None and raw and (jt or {}).get("dev"):
        hit = next((h for h in raw.get("top") or [] if isinstance(h, dict) and h.get("owner") == jt.get("dev")), None)
        if hit and hit.get("pct") is not None: dev_pct = hit.get("pct")
    sec["dev"] = {"wallet": (jt or {}).get("dev") or (raw or {}).get("creator"), "balance_pct": dev_pct, "launched": au.get("devMints"),
                  "creator_rugged": (raw or {}).get("rugged") if raw else None}
    # One source for the header count: Jupiter first. Do not later overwrite it with a conflicting RugCheck total.
    if holders_ct is not None:
        sec["holders"], sec["holders_source"] = holders_ct, "jupiter"
    elif raw and raw.get("holders") is not None:
        sec["holders"], sec["holders_source"] = raw.get("holders"), "rugcheck"
    elif row and row.get("h") is not None:
        sec["holders"], sec["holders_source"] = row.get("h"), "pulse"
    else:
        sec["holders"], sec["holders_source"] = None, None
    sec["insiders"] = {"networks": len((raw or {}).get("insider_networks") or []), "wallets": (raw or {}).get("insiders_detected"),
                       "top_holders_flagged": sum(1 for h in (raw or {}).get("top") or [] if h.get("insider"))} if raw else None
    sec["risks"] = (raw or {}).get("risks") if raw else None
    sec["rugcheck_score"] = (raw or {}).get("score") if raw else None
    out["security"] = sec
    # ---- holders table (RugCheck top holders)
    if raw:
        lpa = set(raw.get("lp_accts") or []) | ({curve_acct} if curve_acct else set())
        rows = []
        for i, h in enumerate(raw.get("top") or [], 1):
            pool_like = (h.get("address") in lpa) or (h.get("owner") in lpa)
            rows.append({"rank": i, "owner": h.get("owner") or h.get("address"), "pct": round(h.get("pct") or 0, 3), "insider": h.get("insider"), "pool": pool_like,
                         "dev": bool(sec["dev"]["wallet"] and (h.get("owner") == sec["dev"]["wallet"]))})
        out["holders"] = {"rows": rows, "age_s": int(raw_age or 0), "source": "rugcheck", "total": sec["holders"]}
    else:
        out["holders"] = None; out["pending"].append("holders")
    # ---- early buyers: snipers / bundle (pump.fun curve only; runs in the background, the page polls)
    if curve_acct and dex in (pulse.CURVE_DEX | tr.AMM_DEX):
        e = tr.early_cached(mint)
        if e is None:
            def run_early(): 
                try: tr.early_scan(mint, curve_acct, sec["dev"]["wallet"], max_pages=5, max_tx=16, budget_s=14.0)
                except Exception: pass
            if not _early_running.get(mint) or time.time() - _early_running[mint] > 40:
                _early_running[mint] = time.time(); threading.Thread(target=run_early, daemon=True).start()
            out["pending"].append("early")
        out["early"] = e
    else:
        out["early"] = {"status": "n/a", "reason": "Early-block buyer scan only works for pump.fun launches."}
    if not best: out["pending"].append("market")
    if not jt: out["notes"].append("Jupiter token stats unavailable right now (holders, top-10 and dev % may be missing).")
    out["took_s"] = round(time.time() - t0, 2)
    if not store:
        out["partial"] = True
        return out
    _tok_cache[mint] = (time.time(), out)
    if len(_tok_cache) > 200:
        for k in sorted(_tok_cache, key=lambda k: _tok_cache[k][0])[:80]: _tok_cache.pop(k, None)
    return out


_early_running = {}


def _first_real(*vals):
    """axiom-pro: first liquidity that is a real dollar amount. DexScreener reports a pump.fun bonding-curve 'pair' with a
    sub-dollar liquidity (the header showed Liquidity $0.5646), so values under $1 are skipped for the next source."""
    for v in vals:
        try:
            f = float(v)
        except (TypeError, ValueError):
            continue
        if f == f and f >= 1: return f
    return None


def _fnum(v):
    try:
        v = float(v)
        return v if v == v and v >= 0 else None
    except (TypeError, ValueError):
        return None


def _flow_fallback(m, s5, s1, row):
    """axiom-pro: 1h / 5m volume, buys, sells and net flow for the token page mini bar. DexScreener has no pair for a
    pump.fun token still on its bonding curve, so those fields were null ('1h Vol —, Buys —, Sells —, Net 0').
    Fill the gaps from Jupiter's stats1h / stats5m (numBuys, numSells, buyVolume, sellVolume, numTraders), then from the
    Pulse row. Sources already present are never overwritten."""
    row = row or {}
    src = m.get("flow_src") or ("dexscreener" if m.get("b1") is not None else None)
    for win, st in (("1", s1 or {}), ("5", s5 or {})):
        bv, sv = _fnum(st.get("buyVolume")), _fnum(st.get("sellVolume"))
        if m.get("b" + win) is None and st.get("numBuys") is not None:
            m["b" + win] = int(st.get("numBuys") or 0); src = src or "jupiter"
        if m.get("s" + win) is None and st.get("numSells") is not None:
            m["s" + win] = int(st.get("numSells") or 0)
        if m.get("v" + win) is None and (bv is not None or sv is not None):
            m["v" + win] = (bv or 0) + (sv or 0)
        if bv is not None or sv is not None:
            m["bv" + win], m["sv" + win] = bv, sv
            m["nf" + win] = (bv or 0) - (sv or 0)           # net flow in USD: buy volume minus sell volume
        if st.get("numTraders") is not None:
            m["tr" + win] = int(st.get("numTraders") or 0)
        if st.get("numNetBuyers") is not None:
            m["nb" + win] = int(st.get("numNetBuyers") or 0)
        if m.get("b" + win) is None and row.get("b" + win) is not None:
            m["b" + win] = row.get("b" + win); src = src or "pulse"
        if m.get("s" + win) is None and row.get("s" + win) is not None:
            m["s" + win] = row.get("s" + win)
        if m.get("v" + win) is None and row.get("v" + win) is not None:
            m["v" + win] = _fnum(row.get("v" + win))
    if m.get("v24") is None and row.get("v24") is not None:
        m["v24"] = _fnum(row.get("v24"))
    m["flow_src"] = src
    return m


def _iso(t, k):
    try: return pulse._iso_epoch((t or {}).get(k))
    except Exception: return None
