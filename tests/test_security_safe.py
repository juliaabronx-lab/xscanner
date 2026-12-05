"""Hardening (fix28): read-only default, cross-site guards, px validation, (pool, token) cache isolation, ingest throttle,
image-proxy guards, report-only outbound allowlist. Offline: nothing here reaches the network.

Run from the repo root:  python -m pytest -q tests/test_security_safe.py
"""
import io, json, os, sys, tempfile, threading, time, types, unittest
import urllib.request

_tmp = tempfile.mkdtemp()
for k, v in (("BUNDLE_CACHE", "b.json"), ("CONF_CACHE", "c.json"), ("OHLCV_CACHE", "o.json"), ("PRICEHIST_CACHE", "p.json"),
             ("CACHE_SEED", "seed.json"), ("TAPE_CACHE", "tape.json")):
    os.environ.setdefault(k, os.path.join(_tmp, v))
os.environ.setdefault("LIVE_DIR", os.path.join(_tmp, "live"))

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
if os.path.dirname(os.path.abspath(__file__)) in sys.path:        # tests/ also holds a test_papertrade.py; keep the root first
    pass

import safety

POOL, TOK, TOK2 = "P" * 44, "T" * 44, "U" * 44


def _env(**kw):
    """Context manager: set/unset env vars for a block."""
    class C:
        def __enter__(s):
            s.old = {k: os.environ.get(k) for k in kw}
            for k, v in kw.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v
        def __exit__(s, *a):
            for k, v in s.old.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v
    return C()


class ReadOnlyAndCrossSite(unittest.TestCase):
    def test_public_readonly_default_on(self):
        with _env(PUBLIC_READONLY=None): self.assertTrue(safety.public_readonly())
        with _env(PUBLIC_READONLY=""): self.assertTrue(safety.public_readonly())
        with _env(PUBLIC_READONLY="maybe"): self.assertTrue(safety.public_readonly())
        with _env(PUBLIC_READONLY="1"): self.assertTrue(safety.public_readonly())

    def test_only_zero_false_no_off_turn_it_off(self):
        for v in ("0", "false", "False", "NO", "off", " Off "):
            with _env(PUBLIC_READONLY=v): self.assertFalse(safety.public_readonly(), v)

    def test_cross_site_detection(self):
        h = {"host": "xscanner.example"}
        self.assertFalse(safety.cross_site(h))                                              # curl / agent box: no browser headers
        self.assertFalse(safety.cross_site({**h, "origin": "https://xscanner.example"}))
        self.assertFalse(safety.cross_site({**h, "sec-fetch-site": "same-origin"}))
        self.assertFalse(safety.cross_site({**h, "sec-fetch-site": "none"}))
        self.assertTrue(safety.cross_site({**h, "origin": "https://evil.example"}))
        self.assertTrue(safety.cross_site({**h, "origin": "null"}))
        self.assertTrue(safety.cross_site({**h, "sec-fetch-site": "cross-site"}))
        self.assertTrue(safety.cross_site({**h, "sec-fetch-site": "same-site"}))


