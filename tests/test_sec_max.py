"""sec-max hardening: strict CSP (no inline scripts), img-src without https:, CORP, no inline handlers anywhere in served
HTML/JS, cache-busting tags, constant SQL, scan_runner outbound wrapper, CI workflow pins. Offline.

Run from the repo root:  python -m pytest -q tests/test_sec_max.py
"""
import glob, os, re, sys, tempfile, unittest

_tmp = tempfile.mkdtemp()
for k, v in (("BUNDLE_CACHE", "b.json"), ("CONF_CACHE", "c.json"), ("OHLCV_CACHE", "o.json"), ("PRICEHIST_CACHE", "p.json"),
             ("CACHE_SEED", "seed.json"), ("TAPE_CACHE", "tape.json")):
    os.environ.setdefault(k, os.path.join(_tmp, v))
os.environ.setdefault("LIVE_DIR", os.path.join(_tmp, "live"))

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import safety

STATIC = os.path.join(HERE, "static")


def _read(*p):
    with open(os.path.join(HERE, *p), encoding="utf-8") as f:
        return f.read()


def _directive(policy, name):
    for part in policy.split(";"):
        part = part.strip()
        if part.split(" ", 1)[0] == name:
            return part.split()[1:]
    return None


_INLINE_SCRIPT = re.compile(r"<script\b(?![^>]*\bsrc=)[^>]*>", re.I)
_INLINE_HANDLER = re.compile(r"""[\s"'`]on[a-z]{3,}\s*=\s*\\?["']""", re.I)   # onclick=" / onerror=' inside markup or JS templates


