"""Live Coin Narrative & Tweet Attribution Engine: "why is this coin moving, and because of whom?"

Everything here is deterministic and built only from data the app already holds, plus (optionally) the X API:

  * gain / flow numbers   Pulse rows (DexScreener / Jupiter / Gecko), the scanner report, the token-page cache and the
                          pricehist.py snapshots. A value nobody measured stays None (the UI prints "—"); nothing is estimated.
  * spike start (t_spike) the trough before the latest run-up in our own minute snapshots (pricehist.py). Without
                          snapshots, DexScreener's 5m / 1h windows give an approximate window, flagged approx=True.
  * who                   1) the token's own X link: a /status/<id> link names the account and, via the snowflake id, the
                             exact UTC time of the post (no API call); a profile link names the project account.
                          2) X posts already stored by the scanner / X Live feed (x_raw.json, x_feed.json), matched with
                             story.py's rules (mint, or an unambiguous $TICKER / name).
                          3) only when X_BEARER_TOKEN is set: X API v2 recent search for "<mint>" or "$TICKER solana",
                             under a strict per-hour request budget with 429 backoff.
                          Each matched post is labelled by time against t_spike: catalyst (up to 60 min before the move),
                          during (inside an approximate window), reaction (after), context (older), creator (the
                          launch-link / project account). Known paid-shill accounts and template spam are flagged "shill".

Threading: one daemon worker does all slow work (X calls, flushes). HTTP handlers only read memory and enqueue
(get_card / get_pills never touch the network). Persistence: LIVE_DIR/narrative.json, plus a narrative_cards table in
Postgres when DATABASE_URL is set (same psycopg pattern as accounts.py), both written from the worker thread only.
"""
import json, math, os, re, threading, time, urllib.error, urllib.parse, urllib.request
from collections import deque
from datetime import datetime, timezone, timedelta

import safety as _safe
import story as st_

HERE = os.path.dirname(os.path.abspath(__file__))
MYT = timezone(timedelta(hours=8))
SNOWFLAKE_EPOCH_MS = 1288834974657           # Twitter/X snowflake epoch (2010-11-04T01:42:54.657Z)
X_SEARCH = "https://api.x.com/2/tweets/search/recent"
HANDLE_RE = re.compile(r"^[A-Za-z0-9_]{1,15}$")
RESERVED = {"i", "home", "search", "intent", "hashtag", "share", "explore", "settings", "messages", "notifications", "communities",
            "login", "signup", "tos", "privacy", "compose", "web"}
MINT_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
CATALYST_WINDOW_S = 3600


def _envf(name, default):
    try: return float(os.environ.get(name, "") or default)
    except ValueError: return float(default)


def _envi(name, default):
    return int(_envf(name, default))


def enabled():
    return os.environ.get("NARRATIVE", "1").strip().lower() not in ("0", "false", "no", "off")


def _token():
    return (os.environ.get("X_BEARER_TOKEN") or "").strip()


def _num(v):
    if v is None or isinstance(v, bool): return None
    try:
        f = float(v)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _int(v):
    f = _num(v)
    return int(f) if f is not None else None


# ------------------------------------------------------------------------------------------------ X links & snowflakes
def snowflake_ms(tweet_id):
    """Exact UTC creation time (epoch ms) encoded in an X post id, or None for ids that are not snowflakes."""
    try:
        i = int(str(tweet_id).strip())
    except (TypeError, ValueError):
        return None
    if i <= 0 or i >= 1 << 63: return None
    ms = (i >> 22) + SNOWFLAKE_EPOCH_MS
    if ms < 1288834974657 + 86400000 or ms > time.time() * 1000 + 86400000: return None   # pre-snowflake ids / future junk
    return ms


def parse_x_link(url):
    """x.com / twitter.com link -> {"kind": "status"|"profile", "handle", "id", "created_ms", "url"} or None.
    x.com/i/status/<id> keeps the id and time with handle None. Community / search / intent links give None."""
    u = _safe.x_url(url) if isinstance(url, str) else None
    if not u: return None
    p = urllib.parse.urlparse(u)
    parts = [s for s in p.path.split("/") if s]
    if not parts: return None
    if len(parts) >= 3 and parts[1] == "status" or (len(parts) >= 4 and parts[:3] == ["i", "web", "status"]):
        tid = parts[3] if parts[0] == "i" and parts[1] == "web" else parts[2]
        if not tid.isdigit() or len(tid) > 25: return None
        h = parts[0] if parts[0].lower() not in RESERVED and HANDLE_RE.match(parts[0]) else None
        ms = snowflake_ms(tid)
        return {"kind": "status", "handle": h, "id": tid, "created_ms": ms,
                "url": f"https://x.com/{h or 'i'}/status/{tid}"}
    h = parts[0]
    if h.lower() in RESERVED or not HANDLE_RE.match(h): return None
    return {"kind": "profile", "handle": h, "id": None, "created_ms": None, "url": f"https://x.com/{h}"}


