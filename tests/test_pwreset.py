"""Forgot-password flow (pwreset.py). Offline: SMTP is always mocked, nothing is ever emailed.

Run from the repo root:  python -m pytest -q tests/test_pwreset.py
"""
import hashlib, json, logging, os, re, sys, tempfile, time, unittest
from unittest import mock

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

_tmp = tempfile.mkdtemp()
os.environ.update({"SESSION_SECRET": "test-secret-" + "a" * 24, "PWNED_CHECK": "0", "LIVE_DIR": _tmp})
for k in ("DATABASE_URL", "SMTP_USER", "SMTP_APP_PASSWORD", "SMTP_HOST", "SMTP_PORT", "PUBLIC_URL", "RENDER_EXTERNAL_URL", "SMTP_FROM_NAME"):
    os.environ.pop(k, None)

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.sessions import SessionMiddleware
from starlette.testclient import TestClient
import accounts as acc
import pwreset

PW = "correct-horse-battery-9"
NEW = "another-long-passphrase-42"
SMTP_ENV = {"SMTP_USER": "xscanner.test@gmail.com", "SMTP_APP_PASSWORD": "abcd efgh ijkl mnop"}


def make_app(with_auth=False):
    app = FastAPI()
    if with_auth:
        import auth
        auth.install(app)
    else:
        app.add_middleware(SessionMiddleware, secret_key=os.environ["SESSION_SECRET"], session_cookie="xs_session", same_site="lax")
        @app.get("/api/auth/status")
        def st(request: Request):
            return JSONResponse(acc.status_payload(request))
        acc.install_routes(app)
    return app


class Cl:
    def __init__(self, app):
        self.c = TestClient(app); self.csrf = ""
        self.boot()

    def boot(self):
        d = self.c.get("/api/auth/status").json(); self.csrf = d["csrf"]; return d

    def post(self, path, body, csrf=True):
        r = self.c.post(path, json=body, headers={"X-CSRF-Token": self.csrf} if csrf else {})
        try: self.csrf = r.json().get("csrf") or self.csrf
        except Exception: pass
        return r


class Base(unittest.TestCase):
    def setUp(self):
        os.environ["ACCOUNTS_DB"] = os.path.join(tempfile.mkdtemp(dir=_tmp), "a.db")
        acc.reset_db(); acc.reset_limits()
        self._env = mock.patch.dict(os.environ, SMTP_ENV)
        self._env.start()
        self.sent = []
        self._send = mock.patch.object(pwreset, "send_mail", side_effect=lambda m: self.sent.append(m))
        self._send.start()
        self.app = make_app()

    def tearDown(self):
        self._send.stop(); self._env.stop(); acc.reset_db()

    def signup(self, name="alice_1", email="Alice@Example.com", pw=PW):
        c = Cl(self.app); r = c.post("/api/auth/signup", {"username": name, "password": pw, "email": email}); self.assertEqual(r.status_code, 200, r.text); return c

    def token_from(self, msg):
        m = re.search(r"/reset#token=([A-Za-z0-9_-]+)", msg.get_body("plain").get_content()); self.assertTrue(m); return m.group(1)

    def ask(self, email="alice@example.com"):
        n = len(self.sent); c = Cl(self.app); r = c.post("/api/auth/forgot", {"email": email}); self.assertEqual(r.status_code, 200, r.text)
        return self.token_from(self.sent[-1]) if len(self.sent) > n else None


