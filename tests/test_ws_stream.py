"""ws1: /ws/stream low-latency hub. Offline: no upstream sockets (WS_UPSTREAMS=0), no wallet / sign / swap."""
import asyncio, base64, json, os, struct, sys, time, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("LIVE_DIR", "/tmp/xscanner-ws-test")
os.environ["WS_UPSTREAMS"] = "0"
os.environ.setdefault("PULSE", "0")
from fastapi import FastAPI, WebSocket
from fastapi.testclient import TestClient
import ws_stream as W
import safety

ROOT = os.path.join(os.path.dirname(__file__), "..")
MINT = "DakC62WKF23pvS6kB1tcNxoU1fbHN5d5iDsynztEpump"


class FakePulse:
    """Stands in for pulse.py: payload(since, h) like the real one."""
    def __init__(self):
        self.VER = 3; self._cols_hash = "h1"; self._cols = {"new": [MINT], "final": [], "migrated": []}
        self.rows = {MINT: {"m": MINT, "s": "EP", "mc": 30000, "px": 0.00003, "v1": 100, "st": "new", "v": 3}}
        self._viewer = {"t": 0, "n": 0}
        import threading; self._wake = threading.Event()

    def payload(self, since=0, h=""):
        rows = [dict(r) for r in self.rows.values() if since <= 0 or r["v"] > since]
        out = {"ver": self.VER, "h": self._cols_hash, "t": int(time.time()), "rows": rows, "warming": False}
        if h != self._cols_hash: out["cols"] = self._cols
        return out


def make_app():
    app = FastAPI()

    @app.websocket("/ws/stream")
    async def ep(ws: WebSocket):
        W.start_background(upstreams=False)
        await W.handle(ws, ws.client.host if ws.client else "t")
    return app


def recv_until(ws, t, n=20):
    for _ in range(n):
        f = json.loads(ws.receive_text())
        if f.get("t") == t: return f
    raise AssertionError("no %s frame" % t)


class HubTests(unittest.TestCase):
    def setUp(self):
        W.HUB.clients.clear(); W.HUB._ips.clear()
        self.fp = FakePulse(); W.BRIDGE.pulse = self.fp; W.BRIDGE.ver = 0; W.BRIDGE.h = ""; W.BRIDGE.sent_rows = {}
        self.client = TestClient(make_app())

    def test_hello_compact_and_emitted_at(self):
        with self.client.websocket_connect("/ws/stream") as ws:
            f = json.loads(ws.receive_text())
            self.assertEqual(f["t"], "hello")
            self.assertIsInstance(f["e"], int)
            self.assertLess(abs(f["e"] - time.time() * 1000), 5000)          # epoch ms
            self.assertEqual(f["d"]["hb"], W.PING_S)
            ws.send_text(json.dumps({"op": "ping", "c": 123}))
            p = recv_until(ws, "pong"); self.assertEqual(p["c"], 123); self.assertIn("e", p)

    def test_frame_is_compact(self):
        s = W.frame("tick", [MINT, 1.5e-5, 15000.0, 20.0, 1])
        self.assertNotIn(" ", s); self.assertTrue(s.startswith('{"t":"tick","e":'))
        self.assertEqual(json.loads(s)["d"][0], MINT)

    def test_pulse_snapshot_then_ticks_then_delta(self):
        with self.client.websocket_connect("/ws/stream") as ws:
            ws.receive_text()
            ws.send_text(json.dumps({"op": "sub", "topics": ["pulse"]}))
            snap = recv_until(ws, "pulse")
            self.assertEqual(snap.get("full"), 1); self.assertEqual(snap["d"]["rows"][0]["m"], MINT); self.assertIn("cols", snap["d"])
            recv_until(ws, "subs")
            # price-only change -> compact tick [mint, px, mc, vol, ts]
            self.fp.VER = 4; self.fp.rows[MINT].update(mc=33000, px=0.000033, v=4)
            W.BRIDGE.on_change(4)
            t = recv_until(ws, "ticks")
            self.assertEqual(t["d"][0][:3], [MINT, 0.000033, 33000]); self.assertEqual(len(t["d"][0]), 5)
            # structural change (stage) -> pulse delta with the full row
            self.fp.VER = 5; self.fp.rows[MINT].update(st="final", v=5)
            W.BRIDGE.on_change(5)
            d = recv_until(ws, "pulse")
            self.assertEqual(d["d"]["rows"][0]["st"], "final"); self.assertEqual(d["d"]["ver"], 5)

    def test_subscription_filtering_and_fanout(self):
        with self.client.websocket_connect("/ws/stream") as a, self.client.websocket_connect("/ws/stream") as b:
            a.receive_text(); b.receive_text()
            a.send_text(json.dumps({"op": "sub", "topics": ["token:" + MINT, "token:not-a-mint<>", "bogus"]}))
            subs = recv_until(a, "subs"); self.assertEqual(subs["d"], ["token:" + MINT])        # invalid topics dropped
            b.send_text(json.dumps({"op": "sub", "topics": ["new"]})); recv_until(b, "subs")
            W.HUB.publish_threadsafe("token:" + MINT, W.frame("tick", [MINT, 1, 2, 3, 4]))
            W.HUB.publish_threadsafe("new", W.frame("new", [MINT, "EP", "El", None, 1, "pump"]))
            self.assertEqual(recv_until(a, "tick")["d"][0], MINT)
            self.assertEqual(recv_until(b, "new")["d"][1], "EP")
            # a never got "new", b never got the tick: next frames prove it
            a.send_text(json.dumps({"op": "ping", "c": 1})); self.assertEqual(json.loads(a.receive_text())["t"], "pong")
            b.send_text(json.dumps({"op": "ping", "c": 1})); self.assertEqual(json.loads(b.receive_text())["t"], "pong")

    def test_topic_cap(self):
        with self.client.websocket_connect("/ws/stream") as ws:
            ws.receive_text()
            ws.send_text(json.dumps({"op": "sub", "topics": ["token:" + MINT[:-4] + "%04d" % i for i in range(20)]}))
            self.assertLessEqual(len(recv_until(ws, "subs")["d"]), W.MAX_TOPICS)


