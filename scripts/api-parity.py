"""API parity check: runs one scenario against the Next.js and Rust APIs and compares them.

Both APIs must give the same HTTP status, error code and JSON shape (keys and value types) for every step.
Each API gets its own resource names, so the runs don't interfere.

Usage: make parity   (needs the console on :3000 and the Rust API on :8080, for example `make web-rust`)
       NEXT_API=... RUST_API=... python3 scripts/api-parity.py
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

BASES = {
    "next": os.environ.get("NEXT_API", "http://localhost:3000/api/v1"),
    "rust": os.environ.get("RUST_API", "http://127.0.0.1:8080/api/v1"),
}


def call(base, method, path, body=None, form=None):
    headers = {"Accept": "application/json"}
    data = None
    if form is not None:
        boundary = uuid.uuid4().hex
        parts = []
        for name, value, filename in form:
            disp = f'form-data; name="{name}"' + (f'; filename="{filename}"' if filename else "")
            ctype = "Content-Type: application/octet-stream\r\n" if filename else ""
            parts.append(f"--{boundary}\r\nContent-Disposition: {disp}\r\n{ctype}\r\n".encode() + value + b"\r\n")
        data = b"".join(parts) + f"--{boundary}--\r\n".encode()
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            raw = res.read()
            status = res.status
    except urllib.error.HTTPError as e:
        raw, status = e.read(), e.code
    try:
        payload = json.loads(raw) if raw else None
    except ValueError:
        payload = f"<{len(raw)} bytes>"
    return status, payload


def shape(value):
    """Keys and value types, recursively; lists are described by their first element."""
    if isinstance(value, dict):
        return {k: shape(v) for k, v in sorted(value.items())}
    if isinstance(value, list):
        return [shape(value[0])] if value else []
    if value is None:
        return "null"
    return type(value).__name__


def scenario(base, sfx):
    steps = []

    def step(label, method, path, body=None, form=None):
        status, payload = call(base, method, path, body, form)
        steps.append((label, status, payload))
        return status, payload

    # --- S3
    b = f"parity-{sfx}"
    step("s3 create bucket", "POST", "/s3/buckets", {"name": b})
    step("s3 bad bucket name", "POST", "/s3/buckets", {"name": "Bad_Name"})
    step("s3 upload", "POST", f"/s3/buckets/{b}/objects", form=[("prefix", b"docs/", None), ("file", b'{"a":1}', "c.json"), ("file", b"hi", "h.txt")])
    step("s3 list root", "GET", f"/s3/buckets/{b}/objects")
    step("s3 list docs", "GET", f"/s3/buckets/{b}/objects?prefix=docs/")
    step("s3 details", "GET", f"/s3/buckets/{b}/object/details?key=docs/h.txt")
    step("s3 preview json", "GET", f"/s3/buckets/{b}/object/preview?key=docs/c.json")
    step("s3 details missing key param", "GET", f"/s3/buckets/{b}/object/details")
    step("s3 folder", "POST", f"/s3/buckets/{b}/folders", {"key": "empty/"})
    step("s3 delete non-empty", "DELETE", f"/s3/buckets/{b}")
    step("s3 delete objects", "DELETE", f"/s3/buckets/{b}/objects", {"keys": [], "prefixes": ["docs/"]})
    step("s3 empty", "POST", f"/s3/buckets/{b}/empty")
    step("s3 delete bucket", "DELETE", f"/s3/buckets/{b}")
    step("s3 missing bucket", "GET", "/s3/buckets/no-such-bucket-zz/objects")

    # --- DynamoDB
    t = f"parity_{sfx}"
    step("ddb create", "POST", "/dynamodb/tables", {"name": t, "partitionKey": {"name": "pk", "type": "S"}, "sortKey": {"name": "sk", "type": "N"}})
    step("ddb bad create", "POST", "/dynamodb/tables", {"name": "ab", "partitionKey": {"name": "pk", "type": "S"}})
    step("ddb describe", "GET", f"/dynamodb/tables/{t}")
    for i in range(3):
        step(f"ddb put {i}", "PUT", f"/dynamodb/tables/{t}/items", {"item": {"pk": {"S": "a"}, "sk": {"N": str(i)}, "status": {"S": "ok"}, "m": {"M": {"x": {"L": [{"BOOL": True}]}}}}})
    step("ddb put missing key", "PUT", f"/dynamodb/tables/{t}/items", {"item": {"pk": {"S": "a"}}})
    step("ddb scan", "POST", f"/dynamodb/tables/{t}/scan", {"limit": 2})
    step("ddb query", "POST", f"/dynamodb/tables/{t}/query", {"partitionValue": "a", "sort": {"operator": "between", "value": "0", "value2": "1"}, "descending": True})
    step("ddb query bad number", "POST", f"/dynamodb/tables/{t}/query", {"partitionValue": "a", "sort": {"operator": "=", "value": "x"}})
    step("ddb count", "POST", f"/dynamodb/tables/{t}/count")
    step("ddb delete items", "DELETE", f"/dynamodb/tables/{t}/items", {"keys": [{"pk": {"S": "a"}, "sk": {"N": "0"}}]})
    step("ddb list", "GET", "/dynamodb/tables")
    step("ddb delete table", "DELETE", f"/dynamodb/tables/{t}")
    step("ddb missing table", "GET", "/dynamodb/tables/no_such_table_zz")

    # --- IAM
    u, r, p = f"parity-user-{sfx}", f"parity-role-{sfx}", f"parity-pol-{sfx}"
    doc = json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": "s3:ListAllMyBuckets", "Resource": "*"}]})
    trust = json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]})
    step("iam create user", "POST", "/iam/users", {"name": u, "path": "/ci/"})
    step("iam bad user", "POST", "/iam/users", {"name": "bad name"})
    _, created = step("iam create policy", "POST", "/iam/policies", {"name": p, "description": "d", "document": doc})
    arn = (created or {}).get("arn", "")
    step("iam create role", "POST", "/iam/roles", {"name": r, "description": "d", "trustPolicy": trust})
    step("iam attach user", "POST", f"/iam/users/{u}/policies", {"policyArns": [arn, "arn:aws:iam::aws:policy/ReadOnlyAccess"]})
    step("iam attach role", "POST", f"/iam/roles/{r}/policies", {"policyArns": [arn]})
    _, key = step("iam create key", "POST", f"/iam/users/{u}/access-keys")
    key_id = (key or {}).get("id", "missing")
    step("iam deactivate key", "PATCH", f"/iam/users/{u}/access-keys/{key_id}", {"status": "Inactive"})
    step("iam get user", "GET", f"/iam/users/{u}")
    step("iam get role", "GET", f"/iam/roles/{r}")
    step("iam get policy", "GET", f"/iam/policies/detail?arn={arn}")
    step("iam list local", "GET", "/iam/policies?scope=local")
    step("iam list users", "GET", "/iam/users")
    step("iam list roles", "GET", "/iam/roles")
    step("iam delete emulator user", "DELETE", "/iam/users/emulator")
    step("iam delete aws policy", "DELETE", "/iam/policies/detail?arn=arn:aws:iam::aws:policy/ReadOnlyAccess")
    step("iam delete user", "DELETE", f"/iam/users/{u}")
    step("iam delete role", "DELETE", f"/iam/roles/{r}")
    step("iam delete policy", "DELETE", f"/iam/policies/detail?arn={arn}")
    step("iam missing user", "GET", "/iam/users/no-such-user-zz")

    # --- SQS
    q, dlq, fifo = f"parity-q-{sfx}", f"parity-dlq-{sfx}", f"parity-f-{sfx}.fifo"
    step("sqs create dlq", "POST", "/sqs/queues", {"name": dlq})
    step("sqs create queue", "POST", "/sqs/queues", {"name": q, "visibilityTimeout": 1, "deadLetterQueue": dlq, "maxReceiveCount": 1})
    step("sqs create fifo", "POST", "/sqs/queues", {"name": fifo, "fifo": True, "contentBasedDeduplication": True})
    step("sqs bad fifo name", "POST", "/sqs/queues", {"name": f"parity-bad-{sfx}.fifo"})
    step("sqs dlq type mismatch", "POST", "/sqs/queues", {"name": f"parity-x-{sfx}.fifo", "fifo": True, "deadLetterQueue": dlq})
    for i in range(2):
        step(f"sqs send {i}", "POST", f"/sqs/queues/{q}/messages", {"body": json.dumps({"n": i}), "attributes": [{"name": "kind", "type": "String", "value": "test"}]})
    step("sqs fifo without group", "POST", f"/sqs/queues/{fifo}/messages", {"body": "x"})
    step("sqs fifo send", "POST", f"/sqs/queues/{fifo}/messages", {"body": "x", "groupId": "g"})
    step("sqs empty body", "POST", f"/sqs/queues/{q}/messages", {"body": ""})
    step("sqs list", "GET", "/sqs/queues")
    step("sqs get queue", "GET", f"/sqs/queues/{q}")
    step("sqs get dlq", "GET", f"/sqs/queues/{dlq}")
    _, received = step("sqs receive", "POST", f"/sqs/queues/{q}/messages/receive", {"max": 10, "visibilityTimeout": 30})
    handles = [m["receiptHandle"] for m in (received or {}).get("messages", [])]
    step("sqs delete messages", "DELETE", f"/sqs/queues/{q}/messages", {"receiptHandles": handles or ["none"]})
    step("sqs delete none", "DELETE", f"/sqs/queues/{q}/messages", {"receiptHandles": []})
    step("sqs send to dlq", "POST", f"/sqs/queues/{dlq}/messages", {"body": "failed"})
    step("sqs redrive non-dlq", "POST", f"/sqs/queues/{q}/redrive")
    step("sqs redrive dlq", "POST", f"/sqs/queues/{dlq}/redrive")
    step("sqs redrive status", "GET", f"/sqs/queues/{dlq}/redrive")
    step("sqs purge", "POST", f"/sqs/queues/{q}/purge")
    step("sqs purge again", "POST", f"/sqs/queues/{q}/purge")
    step("sqs missing queue", "GET", "/sqs/queues/parity-no-such-queue")
    for name in (q, dlq, fifo):
        step(f"sqs delete {name.split('-')[1]}", "DELETE", f"/sqs/queues/{name}")
    return steps


def main():
    stamp = str(int(time.time()))[-6:]
    results = {name: scenario(base, f"{name}{stamp}") for name, base in BASES.items()}
    mismatches = 0
    for (label, s1, p1), (_, s2, p2) in zip(results["next"], results["rust"]):
        same_status = s1 == s2
        same_shape = shape(p1) == shape(p2)
        same_code = (p1 or {}).get("error", {}).get("code") == (p2 or {}).get("error", {}).get("code") if isinstance(p1, dict) and isinstance(p2, dict) else True
        ok = same_status and same_shape and same_code
        mismatches += not ok
        mark = "OK  " if ok else "DIFF"
        print(f"{mark} {label:32} next={s1} rust={s2}")
        if not ok:
            print("     next:", json.dumps(shape(p1))[:400])
            print("     rust:", json.dumps(shape(p2))[:400])
            if not same_code:
                print("     codes:", (p1 or {}).get("error"), "|", (p2 or {}).get("error"))
    print(f"\n{len(results['next'])} steps, {mismatches} mismatches")
    sys.exit(1 if mismatches else 0)


if __name__ == "__main__":
    main()
