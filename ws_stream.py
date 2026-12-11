"""xScanner low-latency stream: one WebSocket (/ws/stream) that pushes Pulse board changes, compact price ticks,
live pump.fun trades and brand-new launches the moment they are known.

Hot path (no DB, no HTTP, no disk):
    upstream event (PumpPortal WS / Solana logsSubscribe / Pulse worker thread)
        -> Hub.publish(topic, frame)            (thread-safe; call_soon_threadsafe from worker threads)
        -> one bounded asyncio.Queue per client  (put_nowait: a slow phone never blocks anyone else)
        -> one sender task per client            (ws.send_text of a pre-serialised frame)
Nothing on this path awaits Postgres/SQLite; persistence (accounts, paper books) is untouched and stays off the hot path.

Wire format (JSON, compact separators, every frame carries "e" = server emit time in epoch ms):
    {"t":"hello","e":ms,"d":{"v":1,"hb":15,"max_topics":8}}
    {"t":"pulse","e":ms,"d":<same object as GET /api/pulse>}          board rows that changed structurally (+ column order)
    {"t":"ticks","e":ms,"d":[[mint,px_usd,mc_usd,vol1h_usd,ts_ms],...]} price-only changes for rows already on the board
    {"t":"tick","e":ms,"d":[mint,px_usd,mc_usd,vol_usd,ts_ms]}          one mint (topic token:<mint>)
    {"t":"trade","e":ms,"d":[mint,side,sol,tokens,mc_usd,ts_ms,sig]}   side 1=buy -1=sell (topic token:<mint> and trades)
    {"t":"new","e":ms,"d":[mint,symbol,name,mc_usd,ts_ms,pool]}         new launch (topic new)
    {"t":"mig","e":ms,"d":[mint,ts_ms,pool]}                           migration off the curve (topic new)
    {"t":"ping","e":ms}  -> client answers {"op":"pong","e":<echo>}     app-level heartbeat every WS_PING_S
Client -> server:
    {"op":"sub","topics":["pulse","new","trades","token:<mint>"]}  {"op":"unsub","topics":[...]}
    {"op":"ping","c":client_ms} -> {"t":"pong","e":ms,"c":client_ms}   {"op":"pong","e":ms}
Read-only market data. No wallets, keys, signing or trading. Paper trading stays a simulation.
"""
import asyncio, base64, hashlib, json, logging, os, random, re, struct, threading, time

_log = logging.getLogger("xscanner.ws")


def _env_int(name, d):
    try: return int(os.environ.get(name, "") or d)
    except Exception: return d


def _env_flag(name, d):
    v = (os.environ.get(name, "") or "").strip().lower()
    if not v: return d
    return v in ("1", "true", "yes", "on")


PING_S = max(5, min(_env_int("WS_PING_S", 15), 25))          # under Render's / Cloudflare's idle timeouts
DEAD_S = PING_S * 2 + 5                                        # no frame from the client for this long -> pruned
MAX_CLIENTS = _env_int("WS_MAX_CLIENTS", 300)
MAX_PER_IP = _env_int("WS_MAX_PER_IP", 6)
MAX_TOPICS = _env_int("WS_MAX_TOPICS", 8)
QUEUE_MAX = _env_int("WS_QUEUE_MAX", 256)                      # frames buffered per client before it is dropped as too slow
MAX_IN = 4096                                                  # bytes per client message
MINT_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
BASE_TOPICS = {"pulse", "new", "trades"}
TICK_KEYS = {"px", "mc", "v5", "v1", "v24", "b5", "s5", "b1", "s1", "b24", "s24", "pc5", "pc1", "pc24", "v"}


def now_ms():
    return int(time.time() * 1000)


def dumps(o):
    return json.dumps(o, separators=(",", ":"), ensure_ascii=False)


def frame(t, d=None, **kw):
    o = {"t": t, "e": now_ms()}
    if d is not None: o["d"] = d
    o.update(kw)
    return dumps(o)


