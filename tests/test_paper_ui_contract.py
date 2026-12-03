"""The paper UI keeps the fix19 session/price behavior and the rebuilt panel hooks."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
JS = (ROOT / "static" / "paper.js").read_text()
CHART = (ROOT / "static" / "chart.js").read_text()


class PaperUiContract(unittest.TestCase):
    def test_script_parses(self):
        r = subprocess.run(["node", "--check", str(ROOT / "static" / "paper.js")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_fix19_behaviors_stay(self):
        self.assertIn("window.xsMe", JS)
        self.assertIn("function ensurePx", JS)
        self.assertIn("inp.placeholder", JS)
        self.assertIn("#calCard,#dockCal,#bkCalBtn", JS)

    def test_one_panel_hooks(self):
        self.assertIn("function onTokenPage", JS)
        self.assertIn("function paintBadges", JS)
        self.assertIn("function paintBg", JS)
        self.assertIn("xScanner", JS)

    def test_panel_open_is_not_persisted(self):
        self.assertIn("localStorage.removeItem('xs_instant_open_v1')", JS)
        self.assertNotIn("xs_instant_open_v1',IT.open", JS)
        self.assertIn("IT.open=onTokenPage()", JS)

    def test_shared_price_prefers_the_live_tick(self):
        self.assertIn("window.xsQuote", JS)
        match = re.search(r"function shownPx\(live, page\)\{.*?\}", CHART)
        self.assertIsNotNone(match, "shownPx missing from chart.js")
        script = match.group(0) + """
if (shownPx(0.0009404, 0.00103) !== 0.0009404) throw new Error('live tick must win');
if (shownPx(null, 0.00103) !== 0.00103) throw new Error('page price is the fallback');
if (shownPx(0.00103, 0.0009404) !== 0.00103) throw new Error('header and panel share the tick');
"""
        r = subprocess.run(["node", "-e", script], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)


if __name__ == "__main__":
    unittest.main()