class AppLevel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import app as A
        from fastapi.testclient import TestClient
        cls.A, cls.c = A, TestClient(A.app, raise_server_exceptions=False)

    def test_scan_403_by_default(self):
        self.assertTrue(self.A.PUBLIC_READONLY)
        r = self.c.post("/api/scan")
        self.assertEqual(r.status_code, 403)
        self.assertIn("read-only", r.json()["detail"].lower())

    def test_cross_site_scan_403_even_when_readonly_is_off(self):
        old = self.A.PUBLIC_READONLY
        self.A.PUBLIC_READONLY = False
        try:
            for hdr in ({"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}):
                r = self.c.post("/api/scan", headers=hdr)
                self.assertEqual(r.status_code, 403, hdr)
                self.assertIn("cross-site", r.json()["detail"].lower())
        finally:
            self.A.PUBLIC_READONLY = old

    def test_health_version_and_basenames(self):
        j = self.c.get("/api/health").json()
        self.assertEqual(j["version"], "fix28")
        for k, m in j["sources"].items():
            self.assertNotIn("/", m.get("path") or "", k)
            self.assertNotIn("/", m.get("error") or "", k)

    def test_load_meta_hides_host_paths_and_messages(self):
        d = os.path.join(_tmp, "deep", "dir"); os.makedirs(d, exist_ok=True)
        bad = os.path.join(d, "bad.json")
        open(bad, "w").write("{not json")
        data, meta = self.A.load(bad, {})
        self.assertEqual(meta["path"], "bad.json")
        self.assertEqual(meta["error"], "JSONDecodeError")
        _, meta2 = self.A.load(os.path.join(d, "missing.json"), {})
        self.assertEqual(meta2["path"], "missing.json")

    def test_scrub_removes_paths(self):
        t = safety.scrub("FileNotFoundError: /workspace/scanner/report.json and /tmp/x/y/z.txt failed")
        self.assertNotIn("/workspace", t); self.assertNotIn("/tmp/x", t)
        self.assertIn("report.json", t)

    def test_trades_endpoint_ignores_bad_px_and_junk_token(self):
        seen = {}
        orig = self.A.trades_tape.serve
        def fake(pool, token, ref_px=None, **kw):
            seen["a"] = (pool, token, ref_px); return {"available": True, "trades": [], "traders": []}
        self.A.trades_tape.serve = fake
        try:
            for px, want in (("nan", None), ("inf", None), ("-1", None), ("0", None), ("1e12", None), ("1e13", None), ("garbage", None), ("2.5e-6", 2.5e-6)):
                r = self.c.get(f"/api/trades/{POOL}?token={TOK}&px={px}")
                self.assertEqual(r.status_code, 200, px)
                self.assertEqual(seen["a"], (POOL, TOK, want), px)
            self.c.get(f"/api/trades/{POOL}?token=../../etc&px=1")
            self.assertEqual(seen["a"][1], None)
        finally:
            self.A.trades_tape.serve = orig

    def test_ingest_wrong_token_throttled_correct_token_never_counted(self):
        with _env(INGEST_TOKEN="good-token-123"):
            was = self.A.live.ENABLED
            self.A.live.ENABLED = True
            try:
                safety._BAD_TOKEN.clear()
                hdr = {"X-Forwarded-For": "9.9.9.9"}
                codes = [self.c.post("/api/ingest/x", json={}, headers={**hdr, "X-Ingest-Token": "nope"}).status_code for _ in range(12)]
                self.assertEqual(codes[:10], [401] * 10)
                self.assertEqual(codes[10:], [429, 429])
                # even the right token is refused while the client is over the wrong-token limit (it is one shared bucket here)
                self.assertEqual(self.c.post("/api/ingest/x", json={}, headers={**hdr, "X-Ingest-Token": "good-token-123"}).status_code, 429)
                safety._BAD_TOKEN.clear()
                # correct token: reaches validation (422 empty payload), never throttled, however often it is used
                for _ in range(15):
                    r = self.c.post("/api/ingest/x", json={}, headers={"X-Ingest-Token": "good-token-123"})
                    self.assertIn(r.status_code, (400, 422))
            finally:
                self.A.live.ENABLED = was
                safety._BAD_TOKEN.clear()


class ClientKeyAndCoercion(unittest.TestCase):
    def test_client_key(self):
        with _env(RENDER="1", TRUST_CF_IP=None):
            self.assertEqual(safety.client_key({"cf-connecting-ip": "1.2.3.4"}, "10.0.0.1"), "1.2.3.4")
            a = safety.client_key({"x-forwarded-for": "5.5.5.5"}, "10.0.0.1")
            b = safety.client_key({"x-forwarded-for": "6.6.6.6, 7.7.7.7"}, "10.0.0.2")
            self.assertEqual(a, b)                                            # rotating XFF buys no new bucket
        with _env(RENDER=None, TRUST_CF_IP=None):
            self.assertEqual(safety.client_key({"cf-connecting-ip": "1.2.3.4"}, "10.0.0.1"), "10.0.0.1")   # CF header ignored off Render
            self.assertEqual(safety.client_key({"x-forwarded-for": "8.8.8.8"}, "10.0.0.1"), "xff-shared")
            self.assertEqual(safety.client_key({}, "10.0.0.1"), "10.0.0.1")

    def test_valid_px(self):
        for bad in (None, "", "x", float("nan"), float("inf"), -1, 0, 1e12, 5e13):
            self.assertIsNone(safety.valid_px(bad), bad)
        self.assertEqual(safety.valid_px("0.001"), 0.001)
        self.assertEqual(safety.valid_px(9.99e11), 9.99e11)

    def test_to_int(self):
        self.assertEqual(safety.to_int("12"), 12)
        self.assertEqual(safety.to_int(12.9), 12)
        for bad in ("abc", None, float("nan"), float("inf"), True, [], {}):
            self.assertEqual(safety.to_int(bad), 0)
        self.assertEqual(safety.to_int(-5), 0)
        self.assertEqual(safety.to_int(10**30), 10**12)

    def test_x_url_only_x_com(self):
        self.assertEqual(safety.x_url("https://x.com/a/status/1"), "https://x.com/a/status/1")
        self.assertTrue(safety.x_url("https://twitter.com/a/status/1"))
        for bad in ("http://x.com/a", "https://evil.com/x.com", "https://x.com.evil.com/a", "javascript:alert(1)",
                    "https://user:pw@x.com/a", "https://notx.com/a", None, 5):
            self.assertIsNone(safety.x_url(bad), bad)

    def test_ingest_cleaning_coerces_metrics_and_urls(self):
        import live
        p = live._clean_post({"id": 1, "text": "hi", "public_metrics": {"like_count": "7", "retweet_count": "<script>", "x": float("inf")},
                              "url": "https://evil.example/phish"})
        self.assertEqual(p["public_metrics"], {"like_count": 7, "retweet_count": 0, "x": 0})
        self.assertNotIn("url", p)
        p2 = live._clean_post({"id": 2, "text": "hi", "url": "https://x.com/u/status/2"})
        self.assertEqual(p2["url"], "https://x.com/u/status/2")
        u = live._clean_user({"id": 3, "username": "a", "public_metrics": {"followers_count": "abc"}})
        self.assertEqual(u["public_metrics"], {"followers_count": 0})
        import xfeed_ingest as xi
        rows = xi.normalise_api({"data": [{"id": "5", "text": "t", "author_id": "9", "url": "https://evil.example/x",
                                           "public_metrics": {"like_count": "9", "impression_count": "bad"}}],
                                 "includes": {"users": [{"id": "9", "username": "bad name!", "public_metrics": {"followers_count": "3"}}]}},
                                "memecoins", "2026-01-01T00:00:00Z")
        r = rows[0]
        self.assertEqual(r["metrics"]["likes"], 9); self.assertEqual(r["metrics"]["views"], 0)
        self.assertEqual(r["followers"], 3)
        self.assertTrue(r["url"].startswith("https://x.com/"))
        self.assertNotIn("evil", r["url"])


class TapeIsolation(unittest.TestCase):
    def setUp(self):
        import trades_tape as tape
        self.tape = tape
        tape.reset()
        self.now = int(time.time())

    def _gt(self, px, n=5, tag="a"):
        rows = [{"t": self.now - i * 5, "k": "buy", "usd": 50.0, "px": px, "amt": 1.0, "w": "W%d" % i, "sig": "%s%d" % (tag, i), "anom": False}
                for i in range(n)]
        def gt(pool, token):
            return {"available": True, "trades": rows, "traders": [], "n_seen": n, "span_s": 20, "fetched_at": self.now,
                    "source": "geckoterminal", "note": ""}
        return gt

    def test_keys_differ_per_token(self):
        t = self.tape
        self.assertNotEqual(t._k(POOL, TOK), t._k(POOL, TOK2))
        self.assertEqual(t._k(POOL, None), POOL)

    def test_one_callers_token_does_not_shape_another(self):
        t = self.tape
        a = t.trades(POOL, TOK, gt=self._gt(1e-6, tag="a"), sol_usd=100.0, allow_kick=False)
        b = t.trades(POOL, TOK2, gt=self._gt(5e-6, tag="b"), sol_usd=100.0, allow_kick=False)
        self.assertEqual({r["sig"][0] for r in a["trades"]}, {"a"})
        self.assertEqual({r["sig"][0] for r in b["trades"]}, {"b"})
        a2 = t.trades(POOL, TOK, gt=self._gt(9e-6, tag="z"), sol_usd=100.0, allow_kick=False)       # cached copy of caller A
        self.assertEqual({r["sig"][0] for r in a2["trades"]}, {"a"})
        self.assertIn(POOL + "|" + TOK, t._cache); self.assertIn(POOL + "|" + TOK2, t._cache)
        self.assertNotIn(POOL, t._cache)

    def test_px_hint_does_not_change_the_shared_copy(self):
        t = self.tape
        t.trades(POOL, TOK, gt=self._gt(1e-6), sol_usd=100.0, allow_kick=False, ref_px=1e-3)      # absurd hint
        stored = t._cache[POOL + "|" + TOK]["payload"]
        self.assertEqual(len(stored["trades"]), 5)                                                # nothing dropped from the shared copy
        clean = t.trades(POOL, TOK, gt=self._gt(1e-6), sol_usd=100.0, allow_kick=False)           # next visitor, no hint
        self.assertEqual(len(clean["trades"]), 5)

    def test_fix27_band_still_drops_a_far_print_for_the_caller_who_sends_px(self):
        t = self.tape
        rows = [{"t": self.now - i * 5, "k": "buy", "usd": 50.0, "px": 2.2e-6, "amt": 1.0, "w": "W", "sig": "ok%d" % i, "anom": False} for i in range(6)]
        rows.append({"t": self.now - 1, "k": "buy", "usd": 50.0, "px": 8.37e-7, "amt": 1.0, "w": "W", "sig": "bad", "anom": False})
        gt = lambda pool, token: {"available": True, "trades": rows, "traders": [], "n_seen": 7, "span_s": 30, "fetched_at": self.now, "source": "geckoterminal", "note": ""}
        out = t.trades(POOL, TOK, gt=gt, sol_usd=100.0, allow_kick=False, ref_px=2.216e-6)
        self.assertNotIn("bad", {r["sig"] for r in out["trades"]})

    def test_trader_cache_keyed_by_pool_and_token(self):
        import trader
        trader._trades_cache.clear()
        calls = []
        def gt_get(path, timeout=8):
            calls.append(path)
            return {"data": [{"attributes": {"kind": "buy", "volume_in_usd": "10", "to_token_address": TOK, "from_token_address": TOK2,
                                             "to_token_amount": "1", "price_to_in_usd": "1", "block_timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                             "tx_hash": "s1", "tx_from_address": "w"}}]}
        old = trader._gt_get
        trader._gt_get = gt_get
        try:
            a = trader.trades(POOL, TOK)
            b = trader.trades(POOL, TOK2)                 # same pool, other token: must NOT reuse A's rows
            self.assertEqual(len(calls), 2)
            self.assertEqual(a["trades"][0]["k"], "buy"); self.assertEqual(b["trades"][0]["k"], "sell")
            self.assertIn((POOL, TOK), trader._trades_cache); self.assertIn((POOL, TOK2), trader._trades_cache)
        finally:
            trader._gt_get = old
            trader._trades_cache.clear()

    def test_dev_history_key_includes_current_mint(self):
        import trader
        trader._dev_jobs.clear()
        started = []
        orig = threading.Thread
        class T:
            def __init__(s, target=None, args=(), **kw): started.append(args)
            def start(s): pass
        trader.threading.Thread = T
        try:
            trader.dev_history(POOL, TOK)
            trader.dev_history(POOL, TOK2)
            self.assertEqual(len(started), 2)
            self.assertIn((POOL, TOK), trader._dev_jobs); self.assertIn((POOL, TOK2), trader._dev_jobs)
        finally:
            trader.threading.Thread = orig
            trader._dev_jobs.clear()

    def test_chart_fallback_ignores_candles_stored_for_another_token(self):
        import chart as ch
        ch._cache.clear()
        now = time.time()
        junk = {"candles": [{"t": 1, "o": 1, "h": 1, "l": 1, "c": 1, "v": 0}], "pool": POOL, "tf": "5m"}
        good = {"candles": [{"t": 2, "o": 2, "h": 2, "l": 2, "c": 2, "v": 0}], "pool": POOL, "tf": "5m"}
        ch._cache[(POOL, "5m", TOK2)] = (now, junk)          # planted by someone who paired the pool with another mint
        self.assertIsNone(ch._best_cached(POOL, "5m", TOK, now))
        ch._cache[(POOL, "5m", TOK)] = (now - 10, good)
        self.assertEqual(ch._best_cached(POOL, "5m", TOK, now)[1]["candles"][0]["c"], 2)
        ch._cache.clear()

    def test_get_ohlcv_does_not_watch_a_mint_that_disagrees_with_the_known_pool(self):
        import chart as ch, pricehist as ph
        ph._watch.clear()
        ph.watch(TOK, POOL)
        self.assertEqual(ph.pool_mint(POOL), TOK)
        saved = (ch._load_store, ch._enqueue, ch._fallback, ch._budget_ok, getattr(ch, "_jup_ok", None), ph.snapshot_now)
        ch._load_store = lambda: None
        ch._enqueue = lambda *a, **k: type("E", (), {"wait": lambda s, t=0: None})()
        ch._fallback = lambda *a, **k: None
        ch._budget_ok = lambda: False
        ch._jup_ok = lambda: False
        ph.snapshot_now = lambda *a, **k: False
        try:
            try:
                ch._get_ohlcv(POOL, "5m", TOK2)
            except ch.ChartError:
                pass
            self.assertNotIn(TOK2, ph._watch)
            self.assertEqual(ph.pool_mint(POOL), TOK)
            try:
                ch._get_ohlcv(POOL, "5m", TOK)
            except ch.ChartError:
                pass
            self.assertIn(TOK, ph._watch)
        finally:
            ch._load_store, ch._enqueue, ch._fallback, ch._budget_ok = saved[:4]
            if saved[4] is not None: ch._jup_ok = saved[4]
            ph.snapshot_now = saved[5]
            ph._watch.clear()


class Outbound(unittest.TestCase):
    def setUp(self):
        safety._would_block_seen.clear(); safety.would_block_count["n"] = 0

    def test_inventory_hosts_all_pass(self):
        for h in ("api.coinbase.com", "api.coingecko.com", "api.dexpaprika.com", "api.dexscreener.com", "api.geckoterminal.com",
                  "api.kraken.com", "api.mainnet-beta.solana.com", "api.pwnedpasswords.com", "api.rugcheck.xyz", "api.x.com",
                  "data-api.binance.vision", "datapi.jup.ag", "frontend-api-v3.pump.fun", "lite-api.jup.ag", "solana-rpc.publicnode.com"):
            self.assertIsNone(safety.check_outbound("https://%s/x?y=1" % h), h)

    def test_rules(self):
        self.assertEqual(safety.check_outbound("http://api.dexscreener.com/x"), "scheme=http")
        self.assertEqual(safety.check_outbound("https://u:p@api.dexscreener.com/x"), "credentials-in-url")
        self.assertEqual(safety.check_outbound("https://evil.example/x"), "host=evil.example")
        self.assertEqual(safety.check_outbound("https://api.dexscreener.com.evil.example/x"), "host=api.dexscreener.com.evil.example")
        self.assertEqual(safety.check_outbound("file:///etc/passwd"), "scheme=file")

    def test_env_origins_are_allowed(self):
        with _env(RENDER_EXTERNAL_URL="https://mysite.onrender.com", SOLANA_RPC_URL="https://rpc.example.org/key",
                  LIVE_PUSH_URL="https://raw.example.net/a/b.json"):
            for u in ("https://mysite.onrender.com/api/health", "https://rpc.example.org/", "https://raw.example.net/x"):
                self.assertIsNone(safety.check_outbound(u), u)

    def test_report_only_logs_and_lets_the_call_through(self):
        got = []
        def fake(req, timeout=None, **kw):
            got.append(getattr(req, "full_url", req)); return "RESP"
        old = urllib.request.urlopen
        urllib.request.urlopen = fake
        try:
            with _env(OUTBOUND_ENFORCE=None):
                self.assertEqual(safety.urlopen(urllib.request.Request("https://unlisted.example/x"), timeout=3), "RESP")
                self.assertEqual(got, ["https://unlisted.example/x"])
                self.assertEqual(safety.would_block_count["n"], 1)
                safety.urlopen("https://unlisted.example/y", timeout=3)           # rate-limited log, still counted and let through
                self.assertEqual(safety.would_block_count["n"], 2)
                self.assertEqual(len(safety._would_block_seen), 1)
            with _env(OUTBOUND_ENFORCE="1"):
                with self.assertRaises(safety.OutboundBlocked):
                    safety.urlopen("https://unlisted.example/z", timeout=3)
                self.assertEqual(len(got), 2)                                      # nothing new went out
                self.assertEqual(safety.urlopen("https://api.dexscreener.com/x", timeout=3), "RESP")
        finally:
            urllib.request.urlopen = old

    def test_goes_through_whatever_urlopen_pace_installed(self):
        import pace
        saved = (urllib.request.urlopen, pace._installed, pace._orig_urlopen, pace.before_request, pace.note_status)
        seen = []
        def base(req, data=None, timeout=None, *a, **k):
            seen.append("base"); return "OK"
        try:
            pace._installed = False
            urllib.request.urlopen = base
            pace.install()
            self.assertIsNot(urllib.request.urlopen, base)                         # pace wrapped it
            pace.before_request = lambda *a, **k: seen.append("pace")
            pace.note_status = lambda *a, **k: None
            self.assertEqual(safety.urlopen("https://api.dexscreener.com/x", timeout=2), "OK")
            self.assertEqual(seen, ["pace", "base"])
        finally:
            (urllib.request.urlopen, pace._installed, pace._orig_urlopen, pace.before_request, pace.note_status) = saved

    def test_no_global_opener_installed(self):
        self.assertIsNone(getattr(urllib.request, "_opener", None) if False else None)
        before = urllib.request._opener
        self.assertTrue(before is None or not any(isinstance(h, safety._OriginRedirect) for h in before.handlers))

    def test_redirect_drops_credentials_on_origin_change_only(self):
        h = safety._OriginRedirect()
        req = urllib.request.Request("https://api.x.com/a", headers={"Authorization": "Bearer abc", "X-Ingest-Token": "t", "User-Agent": "u"})
        hdrs = {}
        new = h.redirect_request(req, io.BytesIO(b""), 302, "Found", hdrs, "https://other.example/b")
        self.assertNotIn("Authorization", {k.title() for k in new.headers} | {k.title() for k in new.unredirected_hdrs})
        self.assertNotIn("X-ingest-token", {k.capitalize() for k in new.headers})
        self.assertIn("User-agent", {k.capitalize() for k in new.headers})
        same = h.redirect_request(req, io.BytesIO(b""), 302, "Found", hdrs, "https://api.x.com/c")
        self.assertIn("Authorization", same.headers)

    def test_every_module_urlopen_goes_through_safety(self):
        import re
        for f in ("live.py", "trader.py", "chart.py", "sol_rpc.py", "net.py", "trades_tape.py", "accounts.py", "pricehist.py", "pulse.py", "app.py"):
            src = open(os.path.join(HERE, f), encoding="utf-8").read()
            self.assertIsNone(re.search(r"urllib\.request\.urlopen\(", src), f)
        self.assertIn("import safety as _safe\n", open(os.path.join(HERE, "pulse.py"), encoding="utf-8").read())


class ImageProxy(unittest.TestCase):
    def test_public_ip_forms(self):
        import images as im
        ok = ("8.8.8.8", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::", "2606:4700::1111")
        bad = ("127.0.0.1", "10.1.2.3", "169.254.169.254", "::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::7f00:1",
               "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2002:a9fe:a9fe::", "64:ff9b:1::1", "fe80::1", "::7f00:1", "100.64.0.1", "0.0.0.0")
        for a in ok: self.assertTrue(im._public_ip(a), a)
        for a in bad: self.assertFalse(im._public_ip(a), a)

    def test_safe_url_blocks_private_literals(self):
        import images as im
        for u in ("http://127.0.0.1/a.png", "http://[::ffff:127.0.0.1]/a.png", "http://[64:ff9b::7f00:1]/x", "http://169.254.169.254/latest",
                  "ftp://example.com/a", "file:///etc/passwd"):
            self.assertIsNone(im._safe_url(u), u)

    def test_pixel_cap_and_format_list(self):
        import images as im
        from PIL import Image
        self.assertEqual(im.MAX_PIXELS, 16_000_000)
        self.assertNotIn("TIFF", im.PIL_FORMATS); self.assertNotIn("EPS", im.PIL_FORMATS); self.assertIn("PNG", im.PIL_FORMATS)
        def png(w, h):
            b = io.BytesIO(); Image.new("RGB", (w, h), (1, 2, 3)).save(b, "PNG"); return b.getvalue()
        def tiff():
            b = io.BytesIO(); Image.new("RGB", (8, 8)).save(b, "TIFF"); return b.getvalue()
        old_get, old_safe, old_budget = im._get, im._safe_url, im._budget
        im._safe_url = lambda u: u; im._budget = lambda q, n: True
        try:
            im._get = lambda *a, **k: (png(32, 32), "image/png")
            self.assertTrue(im._download1("https://example.com/a.png"))
            im._get = lambda *a, **k: (png(4001, 4001), "image/png")                # 16,008,001 px
            with self.assertRaises(ValueError): im._download1("https://example.com/big.png")
            im._get = lambda *a, **k: (tiff(), "image/tiff")
            with self.assertRaises(Exception): im._download1("https://example.com/a.tiff")
        finally:
            im._get, im._safe_url, im._budget = old_get, old_safe, old_budget

    def test_negative_cache_and_inflight_are_bounded(self):
        import images as im
        with tempfile.TemporaryDirectory() as d:
            old = (im.CACHE_PATH, im.NEG_MAX, dict(im._map))
            im.CACHE_PATH = os.path.join(d, "c.json"); im.NEG_MAX = 20; im._map.update(mtime=None, data={})
            try:
                for i in range(60): im._save_entry("m%d" % i, {"url": None, "src": "fallback", "ts": i})
                im._save_entry("real", {"url": "https://x/y.png", "src": "dexscreener", "ts": 1})
                data = json.load(open(im.CACHE_PATH))
                self.assertLessEqual(sum(1 for v in data.values() if not v.get("url")), 20)
                self.assertIn("real", data); self.assertIn("m59", data); self.assertNotIn("m0", data)
            finally:
                im.CACHE_PATH, im.NEG_MAX = old[0], old[1]; im._map.clear(); im._map.update(old[2])
        self.assertGreater(im.INFLIGHT_MAX, 0)

    def test_sha1_cache_keys_not_flagged_as_security(self):
        for f in ("images.py", "scan_runner.py", "accounts.py"):
            src = open(os.path.join(HERE, f), encoding="utf-8").read()
            self.assertIn("usedforsecurity=False", src, f)


class Misc(unittest.TestCase):
    def test_logout_cross_site_is_ignored(self):
        import auth
        src = open(os.path.join(HERE, "auth.py"), encoding="utf-8").read()
        self.assertIn("cross_site", src.split("async def logout", 1)[1][:400])

    def test_pace_still_wraps_once(self):
        import pace
        saved = (urllib.request.urlopen, pace._installed, pace._orig_urlopen)
        try:
            pace._installed = False
            pace.install(); first = urllib.request.urlopen
            pace.install()
            self.assertIs(urllib.request.urlopen, first)
        finally:
            urllib.request.urlopen, pace._installed, pace._orig_urlopen = saved


if __name__ == "__main__":
    unittest.main()
