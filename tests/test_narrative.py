"""Live Coin Narrative & Tweet Attribution engine (narrative.py, /api/narrative*, static/narrative.js). Offline: X API mocked.

Run from the repo root:  python -m pytest -q tests/test_narrative.py
"""
import io, json, os, shutil, subprocess, sys, tempfile, time, unittest, urllib.error
from datetime import datetime, timezone
from unittest import mock

_tmp = tempfile.mkdtemp()
for k, v in (("BUNDLE_CACHE", "b.json"), ("CONF_CACHE", "c.json"), ("OHLCV_CACHE", "o.json"), ("PRICEHIST_CACHE", "p.json"),
             ("CACHE_SEED", "seed.json"), ("TAPE_CACHE", "tape.json")):
    os.environ.setdefault(k, os.path.join(_tmp, v))
os.environ.setdefault("LIVE_DIR", os.path.join(_tmp, "live"))
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path: sys.path.insert(0, HERE)

import narrative as N
import story as st_

MINT = "7Tfr8yt5i8FhqfSSzdrQx1edjZSWiU5atyVavaUCpump"
MINT2 = "2kUdof9BPpJPnYcFuCTp7HYBcBAGV7ZvqxAbLyE7pump"
TOKEN = "AAAA-secret-bearer-token-never-leak-1234567890"


def sf(ms):
    """Build a snowflake id for an epoch-ms timestamp."""
    return str((int(ms) - N.SNOWFLAKE_EPOCH_MS) << 22)