class Unconfigured(unittest.TestCase):
    def setUp(self):
        os.environ["ACCOUNTS_DB"] = os.path.join(tempfile.mkdtemp(dir=_tmp), "a.db")
        acc.reset_db(); acc.reset_limits()
        for k in SMTP_ENV: os.environ.pop(k, None)

    def test_disabled_when_unconfigured(self):
        with mock.patch.object(pwreset, "send_mail") as sm:
            app = make_app(with_auth=True); c = Cl(app)
            self.assertFalse(c.boot()["reset"])
            r = c.post("/api/auth/forgot", {"email": "a@b.io"}); self.assertEqual(r.status_code, 503); self.assertFalse(r.json()["configured"])
            r = c.post("/api/auth/forgot", {"email": "a@b.io"}, csrf=False); self.assertEqual(r.status_code, 503)   # not-configured wins over CSRF
            r = c.post("/api/auth/reset", {"token": "x" * 43, "new_password": NEW}); self.assertEqual(r.status_code, 503)
            self.assertEqual(c.c.get("/reset").status_code, 404)
            page = c.c.get("/login"); self.assertEqual(page.status_code, 200)
            self.assertNotIn("Forgot password", page.text); self.assertNotIn("/reset", page.text); self.assertNotIn("{{", page.text)
            self.assertIn("cannot reset passwords by email yet", page.text)
            sm.assert_not_called()

    def test_half_configured_is_still_off(self):
        with mock.patch.dict(os.environ, {"SMTP_USER": "x@gmail.com"}):
            self.assertFalse(pwreset.configured())
        with mock.patch.dict(os.environ, {"SMTP_APP_PASSWORD": "abcdabcdabcdabcd"}):
            self.assertFalse(pwreset.configured())


