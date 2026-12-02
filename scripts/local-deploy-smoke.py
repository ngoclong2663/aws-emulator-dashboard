"""Smoke test of the local deployment: the backend read its settings and secret, and reaches PostgreSQL and Redis.

Usage: python3 scripts/local-deploy-smoke.py http://127.0.0.1:18000
"""

import json
import sys
import urllib.request
import uuid

base = sys.argv[1].rstrip("/")
failures = []


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as res:
        return res.status, json.loads(res.read() or b"null")


def check(label, truth, detail=""):
    print(("PASS " if truth else "FAIL ") + label + (f"  ({detail})" if detail and not truth else ""))
    if not truth:
        failures.append(label)


status, health = call("GET", "/health")
check("health answers", status == 200)
check("the database is real PostgreSQL", str(health.get("db", "")).startswith("PostgreSQL 17"), health.get("db"))
check("the cache answers", health.get("cache") is True)
settings = health.get("settings", {})
check("settings came from SSM", settings.get("db") == "tf-demo-db:5432/app" and settings.get("cache") == "redis://tf-demo-cache:6379", settings)
check("the user came from the RDS managed secret", settings.get("db_user") == "app", settings)
check("no password in what it shows", "password" not in json.dumps(health).lower())
item = f"smoke-{uuid.uuid4().hex[:8]}"
status, order = call("POST", "/orders", {"item": item})
check("an order is written", status == 201 and order.get("item") == item and bool(order.get("id")), order)
_, first = call("GET", "/orders")
_, second = call("GET", "/orders")
check("the order is read back", item in [o["item"] for o in second.get("orders", [])])
check("the cache counts reads", second.get("reads") == first.get("reads", 0) + 1, (first.get("reads"), second.get("reads")))
print(f"\n{health.get('stack')}: {'all passed' if not failures else f'{len(failures)} failed'}")
sys.exit(1 if failures else 0)