def iso(sec):
    return datetime.fromtimestamp(sec, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def reset_engine():
    N.E.__init__()


class Env:
    def __init__(self, **kw): self.kw = kw
    def __enter__(self):
        self.old = {k: os.environ.get(k) for k in self.kw}
        for k, v in self.kw.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v
    def __exit__(self, *a):
        for k, v in self.old.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v


class Snowflake(unittest.TestCase):
    def test_known_id(self):
        # 1588758437345787904 is an X post id from 2022-11-05 (decoded value checked by hand: 1667597961226 ms)
        self.assertEqual(N.snowflake_ms("1588758437345787904"), (1588758437345787904 >> 22) + 1288834974657)
        self.assertEqual(datetime.fromtimestamp(N.snowflake_ms("1588758437345787904") / 1000, timezone.utc).year, 2022)

    def test_round_trip_and_junk(self):
        now = int(time.time() * 1000) - 5000
        self.assertEqual(N.snowflake_ms(sf(now)), now)
        for bad in (None, "", "abc", "-5", "12345", str(1 << 70)):
            self.assertIsNone(N.snowflake_ms(bad), bad)

    def test_status_link_parse(self):
        ms = int(time.time() * 1000) - 60000
        tid = sf(ms)
        for u in (f"https://x.com/DevGuy_1/status/{tid}?a=b&s=20", f"https://twitter.com/DevGuy_1/status/{tid}", f"https://www.x.com/DevGuy_1/status/{tid}/photo/1"):
            p = N.parse_x_link(u)
            self.assertEqual(p["kind"], "status"); self.assertEqual(p["handle"], "DevGuy_1"); self.assertEqual(p["id"], tid)
            self.assertEqual(p["created_ms"], ms); self.assertEqual(p["url"], f"https://x.com/DevGuy_1/status/{tid}")
        p = N.parse_x_link(f"https://x.com/i/status/{tid}")
        self.assertIsNone(p["handle"]); self.assertEqual(p["created_ms"], ms)
        p = N.parse_x_link(f"https://x.com/i/web/status/{tid}")
        self.assertEqual(p["id"], tid)

    def test_profile_and_rejects(self):
        self.assertEqual(N.parse_x_link("https://x.com/somecoin")["kind"], "profile")
        for u in ("https://x.com/i/communities/123", "https://x.com/search?q=x", "javascript:alert(1)", "https://evil.com/a/status/1",
                  "http://x.com/a/status/1588758437345787904", "https://x.com/<script>/status/1", None, 5):
            self.assertIsNone(N.parse_x_link(u), u)


class Metrics(unittest.TestCase):
    def test_exact_numbers_and_missing_stay_none(self):
        now = 1_800_000_000
        row = {"pc5": 12.5, "pc1": 80, "pc24": None, "mc": 86000, "lq": 20000, "b1": 1262, "s1": 539, "v1": 120000,
               "h": 1203, "t10": 31.5, "dv": 4.2, "cv": 88, "cr": now - 7200, "d": "pumpfun"}
        m = N.metrics(row, now=now)
        self.assertEqual(m["net1"], 723); self.assertEqual(m["buy_share1"], round(1262 / 1801 * 100, 1))
        self.assertEqual(m["liq_mc"], round(20000 / 86000 * 100, 2)); self.assertEqual(m["age_s"], 7200)
        for k in ("pc24", "v5", "v24", "b5", "s5", "net5", "net24", "b24", "migrated_at", "migrated_age_s", "bundle", "sniper_pct"):
            self.assertIsNone(m[k], k)
        self.assertFalse(m["migrated"])

    def test_fallbacks_scan_and_tokenpage(self):
        scan = {"pc1": 5, "mcap": 1000, "liq": 0, "m5": [3, 1], "h1": [10, 20], "rugcheck": {"holders": 50, "top10": 22}}
        tp = {"market": {"v24": 999, "migrated_at": 1_799_999_000}, "security": {"dev": {"balance_pct": 1.5}}}
        m = N.metrics({}, scan, tp, now=1_800_000_000)
        self.assertEqual((m["b5"], m["s5"], m["net5"], m["net1"]), (3, 1, 2, -10))
        self.assertEqual((m["holders"], m["top10"], m["dev"], m["v24"]), (50, 22, 1.5, 999))
        self.assertIsNone(m["liq_mc"])                          # zero liquidity: ratio not printed as 0
        self.assertTrue(m["migrated"]); self.assertEqual(m["migrated_age_s"], 1000)

    def test_down_wording_has_one_sign(self):
        c = N.build_card({"mint": MINT, "symbol": "X", "name": "X"}, row={"pc5": -87, "pc1": -90}, now=1_800_000_000)
        self.assertTrue(c["short"].startswith("Down 87% in 5m"), c["short"])

    def test_bad_values_are_none(self):
        m = N.metrics({"pc1": "nan", "mc": float("inf"), "b1": True, "s1": "x"})
        self.assertIsNone(m["pc1"]); self.assertIsNone(m["mc"]); self.assertIsNone(m["net1"])

    def test_card_prints_dash_free_text_without_inventing(self):
        c = N.build_card({"mint": MINT, "symbol": "MOG", "name": "Mog"}, row={}, now=1_800_000_000)
        self.assertEqual(c["metrics"]["pc1"], None)
        self.assertIn("No price change data yet", c["why"])
        self.assertIn("No X catalyst found", c["why"])
        self.assertFalse(c["catalyst"]); self.assertEqual(c["who"], [])


class Spike(unittest.TestCase):
    def test_detects_trough_before_run(self):
        now = 1_800_000_000
        pts = [[now - 3600 + i * 60, 1.0] for i in range(30)]                      # flat
        pts += [[now - 1800 + i * 60, 1.0 + 0.1 * i] for i in range(1, 21)]         # ramps from t = now-1740
        pts += [[now - 600 + i * 60, 2.5] for i in range(1, 10)]
        s = N.detect_spike(pts, now)
        self.assertEqual(s["t"], now - 1860); self.assertFalse(s["approx"])      # last flat snapshot before the climb
        self.assertAlmostEqual(s["rise_pct"], 200.0, delta=0.5)

    def test_no_rise_no_spike(self):
        now = 1_800_000_000
        self.assertIsNone(N.detect_spike([[now - i * 60, 1.0 + (i % 2) * 0.01] for i in range(50)][::-1], now))
        self.assertIsNone(N.detect_spike([[now, 1.0]], now))
        self.assertIsNone(N.detect_spike([], now))

    def test_approx_windows(self):
        self.assertEqual(N.approx_spike({"pc5": 20, "pc1": 5}, 1000)["t"], 700)
        self.assertEqual(N.approx_spike({"pc5": 1, "pc1": 40}, 10000)["t"], 6400)
        self.assertIsNone(N.approx_spike({"pc5": 1, "pc1": 3}, 10000))

    def test_roles(self):
        sp = {"t": 10_000, "approx": False}
        self.assertEqual(N.role_for((10_000 - 1200) * 1000, sp), "catalyst")
        self.assertEqual(N.role_for((10_000 - 4000) * 1000, sp), "context")
        self.assertEqual(N.role_for((10_000 + 600) * 1000, sp), "reaction")
        self.assertEqual(N.role_for((10_000 + 600) * 1000, sp, "Dev", "dev"), "creator")
        self.assertEqual(N.role_for(None, sp, launch_id="5", tweet_id="5"), "creator")
        ap = {"t": 10_000, "approx": True}
        self.assertEqual(N.role_for(9_000 * 1000, ap), "catalyst")
        self.assertEqual(N.role_for(10_100 * 1000, ap), "during")
        self.assertEqual(N.role_for(None, sp), "context")
        self.assertEqual(N.role_for(9_500 * 1000, None, created_s=10_000), "catalyst")
        self.assertEqual(N.role_for(12_000 * 1000, None, created_s=10_000), "reaction")


def _api_resp(posts):
    users, data = [], []
    for i, (h, followers, text, sec, verified) in enumerate(posts):
        uid = str(100 + i)
        users.append({"id": uid, "username": h, "name": h.title(), "verified": verified, "verified_type": "blue" if verified else "none",
                      "public_metrics": {"followers_count": followers}})
        data.append({"id": sf(sec * 1000), "author_id": uid, "text": text, "created_at": iso(sec),
                     "public_metrics": {"like_count": 10 * (i + 1), "retweet_count": i, "reply_count": 0, "quote_count": 0, "impression_count": 1000}})
    return {"data": data, "includes": {"users": users}, "meta": {"result_count": len(data)}}


class FakeResp(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): return False


class XApi(unittest.TestCase):
    def setUp(self):
        reset_engine()
        self.now = time.time()

    def _coin(self): return {"mint": MINT, "symbol": "MOGGY", "name": "Moggy Cat"}

    def test_query_rules(self):
        self.assertIn(f'"{MINT}"', N.x_query(self._coin()))
        self.assertIn("$MOGGY solana", N.x_query(self._coin()))
        self.assertNotIn("$", N.x_query({"mint": MINT, "symbol": "SOL"}))        # majors: mint only
        self.assertNotIn("$", N.x_query({"mint": MINT, "symbol": "up"}))         # short lowercase: mint only
        self.assertFalse(N.symbol_ok('A"B'))

    def test_parse_filter_and_request(self):
        t0 = int(self.now) - 1800
        resp = _api_resp([("realkol", 240000, f"$MOGGY is the cat coin of the cycle, CA {MINT}", t0, True),
                          ("CipherEdgeCalls", 900, "$MOGGY 100x gem alert, early entries, join our tg", t0 + 300, False),
                          ("lister", 50, "$MOGGY $AAA $BBB $CCC watchlist", t0 + 120, False),
                          ("unrelated", 10, "gm solana frens", t0 + 180, False)])
        seen = {}
        def fake_open(req, timeout=None, *a, **k):
            seen["url"] = req.full_url; seen["auth"] = req.get_header("Authorization")
            return FakeResp(json.dumps(resp).encode())
        with Env(X_BEARER_TOKEN=TOKEN), mock.patch.object(N._safe, "urlopen", fake_open):
            posts = N.x_search(self._coin(), self.now)
        self.assertTrue(seen["url"].startswith("https://api.x.com/2/tweets/search/recent?"))
        self.assertIn("verified_type", seen["url"]); self.assertIn("note_tweet", seen["url"]); self.assertIn("expansions=author_id", seen["url"])
        self.assertEqual(seen["auth"], "Bearer " + TOKEN)
        self.assertEqual({p["handle"] for p in posts}, {"realkol", "CipherEdgeCalls", "lister"})   # unrelated dropped (no match)
        kol = next(p for p in posts if p["handle"] == "realkol")
        self.assertEqual(kol["followers"], 240000); self.assertTrue(kol["verified"]); self.assertEqual(kol["created_ms"], t0 * 1000)
        self.assertEqual(kol["url"], f"https://x.com/realkol/status/{kol['id']}")
        card = N.build_card(self._coin(), row={"pc1": 60, "mc": 50000}, x_posts=posts, now=self.now,
                            pts=[[t0 - 3600 + i * 60, 1.0] for i in range(61)] + [[t0 + 60 * i, 1.0 + 0.2 * i] for i in range(1, 25)])
        who = {w["handle"]: w for w in card["who"]}
        self.assertNotIn("lister", who)                                       # multi-coin list post: not about this coin
        self.assertTrue(who["CipherEdgeCalls"]["shill"]); self.assertFalse(who["realkol"]["shill"])
        self.assertEqual(who["realkol"]["role"], "catalyst"); self.assertEqual(who["CipherEdgeCalls"]["role"], "reaction")
        self.assertEqual(card["who"][0]["handle"], "realkol")
        self.assertIn("Likely catalyst: @realkol (240K followers)", card["why"])
        self.assertTrue(card["catalyst"]); self.assertIn("catalyst @realkol", card["short"])
        self.assertEqual(card["n_shill"], 1)

    def test_budget_cap(self):
        with Env(X_BEARER_TOKEN=TOKEN, NARRATIVE_X_BUDGET_PER_H="3"), \
             mock.patch.object(N._safe, "urlopen", lambda *a, **k: FakeResp(b'{"data":[]}')):
            for _ in range(3): N.x_search(self._coin(), self.now)
            self.assertEqual(N.budget_remaining(self.now), 0)
            with self.assertRaises(N.XError): N.x_search(self._coin(), self.now)
            self.assertEqual(N.budget_remaining(self.now + 3601), 3)          # rolling hour

    def test_429_backoff_exponential_and_reset_header(self):
        calls = {"n": 0}
        def r429(req, timeout=None, *a, **k):
            calls["n"] += 1
            raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {"x-rate-limit-reset": "0"}, None)
        with Env(X_BEARER_TOKEN=TOKEN), mock.patch.object(N._safe, "urlopen", r429):
            with self.assertRaises(N.XError): N.x_search(self._coin(), self.now)
            self.assertAlmostEqual(N.E.backoff_until - self.now, 60, delta=1)
            with self.assertRaises(N.XError): N.x_search(self._coin(), self.now + 10)    # still backing off: no request
            self.assertEqual(calls["n"], 1)
            with self.assertRaises(N.XError): N.x_search(self._coin(), self.now + 61)
            self.assertAlmostEqual(N.E.backoff_until - (self.now + 61), 120, delta=1)
            N.E.backoff_until = 0
            def r429b(req, timeout=None, *a, **k):
                raise urllib.error.HTTPError(req.full_url, 429, "x", {"x-rate-limit-reset": str(int(self.now + 700))}, None)
            with mock.patch.object(N._safe, "urlopen", r429b):
                with self.assertRaises(N.XError): N.x_search(self._coin(), self.now)
            self.assertAlmostEqual(N.E.backoff_until, self.now + 700, delta=1)
            self.assertEqual(N.E.stats["x_429"], 3)

    def test_auth_error_backs_off_and_never_leaks_token(self):
        def r401(req, timeout=None, *a, **k):
            raise urllib.error.HTTPError(req.full_url, 401, "Unauthorized " + TOKEN, {}, None)
        with Env(X_BEARER_TOKEN=TOKEN), mock.patch.object(N._safe, "urlopen", r401):
            self.assertFalse(N.enrich_x(MINT, self.now))
            st = N.status()
        self.assertGreaterEqual(N.E.backoff_until - self.now, 1700)
        self.assertNotIn(TOKEN, json.dumps(st)); self.assertTrue(st["x_api"])
        self.assertIn("401", st["last_x_error"])

    def test_no_token_no_call(self):
        with Env(X_BEARER_TOKEN=None), mock.patch.object(N._safe, "urlopen", side_effect=AssertionError("network")):
            self.assertIsNone(N.step(self.now))
            with self.assertRaises(N.XError): N.x_search(self._coin(), self.now)


