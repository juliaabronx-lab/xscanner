"""fix19 public-launch hardening: security headers, request-size caps, per-IP API rate limits, client-IP resolution
and sanitizers for third-party text / links. Pure ASGI (works with SSE streaming). No secrets, no wallets, read-only.
"""
from __future__ import annotations

import ipaddress
import json
import logging
import math
import os
import re
import socket
import threading
import time
import urllib.parse
import urllib.request
from typing import Optional

_log = logging.getLogger("xscanner.safety")

# ------------------------------------------------------------------------------------------------ client IP

def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def on_render() -> bool:
    return bool(_env("RENDER"))


def _valid_ip(v: str) -> Optional[str]:
    try:
        return str(ipaddress.ip_address((v or "").strip()))
    except ValueError:
        return None


def trust_cf() -> bool:
    """Render's edge is Cloudflare, which overwrites CF-Connecting-IP with the real visitor address, and the service is
    only reachable through that edge. Off Render (local / tests) the header is ignored unless TRUST_CF_IP=1."""
    v = _env("TRUST_CF_IP").lower()
    if v in ("0", "false", "no", "off"): return False
    if v in ("1", "true", "yes", "on"): return True
    return on_render()


def ip_from(headers, peer: Optional[str]) -> tuple[str, str]:
    """-> (ip, source). headers: mapping with lower-case keys (Starlette Headers or dict)."""
    if trust_cf():
        ip = _valid_ip(headers.get("cf-connecting-ip") or "")
        if ip: return ip, "cf"
    return (peer or "unknown"), "peer"


def client_key(headers, peer: Optional[str]) -> str:
    """Bucket key for throttles that must not be dodged by forging headers.

    Behind Cloudflare (CF-Connecting-IP is trusted) each visitor gets their own bucket. Anything else that carries an
    X-Forwarded-For header but no trusted CF address is one shared bucket, so rotating XFF values never buys a fresh quota.
    A direct peer (no proxy headers) is keyed by its socket address."""
    ip, src = ip_from(headers, peer)
    if src == "cf": return ip
    if (headers.get("x-forwarded-for") or headers.get("forwarded") or "").strip(): return "xff-shared"
    return ip


def env_flag(name: str, default: bool) -> bool:
    """Boolean env var. Unset/empty -> default. Only 0/false/no/off turn a default-on flag off."""
    v = _env(name).lower()
    if not v: return default
    if default: return v not in ("0", "false", "no", "off")
    return v in ("1", "true", "yes", "on")


def public_readonly() -> bool:
    """PUBLIC_READONLY is ON unless explicitly set to 0/false/no/off."""
    return env_flag("PUBLIC_READONLY", True)


def cross_site(headers, host: Optional[str] = None) -> bool:
    """True when the browser says this request was started by another site (Sec-Fetch-Site cross-site / same-site) or the
    Origin header names a different host. Requests with neither header (curl, the agent box) are not cross-site."""
    sfs = (headers.get("sec-fetch-site") or "").strip().lower()
    if sfs in ("cross-site", "same-site"): return True
    origin = (headers.get("origin") or "").strip()
    if origin and origin.lower() != "null":
        try: oh = urllib.parse.urlparse(origin).netloc.lower()
        except Exception: return True
        h = (host or headers.get("host") or "").strip().lower()
        return bool(oh) and bool(h) and oh != h
    if origin.lower() == "null": return True
    return False


def valid_px(v) -> Optional[float]:
    """A caller-supplied price hint: finite and 0 < px < 1e12, else None (ignored)."""
    try: x = float(v)
    except (TypeError, ValueError): return None
    return x if math.isfinite(x) and 0 < x < 1e12 else None


def to_int(v, default: int = 0, lo: int = 0, hi: int = 10**12) -> int:
    """Coerce an ingested metric to a bounded int (bool, NaN, inf, strings -> default)."""
    if isinstance(v, bool): return default
    try: x = float(v)
    except (TypeError, ValueError): return default
    if not math.isfinite(x): return default
    return max(lo, min(hi, int(x)))


_X_HOSTS = ("x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com")