def valid_topic(t):
    if not isinstance(t, str) or len(t) > 60: return False
    if t in BASE_TOPICS: return True
    return t.startswith("token:") and bool(MINT_RE.match(t[6:]))


# ---------------------------------------------------------------------------------------------- hub
class Client:
    __slots__ = ("ws", "ip", "topics", "q", "last_rx", "sent", "dropped", "task", "rtt_ms")

    def __init__(self, ws, ip):
        self.ws, self.ip = ws, ip
        self.topics = set()
        self.q = asyncio.Queue(maxsize=QUEUE_MAX)
        self.last_rx = time.monotonic()
        self.sent = 0; self.dropped = False; self.task = None; self.rtt_ms = None


class Hub:
    """In-memory fan-out. publish() never awaits a socket; each client drains its own queue."""

    def __init__(self):
        self.clients = set()
        self.loop = None
        self.stats = {"published": 0, "delivered": 0, "pruned_slow": 0, "pruned_dead": 0, "pruned_err": 0, "rejected": 0, "served": 0}
        self._ips = {}

    # -- membership
    def bind_loop(self, loop=None):
        self.loop = loop or asyncio.get_running_loop()

    def admit(self, ip):
        per_ip = ip not in ("forwarded-header", "unknown")     # shared buckets only count toward the global cap
        if len(self.clients) >= MAX_CLIENTS or (per_ip and self._ips.get(ip, 0) >= MAX_PER_IP):
            self.stats["rejected"] += 1
            return False
        return True

    def add(self, c):
        self.clients.add(c); self._ips[c.ip] = self._ips.get(c.ip, 0) + 1; self.stats["served"] += 1

    def remove(self, c, why=None):
        if c not in self.clients: return
        self.clients.discard(c)
        n = self._ips.get(c.ip, 0) - 1
        if n > 0: self._ips[c.ip] = n
        else: self._ips.pop(c.ip, None)
        if why: self.stats["pruned_" + why] = self.stats.get("pruned_" + why, 0) + 1
        if c.task and c.task is not asyncio.current_task(): c.task.cancel()

    def subscribers(self, topic):
        return sum(1 for c in self.clients if topic in c.topics)

    def topics(self):
        out = set()
        for c in self.clients: out |= c.topics
        return out

    # -- fan-out (event loop thread only)
    def publish(self, topic, data):
        """data: a pre-serialised frame (str). Serialised once, queued for every subscriber, never awaited."""
        self.stats["published"] += 1
        n = 0
        for c in list(self.clients):
            if topic not in c.topics: continue
            try:
                c.q.put_nowait(data); n += 1
            except asyncio.QueueFull:
                c.dropped = True; self.remove(c, "slow")     # it reconnects and resyncs from a fresh snapshot
                try: asyncio.ensure_future(_close_quiet(c.ws, 1013))
                except Exception: pass
        self.stats["delivered"] += n
        return n

    def send_to(self, c, data):
        try: c.q.put_nowait(data); return True
        except asyncio.QueueFull: return False

    # -- from any thread
    def publish_threadsafe(self, topic, data):
        loop = self.loop
        if loop is None or loop.is_closed(): return False
        try:
            loop.call_soon_threadsafe(self.publish, topic, data); return True
        except RuntimeError:
            return False

    def call_threadsafe(self, fn, *a):
        loop = self.loop
        if loop is None or loop.is_closed(): return False
        try: loop.call_soon_threadsafe(fn, *a); return True
        except RuntimeError: return False

    def status(self):
        return {"clients": len(self.clients), "topics": sorted(t for t in self.topics() if not t.startswith("token:"))[:10],
                "token_topics": sum(1 for t in self.topics() if t.startswith("token:")), "ping_s": PING_S, **self.stats,
                "upstreams": {k: v.status() for k, v in UPSTREAMS.items()}}


HUB = Hub()


