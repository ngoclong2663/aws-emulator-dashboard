"""API parity check: runs one scenario against the Next.js and Rust APIs and compares them.

Both APIs must give the same HTTP status, error code and JSON shape (keys and value types) for every step.
Steps marked exact=True must also return the same values; steps with expect= must have that status, so the
two APIs can't agree on a wrong answer.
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

    def step(label, method, path, body=None, form=None, exact=False, expect=None):
        status, payload = call(base, method, path, body, form)
        steps.append((label, status, payload, exact, expect))
        return status, payload

    def must(label, truth):
        """Both APIs agreeing isn't enough here: it must be true."""
        steps.append((label, 200 if truth else 500, None, False, 200))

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

    # --- Parameter Store
    root = f"/parity-{sfx}"
    url, secure, odd, big = (f"{root}/{n}" for n in ("db-url", "pw", "1st", "big"))
    one = f"/ssm/parameter?name={url}"
    step("ssm create", "POST", "/ssm/parameters", {"name": url, "value": "postgres://u:p@h/db", "description": "d", "tags": [{"key": "env", "value": "dev"}]})
    step("ssm create secure", "POST", "/ssm/parameters", {"name": secure, "type": "SecureString", "value": 'a"b$c`d\\e\nf é'})
    step("ssm create odd name", "POST", "/ssm/parameters", {"name": odd, "type": "StringList", "value": "a,b"})
    step("ssm create duplicate", "POST", "/ssm/parameters", {"name": url, "value": "x"})
    step("ssm too large", "POST", "/ssm/parameters", {"name": big, "value": "a" * 4097})
    step("ssm too large in bytes", "POST", "/ssm/parameters", {"name": big, "value": "\u20ac" * 1366}, expect=400)
    step("ssm advanced", "POST", "/ssm/parameters", {"name": big, "tier": "Advanced", "value": "a" * 5000})
    for label, name in (("space", "/a b"), ("no slash", "a/b"), ("trailing", "/a/"), ("reserved", "/aws/x"), ("empty", "")):
        step(f"ssm bad name {label}", "POST", "/ssm/parameters", {"name": name, "value": "x"})
    step("ssm empty value", "POST", "/ssm/parameters", {"name": f"{root}/e", "value": ""})
    step("ssm missing value", "POST", "/ssm/parameters", {"name": f"{root}/e"})
    step("ssm bad tag", "POST", "/ssm/parameters", {"name": f"{root}/e", "value": "x", "tags": [{"key": "", "value": "x"}]})
    step("ssm no body", "POST", "/ssm/parameters")
    step("ssm list path", "GET", f"/ssm/parameters?path={root}")
    step("ssm list one level", "GET", f"/ssm/parameters?path={root}&recursive=false")
    step("ssm list all", "GET", "/ssm/parameters")
    step("ssm list bad path", "GET", "/ssm/parameters?path=x")
    step("ssm get", "GET", one)
    step("ssm get without name", "GET", "/ssm/parameter")
    step("ssm update", "PUT", one, {"value": "v2"})
    step("ssm update empty", "PUT", one, {"value": ""})
    step("ssm update missing", "PUT", "/ssm/parameter?name=/parity-none/x", {"value": "x"})
    step("ssm downgrade tier", "PUT", f"/ssm/parameter?name={big}", {"value": "x", "tier": "Standard"})
    step("ssm value", "GET", f"/ssm/parameter/value?name={url}")
    step("ssm value secure hidden", "GET", f"/ssm/parameter/value?name={secure}")
    step("ssm value secure shown", "GET", f"/ssm/parameter/value?name={secure}&decrypt=true")
    step("ssm label", "POST", f"/ssm/parameter/labels?name={url}", {"version": 1, "labels": ["stable"]}, exact=True)
    step("ssm label bad", "POST", f"/ssm/parameter/labels?name={url}", {"version": 1, "labels": ["1bad"]})
    step("ssm label none", "POST", f"/ssm/parameter/labels?name={url}", {"version": 1, "labels": []})
    step("ssm label bad version", "POST", f"/ssm/parameter/labels?name={url}", {"version": 99, "labels": ["x"]})
    step("ssm value by label", "GET", f"/ssm/parameter/value?name={url}&selector=stable")
    step("ssm value by version", "GET", f"/ssm/parameter/value?name={url}&selector=2")
    step("ssm value no label", "GET", f"/ssm/parameter/value?name={url}&selector=nope")
    step("ssm history", "GET", f"/ssm/parameter/history?name={url}")
    step("ssm history secure", "GET", f"/ssm/parameter/history?name={secure}")
    step("ssm export json", "GET", f"/ssm/export?path={root}&format=json", exact=True)
    step("ssm export env", "GET", f"/ssm/export?path={root}", exact=True)
    step("ssm create collision", "POST", "/ssm/parameters", {"name": f"{root}/db.url", "value": "x"})
    step("ssm export collision", "GET", f"/ssm/export?path={root}&format=env", exact=True)
    step("ssm export empty json", "GET", "/ssm/export?path=/parity-none&format=json", exact=True)
    step("ssm public value", "GET", "/ssm/parameter/value?name=/aws/service/global-infrastructure/regions/us-east-1/longName", exact=True)
    step("ssm delete one", "DELETE", one)
    step("ssm delete many", "DELETE", "/ssm/parameters", {"names": [secure, odd, big, f"{root}/db.url", *(f"{root}/none{i}" for i in range(10))]})
    step("ssm delete none", "DELETE", "/ssm/parameters", {"names": []})
    for label, method, path in (("get", "GET", ""), ("value", "GET", "/value"), ("history", "GET", "/history"), ("delete", "DELETE", "")):
        step(f"ssm missing {label}", method, f"/ssm/parameter{path}?name=/parity-none/x", expect=404)

    # --- Secrets Manager
    s = f"parity-{sfx}/db"
    sec = f"/secrets/secret?id={s}"
    val = f"/secrets/secret/value?id={s}"
    step("sm create", "POST", "/secrets", {"name": s, "description": "d", "value": '{"user":"app"}', "tags": [{"key": "env", "value": "dev"}, {"key": "old", "value": "1"}]})
    step("sm create duplicate", "POST", "/secrets", {"name": s, "value": "x"})
    step("sm bad name", "POST", "/secrets", {"name": "a b", "value": "x"})
    step("sm empty value", "POST", "/secrets", {"name": f"{s}2", "value": ""})
    step("sm too large", "POST", "/secrets", {"name": f"{s}2", "value": "a" * 65537})
    step("sm list", "GET", "/secrets")
    step("sm get", "GET", sec)
    step("sm get without id", "GET", "/secrets/secret")
    step("sm update", "PATCH", sec, {"description": "", "tags": [{"key": "env", "value": "test"}]})
    step("sm get updated", "GET", sec)
    step("sm value", "GET", val)
    step("sm value no previous", "GET", f"{val}&stage=AWSPREVIOUS")
    step("sm put value", "PUT", val, {"value": "two"})
    step("sm put empty", "PUT", val, {"value": ""})
    step("sm value previous", "GET", f"{val}&stage=AWSPREVIOUS")
    step("sm versions", "GET", f"/secrets/secret/versions?id={s}")
    step("sm random password", "GET", "/secrets/random-password?length=20&excludePunctuation=true")
    step("sm random too short", "GET", "/secrets/random-password?length=3")
    step("sm bad window", "DELETE", sec, {"recoveryWindowDays": 3})
    step("sm delete", "DELETE", sec, {"recoveryWindowDays": 7})
    step("sm get deleted", "GET", sec, expect=200)
    step("sm value deleted", "GET", val, expect=409)
    step("sm put deleted", "PUT", val, {"value": "x"})
    step("sm update deleted", "PATCH", sec, {"description": "x"})
    step("sm create over deleted", "POST", "/secrets", {"name": s, "value": "x"})
    step("sm list deleted", "GET", "/secrets?includeDeleted=true")
    step("sm restore", "POST", f"/secrets/secret/restore?id={s}")
    step("sm value restored", "GET", val, expect=200)
    step("sm force delete", "DELETE", sec, {"force": True})
    # Measured: for up to about 0.5 s a force-deleted secret is still described as scheduled for deletion.
    time.sleep(1.5)
    step("sm force delete missing", "DELETE", sec, {"force": True}, expect=404)
    for label, method, path, body in (("get", "GET", "", None), ("value", "GET", "/value", None), ("versions", "GET", "/versions", None), ("put", "PUT", "/value", {"value": "x"}), ("update", "PATCH", "", {"description": "x"}), ("restore", "POST", "/restore", None)):
        step(f"sm missing {label}", method, f"/secrets/secret{path}?id=parity-none/x", body, expect=404)

    # --- VPC. Runs of the two APIs follow each other, so both can use the same ranges.
    step("vpc zones", "GET", "/vpc/availability-zones", exact=True, expect=200)
    step("vpc list", "GET", "/vpc/vpcs", exact=True, expect=200)
    for label, cidr in (("malformed", "x"), ("octet", "300.0.0.0/16"), ("too big", "10.0.0.0/8"), ("too small", "10.0.0.0/29"), ("empty", "")):
        step(f"vpc bad cidr {label}", "POST", "/vpc/vpcs", {"cidr": cidr}, expect=400)
    step("vpc template too small", "POST", "/vpc/vpcs", {"cidr": "10.0.0.0/25", "template": "three-tier"}, expect=400)
    step("vpc no body", "POST", "/vpc/vpcs", expect=400)
    _, made = step("vpc create", "POST", "/vpc/vpcs", {"name": "parity", "cidr": "10.66.0.5/16"}, expect=201)
    v = (made or {}).get("id", "vpc-0")
    vpc = f"/vpc/vpcs/{v}"
    step("vpc get", "GET", vpc, expect=200)
    _, sub = step("vpc subnet", "POST", f"{vpc}/subnets", {"name": "a", "cidr": "10.66.1.0/24", "availabilityZone": "us-east-1b", "autoAssignPublicIp": True}, expect=201)
    s1 = (sub or {}).get("id", "subnet-0")
    for label, cidr, code in (("overlap", "10.66.1.0/25", "CIDR_CONFLICT"), ("outside", "10.99.0.0/24", "CIDR_OUT_OF_RANGE"), ("size", "10.66.2.0/29", "VALIDATION_FAILED"), ("missing", None, "VALIDATION_FAILED")):
        step(f"vpc subnet {label} ({code})", "POST", f"{vpc}/subnets", {"cidr": cidr} if cidr else {}, expect=400)
    step("vpc subnet bad zone", "POST", f"{vpc}/subnets", {"cidr": "10.66.3.0/24", "availabilityZone": "us-east-1z"}, expect=400)
    _, gw = step("vpc igw", "POST", f"{vpc}/internet-gateway", {"name": "gw"}, expect=201)
    igw = (gw or {}).get("id", "igw-0")
    step("vpc second igw", "POST", f"{vpc}/internet-gateway", {}, expect=409)
    _, rt = step("vpc route table", "POST", f"{vpc}/route-tables", {"name": "public"}, expect=201)
    _, rt2 = step("vpc route table 2", "POST", f"{vpc}/route-tables", {}, expect=201)
    r1, r2 = ((x or {}).get("id", "rtb-0") for x in (rt, rt2))
    routes = f"/vpc/route-tables/{r1}/routes"
    step("vpc route", "POST", routes, {"destination": "0.0.0.0/0", "target": igw}, expect=204)
    step("vpc route to local range", "POST", routes, {"destination": "10.66.0.0/16", "target": igw}, expect=409)
    step("vpc route bad target", "POST", routes, {"destination": "9.0.0.0/8", "target": "x"}, expect=400)
    step("vpc route missing target", "POST", routes, {"destination": "9.0.0.0/8", "target": "igw-0123456789abcdef0"}, expect=404)
    step("vpc route bad destination", "POST", routes, {"destination": "x", "target": igw}, expect=400)
    step("vpc delete local route", "DELETE", f"{routes}?destination=10.66.0.0/16", expect=400)
    step("vpc delete missing route", "DELETE", f"{routes}?destination=8.0.0.0/8", expect=404)
    step("vpc delete route no destination", "DELETE", routes, expect=400)
    own = f"/vpc/subnets/{s1}/route-table"
    step("vpc associate", "PUT", own, {"routeTableId": r1}, expect=204)
    _, public = step("vpc public subnet", "GET", vpc, expect=200)
    step("vpc replace association", "PUT", own, {"routeTableId": r2}, expect=204)
    _, isolated = step("vpc isolated subnet", "GET", vpc, expect=200)
    step("vpc same association", "PUT", own, {"routeTableId": r2}, expect=204)
    step("vpc delete table in use", "DELETE", f"/vpc/route-tables/{r2}", expect=409)
    step("vpc association missing field", "PUT", own, {}, expect=400)
    step("vpc association bad id", "PUT", own, {"routeTableId": "x"}, expect=400)
    step("vpc back to main", "PUT", own, {"routeTableId": None}, expect=204)
    _, main = step("vpc on main table", "GET", vpc, expect=200)
    kinds = [((t or {}).get("subnets") or [{}])[0].get("kind") for t in (public, isolated, main)]
    steps.append(("vpc kinds public, isolated, isolated", 200 if kinds == ["public", "isolated", "isolated"] else 0, kinds, True, 200))
    step("vpc delete route", "DELETE", f"{routes}?destination=0.0.0.0/0", expect=204)
    groups = f"{vpc}/security-groups"
    _, g1 = step("vpc group", "POST", groups, {"name": "web", "description": "web servers"}, expect=201)
    _, g2 = step("vpc group 2", "POST", groups, {"name": "app", "description": "app"}, expect=201)
    web, app = ((x or {}).get("id", "sg-0") for x in (g1, g2))
    step("vpc group duplicate", "POST", groups, {"name": "web", "description": "x"}, expect=409)
    for label, name, description in (("no name", "", "x"), ("sg-", "sg-x", "x"), ("no description", "x", ""), ("bad name", "a|b", "x")):
        step(f"vpc group {label}", "POST", groups, {"name": name, "description": description}, expect=400)
    rules = f"/vpc/security-groups/{web}/rules"
    https = {"direction": "inbound", "protocol": "tcp", "fromPort": 443, "toPort": 443, "peer": "0.0.0.0/0", "description": "https"}
    _, rule = step("vpc rule", "POST", rules, https, expect=201)
    step("vpc rule duplicate", "POST", rules, https, expect=409)
    step("vpc rule group peer", "POST", rules, {**https, "peer": app}, expect=201)
    step("vpc rule crossing", "POST", f"/vpc/security-groups/{app}/rules", {**https, "direction": "outbound", "peer": web}, expect=201)
    step("vpc rule icmp", "POST", rules, {"direction": "inbound", "protocol": "icmp", "peer": "10.0.0.7/8"}, expect=201)
    step("vpc rule all", "POST", rules, {"direction": "outbound", "protocol": "all", "peer": "10.0.0.0/8"}, expect=201)
    for label, patch in (("port", {"toPort": 70000}), ("negative port", {"fromPort": -1}), ("order", {"fromPort": 500}), ("peer", {"peer": "anyone"}), ("cidr", {"peer": "10.0.0.300/8"})):
        step(f"vpc rule bad {label}", "POST", rules, {**https, **patch}, expect=400)
    step("vpc rule no ports", "POST", rules, {"direction": "inbound", "protocol": "udp", "peer": "0.0.0.0/0"}, expect=400)
    step("vpc rule unknown group", "POST", rules, {**https, "peer": "sg-0123456789abcdef0"}, expect=404)
    step("vpc with everything", "GET", vpc, expect=200)
    one = f"{rules}/{(rule or {}).get('id', 'sgr-0')}"
    step("vpc delete rule no direction", "DELETE", one, expect=400)
    step("vpc delete rule", "DELETE", f"{one}?direction=inbound", expect=204)
    step("vpc delete rule again", "DELETE", f"{one}?direction=inbound", expect=404)
    step("vpc delete referenced group", "DELETE", f"/vpc/security-groups/{app}", expect=409)
    default = next((g["id"] for g in (main or {}).get("securityGroups", []) if g["isDefault"]), "sg-0")
    step("vpc delete default group", "DELETE", f"/vpc/security-groups/{default}", expect=409)
    for label, method, path in (("vpc", "GET", "/vpc/vpcs/x"), ("subnet", "DELETE", "/vpc/subnets/x"), ("table", "DELETE", "/vpc/route-tables/x"), ("group", "DELETE", "/vpc/security-groups/x")):
        step(f"vpc bad id {label}", method, path, expect=400)
    for label, method, path in (("vpc", "GET", "/vpc/vpcs/vpc-0123456789abcdef0"), ("delete", "POST", "/vpc/vpcs/vpc-0123456789abcdef0/delete-next"), ("subnet", "DELETE", "/vpc/subnets/subnet-0123456789abcdef0"), ("table", "DELETE", "/vpc/route-tables/rtb-0123456789abcdef0"), ("group", "DELETE", "/vpc/security-groups/sg-0123456789abcdef0")):
        step(f"vpc missing {label}", method, path, expect=404)

    def teardown(label, vpc_id):
        for i in range(12):
            status, out = step(f"vpc delete {label} {i}", "POST", f"/vpc/vpcs/{vpc_id}/delete-next", expect=200)
            if status != 200 or out.get("done"):
                break

    teardown("simple", v)
    step("vpc gone", "GET", vpc, expect=404)
    _, made = step("vpc three-tier", "POST", "/vpc/vpcs", {"name": "parity3", "cidr": "10.67.0.0/16", "template": "three-tier"}, expect=201)
    v3 = (made or {}).get("id", "vpc-0")
    _, t3 = step("vpc three-tier topology", "GET", f"/vpc/vpcs/{v3}", expect=200)
    # IDs differ between runs; names, ranges, zones and kinds must not.
    rows = sorted([s["name"], s["cidr"], s["availabilityZone"], s["kind"], s["autoAssignPublicIp"]] for s in (t3 or {}).get("subnets", []))
    steps.append(("vpc three-tier layout", 200 if len(rows) == 6 else 0, rows, True, 200))
    teardown("three-tier", v3)
    vpcs = (step("vpc list after", "GET", "/vpc/vpcs", exact=True, expect=200)[1] or {}).get("vpcs", [])
    # The default VPC, and any VPC with instances, must be refused before anything is deleted.
    fixed = next((x["id"] for x in vpcs if x["isDefault"]), "vpc-0")
    before = call(base, "GET", f"/vpc/vpcs/{fixed}")
    step("vpc delete default refused", "POST", f"/vpc/vpcs/{fixed}/delete-next", exact=True, expect=409)
    steps.append(("vpc default untouched", 200 if call(base, "GET", f"/vpc/vpcs/{fixed}") == before else 0, None, True, 200))

    # --- EC2, in a VPC of its own
    _, catalog = step("ec2 images", "GET", "/ec2/images", exact=True, expect=200)
    step("ec2 images search", "GET", "/ec2/images?search=AL2023", exact=True, expect=200)
    step("ec2 images none", "GET", "/ec2/images?search=zzzz", exact=True, expect=200)
    step("ec2 types", "GET", "/ec2/instance-types", exact=True, expect=200)
    images = (catalog or {}).get("images", [])
    ami = (catalog or {}).get("latest") or "ami-0"
    arm = next((i["id"] for i in images if i["architecture"] == "arm64"), "ami-0")
    key = f"parity key/{sfx}"
    quoted = key.replace(" ", "%20").replace("/", "%2F")
    step("ec2 key create", "POST", "/ec2/key-pairs", {"name": key}, expect=201)
    step("ec2 key duplicate", "POST", "/ec2/key-pairs", {"name": key}, expect=409)
    step("ec2 key ed25519", "POST", "/ec2/key-pairs", {"name": f"{key}-ed", "type": "ed25519"}, expect=201)
    for label, name in (("empty", ""), ("non-ascii", "\u00e9")):
        step(f"ec2 key {label}", "POST", "/ec2/key-pairs", {"name": name}, expect=400)
    step("ec2 key list", "GET", "/ec2/key-pairs", expect=200)
    _, net = step("ec2 vpc", "POST", "/vpc/vpcs", {"name": "parity-ec2", "cidr": "10.68.0.0/16"}, expect=201)
    evpc = (net or {}).get("id", "vpc-0")
    _, net = step("ec2 subnet", "POST", f"/vpc/vpcs/{evpc}/subnets", {"cidr": "10.68.1.0/24", "availabilityZone": "us-east-1a"}, expect=201)
    esub = (net or {}).get("id", "subnet-0")
    _, net = step("ec2 group", "POST", f"/vpc/vpcs/{evpc}/security-groups", {"name": "web", "description": "web"}, expect=201)
    good = {"name": "web", "imageId": ami, "instanceType": "t3.micro", "subnetId": esub, "groupIds": [(net or {}).get("id", "sg-0")], "keyName": key, "publicIp": "on", "volumeSize": 12, "userData": "#!/bin/sh\necho \u00e9"}
    for label, patch, status in (
        ("unknown image", {"imageId": "ami-0123456789abcdef0"}, 400), ("bad image", {"imageId": "x"}, 400), ("unknown type", {"instanceType": "t9.nano"}, 400), ("bad type", {"instanceType": "t3"}, 400),
        ("wrong architecture", {"instanceType": "t4g.small"}, 400), ("arm image on x86", {"imageId": arm}, 400), ("unknown subnet", {"subnetId": "subnet-0123456789abcdef0"}, 400), ("bad subnet", {"subnetId": ""}, 400),
        ("small volume", {"volumeSize": 7}, 400), ("zero volume", {"volumeSize": 0}, 400), ("count 0", {"count": 0}, 400), ("count 21", {"count": 21}, 400), ("unknown key", {"keyName": "parity-none"}, 404),
        ("unknown group", {"groupIds": ["sg-0123456789abcdef0"]}, 404), ("bad group", {"groupIds": ["x"]}, 400), ("large user data", {"userData": "\u00e9" * 8193}, 400)):
        step(f"ec2 launch {label}", "POST", "/ec2/instances", {**good, **patch}, expect=status)
    step("ec2 launch no body", "POST", "/ec2/instances", expect=400)
    _, run = step("ec2 launch", "POST", "/ec2/instances", good, expect=201)
    i1 = ((run or {}).get("ids") or ["i-0"])[0]
    _, run = step("ec2 launch two", "POST", "/ec2/instances", {"imageId": ami, "instanceType": "t3.nano", "subnetId": esub, "publicIp": "off", "count": 2}, expect=201)
    pair = (run or {}).get("ids") or ["i-0", "i-0"]

    def settle(*wanted):
        for _ in range(40):
            states = {x["id"]: x["state"] for x in (call(base, "GET", "/ec2/instances")[1] or {}).get("instances", [])}
            if all(states.get(i) in wanted for i in (i1, *pair)):
                break
            time.sleep(0.5)

    settle("running")
    one = f"/ec2/instances/{i1}"
    _, seen = step("ec2 get", "GET", one, expect=200)
    facts = {k: (seen or {}).get(k) for k in ("name", "state", "type", "keyName", "userData", "instanceStatus", "terminationProtection")}
    steps.append(("ec2 facts", 200 if facts["userData"] == good["userData"] and (seen or {}).get("publicIp") and (seen or {}).get("volumes", [{}])[0].get("size") == 12 else 0, {**facts, "keyName": None}, True, 200))
    _, other = step("ec2 get second", "GET", f"/ec2/instances/{pair[0]}", expect=200)
    steps.append(("ec2 no public ip", 200 if (other or {}).get("publicIp") is None else 0, None, True, 200))
    step("ec2 list", "GET", "/ec2/instances", expect=200)
    step("ec2 console", "GET", f"{one}/console", expect=200)
    actions = "/ec2/instances/actions"
    step("ec2 type while running", "PATCH", f"{one}/type", {"instanceType": "t3.small"}, expect=409)
    step("ec2 reboot", "POST", actions, {"action": "reboot", "ids": [i1]}, expect=200)
    step("ec2 stop with a missing one", "POST", actions, {"action": "stop", "ids": [i1, "i-0123456789abcdef0"]}, expect=404)
    step("ec2 action none", "POST", actions, {"action": "stop", "ids": []}, expect=400)
    step("ec2 action bad id", "POST", actions, {"action": "stop", "ids": ["x"]}, expect=400)
    step("ec2 action unknown", "POST", actions, {"action": "explode", "ids": [i1]}, expect=400)
    step("ec2 stop", "POST", actions, {"action": "stop", "ids": [i1, *pair]}, expect=200)
    settle("stopped")
    _, seen = step("ec2 stopped", "GET", one, expect=200)
    steps.append(("ec2 public ip released", 200 if (seen or {}).get("publicIp") is None else 0, None, True, 200))
    step("ec2 reboot stopped", "POST", actions, {"action": "reboot", "ids": [i1]}, expect=409)
    for label, name, status in (("unknown", "t9.nano", 400), ("bad", "x", 400), ("wrong architecture", "t4g.small", 400), ("ok", "t3.small", 204)):
        step(f"ec2 change type {label}", "PATCH", f"{one}/type", {"instanceType": name}, expect=status)
    step("ec2 start", "POST", actions, {"action": "start", "ids": [i1, *pair]}, expect=200)
    settle("running")
    step("ec2 changed", "GET", one, expect=200)
    step("ec2 vpc with instances", "GET", f"/vpc/vpcs/{evpc}", expect=200)
    step("ec2 vpc delete refused", "POST", f"/vpc/vpcs/{evpc}/delete-next", expect=409)
    step("ec2 terminate", "POST", actions, {"action": "terminate", "ids": [i1, *pair]}, expect=200)
    settle("terminated")
    step("ec2 terminated", "GET", one, expect=200)
    step("ec2 start terminated", "POST", actions, {"action": "start", "ids": [i1]}, expect=409)
    for label, method, path in (("get", "GET", ""), ("console", "GET", "/console")):
        step(f"ec2 missing {label}", method, f"/ec2/instances/i-0123456789abcdef0{path}", expect=404)
        step(f"ec2 bad id {label}", method, f"/ec2/instances/x{path}", expect=400)
    step("ec2 missing type", "PATCH", "/ec2/instances/i-0123456789abcdef0/type", {"instanceType": "t3.small"}, expect=404)
    step("ec2 templates", "GET", "/ec2/launch-templates", expect=200)
    for label, tid, status in (("missing", "lt-0123456789abcdef0", 404), ("bad", "x", 400)):
        step(f"ec2 template {label}", "GET", f"/ec2/launch-templates/{tid}", expect=status)
        step(f"ec2 template launch {label}", "POST", f"/ec2/launch-templates/{tid}/launch", {"version": 1}, expect=status)
    step("ec2 template no version", "POST", "/ec2/launch-templates/lt-0/launch", {}, expect=400)
    step("ec2 key delete", "DELETE", f"/ec2/key-pairs?name={quoted}", expect=204)
    step("ec2 key delete again", "DELETE", f"/ec2/key-pairs?name={quoted}", expect=404)
    step("ec2 key delete 2", "DELETE", f"/ec2/key-pairs?name={quoted}-ed", expect=204)
    step("ec2 key delete no name", "DELETE", "/ec2/key-pairs", expect=400)
    teardown("ec2", evpc)

    # --- DynamoDB settings and PartiQL
    dt = f"parity_s_{sfx}"
    tbl = f"/dynamodb/tables/{dt}"
    step("dds create", "POST", "/dynamodb/tables", {"name": dt, "partitionKey": {"name": "pk", "type": "S"}}, expect=201)

    def active():
        for _ in range(60):
            t = call(base, "GET", tbl)[1] or {}
            if t.get("status") == "ACTIVE" and all(i["status"] in (None, "ACTIVE") for i in t.get("indexes", [])):
                break
            time.sleep(0.5)

    active()
    for i in range(3):
        step(f"dds put {i}", "PUT", f"{tbl}/items", {"item": {"pk": {"S": f"k{i}"}, "g": {"S": "x"}, "n": {"N": str(i)}}}, expect=204)
    index = {"name": "byG", "partitionKey": {"name": "g", "type": "S"}, "sortKey": {"name": "n", "type": "N"}, "projection": "KEYS_ONLY"}
    for label, patch in (("short name", {"name": "ab"}), ("bad name", {"name": "a b c"}), ("no name", {"name": ""}), ("same keys", {"sortKey": {"name": "g", "type": "S"}})):
        step(f"dds index {label}", "POST", f"{tbl}/indexes", {**index, **patch}, expect=400)
    step("dds index", "POST", f"{tbl}/indexes", index, expect=201)
    step("dds index while updating", "POST", f"{tbl}/indexes", {**index, "name": "other"}, expect=409)
    active()
    step("dds index again", "POST", f"{tbl}/indexes", index, expect=409)
    _, seen = step("dds with index", "GET", tbl, expect=200)
    steps.append(("dds index facts", 200, (seen or {}).get("indexes"), True, 200))
    step("dds query index", "POST", f"{tbl}/query", {"indexName": "byG", "partitionValue": "x"}, exact=True, expect=200)
    step("dds delete index missing", "DELETE", f"{tbl}/indexes?name=nope", expect=404)
    step("dds delete index no name", "DELETE", f"{tbl}/indexes", expect=400)
    step("dds delete index", "DELETE", f"{tbl}/indexes?name=byG", expect=204)
    active()
    step("dds ttl off", "GET", f"{tbl}/ttl", exact=True, expect=200)
    step("dds ttl no attribute", "PUT", f"{tbl}/ttl", {"enabled": True, "attribute": ""}, expect=400)
    step("dds ttl no flag", "PUT", f"{tbl}/ttl", {"attribute": "exp"}, expect=400)
    step("dds ttl on", "PUT", f"{tbl}/ttl", {"enabled": True, "attribute": "exp"}, expect=204)
    step("dds ttl is on", "GET", f"{tbl}/ttl", expect=200)
    step("dds ttl again", "PUT", f"{tbl}/ttl", {"enabled": False, "attribute": "exp"}, expect=409)
    step("dds stream missing field", "PUT", f"{tbl}/stream", {}, expect=400)
    step("dds stream on", "PUT", f"{tbl}/stream", {"viewType": "NEW_IMAGE"}, expect=204)
    active()
    step("dds stream other view", "PUT", f"{tbl}/stream", {"viewType": "KEYS_ONLY"}, expect=400)
    _, seen = step("dds with stream", "GET", tbl, expect=200)
    steps.append(("dds stream facts", 200, [(seen or {}).get(k) for k in ("streamEnabled", "streamViewType")], True, 200))
    step("dds stream off", "PUT", f"{tbl}/stream", {"viewType": None}, expect=204)
    active()
    step("dds protect no flag", "PUT", f"{tbl}/protection", {}, expect=400)
    step("dds protect", "PUT", f"{tbl}/protection", {"enabled": True}, expect=204)
    active()
    step("dds delete protected", "DELETE", tbl, expect=409)
    step("dds unprotect", "PUT", f"{tbl}/protection", {"enabled": False}, expect=204)
    active()
    run = lambda label, text, status, **more: step(f"dds sql {label}", "POST", "/dynamodb/partiql", {"statement": text, **more}, expect=status)
    run("select", f"SELECT * FROM \"{dt}\" WHERE pk = 'k1'", 200)
    _, first = run("page", f"SELECT pk FROM \"{dt}\"", 200, limit=2)
    run("next page", f"SELECT pk FROM \"{dt}\"", 200, limit=2, nextToken=(first or {}).get("nextToken"))
    run("insert", f"INSERT INTO \"{dt}\" VALUE {{'pk':'new','m':{{'x':1}}}}", 200)
    run("insert duplicate", f"INSERT INTO \"{dt}\" VALUE {{'pk':'new'}}", 409)
    run("update", f"UPDATE \"{dt}\" SET g='y' WHERE pk='new'", 200)
    step("dds sql read back", "POST", "/dynamodb/partiql", {"statement": f"SELECT * FROM \"{dt}\" WHERE pk = 'new'"}, exact=True, expect=200)
    run("delete", f"DELETE FROM \"{dt}\" WHERE pk='new'", 200)
    run("delete without key", f"DELETE FROM \"{dt}\" WHERE g='x'", 400)
    run("bad", "SELEC", 400)
    run("empty", " ", 400)
    run("no table", "SELECT * FROM \"parity_no_table\"", 404)
    step("dds sql limit", "POST", "/dynamodb/partiql", {"statement": "x", "limit": 0}, expect=400)
    for label, method, path, body in (("ttl", "GET", "/ttl", None), ("stream", "PUT", "/stream", {"viewType": None}), ("protect", "PUT", "/protection", {"enabled": True}), ("index", "POST", "/indexes", index)):
        step(f"dds missing table {label}", method, f"/dynamodb/tables/parity_no_table{path}", body, expect=404)
    step("dds drop", "DELETE", tbl, expect=204)

    # --- IAM groups, inline policies, versions and the simulator
    gu, gg, gp, gr = (f"parity-{k}-{sfx}" for k in ("gu", "gg", "gp", "gr"))
    # Keys in an unusual order: a document must come back as it was written.
    odd = json.dumps({"Version": "2012-10-17", "Statement": [{"Sid": "Z", "Resource": "*", "Effect": "Allow", "Action": ["s3:GetObject"]}]})
    deny = json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Deny", "Action": "sqs:*", "Resource": "*"}]})
    step("iamg user", "POST", "/iam/users", {"name": gu}, expect=201)
    step("iamg role", "POST", "/iam/roles", {"name": gr, "trustPolicy": json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "ec2.amazonaws.com"}, "Action": "sts:AssumeRole"}]})}, expect=201)
    _, made = step("iamg policy", "POST", "/iam/policies", {"name": gp, "document": odd}, expect=201)
    parn = (made or {}).get("arn", "")
    grp = f"/iam/groups/{gg}"
    step("iamg create", "POST", "/iam/groups", {"name": gg, "path": "/dev/"}, expect=201)
    step("iamg duplicate", "POST", "/iam/groups", {"name": gg}, expect=409)
    for label, body in (("bad name", {"name": "a b"}), ("no name", {"name": ""}), ("bad path", {"name": "x", "path": "dev"})):
        step(f"iamg {label}", "POST", "/iam/groups", body, expect=400)
    step("iamg list", "GET", "/iam/groups", expect=200)
    step("iamg add member", "POST", f"{grp}/members", {"userName": gu}, expect=204)
    step("iamg add missing member", "POST", f"{grp}/members", {"userName": "parity-no-user"}, expect=404)
    step("iamg add bad member", "POST", f"{grp}/members", {"userName": ""}, expect=400)
    step("iamg attach", "POST", f"{grp}/policies", {"policyArns": [parn]}, expect=204)
    step("iamg detach", "DELETE", f"{grp}/policies", {"policyArn": parn}, expect=204)
    step("iamg attach again", "POST", f"{grp}/policies", {"policyArns": [parn]}, expect=204)
    for kind, name in (("users", gu), ("roles", gr), ("groups", gg)):
        path = f"/iam/{kind}/{name}/inline"
        step(f"iamg inline {kind}", "PUT", path, {"name": "in", "document": odd}, expect=204)
        step(f"iamg inline replace {kind}", "PUT", path, {"name": "in", "document": deny}, expect=204)
        _, got = step(f"iamg inline read {kind}", "GET", f"/iam/{kind}/{name}", expect=200)
        steps.append((f"iamg inline text {kind}", 200, (got or {}).get("inline"), True, 200))
        step(f"iamg inline delete missing {kind}", "DELETE", f"{path}?policy=nope", expect=404)
        step(f"iamg inline delete no name {kind}", "DELETE", path, expect=400)
    for label, body in (("bad name", {"name": "a b", "document": odd}), ("not json", {"name": "in", "document": "{"}), ("no statement", {"name": "in", "document": "{}"}), ("empty", {"name": "in", "document": ""})):
        step(f"iamg inline {label}", "PUT", f"/iam/users/{gu}/inline", body, expect=400)
    step("iamg inline emulator user", "PUT", "/iam/users/emulator/inline", {"name": "in", "document": odd}, expect=409)
    step("iamg inline missing user", "PUT", "/iam/users/parity-no-user/inline", {"name": "in", "document": odd}, expect=404)
    ver = f"/iam/policies/versions?arn={parn}"
    for i in range(4):
        step(f"iamg version {i + 2}", "POST", ver, {"document": deny if i % 2 else odd}, exact=True, expect=201)
    step("iamg version limit", "POST", ver, {"document": odd}, expect=409)
    _, got = step("iamg versions", "GET", ver, expect=200)
    steps.append(("iamg version text", 200, [(v["id"], v["isDefault"], v["document"]) for v in (got or {}).get("versions", [])], True, 200))
    step("iamg version bad document", "POST", ver, {"document": "{"}, expect=400)
    step("iamg default", "PUT", ver, {"versionId": "v2"}, expect=204)
    step("iamg default missing", "PUT", ver, {"versionId": "v99"}, expect=404)
    step("iamg default bad", "PUT", ver, {"versionId": "x"}, expect=400)
    step("iamg delete default", "DELETE", f"{ver}&versionId=v2", expect=409)
    step("iamg delete version", "DELETE", f"{ver}&versionId=v1", expect=204)
    step("iamg delete version bad", "DELETE", ver, expect=400)
    managed = "/iam/policies/versions?arn=arn:aws:iam::aws:policy/ReadOnlyAccess"
    step("iamg version managed", "POST", managed, {"document": odd}, expect=409)
    for path in ("/iam/policies/versions", "/iam/policies/detail"):
        step(f"iamg no arn {path[14:]}", "GET", path, expect=400)
        step(f"iamg bad arn {path[14:]}", "GET", f"{path}?arn=x", expect=400)
    me = f"arn:aws:iam::000000000000:user/{gu}"
    ask = lambda label, body, status, **kw: step(f"iamg simulate {label}", "POST", "/iam/simulate", body, expect=status, **kw)
    _, got = ask("actions", {"principalArn": me, "actions": ["s3:GetObject", "sqs:SendMessage", "s3:PutObject"]}, 200)
    steps.append(("iamg simulate answers", 200, [(r["action"], r["decision"]) for r in (got or {}).get("results", [])], True, 200))
    ask("resources", {"principalArn": me, "actions": ["s3:GetObject"], "resources": ["arn:aws:s3:::b/k", "arn:aws:s3:::c/k"]}, 200)
    ask("missing", {"principalArn": "arn:aws:iam::000000000000:user/parity-no-user", "actions": ["s3:GetObject"]}, 404)
    for label, body in (("bad principal", {"principalArn": "x", "actions": ["s3:GetObject"]}), ("no actions", {"principalArn": me, "actions": []}), ("bad action", {"principalArn": me, "actions": ["GetObject"]}), ("bad resource", {"principalArn": me, "actions": ["s3:GetObject"], "resources": ["b"]})):
        ask(label, body, 400)
    step("iamg get", "GET", grp, expect=200)
    step("iamg remove member", "DELETE", f"{grp}/members", {"userName": gu}, expect=204)
    step("iamg add member back", "POST", f"{grp}/members", {"userName": gu}, expect=204)
    step("iamg missing", "GET", "/iam/groups/parity-no-group", expect=404)
    step("iamg delete missing", "DELETE", "/iam/groups/parity-no-group", expect=404)
    step("iamg delete", "DELETE", grp, expect=204)
    step("iamg delete user", "DELETE", f"/iam/users/{gu}", expect=204)
    step("iamg delete role", "DELETE", f"/iam/roles/{gr}", expect=204)
    step("iamg delete policy", "DELETE", f"/iam/policies/detail?arn={parn}", expect=204)

    # --- Load balancers, read only: they are compared on whatever the emulator holds (make tf-apply adds one).
    _, seen = step("elb list", "GET", "/elb/load-balancers", exact=True, expect=200)
    _, groups = step("elb groups", "GET", "/elb/target-groups", exact=True, expect=200)
    balancers = (seen or {}).get("loadBalancers", [])[:5]
    target_groups = (groups or {}).get("targetGroups", [])[:5]
    for i, lb in enumerate(balancers):
        step(f"elb detail {i}", "GET", f"/elb/load-balancers/detail?arn={lb['arn']}", exact=True, expect=200)
        step(f"elb list vpc {i}", "GET", f"/elb/load-balancers?vpc={lb['vpcId']}", exact=True, expect=200)
        step(f"elb groups vpc {i}", "GET", f"/elb/target-groups?vpc={lb['vpcId']}", exact=True, expect=200)
        _, before = step(f"elb topology {i}", "GET", f"/vpc/vpcs/{lb['vpcId']}", exact=True, expect=200)
        must(f"elb blocks vpc {i}", any(b["loadBalancerArn"] == lb["arn"] for b in (before or {}).get("blockers", [])))
        # Never on a VPC this script doesn't own: if the protection broke, this would start deleting it.
        # An instance would be refused first, and hide what is tested here.
        mine = ((before or {}).get("vpc", {}).get("name") or "").startswith("parity-")
        if mine and not (before or {}).get("instances"):
            _, refused = step(f"elb vpc delete refused {i}", "POST", f"/vpc/vpcs/{lb['vpcId']}/delete-next", exact=True, expect=409)
            must(f"elb vpc delete says why {i}", (refused or {}).get("error", {}).get("details", {}).get("networkInterfaces"))
            _, after = step(f"elb vpc after {i}", "GET", f"/vpc/vpcs/{lb['vpcId']}", exact=True, expect=200)
            must(f"elb vpc untouched {i}", before == after)
    for i, g in enumerate(target_groups):
        _, got = step(f"elb group {i}", "GET", f"/elb/target-groups/detail?arn={g['arn']}", expect=200)
        # A target's health changes by itself (60 s after its listener is created), so only the rest must be equal.
        still = {k: v for k, v in (got or {}).items() if k != "targets"}
        still["targets"] = [(t["id"], t["port"], t["availabilityZone"]) for t in (got or {}).get("targets", [])]
        steps.append((f"elb group values {i}", 200, still, True, 200))
        for t in (got or {}).get("targets", [])[:2]:
            if t["id"].startswith("i-"):
                step(f"elb groups of {t['id']}", "GET", f"/elb/target-groups?instance={t['id']}", exact=True, expect=200)
    elb_arn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:"
    for label, path, missing, wrong in (
        ("lb", "/elb/load-balancers/detail", "loadbalancer/app/parity-none/0123456789abcdef", "targetgroup/parity-none/0123456789abcdef"),
        ("tg", "/elb/target-groups/detail", "targetgroup/parity-none/0123456789abcdef", "loadbalancer/app/parity-none/0123456789abcdef"),
    ):
        step(f"elb {label} missing", "GET", f"{path}?arn={elb_arn}{missing}", expect=404)
        for name, query in (("no arn", ""), ("empty arn", "?arn="), ("bad arn", "?arn=x"), ("other arn", f"?arn={elb_arn}{wrong}"), ("long arn", f"?arn={elb_arn}{missing}0"), ("upper case", f"?arn={elb_arn}{missing.upper()}")):
            step(f"elb {label} {name}", "GET", f"{path}{query}", expect=400)
    step("elb list other vpc", "GET", "/elb/load-balancers?vpc=vpc-0123456789abcdef0", exact=True, expect=200)
    step("elb groups other instance", "GET", "/elb/target-groups?instance=i-0123456789abcdef0", exact=True, expect=200)
    for q in ("load-balancers?vpc=x", "load-balancers?vpc=", "load-balancers?vpc=i-0123456789abcdef0", "target-groups?vpc=x", "target-groups?instance=x", "target-groups?instance=", "target-groups?instance=vpc-0123456789abcdef0"):
        step(f"elb bad {q}", "GET", f"/elb/{q}", expect=400)
    return steps


