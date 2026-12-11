"""axiom-pro chart hardening: race-free viewer path in chart.py (inline single-flight Jupiter, tight timeouts, no waiting
behind the paced background worker), timestamp units, monotonic/merge/countdown/sparse-range helpers in static/chart.js,
and the frontend contracts that keep the live loop alive. Offline: upstream calls are stubbed."""
import json, os, re, subprocess, sys, threading, time, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("LIVE_DIR", "/tmp/xscanner-axiom-test")
os.environ["OHLCV_CACHE"] = "/tmp/xscanner-axiom-test/ohlcv_none.json"
os.environ["CACHE_SEED"] = "/tmp/xscanner-axiom-test/seed_none.json"
import chart as ch
import tokenpage as tp

ROOT = os.path.join(os.path.dirname(__file__), "..")
POOL = "5vV3EtUdnsbL3V6PdcSmrputRZCFvCq4uqyi46kGZC67"
MINT = "FAv1kLypVbePjqwsXJNcnhNFwCastRzJz7GmmKf7pump"


def js(name):
    return open(os.path.join(ROOT, "static", name), encoding="utf-8").read()


class Reset(unittest.TestCase):
    def setUp(self):
        with ch._lock: ch._cache.clear()
        ch._neg.clear(); ch._flight.clear()
        ch._g["jup_cool_until"] = 0.0
        ch._g["loaded"] = True
        self._orig = ch._jup_call
        self._orig_enq = ch._enqueue
        ch._enqueue = lambda key, hi: threading.Event()      # never start the real background worker in tests

    def tearDown(self):
        ch._jup_call = self._orig
        ch._enqueue = self._orig_enq


def fake_candles(n=20, t0=1797000000, step=60):
    return [{"t": t0 + i * step, "o": 1.0 + i * .01, "h": 1.02 + i * .01, "l": .99 + i * .01, "c": 1.01 + i * .01, "v": 5} for i in range(n)]


class ViewerPath(Reset):
    def test_inline_jupiter_answers_fast_without_the_worker(self):
        calls = []
        def jc(pool, tf, token, timeout=10):
            calls.append((tf, timeout)); return {"pool": pool, "tf": tf, "candles": fake_candles(), "source": "jupiter", "base": {}, "quote": {}}
        ch._jup_call = jc
        t = time.time(); d = ch.get_ohlcv(POOL, "1m", MINT)
        self.assertLess(time.time() - t, 0.5)
        self.assertEqual(d["source"], "jupiter"); self.assertEqual(d["n_candles"], 20)
        self.assertEqual(calls, [("1m", ch.JUP_INLINE_TIMEOUT)])
        ch.get_ohlcv(POOL, "1m", MINT)                       # fresh cache: no second upstream call
        self.assertEqual(len(calls), 1)

    def test_single_flight_for_concurrent_viewers(self):
        n = {"c": 0}
        def jc(pool, tf, token, timeout=10):
            n["c"] += 1; time.sleep(0.3)
            return {"pool": pool, "tf": tf, "candles": fake_candles(), "source": "jupiter", "base": {}, "quote": {}}
        ch._jup_call = jc
        out = []
        th = [threading.Thread(target=lambda: out.append(ch.get_ohlcv(POOL, "5m", MINT))) for _ in range(8)]
        [x.start() for x in th]; [x.join(5) for x in th]
        self.assertEqual(n["c"], 1)
        self.assertEqual(len(out), 8)
        self.assertTrue(all(o["source"] == "jupiter" for o in out))

    def test_failure_falls_back_fast_and_is_negative_cached(self):
        n = {"c": 0}
        def jc(pool, tf, token, timeout=10):
            n["c"] += 1; raise ch.ChartError(502, "down")
        ch._jup_call = jc
        old = time.time() - 300                            # last-good candles 5 min old (inside SWR)
        with ch._lock: ch._cache[(POOL, "1m", MINT)] = (old, {"pool": POOL, "tf": "1m", "candles": fake_candles(), "source": "jupiter"})
        t = time.time(); d = ch.get_ohlcv(POOL, "1m", MINT)
        self.assertLess(time.time() - t, 0.5)
        self.assertTrue(d["cached"]); self.assertEqual(d["n_candles"], 20)
        ch.get_ohlcv(POOL, "1m", MINT)
        self.assertEqual(n["c"], 1)                        # negative cache: Jupiter not hammered by every refresh

    def test_jupiter_429_cooldown_serves_last_good(self):
        ch._g["jup_cool_until"] = time.time() + 60
        ch._jup_call = lambda *a, **k: self.fail("must not call Jupiter during its cool-down")
        with ch._lock: ch._cache[("jupsub", "15s", MINT)] = (time.time() - 120, {"pool": POOL, "tf": "15s", "candles": fake_candles(step=15), "source": "jupiter"})
        d = ch.get_ohlcv(POOL, "15s", MINT)
        self.assertEqual(d["source"], "jupiter"); self.assertTrue(d.get("stale"))

    def test_subminute_single_flight(self):
        n = {"c": 0}
        def jc(pool, tf, token, timeout=10):
            n["c"] += 1; time.sleep(0.2)
            return {"pool": pool, "tf": tf, "candles": fake_candles(step=15), "source": "jupiter", "base": {}, "quote": {}}
        ch._jup_call = jc
        th = [threading.Thread(target=lambda: ch.get_ohlcv(POOL, "15s", MINT)) for _ in range(6)]
        [x.start() for x in th]; [x.join(5) for x in th]
        self.assertEqual(n["c"], 1)

    def test_jupiter_ttl_is_short_for_live_frames(self):
        self.assertLessEqual(ch.JUP_TTL["1m"], 20)
        self.assertLessEqual(ch.INLINE_WAIT_S, 3)
        self.assertLessEqual(ch.JUP_INLINE_TIMEOUT, 4)