async def _close_quiet(ws, code=1000):
    try: await ws.close(code)
    except Exception: pass


async def _sender(hub, c):
    try:
        while True:
            data = await c.q.get()
            await c.ws.send_text(data)
            c.sent += 1
    except asyncio.CancelledError:
        raise
    except Exception:
        hub.remove(c, "err")


# ---------------------------------------------------------------------------------------------- Pulse bridge
class PulseBridge:
    """Turns the Pulse worker's version bumps into WS frames, computed ONCE per change for all subscribers.
    Rows whose only changes are price / volume / tx counts go out as compact ticks; anything else (new row, stage,
    risk chips, column order) goes out as a normal pulse delta that the page already knows how to apply."""

    def __init__(self, hub, pulse_mod=None):
        self.hub = hub
        self.pulse = pulse_mod
        self.ver = 0; self.h = ""
        self.sent_rows = {}                          # mint -> last full row sent (public fields)
        self.pending = False
        self.stats = {"pulse_frames": 0, "tick_frames": 0, "ticks": 0}

    def _p(self):
        if self.pulse is None:
            import pulse as p; self.pulse = p
        return self.pulse

    def on_change(self, *_):
        """Called from the Pulse worker thread right after a version bump. Coalesces bursts into one flush."""
        if self.pending: return
        self.pending = True
        self.hub.call_threadsafe(self._schedule)

    def _schedule(self):
        asyncio.ensure_future(self.flush())

    def snapshot(self):
        p = self._p()
        snap = p.payload(0, "")
        for r in snap.get("rows") or []: self.sent_rows[r["m"]] = r
        if not self.ver:                              # first subscriber: deltas start from this snapshot
            self.ver = snap.get("ver") or 0; self.h = snap.get("h") or ""
        return snap

    @staticmethod
    def split(prev_rows, rows):
        ticks, full = [], []
        ts = now_ms()
        for r in rows:
            old = prev_rows.get(r.get("m"))
            if old is not None and r.get("mc") is not None:
                changed = {k for k in set(r) | set(old) if r.get(k) != old.get(k)}
                if changed and changed <= TICK_KEYS:
                    ticks.append([r["m"], r.get("px"), r.get("mc"), r.get("v1"), ts]); continue
            full.append(r)
        return ticks, full

    async def flush(self):
        self.pending = False
        if not self.hub.subscribers("pulse"):
            return
        p = self._p()
        try:
            out = await asyncio.to_thread(p.payload, self.ver, self.h)     # payload() takes the Pulse lock; keep it off the loop
        except Exception:
            return
        rows = out.get("rows") or []
        ticks, full = self.split(self.sent_rows, rows)
        for r in rows: self.sent_rows[r["m"]] = r
        if len(self.sent_rows) > 3000:
            keep = set(m for v in (p._cols or {}).values() for m in v)
            self.sent_rows = {m: r for m, r in self.sent_rows.items() if m in keep}
        if ticks:
            self.hub.publish("pulse", frame("ticks", ticks)); self.stats["tick_frames"] += 1; self.stats["ticks"] += len(ticks)
        if full or out.get("cols"):                   # price-only bumps travel as ticks alone (no empty pulse frame)
            out["rows"] = full
            if ticks: out["tk"] = len(ticks)
            self.hub.publish("pulse", frame("pulse", out)); self.stats["pulse_frames"] += 1
        self.ver = out.get("ver") or self.ver; self.h = out.get("h") or self.h

    def touch_viewer(self):
        """WS viewers count as Pulse viewers (keeps the worker at its 1 s cadence while someone watches)."""
        try:
            p = self._p(); p._viewer["t"] = time.time(); p._wake.set()
        except Exception:
            pass


BRIDGE = PulseBridge(HUB)


def sol_usd():
    try:
        import pulse
        return pulse._sol.get("usd")
    except Exception:
        return None