def x_url(v, n: int = 300):
    """Only https links on x.com / twitter.com survive (ingested post / profile URLs)."""
    u = clean_url(v, n)
    if not u: return None
    try: p = urllib.parse.urlparse(u)
    except Exception: return None
    if p.scheme.lower() != "https" or (p.hostname or "").lower() not in _X_HOSTS or p.username or p.password: return None
    return u


_PATH_RE = re.compile(r"(?:[A-Za-z]:)?(?:/[A-Za-z0-9_.@+~-]+){2,}")


def scrub(text, n: int = 160) -> str:
    """Public error text: host file paths replaced by their basename, then capped."""
    t = str(text or "")
    t = _PATH_RE.sub(lambda m: m.group(0).rsplit("/", 1)[-1], t)
    return t[:n]


def err_name(e) -> str:
    return type(e).__name__


def scope_headers(scope) -> dict:
    out = {}
    for k, v in scope.get("headers") or []:
        try: out[k.decode("latin-1").lower()] = v.decode("latin-1")
        except Exception: pass
    return out


# ------------------------------------------------------------------------------------------------ sanitizers

_CTRL = re.compile(r"[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]")
_URL_BAD = re.compile(r"[\s<>\"'`\\]")


def clean_text(v, n: int = 64):
    """Token names / symbols come from anyone who launches a coin. Strip control / bidi characters and angle brackets,
    cap the length. The front end escapes too; this is defence in depth."""
    if v is None: return None
    s = _CTRL.sub("", str(v)).replace("<", "").replace(">", "").strip()
    return s[:n] or None


def clean_url(v, n: int = 500):
    """Only plain http(s) links survive (no javascript:, data:, quotes or whitespace)."""
    if not isinstance(v, str): return None
    u = v.strip()
    if not u or len(u) > n or _URL_BAD.search(u): return None
    if not re.match(r"^https?://[A-Za-z0-9.-]+(:\d+)?(/|$|\?|#)", u, re.I): return None
    return u


# ------------------------------------------------------------------------------------------------ security headers

def _connect_src() -> str:
    """'self' plus this site's own wss:// origin (the /ws/stream push). CSP3 lets 'self' cover same-origin ws(s) in current
    browsers, but older WebKit does not, so the public host is listed explicitly. No third-party WebSocket hosts: upstream
    streams (PumpPortal, Solana RPC) are opened by the server, never by the page."""
    src = ["'self'"]
    for name in ("RENDER_EXTERNAL_URL", "PUBLIC_BASE_URL"):
        h = _origin_host(_env(name))
        if h and re.match(r"^[a-z0-9.-]+$", h): src.append("wss://" + h)
    src.append("https://api.geckoterminal.com")
    return " ".join(dict.fromkeys(src))


def csp(https: bool) -> str:
    # Inline handlers / inline styles are used across the UI, so script-src keeps 'unsafe-inline'; everything else is
    # locked to this origin plus the few hosts the page really uses (chart CDN fallback, DexScreener embed,
    # GeckoTerminal direct candles, token images from any https host via <img>).
    parts = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
        "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "connect-src " + _connect_src(),
        "frame-src https://dexscreener.com",
        "worker-src 'self' blob:",
        "media-src 'self' data: blob:",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https://accounts.google.com",
        "frame-ancestors 'none'",
    ]
    if https: parts.append("upgrade-insecure-requests")
    return "; ".join(parts)


PERMISSIONS = ("accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), "
               "usb=(), interest-cohort=(), browsing-topics=()")


def security_headers(https: bool) -> list[tuple[bytes, bytes]]:
    h = [
        ("content-security-policy", csp(https)),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "strict-origin-when-cross-origin"),
        ("permissions-policy", PERMISSIONS),
        ("cross-origin-opener-policy", "same-origin"),
        ("x-permitted-cross-domain-policies", "none"),
    ]
    if https: h.append(("strict-transport-security", "max-age=31536000; includeSubDomains"))
    return [(k.encode(), v.encode()) for k, v in h]


