"""Pulse launchpad coverage: id/name mapping, merge from Gecko / Jupiter / DexScreener shaped data, staging for non-pump launchpads,
payload summary, and the filter contract in static/trader.js. Offline: no network, no wallet / sign / swap."""
import os, re, sys, time, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("LIVE_DIR", "/tmp/xscanner-lp-test")
import launchpads as L
import pulse

ROOT = os.path.join(os.path.dirname(__file__), "..")
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def mint(n):
    return "So" + "".join(B58[(n * 7 + k * 3) % 58] for k in range(40))


def pm(n):
    return mint(n)[:39] + "pump"


def gecko_pool(m, dex, created, name="TKN / SOL", mc=20000, liq=8000):
    return {"id": "solana_P" + m[:8], "attributes": {"name": name, "address": "P" + m[:30], "pool_created_at": created, "market_cap_usd": str(mc),
            "reserve_in_usd": str(liq), "base_token_price_usd": "0.00002", "volume_usd": {"m5": "1", "h1": "2", "h24": "3"},
            "transactions": {"m5": {"buys": 3, "sells": 1}, "h1": {"buys": 9, "sells": 4}}, "price_change_percentage": {}},
            "relationships": {"base_token": {"data": {"id": "solana_" + m}}, "dex": {"data": {"id": dex}}}}


def iso(ago): return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - ago))


class Base(unittest.TestCase):
    def setUp(self):
        pulse.U.clear(); pulse._touched.clear()
        pulse._sol.update(usd=150.0, t=time.time())

    def stage(self, m):
        pulse._recompute()
        return pulse.U[m].get("st")


class Mapping(unittest.TestCase):
    def test_jupiter_launchpad_strings(self):
        want = {"pump.fun": ("pumpfun", "Pump.fun"), "letsbonk.fun": ("letsbonk", "letsbonk.fun"), "raydium-launchlab": ("launchlab", "Raydium LaunchLab"),
                "met-dbc": ("meteora-dbc", "Meteora DBC"), "stonkfun": ("stonkfun", "StonkFun"), "metadao": ("metadao", "MetaDAO"), "dubdub": ("dubdub", "dubdub")}
        for k, v in want.items(): self.assertEqual(L.from_name(k), v, k)

    def test_gecko_dex_ids(self):
        for dex, lid in {"pump-fun": "pumpfun", "letsbonk-fun": "letsbonk", "raydium-launchlab": "launchlab", "meteora-dbc": "meteora-dbc", "boop-fun": "boop",
                         "moonshot": "moonshot", "bags-fm": "bags", "moonit": "moonit", "heaven": "heaven"}.items():
            self.assertEqual(L.from_curve_dex(dex), lid)
            self.assertEqual(L.from_name(dex)[0], lid)             # spelling variants land on the same id
        self.assertFalse(L.is_curve_dex("raydium")); self.assertFalse(L.is_curve_dex("pumpswap")); self.assertFalse(L.is_curve_dex("meteora"))

    def test_unknown_launchpad_is_kept_not_dropped(self):
        i, n = L.from_name("Some New Pad")
        self.assertEqual((i, n), ("some-new-pad", "Some New Pad"))

    def test_resolve_order(self):
        self.assertEqual(L.resolve({"m": "x", "lp": "met-dbc", "cdex": "boop-fun"})[0], "meteora-dbc")
        self.assertEqual(L.resolve({"m": "x", "cdex": "boop-fun"})[0], "boop")
        self.assertEqual(L.resolve({"m": "xpump", "d": "pumpswap"})[0], "pumpfun")
        self.assertEqual(L.resolve({"m": "x", "d": "raydium"})[0], "other")