class Configured(Base):
    def test_link_shown_and_page_served(self):
        app = make_app(with_auth=True); c = Cl(app)
        self.assertTrue(c.boot()["reset"])
        p = c.c.get("/login"); self.assertIn("Forgot password?", p.text); self.assertIn('href="/reset"', p.text); self.assertNotIn("{{", p.text)
        r = c.c.get("/reset"); self.assertEqual(r.status_code, 200); self.assertIn("Reset your password", r.text)
        self.assertEqual(r.headers.get("referrer-policy"), "no-referrer"); self.assertIn("no-store", r.headers["cache-control"])
        for s in ("moon", "space.css", 'id="space"'): self.assertNotIn(s, r.text)      # the moon stays on /login only

    def test_enumeration_safe_identical_responses(self):
        self.signup()
        a = Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
        b = Cl(self.app).post("/api/auth/forgot", {"email": "nobody@example.com"})
        self.assertEqual((a.status_code, a.json().get("ok"), a.json()["message"]), (200, True, b.json()["message"]))
        self.assertEqual(a.json(), b.json())
        self.assertEqual(len(self.sent), 1)                                           # mail only for the real account
        self.assertEqual(self.sent[0]["To"], "Alice@Example.com")
        self.assertEqual(Cl(self.app).post("/api/auth/forgot", {"email": "not-an-email"}).status_code, 400)

    def test_account_without_email_gets_nothing(self):
        self.signup("noemail_1", "")
        r = Cl(self.app).post("/api/auth/forgot", {"email": "noemail_1@example.com"}); self.assertEqual(r.status_code, 200)
        self.assertEqual(self.sent, [])

    def test_email_content_link_and_only_hash_stored(self):
        self.signup()
        with mock.patch.dict(os.environ, {"PUBLIC_URL": "https://xscanner.example/"}):
            tok = self.ask()
        msg = self.sent[-1]
        plain = msg.get_body("plain").get_content(); html = msg.get_body("html").get_content()
        self.assertIn("https://xscanner.example/reset#token=" + tok, plain); self.assertIn("https://xscanner.example/reset#token=" + tok, html)
        self.assertIn("xScanner", msg["From"]); self.assertIn("xscanner.test@gmail.com", msg["From"]); self.assertEqual(msg["Subject"], "Reset your xScanner password")
        rows = acc.db().run("SELECT token_hash, user_id, expires_at, used FROM password_resets", (), "all")
        self.assertEqual(len(rows), 1); self.assertEqual(rows[0][0], hashlib.sha256(tok.encode()).hexdigest()); self.assertNotIn(tok, rows[0][0])
        self.assertEqual(rows[0][3], 0); self.assertAlmostEqual(rows[0][2] - time.time(), 1800, delta=5)
        self.assertGreaterEqual(len(tok), 43)

    def test_link_falls_back_to_request_base_url_and_prefers_public_url(self):
        self.signup(); self.ask()
        self.assertIn("http://testserver/reset#token=", self.sent[-1].get_body("plain").get_content())
        acc.reset_limits()
        with mock.patch.dict(os.environ, {"PUBLIC_URL": "https://pub.example", "RENDER_EXTERNAL_URL": "https://render.example"}):
            self.ask()
        self.assertIn("https://pub.example/reset#token=", self.sent[-1].get_body("plain").get_content())

    def test_full_reset_single_use_and_sessions_die(self):
        a = self.signup()                                                              # signed-in device
        self.assertEqual(a.boot()["user"]["name"], "alice_1")
        tok = self.ask()
        c = Cl(self.app)
        r = c.post("/api/auth/reset", {"token": tok, "new_password": NEW}); self.assertEqual(r.status_code, 200, r.text)
        self.assertIsNone(a.boot()["user"])                                           # old session no longer valid
        self.assertEqual(Cl(self.app).post("/api/auth/login", {"id": "alice_1", "password": NEW}).status_code, 200)
        self.assertEqual(Cl(self.app).post("/api/auth/login", {"id": "alice_1", "password": PW}).status_code, 401)
        r2 = Cl(self.app).post("/api/auth/reset", {"token": tok, "new_password": "yet-another-pass-77"})                # single use
        self.assertEqual(r2.status_code, 400); self.assertEqual(r2.json()["field"], "token")
        self.assertEqual(Cl(self.app).post("/api/auth/login", {"id": "alice_1", "password": "yet-another-pass-77"}).status_code, 401)

    def test_new_link_voids_older_link_and_reset_voids_the_rest(self):
        self.signup()
        t1 = self.ask(); t2 = self.ask()
        self.assertEqual(Cl(self.app).post("/api/auth/reset", {"token": t1, "new_password": NEW}).status_code, 400)
        self.assertEqual(Cl(self.app).post("/api/auth/reset", {"token": t2, "new_password": NEW}).status_code, 200)
        used = acc.db().run("SELECT COUNT(*) FROM password_resets WHERE used = 0", (), "one")[0]; self.assertEqual(used, 0)

    def test_expiry(self):
        self.signup(); tok = self.ask()
        acc.db().run("UPDATE password_resets SET expires_at = ?", (int(time.time()) - 1,))
        r = Cl(self.app).post("/api/auth/reset", {"token": tok, "new_password": NEW}); self.assertEqual(r.status_code, 400); self.assertEqual(r.json()["field"], "token")
        self.assertEqual(Cl(self.app).post("/api/auth/login", {"id": "alice_1", "password": PW}).status_code, 200)       # password unchanged

    def test_bad_and_unknown_tokens(self):
        self.signup()
        for t in ("", "short", "x" * 43, "A" * 500):
            self.assertEqual(Cl(self.app).post("/api/auth/reset", {"token": t, "new_password": NEW}).status_code, 400, t[:5])

    def test_weak_password_does_not_burn_the_token(self):
        self.signup(); tok = self.ask()
        c = Cl(self.app)
        for bad, why in (("short", "length"), ("password123", "common")):
            r = c.post("/api/auth/reset", {"token": tok, "new_password": bad}); self.assertEqual(r.status_code, 400, why); self.assertEqual(r.json()["field"], "new_password")
        self.assertEqual(c.post("/api/auth/reset", {"token": tok, "new_password": NEW}).status_code, 200)

    def test_rate_limit_per_email_and_per_ip_and_csrf(self):
        self.signup()
        codes = [Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"}).status_code for _ in range(4)]
        self.assertEqual(codes, [200, 200, 200, 429])
        self.assertEqual(len(self.sent), 3)
        acc.reset_limits()
        codes = [Cl(self.app).post("/api/auth/forgot", {"email": f"user{i}@example.com"}).status_code for i in range(4)]       # same IP, other emails
        self.assertEqual(codes, [200, 200, 200, 429])
        acc.reset_limits()
        self.assertEqual(Cl(self.app).post("/api/auth/forgot", {"email": "a@b.io"}, csrf=False).status_code, 403)
        self.assertEqual(Cl(self.app).post("/api/auth/reset", {"token": "x" * 43, "new_password": NEW}, csrf=False).status_code, 403)

    def test_smtp_failure_is_invisible_to_the_client(self):
        self.signup(); self._send.stop()
        with mock.patch.object(pwreset, "send_mail", side_effect=RuntimeError("smtp down")):
            a = Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
        b = Cl(self.app).post("/api/auth/forgot", {"email": "nobody@example.com"})
        self.assertEqual(a.status_code, 200); self.assertEqual(a.json(), b.json())
        self._send.start()

    def test_nothing_secret_is_logged(self):
        self.signup()
        with self.assertLogs(level="DEBUG") as cm:
            logging.getLogger("xscanner.test").info("start")
            tok = self.ask()
            Cl(self.app).post("/api/auth/reset", {"token": tok, "new_password": NEW})
        blob = "\n".join(cm.output)
        for secret in (tok, NEW, SMTP_ENV["SMTP_APP_PASSWORD"].replace(" ", ""), "alice@example.com", "reset#token"): self.assertNotIn(secret, blob.lower() if secret.islower() else blob)

    def test_delete_account_removes_tokens(self):
        c = self.signup(); self.ask()
        self.assertEqual(c.post("/api/auth/delete", {"password": PW}).status_code, 200)
        self.assertEqual(acc.db().run("SELECT COUNT(*) FROM password_resets", (), "one")[0], 0)

    def test_table_is_idempotent(self):
        pwreset.init_table(acc.db()); pwreset.init_table(acc.db())
        self.assertEqual(acc.db().run("SELECT COUNT(*) FROM password_resets", (), "one")[0], 0)


class Smtp(unittest.TestCase):
    def test_starttls_587_and_app_password_whitespace_stripped(self):
        env = dict(SMTP_ENV, SMTP_FROM_NAME="xScanner Bot")
        with mock.patch.dict(os.environ, env), mock.patch("pwreset.smtplib.SMTP") as S:
            msg = pwreset.build_message("a@b.io", "al<b>", "https://x.example/reset#token=abc")
            pwreset.send_mail(msg)
        S.assert_called_once_with("smtp.gmail.com", 587, timeout=20)
        s = S.return_value.__enter__.return_value
        s.starttls.assert_called_once(); s.login.assert_called_once_with("xscanner.test@gmail.com", "abcdefghijklmnop"); s.send_message.assert_called_once_with(msg)
        self.assertIn("xScanner Bot", msg["From"]); self.assertNotIn("<b>", msg.get_body("html").get_content())            # username is HTML-escaped

    def test_465_uses_implicit_tls_and_host_override(self):
        with mock.patch.dict(os.environ, dict(SMTP_ENV, SMTP_PORT="465", SMTP_HOST="smtp.example.net")), \
             mock.patch("pwreset.smtplib.SMTP_SSL") as S, mock.patch("pwreset.smtplib.SMTP") as P:
            pwreset.send_mail(pwreset.build_message("a@b.io", "al", "https://x/reset#token=t"))
        self.assertEqual(S.call_args[0][:2], ("smtp.example.net", 465)); P.assert_not_called()


if __name__ == "__main__":
    unittest.main()


# ------------------------------------------------------------------------------------------------ HTTPS API sender (Brevo)

import io, socket, urllib.error

API_ENV = {"EMAIL_PROVIDER": "brevo", "EMAIL_API_KEY": "xkeysib-TESTKEY-not-real-0123456789", "EMAIL_FROM": "xscanner.noreply@gmail.com"}


class FakeResp:
    def __init__(self, status=201):
        self.status = status

    def getcode(self): return self.status
    def read(self, n=-1): return b'{"messageId":"<x>"}'
    def __enter__(self): return self
    def __exit__(self, *a): return False


class Brevo(unittest.TestCase):
    def setUp(self):
        os.environ["ACCOUNTS_DB"] = os.path.join(tempfile.mkdtemp(dir=_tmp), "a.db")
        acc.reset_db(); acc.reset_limits()
        for k in ("SMTP_USER", "SMTP_APP_PASSWORD", "EMAIL_PROVIDER", "EMAIL_API_KEY", "EMAIL_FROM", "EMAIL_FROM_NAME", "SMTP_FROM_NAME"):
            os.environ.pop(k, None)
        self.calls = []
        self.app = make_app()

    def tearDown(self):
        for k in ("SMTP_USER", "SMTP_APP_PASSWORD", "EMAIL_PROVIDER", "EMAIL_API_KEY", "EMAIL_FROM", "EMAIL_FROM_NAME"):
            os.environ.pop(k, None)
        acc.reset_db()

    def fake_urlopen(self, result=None, exc=None):
        def f(req, timeout=None, *a, **k):
            self.calls.append((req, timeout))
            if exc: raise exc
            return result or FakeResp()
        return mock.patch("safety.urlopen", side_effect=f)

    def signup(self):
        c = Cl(self.app); r = c.post("/api/auth/signup", {"username": "alice_1", "password": PW, "email": "Alice@Example.com"}); self.assertEqual(r.status_code, 200, r.text)

    # ---- enabled / disabled logic
    def test_enabled_logic(self):
        self.assertIsNone(pwreset.provider()); self.assertFalse(pwreset.configured())
        with mock.patch.dict(os.environ, API_ENV):
            self.assertEqual(pwreset.provider(), "brevo"); self.assertTrue(pwreset.configured())
        with mock.patch.dict(os.environ, SMTP_ENV):
            self.assertEqual(pwreset.provider(), "smtp")
        with mock.patch.dict(os.environ, dict(API_ENV, **SMTP_ENV)):
            self.assertEqual(pwreset.provider(), "brevo")                                  # API wins over SMTP
        for partial in ({"EMAIL_PROVIDER": "brevo"}, {"EMAIL_PROVIDER": "brevo", "EMAIL_API_KEY": "k"},
                        {"EMAIL_API_KEY": "k", "EMAIL_FROM": "a@b.io"},                           # provider missing
                        {"EMAIL_PROVIDER": "mailjet", "EMAIL_API_KEY": "k", "EMAIL_FROM": "a@b.io"},   # unsupported provider
                        {"EMAIL_PROVIDER": "brevo", "EMAIL_API_KEY": "k", "EMAIL_FROM": "not-an-email"}):
            with mock.patch.dict(os.environ, partial):
                self.assertIsNone(pwreset.provider(), partial)

    def test_api_only_shows_link_and_page(self):
        with mock.patch.dict(os.environ, API_ENV):
            app = make_app(with_auth=True); c = Cl(app)
            self.assertTrue(c.boot()["reset"])
            self.assertIn("Forgot password?", c.c.get("/login").text)
            self.assertEqual(c.c.get("/reset").status_code, 200)

    def test_nothing_configured_is_503(self):
        c = Cl(self.app)
        self.assertFalse(c.boot()["reset"])
        self.assertEqual(c.post("/api/auth/forgot", {"email": "a@b.io"}).status_code, 503)

    # ---- HTTP call
    def test_success_request_shape(self):
        with mock.patch.dict(os.environ, dict(API_ENV, EMAIL_FROM_NAME="xScanner")), self.fake_urlopen():
            pwreset.send_reset_email("alice@example.com", "alice_1", "https://x.example/reset#token=TOK123")
        req, timeout = self.calls[0]
        self.assertEqual(req.full_url, "https://api.brevo.com/v3/smtp/email"); self.assertEqual(req.get_method(), "POST")
        self.assertLessEqual(timeout, 10)
        self.assertEqual(req.get_header("Api-key"), API_ENV["EMAIL_API_KEY"])
        body = json.loads(req.data)
        self.assertEqual(body["sender"], {"name": "xScanner", "email": "xscanner.noreply@gmail.com"})
        self.assertEqual(body["to"], [{"email": "alice@example.com"}]); self.assertEqual(body["subject"], "Reset your xScanner password")
        self.assertIn("https://x.example/reset#token=TOK123", body["textContent"]); self.assertIn("https://x.example/reset#token=TOK123", body["htmlContent"])

    def test_http_errors_and_timeout_raise_clean_mailerror(self):
        errs = [urllib.error.HTTPError(pwreset.BREVO_URL, 401, "unauthorized " + API_ENV["EMAIL_API_KEY"], {}, io.BytesIO(b"")),
                urllib.error.HTTPError(pwreset.BREVO_URL, 429, "too many", {}, io.BytesIO(b"")),
                urllib.error.HTTPError(pwreset.BREVO_URL, 503, "down", {}, io.BytesIO(b"")),
                socket.timeout("timed out"), TimeoutError("timed out"), urllib.error.URLError("refused")]
        for e in errs:
            with mock.patch.dict(os.environ, API_ENV), self.fake_urlopen(exc=e):
                with self.assertRaises(pwreset.MailError) as cm:
                    pwreset.send_reset_email("a@b.io", "al", "https://x/reset#token=T")
            self.assertNotIn(API_ENV["EMAIL_API_KEY"], str(cm.exception)); self.assertIsNone(cm.exception.__cause__)
        with mock.patch.dict(os.environ, API_ENV), self.fake_urlopen(result=FakeResp(500)):
            with self.assertRaises(pwreset.MailError): pwreset.send_reset_email("a@b.io", "al", "https://x/reset#token=T")

    def test_api_preferred_over_smtp_in_flow(self):
        self.signup()
        with mock.patch.dict(os.environ, dict(API_ENV, **SMTP_ENV)), self.fake_urlopen(), \
             mock.patch.object(pwreset, "send_mail") as smtp:
            r = Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
            self.assertEqual(r.status_code, 200)
            smtp.assert_not_called()
        self.assertEqual(len(self.calls), 1)

    def test_smtp_used_when_api_not_configured(self):
        self.signup()
        with mock.patch.dict(os.environ, SMTP_ENV), mock.patch.object(pwreset, "send_mail") as smtp, \
             mock.patch("safety.urlopen") as http:
            Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
            smtp.assert_called_once(); http.assert_not_called()

    def test_api_failure_is_invisible_to_client(self):
        self.signup()
        with mock.patch.dict(os.environ, API_ENV), self.fake_urlopen(exc=urllib.error.HTTPError(pwreset.BREVO_URL, 500, "x", {}, io.BytesIO(b""))):
            a = Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
        with mock.patch.dict(os.environ, API_ENV):
            b = Cl(self.app).post("/api/auth/forgot", {"email": "nobody@example.com"})
        self.assertEqual(a.status_code, 200); self.assertEqual(a.json(), b.json())

    def test_key_token_link_never_logged(self):
        self.signup()
        with self.assertLogs(level="DEBUG") as cm:
            logging.getLogger("xscanner.test").info("start")
            with mock.patch.dict(os.environ, API_ENV), self.fake_urlopen(exc=urllib.error.HTTPError(pwreset.BREVO_URL, 401, "bad key " + API_ENV["EMAIL_API_KEY"], {}, io.BytesIO(b""))):
                Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
            acc.reset_limits()
            with mock.patch.dict(os.environ, API_ENV), self.fake_urlopen():
                Cl(self.app).post("/api/auth/forgot", {"email": "alice@example.com"})
        blob = "\n".join(cm.output)
        self.assertNotIn(API_ENV["EMAIL_API_KEY"], blob); self.assertNotIn("reset#token", blob); self.assertNotIn("alice@example.com", blob.lower())
        row = acc.db().run("SELECT token_hash FROM password_resets", (), "one"); self.assertTrue(row)
        body = json.loads(self.calls[-1][0].data)
        tok = re.search(r"#token=([A-Za-z0-9_-]+)", body["textContent"]).group(1)
        self.assertNotIn(tok, blob)

    def test_brevo_host_on_outbound_allowlist(self):
        import safety
        self.assertIn("api.brevo.com", safety.OUTBOUND_HOSTS)
        self.assertIsNone(safety.check_outbound(pwreset.BREVO_URL))
