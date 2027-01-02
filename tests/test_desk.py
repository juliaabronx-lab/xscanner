"""TrenchDojo (desk/): trading rules, server-side prices, wallets and the order worker. No network."""
import os
import tempfile
import unittest
from unittest import mock

os.environ["DESK_WORKER"] = "0"
os.environ.pop("DATABASE_URL", None)

from fastapi.testclient import TestClient

from desk import app as A
from desk import engine as E
from desk import market as M
from desk import store as S

MINT = "9cmXfuC26anZtH9AUWVzpUxU1UJ7PPogYxftYTepump"
TOK = {"mint": MINT, "symbol": "WISH", "name": "Wish", "icon": "", "supply": 1e9}
T0 = 1_800_000_000


def Q(px, liq=1e9, sol=100.0): return E.Quote(px, sol, liq)


def book(cash=10.0, **s):
    b = E.new_book(E.PRACTICE, T0, cash)
    b["settings"].update({"priority_sol": 0.0, "fee_pct": 0.0, **s})
    return b


class Engine(unittest.TestCase):
    def test_round_trip_without_costs_or_impact(self):
        b = book()
        E.buy(b, TOK, 1, Q(0.001), T0)
        self.assertAlmostEqual(b["positions"][MINT]["qty"], 100_000, delta=1)
        t = E.sell(b, MINT, Q(0.002), T0 + 60, pct=100)
        self.assertAlmostEqual(t["pnl"], 1.0, places=4)
        self.assertAlmostEqual(b["cash"], 11.0, places=4)
        self.assertEqual((b["wins"], b["losses"], b["positions"], b["held_s"]), (1, 0, {}, 60))

    def test_fees_make_a_flat_round_trip_lose(self):
        b = E.new_book(E.PRACTICE, T0)
        E.buy(b, TOK, 1, Q(0.001), T0)
        t = E.sell(b, MINT, Q(0.001), T0, pct=100)
        self.assertAlmostEqual(t["pnl"], -0.0218, delta=0.0005)
        self.assertEqual(b["losses"], 1)
        self.assertAlmostEqual(b["cash"], 10 + b["realized"], places=9)
        self.assertAlmostEqual(-b["realized"], b["fees"], places=5)

    def test_price_impact_follows_the_pool(self):
        b = book(100, max_impact_pct=90)
        t = E.buy(b, TOK, 10, Q(0.001, liq=20_000), T0)      # $1000 into a $10k side
        self.assertAlmostEqual(t["impact_pct"], 10, places=6)
        self.assertAlmostEqual(t["fill"], 0.0011, places=9)
        # selling straight back gives about the same money as went in, never more
        s = E.sell(b, MINT, Q(0.001, liq=20_000), T0, pct=100)
        self.assertLess(s["sol"], 10)

    def test_impact_limit_blocks_and_changes_nothing(self):
        b = book(100)
        with self.assertRaisesRegex(E.Reject, "over your 15% limit"): E.buy(b, TOK, 50, Q(0.001, liq=20_000), T0)
        self.assertEqual((b["cash"], b["positions"]), (100, {}))

    def test_bad_sizes(self):
        b = book()
        for v in (None, "x", float("nan"), float("inf"), -1, 0, 0.001, 11, True):
            with self.assertRaises(E.Reject): E.buy(b, TOK, v, Q(0.001), T0)
        E.buy(b, TOK, 1, Q(0.001), T0)
        for v in (None, 0, -5, 101, "x", float("nan")):
            with self.assertRaises(E.Reject): E.sell(b, MINT, Q(0.001), T0, pct=v)

    def test_limit_buy_reserves_and_fills(self):
        b = book()
        o = E.place(b, TOK, {"side": "buy", "type": "limit", "px": 0.0005, "sol": 4}, Q(0.001), T0)
        self.assertEqual((b["cash"], b["reserved"]), (6, 4))
        self.assertEqual(E.run_orders(b, {MINT: Q(0.0006)}, T0), ([], False))
        done, _ = E.run_orders(b, {MINT: Q(0.0004)}, T0)
        self.assertEqual((len(done), done[0]["kind"], b["reserved"], b["cash"], b["orders"]), (1, "limit", 0, 6, []))
        with self.assertRaises(E.Reject): E.cancel(b, o["id"])

    def test_breakout_buy_and_cancel_refund(self):
        b = book()
        o = E.place(b, TOK, {"side": "buy", "type": "limit", "px": 0.002, "sol": 4}, Q(0.001), T0)
        self.assertEqual(E.run_orders(b, {MINT: Q(0.001)}, T0)[0], [])
        E.cancel(b, o["id"])
        self.assertEqual((b["cash"], b["reserved"]), (10, 0))

    def test_stop_fills_at_the_gapped_price(self):
        b = book()
        E.buy(b, TOK, 1, Q(0.001), T0)
        E.place(b, TOK, {"side": "sell", "type": "sl", "px": 0.0009, "pct": 100}, Q(0.001), T0)
        E.place(b, TOK, {"side": "sell", "type": "tp", "px": 0.002, "pct": 100}, Q(0.001), T0)
        done, _ = E.run_orders(b, {MINT: Q(0.0003)}, T0 + 1)
        self.assertEqual([t["kind"] for t in done], ["sl"])
        self.assertAlmostEqual(done[0]["sol"], 0.3, places=3)
        self.assertEqual(b["orders"], [])                   # the target went with the position

    def test_target_ladder_sells_shares_of_the_original_size(self):
        b = book()
        E.buy(b, TOK, 1, Q(0.001), T0)
        for px, pct in ((0.002, 50), (0.003, 50)): E.place(b, TOK, {"side": "sell", "type": "tp", "px": px, "pct": pct}, Q(0.001), T0)
        E.run_orders(b, {MINT: Q(0.002)}, T0)
        self.assertAlmostEqual(b["positions"][MINT]["qty"], 50_000, delta=1)
        E.run_orders(b, {MINT: Q(0.003)}, T0)
        self.assertEqual((b["positions"], b["wins"]), ({}, 1))
        self.assertAlmostEqual(b["cash"], 9 + 1 + 1.5, places=3)

    def test_trailing_stop_follows_up_only(self):
        b = book()
        E.buy(b, TOK, 1, Q(0.001), T0)
        E.place(b, TOK, {"side": "sell", "type": "trail", "trail_pct": 20, "pct": 100}, Q(0.001), T0)
        E.run_orders(b, {MINT: Q(0.002)}, T0)
        self.assertAlmostEqual(b["orders"][0]["px"], 0.0016)
        E.run_orders(b, {MINT: Q(0.0017)}, T0)
        self.assertAlmostEqual(b["orders"][0]["px"], 0.0016)
        done, _ = E.run_orders(b, {MINT: Q(0.0016)}, T0)
        self.assertEqual(done[0]["kind"], "trail")

    def test_auto_exits_track_the_average(self):
        b = book(auto_tp_pct=100.0, auto_sl_pct=20.0)
        E.buy(b, TOK, 1, Q(0.001), T0)
        E.buy(b, TOK, 1, Q(0.002), T0)
        avg = b["positions"][MINT]["avg"]
        self.assertAlmostEqual(avg, 2 * 100 / 150_000, places=8)
        self.assertEqual(sorted(o["type"] for o in b["orders"]), ["sl", "tp"])
        self.assertAlmostEqual(next(o for o in b["orders"] if o["type"] == "sl")["px"], avg * 0.8, places=9)

    def test_target_sides_are_checked(self):
        b = book()
        with self.assertRaises(E.Reject): E.place(b, TOK, {"side": "sell", "type": "tp", "px": 1, "pct": 100}, Q(0.001), T0)
        E.buy(b, TOK, 1, Q(0.001), T0)
        for req in ({"type": "tp", "px": 0.0005}, {"type": "sl", "px": 0.002}, {"type": "trail", "trail_pct": 0}, {"type": "limit", "px": 1}):
            with self.assertRaises(E.Reject): E.place(b, TOK, {"side": "sell", "pct": 100, **req}, Q(0.001), T0)

    def test_hard_mode(self):
        b = E.new_book(E.HARD, T0)
        self.assertEqual(b["cash"], 0)
        E.claim(b, T0)
        with self.assertRaisesRegex(E.Reject, "claim again in 23h"): E.claim(b, T0 + 3600)
        E.claim(b, T0 + 86400)
        self.assertEqual(b["cash"], 2)
        with self.assertRaises(E.Reject): E.reset(b, 100, T0)
        E.settings(b, {"fee_pct": 0, "max_impact_pct": 30})
        self.assertEqual((b["settings"]["fee_pct"], b["settings"]["max_impact_pct"]), (1.0, 30))
        with self.assertRaises(E.Reject): E.claim(E.new_book(E.PRACTICE, T0), T0)

    def test_view_counts_missing_prices(self):
        b = book()
        E.buy(b, TOK, 1, Q(0.001), T0)
        self.assertEqual(E.view(b, {})["unpriced"], 1)
        v = E.view(b, {MINT: Q(0.003)})
        self.assertAlmostEqual(v["equity"], 12, places=3)
        self.assertAlmostEqual(v["positions"][0]["pnl"], 2, places=3)


