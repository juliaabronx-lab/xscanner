"""Integrity pin for scan.py (security hardening).

lookup.py exec()s scan.py into a private namespace and live.py / scan_runner.py run a copy of it. Anything that can
change that file (a wrong SCANNER_DIR, a data-only push, a tampered volume) would get code execution inside the app,
so the file is only used when its SHA-256 equals EXPECTED_SHA256, which is committed here in code (not in deploy/data,
which the hourly data pushes touch). On mismatch we fail closed: log the short hash only (never file content) and raise.

SCANNER_DIR is allowed to *offer* a scan.py but it is used only if its hash matches the pin; otherwise the committed
copy at deploy/data/scan.py (relative to this module, never to the environment) is tried; otherwise ScanPinError.

When Advisor's scan.py changes on purpose: run `python3 scanpin.py` (prints the new hash), update EXPECTED_SHA256 in a
reviewed commit. deploy/build-bundle.sh warns when the bundled scan.py no longer matches.
"""
import hashlib, os

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_SCAN_PY = os.path.join(HERE, "deploy", "data", "scan.py")
EXPECTED_SHA256 = "4d762af455a62ecd1b73354a7227fa075cb8f97055ceb9eaa53c6706a124ebd0"


class ScanPinError(Exception):
    pass


_logged = set()


def _log(msg):
    if msg in _logged: return          # one line per distinct problem, not one per lookup
    _logged.add(msg)
    try: print("scanpin:", msg, flush=True)
    except Exception: pass


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def read_verified(path, expected=None):
    """Return the bytes of `path` iff their SHA-256 equals the pin. The caller must compile/run these exact bytes
    (not re-read the file) so the checked content is the executed content."""
    want = (expected or EXPECTED_SHA256).lower()
    try:
        with open(path, "rb") as f: data = f.read()
    except OSError as e:
        raise ScanPinError("scanner file unreadable (%s)" % type(e).__name__)
    got = sha256_bytes(data)
    if got != want:
        _log("hash mismatch for %s: got %s... expected %s... (refusing to use it)" % (os.path.basename(os.path.dirname(os.path.abspath(path))) or "?", got[:12], want[:12]))
        raise ScanPinError("scanner integrity check failed")
    return data


def locate(preferred_dir=None, expected=None):
    """(path, bytes) of a verified scan.py: preferred_dir/scan.py if it matches the pin, else the committed repo copy."""
    if preferred_dir:
        cand = os.path.join(preferred_dir, "scan.py")
        if os.path.abspath(cand) != os.path.abspath(REPO_SCAN_PY) and os.path.exists(cand):
            try: return cand, read_verified(cand, expected)
            except ScanPinError: pass          # already logged; fall back to the committed copy
    return REPO_SCAN_PY, read_verified(REPO_SCAN_PY, expected)


if __name__ == "__main__":
    import sys
    p = sys.argv[1] if len(sys.argv) > 1 else REPO_SCAN_PY
    h = sha256_bytes(open(p, "rb").read())
    print(h, "(matches pin)" if h == EXPECTED_SHA256 else "(DIFFERS from EXPECTED_SHA256)")