class FakeWS:
    def __init__(self, delay=0.0, fail=False): self.delay, self.fail, self.got, self.closed = delay, fail, [], None
    async def send_text(self, d):
        if self.fail: raise RuntimeError("gone")
        if self.delay: await asyncio.sleep(self.delay)
        self.got.append(d)
    async def close(self, code=1000): self.closed = code


class AsyncHubTests(unittest.TestCase):
    def run_async(self, coro): return asyncio.run(coro)

    def test_nonblocking_fanout_slow_client_does_not_delay_fast(self):
        async def go():
            hub = W.Hub(); hub.bind_loop()
            fast, slow = W.Client(FakeWS(), "1"), W.Client(FakeWS(delay=0.5), "2")
            for c in (fast, slow):
                c.topics.add("pulse"); hub.add(c); c.task = asyncio.ensure_future(W._sender(hub, c))
            t0 = time.perf_counter()
            for i in range(5): hub.publish("pulse", W.frame("ticks", [[MINT, i, i, i, i]]))
            pub_s = time.perf_counter() - t0
            await asyncio.sleep(0.05)
            self.assertLess(pub_s, 0.01)                         # publish never awaits a socket
            self.assertEqual(len(fast.ws.got), 5)                # fast client got everything while the slow one is still on frame 1
            self.assertLessEqual(len(slow.ws.got), 1)
            for c in (fast, slow): c.task.cancel()
        self.run_async(go())

    def test_slow_consumer_dropped_when_queue_full(self):
        async def go():
            hub = W.Hub(); hub.bind_loop()
            c = W.Client(FakeWS(), "1"); c.q = asyncio.Queue(maxsize=3); c.topics.add("pulse"); hub.add(c)   # no sender task: never drains
            for i in range(5): hub.publish("pulse", "x")
            self.assertNotIn(c, hub.clients); self.assertEqual(hub.stats["pruned_slow"], 1)
            await asyncio.sleep(0)
        self.run_async(go())

    def test_dead_and_broken_clients_pruned(self):
        async def go():
            hub = W.Hub(); hub.bind_loop()
            dead = W.Client(FakeWS(), "1"); dead.last_rx = time.monotonic() - W.DEAD_S - 1; hub.add(dead)
            ok = W.Client(FakeWS(), "2"); hub.add(ok)
            self.assertEqual(W.prune_dead(hub), 1); self.assertNotIn(dead, hub.clients); self.assertIn(ok, hub.clients)
            broken = W.Client(FakeWS(fail=True), "3"); broken.topics.add("pulse"); hub.add(broken)
            broken.task = asyncio.ensure_future(W._sender(hub, broken))
            hub.publish("pulse", "x"); await asyncio.sleep(0.02)
            self.assertNotIn(broken, hub.clients); self.assertEqual(hub.stats["pruned_err"], 1)
            await asyncio.sleep(0)
        self.run_async(go())

    def test_per_ip_cap(self):
        hub = W.Hub()
        for i in range(W.MAX_PER_IP): hub.add(W.Client(None, "9.9.9.9")) if False else hub._ips.__setitem__("9.9.9.9", i + 1)
        self.assertFalse(hub.admit("9.9.9.9")); self.assertTrue(hub.admit("8.8.8.8"))
        hub._ips["forwarded-header"] = 99; self.assertTrue(hub.admit("forwarded-header"))

    def test_heartbeat_pings_clients(self):
        async def go():
            old = W.PING_S; W.PING_S = 0.05
            hub = W.Hub(); hub.bind_loop(); c = W.Client(FakeWS(), "1"); hub.add(c)
            t = asyncio.ensure_future(W._heartbeat(hub)); await asyncio.sleep(0.12); t.cancel(); W.PING_S = old
            frames = [json.loads(c.q.get_nowait())["t"] for _ in range(c.q.qsize())]
            self.assertIn("ping", frames)
        self.run_async(go())

    def test_backoff_grows_with_jitter_and_caps(self):
        b = W.Backoff(1, 8); ds = [b.next() for _ in range(8)]
        self.assertTrue(0.5 <= ds[0] <= 1.0); self.assertTrue(all(d <= 8 for d in ds)); self.assertGreater(ds[3], ds[0])
        b.reset(); self.assertLessEqual(b.next(), 1.0)


