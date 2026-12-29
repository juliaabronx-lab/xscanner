"""Replays the trades engine.test.js made up through desk/engine.py and prints the account after each step."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import importlib.util
spec = importlib.util.spec_from_file_location("engine", os.path.join(sys.path[0], "desk", "engine.py"))
E = importlib.util.module_from_spec(spec); spec.loader.exec_module(E)
T0, out = 1_800_000_000, []
A, B = "9cmXfuC26anZtH9AUWVzpUxU1UJ7PPogYxftYTepump", "BZZQEGic41EBG1KFERV2jz3H6nYmZnWP8Qo9gqGcpump"
b = E.new_book(E.PRACTICE, T0, 25.0); b["settings"].update(auto_tp_pct=60.0, auto_sl_pct=25.0)
for i, (op, m, q, x) in enumerate(json.load(sys.stdin)):
    now, r, tok, q = T0 + i * 1800, "ok", {"mint": m, "symbol": m[:4], "name": "x", "icon": "", "supply": 1e9}, E.Quote(q["px"], q["sol"], q["liq"])
    try:
        if op == "buy": E.buy(b, tok, x, q, now)
        elif op == "sell": E.sell(b, m, q, now, pct=x)
        elif op == "place": E.place(b, tok, x, q, now)
        elif op == "run": r = len(E.run_orders(b, {m: q}, now)[0])
        elif op == "cancel": E.cancel(b, b["orders"][int(x * len(b["orders"]))]["id"] if b["orders"] else "none")
    except E.Reject: r = "no"
    out.append([r, b["cash"], b["reserved"], b["realized"], b["fees"], b["drawdown"], b["wins"], b["losses"], b["held_s"], len(b["orders"]), *[(b["positions"].get(k) or {}).get("qty", 0) for k in (A, B)]])
json.dump(out, sys.stdout)