class Attribution(unittest.TestCase):
    def setUp(self): reset_engine()

    def test_launch_link_is_creator_and_stored_posts_match(self):
        now = time.time()
        lt = int((now - 5400) * 1000)
        row = {"s": "MOGGY", "n": "Moggy Cat", "pc1": 30, "mc": 40000, "tw": f"https://x.com/MogDev/status/{sf(lt)}", "cr": now - 5000}
        stored = [{"id": sf((now - 600) * 1000), "handle": "fan1", "text": "Moggy Cat is pumping hard, $MOGGY", "t": iso(now - 600),
                   "followers": 1200, "eng": 4, "metrics": {"likes": 3}},
                  {"id": sf((now - 900) * 1000), "handle": "MogDev", "text": "$MOGGY community takeover tonight", "t": iso(now - 900), "followers": 300, "eng": 1}]
        c = N.build_card({"mint": MINT, "symbol": "MOGGY", "name": "Moggy Cat"}, row=row, stored_posts=stored, now=now)
        roles = {(w["handle"], w["src"]): w["role"] for w in c["who"]}
        self.assertEqual(roles[("MogDev", "launch")], "creator")
        self.assertEqual(roles[("MogDev", "stored")], "creator")              # project account
        self.assertEqual(roles[("fan1", "stored")], "during")                 # inside the approximate 1h window
        lw = next(w for w in c["who"] if w["src"] == "launch")
        self.assertEqual(lw["created_ms"], lt); self.assertTrue(lw["time_myt"].endswith("MYT"))
        self.assertIn("launched off @MogDev", c["short"]); self.assertIn("launched off @MogDev's post", c["why"])
        p = N.pill(c)
        self.assertEqual((p["h"], p["r"]), ("MogDev", "creator"))

    def test_reactions_only(self):
        now = 1_800_000_000
        pts = [[now - 3600 + i * 60, 1.0] for i in range(40)] + [[now - 1200 + i * 60, 1.0 + 0.1 * i] for i in range(1, 20)]
        stored = [{"id": sf((now - 300) * 1000), "handle": "late", "text": f"wow {MINT} ripping", "t": iso(now - 300), "followers": 99000}]
        with mock.patch.object(time, "time", return_value=now + 10):
            c = N.build_card({"mint": MINT, "symbol": "zz", "name": "zz"}, row={"pc1": 90, "mc": 1e5}, pts=pts, stored_posts=stored, now=now)
        self.assertEqual(c["who"][0]["role"], "reaction")
        self.assertIn("No X catalyst found before the move", c["why"]); self.assertFalse(c["catalyst"])

    def test_story_highlights_keep_metadata(self):
        posts = [{"id": "123", "handle": "alice", "text": "Moggy Cat is the best meme this week honestly, buying more", "eng": 5,
                  "t": "2026-12-11T10:00:00.000Z", "url": "https://x.com/alice/status/123", "followers": 4200, "verified": True}]
        h = st_.highlights(posts, [], c={"symbol": "MOGGY", "name": "Moggy Cat"}, n=1)
        self.assertEqual(h[0]["id"], "123"); self.assertEqual(h[0]["created_at"], "2026-12-11T10:00:00.000Z")
        self.assertEqual(h[0]["followers"], 4200); self.assertTrue(h[0]["verified"]); self.assertEqual(h[0]["handle"], "alice")

    def test_story_load_x_keeps_verified_and_metrics(self):
        d = tempfile.mkdtemp()
        p = os.path.join(d, "x_feed.json")
        json.dump({"posts": [{"id": "9", "handle": "bob", "author": "Bob", "verified": True, "text": "t", "created_at": "2026-12-11T00:00:00Z",
                              "followers": 5, "metrics": {"likes": 2}}]}, open(p, "w"))
        st_._state["sig"] = None
        posts, _ = st_.load_x(p, ())
        self.assertTrue(posts[0]["verified"]); self.assertEqual(posts[0]["metrics"]["likes"], 2); self.assertEqual(posts[0]["name"], "Bob")
        st_._state["sig"] = None