class Api(unittest.TestCase):
    H = {"x-desk": "1"}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "d.db")
        A._store = S.Store("", self.path)
        A._LIM.clear()
        self.px = {MINT: Q(0.001)}
        ps = [mock.patch.object(M, "info", lambda m, *a: dict(TOK, mint=m)), mock.patch.object(M, "fresh_quote", lambda m: self.px.get(m)),
              mock.patch.object(M, "quote", lambda m, *a: self.px.get(m)), mock.patch.object(M, "refresh", lambda m: None)]
        for p in ps: p.start(); self.addCleanup(p.stop)
        self.addCleanup(self.dir.cleanup)
        self.c = TestClient(A.app)

    def post(self, path, c=None, **d): return (c or self.c).post("/api/" + path, json=d, headers=self.H)

    def test_no_wallet_until_asked(self):
        self.assertIsNone(self.c.get("/api/boot").json()["wallet"])
        self.assertEqual(self.post("trade", mode="practice", side="buy", mint=MINT, sol=1).status_code, 401)

    def test_browser_cannot_choose_the_price(self):
        self.post("start")
        self.post("trade", mode="practice", side="buy", mint=MINT, sol=1, px=1e-9, px_usd=1e-9)
        r = self.post("trade", mode="practice", side="sell", mint=MINT, pct=100, px=1000, px_usd=1000, sol_usd=0.001).json()
        self.assertLess(r["book"]["equity"], 10)
        self.assertEqual(r["trade"]["px"], 0.001)

    def test_no_price_means_no_fill(self):
        self.post("start"); self.px.clear()
        r = self.post("trade", mode="practice", side="buy", mint=MINT, sol=1)
        self.assertEqual(r.status_code, 400)
        self.assertIn("no live price", r.json()["error"])

    def test_a_repeated_click_trades_once(self):
        self.post("start")
        for _ in range(2): r = self.post("trade", mode="practice", side="buy", mint=MINT, sol=1, rid="abcdefgh1").json()
        self.assertTrue(r["repeat"])
        self.assertAlmostEqual(r["book"]["cash"], 9)

    def test_orders_fill_with_the_page_closed_and_after_a_restart(self):
        self.post("start")
        self.post("trade", mode="practice", side="buy", mint=MINT, sol=1)
        self.assertEqual(self.post("order", mode="practice", side="sell", type="sl", mint=MINT, px=0.0009, pct=100).status_code, 200)
        A._store = S.Store("", self.path)                   # server restart
        self.assertEqual(A._order_mints(), {MINT})
        self.px[MINT] = Q(0.0008)
        self.assertEqual(A.run_orders(), 1)
        self.assertEqual(A._order_mints(), set())
        b = self.c.get("/api/boot").json()["books"]["practice"]
        self.assertEqual((b["positions"], b["orders"]), ([], []))
        self.assertEqual([t["kind"] for t in self.c.get("/api/trades").json()["rows"]].count("sl"), 1)

    def test_wallets_are_separate_and_recoverable(self):
        self.post("start", sol=50)
        code = self.post("code").json()["code"]
        other = TestClient(A.app)
        self.post("start", other)
        self.assertEqual(other.get("/api/boot").json()["books"]["practice"]["cash"], 10)
        self.assertEqual(self.post("restore", other, code="pt_" + "x" * 32).status_code, 400)
        self.post("restore", other, code=code)
        self.assertEqual(other.get("/api/boot").json()["books"]["practice"]["cash"], 50)
        self.post("delete")
        self.assertIsNone(other.get("/api/boot").json()["wallet"])
        self.assertNotIn(code.encode(), open(self.path, "rb").read())

    def test_other_sites_cannot_act(self):
        self.post("start")
        self.assertEqual(self.c.post("/api/reset", json={"mode": "practice", "sol": 5}).status_code, 403)
        self.assertEqual(self.c.post("/api/reset", json={"mode": "practice", "sol": 5}, headers={**self.H, "origin": "https://evil.example"}).status_code, 403)

    def test_reset_starts_a_new_history(self):
        self.post("start"); self.post("trade", mode="practice", side="buy", mint=MINT, sol=1)
        self.assertEqual(self.post("reset", mode="practice", sol=25).json()["book"]["equity"], 25)
        self.assertEqual(self.c.get("/api/trades").json()["rows"], [])

    def test_bad_input_is_a_clear_error(self):
        self.post("start")
        for path, d in (("trade", {"mode": "x", "mint": MINT}), ("trade", {"mode": "hard", "mint": "nope"}), ("settings", {"mode": "practice", "settings": 5}),
                        ("settings", {"mode": "practice", "settings": {"buys": [1]}}), ("reset", {"mode": "practice", "sol": 1e9}), ("cancel", {"mode": "practice"})):
            r = self.post(path, **d)
            self.assertEqual(r.status_code, 400, path); self.assertTrue(r.json()["error"])
        self.assertEqual(self.post("nothing").status_code, 404)

    def test_pages_and_headers(self):
        for p in ("/", "/t/" + MINT, "/portfolio", "/terms", "/privacy", "/web/app.js", "/vendor/charts.js"):
            r = self.c.get(p); self.assertEqual(r.status_code, 200, p)
            self.assertIn("script-src 'self';", r.headers["content-security-policy"])
        self.assertEqual(self.c.get("/nope").status_code, 404)


class Market(unittest.TestCase):
    def test_one_wild_reading_waits_for_a_second(self):
        with mock.patch.dict(M._px, {}, clear=True):
            M._put(MINT, 1.0, 5, 100); M._put(MINT, 0.01, 5, 101)
            self.assertEqual(M._px[MINT]["px"], 1.0)
            M._put(MINT, 0.01, 5, 102)
            self.assertEqual(M._px[MINT]["px"], 0.01)

    def test_token_text_and_links_are_cleaned(self):
        t = M.token({"id": MINT, "symbol": "<b>X</b>", "icon": "javascript:1", "usdPrice": 2, "mcap": 4, "website": "https://a.example/x"})
        self.assertNotIn("<", t["symbol"]); self.assertEqual((t["icon"], t["supply"], t["links"]), ("", 2, {"website": "https://a.example/x"}))


if __name__ == "__main__":
    unittest.main()
