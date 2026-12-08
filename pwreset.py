"""xScanner "Forgot password": emailed one-time reset link. Inert (and hidden) until a mail sender is configured:
  * HTTPS API (preferred, works on Render free): EMAIL_PROVIDER=brevo + EMAIL_API_KEY + EMAIL_FROM
  * SMTP fallback (Render free blocks outbound 25/465/587): SMTP_USER + SMTP_APP_PASSWORD

* POST /api/auth/forgot {email}: always the same generic 200 (no account enumeration). Everything account-specific (lookup, token,
  email) runs in a background task, so response time does not depend on whether the account exists.
* Token: secrets.token_urlsafe(32); only its SHA-256 is stored (password_resets), valid 30 minutes, single use. The link carries the
  token in the URL fragment (/reset#token=...), which browsers never send to a server, so it cannot land in access logs.
* POST /api/auth/reset {token, new_password}: same password rules and argon2id hashing as sign-up; bumps the session version so every
  existing session stops working; all other outstanding tokens of that user are voided.
* Mail: SMTP (default smtp.gmail.com:587 STARTTLS; 465 = implicit TLS). SMTP_HOST / SMTP_PORT override. Render FREE web services block
  outbound 25/465/587, so on the free plan use a relay on another port (e.g. 2525) or a paid instance.
Never logs the token, the link or the password. No wallets, keys, signing or trading.
"""
from __future__ import annotations

import hashlib
import logging
import json
import os
import re
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from email.utils import formataddr
from html import escape
from typing import Optional

from fastapi import BackgroundTasks, FastAPI, Request
from fastapi.responses import HTMLResponse

import accounts as acc

log = logging.getLogger("xscanner.pwreset")
HERE = os.path.dirname(os.path.abspath(__file__))
RESET_HTML = os.path.join(HERE, "static", "reset.html")
TOKEN_TTL = 30 * 60
GENERIC = "If an account with that email exists, we have sent a password reset link. It expires in 30 minutes. Check your spam folder too."
NOT_CONFIGURED = "Password reset by email is not configured on this server."
BAD_TOKEN = "This reset link is invalid or has expired. Request a new one."
RL_FORGOT_IP = (3, 900)       # (limit, window seconds)
RL_FORGOT_EMAIL = (3, 900)
RL_FORGOT_ALL = (60, 3600)    # protects the mailbox's daily sending quota
RL_RESET_IP = (10, 900)


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


# ------------------------------------------------------------------------------------------------ config

def smtp_user() -> str:
    return _env("SMTP_USER")


def smtp_password() -> str:
    return re.sub(r"\s+", "", _env("SMTP_APP_PASSWORD"))      # Google shows app passwords in groups of four


def from_name() -> str:
    return _env("EMAIL_FROM_NAME") or _env("SMTP_FROM_NAME", "xScanner") or "xScanner"


def api_provider() -> str:
    return _env("EMAIL_PROVIDER").lower()


def api_from() -> str:
    return _env("EMAIL_FROM")


def api_key() -> str:
    return _env("EMAIL_API_KEY")


def api_configured() -> bool:
    return bool(api_provider() == "brevo" and api_key() and acc.EMAIL_RE.match(api_from()))


def smtp_configured() -> bool:
    return bool(smtp_user() and smtp_password())


def provider() -> Optional[str]:
    """Which sender is used: 'brevo' (HTTPS API, preferred), 'smtp', or None (reset disabled)."""
    if api_configured(): return "brevo"
    if smtp_configured(): return "smtp"
    return None


def configured() -> bool:
    return bool(acc.local_enabled() and provider())


def _port() -> int:
    try: return int(_env("SMTP_PORT", "587") or 587)
    except ValueError: return 587


def public_base(request: Request) -> str:
    """Prefer configuration (PUBLIC_URL, then Render's own RENDER_EXTERNAL_URL); only then the request's own base URL."""
    for k in ("PUBLIC_URL", "RENDER_EXTERNAL_URL"):
        v = _env(k).rstrip("/")
        if v.startswith(("http://", "https://")): return v
    return str(request.base_url).rstrip("/")


# ------------------------------------------------------------------------------------------------ storage

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def init_table(db) -> None:
    """Idempotent. Never raises: a problem here must not take the existing account tables down with it."""
    try:
        db.run("""CREATE TABLE IF NOT EXISTS password_resets (
            token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL, created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0)""")
        db.run("CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id)")
        if db.pg:        # same lock-down as the other tables: RLS on, no policies, nothing for the public API roles
            for sql in ("ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY",
                        "REVOKE ALL ON TABLE password_resets FROM anon, authenticated"):
                try: db.run(sql)
                except Exception: log.warning("password_resets lock-down step skipped: %s", sql.split()[0])
    except Exception:
        log.warning("password_resets table could not be created")


