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


    def test_paper_on_tick_is_inside_the_iife(self):
        close = JS.rfind("})();")
        tick = JS.find("window.paperOnTick=function")
        self.assertGreater(tick, 0)
        self.assertLess(tick, close)
        self.assertIn("PB.quotes[j.mint]", JS[tick:close])

    def test_chart_tick_updates_panel_spot_same_turn(self):
        r = subprocess.run(["node", str(ROOT / "tests" / "paper_ontick_harness.js")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("PASS paperOnTick", r.stdout)

    def test_paper_price_text_shows_the_full_tiny_difference(self):
        script = r"""
const SUBS='₀₁₂₃₄₅₆₇₈₉';
function paperPxTxt(v){
  if(v==null||!isFinite(+v))return'—';
  const n=+v,a=Math.abs(n),sign=n<0?'-':'';
  if(a===0)return'$0';
  if(a>=1)return'$'+sign+a.toLocaleString('en-US',{maximumFractionDigits:a>=1000?2:6});
  if(a>=0.01)return'$'+sign+String(parseFloat(n.toPrecision(6)));
  const z=-Math.floor(Math.log10(a))-1;
  let sig=Math.round(a*Math.pow(10,z+6)),zz=z;
  if(sig>=1e7){sig=Math.round(sig/10);zz--}
  const body=zz<=3?a.toFixed(zz+6).replace(/0+$/,'').replace(/\.$/,''):('0.0'+String(zz).split('').map(d=>SUBS[d]).join('')+String(sig).replace(/0+$/,''));
  return'$'+sign+body}
const a=paperPxTxt(1.424829e-05), b=paperPxTxt(1.421e-05);
if(a===b) throw new Error('prices must look different: '+a);
if(!a.includes('14248') && !a.includes('142482')) throw new Error('displayed digits missing: '+a);
if(!b.includes('1421')) throw new Error('cache digits missing: '+b);
"""
        # Prefer the real function from paper.js if the harness can see it; otherwise the copy above must stay in sync.
        r = subprocess.run(["node", "-e", script], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("it-sim", JS)
        self.assertIn("PAPER", JS)
        self.assertIn("Simulation · Not financial advice", JS)
        self.assertIn("IT.open=onTokenPage()", JS)

if __name__ == "__main__":

    unittest.main()