class TiersAndWorker(unittest.TestCase):
    def setUp(self): reset_engine()

    def test_tiers(self):
        now = 1_800_000_000
        rows = {f"M{i}": {"pc5": i, "pc1": -i, "v1": 0} for i in range(30)}
        rows["NEWMIG"] = {"mg": now - 600}; rows["OLDMIG"] = {"mg": now - 7200}
        t1, t2 = N.tiers(rows, now, opened={"OPEN": now - 10, "STALE": now - 5000})
        self.assertEqual(t1[0], "OPEN"); self.assertNotIn("STALE", t1)
        self.assertIn("M29", t1); self.assertIn("NEWMIG", t1); self.assertNotIn("OLDMIG", t1); self.assertIn("OLDMIG", t2)
        self.assertNotIn("M0", t1)

    def test_step_prefers_opened_and_respects_reserve(self):
        import pulse
        now = time.time()
        searched = []
        with pulse._lock:
            saved = dict(pulse.U); pulse.U.clear()
            pulse.U[MINT] = {"m": MINT, "s": "MOGGY"}; pulse.U[MINT2] = {"m": MINT2, "s": "FSAAA"}   # no movers: MINT is tier 2
        try:
            N.E.opened[MINT2] = now
            with Env(X_BEARER_TOKEN=TOKEN, NARRATIVE_X_BUDGET_PER_H="8"), mock.patch.object(N, "x_search", lambda c, n=None: searched.append(c["mint"]) or []):
                self.assertEqual(N.step(now), MINT2)                          # opened token first
                self.assertIn(MINT2, N.E.cards)
                for _ in range(6): N.E.calls.append(now)                      # 6/8 used: only 2 left, reserve is 2
                N.E.opened.clear()
                pick = N.step(now + 1)
                self.assertNotEqual(pick, MINT)                              # tier 2 cannot eat the tier-1 reserve
        finally:
            with pulse._lock: pulse.U.clear(); pulse.U.update(saved)

    def test_get_card_never_touches_network(self):
        with Env(X_BEARER_TOKEN=TOKEN), mock.patch.object(N._safe, "urlopen", side_effect=AssertionError("network on request path")):
            c = N.get_card(MINT)
        self.assertEqual(c["mint"], MINT); self.assertTrue(c["x_pending"]); self.assertIn(MINT, N.E.opened)

    def test_persistence_file_and_db(self):
        import accounts
        d = tempfile.mkdtemp()
        with Env(NARRATIVE_CACHE=os.path.join(d, "narrative.json")):
            N.compute(MINT)
            N.E.xp[MINT] = {"t": int(time.time() * 1000), "posts": [], "error": None}
            db = accounts.DB("", os.path.join(d, "n.db")); N.init_table(db); N.E.db = db
            self.assertEqual(N.flush(), 1)
            self.assertEqual(db.run("SELECT COUNT(*) FROM narrative_cards", fetch="one")[0], 1)
            N.compute(MINT); N.flush()                                        # upsert, no duplicate
            self.assertEqual(db.run("SELECT COUNT(*) FROM narrative_cards", fetch="one")[0], 1)
            reset_engine(); N.E.db = None
            self.assertGreaterEqual(N.load(), 1); self.assertIn(MINT, N.E.cards)
            reset_engine(); N.E.db = db
            os.remove(os.path.join(d, "narrative.json"))
            self.assertGreaterEqual(N.load(), 1); self.assertIn(MINT, N.E.xp)
        reset_engine()

    def test_open_db_only_with_database_url(self):
        with Env(DATABASE_URL=None): self.assertIsNone(N._open_db())


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import app as A
        from fastapi.testclient import TestClient
        cls.A, cls.c = A, TestClient(A.app, raise_server_exceptions=False)

    def setUp(self): reset_engine()

    def test_card_endpoint(self):
        import pulse
        with pulse._lock: pulse.U[MINT] = {"m": MINT, "s": "MOGGY", "n": "Moggy", "pc5": 25, "mc": 50000, "b1": 10, "s1": 4}
        try:
            r = self.c.get("/api/narrative/" + MINT)
            self.assertEqual(r.status_code, 200)
            j = r.json()
            self.assertEqual(j["mint"], MINT); self.assertEqual(j["metrics"]["net1"], 6); self.assertIn("why", j); self.assertIn("who", j)
            self.assertIn(MINT, N.E.opened)
        finally:
            with pulse._lock: pulse.U.pop(MINT, None)

    def test_bad_mint_400(self):
        self.assertEqual(self.c.get("/api/narrative/not-a-mint").status_code, 400)
        self.assertEqual(self.c.get("/api/narrative/" + "0" * 40).status_code, 400)

    def test_live_batch(self):
        import pulse
        with pulse._lock: pulse.U[MINT] = {"m": MINT, "s": "MOGGY", "pc1": 40}
        try:
            j = self.c.get(f"/api/narratives/live?mints={MINT},{MINT2},junk,<script>").json()
            self.assertIn(MINT, j["pills"]); self.assertNotIn("junk", j["pills"])
            self.assertTrue(j["pills"][MINT]["s"].startswith("Up +40% in 1h"))
            self.assertNotIn(MINT2, j["pills"])                               # unknown coin: no fabricated card
            many = ",".join([MINT] * 300)
            self.assertEqual(self.c.get("/api/narratives/live?mints=" + many).status_code, 200)
        finally:
            with pulse._lock: pulse.U.pop(MINT, None)

    def test_status_never_leaks_token(self):
        with Env(X_BEARER_TOKEN=TOKEN):
            N.E.stats["last_x_error"] = "boom " + TOKEN
            r = self.c.get("/api/narrative/status")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn(TOKEN, r.text); self.assertNotIn("secret-bearer", r.text)
        j = r.json()
        self.assertTrue(j["x_api"]); self.assertEqual(j["budget_per_h"], 120); self.assertIn("queue", j)
        with Env(X_BEARER_TOKEN=None):
            self.assertFalse(self.c.get("/api/narrative/status").json()["x_api"])

    def test_status_route_not_shadowed(self):
        self.assertNotEqual(self.c.get("/api/narrative/status").status_code, 400)

    def test_allowlist_has_x_api(self):
        import safety
        self.assertIn("api.x.com", safety.OUTBOUND_HOSTS)
        self.assertIn("api.x.com", safety.allowed_hosts())

    def test_index_loads_narrative_assets(self):
        html = open(os.path.join(HERE, "static", "index.html")).read()
        self.assertIn("/static/narrative.js", html); self.assertIn("/static/narrative.css", html)
        self.assertLess(html.index("/static/narrative.js"), html.index("/static/app.js"))
        self.assertLess(html.index("/static/narrative.js"), html.index("/static/trader.js"))