# ---------------------------------------------------------------------------------------------- upstreams
class Backoff:
    def __init__(self, base=1.0, cap=60.0):
        self.base, self.cap, self.n = base, cap, 0

    def next(self):
        d = min(self.cap, self.base * (2 ** self.n)); self.n = min(self.n + 1, 16)
        return d * (0.5 + random.random() / 2)                  # full jitter (50-100 %)

    def reset(self): self.n = 0


class Upstream:
    name = "upstream"

    def __init__(self, hub):
        self.hub = hub; self.task = None
        self.st = {"connected": False, "connects": 0, "msgs": 0, "errors": 0, "last_msg_ms": None, "last_error": None, "enabled": False}

    def status(self):
        s = dict(self.st)
        if s["last_msg_ms"]: s["last_msg_age_s"] = round((now_ms() - s["last_msg_ms"]) / 1000, 1)
        return s

    def start(self):
        if self.task is None or self.task.done():
            self.st["enabled"] = True
            self.task = asyncio.ensure_future(self.run())

    async def run(self):
        bo = Backoff()
        while True:
            try:
                await self.session(bo)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                self.st["errors"] += 1; self.st["last_error"] = "%s: %s" % (type(e).__name__, str(e)[:120])
            self.st["connected"] = False
            await asyncio.sleep(bo.next())

    async def session(self, bo):
        raise NotImplementedError


def _ws_connect(url):
    import websockets
    try:                                        # same outbound allowlist as HTTP (report-only unless OUTBOUND_ENFORCE=1)
        import safety
        why = safety.check_outbound(safety.ws_as_https(url))
        if why:
            if safety.outbound_enforce(): raise safety.OutboundBlocked("outbound ws blocked: " + why)
            safety._note_would_block(why, safety.ws_as_https(url))
    except ImportError:
        pass
    # compression=None: no permessage-deflate upstream either (tiny frames, latency over bytes)
    return websockets.connect(url, open_timeout=10, ping_interval=20, ping_timeout=20, compression=None, max_size=2 ** 20,
                              user_agent_header="xScanner read-only (+https://xscanner-c8jo.onrender.com)")


class PumpPortal(Upstream):
    """pump.fun stream (wss://pumpportal.fun/api/data): one shared connection for the whole server, as PumpPortal asks.
    Keyless: new launches + migrations. Per-token trades (subscribeTokenTrade) need PUMPPORTAL_API_KEY: PumpPortal answers
    "only available when connecting with an API key funded with at least 0.02 SOL" otherwise (verified 12 Dec 2026)."""
    name = "pumpportal"
    URL = os.environ.get("PUMPPORTAL_WS_URL", "wss://pumpportal.fun/api/data")
    MAX_KEYS = _env_int("PUMPPORTAL_MAX_KEYS", 100)

    def __init__(self, hub):
        super().__init__(hub); self.ws = None; self.keys = set()
        self.api_key = (os.environ.get("PUMPPORTAL_API_KEY") or "").strip()
        self.st["trades"] = bool(self.api_key); self.st["notice"] = None

    def url(self):
        if not self.api_key: return self.URL
        import urllib.parse
        return self.URL + ("&" if "?" in self.URL else "?") + "api-key=" + urllib.parse.quote(self.api_key, safe="")

    def wanted(self):
        ks = sorted(t[6:] for t in self.hub.topics() if t.startswith("token:"))
        return set(ks[:self.MAX_KEYS])

    async def session(self, bo):
        async with _ws_connect(self.url()) as ws:
            self.ws = ws; self.keys = set(); self.st["connected"] = True; self.st["connects"] += 1
            await ws.send(dumps({"method": "subscribeNewToken"}))
            await ws.send(dumps({"method": "subscribeMigration"}))
            await self.sync()
            async for raw in ws:
                bo.reset()
                self.on_message(raw)
        self.ws = None

    async def sync(self):
        ws = self.ws
        if ws is None or not self.api_key: return
        want = self.wanted()
        add, rm = want - self.keys, self.keys - want
        try:
            if add: await ws.send(dumps({"method": "subscribeTokenTrade", "keys": sorted(add)}))
            if rm: await ws.send(dumps({"method": "unsubscribeTokenTrade", "keys": sorted(rm)}))
            self.keys = want
        except Exception:
            pass

    def on_message(self, raw):
        try: m = json.loads(raw)
        except Exception: return
        self.st["msgs"] += 1; self.st["last_msg_ms"] = now_ms()
        if isinstance(m, dict) and "message" in m and "mint" not in m:
            self.st["notice"] = str(m.get("message"))[:200]; return
        for t, topic, d in parse_pumpportal(m, sol_usd()):
            self.hub.publish(topic, frame(t, d))