class Hygiene(unittest.TestCase):
    def test_millisecond_timestamps_are_seconds(self):
        cs = ch._norm_candles([[1797000000000, 1, 1, 1, 1, 0], [1797000060, 1, 1, 1, 1, 0]])
        self.assertEqual([c["t"] for c in cs], [1797000000, 1797000060])

    def test_sanitize_is_monotonic_and_unique(self):
        cs = ch.sanitize([{"t": 120, "o": 1, "h": 1, "l": 1, "c": 1}, {"t": 60, "o": 1, "h": 1, "l": 1, "c": 1},
                          {"t": 120, "o": 2, "h": 2, "l": 2, "c": 2}, {"t": 90, "o": "x", "h": 1, "l": 1, "c": 1}])
        ts = [c["t"] for c in cs]
        self.assertEqual(ts, sorted(set(ts)))

    def test_background_job_yields_to_viewers(self):
        src = open(os.path.join(ROOT, "chart.py"), encoding="utf-8").read()
        self.assertIn('if not hi and _q["hi"]:', src)
        self.assertIn("(20 if hi else 60)", src)


class FrontendHelpers(unittest.TestCase):
    def test_pure_helpers(self):
        r = subprocess.run(["node", os.path.join(ROOT, "tests", "chart_logic_harness.js")], capture_output=True, text=True, timeout=20)
        self.assertEqual(r.returncode, 0, r.stderr)
        o = json.loads(r.stdout)
        self.assertEqual(o["mono"], [[60, 1], [120, 3], [240, 4]])
        self.assertEqual([x[0] for x in o["merge"]], [60, 120, 180, 240])
        self.assertEqual(o["merge"][1][1], 2.5)               # forming candle follows the live close
        self.assertEqual(o["merge"][1][3], 50)                # server volume kept
        self.assertEqual(o["mergeOld"], [60, 120])            # a live bar older than the server never rewinds
        self.assertEqual(o["mergeNoServer"], [30, 60])
        self.assertEqual(o["cd"], [20, 60, 4, None, 3599])
        self.assertEqual(o["cdText"], ["00:42", "02:05", "59:59", "1:02:05", ""])
        self.assertEqual(o["sparse"][0], {"from": -72, "to": 8}); self.assertIsNone(o["sparse"][1])

    def test_live_loop_contracts(self):
        s = js("chart.js")
        self.assertNotIn("setInterval(()=>{if(!document.hidden&&CH.mode==='native')load(false)},15000)", s)
        self.assertIn("function scheduleRefresh", s)
        self.assertIn("finally{if(gen===CH.refreshGen", s)
        self.assertIn("fetchJ('/api/tick/'", s)               # tick request has a hard timeout
        self.assertNotRegex(s, r"await fetch\(`/api/ohlcv")   # every ohlcv call goes through fetchJ (timeout + abort)
        self.assertIn("window.addEventListener('online',wake)", s)
        self.assertIn("CH.lastBarsTf===CH.tf", s)              # no stale timeframe bleed
        self.assertIn("px!==last.c", s)                        # no phantom flat bars
        self.assertIn("scaleMargins:{top:0.14", s)
        self.assertIn('id="chCd"', s)
        self.assertNotIn("filler", s.split("function applyLiveTick")[1].split("function paintTokenLive")[0].lower().replace("phantom", ""))

    def test_asset_versions_bumped(self):
        h = open(os.path.join(ROOT, "static", "index.html"), encoding="utf-8").read()
        self.assertIn("chart.js?v=wn1", h); self.assertIn("chartpro.css?v=wn1", h); self.assertIn("trader.js?v=wn1", h)