class CspHeaders(unittest.TestCase):
    def test_script_src_has_no_unsafe_inline_or_eval(self):
        for https in (True, False):
            src = _directive(safety.csp(https), "script-src")
            self.assertIsNotNone(src)
            self.assertNotIn("'unsafe-inline'", src)
            self.assertNotIn("'unsafe-eval'", src)
            self.assertIn("'self'", src)

    def test_img_src_has_no_https_wildcard(self):
        img = _directive(safety.csp(True), "img-src")
        self.assertEqual(sorted(img), sorted(["'self'", "data:", "blob:"]))
        self.assertNotIn("https:", img)
        self.assertNotIn("*", img)

    def test_other_directives_unchanged(self):
        p = safety.csp(True)
        for d in ("default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "upgrade-insecure-requests"):
            self.assertIn(d, p)

    def test_cross_origin_resource_policy_header(self):
        h = {k: v for k, v in safety.security_headers(True)}
        self.assertEqual(h[b"cross-origin-resource-policy"], b"same-origin")
        self.assertEqual(h[b"cross-origin-opener-policy"], b"same-origin")

    def test_headers_on_real_responses(self):
        import app as A
        from fastapi.testclient import TestClient
        c = TestClient(A.app, raise_server_exceptions=False)
        for path in ("/", "/login", "/api/health", "/static/boot.js"):
            r = c.get(path)
            self.assertLess(r.status_code, 500, path)
            self.assertEqual(r.headers.get("cross-origin-resource-policy"), "same-origin", path)
            csp = r.headers.get("content-security-policy", "")
            self.assertNotIn("'unsafe-inline'", " ".join(_directive(csp, "script-src") or []), path)
            self.assertNotIn("https:", _directive(csp, "img-src") or [], path)


class NoInlineScriptOrHandlers(unittest.TestCase):
    def test_static_html_has_no_inline_scripts_or_handlers(self):
        files = glob.glob(os.path.join(STATIC, "*.html"))
        self.assertGreaterEqual(len(files), 3)
        for f in files:
            t = open(f, encoding="utf-8").read()
            self.assertEqual(_INLINE_SCRIPT.findall(t), [], f)
            self.assertEqual(_INLINE_HANDLER.findall(t), [], f)
            self.assertNotIn("javascript:", t.lower(), f)

    def test_served_pages_have_no_inline_scripts_or_handlers(self):
        import app as A
        from fastapi.testclient import TestClient
        c = TestClient(A.app, raise_server_exceptions=False)
        seen = 0
        for path in ("/", "/login", "/pulse", "/privacy", "/terms"):
            r = c.get(path)
            if r.status_code != 200 or "text/html" not in r.headers.get("content-type", ""):
                continue
            seen += 1
            self.assertEqual(_INLINE_SCRIPT.findall(r.text), [], path)
            self.assertEqual(_INLINE_HANDLER.findall(r.text), [], path)
        self.assertGreaterEqual(seen, 2)

    def test_js_templates_have_no_inline_on_handlers(self):
        for f in glob.glob(os.path.join(STATIC, "*.js")):
            t = open(f, encoding="utf-8").read()
            self.assertEqual(_INLINE_HANDLER.findall(t), [], os.path.basename(f))

    def test_python_html_has_no_inline_scripts(self):
        for f in glob.glob(os.path.join(HERE, "*.py")):
            t = open(f, encoding="utf-8").read()
            self.assertEqual(re.findall(r"<script\b", t, re.I), [], os.path.basename(f))

    def test_every_delegated_action_is_handled_by_boot_js(self):
        boot = _read("static", "boot.js")
        used_act, used_err = set(), set()
        for f in glob.glob(os.path.join(STATIC, "*.js")):
            t = open(f, encoding="utf-8").read()
            used_act |= set(re.findall(r'data-act="([a-z-]+)"', t))
            used_err |= set(re.findall(r'data-onerr="([a-z]+)"', t))
        self.assertTrue(used_act and used_err)
        for a in used_act:
            self.assertIn("'%s'" % a, boot, a)
        for e in used_err:
            self.assertIn("'%s'" % e, boot, e)
        self.assertIn("addEventListener('error'", boot)
        self.assertRegex(boot, r"\}, true\);")          # capture phase: image error events do not bubble

    def test_html_loads_boot_scripts_first(self):
        idx = _read("static", "index.html")
        self.assertLess(idx.index("/static/boot.js"), idx.index("/static/app.js"))
        self.assertIn("/static/loginfx.js", _read("static", "login.html"))


class TokenLogos(unittest.TestCase):
    def test_token_logos_only_via_api_img(self):
        t = _read("static", "trader.js")
        body = t.split("const tokImgDirect=", 1)[1].split("\nconst jupLink", 1)[0]
        self.assertIn("imgUrl(r.m,symOf(r))", body)
        self.assertNotIn("r.img", body)
        for f in glob.glob(os.path.join(STATIC, "*.js")):
            for m in re.findall(r"<img[^>]*\ssrc=\"([^\"$]+)\"", open(f, encoding="utf-8").read()):
                self.assertFalse(m.startswith(("http:", "https:", "//")), f)


class CacheBusting(unittest.TestCase):
    def test_login_css_bumped_and_every_asset_exists(self):
        for name in ("login.html", "reset.html"):
            t = _read("static", name)
            self.assertNotIn("login.css?v=pw1", t)
            self.assertIn("login.css?v=pw2", t)
        for name in ("index.html", "login.html", "reset.html"):
            for rel in re.findall(r'(?:src|href)="/static/([^"?]+)\?v=[^"]+"', _read("static", name)):
                self.assertTrue(os.path.exists(os.path.join(STATIC, rel)), rel)

    def test_modified_scripts_carry_the_new_tag(self):
        idx = _read("static", "index.html")
        for f in ("boot", "chart", "app", "xfeed", "trader"):
            self.assertIn("/static/%s.js?v=sm1" % f, idx)


class Escaping(unittest.TestCase):
    def test_remaining_url_and_class_interpolations_are_encoded(self):
        t = _read("static", "trader.js")
        self.assertIn("encodeURIComponent(d.mint||'')}`", t)
        self.assertIn("/api/trades/${encodeURIComponent(d.pool||'')}", t)
        self.assertIn("/api/dev/${encodeURIComponent(w)}", t)
        self.assertIn("${esc(k.toLowerCase())}", t)
        self.assertNotIn("/api/dev/${w}", t)


class Cleanups(unittest.TestCase):
    def test_accounts_sql_is_constant(self):
        src = _read("accounts.py")
        self.assertNotIn("{_COLS}", src); self.assertNotIn("WHERE {col}", src)
        import accounts
        self.assertIn("WHERE id = ?", accounts._SQL_USER_BY_ID)
        self.assertIn("WHERE email_l = ?", accounts._SQL_USER_BY_EMAIL)
        self.assertIn("WHERE username_l = ?", accounts._SQL_USER_BY_USERNAME)

    def test_scan_runner_uses_safety_urlopen(self):
        src = _read("scan_runner.py")
        self.assertIn("safety.urlopen(req, timeout=timeout)", src)
        self.assertNotIn("urllib.request.urlopen", src)

    def test_render_yaml_matches_live_service(self):
        t = _read("render.yaml")
        self.assertRegex(t, r"(?m)^\s*healthCheckPath: /api/health\s*$")
        self.assertRegex(t, r"(?m)^\s*autoDeploy: true\b")


class CiWorkflow(unittest.TestCase):
    def test_ci_is_read_only_and_pinned(self):
        txt = _read(".github", "workflows", "ci.yml")
        for u in re.findall(r"(?m)^\s*-?\s*uses:\s*(\S+)", txt):
            self.assertRegex(u, r"^[\w.-]+/[\w.-]+@[0-9a-f]{40}$", u)
        try:
            import yaml
        except ImportError:
            self.skipTest("pyyaml not installed")
        d = yaml.safe_load(txt)
        self.assertEqual(d["permissions"], {"contents": "read"})
        for j in d["jobs"].values():
            self.assertNotIn("permissions", j)          # no job widens the token
        self.assertEqual(set(d["jobs"]), {"test", "bandit", "pip-audit", "gitleaks"})
        runs = " ".join(str(s.get("run", "")) for j in d["jobs"].values() for s in j["steps"])
        for tool in ("pytest", "bandit", "pip-audit", "gitleaks"):
            self.assertIn(tool, runs)

    def test_keep_awake_untouched_and_gitleaks_config(self):
        self.assertIn("name: keep-awake", _read(".github", "workflows", "keep-awake.yml"))
        import tomllib
        with open(os.path.join(HERE, ".gitleaks.toml"), "rb") as f:
            cfg = tomllib.load(f)
        self.assertTrue(cfg["extend"]["useDefault"])
        al = cfg["allowlists"][0]
        self.assertEqual(al["targetRules"], ["generic-api-key"])
        self.assertTrue(any("deploy/data" in p for p in al["paths"]))
        self.assertTrue(any("tests/measurements" in p for p in al["paths"]))


if __name__ == "__main__":
    unittest.main()