def create_token(uid: int) -> str:
    now = acc._now()
    token = secrets.token_urlsafe(32)
    d = acc.db()
    d.run("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (int(uid),))       # only the newest link works
    d.run("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used) VALUES (?,?,?,?,0)",
          (_hash(token), int(uid), now, now + TOKEN_TTL))
    try: d.run("DELETE FROM password_resets WHERE expires_at < ?", (now - 86400,))
    except Exception: pass
    return token


def lookup_token(token: str) -> Optional[int]:
    """user id when the token exists, is unused and unexpired; else None. Does not consume it."""
    r = acc.db().run("SELECT user_id, expires_at, used FROM password_resets WHERE token_hash = ?", (_hash(token),), "one")
    if not r or int(r[2]) or int(r[1]) < acc._now(): return None
    return int(r[0])


def consume_token(token: str) -> Optional[int]:
    """Atomically mark the token used. -> user id, or None if someone else got there first / it is invalid."""
    r = acc.db().run("UPDATE password_resets SET used = 1 WHERE token_hash = ? AND used = 0 AND expires_at >= ? RETURNING user_id",
                     (_hash(token), acc._now()), "one")
    return int(r[0]) if r else None


# ------------------------------------------------------------------------------------------------ mail

SUBJECT = "Reset your xScanner password"


def body_parts(username: str, link: str) -> tuple[str, str]:
    """(plain text, html) body shared by every sender."""
    text = (f"Hi {username},\n\nSomeone asked to reset the password for your xScanner account. Open this link to choose a new one "
            f"(it works once and expires in 30 minutes):\n\n{link}\n\nIf you did not ask for this, ignore this email; your password "
            f"stays the same.\n\n-- xScanner\n")
    html = (f"<p>Hi {escape(username)},</p><p>Someone asked to reset the password for your xScanner account. "
            f"Use the button to choose a new one. The link works once and expires in 30 minutes.</p>"
            f'<p><a href="{escape(link, quote=True)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#526fff;'
            f'color:#fff;text-decoration:none;font-weight:600">Reset password</a></p>'
            f"<p>Or paste this link into your browser:<br>{escape(link)}</p>"
            f"<p>If you did not ask for this, ignore this email; your password stays the same.</p><p>xScanner</p>")
    return text, html


def build_message(to: str, username: str, link: str) -> EmailMessage:
    m = EmailMessage()
    m["Subject"] = SUBJECT
    m["From"] = formataddr((from_name(), smtp_user()))
    m["To"] = to
    text, html = body_parts(username, link)
    m.set_content(text)
    m.add_alternative(html, subtype="html")
    return m


def send_mail(msg: EmailMessage) -> None:
    host, port = _env("SMTP_HOST", "smtp.gmail.com") or "smtp.gmail.com", _port()
    ctx = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=20, context=ctx) as s:
            s.login(smtp_user(), smtp_password()); s.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=20) as s:
            s.ehlo(); s.starttls(context=ctx); s.ehlo()
            s.login(smtp_user(), smtp_password()); s.send_message(msg)


# ------------------------------------------------------------------------------------------------ HTTPS API sender (Brevo)

BREVO_URL = "https://api.brevo.com/v3/smtp/email"
API_TIMEOUT = 8.0


class MailError(Exception):
    """Delivery failed. Carries only a short class/status, never the key, body, token or link."""


def send_brevo(to: str, username: str, link: str) -> None:
    """POST https://api.brevo.com/v3/smtp/email (HTTPS 443, works on Render's free plan). Success = HTTP 201."""
    import urllib.error
    import urllib.request
    import safety
    text, html = body_parts(username, link)
    payload = {"sender": {"name": from_name()[:70], "email": api_from()}, "to": [{"email": to}], "subject": SUBJECT,
               "textContent": text, "htmlContent": html}
    req = urllib.request.Request(BREVO_URL, data=json.dumps(payload).encode("utf-8"), method="POST",
                                 headers={"api-key": api_key(), "accept": "application/json", "content-type": "application/json",
                                          "User-Agent": "xScanner-reset/1"})
    try:
        with safety.urlopen(req, timeout=API_TIMEOUT) as r:          # goes through the report-only outbound allowlist
            status = getattr(r, "status", None) or r.getcode()
            r.read(65536)
    except urllib.error.HTTPError as e:
        raise MailError("http %s" % e.code) from None   # drop the context: lower-level errors could echo the request
    except Exception as e:
        raise MailError(type(e).__name__) from None   # drop the context: lower-level errors could echo the request
    if not 200 <= int(status) < 300:
        raise MailError("http %s" % status)


def send_reset_email(to: str, username: str, link: str) -> str:
    """Send through the preferred configured sender. -> provider name. Raises on failure."""
    p = provider()
    if p == "brevo":
        send_brevo(to, username, link)
    elif p == "smtp":
        send_mail(build_message(to, username, link))
    else:
        raise MailError("not configured")
    return p