class TokenFlow(unittest.TestCase):
    def test_bonding_curve_flow_from_jupiter_stats(self):
        m = {"b1": None, "s1": None, "v1": None, "b5": None, "s5": None, "v5": None, "v24": None}
        s1 = {"buyVolume": 33.4, "sellVolume": 5.7, "numBuys": 3, "numSells": 1, "numTraders": 3, "numNetBuyers": 2}
        tp._flow_fallback(m, {}, s1, None)
        self.assertEqual((m["b1"], m["s1"]), (3, 1)); self.assertAlmostEqual(m["v1"], 39.1)
        self.assertAlmostEqual(m["nf1"], 27.7); self.assertEqual(m["flow_src"], "jupiter"); self.assertEqual(m["tr1"], 3)

    def test_dexscreener_numbers_are_not_overwritten(self):
        m = {"b1": 10, "s1": 4, "v1": 1000.0}
        tp._flow_fallback(m, {}, {"numBuys": 3, "numSells": 1, "buyVolume": 1, "sellVolume": 1}, None)
        self.assertEqual((m["b1"], m["s1"], m["v1"]), (10, 4, 1000.0)); self.assertEqual(m["flow_src"], "dexscreener")

    def test_pulse_row_fallback(self):
        m = {"b1": None, "s1": None, "v1": None}
        tp._flow_fallback(m, None, None, {"b1": 7, "s1": 2, "v1": 55.0, "v24": 99.0})
        self.assertEqual((m["b1"], m["s1"], m["v1"], m["v24"]), (7, 2, 55.0, 99.0)); self.assertEqual(m["flow_src"], "pulse")

    def test_mini_bar_and_migrated_label_contracts(self):
        s = js("trader.js")
        self.assertIn("function paintMini()", s)
        self.assertIn("cv.complete?'migrated':cv.progress>=100?'~100%'", s)


if __name__ == "__main__":
    unittest.main()


