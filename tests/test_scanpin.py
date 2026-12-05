"""scan.py SHA-256 pin: match runs, mismatch fails closed. Offline.  python -m pytest -q tests/test_scanpin.py"""
import os, sys, tempfile, types, unittest

_tmp = tempfile.mkdtemp()
os.environ.setdefault("LIVE_DIR", os.path.join(_tmp, "live"))
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import scanpin


class ScanPin(unittest.TestCase):
    def test_committed_scan_py_matches_pin(self):
        data = scanpin.read_verified(scanpin.REPO_SCAN_PY)
        self.assertEqual(scanpin.sha256_bytes(data), scanpin.EXPECTED_SHA256)

    def test_mismatch_fails_closed(self):
        d = tempfile.mkdtemp(); p = os.path.join(d, "scan.py")
        open(p, "w").write("print('tampered')\n")
        with self.assertRaises(scanpin.ScanPinError):
            scanpin.read_verified(p)

    def test_missing_file_fails_closed(self):
        with self.assertRaises(scanpin.ScanPinError):
            scanpin.read_verified(os.path.join(tempfile.mkdtemp(), "scan.py"))

    def test_scanner_dir_ignored_unless_hash_matches(self):
        d = tempfile.mkdtemp(); open(os.path.join(d, "scan.py"), "w").write("raise SystemExit('evil')\n")
        path, src = scanpin.locate(d)                      # mismatching SCANNER_DIR -> committed copy
        self.assertEqual(os.path.abspath(path), os.path.abspath(scanpin.REPO_SCAN_PY))
        # a SCANNER_DIR copy is accepted only when identical to the pinned file
        good = tempfile.mkdtemp(); open(os.path.join(good, "scan.py"), "wb").write(src)
        self.assertEqual(os.path.abspath(scanpin.locate(good)[0]), os.path.abspath(os.path.join(good, "scan.py")))

    def test_locate_fails_closed_when_pin_does_not_match_anything(self):
        with self.assertRaises(scanpin.ScanPinError):
            scanpin.locate(None, expected="0" * 64)

    def test_lookup_loads_with_correct_hash_and_refuses_on_mismatch(self):
        import lookup
        old = scanpin.EXPECTED_SHA256
        try:
            mod = lookup.load_scan_module()
            self.assertTrue(hasattr(mod, "CFG"))
            scanpin.EXPECTED_SHA256 = "0" * 64
            lookup._scan_mod["mod"] = lookup._scan_mod["sig"] = None
            with self.assertRaises(lookup.LookupError_) as cm:
                lookup.load_scan_module()
            self.assertEqual(cm.exception.status, 503)
            self.assertNotIn("evil", cm.exception.msg)
        finally:
            scanpin.EXPECTED_SHA256 = old

    def test_scan_runner_refuses_tampered_copy(self):
        import subprocess
        w = tempfile.mkdtemp()
        open(os.path.join(w, "scan.py"), "w").write("open(%r,'w').write('ran')\n" % os.path.join(w, "ran.txt"))
        r = subprocess.run([sys.executable, os.path.join(HERE, "scan_runner.py"), w], capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 3)
        self.assertFalse(os.path.exists(os.path.join(w, "ran.txt")))

    def test_live_prepare_installs_only_verified_scan(self):
        import live
        w = tempfile.mkdtemp(); snap = tempfile.mkdtemp()
        open(os.path.join(snap, "scan.py"), "w").write("raise SystemExit('evil')\n")
        live.WORK = os.path.join(w, "work"); live.SERVE = os.path.join(w, "serve")
        live.prepare(snap, os.path.join(w, "x.json"))
        with open(os.path.join(live.WORK, "scan.py"), "rb") as f:   # snapshot copy was rejected, committed one installed
            self.assertEqual(scanpin.sha256_bytes(f.read()), scanpin.EXPECTED_SHA256)

    def test_security_contact_is_private_advisory_link(self):
        import legal
        link = "https://github.com/juliaabronx-lab/xscanner/security/advisories/new"
        self.assertIn("Contact: " + link, legal.SECURITY_TXT)
        self.assertIn(link, legal.PRIVACY)
        self.assertNotIn("/issues", legal.SECURITY_TXT)


if __name__ == "__main__":
    unittest.main()
