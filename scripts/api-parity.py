"""API parity check: runs one scenario against the Next.js and Rust APIs and compares them.

Both APIs must give the same HTTP status, error code and JSON shape (keys and value types) for every step.
Steps marked exact=True must also return the same values; steps with expect= must have that status, so the
two APIs can't agree on a wrong answer.
Each API gets its own resource names, so the runs don't interfere.

Usage: make parity   (needs the console on :3000 and the Rust API on :8080, for example `make web-rust`)
       NEXT_API=... RUST_API=... python3 scripts/api-parity.py
"""

import base64
import datetime
import hashlib
import hmac
import io
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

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


def aws(service, method, path, body, target=None, xml=None):
    """A signed call straight to the emulator, for what the console's API can't create yet.

    `body` is a dict: form fields of a query API for "POST /", JSON otherwise, or with a `target`
    (the operation of a JSON API). `xml`: the body of a REST-XML API (Route 53). Returns (status, text).
    """
    port = os.environ.get("EMULATOR_PORT", "9297")
    files = os.environ.get("EMULATOR_FILES_DIR", os.path.expanduser(f"~/.aws/emulator/{port}"))
    with open(f"{files}/emulator_credentials") as f:
        keys = dict(line.replace(" ", "").strip().split("=", 1) for line in f if "=" in line)
    query = path == "/" and not target
    data = xml.encode() if xml is not None else (urllib.parse.urlencode(body) if query else json.dumps(body) if body else "").encode()
    now = datetime.datetime.now(datetime.timezone.utc)
    stamp, day, host = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d"), f"127.0.0.1:{port}"
    digest = lambda b: hashlib.sha256(b).hexdigest()
    sign = lambda key, text: hmac.new(key, text.encode(), hashlib.sha256).digest()
    canonical = f"{method}\n{path}\n\nhost:{host}\nx-amz-date:{stamp}\n\nhost;x-amz-date\n{digest(data)}"
    scope = f"{day}/us-east-1/{service}/aws4_request"
    key = f"AWS4{keys['aws_secret_access_key']}".encode()
    for part in (day, "us-east-1", service, "aws4_request"):
        key = sign(key, part)
    signature = sign(key, f"AWS4-HMAC-SHA256\n{stamp}\n{scope}\n{digest(canonical.encode())}").hex()
    headers = {
        "Content-Type": "application/xml" if xml is not None else "application/x-www-form-urlencoded" if query else f"application/x-amz-json-{'1.0' if service in ('dynamodb', 'states') else '1.1'}" if target else "application/json",
        **({"X-Amz-Target": target} if target else {}),
        "X-Amz-Date": stamp,
        "Authorization": f"AWS4-HMAC-SHA256 Credential={keys['aws_access_key_id']}/{scope}, SignedHeaders=host;x-amz-date, Signature={signature}",
    }
    req = urllib.request.Request(f"https://{host}{path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context(cafile=f"{files}/ca.pem")) as res:
            return res.status, res.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def zipped(files):
    """A zip of these files, written once with fixed times so both APIs send the same bytes."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0)), text)
    return out.getvalue()


PY_ECHO = zipped({"app.py": "import json, os\n\ndef handler(e, c):\n    print('EVENT', json.dumps(e))\n    return {'echo': e, 'mode': os.environ.get('MODE')}\n"})
PY_V2 = zipped({"app.py": "def handler(e, c):\n    return {'v': 2}\n"})
PY_ERROR = zipped({"app.py": "def handler(e, c):\n    raise ValueError('bad order')\n"})
PY_ELSEWHERE = zipped({"main.py": "def handler(e, c):\n    return 1\n"})
NODE = zipped({"src/index.mjs": "export const handler = async (e) => ({ node: true, got: e });\n"})


def shape(value):
    """Keys and value types, recursively; lists are described by their first element."""
    if isinstance(value, dict):
        return {k: shape(v) for k, v in sorted(value.items())}
    if isinstance(value, list):
        return [shape(value[0])] if value else []
    if value is None:
        return "null"
    return type(value).__name__


def epic19(base, sfx, step, must, steps, full):
    """Epic 19: SNS, Kinesis and KMS. What the console says about deliveries is checked against what arrives.

    Each API makes its own topics, queues, streams and keys (named with `sfx`), so values are compared after
    `norm`: the suffix, generated IDs, sequence numbers, ciphertexts, iterators and times.
    """
    acc = "000000000000"
    port = os.environ.get("EMULATOR_PORT", "9297")
    n = f"p19-{sfx}"
    sq = lambda action, **f: aws("sqs", "POST", "/", f, f"AmazonSQS.{action}")
    km = lambda action, **f: aws("kms", "POST", "/", f, f"TrentService.{action}")
    ks = lambda action, **f: aws("kinesis", "POST", "/", f, f"Kinesis_20131202.{action}")
    sn = lambda action, **f: aws("sns", "POST", "/", {"Action": action, "Version": "2010-03-31", **f})
    qarn = lambda q: f"arn:aws:sqs:us-east-1:{acc}:{q}"
    qurl = lambda q: f"https://127.0.0.1:{port}/{acc}/{q}"
    tarn = lambda t: f"arn:aws:sns:us-east-1:{acc}:{t}"
    enc = urllib.parse.quote

    def norm(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r"\d{20,}", "SEQ", text)
        text = re.sub(r"\b[0-9a-f]{64}\b", "MATERIAL", text)
        text = re.sub(r'"(nextIterator|ciphertext|plaintext|messageId)": "[^"]*"', r'"\1": "OPAQUE"', text)
        return text

    def alike(label, method, path, body=None, expect=200):
        _, got = step(label, method, path, body, expect=expect)
        steps.append((f"{label} values", 200, norm(got), True, 200))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        _, got = step(label, method, path, body, expect=status)
        steps.append((f"{label} values", 200, norm(got), True, 200))
        if code:
            must(f"{label} code", (got or {}).get("error", {}).get("code") == code)
        return got or {}

    def waiting(q):
        _, text = sq("GetQueueAttributes", QueueUrl=qurl(q), AttributeNames=["ApproximateNumberOfMessages"])
        return int((json.loads(text or "{}").get("Attributes") or {}).get("ApproximateNumberOfMessages", 0))

    def arrives(q, wanted):
        for _ in range(16 if wanted else 6):
            if waiting(q):
                return True
            time.sleep(0.25)
        return False

    def no_store(path, body):
        req = urllib.request.Request(base + path, data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.headers.get("Cache-Control") == "no-store"
        except urllib.error.HTTPError:
            return False

    # --- KMS keys: one SNS may use, one it may not (the default policy), one disabled, one for the console's crypto.
    root = {"Sid": "root", "Effect": "Allow", "Principal": {"AWS": f"arn:aws:iam::{acc}:root"}, "Action": "kms:*", "Resource": "*"}
    for_sns = {"Sid": "sns", "Effect": "Allow", "Principal": {"Service": "sns.amazonaws.com"}, "Action": ["kms:GenerateDataKey*", "kms:Decrypt"], "Resource": "*"}
    keys = {}
    for k, policy in (("allows", [root, for_sns]), ("refuses", None), ("disabled", [root, for_sns]), ("crypto", None)):
        extra = {"Policy": json.dumps({"Version": "2012-10-17", "Statement": policy})} if policy else {}
        _, text = km("CreateKey", Description=f"parity {k}", Tags=[{"TagKey": "parity", "TagValue": k}], **extra)
        keys[k] = (json.loads(text or "{}").get("KeyMetadata") or {}).get("KeyId", "")
        km("CreateAlias", AliasName=f"alias/{n}-{k}", TargetKeyId=keys[k])
    must("p19 keys made", all(keys.values()))
    km("DisableKey", KeyId=keys["disabled"])

    # --- Queues for the delivery check.
    allow_topic = lambda q, topic: json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "sns.amazonaws.com"}, "Action": "sqs:SendMessage", "Resource": qarn(q), "Condition": {"ArnEquals": {"aws:SourceArn": tarn(topic)}}}]})
    t, f = f"{n}-t", f"{n}-f.fifo"
    queues = {
        "open": {"Policy": allow_topic(f"{n}-open", t)},
        "plain": {},
        "dlq": {"Policy": allow_topic(f"{n}-dlq", t)},
        "kallows": {"Policy": allow_topic(f"{n}-kallows", t), "KmsMasterKeyId": keys["allows"]},
        "krefuses": {"Policy": allow_topic(f"{n}-krefuses", t), "KmsMasterKeyId": f"alias/{n}-refuses"},
        "kdisabled": {"Policy": allow_topic(f"{n}-kdisabled", t), "KmsMasterKeyId": keys["disabled"]},
        "kaws": {"Policy": allow_topic(f"{n}-kaws", t), "KmsMasterKeyId": "alias/aws/sqs"},
    }
    for q, attributes in queues.items():
        must(f"p19 queue {q} made", sq("CreateQueue", QueueName=f"{n}-{q}", Attributes=attributes)[0] == 200)

    # --- Topics and subscriptions.
    must("p19 topic made", sn("CreateTopic", Name=t, **{"Tags.member.1.Key": "parity", "Tags.member.1.Value": sfx, "Attributes.entry.1.key": "DisplayName", "Attributes.entry.1.value": "Parity"})[0] == 200)
    must("p19 fifo topic made", sn("CreateTopic", Name=f, **{"Attributes.entry.1.key": "FifoTopic", "Attributes.entry.1.value": "true", "Attributes.entry.2.key": "ContentBasedDeduplication", "Attributes.entry.2.value": "true"})[0] == 200)
    subs = {}
    endpoints = [(q, "sqs", qarn(f"{n}-{q}")) for q in ("open", "plain", "kallows", "krefuses", "kdisabled", "kaws")]
    endpoints += [("gone", "sqs", qarn(f"{n}-gone")), ("mail", "email", f"{n}@example.com"), ("fn", "lambda", f"arn:aws:lambda:us-east-1:{acc}:function:{n}-none")]
    for label, protocol, endpoint in endpoints:
        _, text = sn("Subscribe", TopicArn=tarn(t), Protocol=protocol, Endpoint=endpoint)
        found = re.search(r"<SubscriptionArn>(.*?)</SubscriptionArn>", text or "")
        subs[label] = found[1] if found else ""
    must("p19 subscribed", all(subs[k].startswith("arn:") for k in subs if k != "mail"))
    sn("SetSubscriptionAttributes", SubscriptionArn=subs["plain"], AttributeName="RedrivePolicy", AttributeValue=json.dumps({"deadLetterTargetArn": qarn(f"{n}-dlq")}))
    _, text = sn("Subscribe", TopicArn=tarn(f), Protocol="sqs", Endpoint=qarn(f"{n}-open"))
    fifo_sub = (re.search(r"<SubscriptionArn>(.*?)</SubscriptionArn>", text or "") or [None, ""])[1]

    # Lists hold other runs' topics: shapes, and this run's topics.
    _, listed = step("sns topics", "GET", "/sns/topics", expect=200)
    mine = [x for x in (listed or {}).get("topics", []) if x["name"].startswith(n)]
    steps.append(("sns topics values", 200, norm(mine), True, 200))
    must("sns topics listed", [(x["name"], x["fifo"], x["confirmed"]) for x in mine] == [(f, True, 1), (t, False, 8)])
    d = alike("sns topic", "GET", f"/sns/topics/detail?arn={enc(tarn(t))}")
    check = {s["endpoint"].split(":")[-1].split("@")[0].replace(f"{n}-", ""): s for s in d.get("subscriptions", [])}
    access = lambda k: (check.get(k, {}).get("check") or {}).get("access")
    key = lambda k: ((check.get(k, {}).get("check") or {}).get("key") or {}).get("access")
    must("sns no queue policy refused", access("plain") == "refused")
    must("sns dead letter with a policy", (check["plain"]["deadLetterQueueArn"], check["plain"]["check"]["deadLetterAccess"]) == (qarn(f"{n}-dlq"), "allowed"))
    must("sns queue policy allowed", (access("open"), key("open")) == ("allowed", None))
    must("sns key allows sns", (access("kallows"), key("kallows")) == ("allowed", "allowed"))
    must("sns key refuses sns", key("krefuses") == "refused" and check["krefuses"]["check"]["key"]["id"] == f"alias/{n}-refuses")
    must("sns key disabled", key("kdisabled") == "disabled")
    must("sns aws managed key", key("kaws") in ("aws-managed", "missing"))
    must("sns missing queue", (access("gone"), key("gone")) == ("missing", None))
    must("sns missing function", access("none") == "missing")
    mail = [s for s in d.get("subscriptions", []) if s["protocol"] == "email"]
    must("sns email pending", [(s["arn"], s["pending"], s["check"]) for s in mail] == [(None, True, None)])
    must("sns topic tags", d.get("tags") == [{"key": "parity", "value": sfx}] and d.get("displayName") == "Parity")
    must("sns counts before", full or d.get("counts") == {"published": None, "delivered": None, "failed": None})
    # A function: no permission, then one for this topic. The topic is never published to, so the function never
    # runs (a function that ran keeps emulator memory).
    iam_ = lambda action, **x: aws("iam", "POST", "/", {"Action": action, "Version": "2010-05-08", **x})
    lam = lambda method, path, body=None: aws("lambda", method, path, body)
    fn, quiet = f"{n}-fn", f"{n}-quiet"
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    iam_("CreateRole", RoleName=fn, AssumeRolePolicyDocument=json.dumps(trust))
    made = lam("POST", "/2015-03-31/functions", {"FunctionName": fn, "Runtime": "python3.12", "Handler": "app.handler", "Role": f"arn:aws:iam::{acc}:role/{fn}", "Code": {"ZipFile": base64.b64encode(PY_V2).decode()}})
    must("p19 function made", made[0] in (200, 201))
    must("p19 quiet topic made", sn("CreateTopic", Name=quiet)[0] == 200)
    sn("Subscribe", TopicArn=tarn(quiet), Protocol="lambda", Endpoint=f"arn:aws:lambda:us-east-1:{acc}:function:{fn}")
    fn_access = lambda: [((s.get("check") or {}).get("access")) for s in (call(base, "GET", f"/sns/topics/detail?arn={enc(tarn(quiet))}")[1] or {}).get("subscriptions", [])]
    alike("sns function without permission", "GET", f"/sns/topics/detail?arn={enc(tarn(quiet))}")
    must("sns function without permission refused", fn_access() == ["refused"])
    lam("POST", f"/2015-03-31/functions/{fn}/policy", {"StatementId": "sns", "Action": "lambda:InvokeFunction", "Principal": "sns.amazonaws.com", "SourceArn": tarn(quiet)})
    alike("sns function with permission", "GET", f"/sns/topics/detail?arn={enc(tarn(quiet))}")
    must("sns function with permission allowed", fn_access() == ["allowed"])
    sn("DeleteTopic", TopicArn=tarn(quiet))
    lam("DELETE", f"/2015-03-31/functions/{fn}")
    iam_("DeleteRole", RoleName=fn)
    alike("sns fifo topic", "GET", f"/sns/topics/detail?arn={enc(tarn(f))}")
    refused("sns missing topic", "GET", f"/sns/topics/detail?arn={enc(tarn(n + '-none'))}", status=404, code="TOPIC_NOT_FOUND")
    refused("sns bad topic arn", "GET", "/sns/topics/detail?arn=nope", code="VALIDATION_FAILED")
    refused("sns no topic arn", "GET", "/sns/topics/detail", code="VALIDATION_FAILED")

    # Publish, then what arrived must be what the check said.
    attrs = [{"name": "kind", "type": "String", "value": "order"}, {"name": "total", "type": "Number", "value": " 42 "}]
    got = alike("sns publish", "POST", "/sns/publish", {"topicArn": tarn(t), "message": "hello", "subject": "Hi", "attributes": attrs})
    must("sns published", bool(got.get("messageId")) and got.get("sequenceNumber") is None)
    for q, wanted in (("open", True), ("kallows", True), ("plain", False), ("krefuses", False), ("kdisabled", False), ("dlq", True)):
        must(f"sns delivery to {q} is as said", arrives(f"{n}-{q}", wanted) == wanted)
    refused("sns fifo without group", "POST", "/sns/publish", {"topicArn": tarn(f), "message": "m"}, code="INVALID_MESSAGE")
    got = alike("sns fifo with group", "POST", "/sns/publish", {"topicArn": tarn(f), "message": "m", "groupId": "g1"})
    must("sns fifo sequence number", bool(got.get("sequenceNumber")))
    refused("sns publish unknown topic", "POST", "/sns/publish", {"topicArn": tarn(n + "-none"), "message": "m"}, status=404, code="TOPIC_NOT_FOUND")
    bad = [
        ("arn", {"topicArn": "x", "message": "m"}), ("empty", {"topicArn": tarn(t), "message": ""}), ("nothing", None), ("list", []),
        ("same names", {"topicArn": tarn(t), "message": "m", "attributes": [attrs[0], attrs[0]]}),
        ("number", {"topicArn": tarn(t), "message": "m", "attributes": [{"name": "n", "type": "Number", "value": "x"}]}),
        ("reserved", {"topicArn": tarn(t), "message": "m", "attributes": [{"name": "AWS.x", "type": "String", "value": "v"}]}),
        ("type", {"topicArn": tarn(t), "message": "m", "attributes": [{"name": "n", "type": "Binary", "value": "v"}]}),
        ("many", {"topicArn": tarn(t), "message": "m", "attributes": [{"name": f"a{i}", "type": "String", "value": "v"} for i in range(11)]}),
        ("subject", {"topicArn": tarn(t), "message": "m", "subject": "a\nb"}), ("group", {"topicArn": tarn(f), "message": "m", "groupId": "a b"}),
        ("big", {"topicArn": tarn(t), "message": "x" * (256 * 1024), "subject": "s"}),
    ]
    for label, body in bad:
        refused(f"sns publish bad {label}", "POST", "/sns/publish", body, code="VALIDATION_FAILED")
    if not full:
        counted = lambda: (call(base, "GET", f"/sns/topics/detail?arn={enc(tarn(t))}")[1] or {}).get("counts", {})
        must("sns counts after", any((counted().get("published") or 0) >= 1 or time.sleep(0.5) for _ in range(30)))

    # Change a subscription, then remove it.
    sub = subs["open"]
    alike("sns update", "PUT", "/sns/subscriptions", {"arn": sub, "raw": True, "filterPolicy": json.dumps({"kind": ["order"]}), "filterPolicyScope": "MessageAttributes", "deadLetterQueueArn": qarn(f"{n}-dlq")})
    d = call(base, "GET", f"/sns/topics/detail?arn={enc(tarn(t))}")[1] or {}
    s = next((x for x in d.get("subscriptions", []) if x["arn"] == sub), {})
    must("sns update applied", (s.get("raw"), s.get("filterPolicy"), s.get("deadLetterQueueArn")) == (True, json.dumps({"kind": ["order"]}), qarn(f"{n}-dlq")))
    alike("sns remove filter", "PUT", "/sns/subscriptions", {"arn": sub, "filterPolicy": "", "raw": False})
    refused("sns invalid filter policy", "PUT", "/sns/subscriptions", {"arn": sub, "filterPolicy": json.dumps({"kind": "order"})}, code="INVALID_MESSAGE")
    refused("sns nothing to change", "PUT", "/sns/subscriptions", {"arn": sub}, code="VALIDATION_FAILED")
    refused("sns filter not an object", "PUT", "/sns/subscriptions", {"arn": sub, "filterPolicy": "[1]"}, code="VALIDATION_FAILED")
    refused("sns bad scope", "PUT", "/sns/subscriptions", {"arn": sub, "filterPolicyScope": "Body"}, code="VALIDATION_FAILED")
    unknown = f"{tarn(t)}:00000000-0000-0000-0000-000000000000"
    refused("sns update unknown", "PUT", "/sns/subscriptions", {"arn": unknown, "raw": True}, status=404, code="SUBSCRIPTION_NOT_FOUND")
    step("sns unsubscribe", "DELETE", f"/sns/subscriptions?arn={enc(fifo_sub)}", expect=204)
    refused("sns unsubscribe again", "DELETE", f"/sns/subscriptions?arn={enc(fifo_sub)}", status=404, code="SUBSCRIPTION_NOT_FOUND")
    refused("sns unsubscribe bad arn", "DELETE", "/sns/subscriptions?arn=x", code="VALIDATION_FAILED")

    # --- Kinesis: a stream resharded from 1 to 2 shards (one closed, two children), and an on-demand one.
    st, od = f"{n}-s", f"{n}-od"
    summary = lambda name: (json.loads(ks("DescribeStreamSummary", StreamName=name)[1] or "{}").get("StreamDescriptionSummary") or {})
    active = lambda name: any(summary(name).get("StreamStatus") == "ACTIVE" or time.sleep(0.25) for _ in range(80))
    must("kin stream made", ks("CreateStream", StreamName=st, ShardCount=1)[0] == 200 and active(st))
    must("kin on-demand made", ks("CreateStream", StreamName=od, StreamModeDetails={"StreamMode": "ON_DEMAND"})[0] == 200 and active(od))
    ks("AddTagsToStream", StreamName=st, Tags={"parity": sfx})
    ks("AddTagsToStream", StreamName=od, Tags={"parity19": sfx})
    alike("kin put", "POST", "/kinesis/put", {"stream": st, "partitionKey": "a", "data": "first"})
    must("kin resharded", ks("UpdateShardCount", StreamName=st, TargetShardCount=2, ScalingType="UNIFORM_SCALING")[0] == 200 and active(st))
    _, listed = step("kin streams", "GET", "/kinesis/streams", expect=200)
    mine = [x for x in (listed or {}).get("streams", []) if x["name"].startswith(n)]
    steps.append(("kin streams values", 200, norm(mine), True, 200))
    must("kin streams listed", [(x["name"], x["mode"]) for x in mine] == [(od, "on-demand"), (st, "provisioned")])
    d = alike("kin stream", "GET", f"/kinesis/streams/detail?name={st}")
    shards = d.get("shards", [])
    must("kin closed shard with children", [(x["id"], x["open"], x["parent"]) for x in shards] == [("shardId-000000000000", False, None), ("shardId-000000000001", True, "shardId-000000000000"), ("shardId-000000000002", True, "shardId-000000000000")])
    must("kin stream tags", d.get("tags") == [{"key": "parity", "value": sfx}])
    refused("kin missing stream", "GET", f"/kinesis/streams/detail?name={n}-none", status=404, code="STREAM_NOT_FOUND")
    refused("kin bad stream name", "GET", "/kinesis/streams/detail?name=a%20b", code="VALIDATION_FAILED")
    # The second child takes the upper half of the hash keys.
    put = alike("kin put explicit hash key", "POST", "/kinesis/put", {"stream": st, "partitionKey": "b", "data": "second", "explicitHashKey": "340282366920938463463374607431768211455"})
    must("kin explicit hash key picks the shard", put.get("shardId") == "shardId-000000000002")
    second = put.get("sequenceNumber", "0")
    alike("kin put utf8", "POST", "/kinesis/put", {"stream": st, "partitionKey": "b", "data": "hé ☃", "explicitHashKey": "340282366920938463463374607431768211455"})
    read = lambda body: {"stream": st, "limit": 10, **body}
    got = alike("kin read closed shard", "POST", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "TRIM_HORIZON"}))
    must("kin closed shard ends", ([r["text"] for r in got.get("records", [])], got.get("ended"), got.get("childShards"), got.get("nextIterator")) == (["first"], True, ["shardId-000000000001", "shardId-000000000002"], None))
    got = alike("kin read trim horizon", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "TRIM_HORIZON"}))
    must("kin trim horizon", [r["text"] for r in got.get("records", [])] == ["second", "hé ☃"] and got.get("caughtUp") is True and got.get("nextIterator"))
    got = alike("kin read at sequence number", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "AT_SEQUENCE_NUMBER", "sequenceNumber": second}))
    must("kin at sequence number", [r["text"] for r in got.get("records", [])] == ["second", "hé ☃"])
    got = alike("kin read after sequence number", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "AFTER_SEQUENCE_NUMBER", "sequenceNumber": second}))
    must("kin after sequence number", [r["text"] for r in got.get("records", [])] == ["hé ☃"])
    got = alike("kin read at timestamp", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "AT_TIMESTAMP", "timestamp": "2020-01-01T07:00:00+07:00"}))
    must("kin at timestamp", len(got.get("records", [])) == 2)
    got = alike("kin read limit", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "TRIM_HORIZON", "limit": 1}))
    must("kin limit", len(got.get("records", [])) == 1 and got.get("caughtUp") is False)
    # LATEST, then going on from its iterator finds what was put in between.
    got = alike("kin read latest", "POST", "/kinesis/read", read({"shard": "shardId-000000000001", "position": "LATEST"}))
    must("kin latest is empty", got.get("records") == [] and got.get("caughtUp") is True and bool(got.get("nextIterator")))
    alike("kin put low", "POST", "/kinesis/put", {"stream": st, "partitionKey": "c", "data": "third", "explicitHashKey": "0"})
    got = alike("kin read from iterator", "POST", "/kinesis/read", read({"shard": "shardId-000000000001", "position": "LATEST", "iterator": got.get("nextIterator") or "missing"}))
    must("kin iterator goes on", [r["text"] for r in got.get("records", [])] == ["third"])
    refused("kin read bogus iterator", "POST", "/kinesis/read", read({"shard": "shardId-000000000001", "position": "LATEST", "iterator": "bogus"}), code="INVALID_POSITION")
    refused("kin read missing shard", "POST", "/kinesis/read", read({"shard": "shardId-000000000099", "position": "TRIM_HORIZON"}), status=404, code="SHARD_NOT_FOUND")
    refused("kin read missing stream", "POST", "/kinesis/read", {"stream": f"{n}-none", "shard": "shardId-000000000000", "position": "TRIM_HORIZON"}, status=404, code="STREAM_NOT_FOUND")
    refused("kin read unknown sequence number", "POST", "/kinesis/read", read({"shard": "shardId-000000000002", "position": "AT_SEQUENCE_NUMBER", "sequenceNumber": "1"}), code="INVALID_POSITION")
    refused("kin put missing stream", "POST", "/kinesis/put", {"stream": f"{n}-none", "partitionKey": "a", "data": "x"}, status=404, code="STREAM_NOT_FOUND")
    for label, path, body in (
        ("put no key", "/kinesis/put", {"stream": st, "partitionKey": "", "data": "x"}),
        ("put hash key", "/kinesis/put", {"stream": st, "partitionKey": "a", "data": "x", "explicitHashKey": "abc"}),
        ("put big hash key", "/kinesis/put", {"stream": st, "partitionKey": "a", "data": "x", "explicitHashKey": "340282366920938463463374607431768211456"}),
        ("put nothing", "/kinesis/put", None),
        ("read no sequence number", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "AT_SEQUENCE_NUMBER"})),
        ("read no time", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "AT_TIMESTAMP", "limit": 0})),
        ("read bad time", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "AT_TIMESTAMP", "timestamp": "2026-12-07"})),
        ("read position", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "OLDEST"})),
        ("read limit", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "LATEST", "limit": 1.5})),
        ("read empty iterator", "/kinesis/read", read({"shard": "shardId-000000000000", "position": "LATEST", "iterator": ""})),
        ("update nothing", "/kinesis/streams", {"name": st}),
        ("update limits", "/kinesis/streams", {"name": st, "shards": 0, "retentionHours": 23}),
    ):
        refused(f"kin bad {label}", "PUT" if path == "/kinesis/streams" else "POST", path, body, code="VALIDATION_FAILED")
    refused("kin update on-demand shards", "PUT", "/kinesis/streams", {"name": od, "shards": 3}, code="AWS_VALIDATION_ERROR")
    alike("kin update retention", "PUT", "/kinesis/streams", {"name": st, "retentionHours": 48})
    alike("kin update shards", "PUT", "/kinesis/streams", {"name": st, "shards": 3})
    must("kin updated", summary(st).get("RetentionPeriodHours") == 48 and active(st) and summary(st).get("OpenShardCount") == 3)
    refused("kin update missing", "PUT", "/kinesis/streams", {"name": f"{n}-none", "retentionHours": 48}, status=404, code="STREAM_NOT_FOUND")
    # M0: an on-demand stream's fact has no shards (AWS manages them; the emulator says 4).
    for _ in range(40):
        if call(base, "GET", f"/tags/resources?key=parity19&value={sfx}")[1].get("resources"):
            break
        time.sleep(0.5)
    design = alike("tags on-demand design", "GET", f"/tags/design?key=parity19&value={sfx}")
    must("tags on-demand shards 0", [x.get("fact") for x in design.get("nodes", [])] == [{"kind": "stream", "mode": "on-demand", "shards": 0, "retentionHours": 24}])
    alike("tags on-demand cost", "GET", f"/tags/cost?key=parity19&value={sfx}")

    # --- KMS.
    alias = f"alias/{n}-crypto"
    _, listed = step("kms keys", "GET", "/kms/keys", expect=200)
    mine = [x for x in (listed or {}).get("keys", []) if any(a.startswith(f"alias/{n}") for a in x["aliases"])]
    steps.append(("kms keys values", 200, norm(mine), True, 200))
    must("kms keys listed", [(x["aliases"], x["state"], x["rotation"]) for x in mine] == [([f"alias/{n}-allows"], "Enabled", False), ([alias], "Enabled", False), ([f"alias/{n}-disabled"], "Disabled", False), ([f"alias/{n}-refuses"], "Enabled", False)])
    d = alike("kms key", "GET", f"/kms/keys/detail?id={alias}")
    must("kms key details", (d.get("manager"), d.get("tags"), d.get("encryptionAlgorithms")) == ("CUSTOMER", [{"key": "parity", "value": "crypto"}], ["SYMMETRIC_DEFAULT"]) and bool(d.get("policy")))
    alike("kms key by id", "GET", f"/kms/keys/detail?id={keys['crypto']}")
    users = alike("kms used by", "GET", f"/kms/keys/used-by?id={keys['allows']}")
    must("kms used by queue", users.get("users") == [{"service": "SQS", "type": "Queue", "name": f"{n}-kallows", "href": f"/sqs/{n}-kallows"}] and users.get("unreadable") == [])
    users = alike("kms used by alias", "GET", f"/kms/keys/used-by?id=alias/{n}-refuses")
    must("kms used by alias name", [u["name"] for u in users.get("users", [])] == [f"{n}-krefuses"])
    # A secret without a key uses aws/secretsmanager: the AWS managed key lists it (other secrets too).
    sm = lambda action, **x: aws("secretsmanager", "POST", "/", x, f"secretsmanager.{action}")
    sm("CreateSecret", Name=f"{n}-secret", SecretString="x", ClientRequestToken=uuid.uuid4().hex)
    _, users = step("kms used by aws managed", "GET", "/kms/keys/used-by?id=alias/aws/secretsmanager", expect=200)
    must("kms implied aws managed key", {"service": "Secrets Manager", "type": "Secret", "name": f"{n}-secret"} in [{k: u[k] for k in ("service", "type", "name")} for u in (users or {}).get("users", [])])
    context = {"order": "42", "who": "parity"}
    enc_ = alike("kms encrypt", "POST", "/kms/encrypt", {"keyId": alias, "plaintext": "s3cret hé", "context": context})
    must("kms encrypt no-store", no_store("/kms/encrypt", {"keyId": alias, "plaintext": "x"}))
    cipher = enc_.get("ciphertext", "")
    got = alike("kms decrypt", "POST", "/kms/decrypt", {"ciphertext": f" {cipher} ", "context": context})
    must("kms round trip", (got.get("text"), got.get("keyArn", "").endswith(keys["crypto"])) == ("s3cret hé", True))
    must("kms decrypt no-store", no_store("/kms/decrypt", {"ciphertext": cipher, "context": context}))
    refused("kms wrong context", "POST", "/kms/decrypt", {"ciphertext": cipher, "context": {"order": "43", "who": "parity"}}, code="INVALID_CIPHERTEXT")
    refused("kms no context", "POST", "/kms/decrypt", {"ciphertext": cipher}, code="INVALID_CIPHERTEXT")
    refused("kms not a ciphertext", "POST", "/kms/decrypt", {"ciphertext": "QUJDRA=="}, code="INVALID_CIPHERTEXT")
    got = alike("kms data key", "POST", "/kms/data-key", {"keyId": alias, "context": context})
    must("kms data key 256", got.get("bytes") == 32 and len(base64.b64decode(got.get("plaintext", ""))) == 32)
    got = alike("kms data key 128", "POST", "/kms/data-key", {"keyId": keys["crypto"], "spec": "AES_128"})
    must("kms data key 128 bytes", got.get("bytes") == 16)
    must("kms data key no-store", no_store("/kms/data-key", {"keyId": alias}))
    alike("kms disable", "POST", "/kms/keys/state", {"id": alias, "enabled": False})
    refused("kms encrypt disabled", "POST", "/kms/encrypt", {"keyId": alias, "plaintext": "x"}, code="KEY_DISABLED")
    refused("kms decrypt disabled", "POST", "/kms/decrypt", {"ciphertext": cipher, "context": context}, code="KEY_DISABLED")
    alike("kms enable", "POST", "/kms/keys/state", {"id": alias, "enabled": True})
    alike("kms rotation on", "POST", "/kms/keys/rotation", {"id": alias, "enabled": True, "periodDays": 90})
    d = alike("kms key rotating", "GET", f"/kms/keys/detail?id={alias}")
    must("kms rotation shown", (d.get("rotation"), d.get("rotationPeriodDays"), bool(d.get("nextRotation"))) == (True, 90, True))
    alike("kms rotate now", "POST", "/kms/keys/rotate", {"id": alias})
    must("kms rotated", any(call(base, "GET", f"/kms/keys/detail?id={alias}")[1].get("rotations") or time.sleep(0.25) for _ in range(40)))
    d = alike("kms key rotated", "GET", f"/kms/keys/detail?id={alias}")
    got = alike("kms old ciphertext after rotation", "POST", "/kms/decrypt", {"ciphertext": cipher, "context": context})
    must("kms old ciphertext decrypts", got.get("text") == "s3cret hé")
    alike("kms rotation off", "POST", "/kms/keys/rotation", {"id": keys["crypto"], "enabled": False})
    got = alike("kms schedule deletion", "POST", "/kms/keys/deletion", {"id": alias, "days": 7})
    must("kms deletion date", bool(got.get("deletionDate")) and got.get("id") == keys["crypto"])
    refused("kms encrypt pending deletion", "POST", "/kms/encrypt", {"keyId": alias, "plaintext": "x"}, code="KEY_PENDING_DELETION")
    d = alike("kms key pending deletion", "GET", f"/kms/keys/detail?id={alias}")
    must("kms pending deletion shown", (d.get("state"), d.get("rotation"), bool(d.get("deletionDate"))) == ("PendingDeletion", None, True))
    alike("kms cancel deletion", "DELETE", f"/kms/keys/deletion?id={alias}")
    d = alike("kms key after cancel", "GET", f"/kms/keys/detail?id={alias}")
    must("kms cancel leaves it disabled", (d.get("state"), d.get("deletionDate")) == ("Disabled", None))
    for label, method, path, body in (("state", "POST", "/kms/keys/state", {"id": "alias/aws/secretsmanager", "enabled": False}), ("rotate", "POST", "/kms/keys/rotate", {"id": "alias/aws/secretsmanager"}), ("deletion", "POST", "/kms/keys/deletion", {"id": "alias/aws/secretsmanager", "days": 7}), ("cancel", "DELETE", "/kms/keys/deletion?id=alias/aws/secretsmanager", None)):
        refused(f"kms aws managed {label}", method, path, body, code="AWS_MANAGED_KEY")
    refused("kms missing key", "GET", f"/kms/keys/detail?id=alias/{n}-none", status=404, code="KEY_NOT_FOUND")
    refused("kms missing key used by", "GET", f"/kms/keys/used-by?id=alias/{n}-none", status=404, code="KEY_NOT_FOUND")
    refused("kms encrypt missing key", "POST", "/kms/encrypt", {"keyId": f"alias/{n}-none", "plaintext": "x"}, status=404, code="KEY_NOT_FOUND")
    refused("kms state missing key", "POST", "/kms/keys/state", {"id": f"alias/{n}-none", "enabled": True}, status=404, code="KEY_NOT_FOUND")
    for label, path, body in (
        ("encrypt empty", "/kms/encrypt", {"keyId": alias, "plaintext": ""}),
        ("encrypt key", "/kms/encrypt", {"keyId": "a b", "plaintext": "x"}),
        ("encrypt big", "/kms/encrypt", {"keyId": alias, "plaintext": "x" * 4097}),
        ("encrypt context key", "/kms/encrypt", {"keyId": alias, "plaintext": "x", "context": {"": "v"}}),
        ("encrypt context value", "/kms/encrypt", {"keyId": alias, "plaintext": "x", "context": {"a": 1}}),
        ("encrypt context list", "/kms/encrypt", {"keyId": alias, "plaintext": "x", "context": []}),
        ("decrypt not base64", "/kms/decrypt", {"ciphertext": "ab!c"}),
        ("decrypt blank", "/kms/decrypt", {"ciphertext": "   "}),
        ("data key spec", "/kms/data-key", {"keyId": alias, "spec": "AES_512"}),
        ("state", "/kms/keys/state", {"id": alias}),
        ("rotation period", "/kms/keys/rotation", {"id": alias, "enabled": True, "periodDays": 30}),
        ("deletion days", "/kms/keys/deletion", {"id": alias, "days": 3}),
        ("deletion nothing", "/kms/keys/deletion", None),
    ):
        refused(f"kms bad {label}", "POST", path, body, code="VALIDATION_FAILED")
    refused("kms bad key query", "GET", "/kms/keys/detail?id=a%20b", code="VALIDATION_FAILED")

    # --- Clean up. The keys wait 7 days to be deleted; their aliases go now.
    sn("DeleteTopic", TopicArn=tarn(t))
    sn("DeleteTopic", TopicArn=tarn(f))
    for q in queues:
        sq("DeleteQueue", QueueUrl=qurl(f"{n}-{q}"))
    for name in (st, od):
        ks("DeleteStream", StreamName=name, EnforceConsumerDeletion=True)
    sm("DeleteSecret", SecretId=f"{n}-secret", ForceDeleteWithoutRecovery=True)
    for k, key_id in keys.items():
        km("DeleteAlias", AliasName=f"alias/{n}-{k}")
        km("ScheduleKeyDeletion", KeyId=key_id, PendingWindowInDays=7)


def epic20(base, sfx, step, must, steps):
    """Epic 20: Route 53 and CloudFront. What AWS would answer is checked against the documented rules.

    Each API makes its own zone, records and health checks (named with `sfx`). Health checks that records use
    are deterministic: one disabled (so healthy) and an inverted calculated one over it (so unhealthy). CloudFront uses the emulator's first distribution read-only; a PUT sets its geo restriction to
    what it already is, then waits until it is deployed again. Values are compared after `norm`: the suffix, the
    zone's ID, generated IDs, name servers, times, request IDs, metrics, the cache result and weighted answers.
    """
    n = f"p20-{sfx}"
    zn = f"{n}.example"
    ns = "https://route53.amazonaws.com/doc/2013-04-01/"
    r53 = lambda method, path, xml=None: aws("route53", method, path, None, xml=xml)
    own = {}

    def norm(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        for real, alias in own.items():
            text = text.replace(real, alias)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"ns-\d+\.awsdns-\d+\.[a-z.]+?(\.?)(?=[\" ])", r"NS\1", text)
        text = re.sub(r"(RequestId>|HostId>)[^<]*<", r"\1R<", text)
        text = re.sub(r"Request ID: [0-9a-zA-Z_=-]+", "Request ID: R", text)
        text = re.sub(r'"(Hit|Miss) from cloudfront"', '"CACHE from cloudfront"', text)
        text = re.sub(r'"(Hit|Miss): [^"]*"', '"CACHE"', text)
        text = re.sub(r'"I[A-Z0-9]{20,}"', '"INVALIDATION"', text)
        text = re.sub(r'"age": "\d+",? ?', "", text)
        text = re.sub(r'"(utilization|requests|errorRate4xx|errorRate5xx)": (null|[0-9.e+-]+)', r'"\1": "NUM"', text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None):
        """One step, compared on its normalized values (so values that legitimately differ don't change its shape)."""
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", got.get("error", {}).get("code") == code)
        return got

    def no_store(path, body):
        req = urllib.request.Request(base + path, data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.headers.get("Cache-Control") == "no-store"
        except urllib.error.HTTPError:
            return False

    # --- A zone of its own, and a health check that is always healthy (disabled), made straight in the emulator.
    _, text = r53("POST", "/2013-04-01/hostedzone", f'<CreateHostedZoneRequest xmlns="{ns}"><Name>{zn}</Name><CallerReference>{uuid.uuid4()}</CallerReference></CreateHostedZoneRequest>')
    zid = (re.search(r"<Id>/hostedzone/(Z[A-Z0-9]+)</Id>", text or "") or [None, ""])[1]
    must("p20 zone made", bool(zid))
    own[zid] = "ZONE"
    up_xml = f'<CreateHealthCheckRequest xmlns="{ns}"><CallerReference>{uuid.uuid4()}</CallerReference><HealthCheckConfig><IPAddress>192.0.2.1</IPAddress><Port>80</Port><Type>HTTP</Type><ResourcePath>/</ResourcePath><RequestInterval>30</RequestInterval><FailureThreshold>3</FailureThreshold><Disabled>true</Disabled></HealthCheckConfig></CreateHealthCheckRequest>'
    _, text = r53("POST", "/2013-04-01/healthcheck", up_xml)
    up = (re.search(r"<Id>([0-9a-f-]{36})</Id>", text or "") or [None, ""])[1]
    must("p20 healthy check made", bool(up))
    r53("POST", f"/2013-04-01/tags/healthcheck/{up}", f'<ChangeTagsForResourceRequest xmlns="{ns}"><AddTags><Tag><Key>Name</Key><Value>{n}-up</Value></Tag></AddTags></ChangeTagsForResourceRequest>')

    # --- Health checks made by the console: a calculated one that is always unhealthy, an HTTPS and a TCP one.
    down = alike("r53 create calculated check", "POST", "/route53/health-checks", {"type": "CALCULATED", "children": [up], "healthThreshold": 1, "inverted": True, "name": f"{n}-down"}, expect=201).get("id", "")
    site = alike("r53 create https check", "POST", "/route53/health-checks", {"type": "HTTPS", "domain": "example.invalid", "path": "/health", "interval": 10, "failureThreshold": 1, "name": f" {n}-site "}, expect=201).get("id", "")
    tcp = alike("r53 create tcp check", "POST", "/route53/health-checks", {"type": "TCP", "ip": "127.0.0.1", "port": 1}, expect=201).get("id", "")
    for label, body in (
        ("empty", None),
        ("no target", {"type": "HTTP"}),
        ("interval", {"type": "HTTP", "ip": "192.0.2.1", "interval": 20}),
        ("tcp path", {"type": "TCP", "ip": "192.0.2.1", "path": "/x"}),
        ("calculated", {"type": "CALCULATED", "healthThreshold": 2}),
        ("fields", {"type": "HTTPX", "ip": "300.1.1.1", "port": 0, "path": "x", "failureThreshold": 11, "children": ["nope", 5], "name": "x" * 256}),
        ("types", {"type": "HTTPS", "domain": "-bad-", "inverted": "yes", "healthThreshold": 1.5}),
    ):
        refused(f"r53 bad check {label}", "POST", "/route53/health-checks", body, code="VALIDATION_FAILED")

    # Statuses that don't depend on time: the observations of the HTTPS and TCP checks come and go.
    def settled(value):
        for h in value if isinstance(value, list) else [value]:
            if isinstance(h, dict) and h.get("id") not in (up, down):
                h.update(status="S", report="R", checkers=0, healthyCheckers=0)
            if isinstance(h, dict):
                h.update(report="R", checkers=0, healthyCheckers=0) if h.get("id") == up else None
                if "observations" in h:
                    h.update(observations=[], metric=None)
        return value

    _, listed = call(base, "GET", "/route53/health-checks")
    mine = [h for h in (listed or {}).get("healthChecks", []) if h["id"] in (up, down, site, tcp)]
    steps.append(("r53 health checks values", 200, norm(settled(mine)), True, 200))
    must("r53 health checks listed", [(h["name"], h["status"]) for h in mine if h["id"] in (up, down)] == [(f"{n}-down", "unhealthy"), (f"{n}-up", "healthy")])
    must("r53 https check named and targeted", [(h["name"], h["target"]) for h in mine if h["id"] == site] == [(f"{n}-site", "HTTPS example.invalid:443/health")])
    must("r53 tcp check targeted", [h["target"] for h in mine if h["id"] == tcp] == ["TCP 127.0.0.1:1"])

    # --- Records of every routing policy, made through the console.
    _, dists = call(base, "GET", "/cloudfront/distributions")
    dist = ((dists or {}).get("distributions") or [None])[0]
    a = lambda name, values, **extra: {"name": name, "type": "A", "ttl": 60, "values": values, **extra}
    records = [
        a(f"a.{zn}", ["10.20.0.1", "10.20.0.2"]),
        {"name": f"six.{zn}", "type": "AAAA", "ttl": 60, "values": ["2001:db8::1"]},
        {"name": zn, "type": "TXT", "ttl": 60, "values": ['"v=spf1 -all"']},
        {"name": zn, "type": "MX", "ttl": 60, "values": [f"10 mail.{zn}"]},
        {"name": f"c.{zn}", "type": "CNAME", "ttl": 60, "values": [f"a.{zn}"]},
        {"name": f"al.{zn}", "type": "A", "alias": {"dnsName": f"a.{zn}", "zoneId": zid, "evaluateHealth": True}},
        a(f"*.w.{zn}", ["10.20.9.9"]),
        a(f"w.{zn}", ["10.20.1.90"], policy="weighted", setId="w90", weight=90),
        a(f"w.{zn}", ["10.20.1.10"], policy="weighted", setId="w10", weight=10),
        a(f"wd.{zn}", ["10.20.2.1"], policy="weighted", setId="a", weight=1, healthCheckId=down),
        a(f"wd.{zn}", ["10.20.2.2"], policy="weighted", setId="b", weight=3, healthCheckId=down),
        a(f"f.{zn}", ["10.20.3.1"], policy="failover", setId="primary", failover="PRIMARY", healthCheckId=down),
        a(f"f.{zn}", ["10.20.3.2"], policy="failover", setId="secondary", failover="SECONDARY"),
        a(f"f2.{zn}", ["10.20.4.1"], policy="failover", setId="primary", failover="PRIMARY", healthCheckId=up),
        a(f"f2.{zn}", ["10.20.4.2"], policy="failover", setId="secondary", failover="SECONDARY"),
        a(f"l.{zn}", ["10.20.5.2"], policy="latency", setId="euw1", region="eu-west-1"),
        a(f"l.{zn}", ["10.20.5.1"], policy="latency", setId="use1", region="us-east-1"),
        a(f"g.{zn}", ["10.20.6.49"], policy="geolocation", setId="de", location="DE", healthCheckId=down),
        a(f"g.{zn}", ["10.20.6.2"], policy="geolocation", setId="eu", location="continent EU"),
        a(f"g.{zn}", ["10.20.6.3"], policy="geolocation", setId="us-ca", location="US-CA"),
        a(f"g.{zn}", ["10.20.6.1"], policy="geolocation", setId="default", location="*"),
        a(f"g2.{zn}", ["10.20.8.1"], policy="geolocation", setId="eu", location="continent EU"),
        a(f"m.{zn}", ["10.20.7.1"], policy="multivalue", setId="m1"),
        a(f"m.{zn}", ["10.20.7.2"], policy="multivalue", setId="m2"),
        a(f"m.{zn}", ["10.20.7.3"], policy="multivalue", setId="m3", healthCheckId=down),
    ]
    if dist:
        records.append({"name": f"cdn.{zn}", "type": "A", "alias": {"dnsName": dist["domain"], "zoneId": "Z2FDTNDATAQYW2"}})
    for r in records:
        alike(f"r53 put {r['name'].replace(zn, 'zone')} {r.get('setId', r['type'])}", "PUT", "/route53/records", {"zoneId": zid, "put": r})

    _, zones = call(base, "GET", "/route53/zones")
    steps.append(("r53 zones values", 200, norm([z for z in (zones or {}).get("zones", []) if z["name"] == zn]), True, 200))
    d = alike("r53 zone", "GET", f"/route53/zones/detail?id={zid}")
    by = {(r["name"], r.get("setId")): r for r in d.get("records", [])}
    must("r53 alias to a record", (by.get((f"al.{zn}", None)) or {}).get("target", {}).get("kind") == "record")
    must("r53 policies read back", [by.get((f"{x}.{zn}", s), {}).get("policy") for x, s in (("w", "w90"), ("f", "primary"), ("l", "euw1"), ("g", "us-ca"), ("m", "m1"), ("a", None))] == ["weighted", "failover", "latency", "geolocation", "multivalue", "simple"])
    must("r53 locations read back", [by.get((f"g.{zn}", s), {}).get("location") for s in ("de", "eu", "us-ca", "default")] == ["DE", "continent EU", "US-CA", "*"])
    if dist:
        must("r53 alias to the distribution", (by.get((f"cdn.{zn}", None)) or {}).get("target", {}).get("kind") == "distribution")

    # --- What the emulator answers, and what AWS would: each policy, the health checks and the viewer.
    def weighted(value):
        if isinstance(value, dict) and (value.get("aws") or {}).get("policy") == "weighted":
            value["emulator"]["values"] = ["RANDOM"]
        return value

    answers = {}
    for name, kind, viewer in (
        ("a", "A", {}), ("six", "AAAA", {}), ("", "TXT", {}), ("", "MX", {}), ("", "SOA", {}), ("c", "A", {}), ("c", "CNAME", {}),
        ("al", "A", {}), ("x.w", "A", {}), ("w", "A", {}), ("wd", "A", {}), ("f", "A", {}), ("f2", "A", {}),
        ("l", "A", {}), ("l", "A", {"country": "US", "region": "us-east-1"}), ("l", "A", {"country": "DE", "region": "eu-central-1"}), ("l", "A", {"country": "JP", "region": "ap-northeast-1"}),
        ("g", "A", {}), ("g", "A", {"country": "DE"}), ("g", "A", {"country": "FR"}), ("g", "A", {"country": "JP"}), ("g2", "A", {"country": "JP"}),
        ("m", "A", {}), ("nope", "A", {}), ("a", "TXT", {}), *((("cdn", "A", {}),) if dist else ()),
    ):
        full_name = f"{name}.{zn}" if name else zn
        label = f"r53 test {name or 'apex'} {kind} {viewer.get('country', '')}".strip()
        answers[(name, kind, viewer.get("country"))] = alike(label, "POST", "/route53/test", {"zoneId": zid, "name": full_name.upper() + ".", "type": kind, **viewer}, fix=weighted).get("aws", {})
    aw = lambda name, kind="A", country=None: answers.get((name, kind, country), {})
    must("r53 failover primary down", aw("f").get("values") == ["10.20.3.2"] and aw("f2").get("values") == ["10.20.4.1"])
    must("r53 weighted shares", {x.get("setId"): x.get("share") for x in aw("w").get("records", [])} == {"w90": 0.9, "w10": 0.1} and aw("w").get("values") == ["10.20.1.90"])
    must("r53 weighted all down", aw("wd").get("reason", "").startswith("Every record is unhealthy") and aw("wd").get("values") == ["10.20.2.2"])
    must("r53 latency same continent", aw("l", country="DE").get("values") == ["10.20.5.2"] and aw("l", country="US").get("values") == ["10.20.5.1"])
    must("r53 geolocation country to continent", aw("g", country="DE").get("values") == ["10.20.6.2"] and "de is unhealthy" in aw("g", country="DE").get("reason", ""))
    must("r53 geolocation default", aw("g", country="JP").get("values") == ["10.20.6.1"])
    must("r53 geolocation no record", (aw("g2", country="JP").get("code"), aw("g2", country="JP").get("values")) == ("NOERROR", []))
    must("r53 multivalue leaves out unhealthy", aw("m").get("values") == ["10.20.7.1", "10.20.7.2"])
    must("r53 nxdomain", aw("nope").get("code") == "NXDOMAIN")
    must("r53 wildcard", aw("x.w").get("values") == ["10.20.9.9"] and aw("x.w").get("reason", "").startswith("The wildcard"))
    must("r53 cname answers other types", aw("c").get("policy") == "cname")
    must("r53 alias resolved", aw("al").get("values") == ["10.20.0.1", "10.20.0.2"])
    must("r53 test not stored", no_store("/route53/test", {"zoneId": zid, "name": f"a.{zn}", "type": "A"}))
    refused("r53 test outside zone", "POST", "/route53/test", {"zoneId": zid, "name": "x.other.example", "type": "A"}, code="AWS_VALIDATION_ERROR")
    refused("r53 test missing zone", "POST", "/route53/test", {"zoneId": "ZNOPE20NOPE", "name": f"a.{zn}", "type": "A"}, status=404, code="ZONE_NOT_FOUND")
    refused("r53 test bad", "POST", "/route53/test", {"zoneId": "z", "name": "", "type": "X", "country": "de", "region": "eu"}, code="VALIDATION_FAILED")
    refused("r53 test nothing", "POST", "/route53/test", None, code="VALIDATION_FAILED")

    # --- Changes: the same record (one UPSERT), a renamed one, a removed one, and Route 53's refusals.
    alike("r53 change ttl", "PUT", "/route53/records", {"zoneId": zid, "remove": records[0], "put": {**records[0], "ttl": 120}})
    alike("r53 rename", "PUT", "/route53/records", {"zoneId": zid, "remove": records[1], "put": {**records[1], "name": f"six2.{zn}"}})
    alike("r53 remove", "PUT", "/route53/records", {"zoneId": zid, "remove": records[4]})
    d = alike("r53 zone after changes", "GET", f"/route53/zones/detail?id={zid}")
    names = {(r["name"], r["type"]): r for r in d.get("records", [])}
    must("r53 changes applied", (names.get((f"a.{zn}", "A")) or {}).get("ttl") == 120 and (f"six2.{zn}", "AAAA") in names and (f"six.{zn}", "AAAA") not in names and (f"c.{zn}", "CNAME") not in names)
    refused("r53 cname at apex", "PUT", "/route53/records", {"zoneId": zid, "put": {"name": zn, "type": "CNAME", "ttl": 60, "values": ["x.example"]}}, code="INVALID_CHANGE")
    refused("r53 remove missing", "PUT", "/route53/records", {"zoneId": zid, "remove": a(f"nothere.{zn}", ["10.0.0.1"])}, code="INVALID_CHANGE")
    refused("r53 put outside zone", "PUT", "/route53/records", {"zoneId": zid, "put": a("x.other.example", ["10.0.0.1"])}, code="INVALID_CHANGE")
    refused("r53 put missing zone", "PUT", "/route53/records", {"zoneId": "ZNOPE20NOPE", "put": a(f"x.{zn}", ["10.0.0.1"])}, status=404, code="ZONE_NOT_FOUND")
    for label, body in (
        ("nothing", {"zoneId": zid}),
        ("empty", None),
        ("not a record", {"zoneId": zid, "put": "x"}),
        ("ipv4", {"zoneId": zid, "put": a(f"x.{zn}", ["10.0.0.1", "nope", " "])}),
        ("ipv6", {"zoneId": zid, "put": {"name": f"x.{zn}", "type": "AAAA", "ttl": 1, "values": ["10.0.0.1"]}}),
        ("alias values", {"zoneId": zid, "put": {"name": f"x.{zn}", "type": "MX", "values": ["1 a"], "alias": {"dnsName": "a.example", "zoneId": zid}, "policy": "multivalue", "setId": "s"}}),
        ("routing", {"zoneId": zid, "put": {"name": f"x.{zn}", "type": "A", "values": ["10.0.0.1"], "policy": "weighted"}}),
        ("simple set", {"zoneId": zid, "put": a(f"x.{zn}", ["10.0.0.1"], setId="s")}),
        ("latency", {"zoneId": zid, "put": a(f"x.{zn}", ["10.0.0.1"], policy="latency", setId="s", region="mars-1")}),
        ("failover", {"zoneId": zid, "put": a(f"x.{zn}", ["10.0.0.1"], policy="failover", setId="s")}),
        ("geolocation", {"zoneId": zid, "put": a(f"x.{zn}", ["10.0.0.1"], policy="geolocation", setId="s", location="XYZ")}),
        ("cname", {"zoneId": zid, "put": {"name": f"x.{zn}", "type": "CNAME", "ttl": 1, "values": ["a.example", "b.example"]}}),
        ("types", {"zoneId": "z", "put": {"name": "-x-", "type": "SOA", "ttl": -1, "values": "x", "weight": 300, "healthCheckId": "x", "alias": []}}),
        ("names", {"zoneId": zid, "remove": {"name": "a" * 300, "type": "A", "ttl": 1.5, "values": [1]}, "put": {"name": f"x.{zn}", "type": "A", "values": ["10.0.0.1"] * 101, "ttl": 1, "setId": " ", "alias": {"dnsName": "", "zoneId": "q", "evaluateHealth": 1}}}),
    ):
        refused(f"r53 bad change {label}", "PUT", "/route53/records", body, code="VALIDATION_FAILED")
    refused("r53 zone bad id", "GET", "/route53/zones/detail?id=nope", code="VALIDATION_FAILED")
    refused("r53 zone missing", "GET", "/route53/zones/detail?id=ZNOPE20NOPE", status=404, code="ZONE_NOT_FOUND")

    # --- Health check details: which records use each.
    hd = alike("r53 down check", "GET", f"/route53/health-checks/detail?id={down}", fix=settled)
    must("r53 down check used by", sorted((u["name"], u["setId"]) for u in hd.get("usedBy", [])) == [(f"f.{zn}", "primary"), (f"g.{zn}", "de"), (f"m.{zn}", "m3"), (f"wd.{zn}", "a"), (f"wd.{zn}", "b")])
    must("r53 down check calculated", (hd.get("status"), hd.get("children"), hd.get("healthThreshold"), hd.get("target")) == ("unhealthy", [up], 1, "1 of 1 checks healthy"))
    ud = alike("r53 up check", "GET", f"/route53/health-checks/detail?id={up}", fix=settled)
    must("r53 up check disabled", (ud.get("status"), ud.get("disabled"), ud.get("name")) == ("healthy", True, f"{n}-up"))
    alike("r53 https check", "GET", f"/route53/health-checks/detail?id={site}", fix=settled)
    alike("r53 tcp check", "GET", f"/route53/health-checks/detail?id={tcp}", fix=settled)
    refused("r53 check bad id", "GET", "/route53/health-checks/detail?id=nope", code="VALIDATION_FAILED")
    refused("r53 check missing", "GET", "/route53/health-checks/detail?id=00000000-0000-0000-0000-000000000000", status=404, code="HEALTH_CHECK_NOT_FOUND")

    # --- CloudFront: the first distribution, read only (but for one invalidation and a geo restriction set to itself).
    if dist:
        did = dist["id"]
        _, listed = call(base, "GET", "/cloudfront/distributions")
        steps.append(("cf distributions values", 200, norm([x for x in (listed or {}).get("distributions", []) if x["id"] == did]), True, 200))
        drop_invalidations = lambda v: {**v, "invalidations": len(v.get("invalidations", [])) > 0} if isinstance(v, dict) else v
        dd = alike("cf distribution", "GET", f"/cloudfront/distributions/detail?id={did}", fix=drop_invalidations)
        behaviors = dd.get("behaviors", [])
        paths = ["/", "/index.html", f"/{n}-missing.txt"] + [b["path"].replace("*", "x").replace("?", "y") for b in behaviors if b.get("path")]
        signed = [b["path"].replace("*", "x").replace("?", "y") for b in behaviors if b.get("path") and b.get("keyGroups")]
        for p in signed[:1]:
            paths += [f"{p}?Expires=1&Signature=x&Key-Pair-Id=K", f"{p}?Expires=4000000000&Signature=x&Key-Pair-Id=K"]
        for p in paths:
            alike(f"cf request {p[:40]}", "POST", "/cloudfront/request", {"id": did, "path": f" {p} "})
        must("cf request not stored", no_store("/cloudfront/request", {"id": did, "path": "/"}))
        refused("cf request missing", "POST", "/cloudfront/request", {"id": "ENOPE20NOPE", "path": "/"}, status=404, code="DISTRIBUTION_NOT_FOUND")
        refused("cf request bad", "POST", "/cloudfront/request", {"id": "x", "path": "a b"}, code="VALIDATION_FAILED")
        functions = [f["name"] for b in behaviors for f in b.get("functions", [])]
        for fn in functions[:1]:
            alike("cf function test", "POST", "/cloudfront/functions/test", {"name": fn, "uri": "/a/b?x=1&y=2&x=3", "method": "HEAD"})
            alike("cf function test response", "POST", "/cloudfront/functions/test", {"name": fn, "uri": "/", "event": "viewer-response"})
        refused("cf function missing", "POST", "/cloudfront/functions/test", {"name": f"{n}-none", "uri": "/"}, status=404, code="FUNCTION_NOT_FOUND")
        refused("cf function bad", "POST", "/cloudfront/functions/test", {"name": "a b", "uri": "x", "event": "origin-request", "method": "TRACE"}, code="VALIDATION_FAILED")
        made = alike("cf invalidate", "POST", "/cloudfront/invalidations", {"id": did, "paths": [f"/{n}/*", " /index.html "]}, expect=201)
        _, after = call(base, "GET", f"/cloudfront/distributions/detail?id={did}")
        must("cf invalidation listed", made.get("id") in [i["id"] for i in (after or {}).get("invalidations", [])])
        for label, body in (
            ("paths", {"id": did, "paths": ["/a", "/a", "b", "/" + "x" * 1100]}),
            ("none", {"id": did, "paths": []}),
            ("many", {"id": did, "paths": [f"/{i}" for i in range(16)]}),
            ("types", {"id": "x", "paths": [1]}),
        ):
            refused(f"cf bad invalidation {label}", "POST", "/cloudfront/invalidations", body, code="VALIDATION_FAILED")
        refused("cf invalidation missing", "POST", "/cloudfront/invalidations", {"id": "ENOPE20NOPE", "paths": ["/"]}, status=404, code="DISTRIBUTION_NOT_FOUND")
        geo = dd.get("geo") or {"type": "none", "countries": []}
        alike("cf update geo as it is", "PUT", "/cloudfront/distributions", {"id": did, "geo": geo})
        for _ in range(60):
            _, now = call(base, "GET", f"/cloudfront/distributions/detail?id={did}")
            if (now or {}).get("status") == "Deployed":
                break
            time.sleep(0.5)
        same = lambda v: {k: x for k, x in (v or {}).items() if k not in ("invalidations", "metrics", "status")}
        must("cf update changed nothing", same(now) == same(dd) and (now or {}).get("status") == "Deployed")
        for label, body in (
            ("nothing", {"id": did}),
            ("geo", {"id": did, "geo": {"type": "whitelist"}}),
            ("countries", {"id": did, "geo": {"type": "none", "countries": ["DE", "DE", "x"]}}),
            ("types", {"id": "x", "enabled": "yes", "geo": "none"}),
        ):
            refused(f"cf bad update {label}", "PUT", "/cloudfront/distributions", body, code="VALIDATION_FAILED")
        refused("cf update missing", "PUT", "/cloudfront/distributions", {"id": "ENOPE20NOPE", "enabled": True}, status=404, code="DISTRIBUTION_NOT_FOUND")
    refused("cf distribution missing", "GET", "/cloudfront/distributions/detail?id=ENOPE20NOPE", status=404, code="DISTRIBUTION_NOT_FOUND")
    refused("cf distribution bad id", "GET", "/cloudfront/distributions/detail?id=nope", code="VALIDATION_FAILED")

    # --- Clean up: the records through the console, then the zone; the health checks through the console.
    d = call(base, "GET", f"/route53/zones/detail?id={zid}")[1] or {}
    for r in d.get("records", []):
        if r["type"] in ("NS", "SOA") and r["name"] == zn:
            continue
        old = {"name": r["name"], "type": r["type"], "policy": r["policy"], "values": r["values"]}
        old.update({"ttl": r["ttl"]} if r["ttl"] is not None else {})
        old.update({"alias": r["alias"]} if r["alias"] else {})
        for key in ("setId", "weight", "region", "failover", "location", "healthCheckId"):
            if r[key] is not None:
                old[key] = r[key]
        call(base, "PUT", "/route53/records", {"zoneId": zid, "remove": old})
    must("p20 zone deleted", r53("DELETE", f"/2013-04-01/hostedzone/{zid}")[0] == 200)
    for label, hc in (("down", down), ("https", site), ("tcp", tcp), ("up", up)):
        alike(f"r53 delete {label} check", "DELETE", f"/route53/health-checks?id={hc}", expect=204)
    refused("r53 delete gone check", "DELETE", f"/route53/health-checks?id={down}", status=404, code="HEALTH_CHECK_NOT_FOUND")
    refused("r53 delete bad check", "DELETE", "/route53/health-checks?id=nope", code="VALIDATION_FAILED")


def epic21(base, sfx, step, must, steps):
    """Epic 21: CloudWatch metrics, alarms and dashboards, and CloudWatch Logs.

    Metric names are fixed (Parity21/Latency, always 120, and Parity21/Silent, never any data): the emulator keeps at
    most 20,000 metrics, cleared only by a restart. Each API makes its own alarms, topic, queue and log group (named
    with `sfx`). The emulator evaluates alarms every ~30 s, so a data-driven alarm is compared without its state,
    reason and history, and its window by its last point; the quiet alarm treats missing data as "ignore", so the
    state set through the API stays and is compared. Values are compared after `norm`: the suffix, UUIDs and times.
    """
    acc = "000000000000"
    port = os.environ.get("EMULATOR_PORT", "9297")
    n = f"par21-{sfx}"
    sq = lambda action, **f: aws("sqs", "POST", "/", f, f"AmazonSQS.{action}")
    sn = lambda action, **f: aws("sns", "POST", "/", {"Action": action, "Version": "2010-03-31", **f})
    cw = lambda action, **f: aws("monitoring", "POST", "/", {"Action": action, "Version": "2010-08-01", **f})
    lg = lambda action, **f: aws("logs", "POST", "/", f, f"Logs_20140328.{action}")
    tarn = lambda t: f"arn:aws:sns:us-east-1:{acc}:{t}"
    enc = urllib.parse.quote
    ns, latency, silent = "Parity21", "Latency", "Silent"

    def norm(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}", "TIME", text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None):
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", got.get("error", {}).get("code") == code)
        return got

    def steady(alarm):
        """What doesn't race with the alarm evaluator: no state, reason or history, and the window's last point."""
        out = {k: v for k, v in (alarm or {}).items() if k not in ("state", "reason", "updatedAt", "history")}
        if out.get("window"):
            out["window"] = out["window"][-1:]
        return out

    # --- Fixtures straight in the emulator: a topic whose queue has no policy (its notifications are lost), and a
    # log group with a stream of lines.
    topic, queue, group = f"{n}-t", f"{n}-q", f"/par21/{sfx}"
    must("p21 queue made", sq("CreateQueue", QueueName=queue)[0] == 200)
    must("p21 topic made", sn("CreateTopic", Name=topic)[0] == 200)
    must("p21 subscribed", sn("Subscribe", TopicArn=tarn(topic), Protocol="sqs", Endpoint=f"arn:aws:sqs:us-east-1:{acc}:{queue}")[0] == 200)
    must("p21 log group made", lg("CreateLogGroup", logGroupName=group)[0] == 200)
    lg("CreateLogStream", logGroupName=group, logStreamName="web-1")
    now = int(time.time() * 1000)
    lines = ["INFO GET /cart 200 35ms", "ERROR GET /pay 500 812ms", '{"level":"error","latency":900}', "WARN GET /cart 200 1500ms"]
    events = [{"timestamp": now - 4000 + i, "message": m} for i, m in enumerate(lines)]
    must("p21 lines put", lg("PutLogEvents", logGroupName=group, logStreamName="web-1", logEvents=events)[0] == 200)

    # --- Metrics: a test value, the namespaces, a namespace's metrics and datapoints.
    alike("cw put metric", "POST", "/cloudwatch/metrics/put", {"namespace": f" {ns} ", "name": latency, "value": 120, "unit": "Milliseconds"})
    # Without a unit, the value takes the metric's own (Milliseconds): GetMetricData returns one unit per metric.
    alike("cw put metric without unit", "POST", "/cloudwatch/metrics/put", {"namespace": ns, "name": latency, "value": 120})
    _, got = step("cw namespaces", "GET", "/cloudwatch/metrics", expect=200)
    must("cw namespaces listed", ns in [x.get("name") for x in (got or {}).get("namespaces", [])])
    alike("cw namespace metrics", "GET", f"/cloudwatch/metrics?namespace={ns}")
    alike("cw no such namespace", "GET", f"/cloudwatch/metrics?namespace={n}")
    got = alike("cw metric data", "POST", "/cloudwatch/metrics/data", {"namespace": ns, "name": latency, "stat": "Maximum", "period": 60}, fix=lambda v: {"last": v.get("points", [])[-1:]})
    must("cw metric data has the value", [p["v"] for p in got.get("points", [])[-1:]] == [120])
    alike("cw metric data silent", "POST", "/cloudwatch/metrics/data", {"namespace": ns, "name": silent, "dimensions": [{"name": "Env", "value": "prod"}], "minutes": 1440})
    for label, path, body in (
        ("data nothing", "/cloudwatch/metrics/data", {}),
        ("data fields", "/cloudwatch/metrics/data", {"namespace": " a:b ", "name": "", "dimensions": [{"name": " ", "value": "v"}, 3], "stat": "p99", "period": 61, "minutes": 5}),
        ("data types", "/cloudwatch/metrics/data", {"namespace": [], "name": 5, "dimensions": "x" * 31, "period": "60", "minutes": None}),
        ("data dimensions", "/cloudwatch/metrics/data", {"namespace": ns, "name": latency, "dimensions": [{"name": "d", "value": "v"}] * 31}),
        ("put aws namespace", "/cloudwatch/metrics/put", {"namespace": "AWS/SQS", "name": "x", "value": 1}),
        ("put fields", "/cloudwatch/metrics/put", {"namespace": "", "name": " ", "value": "1", "unit": "Furlongs"}),
        ("put body", "/cloudwatch/metrics/put", None),
    ):
        refused(f"cw bad {label}", "POST", path, body, code="VALIDATION_FAILED")
    refused("cw bad metrics query", "GET", "/cloudwatch/metrics?namespace=a:b", code="VALIDATION_FAILED")

    # --- Alarms: one on the latency (its actions: the topic, and a topic that doesn't exist), a quiet one, and a
    # composite one over the quiet one and a spare (made straight in the emulator: the console doesn't make them).
    hot, quiet, spare, both = f"{n}-hot", f"{n}-quiet", f"{n}-spare", f"{n}-both"
    hot_body = {"name": f" {hot} ", "description": " Latency above 100 ms ", "namespace": ns, "metricName": latency, "stat": "Maximum", "period": 60, "comparison": "GreaterThanThreshold", "threshold": 100, "evaluationPeriods": 1, "datapointsToAlarm": 1, "treatMissing": "notBreaching", "alarmActions": [tarn(topic)], "okActions": [tarn(f"{n}-gone")]}
    quiet_body = {"name": quiet, "namespace": ns, "metricName": silent, "dimensions": [{"name": "Env", "value": " prod "}], "stat": "Sum", "period": 300, "comparison": "LessThanThreshold", "threshold": 0.5, "evaluationPeriods": 3, "datapointsToAlarm": 2, "treatMissing": "ignore"}
    alike("cw create alarm", "PUT", "/cloudwatch/alarms", hot_body)
    alike("cw create quiet alarm", "PUT", "/cloudwatch/alarms", quiet_body)
    alike("cw create spare alarm", "PUT", "/cloudwatch/alarms", {**quiet_body, "name": spare, "dimensions": [], "stat": "SampleCount", "period": 10, "comparison": "LessThanOrEqualToThreshold", "evaluationPeriods": 1, "datapointsToAlarm": 1})
    rule = f'ALARM("{quiet}") OR (OK(arn:aws:cloudwatch:us-east-1:{acc}:alarm:{spare}) AND NOT ALARM({quiet}))'
    must("p21 composite alarm made", cw("PutCompositeAlarm", AlarmName=both, AlarmRule=rule, AlarmDescription="Both")[0] == 200)
    alike("cw set quiet state", "POST", "/cloudwatch/alarms/state", {"name": f" {quiet} ", "state": "ALARM", "reason": " parity "})
    alike("cw set spare state", "POST", "/cloudwatch/alarms/state", {"name": spare, "state": "OK", "reason": "parity"})
    got = alike("cw quiet alarm", "GET", f"/cloudwatch/alarms/detail?name={quiet}", fix=lambda v: {**v, "history": [h for h in v.get("history", []) if h.get("type") == "ConfigurationUpdate"]})
    must("cw quiet state set", (got.get("state"), got.get("reason"), got.get("window")) == ("ALARM", "parity", []))
    got = alike("cw hot alarm", "GET", f"/cloudwatch/alarms/detail?name={hot}", fix=steady)
    last = (got.get("window") or [{}])[-1]
    must("cw hot window breaches", (last.get("v"), last.get("breaching")) == (120, True))
    must("cw hot notification lost", any("is lost" in line for line in got.get("explain", [])) and any(f"{n}-gone doesn't exist" in line for line in got.get("explain", [])))
    got = alike("cw composite alarm", "GET", f"/cloudwatch/alarms/detail?name={both}", fix=steady)
    must("cw composite children", got.get("children") == [{"name": quiet, "state": "ALARM"}, {"name": spare, "state": "OK"}])
    _, got = step("cw alarms", "GET", "/cloudwatch/alarms", expect=200)
    mine = [steady(a) for a in (got or {}).get("alarms", []) if a.get("name", "").startswith(n)]
    steps.append(("cw alarms values", 200, norm(mine), True, 200))
    must("cw alarms listed", [a["name"] for a in mine] == [both, hot, quiet, spare])
    alike("cw dashboards", "GET", "/cloudwatch/dashboards")

    # A replaced alarm keeps what the console doesn't set.
    alike("cw replace quiet alarm", "PUT", "/cloudwatch/alarms", {**quiet_body, "threshold": 1, "description": "Quiet", "treatMissing": "ignore"})
    got = alike("cw replaced quiet alarm", "GET", f"/cloudwatch/alarms/detail?name={quiet}", fix=steady)
    must("cw quiet replaced", (got.get("threshold"), got.get("description"), got.get("actionsEnabled")) == (1, "Quiet", True))

    refused("cw alarm missing", "GET", f"/cloudwatch/alarms/detail?name={n}-none", status=404, code="ALARM_NOT_FOUND")
    refused("cw state missing", "POST", "/cloudwatch/alarms/state", {"name": f"{n}-none", "state": "OK", "reason": "x"}, status=404, code="ALARM_NOT_FOUND")
    refused("cw delete missing", "DELETE", f"/cloudwatch/alarms?name={n}-none", status=404, code="ALARM_NOT_FOUND")
    refused("cw alarm over composite", "PUT", "/cloudwatch/alarms", {**quiet_body, "name": both}, status=409, code="ALARM_EXISTS")
    refused("cw delete composite child", "DELETE", f"/cloudwatch/alarms?name={spare}", code="AWS_VALIDATION_ERROR")
    for label, patch in (
        ("datapoints", {"datapointsToAlarm": 4}),
        ("periods", {"evaluationPeriods": 0, "datapointsToAlarm": 101}),
        ("int", {"evaluationPeriods": 1.5, "datapointsToAlarm": 9}),
        ("options", {"stat": "p99", "comparison": "Bigger", "treatMissing": "zero", "period": 61}),
        ("types", {"threshold": "1", "description": 5, "period": None, "dimensions": [{"name": 1}]}),
        ("actions", {"alarmActions": [tarn(topic)] * 6, "okActions": [5, "nope"], "description": "x" * 1025}),
        ("action list", {"alarmActions": "abcdef"}),
    ):
        refused(f"cw bad alarm {label}", "PUT", "/cloudwatch/alarms", {**quiet_body, **patch}, code="VALIDATION_FAILED")
    for label, body in (("nothing", {}), ("fields", {"name": " ", "state": "BAD", "reason": " "}), ("types", {"name": 1, "state": None, "reason": "x" * 1024})):
        refused(f"cw bad state {label}", "POST", "/cloudwatch/alarms/state", body, code="VALIDATION_FAILED")
    refused("cw bad alarm query", "GET", "/cloudwatch/alarms/detail?name=%20", code="VALIDATION_FAILED")
    refused("cw bad delete query", "DELETE", "/cloudwatch/alarms", code="VALIDATION_FAILED")

    # --- Logs: the group, its stream, a search, Insights, a metric filter and the retention.
    _, got = step("logs groups", "GET", "/logs/groups", expect=200)
    mine = [g for g in (got or {}).get("groups", []) if g.get("name") == group]
    steps.append(("logs groups values", 200, norm(mine), True, 200))
    must("logs group listed", len(mine) == 1)
    alike("logs group", "GET", f"/logs/groups/detail?name={enc(group)}")
    got = alike("logs events", "GET", f"/logs/events?group={enc(group)}&stream=web-1")
    must("logs events newest first", [e["message"] for e in got.get("events", [])] == lines[::-1])
    got = alike("logs search", "POST", "/logs/search", {"group": f" {group} ", "pattern": "ERROR"})
    must("logs search found", [e["message"] for e in got.get("events", [])] == ["ERROR GET /pay 500 812ms"])
    alike("logs search all", "POST", "/logs/search", {"group": group, "minutes": 180})
    alike("logs search json", "POST", "/logs/search", {"group": group, "pattern": "{ $.latency > 100 }", "minutes": 1440})
    got = alike("logs insights", "POST", "/logs/insights", {"groups": [group], "query": "fields @timestamp, @message | filter @message like /GET/ | sort @timestamp desc | limit 10"})
    must("logs insights rows", [r[-1] for r in got.get("rows", [])] == [lines[3], lines[1], lines[0]])
    alike("logs insights stats", "POST", "/logs/insights", {"groups": [group], "query": "stats count(*) as lines"})
    alike("logs put metric filter", "PUT", "/logs/metric-filters", {"group": group, "name": " errors ", "pattern": "ERROR", "namespace": "Parity21Logs", "metricName": "Errors", "value": "1", "defaultValue": 0})
    got = alike("logs group with filter", "GET", f"/logs/groups/detail?name={enc(group)}")
    must("logs filter shown", (got.get("metricFilters"), [f["name"] for f in got.get("metricFilterList", [])]) == (1, ["errors"]))
    alike("logs retention", "PUT", "/logs/retention", {"group": group, "days": 7})
    got = alike("logs group with retention", "GET", f"/logs/groups/detail?name={enc(group)}")
    must("logs retention shown", got.get("retentionDays") == 7)
    alike("logs retention forever", "PUT", "/logs/retention", {"group": group, "days": None})
    alike("logs delete metric filter", "DELETE", f"/logs/metric-filters?group={enc(group)}&name=errors", expect=204)
    refused("logs delete gone filter", "DELETE", f"/logs/metric-filters?group={enc(group)}&name=errors", status=404, code="METRIC_FILTER_NOT_FOUND")
    got = alike("logs group after", "GET", f"/logs/groups/detail?name={enc(group)}")
    must("logs group back", (got.get("retentionDays"), got.get("metricFilters")) == (None, 0))

    missing = f"/par21/{sfx}-none"
    refused("logs group missing", "GET", f"/logs/groups/detail?name={enc(missing)}", status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs events missing", "GET", f"/logs/events?group={enc(missing)}&stream=web-1", status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs search missing", "POST", "/logs/search", {"group": missing}, status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs insights missing", "POST", "/logs/insights", {"groups": [missing], "query": "fields @message"}, status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs filter missing group", "PUT", "/logs/metric-filters", {"group": missing, "name": "f", "pattern": "", "namespace": "Parity21Logs", "metricName": "Errors", "value": "1"}, status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs retention missing", "PUT", "/logs/retention", {"group": missing, "days": 7}, status=404, code="LOG_GROUP_NOT_FOUND")
    refused("logs search bad pattern", "POST", "/logs/search", {"group": group, "pattern": "{ $.latency > }"}, code="INVALID_PATTERN")
    refused("logs insights bad query", "POST", "/logs/insights", {"groups": [group], "query": "fields @message | bogus command"}, code="INVALID_PATTERN")
    refused("logs insights failed query", "POST", "/logs/insights", {"groups": [group], "query": "stats count(*) by bin(1h"}, code="INVALID_PATTERN")
    refused("logs filter bad pattern", "PUT", "/logs/metric-filters", {"group": group, "name": "f", "pattern": "{ $.x = }", "namespace": "Parity21Logs", "metricName": "Errors", "value": "1"}, code="INVALID_PATTERN")
    for label, method, path, body in (
        ("search", "POST", "/logs/search", {"group": "bad name", "pattern": "x" * 1025, "minutes": 5}),
        ("search types", "POST", "/logs/search", {"group": [], "pattern": 5}),
        ("insights empty", "POST", "/logs/insights", {"groups": [], "query": "x"}),
        ("insights fields", "POST", "/logs/insights", {"groups": [5, "bad name"] + ["/a"] * 9, "query": " ", "minutes": 61}),
        ("insights groups", "POST", "/logs/insights", {"groups": "", "query": "x"}),
        ("filter", "PUT", "/logs/metric-filters", {"group": group, "name": "a:b*", "pattern": None, "namespace": "AWS:x", "metricName": "", "value": " ", "defaultValue": "0"}),
        ("filter sizes", "PUT", "/logs/metric-filters", {"group": group, "name": "", "pattern": "x" * 1025, "namespace": "N", "metricName": "M", "value": "x" * 101}),
        ("retention", "PUT", "/logs/retention", {"group": group, "days": 2}),
        ("retention none", "PUT", "/logs/retention", {"group": group}),
        ("retention types", "PUT", "/logs/retention", {"group": "", "days": "7"}),
    ):
        refused(f"logs bad {label}", method, path, body, code="VALIDATION_FAILED")
    for label, path in (
        ("group query", "/logs/groups/detail?name=a%20b"),
        ("events query", f"/logs/events?group={enc(group)}&stream="),
    ):
        refused(f"logs bad {label}", "GET", path, code="VALIDATION_FAILED")
    refused("logs bad filter query", "DELETE", "/logs/metric-filters?group=a%20b", code="VALIDATION_FAILED")

    # --- Clean up: the alarms through the console (the composite one first), then the fixtures.
    for label, name in (("composite", both), ("hot", hot), ("quiet", quiet), ("spare", spare)):
        alike(f"cw delete {label} alarm", "DELETE", f"/cloudwatch/alarms?name={enc(name)}", expect=204)
    refused("cw deleted alarm", "GET", f"/cloudwatch/alarms/detail?name={hot}", status=404, code="ALARM_NOT_FOUND")
    lg("DeleteLogGroup", logGroupName=group)
    sn("DeleteTopic", TopicArn=tarn(topic))
    sq("DeleteQueue", QueueUrl=f"https://127.0.0.1:{port}/{acc}/{queue}")


def epic22(base, sfx, step, must, steps):
    """Epic 22: Auto Scaling groups, their policies (and the alarms that run them), schedules, hooks and actions.

    Each API makes its own VPC (10.222.0.0/16, two subnets), launch template and group (named with `sfx`), and
    deletes them at the end. Scaling takes time (instances go Pending -> InService in seconds), so every comparison
    waits until the group has settled on its own API; the activities are compared by what started them, not by their
    progress. Nothing depends on an alarm firing: the step policy's alarm is set by hand and treats missing data as
    "ignore", so its state stays. Values are compared after `norm`: the suffix, UUIDs, times and resource IDs.
    """
    acc = "000000000000"
    n = f"par22-{sfx}"
    ec2 = lambda action, **f: aws("ec2", "POST", "/", {"Action": action, "Version": "2016-11-15", **f})
    cw = lambda action, **f: aws("monitoring", "POST", "/", {"Action": action, "Version": "2010-08-01", **f})
    found = lambda tag, text: (re.search(f"<{tag}>([^<]+)</{tag}>", text or "") or [None, None])[1]
    enc = urllib.parse.quote
    web = f"{n}-web"
    detail = f"/autoscaling/groups/detail?name={enc(web)}"

    def norm(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "TIME", text)
        text = re.sub(r"\b(i|subnet|vpc|lt|sg|ami)-[0-9a-f]{8,17}\b", r"\1-X", text)
        text = re.sub(r"The age of the instance \(\d+ seconds\)", "The age of the instance (N seconds)", text)
        return json.loads(text)

    def steady(d):
        """A group without what races with time: activities by what started them, refreshes by their ID."""
        if not isinstance(d, dict) or "activities" not in d:
            return d
        out = dict(d)
        out["activities"] = [{"description": a["description"], "trigger": a["trigger"]} for a in d.get("activities", [])]
        out["refreshes"] = [r["id"] for r in d.get("refreshes", [])]
        return out

    def alike(label, method, path, body=None, expect=200, fix=None):
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", got.get("error", {}).get("code") == code)
        return got

    def settle(label, test, tries=90):
        """Waits until the group, read through this API, passes `test`; then it is compared."""
        got = {}
        for _ in range(tries):
            got = call(base, "GET", detail)[1] or {}
            if isinstance(got, dict) and "instances" in got and test(got):
                break
            time.sleep(1)
        must(f"{label} settled", isinstance(got, dict) and "instances" in got and test(got))
        return alike(label, "GET", detail, fix=steady)

    lifecycles = lambda d: sorted(i["lifecycle"] for i in d["instances"])
    serving = lambda k: lambda d: lifecycles(d) == ["InService"] * k and d["desired"] == k

    # --- Fixtures straight in the emulator: a VPC with a subnet in each of two zones, and a launch template.
    _, catalog = call(base, "GET", "/ec2/images")
    ami = (catalog or {}).get("latest") or "ami-0"
    vpc = found("vpcId", ec2("CreateVpc", CidrBlock="10.222.0.0/16")[1])
    must("p22 vpc made", bool(vpc))
    subnets = [found("subnetId", ec2("CreateSubnet", VpcId=vpc, CidrBlock=f"10.222.{i}.0/24", AvailabilityZone=f"us-east-1{z}")[1]) for i, z in ((1, "a"), (2, "b"))]
    must("p22 subnets made", all(subnets))
    lt = found("launchTemplateId", ec2("CreateLaunchTemplate", LaunchTemplateName=n, **{"LaunchTemplateData.ImageId": ami, "LaunchTemplateData.InstanceType": "t3.micro"})[1])
    must("p22 template made", bool(lt))

    # --- A group: made, refused twice, listed, and read once its instances are in service.
    group = {"create": True, "name": f" {web} ", "templateId": lt, "subnetIds": subnets, "min": 1, "max": 4, "desired": 2}
    alike("asg create group", "PUT", "/autoscaling/groups", group)
    refused("asg create group again", "PUT", "/autoscaling/groups", group, status=409, code="GROUP_EXISTS")
    refused("asg update missing group", "PUT", "/autoscaling/groups", {**group, "create": False, "name": f"{n}-none"}, status=404, code="GROUP_NOT_FOUND")
    got = settle("asg group launched", serving(2))
    must("asg group in two zones", sorted(i["zone"] for i in got.get("instances", [])) == ["us-east-1a", "us-east-1b"] and got.get("vpcId") == vpc)
    must("asg group explained", (got.get("explain") or [""])[-1].startswith("Nothing changes the capacity on its own"))
    _, listed = step("asg groups", "GET", "/autoscaling/groups", expect=200)
    mine = [g for g in (listed or {}).get("groups", []) if g.get("name", "").startswith(n)]
    steps.append(("asg groups values", 200, norm(mine), True, 200))
    must("asg group listed", [g["name"] for g in mine] == [web])
    refused("asg missing group", "GET", f"/autoscaling/groups/detail?name={n}-none", status=404, code="GROUP_NOT_FOUND")

    # --- Policies: simple, step (with an alarm set by hand), target tracking on a custom metric and on CPU.
    simple = alike("asg put simple policy", "PUT", "/autoscaling/policies", {"type": "SimpleScaling", "group": web, "name": " add-one ", "adjustmentType": "ChangeInCapacity", "scalingAdjustment": 1, "cooldown": 60})
    stepped = alike("asg put step policy", "PUT", "/autoscaling/policies", {"type": "StepScaling", "group": web, "name": "step-out", "adjustmentType": "ChangeInCapacity", "steps": [{"lower": 0, "upper": 10, "adjustment": 1}, {"lower": 10, "upper": None, "adjustment": 2}], "warmup": 30})
    alike("asg put target policy", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": web, "name": "backlog", "targetValue": 10.5, "custom": {"namespace": "Parity22", "name": "Backlog", "stat": "Sum", "dimensions": [{"name": "Group", "value": web}]}})
    alike("asg put cpu policy", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": web, "name": "cpu", "targetValue": 50, "predefined": "ASGAverageCPUUtilization", "disableScaleIn": True})
    alike("asg put percent policy", "PUT", "/autoscaling/policies", {"type": "SimpleScaling", "group": web, "name": "half", "adjustmentType": "PercentChangeInCapacity", "scalingAdjustment": 50, "minAdjustmentMagnitude": 1})
    refused("asg policy missing group", "PUT", "/autoscaling/policies", {"type": "SimpleScaling", "group": f"{n}-none", "name": "p", "adjustmentType": "ChangeInCapacity", "scalingAdjustment": 1}, status=404, code="GROUP_NOT_FOUND")
    high = f"{n}-high"
    must("p22 alarm made", cw("PutMetricAlarm", AlarmName=high, Namespace="Parity22", MetricName="Quiet", **{"Dimensions.member.1.Name": "Group", "Dimensions.member.1.Value": web}, Statistic="Maximum", Period="60", EvaluationPeriods="1", Threshold="5", ComparisonOperator="GreaterThanThreshold", TreatMissingData="ignore", **{"AlarmActions.member.1": stepped.get("arn", "x")})[0] == 200)
    must("p22 alarm set", cw("SetAlarmState", AlarmName=high, StateValue="ALARM", StateReason="parity")[0] == 200)
    # An alarm on metric math whose OK action runs the simple policy: its condition is "Metric math > 5".
    math = f"{n}-math"
    stat = {"Metrics.member.1.Id": "m1", "Metrics.member.1.MetricStat.Metric.Namespace": "Parity22", "Metrics.member.1.MetricStat.Metric.MetricName": "Quiet", "Metrics.member.1.MetricStat.Period": "60", "Metrics.member.1.MetricStat.Stat": "Sum", "Metrics.member.1.ReturnData": "false"}
    expr = {"Metrics.member.2.Id": "e1", "Metrics.member.2.Expression": "m1 * 2", "Metrics.member.2.ReturnData": "true"}
    must("p22 math alarm made", cw("PutMetricAlarm", AlarmName=math, **stat, **expr, EvaluationPeriods="1", Threshold="5", ComparisonOperator="GreaterThanThreshold", TreatMissingData="ignore", **{"OKActions.member.1": simple.get("arn", "x")})[0] == 200)
    got = settle("asg group with policies", lambda d: len(d.get("policies", [])) == 5 and all(p["alarms"] for p in d["policies"] if p["target"]))
    by = {p["name"]: p for p in got.get("policies", [])}
    must("asg policies sorted", list(by) == ["add-one", "backlog", "cpu", "half", "step-out"])
    must("asg step alarm found", [(a["name"], a["state"], a["on"], a["hasData"]) for a in by.get("step-out", {}).get("alarms", [])] == [(high, "ALARM", "ALARM", False)])
    must("asg cpu has no data", any("publishes CPUUtilization per instance" in line for line in by.get("cpu", {}).get("explain", [])))
    must("asg simple explained", by.get("add-one", {}).get("explain") == ["After it runs, it waits 60 s (its cooldown) before it can run again."])
    must("asg math alarm found", [(a["name"], a["on"], a["condition"], a["hasData"]) for a in by.get("add-one", {}).get("alarms", [])] == [(math, "OK", "Metric math > 5", None)])
    must("asg percent explained", by.get("half", {}).get("explain") == ["No alarm runs it: it changes the group only when you run it.", "After it runs, it waits 300 s (its cooldown) before it can run again."])
    must("asg simple arn", simple.get("arn") == by.get("add-one", {}).get("arn"))

    # --- Running policies: refusals first (the group doesn't change), then simple +1 and step +1.
    run = lambda body: {"group": web, **body}
    refused("asg run step without value", "POST", "/autoscaling/policies/execute", run({"policy": "step-out"}), code="AWS_VALIDATION_ERROR")
    refused("asg run step no step", "POST", "/autoscaling/policies/execute", run({"policy": "step-out", "metricValue": 2, "breachThreshold": 5}), code="AWS_VALIDATION_ERROR")
    refused("asg run simple with value", "POST", "/autoscaling/policies/execute", run({"policy": "add-one", "metricValue": 2, "breachThreshold": 5}), code="AWS_VALIDATION_ERROR")
    refused("asg run missing policy", "POST", "/autoscaling/policies/execute", run({"policy": "none"}), status=404, code="POLICY_NOT_FOUND")
    refused("asg run missing group", "POST", "/autoscaling/policies/execute", {"group": f"{n}-none", "policy": "add-one"}, status=404, code="GROUP_NOT_FOUND")
    alike("asg run simple", "POST", "/autoscaling/policies/execute", run({"policy": " add-one ", "honorCooldown": False}))
    refused("asg run simple in cooldown", "POST", "/autoscaling/policies/execute", run({"policy": "add-one", "honorCooldown": True}), status=409, code="SCALING_IN_PROGRESS")
    settle("asg group after simple", serving(3))
    alike("asg run step", "POST", "/autoscaling/policies/execute", run({"policy": "step-out", "metricValue": 8, "breachThreshold": 5.5}))
    got = settle("asg group at maximum", serving(4))
    must("asg maximum explained", (got.get("explain") or [""])[0].startswith("Desired capacity 4, at the maximum"))

    # --- Capacity by hand.
    refused("asg capacity above max", "POST", "/autoscaling/groups/capacity", {"name": web, "desired": 9}, code="AWS_VALIDATION_ERROR")
    refused("asg capacity missing group", "POST", "/autoscaling/groups/capacity", {"name": f"{n}-none", "desired": 1}, status=404, code="GROUP_NOT_FOUND")
    alike("asg capacity", "POST", "/autoscaling/groups/capacity", {"name": f" {web}", "desired": 2.0})
    got = settle("asg group back to two", serving(2))
    must("asg last change by a user", any(line == "The last change of capacity: a user set the capacity (4 → 2)." for line in got.get("explain", [])))

    # --- Processes.
    alike("asg suspend", "POST", "/autoscaling/groups/processes", {"name": web, "processes": ["Launch", "AlarmNotification"], "suspend": True})
    got = settle("asg group suspended", lambda d: d["suspended"] == ["AlarmNotification", "Launch"])
    must("asg suspension explained", "AlarmNotification is suspended for the group: no alarm runs this policy." in {line for p in got.get("policies", []) for line in p["explain"]})
    alike("asg resume", "POST", "/autoscaling/groups/processes", {"name": web, "processes": ["Launch", "AlarmNotification"], "suspend": False})
    refused("asg suspend missing group", "POST", "/autoscaling/groups/processes", {"name": f"{n}-none", "processes": ["Launch"], "suspend": True}, status=404, code="GROUP_NOT_FOUND")

    # --- Instances: health, standby in and out, terminate.
    got = settle("asg group resumed", lambda d: d["suspended"] == [] and serving(2)(d))
    ids = [i["id"] for i in got.get("instances", [])] or ["i-0", "i-0"]
    alike("asg healthy", "POST", "/autoscaling/instances/health", {"instanceId": f" {ids[0]} ", "healthy": True})
    refused("asg unhealthy in grace", "POST", "/autoscaling/instances/health", {"instanceId": ids[0], "healthy": False}, code="AWS_VALIDATION_ERROR")
    refused("asg health missing instance", "POST", "/autoscaling/instances/health", {"instanceId": "i-0123456789abcdef0", "healthy": True}, code="AWS_VALIDATION_ERROR")
    alike("asg standby", "POST", "/autoscaling/instances/standby", {"group": web, "instanceIds": [ids[0]], "enter": True, "decrement": True})
    got = settle("asg group with standby", lambda d: lifecycles(d) == ["InService", "Standby"] and d["desired"] == 1)
    must("asg standby explained", "1 instance in service; 1 Standby." in got.get("explain", []))
    refused("asg standby missing instance", "POST", "/autoscaling/instances/standby", {"group": web, "instanceIds": ["i-0123456789abcdef0"], "enter": True}, code="AWS_VALIDATION_ERROR")
    alike("asg exit standby", "POST", "/autoscaling/instances/standby", {"group": web, "instanceIds": [ids[0]], "enter": False})
    got = settle("asg group out of standby", serving(2))
    must("asg standby change read", any(a["trigger"]["kind"] == "standby" and (a["trigger"]["from"], a["trigger"]["to"]) == (1, 2) for a in got.get("activities", [])))
    alike("asg terminate", "POST", "/autoscaling/instances/terminate", {"instanceId": ids[1], "decrement": True})
    refused("asg terminate missing instance", "POST", "/autoscaling/instances/terminate", {"instanceId": "i-0123456789abcdef0", "decrement": False}, code="AWS_VALIDATION_ERROR")
    settle("asg group after terminate", serving(1))

    # --- Scheduled actions: one-off and cron with a time zone.
    alike("asg put one-off", "PUT", "/autoscaling/scheduled-actions", {"group": web, "name": "once", "startTime": "2027-06-01T16:00:00.250+07:00", "desired": 3})
    alike("asg put cron", "PUT", "/autoscaling/scheduled-actions", {"group": web, "name": " weekday ", "recurrence": " 0 9 * * 1-5 ", "timeZone": "Asia/Ho_Chi_Minh", "min": 1, "max": 4})
    refused("asg schedule missing group", "PUT", "/autoscaling/scheduled-actions", {"group": f"{n}-none", "name": "s", "recurrence": "0 9 * * 1-5", "desired": 1}, status=404, code="GROUP_NOT_FOUND")
    refused("asg schedule bad cron", "PUT", "/autoscaling/scheduled-actions", {"group": web, "name": "bad", "recurrence": "every monday", "desired": 1}, code="AWS_VALIDATION_ERROR")
    got = settle("asg group with schedule", lambda d: len(d["scheduled"]) == 2)
    # The offset is applied; the emulator keeps whole seconds.
    must("asg one-off time", [(s["name"], s["startTime"]) for s in got.get("scheduled", [])][:1] == [("once", "2027-06-01T09:00:00.000Z")])
    alike("asg delete one-off", "DELETE", f"/autoscaling/scheduled-actions?group={enc(web)}&name=once", expect=204)
    refused("asg delete gone one-off", "DELETE", f"/autoscaling/scheduled-actions?group={enc(web)}&name=once", status=404, code="SCHEDULED_ACTION_NOT_FOUND")

    # --- Lifecycle hooks: a launch hook holds the next instance until it is completed.
    alike("asg put launch hook", "PUT", "/autoscaling/lifecycle-hooks", {"group": web, "name": " hold ", "transition": "autoscaling:EC2_INSTANCE_LAUNCHING", "heartbeatTimeout": 300, "defaultResult": "CONTINUE"})
    alike("asg put terminate hook", "PUT", "/autoscaling/lifecycle-hooks", {"group": web, "name": "drain", "transition": "autoscaling:EC2_INSTANCE_TERMINATING"})
    refused("asg hook missing group", "PUT", "/autoscaling/lifecycle-hooks", {"group": f"{n}-none", "name": "h", "transition": "autoscaling:EC2_INSTANCE_LAUNCHING"}, status=404, code="GROUP_NOT_FOUND")
    alike("asg capacity with hook", "POST", "/autoscaling/groups/capacity", {"name": web, "desired": 2})
    got = settle("asg group waiting", lambda d: lifecycles(d) == ["InService", "Pending:Wait"])
    must("asg wait explained", "1 instance waits for hold: complete the lifecycle action, or CONTINUE applies after 300 s." in got.get("explain", []))
    waiting = next((i["id"] for i in got.get("instances", []) if i["lifecycle"] == "Pending:Wait"), "i-0")
    refused("asg complete missing hook", "POST", "/autoscaling/lifecycle-hooks/complete", {"group": web, "hook": "none", "instanceId": waiting, "result": "CONTINUE"})
    alike("asg complete hook", "POST", "/autoscaling/lifecycle-hooks/complete", {"group": web, "hook": "hold", "instanceId": waiting, "result": "CONTINUE"})
    settle("asg group hook completed", serving(2))
    for hook in ("hold", "drain"):
        alike(f"asg delete hook {hook}", "DELETE", f"/autoscaling/lifecycle-hooks?group={enc(web)}&name={hook}", expect=204)
    refused("asg delete gone hook", "DELETE", f"/autoscaling/lifecycle-hooks?group={enc(web)}&name=hold", status=404, code="HOOK_NOT_FOUND")

    # --- Instance refresh: none to cancel, then one started and cancelled at once.
    refused("asg cancel no refresh", "DELETE", f"/autoscaling/groups/refresh?name={enc(web)}", code="AWS_VALIDATION_ERROR")
    started = alike("asg start refresh", "POST", "/autoscaling/groups/refresh", {"name": web, "minHealthyPercentage": 50, "warmup": 0})
    cancelled = alike("asg cancel refresh", "DELETE", f"/autoscaling/groups/refresh?name={enc(web)}")
    must("asg refresh cancelled", bool(started.get("id")) and started.get("id") == cancelled.get("id"))
    refused("asg refresh missing group", "POST", "/autoscaling/groups/refresh", {"name": f"{n}-none"}, status=404, code="GROUP_NOT_FOUND")

    # --- Delete policies (target tracking takes its alarms with it).
    for p in ("add-one", "backlog", "cpu", "half", "step-out"):
        alike(f"asg delete policy {p}", "DELETE", f"/autoscaling/policies?group={enc(web)}&name={p}", expect=204)
    refused("asg delete gone policy", "DELETE", f"/autoscaling/policies?group={enc(web)}&name=cpu", status=404)
    _, alarms = call(base, "GET", "/cloudwatch/alarms")
    must("asg target alarms gone", not [a for a in (alarms or {}).get("alarms", []) if a.get("name", "").startswith(f"TargetTracking-{web}-")])

    # --- Change the group, then delete it: refused while it has instances, then with force.
    alike("asg update group", "PUT", "/autoscaling/groups", {**group, "create": False, "templateVersion": "1", "subnetIds": subnets[:1], "min": 0, "max": 3, "desired": 1, "healthCheckGrace": 0})
    over = ("Cancelled", "Successful", "Failed")
    settle("asg group updated", lambda d: d["max"] == 3 and serving(1)(d) and d["subnetIds"] == subnets[:1] and all(r["status"] in over for r in d["refreshes"]))
    refused("asg delete with instances", "DELETE", f"/autoscaling/groups?name={enc(web)}", status=409, code="SCALING_IN_PROGRESS")
    alike("asg delete group", "DELETE", f"/autoscaling/groups?name={enc(web)}&force=true", expect=204)
    for _ in range(60):
        if call(base, "GET", detail)[0] == 404:
            break
        time.sleep(1)
    refused("asg deleted group", "GET", detail, status=404, code="GROUP_NOT_FOUND")
    refused("asg delete missing group", "DELETE", f"/autoscaling/groups?name={n}-none&force=true", status=404, code="GROUP_NOT_FOUND")

    # --- Requests the schemas refuse.
    for label, method, path, body in (
        ("group nothing", "PUT", "/autoscaling/groups", {}),
        ("group fields", "PUT", "/autoscaling/groups", {"name": "a:b", "templateId": "lt-x", "templateVersion": "0", "subnetIds": ["subnet-x", 5], "min": -1, "max": 1001, "desired": 1.5, "healthCheckType": "TCP", "healthCheckGrace": 7201, "targetGroupArns": ["arn:aws:elasticloadbalancing:us-east-1:1:targetgroup/x"]}),
        ("group bounds", "PUT", "/autoscaling/groups", {"name": "g", "templateId": "lt-0123456789abcdef0", "subnetIds": ["subnet-0123456789abcdef0"], "min": 3, "max": 2, "desired": 5}),
        ("group types", "PUT", "/autoscaling/groups", {"create": "yes", "name": 5, "templateId": None, "subnetIds": "subnet-0123456789abcdef0", "min": "1", "max": None, "desired": True, "targetGroupArns": ["x"] * 11}),
        ("group body", "PUT", "/autoscaling/groups", None),
        ("capacity", "POST", "/autoscaling/groups/capacity", {"name": " ", "desired": 1001}),
        ("processes", "POST", "/autoscaling/groups/processes", {"name": "g", "processes": ["Launch", "Fly"], "suspend": "yes"}),
        ("processes empty", "POST", "/autoscaling/groups/processes", {"name": "g", "processes": [], "suspend": True}),
        ("refresh", "POST", "/autoscaling/groups/refresh", {"name": "g", "minHealthyPercentage": 101, "warmup": -1}),
        ("health", "POST", "/autoscaling/instances/health", {"instanceId": "i-xyz", "healthy": "no"}),
        ("terminate", "POST", "/autoscaling/instances/terminate", {"instanceId": 5}),
        ("standby", "POST", "/autoscaling/instances/standby", {"group": "", "instanceIds": [], "enter": True, "decrement": 1}),
        ("standby many", "POST", "/autoscaling/instances/standby", {"group": "g", "instanceIds": ["i-0123456789abcdef0"] * 21, "enter": True}),
        ("execute", "POST", "/autoscaling/policies/execute", {"group": "g", "policy": "", "honorCooldown": 1, "metricValue": "8", "breachThreshold": None}),
        ("policy type", "PUT", "/autoscaling/policies", {"type": "Predictive", "group": "g", "name": "p"}),
        ("policy target", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": -1, "predefined": "ALBRequestCountPerTarget", "custom": {"namespace": "", "name": " ", "stat": "p99", "dimensions": [{"name": "", "value": "v"}]}, "warmup": 3601}),
        ("policy target both", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": 1, "predefined": "ASGAverageNetworkIn", "custom": {"namespace": "N", "name": "M"}}),
        ("policy target none", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": 1, "custom": None}),
        ("policy target custom", "PUT", "/autoscaling/policies", {"type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": "1", "custom": "N/M"}),
        ("policy step", "PUT", "/autoscaling/policies", {"type": "StepScaling", "group": "g", "name": "p", "adjustmentType": "Exact", "steps": [{"lower": None, "upper": None, "adjustment": 1}, {"lower": "0", "adjustment": 1.5}, 3], "minAdjustmentMagnitude": 0}),
        ("policy step bounds", "PUT", "/autoscaling/policies", {"type": "StepScaling", "group": "g", "name": "p", "adjustmentType": "ChangeInCapacity", "steps": [{"lower": None, "upper": None, "adjustment": 1}]}),
        ("policy steps", "PUT", "/autoscaling/policies", {"type": "StepScaling", "group": "g", "name": "p", "adjustmentType": "ChangeInCapacity", "steps": []}),
        ("policy simple", "PUT", "/autoscaling/policies", {"type": "SimpleScaling", "group": "g", "name": "p:q", "adjustmentType": "ChangeInCapacity", "scalingAdjustment": 0.5, "minAdjustmentMagnitude": 1.5, "cooldown": 86401}),
        ("schedule", "PUT", "/autoscaling/scheduled-actions", {"group": "g", "name": "s", "startTime": "2026-12-08T09:00Z", "endTime": "2026-02-30T00:00:00Z", "recurrence": "* * *", "timeZone": " ", "min": 1001}),
        ("schedule empty", "PUT", "/autoscaling/scheduled-actions", {"group": "g", "name": "s", "timeZone": "UTC"}),
        ("schedule types", "PUT", "/autoscaling/scheduled-actions", {"group": "g", "name": "s", "startTime": 5, "desired": "2"}),
        ("hook", "PUT", "/autoscaling/lifecycle-hooks", {"group": "g", "name": "h", "transition": "launch", "heartbeatTimeout": 29, "defaultResult": "STOP"}),
        ("hook timeout", "PUT", "/autoscaling/lifecycle-hooks", {"group": "g", "name": "", "transition": "autoscaling:EC2_INSTANCE_LAUNCHING", "heartbeatTimeout": 7200.5}),
        ("complete", "POST", "/autoscaling/lifecycle-hooks/complete", {"group": "g", "hook": "h", "instanceId": "i-0", "result": "DONE"}),
    ):
        refused(f"asg bad {label}", method, path, body, code="VALIDATION_FAILED")
    for label, method, path in (
        ("detail query", "GET", "/autoscaling/groups/detail"),
        ("detail name", "GET", "/autoscaling/groups/detail?name=a:b"),
        ("delete force", "DELETE", "/autoscaling/groups?name=g&force=yes"),
        ("cancel query", "DELETE", "/autoscaling/groups/refresh?name=%20"),
        ("policy query", "DELETE", "/autoscaling/policies?group=g"),
        ("schedule query", "DELETE", "/autoscaling/scheduled-actions?name=s"),
        ("hook query", "DELETE", "/autoscaling/lifecycle-hooks?group=a:b&name="),
    ):
        refused(f"asg bad {label}", method, path, code="VALIDATION_FAILED")

    # --- Clean up the fixtures once the group's instances are gone.
    cw("DeleteAlarms", **{"AlarmNames.member.1": high, "AlarmNames.member.2": math})
    ec2("DeleteLaunchTemplate", LaunchTemplateId=lt)
    for s in subnets:
        for _ in range(30):
            if ec2("DeleteSubnet", SubnetId=s)[0] == 200:
                break
            time.sleep(1)
    for _ in range(30):
        if ec2("DeleteVpc", VpcId=vpc)[0] == 200:
            break
        time.sleep(1)
    must("p22 vpc deleted", "<vpcId>" not in ec2("DescribeVpcs", **{"VpcId.1": vpc})[1])


PY_GATEWAY = zipped({"app.py": (
    "import json\n\n"
    "def handler(e, c):\n"
    "    if e.get('type') in ('REQUEST', 'TOKEN'):\n"
    "        token = (e.get('headers') or {}).get('authorization') or e.get('authorizationToken') or ''\n"
    "        ok = token.endswith('allow')\n"
    "        if e.get('version') == '2.0':\n"
    "            return {'isAuthorized': ok}\n"
    "        effect = 'Allow' if ok else 'Deny'\n"
    "        return {'principalId': 'u1', 'policyDocument': {'Version': '2012-10-17', 'Statement': [{'Action': 'execute-api:Invoke', 'Effect': effect, 'Resource': e.get('methodArn', '*')}]}}\n"
    "    path = e.get('rawPath') or e.get('path') or ''\n"
    "    if path.endswith('/boom'):\n"
    "        raise ValueError('boom')\n"
    "    seen = {'path': path, 'query': e.get('rawQueryString') or e.get('queryStringParameters'), 'headers': e.get('headers'), 'body': e.get('body')}\n"
    "    return {'statusCode': 200, 'headers': {'content-type': 'application/json'}, 'body': json.dumps(seen)}\n"
)})


def epic23(base, sfx, step, must, steps):
    """Epic 23: API Gateway. HTTP APIs (routes, integrations, authorizers, stages), REST APIs, API keys and usage
    plans, and requests sent to the APIs with the reasons for their answers.

    Each API makes its own Lambda function (one function plays the backend and both authorizers, so the run keeps
    little emulator memory), HTTP API and REST API (named with `sfx`), and deletes them at the end. The console has no
    page that makes a REST API, so it is made straight in the emulator. Values are compared after `norm`: the suffix,
    generated IDs (in the order first seen), key values, times, request IDs and the time a call took; a function's log
    is compared by whether there is one.
    """
    acc = "000000000000"
    n = f"par23-{sfx}"
    fn = f"{n}-fn"
    enc = urllib.parse.quote
    lam = lambda method, path, body=None: aws("lambda", method, path, body)
    gw = lambda method, path, body=None: aws("apigateway", method, path, body)
    iam_ = lambda action, **x: aws("iam", "POST", "/", {"Action": action, "Version": "2010-05-08", **x})
    ids = {}

    def known(*values):
        for v in values:
            if isinstance(v, str) and v and v not in ids:
                ids[v] = f"ID{len(ids) + 1}"

    def learn(value):
        """Generated IDs in a reply, in the order they come."""
        if isinstance(value, dict):
            for k, v in value.items():
                if k in ("id", "deploymentId", "statementId", "integrationId", "authorizerId", "apiId") and isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9]{5,40}", v):
                    known(v)
                learn(v)
        elif isinstance(value, list):
            for v in value:
                learn(v)

    def norm(value):
        def walk(v):
            if isinstance(v, dict):
                return {k: (bool(x) if k == "log" and isinstance(x, list) else walk(x)) for k, x in v.items()}
            if isinstance(v, list):
                return [walk(x) for x in v]
            return v

        text = json.dumps(walk(value), sort_keys=True).replace(sfx, "X")
        for real, label in sorted(ids.items(), key=lambda kv: -len(kv[0])):
            text = re.sub(rf"(?<![A-Za-z0-9]){re.escape(real)}(?![A-Za-z0-9])", label, text)
        text = re.sub(r'"ms": \d+', '"ms": 0', text)
        text = re.sub(r'("name": "(?:date|x-amzn-requestid|apigw-requestid|x-amzn-trace-id|x-amz-apigw-id)", "value": )"[^"]*"', r'\1"X"', text)
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "TIME", text)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None):
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        learn(shown)
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", (got.get("error") or {}).get("code") == code)
        return got

    def ask(label, body, expect=200, status=None):
        """A request sent through the console; `status` is what the API must have answered."""
        got = alike(f"agw request {label}", "POST", "/apigateway/request", body, expect=expect)
        if status is not None:
            must(f"agw request {label} status", got.get("status") == status)
        return got

    mine = lambda key, field="name": lambda v: {**v, key: [x for x in v.get(key, []) if sfx in str(x.get(field, ""))]}

    # --- The function (a backend and both authorizers), made straight in the emulator, without a permission.
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    iam_("CreateRole", RoleName=fn, AssumeRolePolicyDocument=json.dumps(trust))
    made = lam("POST", "/2015-03-31/functions", {"FunctionName": fn, "Runtime": "python3.12", "Handler": "app.handler", "Role": f"arn:aws:iam::{acc}:role/{fn}", "Code": {"ZipFile": base64.b64encode(PY_GATEWAY).decode()}})
    must("p23 function made", made[0] in (200, 201))
    for _ in range(60):
        if '"State": "Active"' in lam("GET", f"/2015-03-31/functions/{fn}/configuration")[1].replace('":"', '": "'):
            break
        time.sleep(0.5)

    # --- An HTTP API: made, its integrations, authorizers, routes and stages, and the refusals.
    cors = {"allowOrigins": ["https://example.com"], "allowMethods": ["GET", "POST"], "allowHeaders": ["authorization"], "maxAge": 300}
    api = alike("agw create http api", "PUT", "/apigateway/http", {"name": f" {n}-http ", "description": "parity", "cors": cors}).get("id", "")
    refused("agw update missing http api", "PUT", "/apigateway/http", {"id": "zzzz9999", "name": "x"}, status=404, code="API_NOT_FOUND")
    refused("agw bad http api", "PUT", "/apigateway/http", {"name": " ", "cors": {"maxAge": 1.5}}, code="VALIDATION_FAILED")
    alike("agw update http api", "PUT", "/apigateway/http", {"id": api, "name": f"{n}-http", "description": "", "cors": cors})
    integ = alike("agw lambda integration", "PUT", "/apigateway/http/integrations", {"type": "lambda", "apiId": api, "functionName": fn}).get("id", "")
    proxy = alike("agw http integration", "PUT", "/apigateway/http/integrations", {"type": "http", "apiId": api, "url": " https://example.com/web ", "method": "GET", "timeoutMs": 5000}).get("id", "")
    refused("agw integration missing function", "PUT", "/apigateway/http/integrations", {"type": "lambda", "apiId": api, "functionName": f"{n}-none"}, status=404)
    refused("agw integration missing api", "PUT", "/apigateway/http/integrations", {"type": "http", "apiId": "zzzz9999", "url": "https://example.com"}, status=404, code="API_NOT_FOUND")
    refused("agw bad integration", "PUT", "/apigateway/http/integrations", {"type": "http", "apiId": api, "url": "ftp://x", "timeoutMs": 10}, code="VALIDATION_FAILED")
    custom = alike("agw lambda authorizer", "PUT", "/apigateway/http/authorizers", {"type": "lambda", "apiId": api, "name": "gate", "functionName": fn}).get("id", "")
    # A JWT authorizer needs an issuer with a discovery endpoint: a user pool of the emulator.
    idp = lambda action, **x: aws("cognito-idp", "POST", "/", x, f"AWSCognitoIdentityProviderService.{action}")
    pool = (json.loads(idp("CreateUserPool", PoolName=n)[1] or "{}").get("UserPool") or {}).get("Id", "")
    must("p23 user pool made", bool(pool))
    known(pool)
    issuer = f"https://cognito-idp.us-east-1.amazonaws.com/{pool}"
    jwt = alike("agw jwt authorizer", "PUT", "/apigateway/http/authorizers", {"type": "jwt", "apiId": api, "name": "users", "issuer": issuer, "audience": ["client1"]}).get("id", "")
    refused("agw bad authorizer", "PUT", "/apigateway/http/authorizers", {"type": "oidc", "apiId": api}, code="VALIDATION_FAILED")
    route = lambda key, target, **more: {"apiId": api, "key": key, "integrationId": target, **more}
    items = alike("agw route items", "PUT", "/apigateway/http/routes", route("GET /items/{id}", integ)).get("id", "")
    boom = alike("agw route boom", "PUT", "/apigateway/http/routes", route("GET /boom", integ)).get("id", "")
    secure = alike("agw route secure", "PUT", "/apigateway/http/routes", route("GET /secure", integ, authorizationType="CUSTOM", authorizerId=custom)).get("id", "")
    signed = alike("agw route jwt", "PUT", "/apigateway/http/routes", route("GET /jwt", integ, authorizationType="JWT", authorizerId=jwt, scopes=["read"])).get("id", "")
    web = alike("agw route web", "PUT", "/apigateway/http/routes", route("GET /web", proxy)).get("id", "")
    refused("agw route again", "PUT", "/apigateway/http/routes", route("GET /items/{id}", integ), status=409, code="ROUTE_EXISTS")
    refused("agw route missing id", "PUT", "/apigateway/http/routes", {**route("GET /other", integ), "id": "zzzz999"}, status=404, code="ROUTE_NOT_FOUND")
    refused("agw route without authorizer", "PUT", "/apigateway/http/routes", route("GET /x", integ, authorizationType="CUSTOM", scopes=["a"]), code="VALIDATION_FAILED")
    refused("agw bad route key", "PUT", "/apigateway/http/routes", route("GET /{a+}/b", integ), code="VALIDATION_FAILED")
    stage = {"apiId": api, "create": True, "name": "dev", "throttle": {"rate": 100, "burst": 50}, "routeSettings": [{"routeKey": "GET /items/{id}", "rate": 10.5, "burst": 5}], "accessLogGroup": f"/par23/{n}", "variables": {"env": "dev"}}
    alike("agw create stage", "PUT", "/apigateway/http/stages", stage)
    refused("agw create stage again", "PUT", "/apigateway/http/stages", stage, status=409, code="STAGE_EXISTS")
    refused("agw update missing stage", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "nope"}, status=404, code="STAGE_NOT_FOUND")
    refused("agw bad stage", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "a b", "variables": {"a-b": "x"}}, code="VALIDATION_FAILED")
    alike("agw deploy http", "POST", "/apigateway/deploy", {"id": api, "kind": "http", "stage": "dev", "description": "first"})
    refused("agw deploy missing stage", "POST", "/apigateway/deploy", {"id": api, "kind": "http", "stage": "nope"}, status=404)
    detail = f"/apigateway/http/detail?id={api}"
    # Integrations come in the order of their (random) IDs, and deployments made in the same millisecond too.
    steady = lambda v: {**v, "integrations": sorted(v.get("integrations", []), key=lambda i: i.get("uri") or ""), "deployments": sorted(v.get("deployments", []), key=lambda d: (d.get("description") or "", d.get("created") or ""))}
    alike("agw http api", "GET", detail, fix=steady)
    alike("agw apis", "GET", "/apigateway/apis", fix=mine("apis"))
    refused("agw missing http api", "GET", "/apigateway/http/detail?id=zzzz9999", status=404, code="API_NOT_FOUND")
    refused("agw bad api query", "GET", "/apigateway/http/detail?id=A", code="VALIDATION_FAILED")

    # --- Requests to the HTTP API, and what the console says about each.
    call_ = lambda method, path, **more: {"id": api, "kind": "http", "stage": "$default", "method": method, "path": path, **more}
    ask("http no permission", call_("GET", "/items/42"))
    alike("agw allow function", "POST", "/apigateway/permission", {"id": api, "functionName": fn})
    alike("agw allow function again", "POST", "/apigateway/permission", {"id": api, "functionName": fn})
    refused("agw allow missing function", "POST", "/apigateway/permission", {"id": api, "functionName": f"{n}-none"}, status=404)
    ask("http lambda", call_("GET", "/items/42", query="?x=1", headers=[{"name": "X-Par", "value": "1"}, {"name": "x-par", "value": "2"}]), status=200)
    ask("http post body", call_("POST", "/items/42", body='{"a":1}', headers=[{"name": "Content-Type", "value": "application/json"}]))
    ask("http function error", call_("GET", "/boom"))
    ask("http no route", call_("GET", "/nothing"), status=404)
    ask("http authorizer no header", call_("GET", "/secure"))
    ask("http authorizer deny", call_("GET", "/secure", headers=[{"name": "Authorization", "value": "Bearer deny"}]))
    ask("http authorizer allow", call_("GET", "/secure", headers=[{"name": "Authorization", "value": "Bearer allow"}]))
    ask("http jwt no header", call_("GET", "/jwt"))
    b64 = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
    token = ".".join([b64({"alg": "RS256", "kid": "k1"}), b64({"iss": issuer, "client_id": "client1", "token_use": "access", "scope": "write", "exp": 4102444800}), "c2ln"])
    ask("http jwt token", call_("GET", "/jwt", headers=[{"name": "Authorization", "value": f"Bearer {token}"}]))
    expired = ".".join([b64({"alg": "RS256"}), b64({"iss": issuer, "aud": "other", "exp": 1000}), "c2ln"])
    ask("http jwt expired", call_("GET", "/jwt", headers=[{"name": "Authorization", "value": expired}]))
    ask("http stage dev", {**call_("GET", "/items/7"), "stage": "dev"})
    ask("http missing stage", {**call_("GET", "/items/7"), "stage": "nope"})
    alike("agw stage throttle zero", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "$default", "throttle": {"rate": 0, "burst": 0}})
    ask("http stage throttled", call_("GET", "/items/1"))
    alike("agw route throttle zero", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "$default", "routeSettings": [{"routeKey": "GET /items/{id}", "rate": 0, "burst": 0}]})
    ask("http route throttled", call_("GET", "/items/1"))
    alike("agw throttle off", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "$default"})
    ask("http not throttled", call_("GET", "/items/1"))
    refused("agw bad request", "POST", "/apigateway/request", {**call_("GET", "x?y"), "headers": [{"name": "a b", "value": "v"}]}, code="VALIDATION_FAILED")
    refused("agw request missing api", "POST", "/apigateway/request", {**call_("GET", "/"), "id": "zzzz9999"}, status=404, code="API_NOT_FOUND")
    alike("agw http api allowed", "GET", detail, fix=steady)

    # --- Changes, refusals, and deletes.
    alike("agw update route", "PUT", "/apigateway/http/routes", {**route("GET /items/{itemId}", proxy), "id": items})
    alike("agw update integration", "PUT", "/apigateway/http/integrations", {"type": "lambda", "apiId": api, "id": integ, "functionName": fn, "payloadVersion": "1.0", "timeoutMs": 6000})
    alike("agw update authorizer", "PUT", "/apigateway/http/authorizers", {"type": "lambda", "apiId": api, "id": custom, "name": "gate2", "functionName": fn, "simpleResponses": False, "ttl": 60, "identitySource": ["$request.header.X-Key"]})
    alike("agw update jwt authorizer", "PUT", "/apigateway/http/authorizers", {"type": "jwt", "apiId": api, "id": jwt, "name": "users", "issuer": issuer, "audience": ["client1", "client2"]})
    alike("agw update stage", "PUT", "/apigateway/http/stages", {"apiId": api, "name": "dev", "autoDeploy": False, "throttle": {"rate": 5, "burst": 1}, "accessLogGroup": None, "variables": {"env": "test"}})
    alike("agw http api changed", "GET", detail, fix=steady)
    # The emulator names the routes in no set order.
    in_use = lambda v: {**v, "error": {**v["error"], "message": re.sub(r"\[([^\]]*)\]", lambda m: "[" + ", ".join(sorted(norm(m.group(1)).split(", "))) + "]", v["error"]["message"])}} if "error" in v else v
    got = alike("agw delete integration in use", "DELETE", f"/apigateway/http/integrations?apiId={api}&id={integ}", expect=409, fix=in_use)
    must("agw delete integration in use code", (got.get("error") or {}).get("code") == "INTEGRATION_IN_USE")
    refused("agw delete missing route", "DELETE", f"/apigateway/http/routes?apiId={api}&id=zzzz999", status=404, code="ROUTE_NOT_FOUND")
    refused("agw delete missing integration", "DELETE", f"/apigateway/http/integrations?apiId={api}&id=zzzz999", status=404, code="INTEGRATION_NOT_FOUND")
    refused("agw delete missing authorizer", "DELETE", f"/apigateway/http/authorizers?apiId={api}&id=zzzz999", status=404, code="AUTHORIZER_NOT_FOUND")
    refused("agw delete missing stage", "DELETE", f"/apigateway/http/stages?apiId={api}&name=nope", status=404, code="STAGE_NOT_FOUND")
    refused("agw bad delete query", "DELETE", f"/apigateway/http/routes?apiId={api}", code="VALIDATION_FAILED")
    for r in (items, boom, secure, signed, web):
        alike("agw delete route", "DELETE", f"/apigateway/http/routes?apiId={api}&id={r}", expect=204)
    alike("agw delete integration", "DELETE", f"/apigateway/http/integrations?apiId={api}&id={integ}", expect=204)
    alike("agw delete authorizer", "DELETE", f"/apigateway/http/authorizers?apiId={api}&id={custom}", expect=204)
    alike("agw delete stage", "DELETE", f"/apigateway/http/stages?apiId={api}&name=dev", expect=204)
    alike("agw http api emptied", "GET", detail, fix=steady)
    alike("agw delete http api", "DELETE", f"/apigateway/http?id={api}", expect=204)
    refused("agw delete http api again", "DELETE", f"/apigateway/http?id={api}", status=404, code="API_NOT_FOUND")

    # --- A REST API, made straight in the emulator: GET /orders (mock, needs a key), GET /orders/{id} (Lambda).
    rest = json.loads(gw("POST", "/restapis", {"name": f"{n}-rest", "description": "parity", "endpointConfiguration": {"types": ["REGIONAL"]}})[1] or "{}").get("id", "")
    must("p23 rest api made", bool(rest))
    known(rest)
    root = (json.loads(gw("GET", f"/restapis/{rest}/resources")[1] or "{}").get("item") or [{}])[0].get("id", "")
    orders = json.loads(gw("POST", f"/restapis/{rest}/resources/{root}", {"pathPart": "orders"})[1] or "{}").get("id", "")
    order = json.loads(gw("POST", f"/restapis/{rest}/resources/{orders}", {"pathPart": "{id}"})[1] or "{}").get("id", "")
    known(root, orders, order)
    method = f"/restapis/{rest}/resources/{orders}/methods"
    gw("PUT", f"{method}/GET", {"authorizationType": "NONE", "apiKeyRequired": True})
    gw("PUT", f"{method}/GET/integration", {"type": "MOCK", "requestTemplates": {"application/json": '{"statusCode": 200}'}})
    gw("PUT", f"{method}/GET/responses/200", {})
    gw("PUT", f"{method}/GET/integration/responses/200", {"responseTemplates": {"application/json": '{"orders": []}'}})
    uri = f"arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:{acc}:function:{fn}/invocations"
    gw("PUT", f"/restapis/{rest}/resources/{order}/methods/GET", {"authorizationType": "NONE"})
    gw("PUT", f"/restapis/{rest}/resources/{order}/methods/GET/integration", {"type": "AWS_PROXY", "httpMethod": "POST", "uri": uri})
    deployed = gw("POST", f"/restapis/{rest}/deployments", {"stageName": "dev", "variables": {"env": "dev"}})
    must("p23 rest api deployed", deployed[0] in (200, 201))
    rdetail = f"/apigateway/rest/detail?id={rest}"
    alike("agw rest api", "GET", rdetail)
    alike("agw apis with rest", "GET", "/apigateway/apis", fix=mine("apis"))

    send = lambda method, path, **more: {"id": rest, "kind": "rest", "stage": "dev", "method": method, "path": path, **more}
    ask("rest no key", send("GET", "/orders"), status=403)
    key = alike("agw create key", "PUT", "/apigateway/keys", {"name": f" {n}-key ", "description": "parity"}).get("id", "")
    value = call(base, "GET", f"/apigateway/keys/value?id={key}")[1].get("value", "")
    known(value)
    alike("agw key value", "GET", f"/apigateway/keys/value?id={key}")
    with_key = [{"name": "x-api-key", "value": value}]
    ask("rest key not in plan", send("GET", "/orders", headers=with_key), status=403)
    plan_body = {"name": f"{n}-plan", "description": "parity", "throttle": {"rate": 100, "burst": 50}, "quota": {"limit": 1000, "period": "DAY"}, "stages": [{"apiId": rest, "stage": "dev"}], "keyIds": [key]}
    plan = alike("agw create plan", "PUT", "/apigateway/usage-plans", plan_body).get("id", "")
    ask("rest key in plan", send("GET", "/orders", headers=with_key), status=200)
    ask("rest wrong key", send("GET", "/orders", headers=[{"name": "x-api-key", "value": "nope"}]))
    ask("rest missing method", send("POST", "/orders"), status=403)
    ask("rest missing path", send("GET", "/nothing/here"))
    ask("rest lambda no permission", send("GET", "/orders/7"))
    alike("agw allow rest function", "POST", "/apigateway/permission", {"id": rest, "functionName": fn})
    ask("rest lambda", send("GET", "/orders/7", query="a=1&a=2"))
    ask("rest function error", send("GET", "/orders/boom"))
    ask("rest missing stage", send("GET", "/orders", stage="nope"))
    gw("PUT", f"{method}/DELETE", {"authorizationType": "NONE"})
    gw("PUT", f"{method}/DELETE/integration", {"type": "MOCK", "requestTemplates": {"application/json": '{"statusCode": 200}'}})
    ask("rest method not deployed", send("DELETE", "/orders"), status=403)
    gw("PATCH", f"{method}/GET", {"patchOperations": [{"op": "replace", "path": "/apiKeyRequired", "value": "false"}]})
    ask("rest key change not deployed", send("GET", "/orders"))
    alike("agw deploy rest", "POST", "/apigateway/deploy", {"id": rest, "kind": "rest", "stage": "dev", "description": "second"})
    ask("rest key change deployed", send("GET", "/orders"))
    alike("agw rest throttle zero", "PUT", "/apigateway/rest/stages", {"id": rest, "stage": "dev", "throttle": {"rate": 0, "burst": 0}})
    ask("rest throttled", send("GET", "/orders"))
    alike("agw rest throttle off", "PUT", "/apigateway/rest/stages", {"id": rest, "stage": "dev", "throttle": None})
    alike("agw rest throttle off again", "PUT", "/apigateway/rest/stages", {"id": rest, "stage": "dev", "throttle": None})
    refused("agw rest missing stage", "PUT", "/apigateway/rest/stages", {"id": rest, "stage": "nope", "throttle": None}, status=404, code="STAGE_NOT_FOUND")
    refused("agw bad rest stage", "PUT", "/apigateway/rest/stages", {"id": rest, "stage": "dev"}, code="VALIDATION_FAILED")
    # Deployments made in the same second come in the order of their (random) IDs.
    by_description = lambda v: {**v, "deployments": sorted(v.get("deployments", []), key=lambda d: d.get("description") or "")}
    alike("agw rest api used", "GET", rdetail, fix=by_description)
    alike("agw keys", "GET", "/apigateway/keys", fix=mine("keys"))
    alike("agw plans", "GET", "/apigateway/usage-plans", fix=mine("plans"))
    alike("agw usage", "GET", f"/apigateway/usage-plans/usage?id={plan}")

    # --- Keys and plans: changed, refused, deleted (a plan with an API stage included).
    alike("agw update key", "PUT", "/apigateway/keys", {"id": key, "name": f"{n}-key2", "description": "", "enabled": False})
    alike("agw update plan", "PUT", "/apigateway/usage-plans", {"id": plan, "name": f"{n}-plan2", "throttle": None, "quota": None, "stages": [], "keyIds": []})
    alike("agw plans changed", "GET", "/apigateway/usage-plans", fix=mine("plans"))
    alike("agw update plan back", "PUT", "/apigateway/usage-plans", {**plan_body, "id": plan, "quota": {"limit": 5, "period": "WEEK"}})
    alike("agw keys changed", "GET", "/apigateway/keys", fix=mine("keys"))
    refused("agw plan missing key", "PUT", "/apigateway/usage-plans", {**plan_body, "id": plan, "keyIds": [key, "zzzz999"]}, status=404, code="KEY_NOT_FOUND")
    refused("agw update missing key", "PUT", "/apigateway/keys", {"id": "zzzz999", "name": "x"}, status=404, code="KEY_NOT_FOUND")
    refused("agw update missing plan", "PUT", "/apigateway/usage-plans", {"id": "zzzz999", "name": "x"}, status=404, code="PLAN_NOT_FOUND")
    refused("agw missing key value", "GET", "/apigateway/keys/value?id=zzzz999", status=404, code="KEY_NOT_FOUND")
    refused("agw missing usage", "GET", "/apigateway/usage-plans/usage?id=zzzz999", status=404, code="PLAN_NOT_FOUND")
    refused("agw bad plan", "PUT", "/apigateway/usage-plans", {"name": "p", "quota": {"limit": 0, "period": "YEAR"}}, code="VALIDATION_FAILED")
    refused("agw bad key", "PUT", "/apigateway/keys", {"name": " "}, code="VALIDATION_FAILED")
    alike("agw delete plan", "DELETE", f"/apigateway/usage-plans?id={plan}", expect=204)
    refused("agw delete plan again", "DELETE", f"/apigateway/usage-plans?id={plan}", status=404, code="PLAN_NOT_FOUND")
    alike("agw delete key", "DELETE", f"/apigateway/keys?id={key}", expect=204)
    refused("agw delete key again", "DELETE", f"/apigateway/keys?id={key}", status=404, code="KEY_NOT_FOUND")
    alike("agw delete rest api", "DELETE", f"/apigateway/rest?id={rest}", expect=204)
    refused("agw delete rest api again", "DELETE", f"/apigateway/rest?id={rest}", status=404, code="API_NOT_FOUND")
    refused("agw missing rest api", "GET", rdetail, status=404, code="API_NOT_FOUND")

    lam("DELETE", f"/2015-03-31/functions/{fn}")
    iam_("DeleteRole", RoleName=fn)
    idp("DeleteUserPool", UserPoolId=pool)
    must("p23 function deleted", lam("GET", f"/2015-03-31/functions/{fn}/configuration")[0] == 404)


PY_STATES = zipped({"app.py": (
    "def handler(e, c):\n"
    "    print('ORDER', e)\n"
    "    if isinstance(e, dict) and e.get('fail'):\n"
    "        raise ValueError('bad order')\n"
    "    return {'double': (e.get('n', 1) if isinstance(e, dict) else 1) * 2}\n"
)})


def epic24(base, sfx, step, must, steps):
    """Epic 24: Step Functions. State machines (their states, role checks, versions, aliases and tags), Standard
    executions with their steps and the reasons they ended (success, Retry then Catch, a role without
    lambda:InvokeFunction), task tokens, stop and redrive, Express runs with their log lines, TestState, and the
    definition editor's writes. Then Cognito: a user pool and what it holds, signing in (with its refusals and a
    trigger), an identity pool and the credentials it gives, all made through the console.

    Each API gets its own roles, Lambda function (one function serves every case, so the run keeps little emulator
    memory), queue, log group and state machines (named with `sfx`), made straight in the emulator, except the Express
    state machine, which the console creates. Executions are waited for in the emulator, the same way for both APIs.
    Values are compared after `norm`: the suffix, task tokens (in the order first seen), times, UUIDs, the time a run
    took, and the role session in an AccessDenied cause; a function's log is compared by whether there is one.
    """
    acc = "000000000000"
    n = f"par24-{sfx}"
    fn = f"{n}-fn"
    role, bare = f"{n}-sfn", f"{n}-bare"
    role_arn = f"arn:aws:iam::{acc}:role/{role}"
    fn_arn = f"arn:aws:lambda:us-east-1:{acc}:function:{fn}"
    group = f"/par24/{n}"
    q = lambda arn: urllib.parse.quote(arn, safe="")
    lam = lambda method, path, body=None: aws("lambda", method, path, body)
    iam_ = lambda action, **x: aws("iam", "POST", "/", {"Action": action, "Version": "2010-05-08", **x})
    sq = lambda action, **f: aws("sqs", "POST", "/", f, f"AmazonSQS.{action}")
    lg = lambda action, **f: aws("logs", "POST", "/", f, f"Logs_20140328.{action}")
    st = lambda action, **x: json.loads(aws("states", "POST", "/", x, f"AWSStepFunctions.{action}")[1] or "{}")
    tokens = {}

    def learn(value):
        """Task tokens in a reply, in the order they come."""
        if isinstance(value, dict):
            for k, v in value.items():
                if k == "tokens" and isinstance(v, list):
                    for t in v:
                        if isinstance(t, str) and t not in tokens:
                            tokens[t] = f"TOKEN{len(tokens) + 1}"
                learn(v)
        elif isinstance(value, list):
            for v in value:
                learn(v)

    def norm(value):
        def walk(v):
            if isinstance(v, dict):
                # A start's log lines are compared; an execution's function log by whether there is one.
                return {k: (bool(x) if k == "log" and isinstance(x, list) and "sync" not in v else walk(x)) for k, x in v.items()}
            if isinstance(v, list):
                return [walk(x) for x in v]
            return v

        text = json.dumps(walk(value), sort_keys=True).replace(sfx, "X")
        for real, label in sorted(tokens.items(), key=lambda kv: -len(kv[0])):
            text = text.replace(real, label)
        text = re.sub(r'"ms": \d+', '"ms": 0', text)
        text = re.sub(r"(Succeeded in )[\d.,]+ s", r"\1N s", text)
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "TIME", text)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r"(assumed-role/[^/\\\"]+/)[^ \\\"]+", r"\1SESSION", text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None):
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        learn(shown)
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", (got.get("error") or {}).get("code") == code)
        return got

    def settle(arn, redriven=False, tries=180):
        """Until the execution has ended (and, after a redrive, its second run too)."""
        d = {}
        for _ in range(tries):
            d = st("DescribeExecution", executionArn=arn)
            if d.get("status") not in (None, "RUNNING", "PENDING_REDRIVE") and (not redriven or d.get("redriveCount", 0) >= 1):
                return d
            time.sleep(0.5)
        return d

    def asking(arn, tries=120):
        """Until the execution waits for its token: TaskScheduled seen, and no new event for a second and a half."""
        count, still = -1, 0
        for _ in range(tries):
            events = st("GetExecutionHistory", executionArn=arn, maxResults=1000).get("events", [])
            scheduled = any(e.get("type") == "TaskScheduled" for e in events)
            still = still + 1 if scheduled and len(events) == count else 0
            if still >= 3:
                return True
            count = len(events)
            time.sleep(0.5)
        return False

    mine = lambda v: {**v, "machines": [m for m in v.get("machines", []) if sfx in m.get("name", "")]}
    start = lambda label, body: alike(f"sfn start {label}", "POST", "/stepfunctions/executions", body).get("arn", "")
    mdetail = lambda arn: f"/stepfunctions/state-machines/detail?arn={q(arn)}"
    edetail = lambda arn: f"/stepfunctions/executions/detail?arn={q(arn)}"

    # --- The function, its role and the state machines' roles, a queue and a log group, straight in the emulator.
    trust = lambda service: json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"}]})
    allow = lambda *actions: json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": list(actions), "Resource": "*"}]})
    iam_("CreateRole", RoleName=fn, AssumeRolePolicyDocument=trust("lambda.amazonaws.com"))
    iam_("AttachRolePolicy", RoleName=fn, PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    for r in (role, bare):
        must(f"p24 role {r.rsplit('-', 1)[1]} made", iam_("CreateRole", RoleName=r, AssumeRolePolicyDocument=trust("states.amazonaws.com"))[0] == 200)
    iam_("PutRolePolicy", RoleName=role, PolicyName="base", PolicyDocument=allow("logs:*", "sqs:SendMessage"))
    made = lam("POST", "/2015-03-31/functions", {"FunctionName": fn, "Runtime": "python3.12", "Handler": "app.handler", "Role": f"arn:aws:iam::{acc}:role/{fn}", "Code": {"ZipFile": base64.b64encode(PY_STATES).decode()}})
    must("p24 function made", made[0] in (200, 201))
    for _ in range(60):
        if '"State": "Active"' in lam("GET", f"/2015-03-31/functions/{fn}/configuration")[1].replace('":"', '": "'):
            break
        time.sleep(0.5)
    queue = json.loads(sq("CreateQueue", QueueName=f"{n}-asks")[1] or "{}").get("QueueUrl", "")
    must("p24 queue made", bool(queue))
    lg("CreateLogGroup", logGroupName=group)

    # --- State machines: Retry and Catch around the function, one whose role may not call it, one that waits for a token.
    std_def = {
        "Comment": "parity",
        "StartAt": "Double",
        "TimeoutSeconds": 300,
        "States": {
            "Double": {
                "Type": "Task",
                "Resource": "arn:aws:states:::lambda:invoke",
                "Parameters": {"FunctionName": fn, "Payload.$": "$"},
                "ResultSelector": {"value.$": "$.Payload"},
                "Retry": [{"ErrorEquals": ["ValueError"], "IntervalSeconds": 1, "MaxAttempts": 2, "BackoffRate": 1.5}],
                "Catch": [{"ErrorEquals": ["States.ALL"], "Next": "Failed"}],
                "Next": "Check",
            },
            "Check": {"Type": "Choice", "Choices": [{"Variable": "$.value.double", "NumericGreaterThan": 100, "Next": "Big"}], "Default": "Done"},
            "Big": {"Type": "Pass", "Next": "Done"},
            "Done": {"Type": "Succeed"},
            "Failed": {"Type": "Fail", "Error": "OrderFailed", "Cause": "The order could not be doubled"},
        },
    }
    std = st("CreateStateMachine", name=f"{n}-std", definition=json.dumps(std_def), roleArn=role_arn, type="STANDARD").get("stateMachineArn", "")
    must("p24 std made", bool(std))
    st("TagResource", resourceArn=std, tags=[{"key": "team", "value": "parity"}, {"key": "app", "value": "orders"}])
    version = st("PublishStateMachineVersion", stateMachineArn=std).get("stateMachineVersionArn", "")
    st("CreateStateMachineAlias", name="live", routingConfiguration=[{"stateMachineVersionArn": version, "weight": 100}])
    denied_def = {"StartAt": "Call", "States": {"Call": {"Type": "Task", "Resource": fn_arn, "End": True}}}
    denied = st("CreateStateMachine", name=f"{n}-denied", definition=json.dumps(denied_def), roleArn=f"arn:aws:iam::{acc}:role/{bare}", type="STANDARD").get("stateMachineArn", "")
    ask = {"QueueUrl": queue, "MessageBody": {"token.$": "$$.Task.Token", "order.$": "$.order"}}
    wait_def = {"StartAt": "Ask", "States": {"Ask": {"Type": "Task", "Resource": "arn:aws:states:::sqs:sendMessage.waitForTaskToken", "Parameters": ask, "TimeoutSeconds": 600, "Next": "Thanks"}, "Thanks": {"Type": "Pass", "End": True}}}
    wait = st("CreateStateMachine", name=f"{n}-wait", definition=json.dumps(wait_def), roleArn=role_arn, type="STANDARD").get("stateMachineArn", "")
    must("p24 machines made", bool(denied) and bool(wait))

    alike("sfn machines", "GET", "/stepfunctions/state-machines", fix=mine)
    alike("sfn machine before grant", "GET", mdetail(std))
    iam_("PutRolePolicy", RoleName=role, PolicyName="invoke", PolicyDocument=allow("lambda:InvokeFunction"))
    alike("sfn machine after grant", "GET", mdetail(std))
    alike("sfn machine denied", "GET", mdetail(denied))
    alike("sfn machine wait", "GET", mdetail(wait))

    # --- Standard runs: success, a function that raises (Retry, then Catch), and a role without lambda:InvokeFunction.
    ok = start("ok", {"arn": std, "input": '{"n": 21}', "name": "ok"})
    boom = start("boom", {"arn": std, "input": '{"fail": true}', "name": "boom"})
    no = start("denied", {"arn": denied, "name": "denied"})
    for arn in (ok, boom, no):
        settle(arn)
    alike("sfn execution ok", "GET", edetail(ok))
    got = alike("sfn execution boom", "GET", edetail(boom))
    must("sfn execution boom has the function log", bool(got.get("log")))
    alike("sfn execution denied", "GET", edetail(no))
    alike("sfn machine with executions", "GET", mdetail(std))

    # --- Task tokens: a run that waits, then success; another, then failure; an unknown token; a token used twice.
    w1 = start("wait success", {"arn": wait, "input": '{"order": 7}', "name": "w1"})
    must("sfn w1 asks", asking(w1))
    got = alike("sfn execution waiting", "GET", edetail(w1))
    token = ((got.get("waiting") or {}).get("tokens") or [""])[0]
    must("sfn waiting token seen", bool(token))
    alike("sfn token success", "POST", "/stepfunctions/task-token", {"outcome": "success", "token": token, "output": '{"approved": true}'}, expect=204)
    settle(w1)
    alike("sfn execution approved", "GET", edetail(w1))
    alike("sfn token again", "POST", "/stepfunctions/task-token", {"outcome": "success", "token": token}, expect=None)
    w2 = start("wait failure", {"arn": wait, "input": '{"order": 8}', "name": "w2"})
    must("sfn w2 asks", asking(w2))
    got = alike("sfn execution waiting again", "GET", edetail(w2))
    token = ((got.get("waiting") or {}).get("tokens") or [""])[0]
    alike("sfn token failure", "POST", "/stepfunctions/task-token", {"outcome": "failure", "token": token, "error": " Rejected ", "cause": "Out of stock"}, expect=204)
    settle(w2)
    alike("sfn execution rejected", "GET", edetail(w2))
    # A callback that never comes: the task times out (TimeoutSeconds 1).
    late_def = {"StartAt": "Ask", "States": {"Ask": {**wait_def["States"]["Ask"], "TimeoutSeconds": 1, "End": True}}}
    del late_def["States"]["Ask"]["Next"]
    late = st("CreateStateMachine", name=f"{n}-late", definition=json.dumps(late_def), roleArn=role_arn, type="STANDARD").get("stateMachineArn", "")
    must("p24 late made", bool(late))
    w0 = start("late callback", {"arn": late, "input": '{"order": 6}', "name": "w0"})
    settle(w0)
    alike("sfn execution callback timed out", "GET", edetail(w0))
    refused("sfn token invalid", "POST", "/stepfunctions/task-token", {"outcome": "success", "token": "nope"}, code="TASK_TOKEN_INVALID")
    refused("sfn bad token", "POST", "/stepfunctions/task-token", {"outcome": "maybe", "token": ""}, code="VALIDATION_FAILED")
    refused("sfn bad token output", "POST", "/stepfunctions/task-token", {"outcome": "success", "token": " ", "output": "{"}, code="VALIDATION_FAILED")

    # --- Stop and redrive.
    w3 = start("wait stop", {"arn": wait, "input": '{"order": 9}', "name": "w3"})
    must("sfn w3 asks", asking(w3))
    alike("sfn stop", "POST", "/stepfunctions/executions/stop", {"arn": w3, "error": " Cancelled ", "cause": "By the parity check"}, expect=204)
    settle(w3)
    alike("sfn execution stopped", "GET", edetail(w3))
    refused("sfn redrive succeeded", "POST", "/stepfunctions/executions/redrive", {"arn": ok}, status=409, code="EXECUTION_NOT_REDRIVABLE")
    alike("sfn redrive denied", "POST", "/stepfunctions/executions/redrive", {"arn": no}, expect=204)
    settle(no, redriven=True)
    alike("sfn execution redriven", "GET", edetail(no))
    refused("sfn bad stop", "POST", "/stepfunctions/executions/stop", {"arn": ok, "error": "e" * 300}, code="VALIDATION_FAILED")
    refused("sfn bad redrive", "POST", "/stepfunctions/executions/redrive", None, code="VALIDATION_FAILED")

    # --- Express: created by the console, then logging turned on; a synchronous run with its log lines.
    exp_def = json.dumps({"StartAt": "Hello", "States": {"Hello": {"Type": "Pass", "Result": {"hello": "world"}, "Next": "Done"}, "Done": {"Type": "Succeed"}}})
    body = {"name": f" {n}-exp ", "type": "EXPRESS", "definition": exp_def, "roleArn": role_arn, "logLevel": "OFF", "includeExecutionData": False, "logGroup": None}
    exp = alike("sfn create express", "PUT", "/stepfunctions/state-machines", body).get("arn", "")
    refused("sfn create express again", "PUT", "/stepfunctions/state-machines", {**body, "definition": exp_def.replace("world", "again")}, status=409, code="STATE_MACHINE_EXISTS")
    bad_def = json.dumps({"StartAt": "A", "States": {"A": {"Type": "Pass", "Next": "Nope"}}})
    refused("sfn invalid definition", "PUT", "/stepfunctions/state-machines", {**body, "name": f"{n}-bad", "definition": bad_def}, code="INVALID_DEFINITION")
    refused("sfn bad machine", "PUT", "/stepfunctions/state-machines", {**body, "name": "a b", "definition": '{"StartAt": "A",}', "logLevel": "ALL"}, code="VALIDATION_FAILED")
    refused("sfn machine without log group", "PUT", "/stepfunctions/state-machines", {**body, "logLevel": "ERROR"}, code="VALIDATION_FAILED")
    alike("sfn update express logging", "PUT", "/stepfunctions/state-machines", {**body, "arn": exp, "logLevel": "ALL", "includeExecutionData": True, "logGroup": f" {group} "})
    alike("sfn express machine", "GET", mdetail(exp))
    got = alike("sfn start express", "POST", "/stepfunctions/executions", {"arn": exp, "input": '{"a": 1}'})
    must("sfn express log lines", bool(got.get("log")))
    alike("sfn start express failing", "POST", "/stepfunctions/executions", {"arn": exp, "input": "{}", "name": "a" * 81}, expect=400)

    # --- TestState.
    pass_state = json.dumps({"Type": "Pass", "Parameters": {"total.$": "States.MathAdd($.a, 1)"}, "Next": "After"})
    alike("sfn test pass", "POST", "/stepfunctions/test-state", {"state": pass_state, "input": '{"a": 1}', "roleArn": role_arn})
    alike("sfn test fail", "POST", "/stepfunctions/test-state", {"state": json.dumps({"Type": "Fail", "Error": "Nope", "Cause": "Testing"}), "roleArn": role_arn})
    refused("sfn bad test state", "POST", "/stepfunctions/test-state", {"state": "[]", "input": 5, "roleArn": "x"}, code="VALIDATION_FAILED")

    # --- Missing things, and bad requests.
    missing = f"arn:aws:states:us-east-1:{acc}:stateMachine:{n}-none"
    gone = f"arn:aws:states:us-east-1:{acc}:execution:{n}-std:none"
    refused("sfn missing machine", "GET", mdetail(missing), status=404, code="STATE_MACHINE_NOT_FOUND")
    refused("sfn start missing machine", "POST", "/stepfunctions/executions", {"arn": missing}, status=404, code="STATE_MACHINE_NOT_FOUND")
    refused("sfn missing execution", "GET", edetail(gone), status=404, code="EXECUTION_NOT_FOUND")
    refused("sfn stop missing execution", "POST", "/stepfunctions/executions/stop", {"arn": gone}, status=404, code="EXECUTION_NOT_FOUND")
    refused("sfn redrive missing execution", "POST", "/stepfunctions/executions/redrive", {"arn": gone}, status=404, code="EXECUTION_NOT_FOUND")
    refused("sfn bad machine query", "GET", "/stepfunctions/state-machines/detail?arn=nope", code="VALIDATION_FAILED")
    refused("sfn bad start", "POST", "/stepfunctions/executions", {"arn": "x", "input": "{", "name": "a b"}, code="VALIDATION_FAILED")

    # --- Cognito: a user pool with its clients, group, domain, resource server and users, made by the console;
    # signing in (a password client, a secret client with the admin flow, a new password challenge, refusals,
    # a trigger without and with permission), then an identity pool and the credentials it gives.
    # Random IDs (pool, clients, the key's kid) are learned as labels; tokens, access keys and the claims
    # that change with each sign-in are left out.
    cg = "/cognito"
    VOLATILE = ("exp", "iat", "auth_time", "jti", "origin_jti", "event_id")

    def label(real, name):
        if real and real not in tokens:
            tokens[real] = name

    def signed(v):
        for key in ("idToken", "accessToken"):
            if v.get(key):
                v[key] = "JWT"
        for key in ("id", "access"):
            d = v.get(key)
            if isinstance(d, dict):
                label((d.get("header") or {}).get("kid"), "KID")
                (d.get("header") or {}).pop("kid", None)
                for c in VOLATILE:
                    (d.get("claims") or {}).pop(c, None)
        return v

    def granted(v):
        if v.get("accessKeyId"):
            v["accessKeyId"] = "KEY"
        return v

    def made(label_, body, name, key="id"):
        # Learned before the reply is compared, so both APIs' IDs read the same.
        got = alike(label_, "PUT", f"{cg}/{'user-pools' if name == 'POOL' else 'clients'}", body, fix=lambda v: (label(v.get(key, ""), name), v)[1])
        return got.get(key, "")

    pool_body = {"name": f" {n}-pool ", "usernameAttributes": ["email"], "minLength": 8, "requireUppercase": False, "requireLowercase": True, "requireNumbers": True, "requireSymbols": False, "temporaryDays": 7, "adminCreateOnly": False, "deletionProtection": False, "triggers": []}
    pool = made("cg create pool", pool_body, "POOL")
    must("cg pool made", bool(pool))
    client = lambda name, **x: {"poolId": pool, "name": name, "generateSecret": False, "flows": ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"], "oauthFlows": [], "scopes": [], "callbackUrls": [], "accessMinutes": 60, "idMinutes": 60, "refreshDays": 30, **x}
    app = made("cg create app client", client("app"), "CLIENT_APP")
    svc = made("cg create secret client", client("svc", generateSecret=True, flows=["ALLOW_ADMIN_USER_PASSWORD_AUTH"], accessMinutes=30, idMinutes=30, refreshDays=7), "CLIENT_SVC")
    srp = made("cg create srp client", client("srp", flows=["ALLOW_USER_SRP_AUTH"]), "CLIENT_SRP")
    alike("cg update app client", "PUT", f"{cg}/clients", client("app", id=app, callbackUrls=[" https://example.com/cb "], idMinutes=120))
    group = {"poolId": pool, "name": "editors", "description": " Can edit ", "precedence": 1, "roleArn": None}
    alike("cg create group", "PUT", f"{cg}/groups", group)
    alike("cg update group", "PUT", f"{cg}/groups", {**group, "description": "Edits", "precedence": 2})
    alike("cg domain", "PUT", f"{cg}/domain", {"poolId": pool, "domain": f"par24-{sfx}".lower()})
    server = {"poolId": pool, "identifier": "https://api.example.com", "name": "orders", "scopes": [{"name": "read", "description": "Read orders"}]}
    alike("cg resource server", "PUT", f"{cg}/resource-servers", server)
    alike("cg resource server again", "PUT", f"{cg}/resource-servers", {**server, "scopes": [{"name": "read", "description": "Read"}, {"name": "write", "description": "Write"}]})
    made("cg create m2m client", client("m2m", generateSecret=True, flows=[], oauthFlows=["client_credentials"], scopes=["https://api.example.com/read"]), "CLIENT_M2M")
    user = lambda username, password, permanent, **x: {"poolId": pool, "username": username, "email": "", "emailVerified": True, "password": password, "permanent": permanent, **x}
    alike("cg create user", "PUT", f"{cg}/users", user("ann@example.com", "goodpass12", True))
    alike("cg create temporary user", "PUT", f"{cg}/users", user("tmp@example.com", "temppass12", False, emailVerified=False))
    refused("cg weak password", "PUT", f"{cg}/users", user("weak@example.com", "short", True), code="PASSWORD_POLICY")
    refused("cg user exists", "PUT", f"{cg}/users", user("ann@example.com", "goodpass12", True), status=409, code="USER_EXISTS")
    alike("cg add to group", "POST", f"{cg}/users/action", {"poolId": pool, "username": "ann@example.com", "action": "add-to-group", "group": "editors"}, expect=204)
    alike("cg users", "GET", f"{cg}/users?poolId={pool}")
    alike("cg users filtered", "GET", f"{cg}/users?poolId={pool}&filter=%20ann%22")
    alike("cg pools", "GET", f"{cg}/user-pools", fix=lambda v: {"pools": [p for p in v.get("pools", []) if sfx in p.get("name", "")]})
    alike("cg pool", "GET", f"{cg}/user-pools/detail?id={pool}")

    sign = lambda label_, client_id, username, password, **x: alike(f"cg sign in {label_}", "POST", f"{cg}/sign-in", {"poolId": pool, "clientId": client_id, "username": username, "password": password, **x}, fix=signed)
    ann = sign("ok", app, "ann@example.com", "goodpass12")
    id_token, access_token = ann.get("idToken", ""), ann.get("accessToken", "")
    must("cg signed in", bool(id_token))
    sign("secret client", svc, "ann@example.com", "goodpass12")
    sign("wrong password", app, "ann@example.com", "wrongpass12")
    sign("no user", app, "ghost@example.com", "wrongpass12")
    sign("srp client", srp, "ann@example.com", "goodpass12")
    sign("challenge", app, "tmp@example.com", "temppass12")
    sign("weak new password", app, "tmp@example.com", "temppass12", newPassword="short")
    sign("new password", app, "tmp@example.com", "temppass12", newPassword="newpass1234")
    alike("cg disable", "POST", f"{cg}/users/action", {"poolId": pool, "username": "tmp@example.com", "action": "disable"}, expect=204)
    sign("disabled", app, "tmp@example.com", "newpass1234")
    alike("cg enable", "POST", f"{cg}/users/action", {"poolId": pool, "username": "tmp@example.com", "action": "enable"}, expect=204)
    refused("cg sign in missing client", "POST", f"{cg}/sign-in", {"poolId": pool, "clientId": "nope123", "username": "a", "password": "b"}, status=404, code="CLIENT_NOT_FOUND")

    # A trigger the function's policy doesn't allow, then allowed (twice: the second finds it there).
    with_trigger = {**pool_body, "id": pool, "triggers": [{"name": "PreAuthentication", "functionArn": fn_arn}]}
    alike("cg pool with trigger", "PUT", f"{cg}/user-pools", with_trigger)
    alike("cg pool trigger not allowed", "GET", f"{cg}/user-pools/detail?id={pool}")
    sign("trigger not allowed", app, "ann@example.com", "goodpass12")
    alike("cg allow trigger", "POST", f"{cg}/trigger-permission", {"poolId": pool, "functionName": fn})
    alike("cg allow trigger again", "POST", f"{cg}/trigger-permission", {"poolId": pool, "functionName": fn})
    alike("cg pool trigger allowed", "GET", f"{cg}/user-pools/detail?id={pool}")
    refused("cg allow missing function", "POST", f"{cg}/trigger-permission", {"poolId": pool, "functionName": f"{n}-none"}, status=404, code="FUNCTION_NOT_FOUND")
    alike("cg pool without trigger", "PUT", f"{cg}/user-pools", {**pool_body, "id": pool, "name": f"{n}-pool"})

    # --- Identity pools: no provider, then the provider without a role, then a role (whose policy uses the sub variable).
    ids_body = {"name": f"par24 {sfx}", "allowUnauthenticated": False, "providers": [], "authenticatedRoleArn": None, "unauthenticatedRoleArn": None}
    ids = alike("cg create identity pool", "PUT", f"{cg}/identity-pools", ids_body).get("id", "")
    must("cg identity pool made", bool(ids))
    creds = lambda label_, token: alike(f"cg credentials {label_}", "POST", f"{cg}/credentials", {"identityPoolId": ids, "idToken": token}, fix=granted)
    creds("no provider", id_token)
    trust = alike("cg identity pool", "GET", f"{cg}/identity-pools/detail?id={ids}").get("trustTemplate", "")
    auth_role = f"{n}-auth"
    iam_("CreateRole", RoleName=auth_role, AssumeRolePolicyDocument=trust)
    own = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::uploads/${cognito-identity.amazonaws.com:sub}/*"}]}
    iam_("PutRolePolicy", RoleName=auth_role, PolicyName="own-folder", PolicyDocument=json.dumps(own))
    with_provider = {**ids_body, "id": ids, "providers": [{"poolId": pool, "clientId": app}]}
    alike("cg identity pool provider", "PUT", f"{cg}/identity-pools", with_provider)
    creds("no role", id_token)
    alike("cg identity pool role", "PUT", f"{cg}/identity-pools", {**with_provider, "authenticatedRoleArn": f"arn:aws:iam::{acc}:role/{auth_role}"})
    creds("granted", id_token)
    creds("access token", access_token)
    creds("not a token", "a.b.c")
    alike("cg identity pool with role", "GET", f"{cg}/identity-pools/detail?id={ids}")
    alike("cg identity pools", "GET", f"{cg}/identity-pools", fix=lambda v: {"pools": [p for p in v.get("pools", []) if sfx in p.get("name", "")]})
    # Tag search reads Cognito's tags from Cognito (the tagging API leaves both pools out).
    pool_arn = f"arn:aws:cognito-idp:us-east-1:{acc}:userpool/{pool}"
    aws("cognito-idp", "POST", "/", {"ResourceArn": pool_arn, "Tags": {"par24": sfx}}, "AWSCognitoIdentityProviderService.TagResource")
    aws("cognito-identity", "POST", "/", {"ResourceArn": f"arn:aws:cognito-identity:us-east-1:{acc}:identitypool/{ids}", "Tags": {"par24": sfx}}, "AWSCognitoIdentityService.TagResource")
    got = alike("cg tag search", "GET", f"/tags/resources?key=par24&value={sfx}")
    must("cg tag search finds both pools", len(got.get("resources") or []) == 2)

    # --- Missing things, and bad requests.
    refused("cg missing pool", "GET", f"{cg}/user-pools/detail?id=us-east-1_nope123", status=404, code="POOL_NOT_FOUND")
    refused("cg missing pool users", "GET", f"{cg}/users?poolId=us-east-1_nope123", status=404, code="POOL_NOT_FOUND")
    refused("cg missing identity pool", "GET", f"{cg}/identity-pools/detail?id=us-east-1:00000000-0000-0000-0000-000000000000", status=404, code="IDENTITY_POOL_NOT_FOUND")
    refused("cg missing user", "POST", f"{cg}/users/action", {"poolId": pool, "username": "ghost@example.com", "action": "confirm"}, status=404, code="USER_NOT_FOUND")
    refused("cg missing group", "DELETE", f"{cg}/groups?poolId={pool}&name=nobody", status=404, code="GROUP_NOT_FOUND")
    refused("cg bad pool query", "GET", f"{cg}/user-pools/detail?id=nope", code="VALIDATION_FAILED")
    refused("cg bad pool", "PUT", f"{cg}/user-pools", {**pool_body, "name": "a/b", "usernameAttributes": ["x"], "minLength": 5.5, "temporaryDays": 400, "triggers": [{"name": "PreSignUp", "functionArn": "x"}, {"name": "PreSignUp", "functionArn": fn_arn}]}, code="VALIDATION_FAILED")
    refused("cg bad pool triggers", "PUT", f"{cg}/user-pools", {**pool_body, "triggers": [{"name": "PreSignUp", "functionArn": fn_arn}, {"name": "PreSignUp", "functionArn": fn_arn}]}, code="VALIDATION_FAILED")
    refused("cg bad client", "PUT", f"{cg}/clients", client("", oauthFlows=["client_credentials", "code"], scopes=[" "], callbackUrls=["nope"], accessMinutes=2, refreshDays=4000), code="VALIDATION_FAILED")
    refused("cg bad client flows", "PUT", f"{cg}/clients", client("ok", oauthFlows=["code"]), code="VALIDATION_FAILED")
    refused("cg bad user", "PUT", f"{cg}/users", {"poolId": pool, "username": " ", "email": "nope", "emailVerified": "yes", "password": "", "permanent": True}, code="VALIDATION_FAILED")
    refused("cg bad user email", "PUT", f"{cg}/users", {"poolId": pool, "username": "a", "email": 5, "emailVerified": True, "password": "p", "permanent": True}, code="VALIDATION_FAILED")
    refused("cg bad action", "POST", f"{cg}/users/action", {"poolId": pool, "username": "a", "action": "promote"}, code="VALIDATION_FAILED")
    refused("cg bad action group", "POST", f"{cg}/users/action", {"poolId": pool, "username": "a", "action": "add-to-group", "group": "a b"}, code="VALIDATION_FAILED")
    refused("cg bad group", "PUT", f"{cg}/groups", {"poolId": pool, "name": "", "description": "d", "precedence": -1}, code="VALIDATION_FAILED")
    refused("cg bad domain", "PUT", f"{cg}/domain", {"poolId": pool, "domain": "Bad_Domain"}, code="VALIDATION_FAILED")
    refused("cg bad resource server", "PUT", f"{cg}/resource-servers", {"poolId": pool, "identifier": "a b", "name": "", "scopes": [{"name": "a/b", "description": ""}, 5]}, code="VALIDATION_FAILED")
    refused("cg bad identity pool", "PUT", f"{cg}/identity-pools", {"name": "a-b", "allowUnauthenticated": 1, "providers": [{"poolId": "x", "clientId": "y z"}], "authenticatedRoleArn": "x"}, code="VALIDATION_FAILED")
    refused("cg bad sign in", "POST", f"{cg}/sign-in", {"poolId": "x", "clientId": "a b", "username": "", "password": "", "newPassword": ""}, code="VALIDATION_FAILED")
    refused("cg bad credentials", "POST", f"{cg}/credentials", {"identityPoolId": "x", "idToken": "abc"}, code="VALIDATION_FAILED")
    refused("cg bad trigger permission", "POST", f"{cg}/trigger-permission", {"poolId": pool, "functionName": "a:b"}, code="VALIDATION_FAILED")
    refused("cg bad body", "POST", f"{cg}/sign-in", None, code="VALIDATION_FAILED")

    # --- Deletes, through the console.
    alike("cg delete user", "DELETE", f"{cg}/users?poolId={pool}&username=tmp@example.com", expect=204)
    alike("cg delete group", "DELETE", f"{cg}/groups?poolId={pool}&name=editors", expect=204)
    alike("cg delete resource server", "DELETE", f"{cg}/resource-servers?poolId={pool}&identifier={q('https://api.example.com')}", expect=204)
    alike("cg delete domain", "DELETE", f"{cg}/domain?poolId={pool}&domain=" + f"par24-{sfx}".lower(), expect=204)
    alike("cg delete client", "DELETE", f"{cg}/clients?poolId={pool}&id={srp}", expect=204)
    alike("cg delete identity pool", "DELETE", f"{cg}/identity-pools?id={q(ids)}", expect=204)
    alike("cg delete pool", "DELETE", f"{cg}/user-pools?id={pool}", expect=204)
    refused("cg pool deleted", "GET", f"{cg}/user-pools/detail?id={pool}", status=404, code="POOL_NOT_FOUND")
    iam_("DeleteRolePolicy", RoleName=auth_role, PolicyName="own-folder")
    iam_("DeleteRole", RoleName=auth_role)

    # --- Deletes: the console's, then the rest straight in the emulator.
    alike("sfn delete express", "DELETE", f"/stepfunctions/state-machines?arn={q(exp)}", expect=204)
    alike("sfn express deleted", "GET", mdetail(exp), expect=None)
    refused("sfn bad delete", "DELETE", "/stepfunctions/state-machines", code="VALIDATION_FAILED")
    for arn in (std, denied, wait, late):
        st("DeleteStateMachine", stateMachineArn=arn)
    lam("DELETE", f"/2015-03-31/functions/{fn}")
    iam_("DetachRolePolicy", RoleName=fn, PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    iam_("DeleteRolePolicy", RoleName=role, PolicyName="base")
    iam_("DeleteRolePolicy", RoleName=role, PolicyName="invoke")
    for r in (fn, role, bare):
        iam_("DeleteRole", RoleName=r)
    sq("DeleteQueue", QueueUrl=queue)
    for g in (group, f"/aws/lambda/{fn}"):
        lg("DeleteLogGroup", logGroupName=g)
    must("p24 function deleted", lam("GET", f"/2015-03-31/functions/{fn}/configuration")[0] == 404)
    must("p24 roles deleted", all(iam_("GetRole", RoleName=r)[0] == 404 for r in (fn, role, bare)))


def epic25(base, sfx, step, must, steps):
    """Epic 25: CloudTrail and AWS Config. Trails (the bucket policy each needs, with the policy the refusal names,
    then the console adding it), their logging, selectors and tags, and the event history (the step's own
    CreateQueue, found by its queue, and its detail). Then Config: its status, a managed rule's life (put, detail,
    evaluate, delete, including one whose type the emulator doesn't record), recorded resources, setup's refusals,
    and starting and stopping the recorder.

    Each API gets its own bucket, queue, trail and rules (named with `sfx`); Config's recorder and channel are
    shared, so setup is only called where it fails before changing anything, or with the tf25 values it already
    holds, and the recorder is left stopped as found. Values are compared after `norm`: the suffix, times (ISO and
    "YYYY-MM-DD HH:MM:SS UTC"), UUIDs and the number of events scanned.
    """
    acc = "000000000000"
    n = f"par25-{sfx}"
    bucket, trail, queue_name = n, f"{n}-trail", f"{n}-q"
    ct, cf = "/cloudtrail", "/config"
    sq = lambda action, **f: aws("sqs", "POST", "/", f, f"AmazonSQS.{action}")
    trails_ = lambda action, **x: aws("cloudtrail", "POST", "/", x, f"com.amazonaws.cloudtrail.v20131101.CloudTrail_20131101.{action}")
    cfg = lambda action, **x: aws("config", "POST", "/", x, f"StarlingDoveService.{action}")

    def norm(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "TIME", text)
        text = re.sub(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC", "UTC-TIME", text)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r'"scanned": \d+', '"scanned": 0', text)
        text = re.sub(r"config-rule-[a-z0-9]+", "config-rule-ID", text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None):
        status, got = call(base, method, path, body)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", (got.get("error") or {}).get("code") == code)
        return got

    recording = (json.loads(cfg("DescribeConfigurationRecorderStatus")[1] or "{}").get("ConfigurationRecordersStatus") or [{}])[0].get("recording", False)

    # --- Bad requests first: nothing is made.
    refused("ct bad trail", "PUT", f"{ct}/trails", {"name": "a", "bucket": "B!", "prefix": "/x/", "multiRegion": "y"}, code="VALIDATION_FAILED")
    refused("ct bad trail name", "PUT", f"{ct}/trails", {"name": "ab..c-", "bucket": "ok-bucket"}, code="VALIDATION_FAILED")
    refused("ct bad trail body", "PUT", f"{ct}/trails", [], code="VALIDATION_FAILED")
    refused("ct bad trail query", "GET", f"{ct}/trails/detail", code="VALIDATION_FAILED")
    refused("ct bad logging", "POST", f"{ct}/trails/logging", {"name": trail}, code="VALIDATION_FAILED")
    refused("ct bad selectors", "POST", f"{ct}/trails/selectors", {"name": trail, "readWrite": "Some", "management": "yes", "dataBuckets": ["Bad"]}, code="VALIDATION_FAILED")
    refused("ct bad policy", "POST", f"{ct}/bucket-policy", {"bucket": bucket, "service": "s3", "prefix": "a//"}, code="VALIDATION_FAILED")
    refused("ct bad events start", "GET", f"{ct}/events?start=bad", code="VALIDATION_FAILED")
    refused("ct events start after end", "GET", f"{ct}/events?start=2026-12-09T00:00:00Z&end=2026-12-08T00:00:00Z", code="VALIDATION_FAILED")
    refused("ct bad events filter", "GET", f"{ct}/events?readOnly=maybe", code="VALIDATION_FAILED")
    refused("ct bad event query", "GET", f"{ct}/events/detail", code="VALIDATION_FAILED")
    refused("ct missing event", "GET", f"{ct}/events/detail?id=nope-{sfx}", status=404, code="EVENT_NOT_FOUND")
    refused("ct missing trail", "GET", f"{ct}/trails/detail?name={n}-none", status=404, code="TRAIL_NOT_FOUND")
    refused("ct trail missing bucket", "PUT", f"{ct}/trails", {"name": trail, "bucket": f"{n}-none"}, status=404, code="BUCKET_NOT_FOUND")
    refused("ct policy missing bucket", "POST", f"{ct}/bucket-policy", {"bucket": f"{n}-none", "service": "cloudtrail"}, status=404, code="BUCKET_NOT_FOUND")

    # --- A trail on a bucket without the policy it needs: refused, with the policy; the console adds it.
    must("p25 bucket made", call(base, "POST", "/s3/buckets", {"name": bucket})[0] in (200, 201))
    got = refused("ct trail without policy", "PUT", f"{ct}/trails", {"name": trail, "bucket": bucket, "logging": False}, code="BUCKET_POLICY_MISSING")
    must("ct refusal names the policy", bucket in json.dumps((got.get("error") or {}).get("details")))
    got = alike("ct add policy", "POST", f"{ct}/bucket-policy", {"bucket": bucket, "service": "cloudtrail"})
    must("ct policy added 2", got.get("added") == 2)
    got = alike("ct add policy again", "POST", f"{ct}/bucket-policy", {"bucket": bucket, "service": "cloudtrail"})
    must("ct policy added 0", got.get("added") == 0)
    alike("ct create trail", "PUT", f"{ct}/trails", {"name": trail, "bucket": bucket, "multiRegion": False, "logging": False})
    refused("ct trail exists", "PUT", f"{ct}/trails", {"name": trail, "bucket": bucket, "logging": False}, status=409, code="TRAIL_EXISTS")
    alike("ct trail", "GET", f"{ct}/trails/detail?name={trail}")
    refused("ct update needs prefix policy", "PUT", f"{ct}/trails", {"name": trail, "bucket": bucket, "prefix": "audit", "update": True, "logging": False}, code="BUCKET_POLICY_MISSING")
    alike("ct add prefix policy", "POST", f"{ct}/bucket-policy", {"bucket": bucket, "service": "cloudtrail", "prefix": "audit"})
    alike("ct update trail", "PUT", f"{ct}/trails", {"name": trail, "bucket": bucket, "prefix": "audit", "update": True, "validation": True, "logging": False})
    alike("ct selectors", "POST", f"{ct}/trails/selectors", {"name": trail, "readWrite": "WriteOnly", "management": True, "dataBuckets": [bucket]}, expect=None)
    alike("ct trail with selectors", "GET", f"{ct}/trails/detail?name={trail}")
    alike("ct logging on", "POST", f"{ct}/trails/logging", {"name": trail, "on": True}, expect=204)
    alike("ct logging off", "POST", f"{ct}/trails/logging", {"name": trail, "on": False}, expect=204)
    # Turning logging off delivers a file at once (measured): its name is random, and its size moves with the IDs in it.
    files = lambda v: {**v, "files": [{**f, "key": re.sub(r"_[0-9A-Za-z]+\.json\.gz$", "_ID.json.gz", re.sub(r"\d{8}T\d{4}Z", "STAMP", f.get("key", ""))), "size": 0} for f in v.get("files", [])]}
    alike("ct trail stopped", "GET", f"{ct}/trails/detail?name={trail}", fix=files)
    alike("ct trails", "GET", f"{ct}/trails", fix=lambda v: {"trails": [t for t in v.get("trails", []) if sfx in t.get("name", "")]})
    refused("ct logging missing trail", "POST", f"{ct}/trails/logging", {"name": f"{n}-none", "on": True}, status=404, code="TRAIL_NOT_FOUND")

    # Tag search reads a trail's tags from CloudTrail (the tagging API leaves trails out).
    trail_arn = f"arn:aws:cloudtrail:us-east-1:{acc}:trail/{trail}"
    trails_("AddTags", ResourceId=trail_arn, TagsList=[{"Key": "par25", "Value": sfx}])
    got = alike("ct tag search", "GET", f"/tags/resources?key=par25&value={sfx}")
    must("ct tag search finds the trail", [r.get("arn") for r in got.get("resources") or []] == [trail_arn])
    got = alike("ct tag search tf25", "GET", "/tags/resources?key=Project&value=tf25", fix=lambda v: {"names": sorted(r.get("name", "") for r in v.get("resources", []))})
    must("ct tag search finds tf25-trail", "tf25-trail" in [r.get("name") for r in got.get("resources") or []])

    # --- Event history: the step's own CreateQueue, found by its queue name.
    queue = json.loads(sq("CreateQueue", QueueName=queue_name)[1] or "{}").get("QueueUrl", "")
    must("p25 queue made", bool(queue))
    # Whether there is a next page moves with every CreateQueue of the run (the page is 50 matches): not compared.
    own = lambda v: {**v, "events": [e for e in v.get("events", []) if (e.get("resource") or {}).get("name") == queue_name], "next": None}
    event_id = ""
    for _ in range(20):
        _, page = call(base, "GET", f"{ct}/events?name=CreateQueue")
        mine = own(page if isinstance(page, dict) else {}).get("events") or []
        if mine:
            event_id = mine[0].get("id", "")
            break
        time.sleep(0.5)
    must("ct event found", bool(event_id))
    alike("ct events CreateQueue", "GET", f"{ct}/events?name=CreateQueue", fix=own)
    alike("ct events by source", "GET", f"{ct}/events?source=sqs&name=CreateQueue", fix=own)
    alike("ct event", "GET", f"{ct}/events/detail?id={event_id}")

    # --- Config: status, then a managed rule's life.
    # The recorder's last status is Pending for a moment after the run before stopped it (measured).
    alike("cf status", "GET", f"{cf}/status", fix=lambda v: {**v, "recorder": v.get("recorder") and {**v["recorder"], "lastStatus": "S"}, "counts": [{**c, "count": 0} for c in v.get("counts", [])], "checks": [{**c, "detail": re.sub(r"\d+", "N", c.get("detail", ""))} for c in v.get("checks", [])]})
    tags_rule, sg_rule, ver_rule = f"{n}-tags", f"{n}-ssh", f"{n}-versioning"
    alike("cf put tags rule", "PUT", f"{cf}/rules", {"name": tags_rule, "identifier": "REQUIRED_TAGS", "params": {"tag1Key": "Project", "tag1Value": "tf25"}, "types": ["AWS::S3::Bucket"]})
    alike("cf put ssh rule", "PUT", f"{cf}/rules", {"name": sg_rule, "identifier": "INCOMING_SSH_DISABLED"})
    alike("cf put versioning rule", "PUT", f"{cf}/rules", {"name": ver_rule, "identifier": "S3_BUCKET_VERSIONING_ENABLED"})
    alike("cf rules", "GET", f"{cf}/rules", fix=lambda v: {"rules": [r for r in v.get("rules", []) if sfx in r.get("name", "")]})
    alike("cf tags rule", "GET", f"{cf}/rules/detail?name={tags_rule}")
    alike("cf ssh rule", "GET", f"{cf}/rules/detail?name={sg_rule}")
    alike("cf evaluate", "POST", f"{cf}/rules/evaluate", {"names": [tags_rule, ver_rule]}, expect=None)
    alike("cf tf25 rule", "GET", f"{cf}/rules/detail?name=tf25-s3-versioning")
    alike("cf tf25 tags rule", "GET", f"{cf}/rules/detail?name=tf25-required-tags")
    refused("cf missing rule", "GET", f"{cf}/rules/detail?name={n}-none", status=404, code="RULE_NOT_FOUND")
    refused("cf evaluate missing rule", "POST", f"{cf}/rules/evaluate", {"names": [f"{n}-none"]}, status=404, code="RULE_NOT_FOUND")
    refused("cf bad rule", "PUT", f"{cf}/rules", {"name": "a b", "identifier": "NOPE", "params": [], "types": ["x"]}, code="VALIDATION_FAILED")
    refused("cf bad rule params", "PUT", f"{cf}/rules", {"name": "ok", "identifier": "REQUIRED_TAGS", "params": {"2": "a", "tag1Value": "v", "other": "x"}, "types": ["AWS::EC2::Volume"]}, code="VALIDATION_FAILED")
    refused("cf bad rule query", "GET", f"{cf}/rules/detail?name=a%20b", code="VALIDATION_FAILED")
    refused("cf bad evaluate", "POST", f"{cf}/rules/evaluate", {"names": []}, code="VALIDATION_FAILED")
    refused("cf bad evaluate list", "POST", f"{cf}/rules/evaluate", {"names": "abc"}, code="VALIDATION_FAILED")

    # --- Recorded resources: the tf25 buckets, which Terraform made.
    alike("cf buckets", "GET", f"{cf}/resources?type=AWS::S3::Bucket", fix=lambda v: {**v, "resources": [r for r in v.get("resources", []) if r.get("id", "").startswith("tf25-")]})
    # The emulator gives a history item's maps in a different order on each call (measured): compared sorted.
    # The step's own rule shows on the bucket once the emulator has evaluated it, which under a full run's load can
    # take longer than the wait below: only the tf25 rules are compared.
    unordered = lambda v: {**v, "history": [{**h, "supplementary": h.get("supplementary") and json.dumps(json.loads(h["supplementary"]), sort_keys=True), "tags": sorted(h.get("tags") or [], key=lambda t: t.get("key", ""))} for h in v.get("history", [])], "rules": [r for r in v.get("rules", []) if sfx not in r.get("rule", "")]}
    # Until the step's own tags rule has evaluated the bucket (StartConfigRulesEvaluation answers before it has).
    for _ in range(20):
        _, seen = call(base, "GET", f"{cf}/resources/detail?type=AWS::S3::Bucket&id=tf25-data")
        if any(r.get("rule") == tags_rule for r in (seen or {}).get("rules") or []):
            break
        time.sleep(0.5)
    alike("cf bucket", "GET", f"{cf}/resources/detail?type=AWS::S3::Bucket&id=tf25-data", fix=unordered)
    refused("cf missing resource", "GET", f"{cf}/resources/detail?type=AWS::S3::Bucket&id={n}-none", status=404, code="RESOURCE_NOT_FOUND")
    refused("cf bad resources type", "GET", f"{cf}/resources?type=S3", code="VALIDATION_FAILED")
    refused("cf bad resource query", "GET", f"{cf}/resources/detail?type=AWS::S3::Bucket", code="VALIDATION_FAILED")

    # --- Setup: refusals that come before anything changes, then the values it already holds.
    tf_role = f"arn:aws:iam::{acc}:role/tf25-config"
    refused("cf bad setup", "PUT", f"{cf}/setup", {"roleArn": "tf25-config", "bucket": "A", "prefix": "/x"}, code="VALIDATION_FAILED")
    got = refused("cf setup without policy", "PUT", f"{cf}/setup", {"roleArn": tf_role, "bucket": bucket, "start": False}, code="BUCKET_POLICY_MISSING")
    must("cf refusal names the policy", "config.amazonaws.com" in json.dumps((got.get("error") or {}).get("details")))
    alike("cf setup as found", "PUT", f"{cf}/setup", {"roleArn": tf_role, "bucket": "tf25-logs", "start": False}, expect=204)
    alike("cf recorder start", "POST", f"{cf}/recorder/start", expect=204)
    alike("cf recorder stop", "POST", f"{cf}/recorder/stop", expect=204)
    if recording:
        call(base, "POST", f"{cf}/recorder/start")
    alike("cf status after", "GET", f"{cf}/status", fix=lambda v: {"recorder": {k: x for k, x in (v.get("recorder") or {}).items() if k in ("name", "roleName", "allSupported", "recording")}, "channel": v.get("channel")})

    # --- Deletes, through the console, then the rest straight in the emulator.
    for r in (tags_rule, sg_rule, ver_rule):
        alike(f"cf delete rule {r.rsplit('-', 1)[1]}", "DELETE", f"{cf}/rules?name={r}", expect=204)
    refused("cf rule deleted", "GET", f"{cf}/rules/detail?name={tags_rule}", status=404, code="RULE_NOT_FOUND")
    alike("ct delete trail", "DELETE", f"{ct}/trails?name={trail}", expect=204)
    refused("ct trail deleted", "GET", f"{ct}/trails/detail?name={trail}", status=404, code="TRAIL_NOT_FOUND")
    refused("ct bad delete", "DELETE", f"{ct}/trails", code="VALIDATION_FAILED")
    sq("DeleteQueue", QueueUrl=queue)
    call(base, "POST", f"/s3/buckets/{bucket}/empty")
    must("p25 bucket deleted", call(base, "DELETE", f"/s3/buckets/{bucket}")[0] in (200, 204))
    must("p25 recorder as found", (json.loads(cfg("DescribeConfigurationRecorderStatus")[1] or "{}").get("ConfigurationRecordersStatus") or [{}])[0].get("recording", False) == recording)


def epic26(base, sfx, step, must, steps):
    """Epic 26: Athena, the Glue Data Catalog and AWS Backup. Glue: a database, tables made by Athena DDL (CSV that
    skips its header, CSV that doesn't, CSV partitioned by day, partitioned Parquet from CTAS, a view), each table's
    checks, partitions loaded with MSCK, deletes. Athena: workgroups (with and without an output location), queries
    and their verdicts (success on CSV and Parquet, DDL, a missing table with where it is, a missing column, a table
    that exists, a statement the engine can't run), the query list, stop, saved queries and the result cleanup.
    Backup: vaults, Vault Lock, backups (a role without permissions, a missing table, success), restores (onto a
    name that exists, to a new table), a copy, plans with selections by tag and by ARN, and the job lists.

    Each API gets its own bucket, database, workgroups, roles, DynamoDB table, vaults and plan (named with `sfx`), and
    deletes them. Values are compared after `norm`: the suffix, times, UUIDs and the IDs the run learns (recovery
    points, jobs, plan versions), durations, and query seconds.
    """
    acc = "000000000000"
    n = f"par26-{sfx}"
    db = f"par26_{sfx}"
    bucket, wg, bare_wg = n, n, f"{n}-bare"
    gl, at, bk = "/glue", "/athena", "/backup"
    q = lambda s: urllib.parse.quote(s, safe="")
    iam_ = lambda action, **x: aws("iam", "POST", "/", {"Action": action, "Version": "2010-05-08", **x})
    ddb = lambda action, **x: aws("dynamodb", "POST", "/", x, f"DynamoDB_20120810.{action}")
    seen = {}

    def learn(value, label):
        if value and value not in seen:
            seen[value] = f"{label}{len(seen) + 1}"

    def norm(value):
        def walk(v):
            if isinstance(v, dict):
                # A table's transient_lastDdlTime is the second it was made.
                if v.get("key") == "transient_lastDdlTime":
                    return {**v, "value": "T"}
                return {k: (0 if k == "durationMs" and isinstance(x, (int, float)) else walk(x)) for k, x in v.items()}
            if isinstance(v, list):
                return [walk(x) for x in v]
            return v

        text = json.dumps(walk(value), sort_keys=True)
        for real, label in sorted(seen.items(), key=lambda kv: -len(kv[0])):
            text = text.replace(real, label)
        text = text.replace(sfx, "X")
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "TIME", text)
        text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)
        text = re.sub(r"Succeeded in \d+\.\d s", "Succeeded in N s", text)
        return json.loads(text)

    def alike(label, method, path, body=None, expect=200, fix=None, form=None):
        status, got = call(base, method, path, body, form)
        shown = fix(json.loads(json.dumps(got))) if fix and isinstance(got, (dict, list)) else got
        steps.append((label, status, norm(shown), True, expect))
        return got if isinstance(got, dict) else {}

    def refused(label, method, path, body=None, status=400, code=None):
        got = alike(label, method, path, body, expect=status)
        if code:
            must(f"{label} code", (got.get("error") or {}).get("code") == code)
        return got

    def run(label, sql, database=None, workgroup=None, expect=200):
        """A query through the console, then its detail."""
        got = alike(f"{label} start", "POST", f"{at}/queries", {"sql": sql, "database": db if database is None else database, "workgroup": workgroup or wg}, expect=expect)
        qid = got.get("id", "")
        if qid:
            alike(label, "GET", f"{at}/queries/detail?id={qid}")
        return qid

    def job(kind, jid):
        """A job's detail once it has ended."""
        for _ in range(60):
            _, got = call(base, "GET", f"{bk}/jobs/detail?kind={kind}&id={jid}")
            if isinstance(got, dict) and got.get("state") in ("COMPLETED", "FAILED", "ABORTED", "EXPIRED", "PARTIAL"):
                return got
            time.sleep(0.5)
        return {}

    # --- Bad requests first: nothing is made.
    refused("gl bad database", "PUT", f"{gl}/databases", {"name": "bad name!", "description": "x" * 2049}, code="VALIDATION_FAILED")
    refused("gl bad database body", "PUT", f"{gl}/databases", [], code="VALIDATION_FAILED")
    refused("gl bad database type", "PUT", f"{gl}/databases", {"name": 5}, code="VALIDATION_FAILED")
    refused("gl bad database delete", "DELETE", f"{gl}/databases", code="VALIDATION_FAILED")
    refused("gl bad table query", "GET", f"{gl}/tables/detail?database=a-b", code="VALIDATION_FAILED")
    refused("gl bad table delete", "DELETE", f"{gl}/tables?database=&name=x", code="VALIDATION_FAILED")
    refused("at bad query", "POST", f"{at}/queries", {"sql": " ", "database": 5, "workgroup": "a b", "outputLocation": "x"}, code="VALIDATION_FAILED")
    refused("at bad query output", "POST", f"{at}/queries", {"sql": "SELECT 1", "database": "", "outputLocation": "s3://Bad/"}, code="VALIDATION_FAILED")
    refused("at bad queries filter", "GET", f"{at}/queries?workgroup=a%20b", code="VALIDATION_FAILED")
    refused("at bad query detail", "GET", f"{at}/queries/detail?id=a%20b", code="VALIDATION_FAILED")
    refused("at bad stop", "POST", f"{at}/queries/stop", {"id": ""}, code="VALIDATION_FAILED")
    refused("at bad workgroup", "PUT", f"{at}/workgroups", {"name": "", "description": 3, "cutoffMb": 5, "enforce": "yes"}, code="VALIDATION_FAILED")
    refused("at bad cutoff", "PUT", f"{at}/workgroups", {"name": "ok", "cutoffMb": 1.5}, code="VALIDATION_FAILED")
    refused("at bad cutoff type", "PUT", f"{at}/workgroups", {"name": "ok", "cutoffMb": "10"}, code="VALIDATION_FAILED")
    refused("at bad cutoff max", "PUT", f"{at}/workgroups", {"name": "ok", "cutoffMb": 2000000}, code="VALIDATION_FAILED")
    refused("at bad workgroup delete", "DELETE", f"{at}/workgroups?name=a%20b", code="VALIDATION_FAILED")
    refused("at bad saved", "PUT", f"{at}/saved-queries", {"name": "", "database": "a-b", "sql": ""}, code="VALIDATION_FAILED")
    refused("at bad saved delete", "DELETE", f"{at}/saved-queries?id=a%20b", code="VALIDATION_FAILED")
    refused("at bad partitions", "POST", f"{at}/partitions/load", {"database": "x"}, code="VALIDATION_FAILED")
    refused("at bad cleanup", "POST", f"{at}/results/cleanup", {}, code="VALIDATION_FAILED")
    refused("bk bad vault", "PUT", f"{bk}/vaults", {"name": "a"}, code="VALIDATION_FAILED")
    refused("bk bad vault query", "GET", f"{bk}/vaults/detail?name=a%20b", code="VALIDATION_FAILED")
    refused("bk bad lock", "POST", f"{bk}/vaults/lock", {"name": "ok-v", "minDays": 5, "maxDays": 2, "changeableDays": 1}, code="VALIDATION_FAILED")
    refused("bk bad lock min", "POST", f"{bk}/vaults/lock", {"name": "ok-v", "minDays": 0, "maxDays": 1.5}, code="VALIDATION_FAILED")
    refused("bk bad point delete", "DELETE", f"{bk}/recovery-points?vault=ok-v&arn=nope", code="VALIDATION_FAILED")
    refused("bk bad plan", "PUT", f"{bk}/plans", {"name": "", "vault": "v", "schedule": "daily", "startWindowMinutes": 10, "coldAfterDays": 10, "deleteAfterDays": 20}, code="VALIDATION_FAILED")
    refused("bk bad plan lifecycle", "PUT", f"{bk}/plans", {"name": "p", "vault": "ok-v", "coldAfterDays": 10, "deleteAfterDays": 20}, code="VALIDATION_FAILED")
    refused("bk bad plan query", "GET", f"{bk}/plans/detail", code="VALIDATION_FAILED")
    refused("bk bad selection", "PUT", f"{bk}/selections", {"planId": "x", "name": "s", "roleArn": "bad"}, code="VALIDATION_FAILED")
    refused("bk bad selection resources", "PUT", f"{bk}/selections", {"planId": "x", "name": "s", "roleArn": f"arn:aws:iam::{acc}:role/r", "resources": ["nope"]}, code="VALIDATION_FAILED")
    refused("bk bad selection delete", "DELETE", f"{bk}/selections?planId=x", code="VALIDATION_FAILED")
    refused("bk bad jobs kind", "GET", f"{bk}/jobs?kind=bogus", code="VALIDATION_FAILED")
    refused("bk bad job query", "GET", f"{bk}/jobs/detail?kind=copy", code="VALIDATION_FAILED")
    refused("bk bad backup", "POST", f"{bk}/jobs", {}, code="VALIDATION_FAILED")
    refused("bk bad restore", "POST", f"{bk}/restores", {"recoveryPointArn": "x", "roleArn": "y", "tableName": "ab"}, code="VALIDATION_FAILED")
    refused("bk bad copy", "POST", f"{bk}/copies", {"recoveryPointArn": f"arn:aws:backup:us-east-1:{acc}:recovery-point:x", "sourceVault": "same", "targetVault": "same", "roleArn": f"arn:aws:iam::{acc}:role/r"}, code="VALIDATION_FAILED")

    # --- Glue: the database, and the errors of names that don't exist.
    must("p26 bucket made", call(base, "POST", "/s3/buckets", {"name": bucket})[0] in (200, 201))
    sales = b"id,name,region,amount\n1,ana,eu,10\n2,bo,us,20\n3,cy,eu,30\n4,di,ap,40\n"
    alike("p26 upload sales", "POST", f"/s3/buckets/{bucket}/objects", form=[("prefix", b"raw/sales/", None), ("file", sales, "sales.csv")], expect=201, fix=lambda v: {"n": len(v.get("uploaded") or v.get("keys") or [])})
    alike("p26 upload day 1", "POST", f"/s3/buckets/{bucket}/objects", form=[("prefix", b"raw/events/dt=2026-12-01/", None), ("file", b"1,open\n2,close\n", "a.csv")], expect=201, fix=lambda v: {})
    alike("p26 upload day 2", "POST", f"/s3/buckets/{bucket}/objects", form=[("prefix", b"raw/events/dt=2026-12-02/", None), ("file", b"3,open\n", "b.csv")], expect=201, fix=lambda v: {})
    alike("gl create database", "PUT", f"{gl}/databases", {"name": db, "description": " par26 "})
    refused("gl database exists", "PUT", f"{gl}/databases", {"name": db}, status=409, code="DATABASE_EXISTS")
    refused("gl missing table", "GET", f"{gl}/tables/detail?database={db}&name=nope", status=404, code="TABLE_NOT_FOUND")
    # GetTable in a database that doesn't exist: the emulator names the table (measured).
    refused("gl missing database table", "GET", f"{gl}/tables/detail?database=nodb_{sfx}&name=nope", status=404, code="TABLE_NOT_FOUND")
    refused("gl delete missing table", "DELETE", f"{gl}/tables?database={db}&name=nope", status=404, code="TABLE_NOT_FOUND")
    refused("gl delete missing database", "DELETE", f"{gl}/databases?name=nodb_{sfx}", status=404, code="DATABASE_NOT_FOUND")

    # --- Athena: workgroups.
    out = f"s3://{bucket}/results/"
    alike("at create workgroup", "PUT", f"{at}/workgroups", {"name": wg, "description": "par26", "outputLocation": out, "enforce": True, "cutoffMb": 10})
    refused("at workgroup exists", "PUT", f"{at}/workgroups", {"name": wg, "outputLocation": out}, status=409, code="WORKGROUP_EXISTS")
    alike("at create bare workgroup", "PUT", f"{at}/workgroups", {"name": bare_wg})
    alike("at update bare workgroup", "PUT", f"{at}/workgroups", {"name": bare_wg, "description": "no output", "update": True})
    refused("at update missing workgroup", "PUT", f"{at}/workgroups", {"name": f"{n}-none", "update": True}, status=404, code="WORKGROUP_NOT_FOUND")
    refused("at query without output", "POST", f"{at}/queries", {"sql": "SELECT 1", "workgroup": bare_wg}, code="NO_OUTPUT_LOCATION")
    refused("at query missing workgroup", "POST", f"{at}/queries", {"sql": "SELECT 1", "workgroup": f"{n}-none"}, status=404, code="WORKGROUP_NOT_FOUND")
    refused("at cleanup without output", "POST", f"{at}/results/cleanup", {"workgroup": bare_wg}, code="NO_OUTPUT_LOCATION")
    refused("at cleanup missing workgroup", "POST", f"{at}/results/cleanup", {"workgroup": f"{n}-none"}, status=404, code="WORKGROUP_NOT_FOUND")
    refused("at syntax error", "POST", f"{at}/queries", {"sql": "SELEC 1", "workgroup": wg}, code="SQL_REFUSED")
    refused("at missing query", "GET", f"{at}/queries/detail?id=00000000-0000-0000-0000-000000000000", status=404, code="QUERY_NOT_FOUND")
    refused("at stop missing query", "POST", f"{at}/queries/stop", {"id": "00000000-0000-0000-0000-000000000000"}, status=404, code="QUERY_NOT_FOUND")
    refused("at delete primary", "DELETE", f"{at}/workgroups?name=primary", code="PRIMARY_WORKGROUP")
    refused("at delete missing workgroup", "DELETE", f"{at}/workgroups?name={n}-none", status=404, code="WORKGROUP_NOT_FOUND")

    # --- Tables, made by DDL.
    loc = f"s3://{bucket}/raw"
    run("at ddl sales", f"CREATE EXTERNAL TABLE t_sales (id int, name string, region string, amount int) ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' LOCATION '{loc}/sales/' TBLPROPERTIES ('skip.header.line.count'='1')")
    run("at ddl noskip", f"CREATE EXTERNAL TABLE t_noskip (id int, name string, region string, amount int) ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' LOCATION '{loc}/sales/'")
    run("at ddl events", f"CREATE EXTERNAL TABLE t_events (id int, action string) PARTITIONED BY (dt string) ROW FORMAT DELIMITED FIELDS TERMINATED BY ',' LOCATION '{loc}/events/'")
    run("at ddl exists", f"CREATE EXTERNAL TABLE t_sales (id int) LOCATION '{loc}/sales/'")
    run("at ctas parquet", f"CREATE TABLE t_pq WITH (format='PARQUET', external_location='s3://{bucket}/curated/sales/', partitioned_by=ARRAY['region']) AS SELECT id, name, amount, region FROM t_sales")
    run("at ddl view", "CREATE VIEW v_big AS SELECT id, name FROM t_sales WHERE amount > 15")
    run("at add partition", "ALTER TABLE t_events ADD PARTITION (dt='2026-12-03')")

    # --- Queries and their verdicts.
    first = run("at select csv", "SELECT region, sum(amount) AS total FROM t_sales GROUP BY region ORDER BY region")
    run("at select parquet filtered", "SELECT name FROM t_pq WHERE region = 'eu' ORDER BY name")
    run("at select parquet all", "SELECT count(*) AS n FROM t_pq")
    run("at select events", "SELECT dt, count(*) AS n FROM t_events GROUP BY dt ORDER BY dt")
    run("at select view", "SELECT * FROM v_big ORDER BY id")
    run("at missing table elsewhere", "SELECT * FROM t_sales", database="default")
    run("at missing table here", "SELECT * FROM t_nope")
    run("at missing column", "SELECT nope FROM t_sales")
    run("at show tables", "SHOW TABLES")
    run("at query output override", "SELECT 1 AS one", workgroup=wg)
    alike("at stop finished query", "POST", f"{at}/queries/stop", {"id": first}, expect=204)
    alike("at queries", "GET", f"{at}/queries?workgroup={wg}", fix=lambda v: {**v, "queries": sorted(v.get("queries", []), key=lambda x: x.get("sql", "")), "next": None})
    alike("at queries all", "GET", f"{at}/queries", fix=lambda v: {"mine": sorted(x.get("sql", "") for x in v.get("queries", []) if x.get("workgroup") == wg)})

    # --- Glue: each table's checks; partitions loaded through the bare workgroup (results go to athena-results/).
    alike("gl catalog", "GET", f"{gl}/catalog", fix=lambda v: {"databases": [d for d in v.get("databases", []) if d.get("name") == db]})
    for t in ("t_sales", "t_noskip", "t_events", "t_pq", "v_big"):
        alike(f"gl table {t}", "GET", f"{gl}/tables/detail?database={db}&name={t}")
    refused("at load missing table", "POST", f"{at}/partitions/load", {"database": db, "table": "t_nope", "workgroup": bare_wg}, status=404, code="TABLE_NOT_FOUND")
    alike("at load partitions", "POST", f"{at}/partitions/load", {"database": db, "table": "t_events", "workgroup": bare_wg})
    alike("gl table t_events loaded", "GET", f"{gl}/tables/detail?database={db}&name=t_events")
    alike("at load partitions output", "POST", f"{at}/partitions/load", {"database": db, "table": "t_events"})
    run("at select events filtered", "SELECT id FROM t_events WHERE dt = '2026-12-01' ORDER BY id")

    # --- Workgroups and saved queries.
    alike("at workgroups", "GET", f"{at}/workgroups", fix=lambda v: {"workgroups": [w for w in v.get("workgroups", []) if sfx in w.get("name", "")]})
    alike("at workgroups primary first", "GET", f"{at}/workgroups", fix=lambda v: {"first": (v.get("workgroups") or [{}])[0].get("name")})
    saved = alike("at put saved", "PUT", f"{at}/saved-queries", {"name": f"{n}-top", "description": " d ", "database": db, "sql": "SELECT 1", "workgroup": wg})
    alike("at put saved primary", "PUT", f"{at}/saved-queries", {"name": f"{n}-a", "database": db, "sql": "SELECT 2"})
    alike("at saved", "GET", f"{at}/saved-queries", fix=lambda v: {"queries": [x for x in v.get("queries", []) if sfx in x.get("name", "")]})
    refused("at saved missing workgroup", "PUT", f"{at}/saved-queries", {"name": "x", "database": db, "sql": "SELECT 1", "workgroup": f"{n}-none"}, status=404, code="WORKGROUP_NOT_FOUND")
    alike("at delete saved", "DELETE", f"{at}/saved-queries?id={saved.get('id', '')}", expect=204)
    # The emulator answers InvalidRequestException "NamedQuery: … does not exist", not ResourceNotFoundException (measured).
    refused("at delete missing saved", "DELETE", f"{at}/saved-queries?id=00000000-0000-0000-0000-000000000000", status=404, code="SAVED_QUERY_NOT_FOUND")
    _, left = call(base, "GET", f"{at}/saved-queries")
    for x in (left or {}).get("queries", []):
        if sfx in x.get("name", ""):
            call(base, "DELETE", f"{at}/saved-queries?id={x['id']}")
    alike("at cleanup results", "POST", f"{at}/results/cleanup", {"workgroup": wg})
    alike("at cleanup again", "POST", f"{at}/results/cleanup", {"workgroup": wg})

    # --- Backup: roles, the table, vaults.
    trust = lambda service: json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"}]})
    ok_role, bare_role = f"{n}-ok", f"{n}-bare"
    ok_arn, bare_arn = f"arn:aws:iam::{acc}:role/{ok_role}", f"arn:aws:iam::{acc}:role/{bare_role}"
    policies = [f"arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyFor{p}" for p in ("Backup", "Restores")]
    iam_("CreateRole", RoleName=ok_role, AssumeRolePolicyDocument=trust("backup.amazonaws.com"))
    for p in policies:
        iam_("AttachRolePolicy", RoleName=ok_role, PolicyArn=p)
    iam_("CreateRole", RoleName=bare_role, AssumeRolePolicyDocument=trust("lambda.amazonaws.com"))
    table, restored = f"{n}-t", f"{n}-r"
    table_arn = f"arn:aws:dynamodb:us-east-1:{acc}:table/{table}"
    status, _ = ddb("CreateTable", TableName=table, AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}], KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}], BillingMode="PAY_PER_REQUEST", Tags=[{"Key": "par26", "Value": sfx}])
    must("p26 table made", status == 200)
    ddb("PutItem", TableName=table, Item={"pk": {"S": "a"}, "n": {"N": "1"}})
    alike("bk resources", "GET", f"{bk}/resources", fix=lambda v: {"resources": [r for r in v.get("resources", []) if sfx in r.get("name", "")]})
    vault, vault2 = f"{n}-v", f"{n}-v2"
    alike("bk create vault", "PUT", f"{bk}/vaults", {"name": vault})
    alike("bk create vault 2", "PUT", f"{bk}/vaults", {"name": vault2})
    refused("bk vault exists", "PUT", f"{bk}/vaults", {"name": vault}, status=409, code="VAULT_EXISTS")
    refused("bk missing vault", "GET", f"{bk}/vaults/detail?name={n}-none", status=404, code="VAULT_NOT_FOUND")
    refused("bk delete missing vault", "DELETE", f"{bk}/vaults?name={n}-none", status=404, code="VAULT_NOT_FOUND")
    refused("bk lock missing vault", "POST", f"{bk}/vaults/lock", {"name": f"{n}-none"}, status=404, code="VAULT_NOT_FOUND")

    # --- Backups: a role without permissions, a missing table, a missing vault, then one that works.
    got = alike("bk backup bare role", "POST", f"{bk}/jobs", {"vault": vault, "resourceArn": table_arn, "roleArn": bare_arn})
    learn(got.get("id"), "JOB")
    steps.append(("bk backup bare role job", 200, norm(job("backup", got.get("id", ""))), True, 200))
    got = alike("bk backup missing table", "POST", f"{bk}/jobs", {"vault": vault, "resourceArn": f"{table_arn}-none", "roleArn": ok_arn})
    learn(got.get("id"), "JOB")
    steps.append(("bk backup missing table job", 200, norm(job("backup", got.get("id", ""))), True, 200))
    refused("bk backup missing vault", "POST", f"{bk}/jobs", {"vault": f"{n}-none", "resourceArn": table_arn, "roleArn": ok_arn}, status=404, code="VAULT_NOT_FOUND")
    got = alike("bk backup", "POST", f"{bk}/jobs", {"vault": vault, "resourceArn": table_arn, "roleArn": ok_arn})
    learn(got.get("id"), "JOB")
    done = job("backup", got.get("id", ""))
    point = done.get("recoveryPointArn") or ""
    learn(point, "POINT")
    steps.append(("bk backup job", 200, norm(done), True, 200))
    must("bk backup completed", done.get("state") == "COMPLETED" and bool(point))
    alike("bk vault", "GET", f"{bk}/vaults/detail?name={vault}")
    alike("bk vaults", "GET", f"{bk}/vaults", fix=lambda v: {"vaults": [x for x in v.get("vaults", []) if sfx in x.get("name", "")]})

    # --- Restores: onto a name that exists, to a new table, from a point that doesn't exist; then a copy.
    got = alike("bk restore existing", "POST", f"{bk}/restores", {"recoveryPointArn": point, "roleArn": ok_arn, "tableName": table})
    learn(got.get("id"), "JOB")
    steps.append(("bk restore existing job", 200, norm(job("restore", got.get("id", ""))), True, 200))
    got = alike("bk restore", "POST", f"{bk}/restores", {"recoveryPointArn": point, "roleArn": bare_arn, "tableName": restored})
    learn(got.get("id"), "JOB")
    done = job("restore", got.get("id", ""))
    steps.append(("bk restore job", 200, norm(done), True, 200))
    must("bk restore completed", done.get("state") == "COMPLETED")
    refused("bk restore missing point", "POST", f"{bk}/restores", {"recoveryPointArn": f"{table_arn}/backup/nope", "roleArn": ok_arn, "tableName": f"{n}-x"}, status=404, code="RECOVERY_POINT_NOT_FOUND")
    got = alike("bk copy", "POST", f"{bk}/copies", {"recoveryPointArn": point, "sourceVault": vault, "targetVault": vault2, "roleArn": ok_arn})
    learn(got.get("id"), "JOB")
    done = job("copy", got.get("id", ""))
    learn(done.get("recoveryPointArn"), "POINT")
    steps.append(("bk copy job", 200, norm(done), True, 200))
    for kind in ("backup", "restore", "copy"):
        alike(f"bk {kind} jobs", "GET", f"{bk}/jobs?kind={kind}", fix=lambda v: {"jobs": sorted([j for j in v.get("jobs", []) if sfx in json.dumps(j)], key=lambda j: j.get("id", "") and seen.get(j["id"], ""))})
        refused(f"bk missing {kind} job", "GET", f"{bk}/jobs/detail?kind={kind}&id=nope-{sfx}", status=404, code="JOB_NOT_FOUND")
    alike("bk jobs default kind", "GET", f"{bk}/jobs", fix=lambda v: {"kinds": sorted({j.get("kind") for j in v.get("jobs", [])})})
    alike("bk vault 2", "GET", f"{bk}/vaults/detail?name={vault2}")

    # --- Vault Lock: a recovery point that can't be deleted, a vault that isn't empty.
    alike("bk lock", "POST", f"{bk}/vaults/lock", {"name": vault, "minDays": 1, "maxDays": 30})
    alike("bk vault locked", "GET", f"{bk}/vaults/detail?name={vault}")
    refused("bk delete locked point", "DELETE", f"{bk}/recovery-points?vault={vault}&arn={q(point)}", status=409, code="VAULT_LOCKED")
    refused("bk delete full vault", "DELETE", f"{bk}/vaults?name={vault}", status=409, code="VAULT_NOT_EMPTY")
    alike("bk unlock", "POST", f"{bk}/vaults/lock", {"name": vault, "remove": True})
    alike("bk delete point", "DELETE", f"{bk}/recovery-points?vault={vault}&arn={q(point)}", expect=204)
    refused("bk delete missing point", "DELETE", f"{bk}/recovery-points?vault={vault}&arn={q(point)}", status=404, code="RECOVERY_POINT_NOT_FOUND")

    # --- Plans: rules, selections by tag and by ARN, a vault that doesn't exist.
    plan = alike("bk create plan", "PUT", f"{bk}/plans", {"name": f"{n}-plan", "vault": vault, "coldAfterDays": 10, "deleteAfterDays": 100})
    plan_id = plan.get("id", "")
    learn(plan_id, "PLAN")
    plan_detail = lambda v: {**v, "version": "V"}
    alike("bk plan empty", "GET", f"{bk}/plans/detail?id={plan_id}", fix=plan_detail)
    tagged = alike("bk selection by tag", "PUT", f"{bk}/selections", {"planId": plan_id, "name": "tagged", "roleArn": ok_arn, "tagKey": "par26", "tagValue": sfx})
    learn(tagged.get("id"), "SEL")
    by_arn = alike("bk selection by arn", "PUT", f"{bk}/selections", {"planId": plan_id, "name": "listed", "roleArn": ok_arn, "resources": [f"{table_arn}-none"]})
    learn(by_arn.get("id"), "SEL")
    refused("bk selection missing plan", "PUT", f"{bk}/selections", {"planId": f"nope-{sfx}", "name": "s", "roleArn": ok_arn, "tagKey": "a"}, status=404, code="PLAN_NOT_FOUND")
    alike("bk plan", "GET", f"{bk}/plans/detail?id={plan_id}", fix=lambda v: {**plan_detail(v), "selections": sorted(v.get("selections", []), key=lambda s: s.get("name", ""))})
    alike("bk update plan", "PUT", f"{bk}/plans", {"id": plan_id, "name": f"{n}-plan", "ruleName": "nightly", "vault": vault, "schedule": "", "startWindowMinutes": 120})
    refused("bk update plan missing vault", "PUT", f"{bk}/plans", {"id": plan_id, "name": f"{n}-plan", "vault": f"{n}-none"}, code="AWS_VALIDATION_ERROR")
    other = alike("bk plan missing vault", "PUT", f"{bk}/plans", {"name": f"{n}-novault", "vault": f"{n}-none"})
    if other.get("id"):
        learn(other["id"], "PLAN")
        alike("bk plan missing vault detail", "GET", f"{bk}/plans/detail?id={other['id']}", fix=plan_detail)
        alike("bk delete plan missing vault", "DELETE", f"{bk}/plans?id={other['id']}", expect=204)
    alike("bk plan updated", "GET", f"{bk}/plans/detail?id={plan_id}", fix=lambda v: {**plan_detail(v), "selections": sorted(v.get("selections", []), key=lambda s: s.get("name", "")), "checks": sorted(v.get("checks", []), key=json.dumps)})
    alike("bk plans", "GET", f"{bk}/plans", fix=lambda v: {"plans": [{**p, "version": "V"} for p in v.get("plans", []) if sfx in p.get("name", "")]})
    refused("bk bad cron", "PUT", f"{bk}/plans", {"name": f"{n}-cron", "vault": vault, "schedule": "cron(a b c d e f)"}, code="AWS_VALIDATION_ERROR")
    refused("bk update missing plan", "PUT", f"{bk}/plans", {"id": f"nope-{sfx}", "name": "p", "vault": vault}, status=404, code="PLAN_NOT_FOUND")
    refused("bk missing plan", "GET", f"{bk}/plans/detail?id=nope-{sfx}", status=404, code="PLAN_NOT_FOUND")
    # Deleting a selection that doesn't exist succeeds (measured); one of a plan that doesn't exist is refused.
    alike("bk delete missing selection", "DELETE", f"{bk}/selections?planId={plan_id}&id=nope-{sfx}", expect=204)
    refused("bk delete selection missing plan", "DELETE", f"{bk}/selections?planId=nope-{sfx}&id=nope", status=404, code="PLAN_NOT_FOUND")
    alike("bk delete selection", "DELETE", f"{bk}/selections?planId={plan_id}&id={by_arn.get('id', '')}", expect=204)
    alike("bk delete plan", "DELETE", f"{bk}/plans?id={plan_id}", expect=204)
    refused("bk plan deleted", "GET", f"{bk}/plans/detail?id={plan_id}", status=404, code="PLAN_NOT_FOUND")
    refused("bk delete missing plan", "DELETE", f"{bk}/plans?id=nope-{sfx}", status=404, code="PLAN_NOT_FOUND")

    # --- Deletes, through the console, then the rest straight in the emulator.
    _, v2 = call(base, "GET", f"{bk}/vaults/detail?name={vault2}")
    for p in (v2 or {}).get("points", []):
        call(base, "DELETE", f"{bk}/recovery-points?vault={vault2}&arn={q(p['arn'])}")
    alike("bk delete vault", "DELETE", f"{bk}/vaults?name={vault}", expect=204)
    alike("bk delete vault 2", "DELETE", f"{bk}/vaults?name={vault2}", expect=204)
    for t in (table, restored):
        ddb("DeleteTable", TableName=t)
    for p in policies:
        iam_("DetachRolePolicy", RoleName=ok_role, PolicyArn=p)
    for r in (ok_role, bare_role):
        iam_("DeleteRole", RoleName=r)
    for t in ("v_big", "t_pq", "t_events", "t_noskip"):
        alike(f"gl delete {t}", "DELETE", f"{gl}/tables?database={db}&name={t}", expect=204)
    alike("gl delete database", "DELETE", f"{gl}/databases?name={db}", expect=204)
    refused("gl database deleted", "DELETE", f"{gl}/databases?name={db}", status=404, code="DATABASE_NOT_FOUND")
    alike("at delete workgroup", "DELETE", f"{at}/workgroups?name={wg}", expect=204)
    alike("at delete bare workgroup", "DELETE", f"{at}/workgroups?name={bare_wg}", expect=204)
    call(base, "POST", f"/s3/buckets/{bucket}/empty")
    must("p26 bucket deleted", call(base, "DELETE", f"/s3/buckets/{bucket}")[0] in (200, 204))
    must("p26 roles deleted", all(iam_("GetRole", RoleName=r)[0] == 404 for r in (ok_role, bare_role)))
    must("p26 tables deleted", all(json.loads(ddb("DescribeTable", TableName=t)[1] or "{}").get("Table", {}).get("TableStatus") in (None, "DELETING") for t in (table, restored)))


def scenario(base, sfx, with_lambda=True):
    steps = []

    def step(label, method, path, body=None, form=None, exact=False, expect=None):
        status, payload = call(base, method, path, body, form)
        steps.append((label, status, payload, exact, expect))
        return status, payload

    def must(label, truth):
        """Both APIs agreeing isn't enough here: it must be true."""
        steps.append((label, 200 if truth else 500, None, False, 200))

    # PARITY_ONLY=epic22 runs one epic's steps alone, while developing it; the default runs them all.
    only = os.environ.get("PARITY_ONLY")
    if only:
        {"epic21": epic21, "epic22": epic22, "epic23": epic23, "epic24": epic24, "epic25": epic25, "epic26": epic26}[only](base, sfx, step, must, steps)
        return steps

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
    facts = {k: (seen or {}).get(k) for k in ("name", "state", "type", "keyName", "userData", "terminationProtection")}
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

    # --- Load balancers: first what the emulator holds, read only. Nothing here may change the user's resources.
    _, seen = step("elb list", "GET", "/elb/load-balancers", exact=True, expect=200)
    _, groups = step("elb groups", "GET", "/elb/target-groups", exact=True, expect=200)
    balancers = (seen or {}).get("loadBalancers", [])[:5]
    target_groups = (groups or {}).get("targetGroups", [])[:5]
    for i, lb in enumerate(balancers):
        step(f"elb detail {i}", "GET", f"/elb/load-balancers/detail?arn={lb['arn']}", exact=True, expect=200)
        step(f"elb list vpc {i}", "GET", f"/elb/load-balancers?vpc={lb['vpcId']}", exact=True, expect=200)
        step(f"elb groups vpc {i}", "GET", f"/elb/target-groups?vpc={lb['vpcId']}", exact=True, expect=200)
        _, seen_vpc = step(f"elb topology {i}", "GET", f"/vpc/vpcs/{lb['vpcId']}", exact=True, expect=200)
        must(f"elb blocks vpc {i}", any(b["loadBalancerArn"] == lb["arn"] for b in (seen_vpc or {}).get("blockers", [])))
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

    # --- Load balancers, written: in a VPC of its own, deleted at the end.
    _, made = step("elbw vpc", "POST", "/vpc/vpcs", {"name": f"parity-elb-{sfx}", "cidr": "10.67.0.0/16"}, expect=201)
    lv = (made or {}).get("id", "vpc-0")
    sub = []
    for i, zone in enumerate(("us-east-1a", "us-east-1b", "us-east-1a")):
        _, x = step(f"elbw subnet {i}", "POST", f"/vpc/vpcs/{lv}/subnets", {"cidr": f"10.67.{i}.0/24", "availabilityZone": zone}, expect=201)
        sub.append((x or {}).get("id", "subnet-0"))
    _, x = step("elbw group of vpc", "POST", f"/vpc/vpcs/{lv}/security-groups", {"name": "lb", "description": "lb"}, expect=201)
    sg = (x or {}).get("id", "sg-0")
    # A broken protection would delete this first: nothing uses it.
    step("elbw route table", "POST", f"/vpc/vpcs/{lv}/route-tables", {"name": "spare"}, expect=201)
    _, other = step("elbw other vpc", "POST", "/vpc/vpcs", {"name": f"parity-other-{sfx}", "cidr": "10.68.0.0/16"}, expect=201)
    ov = (other or {}).get("id", "vpc-0")
    elbn = lambda kind: f"parity-{kind}-{sfx}"
    q = lambda arn: urllib.parse.quote(arn, safe="")

    tg_body = {"name": elbn("http"), "targetType": "ip", "protocol": "HTTP", "port": 80, "vpcId": lv, "checkProtocol": "HTTP", "path": "/healthz", "matcher": "200-299,301"}
    made_tg = {}
    for key, patch in (("http", {}), ("inst", {"name": elbn("inst"), "targetType": "instance"}), ("tcp", {"name": elbn("tcp"), "protocol": "TCP", "port": 5432, "checkProtocol": "TCP"}), ("other", {"name": elbn("other"), "vpcId": ov})):
        _, x = step(f"elbw tg {key}", "POST", "/elb/target-groups", {**tg_body, **patch}, expect=201)
        made_tg[key] = (x or {}).get("arn", "")
    tg = {k: f"/elb/target-groups/detail?arn={q(v)}" for k, v in made_tg.items()}
    for key in made_tg:
        _, x = step(f"elbw tg {key} read", "GET", tg[key], expect=200)
        steps.append((f"elbw tg {key} facts", 200, [(x or {}).get(k) for k in ("protocol", "port", "targetType", "healthCheck", "targets", "usedBy")], True, 200))
    step("elbw tg same again", "POST", "/elb/target-groups", tg_body, expect=409)
    for label, patch in (("no name", {"name": ""}), ("long name", {"name": "a" * 33}), ("bad name", {"name": "a b"}), ("hyphen", {"name": "-a"}), ("type", {"targetType": "lambda"}), ("protocol", {"protocol": "UDP"}), ("port 0", {"port": 0}), ("port high", {"port": 65536}), ("bad vpc", {"vpcId": "x"}), ("no vpc", {"vpcId": "vpc-0123456789abcdef0"}), ("check protocol", {"checkProtocol": "UDP"}), ("tcp check", {"checkProtocol": "TCP"}), ("path", {"path": "x"}), ("path space", {"path": "/a b"}), ("matcher", {"matcher": "abc"}), ("matcher range", {"matcher": "200-500"}), ("interval", {"interval": 4}), ("timeout", {"timeout": 1}), ("timeout over interval", {"interval": 5, "timeout": 5}), ("healthy", {"healthyThreshold": 1}), ("unhealthy", {"unhealthyThreshold": 11})):
        step(f"elbw tg bad {label}", "POST", "/elb/target-groups", {**tg_body, "name": elbn("bad"), **patch}, expect=400)
    step("elbw tg empty body", "POST", "/elb/target-groups", {}, expect=400)
    hc = {"checkProtocol": "HTTP", "path": "/new", "matcher": "204", "interval": 10, "timeout": 2, "healthyThreshold": 3, "unhealthyThreshold": 3}
    step("elbw check", "PUT", tg["http"], hc, expect=204)
    step("elbw check tcp group", "PUT", tg["tcp"], {**hc, "checkProtocol": "TCP"}, expect=204)
    step("elbw check tcp on http", "PUT", tg["http"], {**hc, "checkProtocol": "TCP"}, expect=400)
    step("elbw check times", "PUT", tg["http"], {**hc, "timeout": 10}, expect=400)
    for key in ("http", "tcp"):
        _, x = step(f"elbw check {key} read", "GET", tg[key], expect=200)
        steps.append((f"elbw check {key} facts", 200, (x or {}).get("healthCheck"), True, 200))

    tgt = {k: f"/elb/target-groups/targets?arn={q(v)}" for k, v in made_tg.items()}
    step("elbw register", "POST", tgt["http"], {"targets": [{"id": "10.67.0.50"}, {"id": "10.67.1.50", "port": 8080}]}, expect=204)
    for label, targets in (("none", []), ("empty id", [{"id": ""}]), ("not an ip", [{"id": "x"}]), ("public", [{"id": "8.8.8.8"}]), ("outside", [{"id": "192.168.1.1"}]), ("port", [{"id": "10.67.0.51", "port": 0}]), ("one bad", [{"id": "10.67.0.52"}, {"id": "nope"}]), ("instance", [{"id": "i-0123456789abcdef0"}])):
        step(f"elbw register bad {label}", "POST", tgt["http"], {"targets": targets}, expect=400)
    step("elbw register missing instance", "POST", tgt["inst"], {"targets": [{"id": "i-0123456789abcdef0"}]}, expect=400)
    step("elbw register ip as instance", "POST", tgt["inst"], {"targets": [{"id": "10.67.0.50"}]}, expect=400)
    _, x = step("elbw launch", "POST", "/ec2/instances", {"name": "parity-elb", "imageId": (call(base, "GET", "/ec2/images")[1] or {}).get("latest"), "instanceType": "t3.micro", "subnetId": sub[0], "count": 1}, expect=201)
    vm = ((x or {}).get("ids") or ["i-0"])[0]
    running = lambda want: next((True for _ in range(60) if (call(base, "GET", f"/ec2/instances/{vm}")[1] or {}).get("state") == want or time.sleep(0.5)), False)
    running("running")
    step("elbw register instance", "POST", tgt["inst"], {"targets": [{"id": vm}, {"id": vm, "port": 81}]}, expect=204)
    _, x = step("elbw groups of instance", "GET", f"/elb/target-groups?instance={vm}", expect=200)
    must("elbw instance is in one group", [g["arn"] for g in (x or {}).get("targetGroups", [])] == [made_tg["inst"]])
    step("elbw stop", "POST", "/ec2/instances/actions", {"action": "stop", "ids": [vm]}, expect=200)
    running("stopped")
    step("elbw register stopped", "POST", tgt["inst"], {"targets": [{"id": vm, "port": 82}]}, expect=400)
    step("elbw register in other vpc", "POST", tgt["other"], {"targets": [{"id": "10.67.0.50"}]}, expect=400)
    step("elbw deregister", "DELETE", tgt["http"], {"targets": [{"id": "10.67.0.50", "port": 80}]}, expect=204)
    step("elbw deregister absent", "DELETE", tgt["http"], {"targets": [{"id": "10.67.0.99", "port": 80}]}, expect=204)
    step("elbw deregister none", "DELETE", tgt["http"], {"targets": []}, expect=400)
    _, x = step("elbw targets left", "GET", tg["http"], expect=200)
    steps.append(("elbw targets left facts", 200, [(t["id"], t["port"]) for t in (x or {}).get("targets", [])], True, 200))

    fixed = {"type": "fixed-response", "statusCode": "404", "contentType": "text/plain", "body": "none"}
    to = lambda *groups, w=1: {"type": "forward", "targetGroups": [{"arn": made_tg[g], "weight": w} for g in groups]}
    lb_body = {"name": elbn("alb"), "type": "application", "scheme": "internal", "subnetIds": sub[:2], "securityGroupIds": [sg], "port": 80, "action": to("http")}
    _, x = step("elbw lb", "POST", "/elb/load-balancers", lb_body, expect=201)
    lb = (x or {}).get("arn", "")
    detail = f"/elb/load-balancers/detail?arn={q(lb)}"
    _, x = step("elbw nlb", "POST", "/elb/load-balancers", {**lb_body, "name": elbn("nlb"), "type": "network", "subnetIds": sub[:1], "securityGroupIds": [], "port": 5432, "action": to("tcp")}, expect=201)
    nlb = (x or {}).get("arn", "")
    step("elbw lb same again", "POST", "/elb/load-balancers", lb_body, expect=409)
    bad_lb = {**lb_body, "name": elbn("badlb"), "action": fixed}
    for label, patch in (("no name", {"name": ""}), ("internal-", {"name": "internal-x"}), ("long", {"name": "a" * 33}), ("type", {"type": "gateway"}), ("scheme", {"scheme": "x"}), ("no subnets", {"subnetIds": []}), ("one subnet", {"subnetIds": sub[:1]}), ("one zone", {"subnetIds": [sub[0], sub[2]]}), ("bad subnet", {"subnetIds": ["x", sub[0]]}), ("missing subnet", {"subnetIds": [sub[0], "subnet-0123456789abcdef0"]}), ("bad group", {"securityGroupIds": ["x"]}), ("missing group", {"securityGroupIds": ["sg-0123456789abcdef0"]}), ("no internet gateway", {"scheme": "internet-facing"}), ("port", {"port": 0}), ("action", {"action": {}}), ("nlb with groups", {"type": "network", "action": to("tcp")}), ("nlb fixed", {"type": "network", "securityGroupIds": []})):
        step(f"elbw lb bad {label}", "POST", "/elb/load-balancers", {**bad_lb, **patch}, expect=400)
    step("elbw lb no action", "POST", "/elb/load-balancers", {k: v for k, v in bad_lb.items() if k != "action"}, expect=400)
    # The load balancer is made before its listener: when that fails, nothing may stay behind.
    for label, action in (("other vpc", to("other")), ("tcp group", to("tcp")), ("group in use", to("http")), ("missing group", {"type": "forward", "targetGroups": [{"arn": made_tg["http"][:-16] + "0123456789abcdef", "weight": 1}]})):
        step(f"elbw lb listener {label}", "POST", "/elb/load-balancers", {**bad_lb, "action": action}, expect=400)
    _, x = step("elbw lbs", "GET", f"/elb/load-balancers?vpc={lv}", expect=200)
    must("elbw nothing left behind", sorted(l["name"] for l in (x or {}).get("loadBalancers", [])) == sorted([elbn("alb"), elbn("nlb")]))

    ln = "/elb/listeners"
    _, x = step("elbw listener", "POST", ln, {"loadBalancerArn": lb, "port": 8080, "action": fixed}, expect=201)
    ls = f"{ln}?arn={q((x or {}).get('arn', ''))}"
    step("elbw listener used port", "POST", ln, {"loadBalancerArn": lb, "port": 8080, "action": fixed}, expect=409)
    for label, action in (("none", {}), ("type", {"type": "authenticate-oidc"}), ("no groups", {"type": "forward", "targetGroups": []}), ("bad group", {"type": "forward", "targetGroups": [{"arn": "x"}]}), ("twice", to("http", "http")), ("weight", to("http", w=1000)), ("weight half", to("http", w=0.5)), ("weights 0", to("http", w=0)), ("other vpc", to("other")), ("tcp", to("tcp")), ("code", {**fixed, "statusCode": "301"}), ("content", {**fixed, "contentType": "x/y"}), ("body", {**fixed, "body": "x" * 1025}), ("redirect code", {"type": "redirect", "protocol": "HTTPS", "statusCode": "303"}), ("redirect loop", {"type": "redirect", "statusCode": "301"}), ("redirect same port", {"type": "redirect", "protocol": "HTTP", "port": "8081", "statusCode": "301"}), ("redirect protocol", {"type": "redirect", "protocol": "FTP", "statusCode": "301"}), ("redirect port", {"type": "redirect", "port": "0", "statusCode": "301"}), ("redirect path", {"type": "redirect", "path": "x", "statusCode": "301"}), ("redirect host", {"type": "redirect", "host": "", "path": "/x", "statusCode": "301"})):
        step(f"elbw listener bad {label}", "POST", ln, {"loadBalancerArn": lb, "port": 8081, "action": action}, expect=400)
    for label, patch, code in (("no lb", {"loadBalancerArn": ""}, 400), ("missing lb", {"loadBalancerArn": lb[:-16] + "0123456789abcdef"}, 404), ("port", {"port": 70000}, 400), ("no port", {"port": None}, 400)):
        step(f"elbw listener {label}", "POST", ln, {"loadBalancerArn": lb, "port": 8082, "action": fixed, **patch}, expect=code)
    step("elbw nlb listener fixed", "POST", ln, {"loadBalancerArn": nlb, "port": 5433, "action": fixed}, expect=400)
    step("elbw nlb listener two", "POST", ln, {"loadBalancerArn": nlb, "port": 5433, "action": to("tcp", "http")}, expect=400)
    step("elbw nlb listener http group", "POST", ln, {"loadBalancerArn": nlb, "port": 5433, "action": to("http")}, expect=400)
    for label, action in (("redirect", {"type": "redirect", "protocol": "HTTPS", "port": "443", "statusCode": "301"}), ("redirect path", {"type": "redirect", "path": "/new", "query": "", "statusCode": "302"}), ("weights", {"type": "forward", "targetGroups": [{"arn": made_tg["http"], "weight": 3}, {"arn": made_tg["inst"], "weight": 1}]}), ("fixed", {**fixed, "body": "", "contentType": "application/json"})):
        step(f"elbw edit {label}", "PUT", ls, {"port": 8090, "action": action}, expect=204)
        _, x = step(f"elbw edit {label} read", "GET", detail, expect=200)
        seen_l = [l for l in (x or {}).get("listeners", []) if l["port"] == 8090]
        seen_a = [{**a, "targetGroups": [g["weight"] for g in a["targetGroups"]]} for l in seen_l for r in l["rules"] for a in r["actions"]]
        steps.append((f"elbw edit {label} facts", 200, seen_a, True, 200))
        must(f"elbw edit {label} took", len(seen_a) == 1 and seen_a[0]["type"] == action["type"])
    step("elbw edit used port", "PUT", ls, {"port": 80, "action": fixed}, expect=409)
    step("elbw edit no action", "PUT", ls, {"port": 8090}, expect=400)
    step("elbw edit no arn", "PUT", ln, {"port": 8090, "action": fixed}, expect=400)
    step("elbw edit bad arn", "PUT", f"{ln}?arn=x", {"port": 8090, "action": fixed}, expect=400)
    gone = f"{ls[:-16]}0123456789abcdef"
    step("elbw edit missing", "PUT", gone, {"port": 8090, "action": fixed}, expect=404)
    step("elbw delete listener missing", "DELETE", gone, expect=404)
    # Rules, on the first listener of the load balancer.
    lsn = next((l["arn"] for l in (call(base, "GET", detail)[1] or {}).get("listeners", []) if l["port"] == 80), "")
    ru = "/elb/rules"
    path_c = lambda *v: {"field": "path-pattern", "values": list(v)}
    rule = {"listenerArn": lsn, "priority": 10, "conditions": [path_c("/a")], "action": fixed}
    made_r = {}
    for key, patch in (("a", {}), ("b", {"priority": 20, "conditions": [path_c("/b", "/b/*"), {"field": "http-header", "header": "X-A", "values": ["1"]}, {"field": "query-string", "values": ["v=2"]}]}), ("c", {"priority": None, "conditions": [{"field": "host-header", "values": ["*.parity.test"]}, {"field": "http-request-method", "values": ["GET", "POST"]}, {"field": "source-ip", "values": ["10.0.0.0/8", "2001:db8::/32"]}], "action": {"type": "redirect", "path": "/new", "statusCode": "302"}}), ("d", {"priority": None, "conditions": [{"field": "query-string", "values": ["any"]}], "action": to("http")})):
        _, x = step(f"elbr create {key}", "POST", ru, {**rule, **patch}, expect=201)
        made_r[key] = (x or {}).get("arn", "")
    letters = {v: k for k, v in made_r.items()}

    def facts(label):
        _, got = step(f"elbr read {label}", "GET", detail, expect=200)
        found = next((l["rules"] for l in (got or {}).get("listeners", []) if l["port"] == 80), [])
        short = [(letters.get(r["arn"], "default"), r["priority"], r["editable"], r["conditions"], [{**a, "targetGroups": [g["weight"] for g in a["targetGroups"]]} for a in r["actions"]]) for r in found]
        steps.append((f"elbr facts {label}", 200, short, True, 200))
        return [(x[0], x[1]) for x in short]

    must("elbr priorities", facts("created") == [("a", 10), ("b", 20), ("c", 21), ("d", 22), ("default", None)])
    step("elbr used priority", "POST", ru, {**rule, "conditions": [path_c("/z")]}, expect=409)
    for label, patch in (("priority 0", {"priority": 0}), ("priority high", {"priority": 50001}), ("no conditions", {"conditions": []}), ("no listener", {"listenerArn": ""}), ("bad action", {"action": {}}), ("other vpc", {"action": to("other")}), ("tcp group", {"action": to("tcp")}), ("loop", {"action": {"type": "redirect", "statusCode": "301"}}), ("loop by port", {"action": {"type": "redirect", "protocol": "HTTP", "port": "80", "statusCode": "301"}})):
        step(f"elbr bad {label}", "POST", ru, {**rule, "priority": 90, **patch}, expect=400)
    step("elbr empty body", "POST", ru, {}, expect=400)
    step("elbr missing listener", "POST", ru, {**rule, "listenerArn": lsn[:-16] + "0123456789abcdef"}, expect=404)
    nlsn = next((l["arn"] for l in (call(base, "GET", f"/elb/load-balancers/detail?arn={q(nlb)}")[1] or {}).get("listeners", [])), "")
    step("elbr on an nlb", "POST", ru, {**rule, "listenerArn": nlsn, "action": to("tcp")}, expect=400)
    bad = [("field", {"field": "color", "values": ["red"]}), ("no values", path_c()), ("empty value", path_c("")), ("path", path_c("x")), ("path space", path_c("/a b")), ("path hash", path_c("/a#b")), ("path long", path_c("/" + "a" * 128))]
    bad += [(f"host {v}", {"field": "host-header", "values": [v]}) for v in ("localhost", "a.test:80", "a_b.test", "a.t3st", "a.")]
    bad += [(f"method {v}", {"field": "http-request-method", "values": [v]}) for v in ("get", "G*", "G1")]
    bad += [(f"header {h!r}", {"field": "http-header", "header": h, "values": ["1"]}) for h in ("", "a b", "X-*", "Host", "a" * 41)]
    bad += [(f"query {v!r}", {"field": "query-string", "values": [v]}) for v in ("=1", "a=", "a b")]
    bad += [(f"ip {v}", {"field": "source-ip", "values": [v]}) for v in ("10.0.0.1", "x", "10.0.0.0/33", "300.0.0.0/8", "10.0.0.0/08", "2001:db8::/129", "255.255.255.255/32")]
    for label, c in bad:
        step(f"elbr bad {label}", "POST", ru, {**rule, "priority": 91, "conditions": [c]}, expect=400)
    for label, cs in (("two paths", [path_c("/1"), path_c("/2")]), ("six values", [path_c("/1", "/2", "/3"), {"field": "query-string", "values": ["1", "2", "3"]}]), ("wildcards", [path_c("/*a*b*c*d*e*f*")])):
        step(f"elbr bad {label}", "POST", ru, {**rule, "priority": 91, "conditions": cs}, expect=400)
    ra = {k: f"{ru}?arn={q(v)}" for k, v in made_r.items()}
    step("elbr edit", "PUT", ra["a"], {"conditions": [path_c("/a2"), {"field": "query-string", "values": ["k=v", "x"]}], "action": {**to("http"), "targetGroups": [{"arn": made_tg["http"], "weight": 2}, {"arn": made_tg["inst"], "weight": 1}]}}, expect=204)
    must("elbr edit keeps priorities", facts("edited") == [("a", 10), ("b", 20), ("c", 21), ("d", 22), ("default", None)])
    for label, body in (("no conditions", {"conditions": [], "action": fixed}), ("no action", {"conditions": [path_c("/a")]}), ("bad condition", {"conditions": [path_c("x")], "action": fixed}), ("both", {}), ("loop", {"conditions": [path_c("/a")], "action": {"type": "redirect", "statusCode": "301"}})):
        step(f"elbr edit bad {label}", "PUT", ra["a"], body, expect=400)
    no_rule = ra["a"][:-16] + "0123456789abcdef"
    step("elbr edit missing", "PUT", no_rule, {"conditions": [path_c("/a")], "action": fixed}, expect=404)
    step("elbr edit bad arn", "PUT", f"{ru}?arn=x", {"conditions": [path_c("/a")], "action": fixed}, expect=400)
    default = next((r["arn"] for l in (call(base, "GET", detail)[1] or {}).get("listeners", []) if l["port"] == 80 for r in l["rules"] if r["priority"] is None), "")
    step("elbr edit default", "PUT", f"{ru}?arn={q(default)}", {"conditions": [path_c("/a")], "action": fixed}, expect=409)
    step("elbr delete default", "DELETE", f"{ru}?arn={q(default)}", expect=409)
    po = f"{ru}/priorities?listener={q(lsn)}"
    by = lambda letters_: [made_r[k] for k in letters_]
    step("elbr reorder", "PUT", po, {"order": by("dbca")}, expect=204)
    must("elbr same numbers, new order", facts("reordered") == [("d", 10), ("b", 20), ("c", 21), ("a", 22), ("default", None)])
    step("elbr reorder nothing", "PUT", po, {"order": by("dbca")}, expect=204)
    for label, order, code in (("too few", by("dbc"), 409), ("twice", by("dbcc"), 409), ("with default", by("dbca") + [default], 409), ("unknown", by("dbc") + [made_r["a"][:-16] + "0123456789abcdef"], 409), ("empty", [], 409), ("bad arn", ["x"], 400), ("too many", by("dbca") * 26, 400)):
        step(f"elbr reorder {label}", "PUT", po, {"order": order}, expect=code)
    step("elbr reorder no order", "PUT", po, {}, expect=400)
    step("elbr reorder no listener", "PUT", f"{ru}/priorities", {"order": []}, expect=400)
    step("elbr reorder missing listener", "PUT", po[:-16] + "0123456789abcdef", {"order": []}, expect=404)
    must("elbr order unchanged by failures", facts("after failures") == [("d", 10), ("b", 20), ("c", 21), ("a", 22), ("default", None)])
    step("elbr highest", "POST", ru, {**rule, "priority": 50000, "conditions": [path_c("/last")]}, expect=201)
    _, x = step("elbr after the highest", "POST", ru, {**rule, "priority": None, "conditions": [path_c("/gap")]}, expect=201)
    letters[(x or {}).get("arn", "")] = "gap"
    must("elbr takes the first gap", ("gap", 1) in facts("gap"))
    step("elbr delete", "DELETE", ra["b"], expect=204)
    step("elbr delete again", "DELETE", ra["b"], expect=404)
    step("elbr delete bad arn", "DELETE", f"{ru}?arn=x", expect=400)

    step("elbw delete tg in use", "DELETE", tg["http"], expect=409)
    step("elbw delete listener", "DELETE", ls, expect=204)
    step("elbw delete listener again", "DELETE", ls, expect=404)

    # The VPC can't go while a load balancer uses it, and nothing in it may be touched. The instance is
    # terminated first: it would be refused before, and hide what is tested here.
    step("elbw terminate", "POST", "/ec2/instances/actions", {"action": "terminate", "ids": [vm]}, expect=200)
    running("terminated")
    before = call(base, "GET", f"/vpc/vpcs/{lv}")[1] or {}
    must("elbw vpc knows its balancers", sorted(l["name"] for l in before.get("loadBalancers", [])) == sorted([elbn("alb"), elbn("nlb")]))
    _, refused = step("elbw vpc delete refused", "POST", f"/vpc/vpcs/{lv}/delete-next", expect=409)
    must("elbw vpc delete says why", (refused or {}).get("error", {}).get("details", {}).get("blockers"))
    must("elbw vpc untouched", before.get("blockers") and before == call(base, "GET", f"/vpc/vpcs/{lv}")[1])

    protection = f"/elb/load-balancers/protection?arn={q(lb)}"
    step("elbw protect", "PUT", protection, {"enabled": True}, expect=204)
    step("elbw protect no flag", "PUT", protection, {}, expect=400)
    step("elbw protect missing", "PUT", protection[:-16] + "0123456789abcdef", {"enabled": True}, expect=404)
    step("elbw delete protected", "DELETE", detail, expect=409)
    step("elbw unprotect", "PUT", protection, {"enabled": False}, expect=204)
    step("elbw delete", "DELETE", detail, expect=204)
    step("elbw delete again", "DELETE", detail, expect=404)
    step("elbw delete bad arn", "DELETE", "/elb/load-balancers/detail?arn=x", expect=400)
    step("elbw delete nlb", "DELETE", f"/elb/load-balancers/detail?arn={q(nlb)}", expect=204)
    for key in tg:
        step(f"elbw delete tg {key}", "DELETE", tg[key], expect=204)
    step("elbw delete tg again", "DELETE", tg["http"], expect=404)
    step("elbw register gone", "POST", tgt["http"], {"targets": [{"id": "10.67.0.50"}]}, expect=404)
    step("elbw check gone", "PUT", tg["http"], hc, expect=404)
    for _ in range(40):
        if not (call(base, "GET", f"/vpc/vpcs/{lv}")[1] or {}).get("blockers"):
            break
        time.sleep(0.5)
    for label, target in (("vpc", lv), ("other vpc", ov)):
        for _ in range(12):
            status, out = call(base, "POST", f"/vpc/vpcs/{target}/delete-next")
            if status != 200 or (out or {}).get("done"):
                break
        must(f"elbw {label} deleted", status == 200 and (out or {}).get("done"))
        step(f"elbw {label} gone", "GET", f"/vpc/vpcs/{target}", expect=404)

    # --- RDS: what the emulator holds, compared exactly.
    _, seen = step("rds list", "GET", "/rds/databases", exact=True, expect=200)
    for x in (seen or {}).get("instances", [])[:5]:
        step(f"rds user instance {x['id']}", "GET", f"/rds/instances/{x['id']}", exact=True, expect=200)
    for x in (seen or {}).get("clusters", [])[:5]:
        step(f"rds user cluster {x['id']}", "GET", f"/rds/clusters/{x['id']}", exact=True, expect=200)
    step("rds list snapshots", "GET", "/rds/snapshots", exact=True, expect=200)
    step("rds list subnet groups", "GET", "/rds/subnet-groups", exact=True, expect=200)

    # --- What uses a network without a network interface: the emulator would delete the network under it.
    _, made = step("net vpc", "POST", "/vpc/vpcs", {"name": f"parity-net-{sfx}", "cidr": "10.71.0.0/16"}, expect=201)
    nv = (made or {}).get("id", "vpc-0")
    nsub = []
    for i, zone in enumerate(("us-east-1a", "us-east-1b")):
        _, x = step(f"net subnet {i}", "POST", f"/vpc/vpcs/{nv}/subnets", {"cidr": f"10.71.{i}.0/24", "availabilityZone": zone}, expect=201)
        nsub.append((x or {}).get("id", "subnet-0"))
    _, x = step("net group", "POST", f"/vpc/vpcs/{nv}/security-groups", {"name": "db", "description": "db"}, expect=201)
    nsg = (x or {}).get("id", "sg-0")
    step("net route table", "POST", f"/vpc/vpcs/{nv}/route-tables", {"name": "spare"}, expect=201)
    rds = lambda action, **f: aws("rds", "POST", "/", {"Action": action, "Version": "2014-10-31", **f})
    ec2 = lambda action, **f: aws("ec2", "POST", "/", {"Action": action, "Version": "2016-11-15", **f})
    efs = lambda method, path, body=None: aws("elasticfilesystem", method, f"/2015-02-01{path}", body)
    find = lambda text, tag: (re.search(f"<{tag}>([^<]+)</{tag}>", text) or [None, ""])[1]
    named = f"parity-{sfx}"
    s, _ = rds("CreateDBSubnetGroup", DBSubnetGroupName=named, DBSubnetGroupDescription="parity", **{f"SubnetIds.SubnetIdentifier.{i + 1}": v for i, v in enumerate(nsub)})
    must("net subnet group made", s == 200)
    login = {"MasterUsername": "app", "MasterUserPassword": uuid.uuid4().hex, "DBSubnetGroupName": named, "VpcSecurityGroupIds.VpcSecurityGroupId.1": nsg}
    blockers = lambda: (call(base, "GET", f"/vpc/vpcs/{nv}")[1] or {}).get("blockers", [])

    def until(wanted):
        for _ in range(40):
            if call(base, "GET", f"/vpc/vpcs/{nv}")[0] != 200:
                return False  # a broken protection let it be deleted
            if bool(blockers()) == wanted:
                return True
            time.sleep(0.5)
        return False

    def protects(label, kind, with_group):
        """Everything that would pull the network from under it is refused, and nothing is touched."""
        must(f"net {label} appears", until(True))
        seen = blockers()
        steps.append((f"net {label} blocker", 200, [(b["kind"], b["loadBalancerArn"]) for b in seen], True, 200))
        must(f"net {label} kind", [b["kind"] for b in seen] == [kind])
        # A new database says "creating" for about half a second (measured): let it settle, or the two reads differ.
        for _ in range(40):
            if '"creating"' not in json.dumps(call(base, "GET", f"/vpc/vpcs/{nv}")[1]):
                break
            time.sleep(0.5)
        before = call(base, "GET", f"/vpc/vpcs/{nv}")[1]
        _, refused = step(f"net {label} vpc delete", "POST", f"/vpc/vpcs/{nv}/delete-next", expect=409)
        must(f"net {label} says why", [b["kind"] for b in (refused or {}).get("error", {}).get("details", {}).get("blockers", [])] == [kind])
        step(f"net {label} subnet delete", "DELETE", f"/vpc/subnets/{nsub[0]}", expect=409)
        if with_group:
            step(f"net {label} group delete", "DELETE", f"/vpc/security-groups/{nsg}", expect=409)
        must(f"net {label} untouched", before == call(base, "GET", f"/vpc/vpcs/{nv}")[1])

    s, _ = rds("CreateDBInstance", DBInstanceIdentifier=named, Engine="postgres", DBInstanceClass="db.t3.micro", AllocatedStorage="20", **login)
    must("net database made", s == 200)
    protects("database", "database", True)
    rds("DeleteDBInstance", DBInstanceIdentifier=named, SkipFinalSnapshot="true", DeleteAutomatedBackups="true")
    must("net database gone", until(False))
    for engine in ("aurora-postgresql", "docdb", "neptune"):
        own = {k: v for k, v in login.items() if engine != "neptune" or not k.startswith("Master")}
        s, _ = rds("CreateDBCluster", DBClusterIdentifier=named, Engine=engine, **own)
        must(f"net {engine} made", s == 200)
        protects(engine, "database", True)
        rds("DeleteDBCluster", DBClusterIdentifier=named, SkipFinalSnapshot="true")
        must(f"net {engine} gone", until(False))
    # RDS, read only: the same database seen by both APIs, without what differs by nature.
    def facts_of(value):
        text = json.dumps(value, sort_keys=True).replace(sfx, "X")
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', text)
        text = re.sub(r"(vpc|subnet|sg|db|cluster)-[0-9a-zA-Z]{17,}", r"\1-ID", text)
        text = re.sub(r"secret:rds![^\"]*", "secret:ID", text)
        text = re.sub(r'"address": "127\.0[^"]*"', '"address": "LOCAL"', text)
        text = re.sub(r'"address": "[^"]*\.amazonaws\.com"', '"address": "AWS"', text)
        text = re.sub(r"eni-[0-9a-f]+", "eni-ID", text)
        return re.sub(r'"(port|size)": \d+', r'"\1": 0', text)

    def same(label, path):
        _, got = step(f"rds {label}", "GET", path, expect=200)
        steps.append((f"rds {label} values", 200, facts_of(got), True, 200))
        return got or {}

    managed = {k: v for k, v in login.items() if k != "MasterUserPassword"} | {"ManageMasterUserPassword": "true"}
    s, _ = rds("CreateDBInstance", DBInstanceIdentifier=named, Engine="postgres", EngineVersion="17", DBInstanceClass="db.t3.micro", AllocatedStorage="20", DBName="app", BackupRetentionPeriod="2", MultiAZ="true", **{"Tags.Tag.1.Key": "b", "Tags.Tag.1.Value": "2", "Tags.Tag.2.Key": "a", "Tags.Tag.2.Value": "1"}, **managed)
    must("rds instance made", s == 200)
    s, _ = rds("CreateDBCluster", DBClusterIdentifier=f"{named}-c", Engine="aurora-postgresql", DatabaseName="app", EnableHttpEndpoint="true", **managed)
    must("rds cluster made", s == 200)
    for member in ("b", "a"):
        rds("CreateDBInstance", DBInstanceIdentifier=f"{named}-{member}", DBClusterIdentifier=f"{named}-c", Engine="aurora-postgresql", DBInstanceClass="db.r6g.large")
    state = lambda id_: (call(base, "GET", f"/rds/instances/{id_}")[1] or {}).get("status")
    for id_ in (named, f"{named}-a", f"{named}-b"):
        next((True for _ in range(60) if state(id_) == "available" or time.sleep(0.5)), False)
    rds("CreateDBParameterGroup", DBParameterGroupName=named, DBParameterGroupFamily="postgres17", Description="parity")
    rds("ModifyDBInstance", DBInstanceIdentifier=named, DBInstanceClass="db.t3.small", AllocatedStorage="30", MasterUserPassword=uuid.uuid4().hex, ManageMasterUserPassword="false", ApplyImmediately="false")
    rds("CreateDBSnapshot", DBInstanceIdentifier=named, DBSnapshotIdentifier=f"{named}-s")
    rds("CreateDBClusterSnapshot", DBClusterIdentifier=f"{named}-c", DBClusterSnapshotIdentifier=f"{named}-cs")
    time.sleep(3)
    got = same("instance", f"/rds/instances/{named}")
    must("rds pending", {"key": "Class", "value": "db.t3.small"} in got.get("pending", []) and {"key": "Storage (GiB)", "value": "30"} in got.get("pending", []))
    must("rds tags sorted", [x["key"] for x in got.get("tags", [])] == ["a", "b"])
    must("rds never shows a password", "assword" not in json.dumps({k: v for k, v in got.items() if k not in ("pending", "events")}))
    must("rds network", got.get("vpcId") == nv and got.get("subnetIds") == sorted(nsub) and got.get("securityGroupIds") == [nsg])
    member = same("member", f"/rds/instances/{named}-a")
    must("rds member of", member.get("clusterId") == f"{named}-c")
    cluster = same("cluster", f"/rds/clusters/{named}-c")
    must("rds cluster members", [m["id"] for m in cluster.get("members", [])] == [f"{named}-a", f"{named}-b"] and sum(m["writer"] for m in cluster.get("members", [])) == 1)
    must("rds cluster network", cluster.get("vpcId") == nv and cluster.get("subnetIds") == sorted(nsub))
    listed = same("databases of vpc", f"/rds/databases?vpc={nv}")
    must("rds listed", [i["id"] for i in listed.get("instances", [])] == [named, f"{named}-a", f"{named}-b"] and [c["id"] for c in listed.get("clusters", [])] == [f"{named}-c"])
    step("rds databases", "GET", "/rds/databases", expect=200)
    log = (got.get("logs") or [{"name": "none"}])[0]["name"]
    _, text = step("rds log", "GET", f"/rds/instances/{named}/log?file={urllib.parse.quote(log, safe='')}", expect=200)
    must("rds log has text", (text or {}).get("text"))
    _, snaps = step("rds snapshots", "GET", "/rds/snapshots", expect=200)
    steps.append(("rds snapshots values", 200, facts_of(sorted((x for x in (snaps or {}).get("snapshots", []) if sfx in x["id"] and x["type"] == "manual"), key=lambda x: x["id"])), True, 200))
    _, groups_ = step("rds subnet groups", "GET", "/rds/subnet-groups", expect=200)
    steps.append(("rds subnet group values", 200, facts_of([g for g in (groups_ or {}).get("subnetGroups", []) if g["name"] == named]), True, 200))
    _, groups_ = step("rds parameter groups", "GET", "/rds/parameter-groups", expect=200)
    steps.append(("rds parameter group values", 200, facts_of([g for g in (groups_ or {}).get("parameterGroups", []) if g["name"] == named or g["name"].startswith("default.")]), True, 200))
    step("rds parameters", "GET", f"/rds/parameter-groups/{named}", exact=True, expect=200)
    step("rds default parameters", "GET", "/rds/parameter-groups/default.postgres17", exact=True, expect=200)
    topology = call(base, "GET", f"/vpc/vpcs/{nv}")[1] or {}
    steps.append(("rds in the vpc", 200, facts_of(topology.get("databases")), True, 200))
    must("rds in the vpc, members left out", [d["id"] for d in topology.get("databases", [])] == [named, f"{named}-c"])
    for label, path, code in (("instance", "/rds/instances/parity-none", 404), ("cluster", "/rds/clusters/parity-none", 404), ("log", f"/rds/instances/{named}/log?file=none", 404), ("log of none", "/rds/instances/parity-none/log?file=x", 404), ("log without file", f"/rds/instances/{named}/log", 400), ("log empty file", f"/rds/instances/{named}/log?file=", 400), ("parameters", "/rds/parameter-groups/parity-none", 404), ("bad instance", "/rds/instances/1x", 400), ("bad cluster", "/rds/clusters/a_b", 400), ("long id", f"/rds/instances/{'a' * 64}", 400), ("bad group", "/rds/parameter-groups/a_b", 400), ("bad vpc", "/rds/databases?vpc=x", 400), ("empty vpc", "/rds/databases?vpc=", 400)):
        step(f"rds missing {label}", "GET", path, expect=code)
    step("rds other vpc", "GET", "/rds/databases?vpc=vpc-0123456789abcdef0", exact=True, expect=200)
    for id_ in (named, f"{named}-a", f"{named}-b"):
        rds("DeleteDBInstance", DBInstanceIdentifier=id_, SkipFinalSnapshot="true", DeleteAutomatedBackups="true")
    for _ in range(60):
        if rds("DescribeDBInstances", DBInstanceIdentifier=f"{named}-b")[0] != 200 and rds("DescribeDBInstances", DBInstanceIdentifier=f"{named}-a")[0] != 200:
            break
        time.sleep(0.5)
    rds("DeleteDBCluster", DBClusterIdentifier=f"{named}-c", SkipFinalSnapshot="true")
    rds("DeleteDBSnapshot", DBSnapshotIdentifier=f"{named}-s")
    rds("DeleteDBClusterSnapshot", DBClusterSnapshotIdentifier=f"{named}-cs")
    must("rds all gone", until(False))
    # --- RDS, writes: a whole life cycle, and what AWS refuses but the emulator would accept.
    w, wr = f"{named}-w", f"{named}-r"

    def becomes(id_, wanted):
        for _ in range(60):
            if state(id_) == wanted:
                return True
            time.sleep(0.5)
        return False

    body = {"id": w, "engine": "postgres", "engineVersion": "17.9", "instanceClass": "db.t3.micro", "storage": 20, "username": "app", "databaseName": "app", "subnetGroup": named, "securityGroupIds": [nsg], "backupDays": 2}
    for engine in ("postgres", "mysql", "mariadb", "aurora-postgresql"):
        _, out = step(f"rdsw options {engine}", "GET", f"/rds/options?engine={engine}", exact=True, expect=200)
        must(f"rdsw options {engine} usable", (out or {}).get("defaultVersion") in (out or {}).get("versions", []) and (out or {}).get("classes"))
    _, out = step("rdsw options of a version", "GET", "/rds/options?engine=postgres&version=17.9", exact=True, expect=200)
    must("rdsw options t3", "db.t3.micro" in (out or {}).get("classes", []) and len(out["classes"]) == len(set(out["classes"])))
    for label, q in (("none", ""), ("empty", "?engine="), ("bad engine", "?engine=a%20b"), ("bad version", "?engine=postgres&version=x"), ("empty version", "?engine=postgres&version=")):
        step(f"rdsw options {label}", "GET", f"/rds/options{q}", exact=True, expect=400)
    step("rdsw options unknown engine", "GET", "/rds/options?engine=nope", exact=True)
    step("rdsw options unknown version", "GET", "/rds/options?engine=postgres&version=1.2", exact=True)
    bad = {"id": ["", "1a", "a-", "a--b", "a_b", "é", "a" * 64, "a.b"], "engine": ["", "oracle-ee", "Postgres"], "engineVersion": ["", "x", "1 2"], "instanceClass": ["", "t3", "db.t3", "db.T3.micro"], "storage": [19, 65537, 20.5, 0], "storageType": ["io1", ""], "username": ["", "1a", "a-b", "admin", "USER", "rdsadmin", "u" * 64], "databaseName": ["1a", "a-b", "d" * 64], "subnetGroup": ["a/b", "parity-none"], "securityGroupIds": [["sg-x"], [nsg, nsg], ["sg-0123456789abcdef0"]], "backupDays": [36, -1, 1.5]}
    for field, values in bad.items():
        for value in values:
            _, out = step(f"rdsw bad {field} {str(value)[:12]}", "POST", "/rds/databases", {**body, field: value}, expect=400)
            must(f"rdsw bad {field} {str(value)[:12]} named", list((out or {}).get("error", {}).get("details", {}).get("fields", {})) == [field])
    for field in ("id", "engine", "engineVersion", "instanceClass", "storage", "username"):
        step(f"rdsw without {field}", "POST", "/rds/databases", {k: v for k, v in body.items() if k != field}, expect=400)
    step("rdsw long mysql user", "POST", "/rds/databases", {**body, "engine": "mysql", "engineVersion": "8.4.4", "username": "u" * 17}, expect=400)
    for field, value in (("engineVersion", "99.1"), ("instanceClass", "db.x9.foo")):
        _, out = step(f"rdsw unknown {field}", "POST", "/rds/databases", {**body, field: value}, expect=400)
        must(f"rdsw unknown {field} named", list((out or {}).get("error", {}).get("details", {}).get("fields", {})) == [field])
    _, other = step("rdsw other vpc", "POST", "/vpc/vpcs", {"name": f"parity-other-{sfx}", "cidr": "10.73.0.0/16"}, expect=201)
    ov = (other or {}).get("id", "vpc-0")
    _, x = step("rdsw other group", "POST", f"/vpc/vpcs/{ov}/security-groups", {"name": "x", "description": "x"}, expect=201)
    step("rdsw group of another vpc", "POST", "/rds/databases", {**body, "securityGroupIds": [(x or {}).get("id", "sg-0")]}, expect=400)
    step("rdsw other vpc deleted", "POST", f"/vpc/vpcs/{ov}/delete-next", expect=200)
    for _ in range(8):
        if (call(base, "POST", f"/vpc/vpcs/{ov}/delete-next")[1] or {}).get("done", True):
            break
    must("rdsw nothing was made", state(w) is None)
    _, out = step("rdsw create", "POST", "/rds/databases", {**body, "id": f" {w.upper()} "}, expect=201)
    must("rdsw create lowers the name", out == {"id": w})
    step("rdsw create twice", "POST", "/rds/databases", body, expect=409)
    must("rdsw available", becomes(w, "available"))
    got = same("written instance", f"/rds/instances/{w}")
    must("rdsw as asked", (got.get("engineVersion"), got.get("storage"), got.get("storageType"), got.get("databaseName"), got.get("username"), got.get("backupDays"), got.get("subnetGroup"), got.get("securityGroupIds"), got.get("publiclyAccessible")) == ("17.9", 20, "gp3", "app", "app", 2, named, [nsg], False))
    must("rdsw password is managed", got.get("secretArn"))
    put = lambda label, change, expect: step(f"rdsw modify {label}", "PATCH", f"/rds/instances/{w}", change, expect=expect)
    for label, change in (("nothing", {}), ("only when", {"applyNow": True}), ("bad class", {"instanceClass": "x"}), ("unknown class", {"instanceClass": "db.x9.foo"}), ("too small", {"storage": 19}), ("shrink to same tenth", {"storage": 21}), ("fraction", {"storage": 30.5})):
        put(label, change, 400)
    put("class later", {"instanceClass": "db.t3.small"}, 204)
    put("storage later", {"storage": 30}, 204)
    pending = lambda: {p["key"]: p["value"] for p in (call(base, "GET", f"/rds/instances/{w}")[1] or {}).get("pending", [])}
    must("rdsw both wait", pending() == {"Class": "db.t3.small", "Storage (GiB)": "30"})
    put("storage back", {"storage": 20}, 204)
    must("rdsw current value cancels", pending() == {"Class": "db.t3.small"})
    put("class now", {"instanceClass": "db.t3.small", "applyNow": True}, 204)
    must("rdsw modified", becomes(w, "available") and pending() == {} and call(base, "GET", f"/rds/instances/{w}")[1].get("instanceClass") == "db.t3.small")
    put("protect", {"deletionProtection": True}, 204)
    step("rdsw delete protected", "DELETE", f"/rds/instances/{w}?skipFinalSnapshot=true", expect=409)
    must("rdsw protected stays", state(w) == "available")
    put("unprotect", {"deletionProtection": False}, 204)
    act = lambda label, id_, action, expect: step(f"rdsw {label}", "POST", f"/rds/instances/{id_}/actions", {"action": action}, expect=expect)
    act("bad action", w, "terminate", 400)
    step("rdsw no action", "POST", f"/rds/instances/{w}/actions", {}, expect=400)
    act("start running", w, "start", 409)
    act("reboot", w, "reboot", 204)
    must("rdsw rebooted", becomes(w, "available"))
    act("stop", w, "stop", 204)
    must("rdsw stopped", becomes(w, "stopped"))
    act("stop stopped", w, "stop", 409)
    act("reboot stopped", w, "reboot", 409)
    put("stopped", {"instanceClass": "db.t3.micro"}, 409)
    step("rdsw snapshot of stopped", "POST", "/rds/snapshots", {"databaseId": w, "id": f"{w}-x"}, expect=409)
    act("start", w, "start", 204)
    must("rdsw started", becomes(w, "available"))
    snap = lambda id_: next((x for x in (call(base, "GET", "/rds/snapshots")[1] or {}).get("snapshots", []) if x["id"] == id_), {})

    def snapped(id_):
        for _ in range(40):
            if snap(id_).get("status") == "available":
                return True
            time.sleep(0.5)
        return False

    for label, value in (("empty", ""), ("double hyphen", "a--b"), ("colon", "rds:a"), ("long", "a" * 256)):
        step(f"rdsw snapshot {label}", "POST", "/rds/snapshots", {"databaseId": w, "id": value}, expect=400)
    step("rdsw snapshot of none", "POST", "/rds/snapshots", {"databaseId": "parity-none", "id": f"{w}-x"}, expect=404)
    _, out = step("rdsw snapshot", "POST", "/rds/snapshots", {"databaseId": w, "id": f"{w}-S"}, expect=201)
    must("rdsw snapshot lowers the name", out == {"id": f"{w}-s"} and snapped(f"{w}-s"))
    step("rdsw snapshot twice", "POST", "/rds/snapshots", {"databaseId": w, "id": f"{w}-s"}, expect=409)
    automated = next((x["id"] for x in (call(base, "GET", "/rds/snapshots")[1] or {}).get("snapshots", []) if x["sourceId"] == w and x["type"] == "automated"), "rds:none")
    _, out = step("rdsw delete automated", "DELETE", f"/rds/snapshots?id={urllib.parse.quote(automated, safe='')}", expect=409)
    must("rdsw automated stays", snap(automated))
    for label, q, code in (("none", "?id=parity-none", 404), ("without id", "", 400), ("bad", "?id=a%20b", 400)):
        step(f"rdsw delete snapshot {label}", "DELETE", f"/rds/snapshots{q}", expect=code)
    back = {"snapshotId": f"{w}-s", "id": wr, "instanceClass": "db.t3.micro", "subnetGroup": named, "securityGroupIds": []}
    for label, change, code in (("none", {"snapshotId": "parity-none"}, 404), ("bad snapshot", {"snapshotId": "a b"}, 400), ("bad id", {"id": "1a"}, 400), ("taken id", {"id": w}, 409), ("bad class", {"instanceClass": "x"}, 400), ("unknown class", {"instanceClass": "db.x9.foo"}, 400), ("no group", {"subnetGroup": "parity-none"}, 400), ("missing sg", {"securityGroupIds": ["sg-0123456789abcdef0"]}, 400)):
        step(f"rdsw restore {label}", "POST", "/rds/snapshots/restore", {**back, **change}, expect=code)
    step("rdsw restore", "POST", "/rds/snapshots/restore", back, expect=201)
    must("rdsw restored", becomes(wr, "available"))
    got = same("restored instance", f"/rds/instances/{wr}")
    sg_default = [g["id"] for g in (call(base, "GET", f"/vpc/vpcs/{nv}")[1] or {}).get("securityGroups", []) if g["name"] == "default"]
    must("rdsw restored as asked", got.get("secretArn") and got.get("subnetGroup") == named and got.get("instanceClass") == "db.t3.micro" and got.get("publiclyAccessible") is False)
    must("rdsw no group means the vpc's default", len(sg_default) == 1 and got.get("securityGroupIds") == sg_default)
    rds("CreateDBInstanceReadReplica", DBInstanceIdentifier=f"{w}-rr", SourceDBInstanceIdentifier=w)
    must("rdsw replica", becomes(f"{w}-rr", "available"))
    act("stop source", w, "stop", 409)
    act("stop replica", f"{w}-rr", "stop", 409)
    must("rdsw neither stopped", state(w) == "available" and state(f"{w}-rr") == "available")
    step("rdsw replica final snapshot", "DELETE", f"/rds/instances/{w}-rr?finalSnapshot={w}-f", expect=400)
    step("rdsw replica deleted", "DELETE", f"/rds/instances/{w}-rr?skipFinalSnapshot=true", expect=204)
    rds("CreateDBCluster", DBClusterIdentifier=f"{w}-c", Engine="aurora-postgresql", **managed)
    rds("CreateDBInstance", DBInstanceIdentifier=f"{w}-m", DBClusterIdentifier=f"{w}-c", Engine="aurora-postgresql", DBInstanceClass="db.r6g.large")
    must("rdsw member", becomes(f"{w}-m", "available"))
    act("stop member", f"{w}-m", "stop", 409)
    for label, change in (("storage", {"storage": 50}), ("protection", {"deletionProtection": True})):
        step(f"rdsw member {label}", "PATCH", f"/rds/instances/{w}-m", change, expect=400)
    step("rdsw member class", "PATCH", f"/rds/instances/{w}-m", {"instanceClass": "db.r6g.xlarge", "applyNow": True}, expect=204)
    must("rdsw member changed", becomes(f"{w}-m", "available"))
    step("rdsw member snapshot", "POST", "/rds/snapshots", {"databaseId": f"{w}-m", "id": f"{w}-ms"}, expect=400)
    act("reboot member", f"{w}-m", "reboot", 204)
    must("rdsw member rebooted", becomes(f"{w}-m", "available"))
    step("rdsw member final snapshot", "DELETE", f"/rds/instances/{w}-m?finalSnapshot={w}-f", expect=400)
    step("rdsw member deleted", "DELETE", f"/rds/instances/{w}-m?skipFinalSnapshot=true", expect=204)
    for label, q in (("neither", ""), ("both", f"?finalSnapshot={w}-f&skipFinalSnapshot=true"), ("bad name", "?finalSnapshot=a--b"), ("empty name", "?finalSnapshot="), ("not skipped", "?skipFinalSnapshot=false")):
        step(f"rdsw delete {label}", "DELETE", f"/rds/instances/{w}{q}", expect=400)
    step("rdsw delete taken name", "DELETE", f"/rds/instances/{w}?finalSnapshot={w}-s", expect=409)
    must("rdsw still there", state(w) == "available")
    step("rdsw delete with snapshot", "DELETE", f"/rds/instances/{w}?finalSnapshot={w}-F", expect=204)
    must("rdsw deleted", becomes(w, None))
    must("rdsw final snapshot kept", snapped(f"{w}-f"))
    step("rdsw delete restored", "DELETE", f"/rds/instances/{wr}?skipFinalSnapshot=true", expect=204)
    must("rdsw restored deleted", becomes(wr, None))
    for label, method, path, b in (("modify", "PATCH", "", {"instanceClass": "db.t3.micro"}), ("action", "POST", "/actions", {"action": "stop"}), ("delete", "DELETE", "?skipFinalSnapshot=true", None)):
        step(f"rdsw {label} missing", method, f"/rds/instances/{w}{path}", b, expect=404)
        step(f"rdsw {label} bad id", method, f"/rds/instances/1x{path}", b, expect=400)
    for id_ in (f"{w}-s", f"{w}-f"):
        step(f"rdsw delete {'kept' if id_.endswith('s') else 'final'} snapshot", "DELETE", f"/rds/snapshots?id={id_}", expect=204)
        must(f"rdsw {id_[-1]} snapshot gone", not snap(id_))
    for _ in range(40):
        if rds("DescribeDBInstances", DBInstanceIdentifier=f"{w}-m")[0] != 200:
            break
        time.sleep(0.5)
    rds("DeleteDBCluster", DBClusterIdentifier=f"{w}-c", SkipFinalSnapshot="true")
    must("rdsw all gone", until(False))
    rds("DeleteDBParameterGroup", DBParameterGroupName=named)
    rds("DeleteDBSubnetGroup", DBSubnetGroupName=named)
    ec = lambda action, **f: aws("elasticache", "POST", "/", {"Action": action, "Version": "2015-02-02", **f})
    for engine in ("valkey", "redis", "memcached"):
        s, _ = ec("CreateServerlessCache", ServerlessCacheName=named, Engine=engine, **{f"SubnetIds.SubnetId.{i + 1}": v for i, v in enumerate(nsub)}, **{"SecurityGroupIds.SecurityGroupId.1": nsg})
        must(f"net serverless {engine} made", s == 200)
        protects(f"serverless {engine}", "serverless-cache", True)
        for _ in range(40):
            if ec("DeleteServerlessCache", ServerlessCacheName=named)[0] == 200:
                break
            time.sleep(0.5)
        must(f"net serverless {engine} gone", until(False))
    # --- ElastiCache, read only: every kind of cache in the same VPC, seen by both APIs.
    for path in ("/elasticache/caches", "/elasticache/snapshots", "/elasticache/subnet-groups", "/elasticache/parameter-groups", "/elasticache/parameter-groups/default.valkey8", "/elasticache/parameter-groups/default.redis7.cluster.on", "/elasticache/users"):
        step(f"ec list {path[13:]}", "GET", path, exact=path.count("parameter") > 0, expect=200)
    for x in (call(base, "GET", "/elasticache/caches")[1] or {}).get("caches", [])[:5]:
        step(f"ec user cache {x['id']}", "GET", f"/elasticache/{ {'group': 'groups', 'cluster': 'clusters'}.get(x['kind'], x['kind']) }/{x['id']}", exact=True, expect=200)
    s, _ = ec("CreateCacheSubnetGroup", CacheSubnetGroupName=named, CacheSubnetGroupDescription="parity", **{f"SubnetIds.SubnetIdentifier.{i + 1}": v for i, v in enumerate(nsub)})
    must("ec subnet group made", s == 200)
    place = {"CacheNodeType": "cache.t3.micro", "CacheSubnetGroupName": named, "SecurityGroupIds.SecurityGroupId.1": nsg}
    group = lambda suffix, **f: ec("CreateReplicationGroup", ReplicationGroupId=f"{named}-{suffix}", ReplicationGroupDescription="parity", **place, **f)
    s, _ = group("g", Engine="valkey", EngineVersion="8.0", NumCacheClusters="2", AutomaticFailoverEnabled="true", MultiAZEnabled="true", SnapshotRetentionLimit="2", **{"Tags.Tag.1.Key": "b", "Tags.Tag.1.Value": "2", "Tags.Tag.2.Key": "a", "Tags.Tag.2.Value": "1"})
    must("ec group made", s == 200)
    s, _ = group("s", Engine="redis", NumNodeGroups="2", ReplicasPerNodeGroup="1", AutomaticFailoverEnabled="true")
    must("ec sharded group made", s == 200)
    s, _ = group("t", Engine="redis", NumCacheClusters="1", TransitEncryptionEnabled="true", AuthToken=uuid.uuid4().hex)
    must("ec tls group made", s == 200)
    for suffix, engine, nodes in (("c", "redis", "1"), ("m", "memcached", "2")):
        s, _ = ec("CreateCacheCluster", CacheClusterId=f"{named}-{suffix}", Engine=engine, NumCacheNodes=nodes, **place)
        must(f"ec {engine} made", s == 200)
    s, _ = ec("CreateCacheCluster", CacheClusterId=f"{named}-n", Engine="redis", NumCacheNodes="1", CacheNodeType="cache.t3.micro")
    must("ec without a network made", s == 200)
    s, _ = ec("CreateServerlessCache", ServerlessCacheName=f"{named}-v", Engine="valkey", **{f"SubnetIds.SubnetId.{i + 1}": v for i, v in enumerate(nsub)}, **{"SecurityGroupIds.SecurityGroupId.1": nsg})
    must("ec serverless made", s == 200)
    ec("CreateUser", UserId=f"{named}-u", UserName="app", Engine="redis", AccessString="on ~app:* -@all +@read", **{"Passwords.member.1": uuid.uuid4().hex})
    ec("CreateUserGroup", UserGroupId=f"{named}-ug", Engine="redis", **{"UserIds.member.1": "default", "UserIds.member.2": f"{named}-u"})
    ec("CreateCacheParameterGroup", CacheParameterGroupName=named, CacheParameterGroupFamily="valkey8", Description="parity")
    ec("ModifyCacheParameterGroup", CacheParameterGroupName=named, **{"ParameterNameValues.ParameterNameValue.1.ParameterName": "maxmemory-policy", "ParameterNameValues.ParameterNameValue.1.ParameterValue": "allkeys-lru"})
    every = [("group", "g"), ("group", "s"), ("group", "t"), ("cluster", "c"), ("cluster", "m"), ("cluster", "n"), ("serverless", "v")]
    path_of = lambda kind, id_: f"/elasticache/{ {'group': 'groups', 'cluster': 'clusters'}.get(kind, kind) }/{id_}"
    for kind, suffix in every:
        ready = next((True for _ in range(60) if (call(base, "GET", path_of(kind, f"{named}-{suffix}"))[1] or {}).get("status") == "available" or time.sleep(0.5)), False)
        must(f"ec {suffix} available", ready)
    ec("CreateSnapshot", SnapshotName=f"{named}-sg", ReplicationGroupId=f"{named}-g")
    ec("CreateSnapshot", SnapshotName=f"{named}-sc", CacheClusterId=f"{named}-c")
    ec("CreateServerlessCacheSnapshot", ServerlessCacheName=f"{named}-v", ServerlessCacheSnapshotName=f"{named}-sv")
    ec("ModifyReplicationGroup", ReplicationGroupId=f"{named}-t", AuthToken=uuid.uuid4().hex, AuthTokenUpdateStrategy="ROTATE", ApplyImmediately="true")
    time.sleep(5)
    seen_by = {}
    for kind, suffix in every:
        _, got = step(f"ec {suffix}", "GET", path_of(kind, f"{named}-{suffix}"), expect=200)
        steps.append((f"ec {suffix} values", 200, facts_of(got), True, 200))
        seen_by[suffix] = got or {}
    _, got = step("ec node of a group", "GET", path_of("cluster", f"{named}-g-001"), expect=200)
    steps.append(("ec node of a group values", 200, facts_of(got), True, 200))
    must("ec node names its group", (got or {}).get("groupId") == f"{named}-g")
    g = seen_by["g"]
    must("ec group", (g.get("nodeCount"), g.get("shardCount"), g.get("clusterMode"), g.get("vpcId"), g.get("subnetIds"), g.get("securityGroupIds"), g.get("multiAz"), g.get("backupDays")) == (2, 1, False, nv, sorted(nsub), [nsg], True, 2))
    must("ec group roles", [n["role"] for s in g.get("shards", []) for n in s["nodes"]] == ["primary", "replica"])
    must("ec group tags sorted", [x["key"] for x in g.get("tags", [])] == ["a", "b"])
    must("ec group endpoints", g.get("primary", {}).get("served") and g.get("reader") and g.get("configuration") is None)
    must("ec sharded", (seen_by["s"].get("shardCount"), seen_by["s"].get("nodeCount"), seen_by["s"].get("clusterMode")) == (2, 4, True) and seen_by["s"].get("primary") is None and (seen_by["s"].get("configuration") or {}).get("served"))
    must("ec tls and token", seen_by["t"].get("tls") and seen_by["t"].get("auth") == "token")
    must("ec token waits", [p["key"] for p in seen_by["t"].get("pending", [])] == ["AUTH token"])
    must("ec memcached isn't served", seen_by["m"].get("access") is None and (seen_by["m"].get("configuration") or {}).get("served") is False)
    must("ec without groups is open", seen_by["n"].get("access") is True and seen_by["n"].get("vpcId") is None)
    must("ec serverless", seen_by["v"].get("vpcId") == nv and seen_by["v"].get("subnetIds") == sorted(nsub) and seen_by["v"].get("tls"))
    must("ec refused by its group", [seen_by[x].get("access") for x in "gstcv"] == [False] * 5)
    access = lambda: [(call(base, "GET", path_of(k, f"{named}-{x}"))[1] or {}).get("access") for k, x in every if x in "gscv"]
    for label, low, high, proto, want in (("another port", 7000, 7001, "tcp", False), ("udp", 6379, 6379, "udp", False), ("its port", 6379, 6379, "tcp", True), ("a range", 6000, 8000, "tcp", True)):
        rule = {"GroupId": nsg, "IpPermissions.1.IpProtocol": proto, "IpPermissions.1.FromPort": str(low), "IpPermissions.1.ToPort": str(high), "IpPermissions.1.IpRanges.1.CidrIp": "10.71.0.0/16"}
        ec2("AuthorizeSecurityGroupIngress", **rule)
        got = access()
        steps.append((f"ec access {label}", 200, got, True, 200))
        must(f"ec access {label} true", got == [want] * 4)
        ec2("RevokeSecurityGroupIngress", **rule)
    _, got = step("ec caches of the vpc", "GET", f"/elasticache/caches?vpc={nv}", expect=200)
    steps.append(("ec caches of the vpc values", 200, facts_of(got), True, 200))
    must("ec listed", [(c["id"], c["kind"]) for c in (got or {}).get("caches", [])] == sorted((f"{named}-{x}", k) for k, x in every if x != "n"))
    _, got = step("ec snapshots", "GET", "/elasticache/snapshots", expect=200)
    mine = sorted((x for x in (got or {}).get("snapshots", []) if sfx in x["name"]), key=lambda x: x["name"])
    steps.append(("ec snapshots values", 200, facts_of(mine), True, 200))
    must("ec snapshots kinds", [(x["kind"], x["sourceId"]) for x in mine] == [("cluster", f"{named}-c"), ("group", f"{named}-g"), ("serverless", f"{named}-v")])
    _, got = step("ec subnet groups", "GET", "/elasticache/subnet-groups", expect=200)
    steps.append(("ec subnet group values", 200, facts_of([x for x in (got or {}).get("subnetGroups", []) if x["name"] == named]), True, 200))
    _, got = step("ec parameters", "GET", f"/elasticache/parameter-groups/{named}", exact=True, expect=200)
    must("ec parameter set here", [(p["name"], p["value"]) for p in (got or {}).get("parameters", []) if p["source"] == "user"] == [("maxmemory-policy", "allkeys-lru")])
    _, got = step("ec users", "GET", "/elasticache/users", expect=200)
    mine = {"users": [x for x in (got or {}).get("users", []) if sfx in x["id"]], "groups": [x for x in (got or {}).get("groups", []) if sfx in x["id"]]}
    steps.append(("ec users values", 200, facts_of(mine), True, 200))
    must("ec user", [(x["name"], x["authentication"], x["passwordCount"], x["groupIds"]) for x in mine["users"]] == [("app", "password", 1, [f"{named}-ug"])])
    for label, path, code in (("group", "/groups/parity-none", 404), ("cluster", "/clusters/parity-none", 404), ("serverless", "/serverless/parity-none", 404), ("parameters", "/parameter-groups/parity-none", 404), ("bad group", "/groups/1x", 400), ("bad cluster", "/clusters/a_b", 400), ("bad serverless", f"/serverless/{'a' * 51}", 400), ("bad parameters", "/parameter-groups/a_b", 400), ("bad vpc", "/caches?vpc=x", 400), ("empty vpc", "/caches?vpc=", 400)):
        step(f"ec missing {label}", "GET", f"/elasticache{path}", expect=code)
    step("ec other vpc", "GET", "/elasticache/caches?vpc=vpc-0123456789abcdef0", exact=True, expect=200)
    topology = call(base, "GET", f"/vpc/vpcs/{nv}")[1] or {}
    steps.append(("ec in the vpc", 200, facts_of(topology.get("caches")), True, 200))
    must("ec in the vpc, nodes left out", [(c["id"], c["kind"]) for c in topology.get("caches", [])] == sorted((f"{named}-{x}", k) for k, x in every if x != "n"))
    owners = sorted((b["kind"], (b["cache"] or {}).get("kind"), (b["cache"] or {}).get("id")) for b in topology.get("blockers", []))
    steps.append(("ec blockers", 200, facts_of(owners), True, 200))
    must("ec blockers name their cache", owners == sorted([("cache", "group", f"{named}-g")] * 2 + [("cache", "group", f"{named}-s")] * 4 + [("cache", "group", f"{named}-t"), ("cache", "cluster", f"{named}-c")] + [("cache", "cluster", f"{named}-m")] * 2 + [("serverless-cache", "serverless", f"{named}-v")]))
    _, refused = step("ec vpc delete", "POST", f"/vpc/vpcs/{nv}/delete-next", expect=409)
    must("ec vpc delete says why", {b["kind"] for b in (refused or {}).get("error", {}).get("details", {}).get("blockers", [])} == {"cache", "serverless-cache"})
    for action, key, names in (("DeleteReplicationGroup", "ReplicationGroupId", "gst"), ("DeleteCacheCluster", "CacheClusterId", "cmn"), ("DeleteServerlessCache", "ServerlessCacheName", "v")):
        for x in names:
            for _ in range(40):
                if ec(action, **{key: f"{named}-{x}"})[0] in (200, 404):
                    break
                time.sleep(0.5)
    must("ec all gone", until(False))
    ec("DeleteUserGroup", UserGroupId=f"{named}-ug")
    for _ in range(40):
        if ec("DeleteUser", UserId=f"{named}-u")[0] in (200, 404):
            break
        time.sleep(0.5)
    for action, key, x in (("DeleteSnapshot", "SnapshotName", "sg"), ("DeleteSnapshot", "SnapshotName", "sc"), ("DeleteServerlessCacheSnapshot", "ServerlessCacheSnapshotName", "sv")):
        for _ in range(40):
            if ec(action, **{key: f"{named}-{x}"})[0] == 404:
                break
            time.sleep(0.5)
    # A group's automated snapshots outlive it.
    _, text = ec("DescribeSnapshots", SnapshotSource="automated")
    for name in set(re.findall(rf"<SnapshotName>(automatic\.{named}[^<]*)</SnapshotName>", text)):
        ec("DeleteSnapshot", SnapshotName=name)
    must("ec snapshots gone", not [x for x in (call(base, "GET", "/elasticache/snapshots")[1] or {}).get("snapshots", []) if sfx in x["name"]])
    ec("DeleteCacheParameterGroup", CacheParameterGroupName=named)
    for _ in range(40):
        if ec("DeleteCacheSubnetGroup", CacheSubnetGroupName=named)[0] in (200, 404):
            break
        time.sleep(0.5)
    _, text = efs("POST", "/file-systems", {"CreationToken": named})
    fsid = (re.search(r'"FileSystemId":\s*"([^"]+)"', text) or [None, ""])[1]
    for _ in range(40):
        s, text = efs("POST", "/mount-targets", {"FileSystemId": fsid, "SubnetId": nsub[0], "SecurityGroups": [nsg]})
        if s == 200:
            break
        time.sleep(0.5)
    target = (re.search(r'"MountTargetId":\s*"([^"]+)"', text) or [None, ""])[1]
    must("net mount target made", target)
    protects("mount target", "mount-target", True)
    efs("DELETE", f"/mount-targets/{target}")
    must("net mount target gone", until(False))
    for _ in range(40):
        if efs("DELETE", f"/file-systems/{fsid}")[0] in (204, 404):
            break
        time.sleep(0.5)
    _, text = ec2("CreateTransitGateway", Description=named)
    tgw = find(text, "transitGatewayId")
    for _ in range(40):
        s, text = ec2("CreateTransitGatewayVpcAttachment", TransitGatewayId=tgw, VpcId=nv, **{"SubnetIds.1": nsub[0]})
        if s == 200:
            break
        time.sleep(0.5)
    attachment = find(text, "transitGatewayAttachmentId")
    must("net attachment made", attachment)
    protects("attachment", "transit-gateway", False)
    for _ in range(40):
        if ec2("DeleteTransitGatewayVpcAttachment", TransitGatewayAttachmentId=attachment)[0] == 200:
            break
        time.sleep(0.5)
    must("net attachment gone", until(False))
    for _ in range(40):
        if ec2("DeleteTransitGateway", TransitGatewayId=tgw)[0] == 200:
            break
        time.sleep(0.5)
    # With nothing left in it, everything can go again.
    step("net group free", "DELETE", f"/vpc/security-groups/{nsg}", expect=204)
    step("net subnet free", "DELETE", f"/vpc/subnets/{nsub[0]}", expect=204)
    for _ in range(12):
        status, out = call(base, "POST", f"/vpc/vpcs/{nv}/delete-next")
        if status != 200 or (out or {}).get("done"):
            break
    must("net vpc deleted", status == 200 and (out or {}).get("done"))

    # --- EventBridge: what the console says is compared with what the emulator does.
    n = f"parity-{sfx}"
    eb = lambda action, **f: aws("events", "POST", "/", f, f"AWSEvents.{action}")
    sq = lambda action, **f: aws("sqs", "POST", "/", f, f"AmazonSQS.{action}")
    sch = lambda method, path, body=None: aws("scheduler", method, path, body)
    acc = "000000000000"
    qarn = lambda q: f"arn:aws:sqs:us-east-1:{acc}:{q}"
    qurl = lambda q: f"https://127.0.0.1:{os.environ.get('EMULATOR_PORT', '9297')}/{acc}/{q}"

    def clean(value):
        text = re.sub(r'"\d{4}-\d\d-\d\dT[^"]*Z"', '"TIME"', json.dumps(value, sort_keys=True))
        return re.sub(r'"sizeBytes": \d+', '"sizeBytes": 0', text.replace(sfx, "X"))

    def alike(label, method, path, body=None, expect=200):
        _, got = step(f"eb {label}", method, path, body, expect=expect)
        steps.append((f"eb {label} values", 200, clean(got), True, 200))
        return got or {}

    def waiting(q):
        _, text = sq("GetQueueAttributes", QueueUrl=qurl(q), AttributeNames=["ApproximateNumberOfMessages"])
        return int((json.loads(text).get("Attributes") or {}).get("ApproximateNumberOfMessages", 0))

    def arrives(q, wanted):
        for _ in range(12 if wanted else 4):
            if waiting(q):
                return True
            time.sleep(0.25)
        return False

    rule_arn = lambda bus, r: f"arn:aws:events:us-east-1:{acc}:rule/{bus}/{r}"
    role = f"arn:aws:iam::{acc}:role/{n}"
    iam_ = lambda action, **f: aws("iam", "POST", "/", {"Action": action, "Version": "2010-05-08", **f})
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": ["scheduler.amazonaws.com", "events.amazonaws.com"]}, "Action": "sts:AssumeRole"}]}
    must("eb role made", iam_("CreateRole", RoleName=n, AssumeRolePolicyDocument=json.dumps(trust))[0] == 200)
    bus2 = f"{n}.b/2".replace("/", "_")
    must("eb bus made", eb("CreateEventBus", Name=n, Description="parity")[0] == 200)
    must("eb second bus made", eb("CreateEventBus", Name=bus2)[0] == 200)
    for q in ("q", "d"):
        must(f"eb queue {q} made", sq("CreateQueue", QueueName=f"{n}-{q}")[0] == 200)
    secret = "s3cret-in-an-input"
    pattern = json.dumps({"source": ["shop"], "detail": {"total": [{"numeric": [">", 10]}], "name": [{"prefix": "a"}]}})
    eb("PutRule", Name="big", EventBusName=n, EventPattern=pattern, Description="big orders")
    eb("PutRule", Name="off", EventBusName=n, EventPattern=pattern, State="DISABLED")
    eb("PutRule", Name="bare", EventBusName=n, EventPattern=json.dumps({"source": ["other"]}))
    eb("PutRule", Name=f"{n}-cron", ScheduleExpression="cron(0 12 * * ? *)", State="DISABLED")
    s, text = eb("PutTargets", Rule="big", EventBusName=n, Targets=[
        {"Id": "b", "Arn": qarn(f"{n}-q"), "DeadLetterConfig": {"Arn": qarn(f"{n}-d")}, "RetryPolicy": {"MaximumRetryAttempts": 0, "MaximumEventAgeInSeconds": 60}},
        {"Id": "a", "Arn": qarn(f"{n}-q"), "Input": json.dumps({"k": secret})},
        {"Id": "c", "Arn": qarn(f"{n}-q"), "InputTransformer": {"InputPathsMap": {"z": "$.detail.name", "a": "$.source"}, "InputTemplate": f'"{secret} <a> <z>"'}},
        {"Id": "d", "Arn": qarn(f"{n}-gone"), "InputPath": "$.detail"},
        {"Id": "e", "Arn": f"arn:aws:lambda:us-east-1:{acc}:function:x"},
    ])
    must("eb targets put", s == 200 and json.loads(text)["FailedEntryCount"] == 0)
    buses = alike("buses", "GET", "/events/buses")["buses"]
    must("eb buses counted", [(b["name"], b["ruleCount"]) for b in buses if b["name"] in (n, bus2)] == [(n, 3), (bus2, 0)])
    rules = alike("rules", "GET", f"/events/rules?bus={n}")["rules"]
    must("eb rules sorted", [r["name"] for r in rules] == ["bare", "big", "off"])
    must("eb rules targets", [len(r["targets"]) for r in rules] == [0, 5, 0])
    step("eb rules of every bus", "GET", "/events/rules", expect=200)
    _, every = call(base, "GET", "/events/rules")
    must("eb every bus has both kinds", {(r["bus"], r["name"]) for r in every["rules"]} >= {(n, "big"), ("default", f"{n}-cron")})
    big = alike("rule", "GET", f"/events/rules/detail?bus={n}&name=big")
    must("eb target order and inputs", [(t["id"], t["input"]) for t in big["targets"]] == [("a", "constant"), ("b", "event"), ("c", "transformer"), ("d", "path"), ("e", "event")])
    must("eb access without a policy", [t["access"] for t in big["targets"]] == ["refused", "refused", "refused", "missing", "missing"])
    must("eb dead letter", (big["targets"][1]["deadLetterArn"], big["targets"][1]["deadLetterAccess"], big["targets"][1]["retryAttempts"]) == (qarn(f"{n}-d"), "refused", 0))
    for path in (f"/events/rules?bus={n}", "/events/rules", f"/events/rules/detail?bus={n}&name=big"):
        must(f"eb no input in {path.split('?')[0]}", secret not in json.dumps(call(base, "GET", path)[1]))
    must("eb constant input", alike("input", "GET", f"/events/rules/input?bus={n}&name=big&target=a")["input"] == json.dumps({"k": secret}))
    must("eb transformer input", alike("transformer", "GET", f"/events/rules/input?bus={n}&name=big&target=c")["input"] == f'a: $.source\nz: $.detail.name\n"{secret} <a> <z>"')
    must("eb no input", alike("no input", "GET", f"/events/rules/input?bus={n}&name=big&target=b")["input"] is None)
    cron = alike("schedule rule", "GET", f"/events/rules/detail?bus=default&name={n}-cron")
    must("eb schedule rule", (cron.get("schedule"), cron.get("pattern"), cron.get("state")) == ("cron(0 12 * * ? *)", None, "DISABLED"))
    for label, path, code in (("bus", "/events/rules?bus=parity-none", "BUS_NOT_FOUND"), ("rule", f"/events/rules/detail?bus={n}&name=none", "RULE_NOT_FOUND"), ("bus of a rule", "/events/rules/detail?bus=parity-none&name=big", "BUS_NOT_FOUND"), ("target", f"/events/rules/input?bus={n}&name=big&target=zz", "TARGET_NOT_FOUND"), ("rule of an input", f"/events/rules/input?bus={n}&name=none&target=a", "RULE_NOT_FOUND")):
        _, got = step(f"eb missing {label}", "GET", path, expect=404)
        must(f"eb missing {label} code", (got or {}).get("error", {}).get("code") == code)
    for label, path in (("empty bus", "/events/rules?bus="), ("bus", "/events/rules?bus=a%20b"), ("no name", f"/events/rules/detail?bus={n}"), ("no bus", "/events/rules/detail?name=big"), ("slash in a rule", f"/events/rules/detail?bus={n}&name=a/b"), ("long name", f"/events/rules/detail?bus={n}&name={'a' * 65}"), ("no target", f"/events/rules/input?bus={n}&name=big"), ("empty group", "/scheduler/schedules?group="), ("schedule", "/scheduler/schedules/detail?group=default&name=a%20b")):
        step(f"eb bad {label}", "GET", path, expect=400)

    # Matching: the console asks the emulator, then the event is really sent.
    event = lambda source="shop", detail='{"total": 50, "name": "ann"}', bus=n, kind="order": {"bus": bus, "source": source, "detailType": kind, "detail": detail}
    sq("SetQueueAttributes", QueueUrl=qurl(f"{n}-q"), Attributes={"Policy": json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "events.amazonaws.com"}, "Action": "sqs:SendMessage", "Resource": qarn(f"{n}-q"), "Condition": {"ArnEquals": {"aws:SourceArn": rule_arn(n, "big")}}}]})})
    for label, body, hits in (("match", event(), ["big", "off"]), ("too small", event(detail='{"total": 5, "name": "ann"}'), []), ("other name", event(detail='{"total": 50, "name": "bob"}'), []), ("other source", event("other"), ["bare"]), ("big number", event(detail='{"total": 12345678901234567890123, "name": "a"}'), ["big", "off"])):
        got = alike(label, "POST", "/events/match", body)["rules"]
        must(f"eb {label} is right", ([r["name"] for r in got], [r["name"] for r in got if r["matches"]]) == (["bare", "big", "off"], hits))
        before = waiting(f"{n}-q")
        _, sent = step(f"eb send {label}", "POST", "/events/send", body, expect=200)
        must(f"eb send {label} has an ID", (sent or {}).get("eventId"))
        # Three of its targets are the queue. The disabled rule has none.
        wanted = 3 if "big" in hits else 0
        seen = next((c for _ in range(16) if (c := waiting(f"{n}-q")) - before >= 3 or time.sleep(0.25)), waiting(f"{n}-q")) - before
        must(f"eb send {label} arrives as said", seen == wanted)
    for label, body in (("no source", event("")), ("aws source", event("aws.s3")), ("long source", event("a" * 257)), ("no type", event(kind="")), ("long type", event(kind="a" * 129)), ("list detail", event(detail="[]")), ("bad detail", event(detail="{x")), ("empty detail", event(detail="")), ("bad bus", event(bus="a b")), ("nothing", {})):
        step(f"eb send {label}", "POST", "/events/send", body, expect=400)
        step(f"eb match {label}", "POST", "/events/match", body, expect=400)
    for action in ("match", "send"):
        _, got = step(f"eb {action} unknown bus", "POST", f"/events/{action}", event(bus="parity-none"), expect=404)
        must(f"eb {action} unknown bus code", (got or {}).get("error", {}).get("code") == "BUS_NOT_FOUND")
    big = call(base, "GET", f"/events/rules/detail?bus={n}&name=big")[1]
    must("eb access with a policy", [t["access"] for t in big["targets"]] == ["allowed", "allowed", "allowed", "missing", "missing"])

    # Policies: what the console says must be what happens.
    allow = lambda q, **f: {"Effect": "Allow", "Principal": {"Service": "events.amazonaws.com"}, "Action": "sqs:SendMessage", "Resource": qarn(q), **f}
    when = lambda op, key, value: {"Condition": {op: {f"aws:{key}": value}}}
    cases = [
        ("none", None, "refused"), ("service", {}, "allowed"), ("everyone", {"Principal": "*"}, "allowed"), ("aws everyone", {"Principal": {"AWS": "*"}}, "allowed"),
        ("root", {"Principal": {"AWS": f"arn:aws:iam::{acc}:root"}}, "refused"), ("sns", {"Principal": {"Service": "sns.amazonaws.com"}}, "refused"), ("all actions", {"Action": "sqs:*"}, "allowed"),
        ("other action", {"Action": "sqs:ReceiveMessage"}, "refused"), ("other queue", {"Resource": qarn("else")}, "refused"), ("this rule", when("ArnEquals", "SourceArn", "RULE"), "allowed"),
        ("other rule", when("ArnEquals", "SourceArn", rule_arn(n, "else")), "refused"), ("like", when("ArnLike", "SourceArn", "arn:aws:events:*:*:rule/*"), "allowed"), ("account", when("StringEquals", "SourceAccount", acc), "allowed"),
        ("other account", when("StringEquals", "SourceAccount", "111122223333"), "refused"), ("secure", when("Bool", "SecureTransport", "true"), "unknown"), ("not action", {"NotAction": "sqs:ReceiveMessage"}, "unknown"),
    ]
    # A full emulator (20,000 metrics; every run of this script adds hundreds) counts no failure of a new rule.
    _, text = aws("monitoring", "POST", "/", {"Action": "PutMetricData", "Version": "2010-08-01", "Namespace": "parity", "MetricData.member.1.MetricName": n, "MetricData.member.1.Value": "1"})
    full = "metric time series" in text
    if full:
        print("NOTE: this emulator's metrics are full (20,000): failure counts must be null, and aren't checked further. Restart it to check them.")
    for i, (label, extra, wanted) in enumerate(cases):
        q, r = f"{n}-p{i}", f"p{i}"
        sq("CreateQueue", QueueName=q)
        if extra is not None:
            statement = json.loads(json.dumps(allow(q, **extra)).replace("RULE", rule_arn(bus2, r)))
            if "NotAction" in statement:
                del statement["Action"]
            must(f"eb policy {label} set", sq("SetQueueAttributes", QueueUrl=qurl(q), Attributes={"Policy": json.dumps({"Version": "2012-10-17", "Statement": [statement]})})[0] == 200)
        eb("PutRule", Name=r, EventBusName=bus2, EventPattern=json.dumps({"source": [r]}))
        eb("PutTargets", Rule=r, EventBusName=bus2, Targets=[{"Id": "1", "Arn": qarn(q)}])
        got = alike(f"policy {label}", "GET", f"/events/rules/detail?bus={bus2}&name={r}")
        must(f"eb policy {label} says {wanted}", got["targets"][0]["access"] == wanted)
        must(f"eb policy {label} nothing recorded yet", got["failedLastHour"] is None)
        step(f"eb policy {label} send", "POST", "/events/send", event(r, "{}", bus2), expect=200)
        if wanted != "unknown":
            must(f"eb policy {label} is what happens", arrives(q, wanted == "allowed") == (wanted == "allowed"))
        if wanted in ("allowed", "refused"):
            right = None if full else 1 if wanted == "refused" else 0
            for side, api in BASES.items():
                counted = lambda: call(api, "GET", f"/events/rules/detail?bus={bus2}&name={r}")[1]["failedLastHour"]
                must(f"eb policy {label} failures counted by {side}", any(counted() == right or time.sleep(0.25) for _ in range(20)))
    got = alike("match counts failures", "POST", "/events/match", event("p0", "{}", bus2))["rules"]
    must("eb match counts failures", [(r["name"], r["failedLastHour"]) for r in got if r["matches"]] == [("p0", None if full else 1)])
    # A role may be allowed what the policy doesn't say, and a Deny may keep the console out too.
    eb("PutTargets", Rule="p1", EventBusName=bus2, Targets=[{"Id": "1", "Arn": qarn(f"{n}-p1"), "RoleArn": role}])
    must("eb with a role", alike("with a role", "GET", f"/events/rules/detail?bus={bus2}&name=p1")["targets"][0]["access"] == "unknown")
    sq("SetQueueAttributes", QueueUrl=qurl(f"{n}-p2"), Attributes={"Policy": json.dumps({"Version": "2012-10-17", "Statement": [allow(f"{n}-p2"), {"Effect": "Deny", "Principal": "*", "Action": "sqs:GetQueueAttributes", "Resource": qarn(f"{n}-p2")}]})})
    must("eb unreadable policy", alike("unreadable policy", "GET", f"/events/rules/detail?bus={bus2}&name=p2")["targets"][0]["access"] == "unknown")

    # Every page: more rules than a page holds.
    for i in range(105):
        eb("PutRule", Name=f"many-{i:03}", EventBusName=n, EventPattern=json.dumps({"source": ["many"]}), State="DISABLED")
    got = call(base, "GET", f"/events/rules?bus={n}")[1]["rules"]
    must("eb every page of rules", len(got) == 108)
    must("eb every page is matched", sum(r["matches"] for r in call(base, "POST", "/events/match", event("many"))[1]["rules"]) == 105)
    must("eb every page is counted", next(b["ruleCount"] for b in call(base, "GET", "/events/buses")[1]["buses"] if b["name"] == n) == 108)

    # Archives make a rule of their own, which isn't the user's.
    must("eb archive made", eb("CreateArchive", ArchiveName=n, EventSourceArn=f"arn:aws:events:us-east-1:{acc}:event-bus/{bus2}", EventPattern=json.dumps({"source": ["p0"]}), RetentionDays=3)[0] == 200)
    _, got = step("eb archives", "GET", "/events/archives", expect=200)
    mine = [a for a in got["archives"] if a["name"] == n]
    steps.append(("eb archive values", 200, clean(mine), True, 200))
    must("eb archive", [(a["bus"], a["retentionDays"], a["pattern"]) for a in mine] == [(bus2, 3, json.dumps({"source": ["p0"]}))])
    managed = [r for r in call(base, "GET", f"/events/rules?bus={bus2}")[1]["rules"] if r["managedBy"]]
    must("eb archive's rule is managed", len(managed) == 1)
    must("eb archive's rule isn't matched", managed[0]["name"] not in [r["name"] for r in call(base, "POST", "/events/match", event("p0", "{}", bus2))[1]["rules"]])

    # Scheduler.
    sch("POST", f"/schedule-groups/{n}", {"ClientToken": uuid.uuid4().hex})
    target = {"Arn": qarn(f"{n}-q"), "RoleArn": role, "Input": secret, "RetryPolicy": {"MaximumRetryAttempts": 2, "MaximumEventAgeInSeconds": 120}, "DeadLetterConfig": {"Arn": qarn(f"{n}-d")}}
    made = sch("POST", "/schedules/zoned", {"GroupName": n, "ScheduleExpression": "cron(0 9 ? * MON-FRI *)", "ScheduleExpressionTimezone": "Asia/Ho_Chi_Minh", "FlexibleTimeWindow": {"Mode": "FLEXIBLE", "MaximumWindowInMinutes": 15}, "Target": target, "Description": "every morning", "State": "DISABLED", "ClientToken": uuid.uuid4().hex})
    must("eb schedule made", made[0] == 200)
    sch("POST", "/schedules/plain", {"GroupName": n, "ScheduleExpression": "rate(5 hours)", "FlexibleTimeWindow": {"Mode": "OFF"}, "Target": {"Arn": qarn(f"{n}-q"), "RoleArn": role}, "ActionAfterCompletion": "DELETE", "ClientToken": uuid.uuid4().hex})
    rows = alike("schedules", "GET", f"/scheduler/schedules?group={n}")["schedules"]
    must("eb schedules", [(x["name"], x["expression"], x["timezone"], x["state"]) for x in rows] == [("plain", "rate(5 hours)", "UTC", "ENABLED"), ("zoned", "cron(0 9 ? * MON-FRI *)", "Asia/Ho_Chi_Minh", "DISABLED")])
    step("eb schedules of every group", "GET", "/scheduler/schedules", expect=200)
    z = alike("schedule", "GET", f"/scheduler/schedules/detail?group={n}&name=zoned")
    must("eb schedule details", (z["flexibleMinutes"], z["hasInput"], z["retryAttempts"], z["deadLetterArn"], z["afterCompletion"]) == (15, True, 2, qarn(f"{n}-d"), "NONE"))
    p = alike("plain schedule", "GET", f"/scheduler/schedules/detail?group={n}&name=plain")
    must("eb plain schedule", (p["flexibleMinutes"], p["hasInput"], p["afterCompletion"]) == (None, False, "DELETE"))
    for path in (f"/scheduler/schedules?group={n}", f"/scheduler/schedules/detail?group={n}&name=zoned"):
        must(f"eb no input in {path.split('?')[0]}", secret not in json.dumps(call(base, "GET", path)[1]))
    must("eb schedule input", alike("schedule input", "GET", f"/scheduler/schedules/input?group={n}&name=zoned")["input"] == secret)
    for label, path, code in (("schedule", f"/scheduler/schedules/detail?group={n}&name=none", "SCHEDULE_NOT_FOUND"), ("group of a schedule", "/scheduler/schedules/detail?group=parity-none&name=zoned", "SCHEDULE_NOT_FOUND"), ("group", "/scheduler/schedules?group=parity-none", "SCHEDULE_GROUP_NOT_FOUND")):
        _, got = step(f"eb missing {label}", "GET", path, expect=404)
        must(f"eb missing {label} code", (got or {}).get("error", {}).get("code") == code)
    for i in range(103):
        sch("POST", f"/schedules/many-{i:03}", {"GroupName": n, "ScheduleExpression": "rate(9 hours)", "State": "DISABLED", "FlexibleTimeWindow": {"Mode": "OFF"}, "Target": {"Arn": qarn(f"{n}-q"), "RoleArn": role}, "ClientToken": uuid.uuid4().hex})
    must("eb every page of schedules", len(call(base, "GET", f"/scheduler/schedules?group={n}")[1]["schedules"]) == 105)

    sch("DELETE", f"/schedule-groups/{n}")
    eb("DeleteArchive", ArchiveName=n)
    for bus in (n, bus2):
        for _ in range(3):
            _, text = eb("ListRules", EventBusName=bus)
            for r in json.loads(text).get("Rules", []):
                _, t = eb("ListTargetsByRule", Rule=r["Name"], EventBusName=bus)
                if ids := [x["Id"] for x in json.loads(t).get("Targets", [])]:
                    eb("RemoveTargets", Rule=r["Name"], EventBusName=bus, Ids=ids, Force=True)
                eb("DeleteRule", Name=r["Name"], EventBusName=bus, Force=True)
        must(f"eb bus {'2' if bus == bus2 else '1'} gone", eb("DeleteEventBus", Name=bus)[0] == 200 and eb("DescribeEventBus", Name=bus)[0] == 400)
    eb("DeleteRule", Name=f"{n}-cron")
    for q in [f"{n}-q", f"{n}-d"] + [f"{n}-p{i}" for i in range(len(cases))]:
        sq("DeleteQueue", QueueUrl=qurl(q))
    iam_("DeleteRole", RoleName=n)

    # --- Resources by tag: one tag across services. IAM isn't in the emulator's tagging API: both APIs read it
    # from IAM itself, so the role being found is the check.
    tk, tagged = "parity-tag", f"{n}-tagged"
    ssm_ = lambda action, **f: aws("ssm", "POST", "/", f, f"AmazonSSM.{action}")
    must("tags queue made", sq("CreateQueue", QueueName=tagged, tags={tk: sfx, "Name": f"{n}-q"})[0] == 200)
    must("tags role made", iam_("CreateRole", RoleName=tagged, AssumeRolePolicyDocument=json.dumps(trust), **{"Tags.member.1.Key": tk, "Tags.member.1.Value": sfx})[0] == 200)
    must("tags parameter made", ssm_("PutParameter", Name=f"/{tagged}/p", Value="v", Type="String", Tags=[{"Key": tk, "Value": sfx}])[0] == 200)

    def same(label, path, expect=200):
        _, got = step(f"tags {label}", "GET", path, expect=expect)
        steps.append((f"tags {label} values", 200, clean(got), True, 200))
        return got or {}

    found = (same("by key and value", f"/tags/resources?key={tk}&value={sfx}").get("resources") or [])
    must("tags finds all three", sorted(r["type"] for r in found) == ["parameter", "queue", "role"])
    must("tags role from iam", any(r["service"] == "iam" and r["name"] == tagged for r in found))
    must("tags name tag is the name", any(r["type"] == "queue" and r["name"] == f"{n}-q" for r in found))
    must("tags parameter path", any(r["type"] == "parameter" and r["id"] == f"/{tagged}/p" for r in found))
    same("by key", f"/tags/resources?key={tk}")
    same("unknown value", f"/tags/resources?key={tk}&value=nope-{sfx}")
    _, listing = step("tags list", "GET", "/tags")
    must("tags list counts", any(t["key"] == tk and {"value": sfx, "count": 3} in t["values"] for t in (listing or {}).get("tags", [])))
    must("tags list hides aws keys", not any(t["key"].startswith("aws:") for t in (listing or {}).get("tags", [])))
    step("tags no key", "GET", "/tags/resources", exact=True, expect=400)
    step("tags key too long", "GET", f"/tags/resources?key={'k' * 129}", exact=True, expect=400)
    step("tags value too long", "GET", f"/tags/resources?key={tk}&value={'v' * 257}", exact=True, expect=400)
    # What the emulator holds, compared exactly: tf-demo, when it was applied with its tags.
    _, held = step("tags held", "GET", "/tags/resources?key=Project&value=tf-demo")
    steps.append(("tags held values", 200, held, True, 200))

    # The diagram: an event bus, a rule on it and the rule's target (the queue), all with the tag.
    tbus, trule = f"{n}-tbus", f"{n}-trule"
    must("diagram bus made", eb("CreateEventBus", Name=tbus, Tags=[{"Key": tk, "Value": sfx}])[0] == 200)
    must("diagram rule made", eb("PutRule", Name=trule, EventBusName=tbus, EventPattern=json.dumps({"source": ["parity"]}), Tags=[{"Key": tk, "Value": sfx}])[0] == 200)
    must("diagram target set", eb("PutTargets", Rule=trule, EventBusName=tbus, Targets=[{"Id": "q", "Arn": qarn(tagged)}])[0] == 200)
    _, dg = step("tags diagram", "GET", f"/tags/diagram?key={tk}&value={sfx}")
    steps.append(("tags diagram values", 200, clean(dg), True, 200))
    dg = dg or {}
    arn_of = {r["type"]: r["arn"] for r in dg.get("nodes", [])}
    must("diagram nodes", sorted(arn_of) == ["event-bus", "parameter", "queue", "role", "rule"])
    must("diagram bus to rule", {"from": arn_of.get("event-bus"), "to": arn_of.get("rule"), "kind": "rule", "label": ""} in dg.get("links", []))
    must("diagram rule to queue", {"from": arn_of.get("rule"), "to": arn_of.get("queue"), "kind": "target", "label": ""} in dg.get("links", []))
    must("diagram outside a vpc", all(r["subnetIds"] == [] and r["zone"] is None and r["public"] is None for r in dg.get("nodes", [])))
    same("diagram unknown value", f"/tags/diagram?key={tk}&value=nope-{sfx}")
    step("tags diagram no key", "GET", "/tags/diagram", exact=True, expect=400)
    step("tags diagram key too long", "GET", f"/tags/diagram?key={'k' * 129}", exact=True, expect=400)
    # tf-demo has every kind of link: listener, target, trigger, rule, security group rules.
    _, held = step("tags diagram held", "GET", "/tags/diagram?key=Project&value=tf-demo")
    steps.append(("tags diagram held values", 200, held, True, 200))

    # The cost: a secret (a monthly charge), a provisioned table (capacity hours), a FIFO queue (per use),
    # with the queue, bus, rule, role and parameter above. Prices only when the APIs find AWS credentials.
    sm = lambda action, **f: aws("secretsmanager", "POST", "/", f, f"secretsmanager.{action}")
    ddb = lambda action, **f: aws("dynamodb", "POST", "/", f, f"DynamoDB_20120810.{action}")
    tsecret, ttable, tfifo = f"{n}-tsecret", f"{n}_ttable", f"{n}-tfifo.fifo"
    must("cost secret made", sm("CreateSecret", Name=tsecret, SecretString="x", ClientRequestToken=uuid.uuid4().hex, Tags=[{"Key": tk, "Value": sfx}])[0] == 200)
    capacity = {"ReadCapacityUnits": 5, "WriteCapacityUnits": 5}
    must("cost table made", ddb("CreateTable", TableName=ttable, AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}], KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}], ProvisionedThroughput=capacity, Tags=[{"Key": tk, "Value": sfx}])[0] == 200)
    must("cost fifo made", sq("CreateQueue", QueueName=tfifo, Attributes={"FifoQueue": "true"}, tags={tk: sfx})[0] == 200)
    # A new table joins the tagging API a few seconds after CreateTable (measured): wait for all eight, so both APIs see them.
    for _ in range(40):
        if len(call(base, "GET", f"/tags/resources?key={tk}&value={sfx}")[1].get("resources", [])) == 8:
            break
        time.sleep(0.5)
    _, cost = step("tags cost", "GET", f"/tags/cost?key={tk}&value={sfx}")
    # A secret's ARN ends with six random characters.
    steps.append(("tags cost values", 200, re.sub(r"-tsecret-\w{6}", "-tsecret-RANDOM", clean(cost)), True, 200))
    cost = cost or {}
    items = cost.get("items", [])
    kind = lambda i: f"{i['service']}:{i['type']}"
    charges = sorted((kind(i), i["charge"]) for i in items)
    must("cost charges", charges == [("dynamodb:table", "fixed"), ("events:event-bus", "use"), ("events:rule", "free"), ("iam:role", "free"), ("secretsmanager:secret", "fixed"), ("sqs:queue", "use"), ("sqs:queue", "use"), ("ssm:parameter", "free")])
    table = next((i for i in items if kind(i) == "dynamodb:table"), {})
    must("cost table lines", [(l["label"], l["quantity"], l["unit"]) for l in table.get("lines", [])] == [("Storage", "0", "GB-months"), ("5 read capacity units", "3650", "RCU-hours"), ("5 write capacity units", "3650", "WCU-hours")])
    secret = next((i for i in items if kind(i) == "secretsmanager:secret"), {})
    must("cost secret line", [(l["label"], l["quantity"], l["unit"]) for l in secret.get("lines", [])] == [("Secret", "1", "secret-months")])
    rates = {i["name"]: [r["label"] for r in i["perUse"]] for i in items if i["charge"] == "use"}
    must("cost per use", rates.get(tfifo) == ["Requests"] and rates.get(tbus) == ["Custom events"])
    if cost.get("source") in ("aws", "saved"):
        # With credentials, AWS's Price List API; without, the saved public prices (make prices).
        price = {i["name"]: i["perUse"][0]["unitPrice"] for i in items if kind(i) == "sqs:queue"}
        must("cost aws prices", (secret.get("monthly"), price.get(tfifo), cost.get("total")) == ("0.40", "0.0000005", "0.40"))
        must("cost price source", (cost.get("source") == "aws" and cost.get("savedOn") is None) or bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", cost.get("savedOn") or "")))
    else:
        must("cost without prices", cost.get("total") is None and (cost.get("problem") or {}).get("code") in ("NO_PRICES", "ACCESS_DENIED", "PRICE_LIST_FAILED") and all(l["unitPrice"] is None for i in items for l in i["lines"]))
    same("cost unknown value", f"/tags/cost?key={tk}&value=nope-{sfx}")
    step("tags cost no key", "GET", "/tags/cost", exact=True, expect=400)
    step("tags cost value too long", "GET", f"/tags/cost?key={tk}&value={'v' * 257}", exact=True, expect=400)
    _, held = step("tags cost held", "GET", "/tags/cost?key=Project&value=tf-demo")
    steps.append(("tags cost held values", 200, held, True, 200))
    # The design (epic 17): the diagram with what each resource is, for "Open as a design".
    _, tdesign = step("tags design", "GET", f"/tags/design?key={tk}&value={sfx}")
    steps.append(("tags design values", 200, re.sub(r"-tsecret-\w{6}", "-tsecret-RANDOM", clean(tdesign)), True, 200))
    tdesign = tdesign or {}
    fact_of = {f"{x['type']}:{x['id'].split('/')[-1] if x['type'] in ('rule', 'secret') else x['id']}": x.get("fact") for x in tdesign.get("nodes", [])}
    must("design table fact", fact_of.get(f"table:{ttable}") == {"kind": "table", "partitionKey": "pk", "sortKey": None, "onDemand": False, "read": 5, "write": 5})
    must("design fifo fact", (fact_of.get(f"queue:{tfifo}") or {}).get("fifo") is True and (fact_of.get(f"queue:{tagged}") or {}).get("fifo") is False)
    must("design secret fact", [f for k, f in fact_of.items() if k.startswith("secret:")] == [{"kind": "secret", "name": tsecret}])
    must("design rule fact", json.loads((fact_of.get(f"rule:{trule}") or {}).get("pattern") or "{}") == {"source": ["parity"]})
    must("design parameter fact", fact_of.get(f"parameter:/{tagged}/p") == {"kind": "parameter", "path": f"/{tagged}/p", "type": "String", "value": "v"})
    must("design role fact", fact_of.get(f"role:{tagged}") == {"kind": "role", "statements": []})
    must("design bus has no fact", fact_of.get(f"event-bus:{tbus}") is None)
    must("design region", tdesign.get("region") == "us-east-1")
    same("design unknown value", f"/tags/design?key={tk}&value=nope-{sfx}")
    step("tags design no key", "GET", "/tags/design", exact=True, expect=400)
    step("tags design key too long", "GET", f"/tags/design?key={'k' * 129}", exact=True, expect=400)
    # tf-demo has an instance, a balancer, a database, a cache, a function, a role with statements.
    _, held = step("tags design held", "GET", "/tags/design?key=Project&value=tf-demo")
    steps.append(("tags design held values", 200, held, True, 200))
    # Epic 18 M4: the Tier B kinds (Auto Scaling group, SNS topic, NAT gateway, CloudFront, Route 53, HTTP API),
    # on two stacks held like tf-demo: Project=edge (all six) and Project=dual (failover aliases, a FIFO topic).
    # Compared exactly; the checks of what they hold run only when the stack is applied (asked of the Next.js API,
    # so both runs have the same steps).
    for stack in ("edge", "dual"):
        q = f"key=Project&value={stack}"
        held = {}
        for what in ("resources", "diagram", "design", "cost"):
            _, held[what] = step(f"tags {stack} {what}", "GET", f"/tags/{what}?{q}", expect=200)
            steps.append((f"tags {stack} {what} values", 200, held[what], True, 200))
        if not (call(BASES["next"], "GET", f"/tags/resources?{q}")[1] or {}).get("resources"):
            continue
        res = held["resources"].get("resources", []) if isinstance(held["resources"], dict) else []
        kinds = {f"{r['service']}:{r['type']}" for r in res}
        must(f"tags {stack} found by service", {"autoscaling:auto-scaling-group", "route53:hostedzone", "sns:topic", "ec2:natgateway"} <= kinds
             and (stack != "edge" or {"cloudfront:distribution", "apigateway:api"} <= kinds))
        group = next((r for r in res if r["type"] == "auto-scaling-group"), {})
        must(f"tags {stack} group by name", group.get("id") == group.get("name") == f"{stack}-{'web' if stack == 'edge' else 'fleet'}")
        dg = held["diagram"] if isinstance(held["diagram"], dict) else {}
        link_kinds = {l["kind"] for l in dg.get("links", [])}
        must(f"tags {stack} link kinds", {"member", "alias", "subscription", "target"} <= link_kinds and (stack != "edge" or {"origin", "integration"} <= link_kinds))
        node = {n["arn"]: n for n in dg.get("nodes", [])}
        must(f"tags {stack} target group to group", any(l["kind"] == "target" and node.get(l["to"], {}).get("type") == "auto-scaling-group" for l in dg.get("links", [])))
        must(f"tags {stack} group placed", len(node.get(group.get("arn"), {}).get("subnetIds", [])) == 2)
        must(f"tags {stack} nat placed", all(len(n["subnetIds"]) == 1 for n in dg.get("nodes", []) if n["type"] == "natgateway"))
        alias = sorted(l["label"] for l in dg.get("links", []) if l["kind"] == "alias")
        must(f"tags {stack} alias labels", alias == ([""] if stack == "edge" else ["primary", "secondary"]))
        if stack == "edge":
            origins = sorted((l["label"], node.get(l["to"], {}).get("type")) for l in dg.get("links", []) if l["kind"] == "origin")
            must("tags edge origins", origins == [("/edge-lb/*", "loadbalancer"), ("default", "bucket")])
            routes = sorted(l["label"] for l in dg.get("links", []) if l["kind"] == "integration")
            must("tags edge integrations", routes == ["$default", "ANY /edge-status", "ANY /edge-status/{proxy+}"])
        design = held["design"] if isinstance(held["design"], dict) else {}
        facts = [n.get("fact") or {} for n in design.get("nodes", [])]
        by_kind = lambda k: [f for f in facts if f.get("kind") == k]
        must(f"design {stack} group fact", [sorted(f) for f in by_kind("group")] == [["cpuTarget", "desired", "instanceType", "kind", "max", "min", "role", "volumeGb", "volumeType"]])
        must(f"design {stack} instances in the group", any(f.get("group") == group.get("name") for f in by_kind("instance")))
        must(f"design {stack} topic fact", by_kind("topic") == [{"kind": "topic", "fifo": stack == "dual"}])
        must(f"design {stack} nat fact", by_kind("nat") and all(f == {"kind": "nat"} for f in by_kind("nat")))
        dns = by_kind("dns")
        must(f"design {stack} dns fact", len(dns) == 1 and dns[0]["domain"] == f"{stack}.example" and all(set(r) == {"name", "failover", "weight"} for r in dns[0]["records"]))
        if stack == "edge":
            must("design edge cdn fact", [sorted(f) for f in by_kind("cdn")] == [["domainName", "kind", "priceClass"]])
            must("design edge api fact", [(f["throttleRate"], f["throttleBurst"]) for f in by_kind("api")] == [(200, 100)])
        cost = held["cost"] if isinstance(held["cost"], dict) else {}
        charge = {f"{i['service']}:{i['type']}": i["charge"] for i in cost.get("items", [])}
        must(f"cost {stack} charges", charge.get("autoscaling:auto-scaling-group") == "free" and charge.get("ec2:launch-template") == "free"
             and charge.get("route53:hostedzone") == "use" and charge.get("sns:topic") == ("unpriced" if stack == "dual" else "use")
             and (stack != "edge" or (charge.get("cloudfront:distribution") == "unpriced" and charge.get("apigateway:api") == "use")))
    # Epic 18 M5: EFS, Kinesis and KMS, on two stacks held like tf-demo: Project=vault (a file system mounted by a group
    # and an instance, everything encrypted with one key) and Project=clicks (two streams, one encrypted, both trigger a
    # function). Compared exactly; the checks run only when the stack is applied (asked of the Next.js API).
    for stack in ("vault", "clicks"):
        q = f"key=Project&value={stack}"
        held = {}
        for what in ("resources", "diagram", "design", "cost"):
            _, held[what] = step(f"tags {stack} {what}", "GET", f"/tags/{what}?{q}", expect=200)
            steps.append((f"tags {stack} {what} values", 200, held[what], True, 200))
        if not (call(BASES["next"], "GET", f"/tags/resources?{q}")[1] or {}).get("resources"):
            continue
        res = held["resources"].get("resources", []) if isinstance(held["resources"], dict) else []
        kinds = {f"{r['service']}:{r['type']}" for r in res}
        new = {"vault": {"elasticfilesystem:file-system", "kms:key"}, "clicks": {"kinesis:stream", "kms:key"}}[stack]
        must(f"tags {stack} found by service", new <= kinds)
        files = [r for r in res if r["type"] == "file-system"]
        must(f"tags {stack} file system in its vpc", all(r["id"].startswith("fs-") and (r["vpcId"] or "").startswith("vpc-") for r in files) and len(files) == (stack == "vault"))
        streams = sorted(r["id"] for r in res if r["type"] == "stream")
        must(f"tags {stack} streams by name", streams == ([] if stack == "vault" else ["clicks-clicks", "clicks-events"]))
        dg = held["diagram"] if isinstance(held["diagram"], dict) else {}
        node = {n["arn"]: n for n in dg.get("nodes", [])}
        ends = lambda kind: sorted((node.get(l["from"], {}).get("type"), node.get(l["to"], {}).get("type"), l["label"]) for l in dg.get("links", []) if l["kind"] == kind)
        if stack == "vault":
            must("tags vault encryption", sorted({e[0] for e in ends("encryption")}) == ["bucket", "db", "file-system", "queue", "secret", "table"]
                 and all(e[1] == "key" and e[2] == "" for e in ends("encryption")))
            mounts = [e for e in ends("network") if e[1] == "file-system"]
            must("tags vault mounts", {e[0] for e in mounts} == {"auto-scaling-group", "instance"} and all(e[2] == "TCP 2049" for e in mounts))
            must("tags vault file system placed", all(len(n["subnetIds"]) == 2 for n in dg.get("nodes", []) if n["type"] == "file-system"))
        else:
            must("tags clicks encryption", ends("encryption") == [("stream", "key", "")])
            must("tags clicks triggers", ends("trigger") == [("stream", "function", ""), ("stream", "function", "")])
        design = held["design"] if isinstance(held["design"], dict) else {}
        facts = [n.get("fact") or {} for n in design.get("nodes", [])]
        by_kind = lambda k: [f for f in facts if f.get("kind") == k]
        if stack == "vault":
            must("design vault efs fact", by_kind("efs") == [{"kind": "efs", "throughput": "elastic", "lifecycleDays": 30}])
            must("design vault key fact", by_kind("key") == [{"kind": "key", "rotation": True}])
        else:
            must("design clicks stream facts", sorted((f["mode"], f["retentionHours"]) for f in by_kind("stream")) == [("on-demand", 48), ("provisioned", 200)]
                 and [f["shards"] for f in by_kind("stream") if f["mode"] == "provisioned"] == [2])
            must("design clicks key fact", by_kind("key") == [{"kind": "key", "rotation": False}])
            stream_arns = {r["arn"] for r in res if r["type"] == "stream"}
            puts = [s for f in by_kind("role") for s in f.get("statements", []) if "kinesis:PutRecord" in s["actions"] and set(s["resources"]) & stream_arns]
            must("design clicks puts", len(puts) >= 3)
        cost = held["cost"] if isinstance(held["cost"], dict) else {}
        items = cost.get("items", [])
        charge = {f"{i['service']}:{i['type']}": i["charge"] for i in items}
        must(f"cost {stack} key charge", charge.get("kms:key") == "fixed")
        if stack == "vault":
            must("cost vault efs charge", charge.get("elasticfilesystem:file-system") == "use")
            must("cost vault key note", any((i["note"] or "").startswith("Rotation:") for i in items if i["type"] == "key"))
        else:
            must("cost clicks streams", sorted((i["id"], i["charge"], len(i["lines"])) for i in items if i["type"] == "stream") == [("clicks-clicks", "fixed", 2), ("clicks-events", "fixed", 1)])
            must("cost clicks key note", all(i["note"] is None for i in items if i["type"] == "key"))
    # --- POST /cost/estimate: resources a design describes, priced before they exist (epic 17).
    def est(i, name, service, type_, fact=None):
        return {"id": i, "name": name, "service": service, "type": type_, "fact": fact}
    design = {"region": "us-east-1", "items": [
        est("vpc", "shop-vpc", "ec2", "vpc"),
        est("lb", "shop-web", "elasticloadbalancing", "loadbalancer", {"kind": "balancer", "balancerType": "application", "publicZones": 2}),
        est("web", "shop-web-1", "ec2", "instance", {"kind": "instance", "instanceType": "t3.micro", "platform": "Linux", "tenancy": "Shared", "running": True, "publicIp": True}),
        est("vol", "shop-web-1", "ec2", "volume", {"kind": "volume", "sizeGb": 8, "volumeType": "gp3"}),
        est("db", "shop-db", "rds", "db", {"kind": "database", "instanceClass": "db.t3.micro", "engine": "postgres", "multiAz": False, "storageGb": 20, "storageType": "gp2"}),
        est("cache", "shop-cache", "elasticache", "replicationgroup", {"kind": "cache", "nodeType": "cache.t3.micro", "engine": "valkey", "nodes": 2}),
        est("bucket", "shop-assets", "s3", "bucket", {"kind": "bucket", "bytes": 0}),
        est("table", "shop-orders", "dynamodb", "table", {"kind": "table", "bytes": 0, "onDemand": True, "read": 5, "write": 5}),
        est("queue", "shop-jobs", "sqs", "queue", {"kind": "queue", "fifo": False}),
        est("fn", "shop-worker", "lambda", "function", {"kind": "function", "arm": False, "memoryMb": 128}),
        est("role", "shop-worker-role", "iam", "role"),
        est("odd", "x", "ec2", "something"),
    ]}
    _, estimate = step("cost estimate", "POST", "/cost/estimate", design, exact=True, expect=200)
    estimate = estimate or {}
    by = {i["id"]: i for i in estimate.get("items", [])}
    must("estimate charges", [(i["id"], i["charge"]) for i in estimate.get("items", [])] == [
        ("vpc", "free"), ("lb", "fixed"), ("web", "fixed"), ("vol", "fixed"), ("db", "fixed"), ("cache", "fixed"), ("bucket", "fixed"),
        ("table", "fixed"), ("queue", "use"), ("fn", "use"), ("role", "free"), ("odd", "unpriced")])
    must("estimate lines", [(l["label"], l["quantity"]) for l in by.get("web", {}).get("lines", [])] == [("t3.micro, Linux", "730"), ("Public IPv4 address", "730")]
        and [(l["label"], l["quantity"]) for l in by.get("cache", {}).get("lines", [])] == [("2 × cache.t3.micro, Valkey", "1460")])
    if estimate.get("source") in ("aws", "saved"):
        # The same as tf-demo applied (epic 16): $70.91, from the Price List API or the saved prices.
        must("estimate tf-demo total", estimate.get("total") == "70.91" and by.get("db", {}).get("monthly") == "15.44")
    else:
        must("estimate without prices", estimate.get("total") is None and (estimate.get("problem") or {}).get("code") in ("NO_PRICES", "ACCESS_DENIED", "PRICE_LIST_FAILED"))
    # A region with no saved file (make prices saves the designer's 14): AWS's API with credentials, else NO_PRICES.
    _, unsaved = step("cost estimate unsaved region", "POST", "/cost/estimate", {"region": "af-south-1", "items": [est("web", "w", "ec2", "instance", design["items"][2]["fact"])]}, exact=True, expect=200)
    unsaved = unsaved or {}
    must("estimate unsaved region", unsaved.get("source") == "aws" or ((unsaved.get("problem") or {}).get("code") in ("NO_PRICES", "ACCESS_DENIED", "PRICE_LIST_FAILED") and unsaved.get("source") is None and unsaved.get("savedOn") is None))
    step("cost estimate free only", "POST", "/cost/estimate", {"region": "eu-west-1", "items": [est("a", "v", "ec2", "vpc")]}, exact=True, expect=200)
    step("cost estimate whole float", "POST", "/cost/estimate", {"region": "us-east-1", "items": [est("a", "a", "ec2", "volume", {"kind": "volume", "sizeGb": 8.0, "volumeType": "gp3"})]}, exact=True, expect=200)
    one = lambda fact: {"region": "us-east-1", "items": [est("a", "a", "ec2", "volume", fact)]}
    for label, body in (("no body", None), ("array", []), ("no region", {"items": design["items"]}), ("bad region", {"region": "US", "items": []}),
                        ("empty", {"region": "us-east-1", "items": []}), ("too many", {"region": "us-east-1", "items": [est(f"i{k}", "a", "ec2", "vpc") for k in range(101)]}),
                        ("dup id", {"region": "us-east-1", "items": [est("a", "a", "ec2", "vpc"), est("a", "b", "ec2", "vpc")]}),
                        ("bad service", {"region": "us-east-1", "items": [est("a", "a", "EC2", "vpc")]}), ("bad kind", one({"kind": "zzz"})),
                        ("float", one({"kind": "volume", "sizeGb": 8.5, "volumeType": "gp3"})), ("bad text", one({"kind": "volume", "sizeGb": 8, "volumeType": "gp3;"})),
                        ("bool", one({"kind": "queue", "fifo": "yes"})), ("fact not object", one(3)), ("long name", {"region": "us-east-1", "items": [est("a", "n" * 257, "ec2", "vpc")]})):
        step(f"cost estimate {label}", "POST", "/cost/estimate", body, exact=True, expect=400)
    # Epic 18 M4: the Tier B kinds. A group and its launch template are free (its instances are priced one by one).
    tier_b = {"region": "us-east-1", "items": [
        est("asg", "shop-web", "autoscaling", "auto-scaling-group"),
        est("lt", "shop-web", "ec2", "launch-template"),
        est("topic", "shop-events", "sns", "topic", {"kind": "topic", "fifo": False}),
        est("fifo", "shop-orders.fifo", "sns", "topic", {"kind": "topic", "fifo": True}),
        est("nat", "shop-nat", "ec2", "natgateway", {"kind": "nat"}),
        est("cdn", "shop-cdn", "cloudfront", "distribution", {"kind": "cdn", "priceClass": "PriceClass_100"}),
        est("dns", "shop.example", "route53", "hostedzone", {"kind": "dns"}),
        est("api", "shop-api", "apigateway", "api", {"kind": "api"}),
    ]}
    _, tb = step("cost estimate tier b", "POST", "/cost/estimate", tier_b, exact=True, expect=200)
    tb = tb or {}
    tby = {i["id"]: i for i in tb.get("items", [])}
    must("estimate tier b charges", [(i["id"], i["charge"]) for i in tb.get("items", [])] == [
        ("asg", "free"), ("lt", "free"), ("topic", "use"), ("fifo", "unpriced"), ("nat", "fixed"), ("cdn", "unpriced"), ("dns", "use"), ("api", "use")])
    must("estimate tier b notes", tby.get("topic", {}).get("note") == "Deliveries to SQS queues and Lambda functions cost nothing more."
         and (tby.get("dns", {}).get("note") or "").startswith("The hosted zone's monthly charge") and (tby.get("cdn", {}).get("note") or "").startswith("CloudFront is paid"))
    if tb.get("source") in ("aws", "saved"):
        # SNS gives its first million publishes free: the rate shown is the first tier that costs something.
        rate = lambda i: [r["unitPrice"] for r in tby.get(i, {}).get("perUse", [])]
        must("estimate tier b rates", (rate("topic"), rate("dns"), rate("api")) == (["0.0000005"], ["0.0000004"], ["0.000001"]))
    for label, fact in (("bad price class", {"kind": "cdn", "priceClass": "Price/Class"}), ("no price class", {"kind": "cdn"}), ("topic fifo text", {"kind": "topic", "fifo": "no"})):
        body = {"region": "us-east-1", "items": [est("a", "a", "cloudfront", "distribution", fact)]}
        step(f"cost estimate {label}", "POST", "/cost/estimate", body, exact=True, expect=400)
    # Epic 18 M5: EFS, Kinesis and KMS.
    m5 = {"region": "us-east-1", "items": [
        est("files", "shop-files", "elasticfilesystem", "file-system", {"kind": "efs", "throughput": "elastic", "infrequentAccess": True}),
        est("burst", "shop-burst", "elasticfilesystem", "file-system", {"kind": "efs", "throughput": "bursting", "infrequentAccess": False}),
        est("prov", "shop-prov", "elasticfilesystem", "file-system", {"kind": "efs", "throughput": "provisioned", "infrequentAccess": False}),
        est("shards", "shop-clicks", "kinesis", "stream", {"kind": "stream", "mode": "provisioned", "shards": 2, "retentionHours": 200}),
        est("one", "shop-one", "kinesis", "stream", {"kind": "stream", "mode": "provisioned", "shards": 1, "retentionHours": 24}),
        est("ondemand", "shop-events", "kinesis", "stream", {"kind": "stream", "mode": "on-demand", "shards": 1, "retentionHours": 8760}),
        est("key", "shop-key", "kms", "key", {"kind": "key", "rotation": True}),
        est("plainkey", "shop-key2", "kms", "key", {"kind": "key", "rotation": False}),
    ]}
    _, m5r = step("cost estimate m5", "POST", "/cost/estimate", m5, exact=True, expect=200)
    m5r = m5r or {}
    m5y = {i["id"]: i for i in m5r.get("items", [])}
    must("estimate m5 charges", [(i["id"], i["charge"]) for i in m5r.get("items", [])] == [
        ("files", "use"), ("burst", "use"), ("prov", "use"), ("shards", "fixed"), ("one", "fixed"), ("ondemand", "fixed"), ("key", "fixed"), ("plainkey", "fixed")])
    must("estimate m5 lines", [len(m5y.get(i, {}).get("lines", [])) for i in ("shards", "one", "ondemand", "key")] == [2, 1, 1, 1]
         and [len(m5y.get(i, {}).get("perUse", [])) for i in ("files", "burst", "shards", "one", "ondemand")] == [4, 1, 2, 1, 3])
    must("estimate m5 notes", (m5y.get("prov", {}).get("note") or "").startswith("Provisioned throughput") and (m5y.get("key", {}).get("note") or "").startswith("Rotation:")
         and m5y.get("plainkey", {}).get("note") is None and m5y.get("files", {}).get("note") is None)
    if m5r.get("source") in ("aws", "saved"):
        must("estimate m5 priced", all(l["unitPrice"] for i in m5r.get("items", []) for l in i["lines"]) and all(r["unitPrice"] for i in m5r.get("items", []) for r in i["perUse"]))
    for label, service, type_, fact in (
        ("bad stream mode", "kinesis", "stream", {"kind": "stream", "mode": "on/demand", "shards": 1, "retentionHours": 24}),
        ("too many shards", "kinesis", "stream", {"kind": "stream", "mode": "provisioned", "shards": 100001, "retentionHours": 24}),
        ("long retention", "kinesis", "stream", {"kind": "stream", "mode": "provisioned", "shards": 1, "retentionHours": 8761}),
        ("float shards", "kinesis", "stream", {"kind": "stream", "mode": "provisioned", "shards": 1.5, "retentionHours": 24}),
        ("rotation text", "kms", "key", {"kind": "key", "rotation": "yes"}),
        ("no rotation", "kms", "key", {"kind": "key"}),
        ("efs ia text", "elasticfilesystem", "file-system", {"kind": "efs", "throughput": "elastic", "infrequentAccess": 1}),
        ("efs no throughput", "elasticfilesystem", "file-system", {"kind": "efs", "infrequentAccess": False}),
    ):
        body = {"region": "us-east-1", "items": [est("a", "a", service, type_, fact)]}
        step(f"cost estimate {label}", "POST", "/cost/estimate", body, exact=True, expect=400)
    sm("DeleteSecret", SecretId=tsecret, ForceDeleteWithoutRecovery=True)
    for _ in range(20):  # a table can't be deleted while it is still being created
        if ddb("DeleteTable", TableName=ttable)[0] == 200:
            break
        time.sleep(0.5)
    sq("DeleteQueue", QueueUrl=qurl(tfifo))

    eb("RemoveTargets", Rule=trule, EventBusName=tbus, Ids=["q"])
    eb("DeleteRule", Name=trule, EventBusName=tbus)
    eb("DeleteEventBus", Name=tbus)
    sq("DeleteQueue", QueueUrl=qurl(tagged))
    iam_("DeleteRole", RoleName=tagged)
    ssm_("DeleteParameter", Name=f"/{tagged}/p")

    # --- Epic 19: SNS, Kinesis and KMS.
    epic19(base, sfx, step, must, steps, full)

    # --- Epic 20: Route 53 and CloudFront.
    epic20(base, sfx, step, must, steps)

    # --- Epic 21: CloudWatch and CloudWatch Logs.
    epic21(base, sfx, step, must, steps)

    # --- Epic 22: Auto Scaling.
    epic22(base, sfx, step, must, steps)

    # --- Epic 23: API Gateway (its Lambda function runs: with_lambda says whether the emulator has room).
    if with_lambda:
        epic23(base, sfx, step, must, steps)

    # --- Epic 24: Step Functions (its Lambda function runs too).
    if with_lambda:
        epic24(base, sfx, step, must, steps)

    # --- Epic 25: CloudTrail and AWS Config.
    epic25(base, sfx, step, must, steps)
    epic26(base, sfx, step, must, steps)

    # --- Lambda: deploy, call, and who may call. What the console says is checked against what runs.
    if not with_lambda:
        return steps
    lam = lambda method, path, body=None: aws("lambda", method, path, body)
    logs = lambda action, **f: aws("logs", "POST", "/", f, f"Logs_20140328.{action}")
    trust_of = lambda service: json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"}]})
    fn_role, quiet_role, ec2_role = f"{n}-fn", f"{n}-quiet", f"{n}-ec2"
    for r, service in ((fn_role, "lambda.amazonaws.com"), (quiet_role, "lambda.amazonaws.com"), (ec2_role, "ec2.amazonaws.com")):
        must(f"lam role {r.rsplit('-', 1)[1]} made", iam_("CreateRole", RoleName=r, AssumeRolePolicyDocument=trust_of(service))[0] == 200)
    iam_("AttachRolePolicy", RoleName=fn_role, PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    iam_("PutRolePolicy", RoleName=fn_role, PolicyName="queues", PolicyDocument=json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": "sqs:*", "Resource": "*"}]}))
    role_arn = lambda r: f"arn:aws:iam::{acc}:role/{r}"
    fn_arn = lambda f: f"arn:aws:lambda:us-east-1:{acc}:function:{f}"

    def lclean(value):
        text = re.sub(r'"lastModified": "[^"]*"', '"lastModified": "TIME"', clean(value))
        text = re.sub(r'"uuid": "[^"]*"', '"uuid": "UUID"', text)
        return re.sub(r'https://127\.0\.0\.1:\d+/[^"]*', "URL", text)

    def lalike(label, method, path, body=None, expect=200, form=None):
        _, got = step(f"lam {label}", method, path, body, form=form, expect=expect)
        steps.append((f"lam {label} values", 200, lclean(got), True, 200))
        return got or {}

    def fields(**f):
        return [(k, v.encode(), None) for k, v in f.items()]

    def deploy(name, zip_bytes=PY_ECHO, runtime="python3.12", handler="app.handler", role=fn_role, **extra):
        form = fields(name=name, runtime=runtime, handler=handler, role=role_arn(role), **extra)
        return form + ([("file", zip_bytes, "code.zip")] if zip_bytes is not None else [])

    def refused(label, path, form, status, code, method="POST", body=None):
        _, got = step(f"lam {label}", method, path, body, form=form, expect=status)
        must(f"lam {label} code", (got or {}).get("error", {}).get("code") == code)
        return got or {}

    def ready(f):
        for _ in range(40):
            d = call(base, "GET", f"/lambda/functions/detail?name={f}")[1] or {}
            if d.get("state") == "Active" and d.get("lastUpdateStatus") in (None, "Successful"):
                return True
            time.sleep(0.25)
        return False

    def logged(f, text, tries=40):
        """Whether the function's log holds this text, read straight from CloudWatch Logs."""
        for _ in range(tries):
            _, out = logs("FilterLogEvents", logGroupName=f"/aws/lambda/{f}")
            if text in "".join(e.get("message", "") for e in json.loads(out or "{}").get("events", [])):
                return True
            time.sleep(0.25)
        return False

    # Create, read, call.
    echo = f"{n}-echo"
    secret_env = f"s3cret-{sfx}"
    made = lalike("create", "POST", "/lambda/functions", form=deploy(echo, description="echoes", memoryMb="256", timeoutSeconds="10", environment=json.dumps({"MODE": "test", "TOKEN": secret_env})), expect=201)
    must("lam created", (made.get("runtime"), made.get("runnable"), made.get("memoryMb"), made.get("timeoutSeconds")) == ("python3.12", True, 256, 10))
    must("lam ready", ready(echo))
    listed = [f for f in call(base, "GET", "/lambda/functions")[1]["functions"] if f["name"] == echo]
    must("lam listed", len(listed) == 1 and listed[0]["description"] == "echoes")
    d = lalike("detail", "GET", f"/lambda/functions/detail?name={echo}")
    must("lam detail", (d["environmentNames"], d["role"], d["logGroup"], d["mappings"], d["rules"], d["urls"], d["permissions"]) == (["MODE", "TOKEN"], role_arn(fn_role), f"/aws/lambda/{echo}", [], [], [], []))
    for path in ("/lambda/functions", f"/lambda/functions/detail?name={echo}"):
        must(f"lam no secret in {path.split('?')[0]}", secret_env not in json.dumps(call(base, "GET", path)[1]))
    must("lam environment", lalike("environment", "GET", f"/lambda/functions/env?name={echo}")["variables"] == {"MODE": "test", "TOKEN": secret_env})
    _, got = step("lam invoke", "POST", f"/lambda/functions/invoke?name={echo}", {"event": {"order": 7, "items": ["a", "b"]}}, expect=200)
    got = got or {}
    must("lam invoke ran the code", (got.get("statusCode"), got.get("functionError"), json.loads(got.get("payload") or "null")) == (200, None, {"echo": {"order": 7, "items": ["a", "b"]}, "mode": "test"}))
    must("lam invoke log", "EVENT" in (got.get("log") or "") and "REPORT" in (got.get("log") or ""))
    _, got = step("lam invoke without an event", "POST", f"/lambda/functions/invoke?name={echo}", {}, expect=200)
    must("lam null event", json.loads((got or {}).get("payload") or "{}").get("echo", "x") is None)
    must("lam log written", logged(echo, "EVENT"))
    # Each call has its own request ID: the messages are compared, not their exact text.
    _, lg = step("lam log", "GET", f"/lambda/functions/log?name={echo}", expect=200)
    lg = lg or {}
    must("lam log read", lg.get("exists") and lg.get("group") == f"/aws/lambda/{echo}" and any("EVENT" in e["message"] for e in lg.get("events", [])))
    err = f"{n}-err"
    step("lam create failing", "POST", "/lambda/functions", form=deploy(err, PY_ERROR), expect=201)
    must("lam failing ready", ready(err))
    _, got = step("lam invoke failing", "POST", f"/lambda/functions/invoke?name={err}", {"event": {}}, expect=200)
    must("lam failure told", (got or {}).get("functionError") == "Unhandled" and json.loads((got or {}).get("payload") or "{}").get("errorMessage") == "bad order")
    node = f"{n}-node"
    step("lam create node", "POST", "/lambda/functions", form=deploy(node, NODE, "nodejs22.x", "src/index.handler", quiet_role), expect=201)
    must("lam node ready", ready(node))
    _, got = step("lam invoke node", "POST", f"/lambda/functions/invoke?name={node}", {"event": [1, "x"]}, expect=200)
    must("lam node ran", json.loads((got or {}).get("payload") or "{}") == {"node": True, "got": [1, "x"]})
    time.sleep(1)
    must("lam no log without the permission", lalike("no log", "GET", f"/lambda/functions/log?name={node}")["exists"] is False)

    # What the emulator accepts and AWS refuses, and what would fail only at the first call. Nothing may be created.
    refused("duplicate", "/lambda/functions", deploy(echo), 409, "FUNCTION_ALREADY_EXISTS")
    for label, form, status, code, name in (
        ("bad name", deploy("a b"), 400, "VALIDATION_FAILED", None),
        ("no runtime", deploy(f"{n}-x1", runtime=""), 400, "VALIDATION_FAILED", f"{n}-x1"),
        ("bad memory", deploy(f"{n}-x2", memoryMb="64"), 400, "VALIDATION_FAILED", f"{n}-x2"),
        ("environment name", deploy(f"{n}-x3", environment=json.dumps({"1bad": "x"})), 400, "VALIDATION_FAILED", f"{n}-x3"),
        ("environment text", deploy(f"{n}-x4", environment="[1]"), 400, "VALIDATION_FAILED", f"{n}-x4"),
        ("missing role", deploy(f"{n}-x5", role=f"{n}-none"), 400, "ROLE_NOT_USABLE", f"{n}-x5"),
        ("role for ec2", deploy(f"{n}-x6", role=ec2_role), 400, "ROLE_NOT_USABLE", f"{n}-x6"),
        ("go", deploy(f"{n}-x7", runtime="provided.al2023", handler="bootstrap"), 400, "RUNTIME_NOT_SUPPORTED", f"{n}-x7"),
        ("handler not in zip", deploy(f"{n}-x8", PY_ELSEWHERE), 400, "HANDLER_NOT_IN_ZIP", f"{n}-x8"),
        ("node handler not in zip", deploy(f"{n}-x9", NODE, "nodejs20.x", "index.handler"), 400, "HANDLER_NOT_IN_ZIP", f"{n}-x9"),
        ("handler without a function", deploy(f"{n}-xa", handler="app"), 400, "HANDLER_NOT_IN_ZIP", f"{n}-xa"),
        ("not a zip", deploy(f"{n}-xb", b"hello, not a zip at all"), 400, "INVALID_ZIP", f"{n}-xb"),
        ("too large", deploy(f"{n}-xc", b"PK" + os.urandom(12_000_000)), 413, "ZIP_TOO_LARGE", f"{n}-xc"),
        ("no code", deploy(f"{n}-xd", None), 400, "VALIDATION_FAILED", f"{n}-xd"),
        ("zip and s3", deploy(f"{n}-xe", s3Bucket="b", s3Key="k"), 400, "VALIDATION_FAILED", f"{n}-xe"),
        ("s3 without a key", deploy(f"{n}-xf", None, s3Bucket="b"), 400, "VALIDATION_FAILED", f"{n}-xf"),
    ):
        refused(label, "/lambda/functions", form, status, code)
        if name:
            must(f"lam {label} created nothing", lam("GET", f"/2015-03-31/functions/{name}")[0] == 404)
    for label, path in (("missing detail", f"/lambda/functions/detail?name={n}-none"), ("missing env", f"/lambda/functions/env?name={n}-none"), ("missing log", f"/lambda/functions/log?name={n}-none")):
        _, got = step(f"lam {label}", "GET", path, expect=404)
        must(f"lam {label} code", (got or {}).get("error", {}).get("code") == "FUNCTION_NOT_FOUND")
    refused("invoke missing", f"/lambda/functions/invoke?name={n}-none", None, 404, "FUNCTION_NOT_FOUND", body={"event": {}})
    step("lam bad name in query", "GET", "/lambda/functions/detail?name=a%20b", expect=400)
    step("lam event too large", "POST", f"/lambda/functions/invoke?name={echo}", {"event": "x" * (1024 * 1024)}, expect=400)

    # A zip in S3: its names are read from its end.
    zb = f"{n}-zips"
    step("lam zip bucket", "POST", "/s3/buckets", {"name": zb}, expect=201)
    step("lam zip uploaded", "POST", f"/s3/buckets/{zb}/objects", form=[("prefix", b"", None), ("file", PY_ECHO, "echo.zip"), ("file", PY_ELSEWHERE, "elsewhere.zip")], expect=201)
    s3fn = f"{n}-s3"
    step("lam create from s3", "POST", "/lambda/functions", form=deploy(s3fn, None, s3Bucket=zb, s3Key="echo.zip"), expect=201)
    must("lam s3 ready", ready(s3fn))
    _, got = step("lam invoke from s3", "POST", f"/lambda/functions/invoke?name={s3fn}", {"event": {"s3": True}}, expect=200)
    must("lam s3 code ran", json.loads((got or {}).get("payload") or "{}").get("echo") == {"s3": True})
    refused("s3 handler not in zip", "/lambda/functions", deploy(f"{n}-xg", None, s3Bucket=zb, s3Key="elsewhere.zip"), 400, "HANDLER_NOT_IN_ZIP")
    refused("s3 missing", "/lambda/functions", deploy(f"{n}-xh", None, s3Bucket=zb, s3Key="none.zip"), 404, "ZIP_NOT_FOUND")

    # A new zip: the next call runs it.
    up = lalike("new code", "PUT", f"/lambda/functions/code?name={echo}", form=[("file", PY_V2, "v2.zip")])
    must("lam new code size", up.get("codeSize") == len(PY_V2))
    must("lam new code ready", ready(echo))
    _, got = step("lam invoke new code", "POST", f"/lambda/functions/invoke?name={echo}", {"event": {}}, expect=200)
    must("lam new code runs", json.loads((got or {}).get("payload") or "{}") == {"v": 2})
    refused("new code without its handler", f"/lambda/functions/code?name={echo}", [("file", PY_ELSEWHERE, "e.zip")], 400, "HANDLER_NOT_IN_ZIP", "PUT")
    refused("new code for a missing function", f"/lambda/functions/code?name={n}-none", [("file", PY_V2, "v2.zip")], 404, "FUNCTION_NOT_FOUND", "PUT")
    step("lam new code from s3", "PUT", f"/lambda/functions/code?name={echo}", form=fields(s3Bucket=zb, s3Key="echo.zip"), expect=200)
    must("lam s3 code ready", ready(echo))

    # A function the emulator can't run.
    go = f"{n}-go"
    lam("POST", "/2015-03-31/functions", {"FunctionName": go, "Runtime": "provided.al2023", "Handler": "bootstrap", "Role": role_arn(fn_role), "Code": {"ZipFile": base64.b64encode(PY_ECHO).decode()}})
    must("lam go not runnable", [f["runnable"] for f in call(base, "GET", "/lambda/functions")[1]["functions"] if f["name"] == go] == [False])
    ready(go)
    refused("invoke go", f"/lambda/functions/invoke?name={go}", None, 400, "RUNTIME_NOT_SUPPORTED", body={"event": {}})

    # Triggers: a queue, and rules that may or may not call the function. Checked by what the function logged.
    lq = f"{n}-lq"
    sq("CreateQueue", QueueName=lq)
    _, text = lam("POST", "/2015-03-31/event-source-mappings", {"FunctionName": s3fn, "EventSourceArn": qarn(lq), "BatchSize": 5})
    mapping = json.loads(text or "{}").get("UUID", "")
    must("lam mapping made", bool(mapping))
    d = lalike("detail with a queue", "GET", f"/lambda/functions/detail?name={s3fn}")
    must("lam queue trigger", [(m["sourceArn"], m["batchSize"]) for m in d["mappings"]] == [(qarn(lq), 5)])
    src = lalike("queue's functions", "GET", f"/lambda/sources?arn={urllib.parse.quote(qarn(lq))}")
    must("lam queue's functions", [t["functionName"] for t in src["triggers"]] == [s3fn])
    step("lam sources bad arn", "GET", "/lambda/sources?arn=nope", expect=400)
    lbus = f"{n}-lb"
    eb("CreateEventBus", Name=lbus)
    for r in ("ok", "noperm", "wrongarn", "later"):
        eb("PutRule", Name=r, EventBusName=lbus, EventPattern=json.dumps({"source": [f"{sfx}-{r}"]}))
        eb("PutTargets", Rule=r, EventBusName=lbus, Targets=[{"Id": "1", "Arn": fn_arn(echo)}])
    eb("PutRule", Name="gone", EventBusName=lbus, EventPattern=json.dumps({"source": ["nobody"]}))
    eb("PutTargets", Rule="gone", EventBusName=lbus, Targets=[{"Id": "1", "Arn": fn_arn(f"{n}-none")}])
    lam("POST", f"/2015-03-31/functions/{echo}/policy", {"StatementId": "ok", "Action": "lambda:InvokeFunction", "Principal": "events.amazonaws.com", "SourceArn": rule_arn(lbus, "ok")})
    lam("POST", f"/2015-03-31/functions/{echo}/policy", {"StatementId": "w", "Action": "lambda:InvokeFunction", "Principal": "events.amazonaws.com", "SourceArn": rule_arn(lbus, "elsewhere")})
    lam("POST", f"/2021-10-31/functions/{echo}/url", {"AuthType": "NONE"})
    # The code that echoes the event and prints it is back.
    must("lam echo ready again", ready(echo))
    d = lalike("detail with rules", "GET", f"/lambda/functions/detail?name={echo}")
    wanted = {"ok": "allowed", "noperm": "refused", "wrongarn": "refused", "later": "refused"}
    must("lam rules say", {r["name"]: r["access"] for r in d["rules"]} == wanted)
    must("lam permissions", [(p["sid"], p["principal"], p["sourceArn"]) for p in d["permissions"]] == [("ok", "events.amazonaws.com", rule_arn(lbus, "ok")), ("w", "events.amazonaws.com", rule_arn(lbus, "elsewhere"))])
    must("lam url", [u["authType"] for u in d["urls"]] == ["NONE"])
    for r, access in wanted.items():
        target = call(base, "GET", f"/events/rules/detail?bus={lbus}&name={r}")[1]["targets"][0]
        must(f"lam rule page says {r} {access}", target["access"] == access)
    must("lam rule page says missing", call(base, "GET", f"/events/rules/detail?bus={lbus}&name=gone")[1]["targets"][0]["access"] == "missing")
    for r in wanted:
        eb("PutEvents", Entries=[{"Source": f"{sfx}-{r}", "DetailType": "t", "Detail": "{}", "EventBusName": lbus}])
    must("lam allowed rule called it", logged(echo, f"{sfx}-ok"))
    for r in ("noperm", "wrongarn"):
        must(f"lam {r} didn't call it", not logged(echo, f"{sfx}-{r}", tries=4))
    lam("POST", f"/2015-03-31/functions/{echo}/policy", {"StatementId": "any", "Action": "lambda:*", "Principal": "events.amazonaws.com"})
    must("lam any rule may now", {r["name"]: r["access"] for r in call(base, "GET", f"/lambda/functions/detail?name={echo}")[1]["rules"]}["later"] == "allowed")
    eb("PutEvents", Entries=[{"Source": f"{sfx}-later", "DetailType": "t", "Detail": "{}", "EventBusName": lbus}])
    must("lam later rule called it", logged(echo, f"{sfx}-later"))

    # Every page of functions.
    for i in range(51):
        lam("POST", "/2015-03-31/functions", {"FunctionName": f"{n}-many-{i:02}", "Runtime": "python3.12", "Handler": "app.handler", "Role": role_arn(fn_role), "Code": {"ZipFile": base64.b64encode(PY_V2).decode()}})
    must("lam every page", len([f for f in call(base, "GET", "/lambda/functions")[1]["functions"] if f["name"].startswith(f"{n}-many-")]) == 51)

    # Delete.
    step("lam delete", "DELETE", f"/lambda/functions?name={err}", expect=204)
    refused("deleted is gone", f"/lambda/functions/detail?name={err}", None, 404, "FUNCTION_NOT_FOUND", "GET")
    refused("delete missing", f"/lambda/functions?name={err}", None, 404, "FUNCTION_NOT_FOUND", "DELETE")

    lam("DELETE", f"/2015-03-31/event-source-mappings/{mapping}")
    for f in [x["name"] for x in call(base, "GET", "/lambda/functions")[1]["functions"] if x["name"].startswith(n)]:
        lam("DELETE", f"/2015-03-31/functions/{f}")
    must("lam functions gone", not [x for x in call(base, "GET", "/lambda/functions")[1]["functions"] if x["name"].startswith(n)])
    for r in ("ok", "noperm", "wrongarn", "later", "gone"):
        eb("RemoveTargets", Rule=r, EventBusName=lbus, Ids=["1"])
        eb("DeleteRule", Name=r, EventBusName=lbus)
    eb("DeleteEventBus", Name=lbus)
    sq("DeleteQueue", QueueUrl=qurl(lq))
    call(base, "POST", f"/s3/buckets/{zb}/empty")
    call(base, "DELETE", f"/s3/buckets/{zb}")
    iam_("DetachRolePolicy", RoleName=fn_role, PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    iam_("DeleteRolePolicy", RoleName=fn_role, PolicyName="queues")
    for r in (fn_role, quiet_role, ec2_role):
        iam_("DeleteRole", RoleName=r)
    for f in (echo, err, node, s3fn, go):
        logs("DeleteLogGroup", logGroupName=f"/aws/lambda/{f}")

    return steps


def emulator_mib():
    """The emulator's memory, from Docker, or None when it can't be read."""
    name = f"aws-emulator-{os.environ.get('EMULATOR_PORT', '9297')}"
    try:
        out = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", name], capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.match(r"([\d.]+)(MiB|GiB)", out.strip())
    return float(found[1]) * (1024 if found[2] == "GiB" else 1) if found else None


# A function that was called keeps about 18 MB of the emulator after it is deleted, and the emulator never gives it
# back (measured). The Lambda section keeps about 150 MB per run. At 2 GiB the emulator is killed, with all its data.
LAMBDA_MAX_MIB = 1300


def main():
    stamp = str(int(time.time()))[-6:]
    used = emulator_mib()
    with_lambda = used is None or used < LAMBDA_MAX_MIB
    if not with_lambda:
        print(f"NOTE: Lambda skipped. The emulator uses {used:.0f} MiB of its 2 GiB, and a run keeps about 150 MB of it. Restart it to check Lambda (make emulator-restart).")
    results = {name: scenario(base, f"{name}{stamp}", with_lambda) for name, base in BASES.items()}
    mismatches = 0
    for (label, s1, p1, exact, expect), (_, s2, p2, _, _) in zip(results["next"], results["rust"]):
        same_status = s1 == s2
        same_shape = shape(p1) == shape(p2)
        code = lambda p: p["error"].get("code") if isinstance(p, dict) and isinstance(p.get("error"), dict) else None
        same_code = code(p1) == code(p2)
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