class ParseTests(unittest.TestCase):
    def test_pumpportal_create_and_trade(self):
        create = {"mint": MINT, "txType": "create", "marketCapSol": 28.0, "vSolInBondingCurve": 30.0, "vTokensInBondingCurve": 1.07e9,
                  "name": "El <b>Patron</b>", "symbol": "EP", "pool": "pump", "signature": "s"}
        out = W.parse_pumpportal(create, 200.0)
        self.assertEqual(out[0][0:2], ("new", "new")); self.assertEqual(out[0][2][3], 5600.0); self.assertNotIn("<", out[0][2][2])
        trade = dict(create, txType="sell", solAmount=0.5, tokenAmount=1e6)
        kinds = {(t, topic) for t, topic, _ in W.parse_pumpportal(trade, 200.0)}
        self.assertEqual(kinds, {("trade", "token:" + MINT), ("trade", "trades"), ("tick", "token:" + MINT)})
        tick = [d for t, _, d in W.parse_pumpportal(trade, 200.0) if t == "tick"][0]
        self.assertAlmostEqual(tick[1], 30.0 / 1.07e9 * 200.0); self.assertEqual(len(tick), 5)
        self.assertEqual(W.parse_pumpportal({"mint": "x<script>", "txType": "buy"}, 200.0), [])
        mig = W.parse_pumpportal({"mint": MINT, "txType": "migrate", "pool": "pump-amm", "signature": "s"}, 200.0)
        self.assertEqual((mig[0][0], mig[0][1], mig[0][2][2]), ("mig", "new", "pump-amm"))

    def test_pumpportal_key_gates_trade_subs(self):
        os.environ.pop("PUMPPORTAL_API_KEY", None)
        pp = W.PumpPortal(W.Hub()); self.assertFalse(pp.st["trades"]); self.assertEqual(pp.url(), pp.URL)
        pp.on_message(json.dumps({"message": "'subscribeTokenTrade' ... API key funded"})); self.assertIn("API key", pp.st["notice"])
        os.environ["PUMPPORTAL_API_KEY"] = "k y"
        try: self.assertTrue(W.PumpPortal(W.Hub()).url().endswith("api-key=k%20y"))
        finally: os.environ.pop("PUMPPORTAL_API_KEY")

    def test_decode_pump_trade_event(self):
        import trader
        mint_b = trader.b58dec(MINT).rjust(32, b"\0")
        body = mint_b + struct.pack("<QQ", 500_000_000, 2_000_000_000_000) + b"\x01" + b"\x02" * 32 + struct.pack("<qQQ", 1765500000, 30_000_000_000, 1_000_000_000_000_000)
        ev = W.decode_pump_event(base64.b64encode(W.DISC_TRADE + body).decode())
        self.assertEqual(ev["kind"], "trade"); self.assertEqual(ev["mint"], MINT); self.assertTrue(ev["buy"])
        self.assertAlmostEqual(ev["sol"], 0.5); self.assertAlmostEqual(ev["px_sol"], 30.0 / 1e9)
        nm = b"".join(struct.pack("<I", len(x)) + x for x in (b"El Patron", b"EP", b"https://x"))
        ev2 = W.decode_pump_event(base64.b64encode(W.DISC_CREATE + nm + mint_b).decode())
        self.assertEqual((ev2["kind"], ev2["symbol"], ev2["mint"]), ("create", "EP", MINT))
        self.assertIsNone(W.decode_pump_event("!!notbase64"))