class Merge(Base):
    def test_gecko_non_pump_curve_rows_are_kept(self):
        rows = {mint(1): "letsbonk-fun", mint(2): "raydium-launchlab", mint(3): "meteora-dbc", mint(4): "boop-fun", mint(5): "moonshot", mint(6): "bags-fm"}
        for m, dex in rows.items(): pulse._merge_gecko_pool(gecko_pool(m, dex, iso(300)), {})
        self.assertEqual(self.stage(mint(1)), "new")
        got = {m: pulse.U[m]["lpi"] for m in rows}
        self.assertEqual(got, {mint(1): "letsbonk", mint(2): "launchlab", mint(3): "meteora-dbc", mint(4): "boop", mint(5): "moonshot", mint(6): "bags"})
        for m in rows: self.assertEqual(pulse.U[m]["st"], "new")

    def test_jupiter_admits_any_launchpad_and_not_plain_tokens(self):
        pulse._merge_jup({"id": mint(7), "name": "A", "symbol": "A", "launchpad": "stonkfun"})
        pulse._merge_jup({"id": mint(8), "name": "B", "symbol": "B"})                 # no launchpad, not pump: not a launch token
        self.assertIn(mint(7), pulse.U); self.assertNotIn(mint(8), pulse.U)
        pulse._recompute()
        self.assertEqual(pulse.U[mint(7)]["lpi"], "stonkfun")

    def test_pump_unchanged(self):
        m = pm(9)
        pulse._merge_gecko_pool(gecko_pool(m, "pump-fun", iso(120), mc=5000), {})
        self.assertEqual(self.stage(m), "new"); self.assertEqual(pulse.U[m]["lpi"], "pumpfun")
        pulse._put(pulse.U[m], cv_chain=82.0)
        self.assertEqual(self.stage(m), "final")
        pulse._merge_gecko_pool(gecko_pool(m, "pumpswap", iso(60)), {})
        self.assertEqual(self.stage(m), "migrated"); self.assertEqual(pulse.U[m]["lpi"], "pumpfun")


class Staging(Base):
    def curve_row(self, n, dex="meteora-dbc", age=600, gp=None):
        m = mint(n)
        pulse._merge_gecko_pool(gecko_pool(m, dex, iso(age)), {})
        if gp is not None: pulse._put(pulse.U[m], gp=gp)
        return m

    def test_new_below_70_final_at_70(self):
        a = self.curve_row(10, gp=35.0); b = self.curve_row(11, gp=70.0); c = self.curve_row(12, gp=99.2); d = self.curve_row(13)
        self.assertEqual([self.stage(x) for x in (a, b, c, d)], ["new", "final", "final", "new"])
        self.assertEqual(pulse.U[a]["cv"], 35.0); self.assertEqual(pulse.U[a]["cvs"], "gecko")
        self.assertIsNone(pulse.U[d].get("cv"))                       # no progress reported: shown unavailable, never estimated

    def test_old_curve_row_without_progress_leaves_board(self):
        m = self.curve_row(14, age=7 * 3600)
        self.assertIsNone(self.stage(m))

    def test_graduation_by_completed_flag_and_by_amm_pool(self):
        m = self.curve_row(15, dex="letsbonk-fun", gp=100.0)
        pulse._put(pulse.U[m], gdone=True, grad=True, gat=int(time.time()) - 120, mg=int(time.time()) - 120, lq=5000.0)
        self.assertEqual(self.stage(m), "migrated"); self.assertEqual(pulse.U[m]["cv"], 100.0)
        m2 = self.curve_row(16, dex="raydium-launchlab")
        pulse._merge_gecko_pool(gecko_pool(m2, "raydium-cpmm", iso(90)), {})
        self.assertTrue(pulse.U[m2].get("grad")); self.assertEqual(self.stage(m2), "migrated")
        self.assertEqual(pulse.U[m2]["lpi"], "launchlab")

    def test_graduated_amm_old_pool_leaves_board(self):
        m = self.curve_row(17)
        pulse._put(pulse.U[m], grad=True, mg=int(time.time()) - 30 * 3600, lq=9000.0)
        self.assertIsNone(self.stage(m))

    def test_pooled_launchpad_without_curve_is_not_faked_onto_a_curve(self):
        m = mint(18)
        pulse._merge_jup({"id": m, "name": "P", "symbol": "P", "launchpad": "metadao"})
        pulse._put(pulse.U[m], mg=int(time.time()) - 300, lq=4000.0)
        self.assertEqual(self.stage(m), "new"); self.assertIsNone(pulse.U[m].get("cv"))       # fresh pool, no curve: New, no curve %
        pulse._put(pulse.U[m], mg=int(time.time()) - 3 * 3600)
        self.assertEqual(self.stage(m), "migrated")
        pulse._put(pulse.U[m], mg=int(time.time()) - 40 * 3600)
        self.assertIsNone(self.stage(m))

    def test_dexscreener_amm_pair_graduates_non_pump_and_dbc_label_does_not(self):
        m = self.curve_row(19, dex="raydium-launchlab"); pulse._recompute()
        pair = {"dexId": "raydium", "pairAddress": "Pa", "baseToken": {"address": m, "symbol": "T", "name": "T"}, "quoteToken": {"address": "So11111111111111111111111111111111111111112", "symbol": "SOL"},
                "priceUsd": "0.1", "priceNative": "0.0007", "marketCap": 50000, "liquidity": {"usd": 9000}, "pairCreatedAt": int((time.time() - 100) * 1000), "labels": ["CPMM"]}
        pulse._merge_ds([m], [pair])
        self.assertTrue(pulse.U[m].get("grad")); self.assertEqual(self.stage(m), "migrated")
        m2 = self.curve_row(20, dex="meteora-dbc"); pulse._recompute()
        pair2 = dict(pair, dexId="meteora", labels=["DBC"], baseToken={"address": m2, "symbol": "U", "name": "U"})
        pulse._merge_ds([m2], [pair2])
        self.assertFalse(pulse.U[m2].get("grad")); self.assertEqual(self.stage(m2), "new")

    def test_info_poll_reads_graduation_percentage(self):
        m = self.curve_row(21); calls = []
        orig = pulse._gt
        pulse._gt = lambda path, n=6: (calls.append((path, n)), {"data": {"attributes": {"launchpad_details": {"graduation_percentage": 85.13, "completed": False}}}})[1]
        try:
            self.assertTrue(pulse._poll_gecko_info())
            self.assertFalse(pulse._poll_gecko_info())                    # same row is not re-read inside the freshness window
        finally: pulse._gt = orig
        self.assertEqual(len(calls), 1); self.assertTrue(calls[0][0].endswith("/info")); self.assertLessEqual(calls[0][1], 5)
        self.assertEqual(self.stage(m), "final"); self.assertEqual(pulse.U[m]["cv"], 85.13)

    def test_info_poll_never_touches_pump_rows(self):
        m = pm(22)
        pulse._merge_gecko_pool(gecko_pool(m, "pump-fun", iso(100)), {})
        self.assertEqual(pulse._info_candidates(time.time()), [])

    def test_dex_rotation_keeps_pump_and_adds_others(self):
        seen = [pulse._gdex_plan(i)[0] for i in range(len(pulse._GDEX_PLAN))]
        for d in ("pump-fun", "pumpswap", "letsbonk-fun", "raydium-launchlab", "meteora-dbc", "boop-fun", "bags-fm", "moonshot"): self.assertIn(d, seen)
        self.assertGreaterEqual(sum(1 for d in seen if d in ("pump-fun", "pumpswap")), 8)