def _is_https(scope, headers) -> bool:
    if scope.get("scheme") == "https": return True
    if (headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower() == "https": return True
    return on_render()


class SecurityHeaders:
    def __init__(self, app): self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        hdrs = scope_headers(scope)
        extra = security_headers(_is_https(scope, hdrs))
        names = {k for k, _ in extra}

        async def send2(msg):
            if msg.get("type") == "http.response.start":
                cur = [(k, v) for k, v in (msg.get("headers") or []) if k.lower() not in names and k.lower() != b"server"]
                msg = {**msg, "headers": cur + extra}
            await send(msg)
        return await self.app(scope, receive, send2)


# ------------------------------------------------------------------------------------------------ body size cap

def body_limit(path: str) -> int:
    if path.startswith("/api/ingest/"): return 2 * 1024 * 1024 + 64 * 1024
    if path.startswith("/api/paper/"): return 300 * 1024
    return int(_env("MAX_BODY_BYTES", str(64 * 1024)) or 65536)


def _json_resp(status: int, body: dict, extra: Optional[list] = None):
    raw = json.dumps(body).encode()
    hdr = [(b"content-type", b"application/json"), (b"content-length", str(len(raw)).encode()), (b"cache-control", b"no-store")]
    return {"type": "http.response.start", "status": status, "headers": hdr + (extra or [])}, {"type": "http.response.body", "body": raw}


class BodyLimit:
    """413 for request bodies over the per-path cap (declared Content-Length or streamed)."""
    def __init__(self, app): self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or scope.get("method") in ("GET", "HEAD", "OPTIONS"):
            return await self.app(scope, receive, send)
        lim = body_limit(scope.get("path", ""))
        hdrs = scope_headers(scope)
        try:
            declared = int(hdrs.get("content-length") or 0)
        except ValueError:
            declared = lim + 1
        if declared > lim:
            a, b = _json_resp(413, {"detail": "Request body too large."})
            await send(a); await send(b); return
        seen = {"n": 0}

        async def recv2():
            msg = await receive()
            if msg.get("type") == "http.request":
                seen["n"] += len(msg.get("body") or b"")
                if seen["n"] > lim:
                    raise _TooLarge()
            return msg
        try:
            return await self.app(scope, recv2, send)
        except _TooLarge:
            a, b = _json_resp(413, {"detail": "Request body too large."})
            try:
                await send(a); await send(b)
            except Exception:
                pass


class _TooLarge(Exception):
    pass


# ------------------------------------------------------------------------------------------------ per-IP API rate limits

class Buckets:
    """Token buckets keyed by (class, ip). In memory, one process."""
    def __init__(self):
        self._b: dict = {}
        self._lock = threading.Lock()

    def take(self, key, rate_per_min: float, burst: float) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            tok, last = self._b.get(key, (burst, now))
            tok = min(burst, tok + (now - last) * rate_per_min / 60.0)
            if tok >= 1.0:
                self._b[key] = (tok - 1.0, now)
                return True, 0
            self._b[key] = (tok, now)
            if len(self._b) > 50000:
                for k in list(self._b)[:10000]: self._b.pop(k, None)
            need = (1.0 - tok) * 60.0 / max(rate_per_min, 0.001)
            return False, max(1, int(need + 0.999))

    def clear(self):
        with self._lock: self._b.clear()


BUCKETS = Buckets()

# path prefix -> class. Heavy = endpoints that fan out to several upstream APIs per call.
CLASSES = (
    ("/api/lookup/", "heavy"), ("/api/token/", "heavy"), ("/api/dev/", "heavy"), ("/api/wallet/", "heavy"),
    ("/api/trades/", "tape"), ("/api/ohlcv/", "chart"), ("/api/paper/book/act", "write"), ("/api/auth/", "auth"),
    ("/api/user/", "write"), ("/api/img/", "img"),
)
EXEMPT = ("/api/health", "/api/ingest/")


def limits() -> dict:
    """(per-minute rate, burst). Generous for one person on one or two tabs; a script hammering gets 429."""
    def pair(name, rate, burst):
        try: r = float(_env("RL_API_" + name.upper(), str(rate)))
        except ValueError: r = rate
        return r, max(1.0, float(_env("RL_API_" + name.upper() + "_BURST", str(burst)) or burst))
    return {"heavy": pair("heavy", 40, 20), "tape": pair("tape", 60, 20), "chart": pair("chart", 90, 30),
            "write": pair("write", 120, 30), "auth": pair("auth", 60, 20), "img": pair("img", 900, 400), "api": pair("api", 600, 120)}


def enabled() -> bool:
    return _env("RL_API", "on").lower() not in ("0", "off", "false", "no")


def classify(path: str) -> Optional[str]:
    if not path.startswith("/api/") or path.startswith(EXEMPT): return None
    for pre, c in CLASSES:
        if path.startswith(pre): return c
    return "api"


class RateLimit:
    def __init__(self, app): self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or not enabled():
            return await self.app(scope, receive, send)
        cls = classify(scope.get("path", ""))
        if not cls:
            return await self.app(scope, receive, send)
        ip, _ = ip_from(scope_headers(scope), (scope.get("client") or ("unknown",))[0])
        lim = limits()
        rate, burst = lim[cls]
        ok, wait = BUCKETS.take((cls, ip), rate, burst)
        if ok and cls not in ("api", "img"):
            ok, wait = BUCKETS.take(("api", ip), *lim["api"])
        if not ok:
            a, b = _json_resp(429, {"detail": "Too many requests. Slow down and try again in a few seconds.", "retry_after": wait},
                              [(b"retry-after", str(wait).encode())])
            await send(a); await send(b); return
        return await self.app(scope, receive, send)


# ------------------------------------------------------------------------------------------------ wrong-token throttle

_BAD_TOKEN = Buckets()


def bad_token_throttled(key: str, per_min: float = 10.0) -> tuple[bool, int]:
    """Call once per FAILED token check. -> (allowed, retry_after_s). The 11th wrong token in a minute from one client is a 429.
    Correct tokens never touch this, so the hourly push from the agent box cannot trip it."""
    return _BAD_TOKEN.take(("bad-token", key), per_min, per_min)


def bad_token_peek(key: str) -> bool:
    """True when this client is already over the wrong-token limit (checked before comparing, without spending a slot)."""
    with _BAD_TOKEN._lock:
        tok, last = _BAD_TOKEN._b.get(("bad-token", key), (10.0, time.monotonic()))
    return min(10.0, tok + (time.monotonic() - last) * 10.0 / 60.0) < 1.0


# ------------------------------------------------------------------------------------------------ outbound allowlist (report-only by default)

OUTBOUND_HOSTS = frozenset({
    "api.brevo.com",                                                             # password-reset emails over HTTPS (pwreset.py)
    "pumpportal.fun",                                                            # keyless pump.fun WebSocket stream (ws_stream.py, wss://)
    "api.coinbase.com", "api.coingecko.com", "api.dexpaprika.com", "api.dexscreener.com", "api.geckoterminal.com",
    "api.kraken.com", "api.mainnet-beta.solana.com", "api.pwnedpasswords.com", "api.rugcheck.xyz", "api.x.com",
    "data-api.binance.vision", "datapi.jup.ag", "frontend-api-v3.pump.fun", "lite-api.jup.ag",
    "solana-rpc.publicnode.com",
    # raw copy of the last X push (LIVE_PUSH_URL default host); the env origin is added too
    "raw.githubusercontent.com",
})
_OUT_ENV = ("RENDER_EXTERNAL_URL", "SOLANA_RPC_URL", "LIVE_PUSH_URL", "SOLANA_WSS_URL", "PUMPPORTAL_WS_URL")
_would_block_seen: dict = {}
_would_block_lock = threading.Lock()
WOULD_BLOCK_LOG_EVERY_S = 300.0
would_block_count = {"n": 0}


def outbound_enforce() -> bool:
    return env_flag("OUTBOUND_ENFORCE", False)


def _origin_host(url: str) -> Optional[str]:
    try:
        u = urllib.parse.urlparse((url or "").strip())
        return (u.hostname or "").lower() or None
    except Exception:
        return None


def allowed_hosts() -> set:
    hs = set(OUTBOUND_HOSTS)
    for name in _OUT_ENV:
        h = _origin_host(_env(name))
        if h: hs.add(h)
    extra = _env("OUTBOUND_HOSTS_EXTRA")
    for h in extra.split(","):
        h = h.strip().lower()
        if h: hs.add(h)
    return hs


class OutboundBlocked(OSError):
    pass


def ws_as_https(url: str) -> str:
    """wss://host/... is checked like https://host/... (ws:// stays plain and fails the scheme rule)."""
    u = (url or "").strip()
    return "https://" + u[6:] if u.lower().startswith("wss://") else u


def check_outbound(url: str) -> Optional[str]:
    """None when the URL passes the rules, else a short reason ('scheme', 'credentials', 'host=<h>')."""
    try:
        p = urllib.parse.urlparse(url)
    except Exception:
        return "unparsable"
    if p.scheme.lower() != "https": return "scheme=%s" % (p.scheme or "none")
    if p.username or p.password: return "credentials-in-url"
    h = (p.hostname or "").lower()
    if not h: return "no-host"
    if h not in allowed_hosts(): return "host=%s" % h
    return None


def _note_would_block(reason: str, url: str):
    host = _origin_host(url) or "?"
    now = time.monotonic()
    key = reason if reason.startswith("host=") else reason + ":" + host
    with _would_block_lock:
        would_block_count["n"] += 1
        last = _would_block_seen.get(key, 0.0)
        if now - last < WOULD_BLOCK_LOG_EVERY_S: return
        _would_block_seen[key] = now
        if len(_would_block_seen) > 200: _would_block_seen.clear()
    _log.warning("outbound-would-block %s (reason=%s)", "host=" + host, reason)
    try: print("outbound-would-block host=%s reason=%s" % (host, reason), flush=True)
    except Exception: pass


class _OriginRedirect(urllib.request.HTTPRedirectHandler):
    """Redirects: re-check the target, and drop Authorization / X-Ingest-Token / cookies when the origin changes."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        why = check_outbound(newurl)
        if why:
            if outbound_enforce(): raise OutboundBlocked("outbound redirect blocked: " + why)
            _note_would_block(why, newurl)
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None:
            a, b = urllib.parse.urlparse(req.full_url), urllib.parse.urlparse(newurl)
            if (a.scheme, a.hostname, a.port) != (b.scheme, b.hostname, b.port):
                for h in list(new.headers):
                    if h.lower() in ("authorization", "cookie", "x-ingest-token", "x-api-key"): new.headers.pop(h, None)
                for h in list(new.unredirected_hdrs):
                    if h.lower() in ("authorization", "cookie", "x-ingest-token", "x-api-key"): new.unredirected_hdrs.pop(h, None)
        return new


_opener = urllib.request.build_opener(_OriginRedirect)


def urlopen(url, data=None, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, *args, **kwargs):
    """Drop-in for urllib.request.urlopen with the outbound rules (report-only unless OUTBOUND_ENFORCE=1).

    The request goes through `urllib.request.urlopen`, looked up at CALL time, so pace.install() (which replaces that
    attribute) stays in the path. The origin-checking redirect handler is installed on a private opener, never globally."""
    u = url.full_url if isinstance(url, urllib.request.Request) else str(url)
    why = check_outbound(u)
    if why:
        if outbound_enforce(): raise OutboundBlocked("outbound blocked: " + why)
        _note_would_block(why, u)
    fn = urllib.request.urlopen
    if fn is _STD_URLOPEN and not args and not kwargs:
        # pace is not installed (tests, scripts): use the redirect-checking opener
        return _opener.open(url, data, timeout)
    if data is None and timeout is socket._GLOBAL_DEFAULT_TIMEOUT:
        return fn(url, *args, **kwargs)
    if data is None:
        return fn(url, *args, timeout=timeout, **kwargs)
    return fn(url, data, timeout, *args, **kwargs)


_STD_URLOPEN = urllib.request.urlopen