class SecurityContractTests(unittest.TestCase):
    def test_csp_allows_same_origin_wss_only(self):
        os.environ["RENDER_EXTERNAL_URL"] = "https://xscanner-c8jo.onrender.com"
        try:
            c = safety.csp(True)
            cs = [p for p in c.split("; ") if p.startswith("connect-src")][0]
            self.assertIn("'self'", cs); self.assertIn("wss://xscanner-c8jo.onrender.com", cs)
            self.assertNotIn("wss:  ", cs); self.assertNotIn(" wss: ", cs + " "); self.assertNotIn("pumpportal", cs)
        finally:
            os.environ.pop("RENDER_EXTERNAL_URL", None)

    def test_outbound_allowlist_covers_upstreams(self):
        self.assertIsNone(safety.check_outbound(safety.ws_as_https("wss://pumpportal.fun/api/data")))
        self.assertIsNotNone(safety.check_outbound(safety.ws_as_https("ws://pumpportal.fun/api/data")))
        os.environ["SOLANA_WSS_URL"] = "wss://mainnet.helius-rpc.com/?api-key=x"
        try: self.assertIsNone(safety.check_outbound(safety.ws_as_https(os.environ["SOLANA_WSS_URL"])))
        finally: os.environ.pop("SOLANA_WSS_URL")

    def test_frontend_contract(self):
        js = open(os.path.join(ROOT, "static", "stream.js")).read()
        onmsg = js.split("ws.onmessage=")[1].split("ws.onclose=")[0]
        for bad in ("innerHTML", "textContent", "querySelector", "classList"):
            self.assertNotIn(bad, onmsg)                         # buffer only inside onmessage
        self.assertIn("requestAnimationFrame", js); self.assertIn("Math.random()", js)     # rAF flush, jittered backoff
        self.assertIn("visibilitychange", js); self.assertIn("'online'", js); self.assertIn("f.e", js)
        html = open(os.path.join(ROOT, "static", "index.html")).read()
        self.assertLess(html.index("/static/stream.js"), html.index("/static/trader.js"))
        tj = open(os.path.join(ROOT, "static", "trader.js")).read()
        self.assertIn("pulseWsStart", tj); self.assertIn("EventSource", tj)                 # WS first, SSE/poll fallback kept
        self.assertIn("paper simulation only", tj)

    def test_render_start_command_disables_deflate(self):
        y = open(os.path.join(ROOT, "render.yaml")).read()
        self.assertIn("--ws-per-message-deflate false", y); self.assertIn("healthCheckPath: /api/health", y)
        self.assertIn("websockets", open(os.path.join(ROOT, "requirements.txt")).read())


class RealAppTests(unittest.TestCase):
    def test_real_app_route_and_status(self):
        import app as A
        W.HUB.clients.clear(); W.HUB._ips.clear()
        c = TestClient(A.app)
        with c.websocket_connect("/ws/stream") as ws:
            self.assertEqual(json.loads(ws.receive_text())["t"], "hello")
            ws.send_text(json.dumps({"op": "sub", "topics": ["pulse"]}))
            f = recv_until(ws, "pulse"); self.assertIn("rows", f["d"]); self.assertIn("e", f)
        s = c.get("/api/ws/status").json(); self.assertIn("clients", s); self.assertIn("ping_s", s)


if __name__ == "__main__":
    unittest.main()