def parse_pumpportal(m, sol):
    """PumpPortal message -> [(frame_type, topic, compact_data), ...]."""
    if not isinstance(m, dict): return []
    mint = m.get("mint"); tx = m.get("txType")
    if not isinstance(mint, str) or not MINT_RE.match(mint): return []
    ts = now_ms()
    mc_sol = m.get("marketCapSol")
    mc = round(mc_sol * sol, 2) if isinstance(mc_sol, (int, float)) and sol else None
    px = None
    vs, vt = m.get("vSolInBondingCurve"), m.get("vTokensInBondingCurve")
    if isinstance(vs, (int, float)) and isinstance(vt, (int, float)) and vt > 0 and sol:
        px = vs / vt * sol
    sym = str(m.get("symbol") or "")[:24]; name = str(m.get("name") or "")[:64]
    out = []
    if tx == "migrate" or (tx is None and m.get("pool") and "signature" in m and "marketCapSol" not in m):
        out.append(("mig", "new", [mint, ts, str(m.get("pool") or "")[:16]]))
    elif tx == "create":
        out.append(("new", "new", [mint, _clean(sym), _clean(name), mc, ts, str(m.get("pool") or "pump")[:16]]))
    elif tx in ("buy", "sell"):
        sol_amt = m.get("solAmount"); tok = m.get("tokenAmount")
        d = [mint, 1 if tx == "buy" else -1, sol_amt, tok, mc, ts, str(m.get("signature") or "")[:100]]
        out.append(("trade", "token:" + mint, d))
        out.append(("trade", "trades", d))
        out.append(("tick", "token:" + mint, [mint, px, mc, (sol_amt * sol) if isinstance(sol_amt, (int, float)) and sol else None, ts]))
    return out


def _clean(s):
    try:
        import safety
        return safety.clean_text(s, 64)
    except Exception:
        return re.sub(r"[<>\"'`]", "", s)


# ---- Solana JSON-RPC WebSocket (logsSubscribe @ processed) -- needs a keyed endpoint (Helius / QuickNode / Triton)
PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"
LAUNCHLAB_PROGRAM = "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj"
RAYDIUM_V4_PROGRAM = "675kPX9MHTjS2zt1qfr1NHvVYJZXxT7TxLikTVNYtCm"
DISC_TRADE = hashlib.sha256(b"event:TradeEvent").digest()[:8]
DISC_CREATE = hashlib.sha256(b"event:CreateEvent").digest()[:8]


def _b58(b):
    import trader
    return trader.b58enc(b)