def _process_forgot(email: str, base: str) -> None:
    """Background: look the account up, store a token, email the link. Logs only the outcome class, never the token/link/address."""
    try:
        row = acc.find_user(email) if "@" in email else None
        if not row or row["disabled"] or not row["email"]:
            return
        token = create_token(row["id"])
        p = send_reset_email(row["email"], row["username"], f"{base}/reset#token={token}")
        log.info("password reset email sent (user %s, via %s)", row["id"], p)
    except MailError as e:
        log.warning("password reset email failed: %s", e)                    # 'http 4xx' / exception class only
    except Exception as e:
        log.warning("password reset email failed: %s", type(e).__name__)     # class only; SMTP errors can echo the login name


# ------------------------------------------------------------------------------------------------ routes

def install(app: FastAPI) -> None:
    def gate_cfg():
        return None if configured() else acc._err(503, NOT_CONFIGURED, configured=False)

    @app.api_route("/reset", methods=["GET", "HEAD"], include_in_schema=False)
    def reset_page(request: Request):
        if not configured():
            return HTMLResponse("<!doctype html><meta charset=utf-8><title>Not available · xScanner</title>"
                                "<p>Password reset is not available.</p><p><a href=\"/login\">Back to sign in</a></p>",
                                status_code=404, headers={"Cache-Control": "no-store"})
        try: raw = open(RESET_HTML, encoding="utf-8").read()
        except OSError: return HTMLResponse("<p>Not available.</p>", status_code=404)
        return HTMLResponse(raw, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})

    @app.post("/api/auth/forgot", include_in_schema=False)
    async def forgot(request: Request, bg: BackgroundTasks):
        if (r := gate_cfg()): return r
        if not acc.csrf_ok(request): return acc._err(403, "Session expired. Reload the page and try again.", csrf_failed=True)
        d = await acc._json(request)
        if d is None: return acc._err(400, "Bad request.")
        email = str(d.get("email") or "").strip()[:254]
        if not acc.EMAIL_RE.match(email): return acc._err(400, "Enter the email address of your account.", field="email")
        ip = acc.client_ip(request)
        ok_ip = acc.LIM.hit("fg:ip:" + ip, *RL_FORGOT_IP)
        ok_em = acc.LIM.hit("fg:em:" + email.lower(), *RL_FORGOT_EMAIL)
        ok_all = acc.LIM.hit("fg:all", *RL_FORGOT_ALL)
        if not (ok_ip and ok_em and ok_all):
            return acc._err(429, acc.BUSY, retry_after=acc.LIM.retry_after("fg:ip:" + ip, RL_FORGOT_IP[1]))
        bg.add_task(_process_forgot, email.lower(), public_base(request))
        return acc._ok(message=GENERIC)

    @app.post("/api/auth/reset", include_in_schema=False)
    async def reset(request: Request):
        if (r := gate_cfg()): return r
        if not acc.csrf_ok(request): return acc._err(403, "Session expired. Reload the page and try again.", csrf_failed=True)
        ip = acc.client_ip(request)
        if not acc.LIM.hit("rs:ip:" + ip, *RL_RESET_IP):
            return acc._err(429, acc.BUSY, retry_after=acc.LIM.retry_after("rs:ip:" + ip, RL_RESET_IP[1]))
        d = await acc._json(request)
        if d is None: return acc._err(400, "Bad request.")
        token = str(d.get("token") or "").strip()
        pw = str(d.get("new_password") or "")
        if not (20 <= len(token) <= 120): return acc._err(400, BAD_TOKEN, field="token")
        from starlette.concurrency import run_in_threadpool
        try:
            uid = lookup_token(token)
            row = acc.get_user_by_id(uid) if uid else None
            if not row or row["disabled"]: return acc._err(400, BAD_TOKEN, field="token")
            pb = await run_in_threadpool(acc.password_problem, pw, row["username"])      # same rules as sign-up; token not spent on a weak password
            if pb: return acc._err(400, pb, field="new_password")
            uid = consume_token(token)
            if not uid or uid != row["id"]: return acc._err(400, BAD_TOKEN, field="token")
            await run_in_threadpool(acc.set_password, uid, pw)                           # new hash + new session version: old sessions die
            acc.db().run("UPDATE password_resets SET used = 1 WHERE user_id = ?", (int(uid),))
        except Exception:
            log.exception("password reset failed")
            return acc._err(503, "Password reset is temporarily unavailable. Try again shortly.")
        try: request.session.clear()
        except Exception: pass
        acc.LIM.clear("lia:" + (row["username"] or "").lower())
        if row["email"]: acc.LIM.clear("lia:" + row["email"].lower())
        log.info("password reset completed (user %s)", uid)
        return acc._ok(message="Password updated. Sign in with your new password.", csrf=acc.csrf_token(request))