def main():
    stamp = str(int(time.time()))[-6:]
    results = {name: scenario(base, f"{name}{stamp}") for name, base in BASES.items()}
    mismatches = 0
    for (label, s1, p1, exact, expect), (_, s2, p2, _, _) in zip(results["next"], results["rust"]):
        same_status = s1 == s2
        same_shape = shape(p1) == shape(p2)
        same_code = (p1 or {}).get("error", {}).get("code") == (p2 or {}).get("error", {}).get("code") if isinstance(p1, dict) and isinstance(p2, dict) else True
        same_values = not exact or p1 == p2
        expected = expect is None or s1 == s2 == expect
        ok = same_status and same_shape and same_code and same_values and expected
        mismatches += not ok
        mark = "OK  " if ok else "DIFF"
        print(f"{mark} {label:32} next={s1} rust={s2}")
        if not ok:
            print("     next:", json.dumps(shape(p1))[:400])
            print("     rust:", json.dumps(shape(p2))[:400])
            if not expected:
                print("     expected status:", expect)
            if not same_values:
                print("     values:", json.dumps(p1)[:400], "|", json.dumps(p2)[:400])
            if not same_code:
                print("     codes:", (p1 or {}).get("error"), "|", (p2 or {}).get("error"))
    print(f"\n{len(results['next'])} steps, {mismatches} mismatches")
    sys.exit(1 if mismatches else 0)


if __name__ == "__main__":
    main()
