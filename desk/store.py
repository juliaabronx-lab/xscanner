"""Paper wallets on disk. A wallet is a random secret kept in the visitor's cookie; only its hash is stored. The same secret is the
recovery code that opens the wallet on another device. Tables live beside xScanner's, in Postgres (DATABASE_URL) or SQLite."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import threading
import time
from collections import OrderedDict
from typing import Optional

import accounts

from . import engine

CODE_RE = re.compile(r"pt_[A-Za-z0-9_-]{32}")
KEEP_BOOKS = 3000


class Store:
    def __init__(self, url: str = "", path: str = ""):
        self.db = accounts.DB(url, path)
        self._books: OrderedDict[tuple, dict] = OrderedDict()
        self._locks: dict[str, threading.RLock] = {}
        self._guard = threading.Lock()
        self.live: dict[tuple, set] = {}          # (wallet, mode) -> mints with open orders
        run = self.db.run
        run("CREATE TABLE IF NOT EXISTS desk_wallets (id TEXT PRIMARY KEY, secret TEXT NOT NULL UNIQUE, created BIGINT NOT NULL)")
        run("CREATE TABLE IF NOT EXISTS desk_books (wallet TEXT NOT NULL, mode TEXT NOT NULL, body TEXT NOT NULL, has_orders INTEGER NOT NULL DEFAULT 0, updated BIGINT NOT NULL, PRIMARY KEY (wallet, mode))")
        run("CREATE TABLE IF NOT EXISTS desk_trades (id TEXT PRIMARY KEY, wallet TEXT NOT NULL, mode TEXT NOT NULL, epoch INTEGER NOT NULL, ts BIGINT NOT NULL, mint TEXT NOT NULL, body TEXT NOT NULL)")
        run("CREATE INDEX IF NOT EXISTS desk_trades_by ON desk_trades (wallet, mode, epoch, ts)")
        for w, m, body in run("SELECT wallet, mode, body FROM desk_books WHERE has_orders = 1", fetch="all") or []:
            self.live[(w, m)] = {o["mint"] for o in json.loads(body)["orders"]}

    @staticmethod
    def _hash(code: str) -> str:
        return hashlib.sha256(code.encode()).hexdigest()

    def create(self) -> tuple[str, str]:
        code, wid = "pt_" + secrets.token_urlsafe(24), secrets.token_hex(8)
        self.db.run("INSERT INTO desk_wallets (id, secret, created) VALUES (?, ?, ?)", (wid, self._hash(code), int(time.time())))
        return wid, code

    def find(self, code: Optional[str]) -> Optional[str]:
        if not code or not CODE_RE.fullmatch(code): return None
        r = self.db.run("SELECT id FROM desk_wallets WHERE secret = ?", (self._hash(code),), fetch="one")
        return r[0] if r else None

    def lock(self, wallet: str) -> threading.RLock:
        with self._guard:
            return self._locks.setdefault(wallet, threading.RLock())

    def book(self, wallet: str, mode: str) -> dict:
        """The cached book. Callers change a deep copy and `save` it, so a failed action never leaves half a trade."""
        k = (wallet, mode)
        with self._guard:
            b = self._books.get(k)
            if b is not None:
                self._books.move_to_end(k)
                return b
        r = self.db.run("SELECT body FROM desk_books WHERE wallet = ? AND mode = ?", k, fetch="one")
        b = json.loads(r[0]) if r else engine.new_book(mode, time.time())
        with self._guard:
            self._books[k] = b
            while len(self._books) > KEEP_BOOKS: self._books.popitem(last=False)
        return b

    def save(self, wallet: str, book: dict, trades: list[dict] = ()) -> None:
        mode, book["ver"] = book["mode"], book["ver"] + 1
        k, body, now = (wallet, mode), json.dumps(book, separators=(",", ":")), int(time.time())
        self.db.run("INSERT INTO desk_books (wallet, mode, body, has_orders, updated) VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT (wallet, mode) DO UPDATE SET body = excluded.body, has_orders = excluded.has_orders, updated = excluded.updated",
                    (wallet, mode, body, int(bool(book["orders"])), now))
        for t in trades:
            self.db.run("INSERT INTO desk_trades (id, wallet, mode, epoch, ts, mint, body) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (t["id"], wallet, mode, t["epoch"], t["ts"], t["mint"], json.dumps(t, separators=(",", ":"))))
        with self._guard:
            self._books[k] = book
            if book["orders"]: self.live[k] = {o["mint"] for o in book["orders"]}
            else: self.live.pop(k, None)

    def trades(self, wallet: str, mode: str, epoch: int, mint: str = "", limit: int = 100) -> list[dict]:
        sql, args = "SELECT body FROM desk_trades WHERE wallet = ? AND mode = ? AND epoch = ?", [wallet, mode, epoch]
        if mint: sql, args = sql + " AND mint = ?", [*args, mint]
        return [json.loads(r[0]) for r in self.db.run(sql + " ORDER BY ts DESC LIMIT ?", (*args, limit), fetch="all") or []]

    def delete(self, wallet: str) -> None:
        for t, c in (("desk_trades", "wallet"), ("desk_books", "wallet"), ("desk_wallets", "id")):
            self.db.run(f"DELETE FROM {t} WHERE {c} = ?", (wallet,))
        with self._guard:
            for m in engine.MODES:
                self._books.pop((wallet, m), None); self.live.pop((wallet, m), None)


def from_env() -> Store:
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return Store(os.environ.get("DATABASE_URL", ""), os.environ.get("DESK_DB") or os.path.join(os.environ.get("LIVE_DIR") or os.path.join(here, "data"), "desk.db"))