def decode_pump_event(b64):
    """Decode a pump.fun Anchor event from a 'Program data: <base64>' log line. Returns a dict or None.
    TradeEvent: mint, solAmount u64, tokenAmount u64, isBuy bool, user, timestamp i64, virtualSolReserves u64, virtualTokenReserves u64 ...
    CreateEvent: name str, symbol str, uri str, mint, bondingCurve, user ..."""
    try: raw = base64.b64decode(b64)
    except Exception: return None
    if len(raw) < 8: return None
    disc, b = raw[:8], raw[8:]
    try:
        if disc == DISC_TRADE and len(b) >= 32 + 8 + 8 + 1 + 32 + 8 + 16:
            mint = _b58(b[:32]); sol_l, tok_raw = struct.unpack_from("<QQ", b, 32); is_buy = b[48] == 1
            ts, vsol, vtok = struct.unpack_from("<qQQ", b, 81)
            return {"kind": "trade", "mint": mint, "sol": sol_l / 1e9, "tokens": tok_raw / 1e6, "buy": is_buy, "ts": ts,
                    "px_sol": (vsol / 1e9) / (vtok / 1e6) if vtok else None}
        if disc == DISC_CREATE:
            o = 0; vals = []
            for _ in range(3):
                n = struct.unpack_from("<I", b, o)[0]; o += 4
                if n > 400: return None
                vals.append(b[o:o + n].decode("utf-8", "replace")); o += n
            mint = _b58(b[o:o + 32])
            return {"kind": "create", "name": vals[0][:64], "symbol": vals[1][:24], "mint": mint}
    except Exception:
        return None
    return None


class SolanaLogs(Upstream):
    name = "solana_logs"

    def __init__(self, hub, url):
        super().__init__(hub); self.url = url
        self.programs = [p.strip() for p in (os.environ.get("SOLANA_WSS_PROGRAMS") or PUMP_PROGRAM).split(",") if p.strip()]

    def status(self):
        s = super().status(); s["programs"] = self.programs; return s

    async def session(self, bo):
        async with _ws_connect(self.url) as ws:
            self.st["connected"] = True; self.st["connects"] += 1
            for i, prog in enumerate(self.programs):        # logsSubscribe takes one `mentions` address per subscription
                await ws.send(dumps({"jsonrpc": "2.0", "id": i + 1, "method": "logsSubscribe",
                                     "params": [{"mentions": [prog]}, {"commitment": "processed"}]}))
            async for raw in ws:
                bo.reset()
                self.on_message(raw)

    def on_message(self, raw):
        try: m = json.loads(raw)
        except Exception: return
        v = ((m.get("params") or {}).get("result") or {}).get("value") or {}
        if not v: return
        self.st["msgs"] += 1; self.st["last_msg_ms"] = now_ms()
        if v.get("err"): return
        sig = str(v.get("signature") or "")[:100]
        sol = sol_usd()
        for line in v.get("logs") or []:
            if not line.startswith("Program data: "): continue
            ev = decode_pump_event(line[14:])
            if not ev: continue
            ts = now_ms()
            if ev["kind"] == "trade":
                mint = ev["mint"]
                px = ev["px_sol"] * sol if ev.get("px_sol") and sol else None
                mc = px * 1e9 if px else None                # pump.fun supply: 1B tokens
                d = [mint, 1 if ev["buy"] else -1, ev["sol"], ev["tokens"], mc, ts, sig]
                self.hub.publish("token:" + mint, frame("trade", d)); self.hub.publish("trades", frame("trade", d))
                self.hub.publish("token:" + mint, frame("tick", [mint, px, mc, ev["sol"] * sol if sol else None, ts]))
            elif ev["kind"] == "create":
                self.hub.publish("new", frame("new", [ev["mint"], _clean(ev["symbol"]), _clean(ev["name"]), None, ts, "pump"]))


UPSTREAMS = {}


def configure_upstreams(hub=HUB):
    """SOLANA_WSS_URL (keyed RPC) when set; PumpPortal keyless stream unless PUMPPORTAL_WS_ENABLED=0."""
    url = (os.environ.get("SOLANA_WSS_URL") or "").strip()
    if url.startswith("wss://") and "solana_logs" not in UPSTREAMS:
        UPSTREAMS["solana_logs"] = SolanaLogs(hub, url)
    if _env_flag("PUMPPORTAL_WS_ENABLED", True) and "pumpportal" not in UPSTREAMS:
        UPSTREAMS["pumpportal"] = PumpPortal(hub)
    return UPSTREAMS


