"""Card-link test: proves Plaid can connect your cards/accounts and pull transactions.

Run:  .\\run-link-test.ps1        (or: uv run plaid-test/server.py)
Then open http://localhost:8000

Config lives in plaid-test/config.json (never commit it):
  client_id, environment ("sandbox" or "production"), sandbox_secret, production_secret
"""
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///

import json
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(__file__).resolve().parent
PORT = 8000
CONFIG_FILE = DIR / "config.json"
ITEMS_FILE = DIR / "items.json"  # holds Plaid access tokens, keep private
HOSTS = {"sandbox": "https://sandbox.plaid.com", "production": "https://production.plaid.com"}


def config():
    cfg = json.loads(CONFIG_FILE.read_text()) if CONFIG_FILE.exists() else {}
    env = cfg.get("environment", "sandbox")
    secret = cfg.get(f"{env}_secret", "")
    return {
        "client_id": cfg.get("client_id", ""),
        "environment": env,
        "secret": "" if secret.startswith("PASTE_") else secret,
    }


def load_items():
    return json.loads(ITEMS_FILE.read_text()) if ITEMS_FILE.exists() else []


def save_items(items):
    ITEMS_FILE.write_text(json.dumps(items, indent=2))


def plaid(path, body):
    cfg = config()
    if not cfg["client_id"] or not cfg["secret"]:
        raise RuntimeError(f"Missing client_id or {cfg['environment']}_secret in plaid-test/config.json")
    payload = {"client_id": cfg["client_id"], "secret": cfg["secret"], **body}
    req = urllib.request.Request(
        HOSTS[cfg["environment"]] + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        err = json.loads(e.read() or b"{}")
        raise RuntimeError(f"Plaid {err.get('error_code', e.code)}: {err.get('error_message', '')}") from None


def create_link_token(kind):
    body = {
        "client_name": "Budget",
        "user": {"client_user_id": "me"},
        "country_codes": ["US"],
        "language": "en",
    }
    if kind == "investments":
        body["products"] = ["investments"]
    else:
        body["products"] = ["transactions"]
        body["transactions"] = {"days_requested": 730}
    return plaid("/link/token/create", body)["link_token"]


def exchange(public_token, institution, kind):
    res = plaid("/item/public_token/exchange", {"public_token": public_token})
    items = [i for i in load_items() if i["item_id"] != res["item_id"]]
    items.append({
        "item_id": res["item_id"],
        "access_token": res["access_token"],
        "institution": institution,
        "kind": kind,
        "environment": config()["environment"],
        "linked_at": datetime.now(timezone.utc).isoformat(),
    })
    save_items(items)
    print(f"Linked: {institution} ({kind})")


def recent_transactions(item):
    """Pull everything via /transactions/sync and return the newest 15 per account."""
    added, cursor, status = [], item.get("cursor"), None
    for _ in range(20):
        body = {"access_token": item["access_token"], "count": 500}
        if cursor:
            body["cursor"] = cursor
        res = plaid("/transactions/sync", body)
        added += res["added"]
        cursor = res["next_cursor"]
        status = res.get("transactions_update_status")
        if not res["has_more"]:
            break
    return added, status


def check():
    env = config()["environment"]
    out = []
    for item in load_items():
        if item.get("environment", "sandbox") != env:
            continue
        entry = {"institution": item["institution"], "kind": item["kind"], "accounts": [], "error": None, "note": None}
        try:
            accounts = plaid("/accounts/get", {"access_token": item["access_token"]})["accounts"]
            by_acct = {a["account_id"]: {
                "name": a.get("official_name") or a["name"], "mask": a.get("mask"),
                "type": a["type"], "subtype": a.get("subtype"),
                "balances": {k: a["balances"].get(k) for k in ("current", "available", "limit")},
                "transactions": [], "holdings": [],
            } for a in accounts}

            if item["kind"] == "investments":
                h = plaid("/investments/holdings/get", {"access_token": item["access_token"]})
                secs = {s["security_id"]: s for s in h["securities"]}
                for hold in h["holdings"]:
                    s = secs.get(hold["security_id"], {})
                    if hold["account_id"] in by_acct:
                        by_acct[hold["account_id"]]["holdings"].append({
                            "symbol": s.get("ticker_symbol") or s.get("name"),
                            "quantity": hold.get("quantity"), "value": hold.get("institution_value"),
                        })
            else:
                txs, status = recent_transactions(item)
                if not txs:
                    entry["note"] = f"No transactions yet (status: {status}). Plaid may still be pulling history; try again in a minute."
                for t in sorted(txs, key=lambda t: t["date"], reverse=True):
                    acct = by_acct.get(t["account_id"])
                    if acct is not None and len(acct["transactions"]) < 15:
                        pfc = t.get("personal_finance_category") or {}
                        acct["transactions"].append({
                            "date": t["date"], "name": t.get("merchant_name") or t["name"],
                            "amount": t["amount"], "pending": t["pending"],
                            "category": pfc.get("primary"),
                        })
            entry["accounts"] = list(by_acct.values())
        except Exception as err:
            entry["error"] = str(err)
        out.append(entry)
    return out


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, ctype, body):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, status=200):
        self._send(status, "application/json", json.dumps(obj))

    def do_GET(self):
        try:
            if self.path == "/":
                return self._send(200, "text/html; charset=utf-8", (DIR / "index.html").read_bytes())
            if self.path == "/config":
                cfg = config()
                env = cfg["environment"]
                return self._json({
                    "environment": env,
                    "hasClientId": bool(cfg["client_id"]),
                    "hasSecret": bool(cfg["secret"]),
                    "linked": [f"{i['institution']} ({i['kind']})" for i in load_items() if i.get("environment") == env],
                })
            if self.path == "/check":
                result = check()
                (DIR / "last-check.json").write_text(json.dumps(result, indent=2))
                return self._json(result)
            self._send(404, "text/plain", "Not found")
        except Exception as err:
            self._json({"error": str(err)}, 500)

    def do_POST(self):
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            if self.path == "/link-token":
                return self._json({"link_token": create_link_token(data.get("kind", "banking"))})
            if self.path == "/exchange":
                exchange(data["public_token"], data["institution"], data.get("kind", "banking"))
                return self._json({"ok": True})
            self._send(404, "text/plain", "Not found")
        except Exception as err:
            self._json({"error": str(err)}, 500)

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    print(f"Plaid link test running at http://localhost:{PORT}  (environment: {config()['environment']})")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