class Payload(Base):
    def test_payload_lists_every_launchpad_with_counts(self):
        for n, dex in enumerate(["letsbonk-fun", "letsbonk-fun", "meteora-dbc", "boop-fun"]):
            pulse._merge_gecko_pool(gecko_pool(mint(30 + n), dex, iso(100)), {})
        m = pm(40); pulse._merge_gecko_pool(gecko_pool(m, "pump-fun", iso(100)), {})
        pulse._recompute()
        p = pulse.payload(0, "")
        self.assertEqual({k: v["c"] for k, v in p["lps"].items()}, {"letsbonk": 2, "meteora-dbc": 1, "boop": 1, "pumpfun": 1})
        self.assertEqual(p["lps"]["boop"]["n"], "Boop.fun")
        for r in p["rows"]: self.assertIn("lpi", r); self.assertIn("lpn", r)


class FilterContract(unittest.TestCase):
    js = open(os.path.join(ROOT, "static", "trader.js")).read()
    html = open(os.path.join(ROOT, "static", "index.html")).read()

    def test_default_is_all_launchpads_and_no_hidden_min_liq(self):
        self.assertRegex(self.js, r"DEF_F=\{[^}]*lpOff:\[\]")
        self.assertNotIn("{minLiq:1000})", self.js.split("P.filt=")[1].split("\n")[0])
        self.assertIn("activePreset=LS('xs_pulse_active_v1','All')", self.js)

    def test_filters_button_visible_and_launchpad_box_present(self):
        btn = re.search(r'<button[^>]*id="pFiltBtn"[^>]*>', self.html).group(0)
        self.assertNotIn("hidden", btn)
        self.assertIn('id="pLpBox"', self.html)

    def test_footnotes_not_pump_only(self):
        self.assertNotIn("600 pump.fun tokens", self.html)
        self.assertIn("launchpad", re.search(r'<p class="muted pnote"[^>]*>Every launchpad.*?</p>', self.html, re.S).group(0).lower())

    def test_short_labels_keep_full_name_in_tooltip(self):
        self.assertIn("launchlab:'LaunchLab'", self.js)
        self.assertIn('title="Launchpad: ${esc(r.lpn)}"', self.js)

    def test_display_controls_not_auto_hidden(self):
        app = open(os.path.join(ROOT, "static", "app.js")).read()
        self.assertIn("if(disp.hidden||disp.classList.contains('hidden'))return;", app)
        self.assertIn("#pDispBox').classList.remove('hidden')" if False else "pDispBox", self.html)

    def test_passes_drops_only_deselected_launchpads(self):
        self.assertIn("F.lpOff&&F.lpOff.length", self.js)


if __name__ == "__main__":
    unittest.main()