def _iso_ms(v):
    if v is None: return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(v * 1000) if v < 1e11 else int(v)
    try:
        return int(datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return None


def fmt_myt(ms):
    if not ms: return None
    return datetime.fromtimestamp(ms / 1000, MYT).strftime("%d %b %H:%M MYT")


def _hm_myt(ms):
    return datetime.fromtimestamp(ms / 1000, MYT).strftime("%H:%M MYT") if ms else None


def _ago(sec):
    sec = max(0, int(sec))
    if sec < 90: return f"{sec}s"
    if sec < 5400: return f"{round(sec / 60)} min"
    if sec < 172800: return f"{sec / 3600:.1f} h".replace(".0 h", " h")
    return f"{round(sec / 86400)} d"


# ------------------------------------------------------------------------------------------------ deterministic metrics
def _net(b, s):
    b, s = _int(b), _int(s)
    return None if b is None or s is None else b - s


def metrics(row=None, scan=None, tp=None, now=None):
    """Exact numbers from Pulse row (short keys), scanner coin and token-page detail. Missing stays None."""
    row, scan, tp = row or {}, scan or {}, tp or {}
    now = now or time.time()
    mk = tp.get("market") or {}
    sec = tp.get("security") or {}
    rc = scan.get("rugcheck") or {}
    m5, h1 = scan.get("m5") or [None, None], scan.get("h1") or [None, None]

    def first(*vals):
        for v in vals:
            f = _num(v)
            if f is not None: return f
        return None

    out = {
        "pc5": first(row.get("pc5"), mk.get("pc5"), scan.get("pc5")),
        "pc1": first(row.get("pc1"), mk.get("pc1"), scan.get("pc1")),
        "pc24": first(row.get("pc24"), mk.get("pc24"), scan.get("pc24")),
        "mc": first(row.get("mc"), mk.get("mc"), scan.get("mcap")),
        "px": first(row.get("px"), mk.get("px")),
        "lq": first(row.get("lq"), mk.get("lq"), scan.get("liq")),
        "v5": first(row.get("v5"), mk.get("v5")),
        "v1": first(row.get("v1"), mk.get("v1")),
        "v24": first(row.get("v24"), mk.get("v24"), scan.get("vol24")),
        "b5": _int(first(row.get("b5"), mk.get("b5"), m5[0] if len(m5) > 0 else None)),
        "s5": _int(first(row.get("s5"), mk.get("s5"), m5[1] if len(m5) > 1 else None)),
        "b1": _int(first(row.get("b1"), mk.get("b1"), h1[0] if len(h1) > 0 else None)),
        "s1": _int(first(row.get("s1"), mk.get("s1"), h1[1] if len(h1) > 1 else None)),
        "b24": _int(first(row.get("b24"), mk.get("b24"))),
        "s24": _int(first(row.get("s24"), mk.get("s24"))),
        "holders": _int(first(row.get("h"), sec.get("holders"), rc.get("holders"))),
        "top10": first(row.get("t10"), sec.get("top10_pct"), row.get("t10x"), rc.get("top10")),
        "dev": first(row.get("dv"), (sec.get("dev") or {}).get("balance_pct")),
        "bonding": first(row.get("cv"), (tp.get("curve") or {}).get("progress")),
        "bundle": row.get("bd") or None,
        "bundle_pct": first(row.get("bdp"), rc.get("bundle_pct")),
        "sniper_pct": first(row.get("sn")),
        "created": _int(first(row.get("cr"), mk.get("created"))),
        "migrated_at": _int(first(row.get("mg"), mk.get("migrated_at"))),
        "dex": row.get("d") or mk.get("dex") or scan.get("dex"),
    }
    for k in ("5", "1", "24"):
        out["net" + k] = _net(out["b" + k], out["s" + k])
        b, s = out["b" + k], out["s" + k]
        out["buy_share" + k] = round(b / (b + s) * 100, 1) if b is not None and s is not None and b + s > 0 else None
    out["liq_mc"] = round(out["lq"] / out["mc"] * 100, 2) if out["lq"] and out["mc"] and out["mc"] > 0 else None
    out["age_s"] = int(now - out["created"]) if out["created"] and out["created"] <= now + 60 else None
    out["migrated_age_s"] = int(now - out["migrated_at"]) if out["migrated_at"] and out["migrated_at"] <= now + 60 else None
    out["migrated"] = bool(out["migrated_at"]) or (out["dex"] in ("pumpswap", "raydium", "meteora", "orca") and out["bonding"] in (None, 100.0))
    if out["dex"] in ("pumpfun", "pump.fun", "pumpfun-amm-curve") and not out["migrated_at"]: out["migrated"] = False
    return out


def detect_spike(pts, now=None, window_s=6 * 3600, min_rise=0.15):
    """pts [[t_sec, price], ...] (ascending). The run-up start is the last point still within 3% of the trough that
    precedes the window's peak. -> {"t", "from_px", "peak_px", "peak_t", "now_px", "rise_pct", "off_peak_pct", "approx": False}
    or None when there is no rise of at least min_rise."""
    now = now or time.time()
    p = [(float(t), float(v)) for t, v in (pts or []) if _num(v) and v > 0 and _num(t) and t >= now - window_s and t <= now + 60]
    if len(p) < 3: return None
    try:
        import pricehist
        p = [(t, v) for t, v in pricehist.clean_points([[t, v] for t, v in p])]
    except Exception:
        pass
    if len(p) < 3: return None
    ip = max(range(len(p)), key=lambda i: (p[i][1], i))
    it = min(range(ip + 1), key=lambda i: (p[i][1], -i))
    lo, hi = p[it][1], p[ip][1]
    if it >= ip or hi / lo - 1 < min_rise: return None
    j = it
    while j + 1 <= ip and p[j + 1][1] <= lo * 1.03: j += 1
    last = p[-1][1]
    return {"t": int(p[j][0]), "from_px": lo, "peak_px": hi, "peak_t": int(p[ip][0]), "now_px": last,
            "rise_pct": round((hi / lo - 1) * 100, 1), "off_peak_pct": round((last / hi - 1) * 100, 1), "approx": False,
            "basis": "price snapshots"}


def approx_spike(m, now=None):
    """No snapshots: DexScreener's own windows only bound the move (approx=True, the move began inside the window)."""
    now = now or time.time()
    if (m.get("pc5") or 0) >= 15: return {"t": int(now - 300), "approx": True, "window_s": 300, "rise_pct": m["pc5"], "basis": "5m change"}
    if (m.get("pc1") or 0) >= 25: return {"t": int(now - 3600), "approx": True, "window_s": 3600, "rise_pct": m["pc1"], "basis": "1h change"}
    return None


def role_for(tweet_ms, spike, launch_handle=None, handle=None, launch_id=None, tweet_id=None, created_s=None):
    """creator | catalyst | during | reaction | context."""
    if launch_id and tweet_id and str(launch_id) == str(tweet_id): return "creator"
    if launch_handle and handle and launch_handle.lower() == handle.lower(): return "creator"
    if not tweet_ms: return "context"
    ts = tweet_ms / 1000
    if spike:
        t0 = spike["t"]
        if spike.get("approx"):
            if t0 - CATALYST_WINDOW_S <= ts <= t0: return "catalyst"
            if ts > t0: return "during"
            return "context"
        if t0 - CATALYST_WINDOW_S <= ts <= t0 + 60: return "catalyst"      # one snapshot of slack: minute resolution
        if ts > t0 + 60: return "reaction"
        return "context"
    if created_s:
        if created_s - CATALYST_WINDOW_S <= ts <= created_s + 300: return "catalyst"   # posted right before / at launch
        if ts > created_s + 300: return "reaction"
    return "context"


# ------------------------------------------------------------------------------------------------ shill / spam rules
_cfg = {"t": 0, "shill": set(), "kol": set()}


def _config():
    if time.time() - _cfg["t"] < 600: return _cfg
    sh, kol = set(), set()
    for p in (os.path.join(os.environ.get("SCANNER_DIR", ""), "config.json"), os.path.join(HERE, "deploy", "data", "config.json")):
        try:
            d = json.load(open(p))
            sh |= {str(a).lower().lstrip("@") for a in d.get("known_shill_accounts") or []}
            kol |= {str(a).lower().lstrip("@") for a in d.get("kol_accounts") or []}
        except Exception:
            continue
    _cfg.update(t=time.time(), shill=sh, kol=kol)
    return _cfg


def classify(post, paid=()):
    """-> (keep, is_shill). Multi-coin list posts are dropped (not about this coin); paid / templated posts are kept, flagged."""
    text = post.get("text") or ""
    if len({m.lower() for m in re.findall(r"\$[A-Za-z][A-Za-z0-9_]{1,14}", text)}) >= 3: return False, True
    h = (post.get("handle") or "").lower()
    paid = {str(p).lower().lstrip("@") for p in (paid or ())}
    shill = bool(h and (h in paid or h in _config()["shill"])) or bool(st_.SPAM.search(text))
    return True, shill


def matches(coin, text):
    mint = coin.get("mint") or ""
    if mint and mint in (text or ""): return True
    return any(r.search(text or "") for r in st_.patterns(coin))


def excerpt(coin, text, limit=180):
    t = st_._excerpt(text, st_.patterns(coin), coin.get("mint"), limit)
    if t: return t
    t = re.sub(r"\s+", " ", (text or "")).strip()
    return t[:limit].rsplit(" ", 1)[0] + "…" if len(t) > limit else t


def symbol_ok(sym):
    """Ticker searches only for unambiguous tickers (story.py rules)."""
    s = (sym or "").strip().lstrip("$")
    if not s or not re.fullmatch(r"[A-Za-z0-9]{3,12}", s): return False
    if s.upper() in st_.MAJORS: return False
    return len(s) >= 4 or s.isupper()


def x_query(coin):
    mint = coin.get("mint") or ""
    sym = (coin.get("symbol") or "").strip().lstrip("$")
    if symbol_ok(sym):
        return f'("{mint}" OR (${sym} solana)) -is:retweet'
    return f'"{mint}" -is:retweet'


def normalise_search(resp, fetched_ms=None):
    """X API v2 search response -> list of posts {id, handle, name, verified, verified_type, followers, text, created_ms, metrics, url}."""
    if not isinstance(resp, dict): return []
    users = {u.get("id"): u for u in ((resp.get("includes") or {}).get("users") or []) if isinstance(u, dict)}
    out = []
    for p in resp.get("data") or []:
        if not isinstance(p, dict) or not str(p.get("id") or "").isdigit(): continue
        u = users.get(p.get("author_id")) or {}
        h = u.get("username") if HANDLE_RE.match(str(u.get("username") or "")) else None
        refs = [r.get("type") for r in (p.get("referenced_tweets") or []) if isinstance(r, dict)]
        if "retweeted" in refs: continue
        nt = p.get("note_tweet")
        text = (nt.get("text") if isinstance(nt, dict) and nt.get("text") else p.get("text")) or ""
        pm, um = p.get("public_metrics") or {}, u.get("public_metrics") or {}
        tid = str(p["id"])
        out.append({"id": tid, "handle": h, "name": _safe.clean_text(u.get("name"), 50) if u.get("name") else h,
                    "verified": bool(u.get("verified")) or u.get("verified_type") in ("blue", "business", "government"),
                    "verified_type": u.get("verified_type") if u.get("verified_type") in ("blue", "business", "government", "none") else None,
                    "followers": _safe.to_int(um.get("followers_count")) if um.get("followers_count") is not None else None,
                    "text": text[:2000], "created_ms": _iso_ms(p.get("created_at")) or snowflake_ms(tid),
                    "metrics": {"likes": _safe.to_int(pm.get("like_count", 0)), "reposts": _safe.to_int(pm.get("retweet_count", 0)),
                                "replies": _safe.to_int(pm.get("reply_count", 0)), "quotes": _safe.to_int(pm.get("quote_count", 0)),
                                "views": _safe.to_int(pm.get("impression_count")) if pm.get("impression_count") is not None else None},
                    "ref": refs[0] if refs else None, "url": f"https://x.com/{h or 'i'}/status/{tid}", "src": "x_api"})
    return out


def _stored_to_post(p):
    tid = str(p.get("id") or "")
    h = p.get("handle") if HANDLE_RE.match(str(p.get("handle") or "")) else None
    m = p.get("metrics") or {}
    return {"id": tid, "handle": h, "name": p.get("name") or h, "verified": bool(p.get("verified")), "verified_type": None,
            "followers": _int(p.get("followers")), "text": p.get("text") or "",
            "created_ms": _iso_ms(p.get("t")) or snowflake_ms(tid),
            "metrics": {"likes": _int(m.get("likes", m.get("like_count"))), "reposts": _int(m.get("reposts", m.get("retweet_count"))),
                        "replies": _int(m.get("replies", m.get("reply_count"))), "views": _int(m.get("views", m.get("impression_count")))},
            "url": _safe.x_url(p.get("url")) or (f"https://x.com/{h or 'i'}/status/{tid}" if tid.isdigit() else None), "src": "stored"}


# ------------------------------------------------------------------------------------------------ the card
_RANK = {"creator": 0, "catalyst": 1, "during": 2, "reaction": 3, "context": 4}


def _fmt_usd(v):
    return st_._usd(v) if v is not None else None


def _fmt_pct(v):
    return st_._pct(v) if v is not None else None


def build_card(coin, row=None, scan=None, tp=None, pts=None, stored_posts=(), x_posts=(), x_meta=None, now=None):
    """Deterministic narrative card. coin = {"mint", "symbol", "name"}; never raises on missing data, never invents."""
    now = now or time.time()
    mint = coin["mint"]
    m = metrics(row, scan, tp, now)
    spike = detect_spike(pts, now) if pts else None
    if not spike: spike = approx_spike(m, now)
    tw = (row or {}).get("tw") or ((tp or {}).get("socials") or {}).get("twitter")
    link = parse_x_link(tw) if tw else None
    launch_handle = link["handle"] if link else None
    launch_id = link["id"] if link and link["kind"] == "status" else None
    paid = (scan or {}).get("paid_accounts") or ((scan or {}).get("x") or {}).get("shill_accts") or ()
    kol = _config()["kol"]

    who, seen = [], set()

    def add(p, src):
        if not p.get("id") or p["id"] in seen: return
        if src != "launch" and not matches(coin, p.get("text") or ""): return
        keep, shill = classify(p, paid) if src != "launch" else (True, False)
        if not keep: return
        seen.add(p["id"])
        role = role_for(p.get("created_ms"), spike, launch_handle, p.get("handle"), launch_id, p["id"], m.get("created"))
        h = p.get("handle")
        who.append({"handle": h, "name": _safe.clean_text(p.get("name"), 50) if p.get("name") else h,
                    "followers": p.get("followers"), "verified": bool(p.get("verified")), "verified_type": p.get("verified_type"),
                    "kol": bool(h and h.lower() in kol), "id": p["id"], "created_ms": p.get("created_ms"),
                    "time_myt": fmt_myt(p.get("created_ms")),
                    "excerpt": excerpt(coin, p.get("text") or "") if src != "launch" else None,
                    "url": p.get("url") or (f"https://x.com/{h or 'i'}/status/{p['id']}"),
                    "metrics": p.get("metrics") or {}, "role": role, "shill": shill, "organic": not shill, "src": src,
                    "lead_s": int(spike["t"] - p["created_ms"] / 1000) if spike and p.get("created_ms") else None})

    if link and link["kind"] == "status":
        add({"id": link["id"], "handle": launch_handle, "name": launch_handle, "followers": None, "verified": False,
             "created_ms": link["created_ms"], "url": link["url"], "metrics": {}, "text": ""}, "launch")
    for p in x_posts or (): add(p, "x_api")
    for p in stored_posts or (): add(_stored_to_post(p) if "created_ms" not in p else p, "stored")

    def score(w):
        f = w.get("followers") or 0
        mt = w.get("metrics") or {}
        eng = (mt.get("likes") or 0) + 2 * (mt.get("reposts") or 0)
        return (_RANK.get(w["role"], 9), 1 if w["shill"] else 0, -(math.log10(f + 1) + math.log10(eng + 1) + (2 if w["kol"] else 0)))
    who.sort(key=score)
    n_match = len(who)
    top = who[:8]
    catalysts = [w for w in who if w["role"] == "catalyst" and not w["shill"]]
    creators = sorted([w for w in who if w["role"] == "creator"], key=lambda w: 0 if w["src"] == "launch" else 1)
    reactions = [w for w in who if w["role"] in ("reaction", "during")]

    # ---- plain-English why (every number printed comes from m / spike / who)
    sents = []
    pc1, pc5, pc24 = m["pc1"], m["pc5"], m["pc24"]
    lead = pc5 if pc5 is not None and abs(pc5) >= 10 else pc1 if pc1 is not None else pc24
    lead_w = "5m" if lead is pc5 and pc5 is not None else "1h" if lead is pc1 and pc1 is not None else "24h"
    if lead is None: head = "No price change data yet"
    elif lead >= 5: head = f"Up {_fmt_pct(lead)} in {lead_w}"
    elif lead <= -5: head = f"Down {_fmt_pct(lead).lstrip('-')} in {lead_w}"
    else: head = f"Flat ({_fmt_pct(lead)} in {lead_w})"
    if spike and not spike.get("approx") and m["mc"] and spike.get("now_px"):
        mc_from = m["mc"] * spike["from_px"] / spike["now_px"]
        sents.append(f"{head}; market cap {_fmt_usd(mc_from)} → {_fmt_usd(m['mc'])} since the run started at {_hm_myt(spike['t'] * 1000)} "
                     f"(+{spike['rise_pct']:g}% to the peak" + (f", now {spike['off_peak_pct']:g}% off it" if spike["off_peak_pct"] <= -5 else "") + ").")
    elif spike and spike.get("approx"):
        sents.append(f"{head}; the move began within the last {'5 minutes' if spike['window_s'] == 300 else 'hour'}"
                     + (f", market cap now {_fmt_usd(m['mc'])}" if m["mc"] else "") + ".")
    else:
        sents.append(head + (f"; market cap {_fmt_usd(m['mc'])}" if m["mc"] else "") + ".")
    flow = []
    if m["b1"] is not None and m["s1"] is not None:
        flow.append(f"1h: {m['b1']:,} buys vs {m['s1']:,} sells (net {m['net1']:+,})")
    elif m["b5"] is not None and m["s5"] is not None:
        flow.append(f"5m: {m['b5']:,} buys vs {m['s5']:,} sells (net {m['net5']:+,})")
    if m["v1"] is not None: flow.append(f"{_fmt_usd(m['v1'])} 1h volume")
    elif m["v24"] is not None: flow.append(f"{_fmt_usd(m['v24'])} 24h volume")
    if m["liq_mc"] is not None: flow.append(f"liquidity {round(m['liq_mc'], 1):g}% of market cap")
    if flow: sents.append(flow[0][0].upper() + ", ".join(flow)[1:] + ".")
    if m["migrated"] and m["migrated_age_s"] is not None:
        sents.append(f"Migrated off the bonding curve {_ago(m['migrated_age_s'])} ago.")
    elif m["bonding"] is not None and not m["migrated"]:
        sents.append(f"Bonding curve {m['bonding']:.0f}% full.")

    def who_txt(w):
        f = f" ({_k(w['followers'])} followers)" if w.get("followers") else ""
        return f"@{w['handle']}{f}" if w.get("handle") else "an X post"
    catalyst = False
    if catalysts:
        w = catalysts[0]; catalyst = True
        when = (f"{_ago(w['lead_s'])} before the move started" if w.get("lead_s") and w["lead_s"] > 0 else "right as the move started") if spike and not spike.get("approx") else \
               (f"at {w['time_myt']}, just before the move window" if spike else f"at {w['time_myt']}, around launch")
        sents.append(f"Likely catalyst: {who_txt(w)} posted {when}" + (f": \u201c{w['excerpt']}\u201d" if w.get("excerpt") else "") + ".")
    if creators:
        w = creators[0]
        if w["src"] == "launch":
            sents.append(f"The coin was launched off {who_txt(w)}'s post" + (f" from {w['time_myt']}" if w.get("time_myt") else "") + ".")
            catalyst = True
        proj = next((c for c in creators if c["src"] != "launch"), None)
        if proj:
            sents.append(f"The project account {who_txt(proj)} posted about it" + (f" at {proj['time_myt']}" if proj.get("time_myt") else "") + ".")
    if not catalysts and not creators:
        if reactions:
            sents.append(f"No X catalyst found before the move; {len(reactions)} X post{'s' if len(reactions) != 1 else ''} appeared only after it started"
                         + (f" (biggest: {who_txt(sorted(reactions, key=lambda w: -(w.get('followers') or 0))[0])})" if reactions else "") + ".")
        else:
            sents.append("No X catalyst found" + (" in the stored or live X posts." if n_match == 0 else "."))
    sh = [w for w in who if w["shill"]]
    if who and sh: sents.append(f"{len(sh)} of {len(who)} matching X posts look paid or templated.")
    risk = []
    if m["top10"] is not None: risk.append(f"top 10 hold {m['top10']:.0f}%")
    if m["dev"] is not None: risk.append(f"dev holds {m['dev']:.1f}%")
    if m["holders"] is not None: risk.append(f"{m['holders']:,} holders")
    if m["bundle"] == "flagged": risk.append("bundle flagged")
    if risk: sents.append(risk[0][0].upper() + "; ".join(risk)[1:] + ".")

    top_w = (catalysts or creators or [None])[0]
    if top_w and top_w["role"] == "catalyst" and top_w.get("handle"): tail = "catalyst @" + top_w["handle"]
    elif top_w and top_w["role"] == "creator" and top_w.get("handle"): tail = "launched off @" + top_w["handle"]
    else: tail = "no X catalyst found"
    short = head + " · " + tail
    xm = x_meta or {}
    return {"mint": mint, "symbol": _safe.clean_text(coin.get("symbol"), 24), "name": _safe.clean_text(coin.get("name"), 64),
            "t": int(now * 1000), "metrics": m, "spike": spike, "why": " ".join(sents), "sentences": sents, "short": short,
            "catalyst": bool(catalyst), "who": top, "n_matched": n_match, "n_shill": len(sh),
            "launch_link": link, "x": {"live": bool(xm.get("searched_ms")), "searched_ms": xm.get("searched_ms"),
                                       "n_api": len(x_posts or ()), "error": xm.get("error")}}


def _k(v):
    v = _num(v)
    if v is None: return "—"
    for d, u in ((1e6, "M"), (1e3, "K")):
        if v >= d: return f"{v / d:.1f}".rstrip("0").rstrip(".") + u
    return str(int(v))


def pill(card):
    """Compact form for Pulse / Scanner cards."""
    if not card: return None
    top = next((w for w in card.get("who") or [] if w["role"] in ("catalyst", "creator") and w.get("handle")), None)
    out = {"s": card["short"], "c": card["catalyst"], "t": card["t"]}
    if top:
        out.update(h=top["handle"], f=top.get("followers"), r=top["role"], ta=top.get("created_ms"), u=top.get("url"), v=top.get("verified"))
    return out


# ------------------------------------------------------------------------------------------------ engine state
class Engine:
    def __init__(self):
        self.lock = threading.RLock()
        self.cards = {}            # mint -> card
        self.xp = {}               # mint -> {"t": searched_ms, "posts": [...], "error": str|None}
        self.opened = {}           # mint -> last open epoch
        self.coins = {}            # mint -> {"mint","symbol","name"} known universe (pulse + scanner + opened)
        self.scan = {}             # mint -> scanner coin
        self.rr = deque()          # tier-2 round robin
        self.calls = deque()       # X API call epochs (last hour)
        self.backoff_until = 0.0
        self.backoff_n = 0
        self.dirty = set()
        self.stats = {"started": None, "running": False, "ticks": 0, "last_refresh": None, "last_flush": None, "last_x_call": None,
                      "last_x_error": None, "x_calls_total": 0, "x_429": 0, "db": "off", "db_error": None, "tier1": 0, "tier2": 0,
                      "x_queue": 0}
        self.wake = threading.Event()
        self.db = None


E = Engine()
_started = False
_hooks = {"scan_coins": None, "xfeed": None, "raws": ()}


def configure(scan_coins=None, xfeed=None, raws=()):
    if scan_coins is not None: _hooks["scan_coins"] = scan_coins
    if xfeed is not None: _hooks["xfeed"] = xfeed
    if raws: _hooks["raws"] = tuple(raws)


def budget():
    return max(0, _envi("NARRATIVE_X_BUDGET_PER_H", 120))


def _calls_last_hour(now=None):
    now = now or time.time()
    with E.lock:
        while E.calls and E.calls[0] < now - 3600: E.calls.popleft()
        return len(E.calls)


def budget_remaining(now=None):
    return max(0, budget() - _calls_last_hour(now))


def _stored_posts():
    try:
        posts, _ = st_.load_x(_hooks["xfeed"], _hooks["raws"])
        return posts
    except Exception:
        return []


def _pulse_row(mint):
    try:
        import pulse
        with pulse._lock:
            r = pulse.U.get(mint)
            return dict(r) if r else None
    except Exception:
        return None


def _tp(mint):
    try:
        import tokenpage
        c = tokenpage._tok_cache.get(mint)
        return c[1] if c and isinstance(c[1], dict) else None
    except Exception:
        return None


def _pts(mint):
    try:
        import pricehist as ph
        with ph._lock:
            return [list(p) for p in ((ph._h.get(mint) or {}).get("pts") or [])]
    except Exception:
        return []


def _coin_of(mint, row=None, scan=None, tp=None):
    row, scan, tp = row or {}, scan or {}, tp or {}
    known = E.coins.get(mint) or {}
    return {"mint": mint, "symbol": row.get("s") or scan.get("symbol") or tp.get("symbol") or known.get("symbol") or "",
            "name": row.get("n") or scan.get("name") or tp.get("name") or known.get("name") or ""}


def compute(mint, now=None, stored=None):
    """Memory-only card build (safe on the request path: no network)."""
    row, scan, tp = _pulse_row(mint), E.scan.get(mint), _tp(mint)
    coin = _coin_of(mint, row, scan, tp)
    xp = E.xp.get(mint) or {}
    card = build_card(coin, row=row, scan=scan, tp=tp, pts=_pts(mint), stored_posts=stored if stored is not None else _stored_posts(),
                      x_posts=xp.get("posts") or (), x_meta={"searched_ms": xp.get("t"), "error": xp.get("error")}, now=now)
    card["has_market"] = bool(row or scan or tp)
    with E.lock:
        E.cards[mint] = card
        E.dirty.add(mint)
    return card


def _stale(card, max_age_s):
    return not card or time.time() * 1000 - card["t"] > max_age_s * 1000


def get_card(mint, opened=True):
    """Instant card for the token page. Builds from memory if missing/old; registers the mint as Tier 1."""
    if opened:
        with E.lock:
            E.opened[mint] = time.time()
            if len(E.opened) > 500:
                for k, _ in sorted(E.opened.items(), key=lambda kv: kv[1])[:100]: E.opened.pop(k, None)
        try:
            import pricehist as ph
            row = _pulse_row(mint) or {}
            ph.watch(mint, row.get("p"))
        except Exception:
            pass
        E.wake.set()
    card = E.cards.get(mint)
    if _stale(card, 15): card = compute(mint)
    xp = E.xp.get(mint)
    out = dict(card)
    out["x_pending"] = bool(_token()) and (not xp or _stale({"t": xp["t"]}, _envi("NARRATIVE_X_TTL_HOT_S", 600)))
    return out


def get_pills(mints, build_max=30):
    out, built = {}, 0
    stored = None
    for m in mints:
        c = E.cards.get(m)
        if (c is None or _stale(c, 120)) and built < build_max and (_pulse_row(m) or m in E.scan):
            if stored is None: stored = _stored_posts()
            c = compute(m, stored=stored); built += 1
        with E.lock:
            if m not in E.coins: E.coins[m] = {"mint": m}; E.rr.append(m)
        if c: out[m] = pill(c)
    return out


# ------------------------------------------------------------------------------------------------ X API (worker only)
class XError(Exception):
    pass


def x_search(coin, now=None):
    """One recent-search call. Raises XError on rate limits / errors (after setting backoff). Never logs the token."""
    tok = _token()
    if not tok: raise XError("X_BEARER_TOKEN not set")
    now = now or time.time()
    if now < E.backoff_until: raise XError("backing off")
    if budget_remaining(now) <= 0: raise XError("hourly budget used")
    params = {"query": x_query(coin), "max_results": "50",
              "start_time": datetime.fromtimestamp(now - 6.5 * 86400, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
              "sort_order": "recency",
              "tweet.fields": "created_at,public_metrics,entities,referenced_tweets,note_tweet,lang,author_id",
              "expansions": "author_id", "user.fields": "username,name,public_metrics,verified,verified_type"}
    req = urllib.request.Request(X_SEARCH + "?" + urllib.parse.urlencode(params),
                                 headers={"Authorization": "Bearer " + tok, "User-Agent": "xScanner narrative (read-only)"})
    with E.lock:
        E.calls.append(now); E.stats["x_calls_total"] += 1; E.stats["last_x_call"] = datetime.now(MYT).isoformat(timespec="seconds")
    try:
        with _safe.urlopen(req, timeout=12) as r:
            body = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        hdr = getattr(e, "headers", None) or {}
        if e.code == 429:
            E.backoff_n += 1; E.stats["x_429"] += 1
            reset = _num(hdr.get("x-rate-limit-reset")) if hasattr(hdr, "get") else None
            wait = min(900, 60 * 2 ** (E.backoff_n - 1))
            if reset and reset > now: wait = max(wait, min(900, reset - now))
            E.backoff_until = now + wait
            raise XError(f"429 rate limited; backing off {int(wait)}s")
        if e.code in (401, 403):
            E.backoff_until = now + 1800
            raise XError(f"HTTP {e.code} (check X_BEARER_TOKEN / plan)")
        E.backoff_until = now + min(300, 30 * 2 ** min(E.backoff_n, 3)); E.backoff_n += 1
        raise XError(f"HTTP {e.code}")
    except XError:
        raise
    except Exception as e:
        E.backoff_until = now + 30
        raise XError(type(e).__name__)
    E.backoff_n = 0
    posts = [p for p in normalise_search(body) if matches(coin, p["text"])]
    return posts


def _scrub(msg):
    t = str(msg or "")
    tok = _token()
    if tok: t = t.replace(tok, "***")
    return _safe.scrub(t, 200)


def enrich_x(mint, now=None):
    coin = _coin_of(mint, _pulse_row(mint), E.scan.get(mint), _tp(mint))
    now = now or time.time()
    try:
        posts = x_search(coin, now)
        prev = {p["id"]: p for p in (E.xp.get(mint) or {}).get("posts") or []}
        for p in posts: prev[p["id"]] = p
        keep = sorted(prev.values(), key=lambda p: -(p.get("created_ms") or 0))[:60]
        with E.lock:
            E.xp[mint] = {"t": int(now * 1000), "posts": keep, "error": None}
            E.stats["last_x_error"] = None
        compute(mint, now)
        return True
    except XError as e:
        msg = _scrub(e)
        with E.lock:
            E.stats["last_x_error"] = msg
            if msg not in ("backing off", "hourly budget used"):
                old = E.xp.get(mint) or {}
                E.xp[mint] = {"t": int(now * 1000), "posts": old.get("posts") or [], "error": msg}
        return False


# ------------------------------------------------------------------------------------------------ tiers
def tiers(rows, now=None, opened=None):
    """rows: mint -> pulse row. -> (tier1 ordered list, tier2 set)."""
    now = now or time.time()
    opened = opened if opened is not None else E.opened
    t1 = [m for m, t in sorted(opened.items(), key=lambda kv: -kv[1]) if now - t < 900]
    def top(key, n=10, pos=True):
        xs = [(m, _num(r.get(key))) for m, r in rows.items()]
        xs = [(m, v) for m, v in xs if v is not None and (v > 0 or not pos)]
        return [m for m, _ in sorted(xs, key=lambda mv: -mv[1])[:n]]
    mig = [m for m, r in sorted(rows.items(), key=lambda kv: -(kv[1].get("mg") or 0)) if r.get("mg") and now - r["mg"] < 1800]
    for m in top("pc5") + top("pc1") + top("v1") + mig:
        if m not in t1: t1.append(m)
    return t1, set(rows) - set(t1)


def _universe():
    rows = {}
    try:
        import pulse
        with pulse._lock:
            for m, r in pulse.U.items():
                rows[m] = {k: r.get(k) for k in ("pc5", "pc1", "v1", "mg", "s", "n")}
    except Exception:
        pass
    fn = _hooks["scan_coins"]
    if fn:
        try:
            cs = [c for c in (fn() or []) if isinstance(c, dict) and c.get("mint")]
            with E.lock: E.scan = {c["mint"]: c for c in cs}
            for c in cs:
                rows.setdefault(c["mint"], {"pc5": c.get("pc5"), "pc1": c.get("pc1"), "v1": None, "mg": None, "s": c.get("symbol"), "n": c.get("name")})
        except Exception:
            pass
    with E.lock:
        for m in list(E.opened): rows.setdefault(m, {})
        for m, r in rows.items():
            if m not in E.coins: E.rr.append(m)
            E.coins[m] = {"mint": m, "symbol": r.get("s") or (E.coins.get(m) or {}).get("symbol"), "name": r.get("n") or (E.coins.get(m) or {}).get("name")}
    return rows


def step(now=None, allow_x=True):
    """One worker pass: rebuild Tier-1 cards + a slice of Tier 2, then at most one X call. Returns the mint searched (or None)."""
    now = now or time.time()
    rows = _universe()
    t1, t2 = tiers(rows, now)
    stored = _stored_posts()
    for m in t1[:60]:
        if _stale(E.cards.get(m), 10): compute(m, now, stored)
    n2 = 0
    with E.lock:
        rr_n = len(E.rr)
    for _ in range(min(rr_n, 200)):
        with E.lock:
            if not E.rr: break
            m = E.rr.popleft()
            if m in E.coins: E.rr.append(m)
            else: continue
        if m in t2 and _stale(E.cards.get(m), 180):
            compute(m, now, stored); n2 += 1
            if n2 >= 60: break
    E.stats.update(tier1=len(t1), tier2=len(t2), last_refresh=datetime.now(MYT).isoformat(timespec="seconds"))
    if not allow_x or not _token() or now < E.backoff_until: return None
    rem = budget_remaining(now)
    if rem <= 0: return None
    hot, cold = _envi("NARRATIVE_X_TTL_HOT_S", 600), _envi("NARRATIVE_X_TTL_S", 3600)
    def due(m, ttl):
        xp = E.xp.get(m)
        return not xp or now * 1000 - xp["t"] > ttl * 1000
    q1 = [m for m in t1 if due(m, hot)]
    pick = q1[0] if q1 else None
    reserve = max(1, budget() // 4)                # keep a quarter of the hour's budget for opened / hot coins
    q2 = 0
    if not pick and rem > reserve:
        with E.lock: cand = list(E.rr)
        for m in cand:
            if m in t2 and due(m, cold):
                pick = m; break
        q2 = sum(1 for m in t2 if due(m, cold))
    E.stats["x_queue"] = len(q1) + q2
    if pick:
        enrich_x(pick, now)
    return pick


# ------------------------------------------------------------------------------------------------ persistence
def _store_path():
    return os.environ.get("NARRATIVE_CACHE", os.path.join(os.environ.get("LIVE_DIR", "/tmp/xscanner-live"), "narrative.json"))


def _open_db():
    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url: return None
    import accounts
    d = accounts.DB(url, "")
    init_table(d)
    return d


def init_table(d):
    d.run("CREATE TABLE IF NOT EXISTS narrative_cards (mint TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at BIGINT NOT NULL)")


def _body(m):
    xp = E.xp.get(m)
    return {"card": E.cards.get(m), "xp": xp}


def flush(force=False):
    with E.lock:
        dirty, E.dirty = set(E.dirty), set()
        snap = {"v": 1, "saved": int(time.time()),
                "cards": {m: c for m, c in sorted(E.cards.items(), key=lambda kv: -kv[1]["t"])[:1500]},
                "xp": {m: x for m, x in sorted(E.xp.items(), key=lambda kv: -kv[1]["t"])[:1500]}}
    if not dirty and not force: return 0
    p = _store_path()
    try:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + ".tmp"
        with open(tmp, "w") as f: json.dump(snap, f, separators=(",", ":"))
        os.replace(tmp, p)
    except Exception:
        pass
    if E.db is not None:
        try:
            now = int(time.time())
            for m in dirty:
                if m not in E.cards and m not in E.xp: continue
                E.db.run("INSERT INTO narrative_cards (mint, body, updated_at) VALUES (?, ?, ?) "
                         "ON CONFLICT (mint) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
                         (m, json.dumps(_body(m), separators=(",", ":")), now))
            E.stats["db_error"] = None
        except Exception as e:
            E.stats["db_error"] = type(e).__name__
    E.stats["last_flush"] = datetime.now(MYT).isoformat(timespec="seconds")
    return len(dirty)


def load(max_age_s=48 * 3600):
    now_ms = time.time() * 1000
    n = 0
    try:
        d = json.load(open(_store_path()))
        with E.lock:
            for m, c in (d.get("cards") or {}).items():
                if MINT_RE.match(m) and isinstance(c, dict) and now_ms - c.get("t", 0) < max_age_s * 1000: E.cards.setdefault(m, c); n += 1
            for m, x in (d.get("xp") or {}).items():
                if MINT_RE.match(m) and isinstance(x, dict) and now_ms - x.get("t", 0) < max_age_s * 1000: E.xp.setdefault(m, x)
    except Exception:
        pass
    if E.db is not None:
        try:
            rows = E.db.run("SELECT mint, body FROM narrative_cards WHERE updated_at > ? ORDER BY updated_at DESC LIMIT 2000",
                            (int(time.time() - max_age_s),), fetch="all") or []
            with E.lock:
                for m, body in rows:
                    b = json.loads(body)
                    c, x = b.get("card"), b.get("xp")
                    if isinstance(c, dict) and (m not in E.cards or E.cards[m]["t"] < c.get("t", 0)): E.cards[m] = c; n += 1
                    if isinstance(x, dict) and (m not in E.xp or E.xp[m]["t"] < x.get("t", 0)): E.xp[m] = x
        except Exception as e:
            E.stats["db_error"] = type(e).__name__
    return n


# ------------------------------------------------------------------------------------------------ worker
def _loop():
    try:
        E.db = _open_db()
        E.stats["db"] = "postgres" if E.db is not None and E.db.pg else ("sqlite" if E.db is not None else "off")
    except Exception as e:
        E.db = None; E.stats["db"] = "error"; E.stats["db_error"] = type(e).__name__
    load()
    tick = max(1.0, _envf("NARRATIVE_TICK_S", 6))
    flush_every = max(10, _envi("NARRATIVE_FLUSH_S", 60))
    last_flush = time.time()
    E.stats["running"] = True
    while True:
        try:
            step()
            E.stats["ticks"] += 1
        except Exception as e:
            E.stats["last_error"] = type(e).__name__
        if time.time() - last_flush >= flush_every:
            try: flush()
            except Exception: pass
            last_flush = time.time()
        E.wake.wait(tick); E.wake.clear()


def start():
    global _started
    if _started or not enabled(): return False
    _started = True
    E.stats["started"] = datetime.now(MYT).isoformat(timespec="seconds")
    threading.Thread(target=_loop, name="narrative", daemon=True).start()
    return True


def status():
    now = time.time()
    tok = bool(_token())
    with E.lock:
        s = {k: v for k, v in E.stats.items()}
        cards, xp, opened = len(E.cards), len(E.xp), sum(1 for t in E.opened.values() if now - t < 900)
        universe = len(E.coins)
    return {"enabled": enabled(), "worker": s.get("running", False), "started": s.get("started"),
            "x_api": tok, "x_mode": "live X API search" if tok else "stored X posts + token links only (X_BEARER_TOKEN not set)",
            "budget_per_h": budget(), "x_calls_last_h": _calls_last_hour(now), "budget_remaining": budget_remaining(now),
            "backoff_s": max(0, int(E.backoff_until - now)), "x_calls_total": s.get("x_calls_total"), "x_429": s.get("x_429"),
            "last_x_call": s.get("last_x_call"), "last_x_error": _scrub(s.get("last_x_error")) if s.get("last_x_error") else None,
            "queue": {"tier1": s.get("tier1"), "tier2": s.get("tier2"), "x_due": s.get("x_queue"), "opened_15m": opened},
            "cached_cards": cards, "x_searched_coins": xp, "universe": universe,
            "last_refresh": s.get("last_refresh"), "last_flush": s.get("last_flush"), "ticks": s.get("ticks"),
            "db": s.get("db"), "db_error": s.get("db_error")}