class Ax2(unittest.TestCase):
    def test_tick_uses_jupiter_last_trade_when_price_api_is_rate_limited(self):
        import trader as tr, net
        orig = net.get_json
        def fake(url, timeout=8, headers=None, fresh_s=1, errors="dict", scope=""):
            if "lite-api.jup.ag/price" in url: raise net.UpstreamError(429, "429")
            if "datapi.jup.ag" in url: return {"candles": [{"time": 100, "close": 2.0}, {"time": 160, "close": 2.5}]}
            if "dexscreener" in url: return []
            return {}
        net.get_json = fake
        try:
            tr._tick_cache.pop(MINT, None); tr._tick_jup.pop(MINT, None)
            q = tr.tick(MINT)
        finally:
            net.get_json = orig
        self.assertTrue(q.get("ok")); self.assertEqual(q.get("px"), 2.5); self.assertEqual(q.get("source"), "jupiter-trade")
        self.assertFalse(q.get("stale")); self.assertEqual(q.get("trade_t"), 160)

    def test_lookup_soft_mode_and_token_last_trade_fallback(self):
        a = open(os.path.join(ROOT, "app.py"), encoding="utf-8").read()
        self.assertIn("def lookup_coin(mint: str, request: Request, soft: int = 0):", a)
        t = open(os.path.join(ROOT, "tokenpage.py"), encoding="utf-8").read()
        self.assertIn("lp, lt = tr._jup_last_trade(mint)", t)
        j = js("trader.js")
        self.assertIn("'?soft=1'", j); self.assertIn("tokStubFromLookup(m,lk)", j)

    def test_single_row_toolbar_and_compact_header(self):
        s = js("chart.js"); c = js("chartpro.css")
        self.assertIn('class="chhead ax"', s); self.assertIn('id="chMore"', s); self.assertIn('id="chMenu"', s)
        self.assertNotIn("' · 15s'}", s)
        self.assertIn(".chartcard .chhead.ax{display:flex!important", c)
        self.assertIn("height:36px!important", c)
        self.assertIn('grid-template-areas:"id mc" "st st" "ln ln"', c)
        self.assertIn("Charts by TradingView", s)


class Wn1(unittest.TestCase):
    def _tick(self, trade_time):
        import trader as tr, net
        orig = net.get_json
        def fake(url, timeout=8, headers=None, fresh_s=1, errors="dict", scope=""):
            if "lite-api.jup.ag/price" in url: raise net.UpstreamError(429, "429")
            if "datapi.jup.ag" in url: return {"candles": [{"time": trade_time, "close": 3.0}]}
            if "dexscreener" in url: raise net.UpstreamError(429, "429")
            return {}
        net.get_json = fake
        try:
            tr._tick_cache.pop(MINT, None); tr._tick_jup.pop(MINT, None)
            return tr.tick(MINT)
        finally:
            net.get_json = orig

    def test_fresh_jupiter_trade_is_not_stale_even_if_dexscreener_429s(self):
        import time
        q = self._tick(int(time.time()) - 2)
        self.assertEqual(q.get("source"), "jupiter-trade"); self.assertFalse(q.get("stale"))

    def test_old_jupiter_trade_with_dexscreener_429_stays_stale(self):
        import time
        q = self._tick(int(time.time()) - 600)
        self.assertEqual(q.get("source"), "jupiter-trade"); self.assertTrue(q.get("stale"))

    def test_trade_fresh_helper(self):
        import trader as tr
        self.assertTrue(tr._trade_fresh(1000, 1003)); self.assertTrue(tr._trade_fresh(1000000, 1003.0 + 999000 - 3))
        self.assertTrue(tr._trade_fresh(1000_000, 1000_005)); self.assertTrue(tr._trade_fresh(1_700_000_000_000, 1_700_000_002))
        self.assertFalse(tr._trade_fresh(1000, 1100)); self.assertFalse(tr._trade_fresh(None, 1000))

    def test_header_keeps_live_quote_and_token_avatar_is_same_origin(self):
        s = js("trader.js")
        self.assertIn("(window.XS_QUOTE||{})[d.mint]", s)
        self.assertIn("if(!d.market||typeof d.market!=='object')d.market={}", s)
        self.assertIn("const u=cls!=='tkimg'&&r.img&&hostOk(r.img)?r.img:imgUrl(r.m,symOf(r));", s)