# ---------------------------------------------------------------------------------------------- endpoint
async def _heartbeat(hub):
    while True:
        await asyncio.sleep(PING_S)
        prune_dead(hub)
        if hub.clients:
            data = frame("ping")
            for c in list(hub.clients): hub.send_to(c, data)
        if hub.subscribers("pulse"): BRIDGE.touch_viewer()


def prune_dead(hub, now=None):
    now = now or time.monotonic(); n = 0
    for c in list(hub.clients):
        if now - c.last_rx > DEAD_S:
            hub.remove(c, "dead"); n += 1
            try: asyncio.ensure_future(_close_quiet(c.ws, 1001))
            except Exception: pass
    return n


_bg = {"loop": None, "tasks": []}


def start_background(app_loop=None, upstreams=True):
    """Idempotent per event loop (uvicorn has one; tests may create several)."""
    loop = app_loop or asyncio.get_running_loop()
    if _bg["loop"] is loop: return
    for t in _bg["tasks"]:
        try: t.cancel()
        except Exception: pass
    _bg["tasks"] = []; _bg["loop"] = loop
    for u in UPSTREAMS.values(): u.task = None
    HUB.bind_loop(loop)
    _bg["tasks"].append(asyncio.ensure_future(_heartbeat(HUB)))
    try:
        import pulse
        if BRIDGE.on_change not in pulse.LISTENERS: pulse.LISTENERS.append(BRIDGE.on_change)
    except Exception:
        pass
    if upstreams and _env_flag("WS_UPSTREAMS", True):
        for u in configure_upstreams(HUB).values():
            u.start(); _bg["tasks"].append(u.task)


async def _upstream_resync():
    pp = UPSTREAMS.get("pumpportal")
    if pp: await pp.sync()


async def handle(ws, ip="?"):
    """FastAPI/Starlette WebSocket handler for /ws/stream."""
    if HUB.loop is None: HUB.bind_loop()
    if not HUB.admit(ip):
        await ws.close(code=1013); return
    await ws.accept()
    c = Client(ws, ip); HUB.add(c)
    c.task = asyncio.ensure_future(_sender(HUB, c))
    HUB.send_to(c, frame("hello", {"v": 1, "hb": PING_S, "max_topics": MAX_TOPICS}))
    try:
        while True:
            raw = await ws.receive_text()
            c.last_rx = time.monotonic()
            if len(raw) > MAX_IN: continue
            try: m = json.loads(raw)
            except Exception: continue
            if not isinstance(m, dict): continue
            op = m.get("op")
            if op == "ping":
                HUB.send_to(c, frame("pong", c=m.get("c") if isinstance(m.get("c"), (int, float)) else None))
            elif op == "pong":
                e = m.get("e")
                if isinstance(e, (int, float)): c.rtt_ms = max(0, now_ms() - int(e))
            elif op in ("sub", "unsub"):
                ts = [t for t in (m.get("topics") or [])[:MAX_TOPICS * 2] if valid_topic(t)]
                tok_changed = any(t.startswith("token:") for t in ts)
                if op == "sub":
                    for t in ts:
                        if t in c.topics: continue
                        if len(c.topics) >= MAX_TOPICS: break
                        c.topics.add(t)
                        if t == "pulse":
                            BRIDGE.touch_viewer()
                            try: snap = await asyncio.to_thread(BRIDGE.snapshot)
                            except Exception: snap = None
                            if snap is not None: HUB.send_to(c, frame("pulse", snap, full=1))
                else:
                    for t in ts: c.topics.discard(t)
                HUB.send_to(c, frame("subs", sorted(c.topics)))
                if tok_changed: asyncio.ensure_future(_upstream_resync())
    except Exception:
        pass
    finally:
        had_tok = any(t.startswith("token:") for t in c.topics)
        HUB.remove(c)
        if had_tok: asyncio.ensure_future(_upstream_resync())