NODE = shutil.which("node")
HARNESS = r"""
require(process.argv[1]);
const X = globalThis.XSN, evil = '<img src=x onerror=alert(1)>"\'`<script>alert(2)</script>';
const card = {mint:'M', t:Date.now(), catalyst:true, short:evil, why:evil, sentences:[evil], n_matched:2, n_shill:1, x:{live:false},
  metrics:{pc5:1,pc1:null,pc24:-3,mc:5e4,b1:1,s1:2,net1:-1,holders:5,dev:null,top10:null,migrated:false,bonding:50},
  who:[{handle:'<b>x</b>', name:evil, followers:5, verified:true, role:'catalyst"><script>', shill:true, created_ms:Date.now(), time_myt:evil,
        excerpt:evil, url:'javascript:alert(1)', metrics:{likes:1}},
       {handle:'good_1', name:'Good', followers:240000, role:'catalyst', url:'https://x.com/good_1/status/1"onmouseover="alert(3)', excerpt:'ok', metrics:{}},
       {handle:'good_2', role:'reaction', url:'https://evil.example/x.com/status/1', metrics:{}}]};
const out = [X.cardHTML(card), X.pillHTML({s:evil, h:'<u>', f:1, r:'catalyst', ta:Date.now()}), X.pillHTML({s:'ok', h:'real_h', r:'creator"x', f:null})].join('\n');
process.stdout.write(JSON.stringify({out, dash: X.cardHTML(card).includes('—')}));
"""


@unittest.skipUnless(NODE, "node not installed")
class FrontendXss(unittest.TestCase):
    def test_untrusted_text_is_escaped(self):
        js = os.path.join(HERE, "static", "narrative.js")
        r = subprocess.run([NODE, "-e", HARNESS, js], capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        j = json.loads(r.stdout); out = j["out"]
        # escaped text like "&lt;img src=x onerror=…&gt;" is inert; no live tag, attribute break-out or bad link may survive
        for bad in ("<script", "<img", "javascript:", "<b>x</b>", "<u>", 'onmouseover="', "evil.example", '"\'`'):
            self.assertNotIn(bad, out, bad)
        self.assertIn("&lt;img src=x onerror=alert(1)&gt;", out)
        self.assertIn("@good_1", out); self.assertIn("240K followers", out)
        self.assertIn("@real_h", out)
        self.assertTrue(j["dash"])                                        # missing metrics render as —


if __name__ == "__main__":
    unittest.main()
