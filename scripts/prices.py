#!/usr/bin/env python3
"""Save AWS's on-demand prices for the console, without AWS credentials.

AWS publishes its price list as public files (no account, nothing signed):
  https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/<region>/index.csv
This script streams them line by line (EC2's file is hundreds of MB per region and is never
stored), keeps only the products the console's cost rules can ask for, and writes
prices/<region>.json. Both APIs read those files when there are no AWS credentials.

Which products are kept: every product that matches the fixed part of a cost rule's GetProducts
filters (web/src/server/tags/cost-rules.ts, backend/crates/tags/src/domain/cost.rs), with the
parts that vary (instance type, engine, volume type...) left open. So for any key the rules
make, the file holds every product GetProducts would return, and picking from it gives the same
product: the first by SKU whose usage type starts with the expected one.

  python3 scripts/prices.py                      # all regions, all services (downloads)
  python3 scripts/prices.py --regions us-east-1  # one region
  python3 scripts/prices.py --from DIR           # read DIR/<service>.csv (one region) instead
  python3 scripts/prices.py --services AmazonSNS --merge  # add services, keep the others' products
"""

import argparse
import csv
import datetime
import io
import json
import os
import re
import sys
import urllib.request

URL = "https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/{service}/current/{region}/index.csv"

# The designer's regions (web/src/features/designer/model/design.ts REGIONS).
REGIONS = [
    "us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1", "eu-west-1", "eu-west-2",
    "eu-central-1", "eu-north-1", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1",
    "sa-east-1",
]

# The CSV's column for each field a cost rule filters on (GetProducts names on the left).
COLUMNS = {
    "productFamily": "Product Family",
    "regionCode": "Region Code",
    "locationType": "Location Type",
    "usagetype": "usageType",
    "group": "Group",
    "instanceType": "Instance Type",
    "operatingSystem": "Operating System",
    "tenancy": "Tenancy",
    "preInstalledSw": "Pre Installed S/W",
    "capacitystatus": "CapacityStatus",
    "licenseModel": "License Model",
    "volumeApiName": "Volume API Name",
    "databaseEngine": "Database Engine",
    "deploymentOption": "Deployment Option",
    "volumeType": "Volume Type",
    "cacheEngine": "Cache Engine",
    "storageClass": "Storage Class",
    "queueType": "Queue Type",
    "eventType": "Event Type",
    "operation": "operation",
}

ENGINES = {"PostgreSQL", "MySQL", "MariaDB"}
AZ = {"Single-AZ", "Multi-AZ"}


def any_of(*values):
    return lambda v: v in values


def starts(*prefixes):
    return lambda v: any(v.startswith(p) for p in prefixes)


# Per service, the kept products: any one spec matches (field -> test). `usage` tests the usage
# type without its region prefix. Mirrors planOf: change both together.
KEEP = {
    "AmazonEC2": [
        {  # instances: Linux or Windows, shared or dedicated
            "preInstalledSw": any_of("NA"),
            "capacitystatus": any_of("Used"),
            "licenseModel": any_of("No License required"),
            "operatingSystem": any_of("Linux", "Windows"),
            "tenancy": any_of("Shared", "Dedicated"),
            "usage": starts("BoxUsage:", "DedicatedUsage:"),
        },
        {"productFamily": any_of("Storage"), "usage": starts("EBS:VolumeUsage")},
        {"productFamily": any_of("NAT Gateway"), "usage": starts("NatGateway-Hours", "NatGateway-Bytes")},
    ],
    "AWSELB": [
        {
            "productFamily": any_of("Load Balancer-Application", "Load Balancer-Network", "Load Balancer-Gateway"),
            "usage": starts("LoadBalancerUsage", "LCUUsage"),
        }
    ],
    "AmazonVPC": [{"group": any_of("VPCPublicIPv4Address"), "usage": starts("PublicIPv4:InUseAddress")}],
    "AmazonRDS": [
        {
            "productFamily": any_of("Database Instance"),
            "databaseEngine": lambda v: v in ENGINES,
            "deploymentOption": lambda v: v in AZ,
            "usage": starts("InstanceUsage:", "Multi-AZUsage:"),
        },
        {"productFamily": any_of("Database Storage"), "databaseEngine": lambda v: v in ENGINES, "deploymentOption": lambda v: v in AZ},
    ],
    "AmazonElastiCache": [{"productFamily": any_of("Cache Instance"), "usage": starts("NodeUsage:")}],
    "AmazonS3": [
        {
            "productFamily": any_of("Storage"),
            "storageClass": any_of("General Purpose"),
            "volumeType": any_of("Standard"),
            "usage": starts("TimedStorage-ByteHrs"),
        }
    ],
    "AmazonDynamoDB": [
        {"productFamily": any_of("Database Storage"), "volumeType": any_of("Amazon DynamoDB - Indexed DataStore"), "usage": starts("TimedStorage-ByteHrs")},
        {
            "productFamily": any_of("Amazon DynamoDB PayPerRequest Throughput"),
            "group": any_of("DDB-ReadUnits", "DDB-WriteUnits"),
            "usage": starts("ReadRequestUnits", "WriteRequestUnits"),
        },
        {
            "productFamily": any_of("Provisioned IOPS"),
            "group": any_of("DDB-ReadUnits", "DDB-WriteUnits"),
            "usage": starts("ReadCapacityUnit-Hrs", "WriteCapacityUnit-Hrs"),
        },
    ],
    "AWSLambda": [
        {
            "group": any_of("AWS-Lambda-Requests", "AWS-Lambda-Requests-ARM", "AWS-Lambda-Duration", "AWS-Lambda-Duration-ARM"),
            "usage": starts("Request", "Lambda-GB-Second"),
        }
    ],
    "AWSQueueService": [{"group": any_of("SQS-APIRequest-Tier1")}],
    "AWSEvents": [{"eventType": any_of("Custom Event"), "operation": any_of("PutEvents")}],
    "AWSSecretsManager": [{"productFamily": any_of("Secret", "API Request")}],
    "AmazonSNS": [{"productFamily": any_of("API Request"), "group": any_of("SNS-Requests-Tier1"), "usage": starts("Requests-Tier1")}],
    "AmazonApiGateway": [{"productFamily": any_of("API Calls"), "operation": any_of("ApiGatewayHttpApi"), "usage": starts("ApiGatewayHttpRequest")}],
    "AmazonRoute53": [{"productFamily": any_of("DNS Query"), "usage": starts("DNS-Queries")}],
    "AmazonEFS": [
        {"productFamily": any_of("Storage"), "storageClass": any_of("General Purpose", "Infrequent Access"), "usage": starts("TimedStorage-ByteHrs", "IATimedStorage-ByteHrs")},
        {"productFamily": any_of("Storage"), "storageClass": any_of("EFS Storage"), "operation": any_of("Read", "Write"), "usage": starts("ETDataAccess-Bytes")},
    ],
    "AmazonKinesis": [
        {
            "productFamily": any_of("Kinesis Streams"),
            "group": any_of("Provisioned shard hour", "Addon shard hour", "Payload Units", "Long-term Data Retention GB-month", "OnDemand"),
            "usage": starts(
                "Storage-ShardHour", "Extended-ShardHour", "PutRequestPayloadUnits", "LongTermRetention-ByteHrs",
                "OnDemand-StreamHour", "OnDemand-BilledIncomingBytes", "OnDemand-ExtendedRetention-ByteHrs", "OnDemand-LongTermRetention-ByteHrs",
            ),
        }
    ],
    # KMS usage types carry the whole region name ("us-east-1-KMS-Keys"), which the usage test doesn't strip: filter by family.
    "awskms": [{"productFamily": any_of("Encryption Key")}, {"productFamily": any_of("API Request"), "group": any_of("awskms-APIRequest-All")}],
}

# The fields each service's price keys filter on (besides the implied ones): only these are stored.
FIELDS = {
    "AmazonEC2": ["capacitystatus", "instanceType", "licenseModel", "operatingSystem", "preInstalledSw", "productFamily", "tenancy", "volumeApiName"],
    "AWSELB": ["productFamily"],
    "AmazonVPC": ["group"],
    "AmazonRDS": ["databaseEngine", "deploymentOption", "instanceType", "productFamily", "volumeType"],
    "AmazonElastiCache": ["cacheEngine", "instanceType", "productFamily"],
    "AmazonS3": ["productFamily", "storageClass", "volumeType"],
    "AmazonDynamoDB": ["group", "productFamily", "volumeType"],
    "AWSLambda": ["group"],
    "AWSQueueService": ["group", "queueType"],
    "AWSEvents": ["eventType", "operation"],
    "AWSSecretsManager": ["productFamily"],
    "AmazonSNS": ["group", "productFamily"],
    "AmazonApiGateway": ["operation", "productFamily"],
    "AmazonRoute53": ["productFamily"],
    "AmazonEFS": ["operation", "productFamily", "storageClass"],
    "AmazonKinesis": ["group", "productFamily"],
    "awskms": ["group", "productFamily"],
}

# Implied by the file itself: not stored, but a key's filter on them must equal these.
IMPLIED = ("regionCode", "locationType")


def without_region(usage):
    """'USE1-BoxUsage:t3.micro' -> 'BoxUsage:t3.micro' (as withoutRegion in cost-rules.ts)."""
    return re.sub(r"^(?:[A-Z]{2,4}[0-9]|EU)-", "", usage)


def kept(service, attrs):
    usage = without_region(attrs.get("usagetype", ""))
    for spec in KEEP[service]:
        if all((test(usage) if field == "usage" else test(attrs.get(field, ""))) for field, test in spec.items()):
            return True
    return False


def scaled_begin(text):
    whole, _, fraction = (text or "0").partition(".")
    return int((whole or "0") + fraction.ljust(6, "0")[:6])


def read_offer(lines, service, region):
    """Products of one service in one region from the price CSV: {sku: product}, publication date."""
    meta = {}
    for _ in range(5):
        row = next(csv.reader([next(lines)]))
        meta[row[0]] = row[1] if len(row) > 1 else ""
    reader = csv.reader(lines)
    header = next(reader)
    index = {name: i for i, name in enumerate(header)}
    for need in ("SKU", "OfferTermCode", "TermType", "StartingRange", "EndingRange", "PricePerUnit", "Currency", "Product Family", "usageType", "Location Type", "Region Code"):
        if need not in index:
            sys.exit(f"{service} {region}: the price file has no column {need!r}")
    wanted = {field for spec in KEEP[service] for field in spec if field != "usage"} | set(FIELDS[service])
    missing = [COLUMNS[f] for f in wanted if COLUMNS[f] not in index]
    if missing:
        sys.exit(f"{service} {region}: the price file has no column {missing}. Columns: {header}")
    columns = {field: index[col] for field, col in COLUMNS.items() if col in index}
    products = {}
    for row in reader:
        if row[index["TermType"]] != "OnDemand":
            continue
        attrs = {field: row[i] for field, i in columns.items() if row[i]}
        if attrs.get("locationType") != "AWS Region" or attrs.get("regionCode") != region or not kept(service, attrs):
            continue
        sku = row[index["SKU"]]
        term = row[index["OfferTermCode"]]
        p = products.setdefault(sku, {"attrs": attrs, "terms": {}})
        if row[index["Currency"]] == "USD":
            end = row[index["EndingRange"]]
            p["terms"].setdefault(term, []).append(
                {"begin": row[index["StartingRange"]] or "0", "end": None if end in ("", "Inf") else end, "price": row[index["PricePerUnit"]]}
            )
        else:
            p["terms"].setdefault(term, [])
    out = []
    for sku in sorted(products):
        p = products[sku]
        # As choosePrice: the first on-demand term by code; skip a product whose term has no USD price.
        tiers = sorted(p["terms"][min(p["terms"])], key=lambda t: scaled_begin(t["begin"])) if p["terms"] else []
        if not tiers:
            continue
        attrs = {k: v for k, v in sorted(p["attrs"].items()) if k in FIELDS[service]}
        out.append({"sku": sku, "usage": p["attrs"].get("usagetype", ""), "attrs": attrs, "tiers": tiers})
    return out, meta.get("Publication Date", "")


def lines_of_url(url):
    request = urllib.request.Request(url, headers={"User-Agent": "emulator-console-prices"})
    response = urllib.request.urlopen(request, timeout=120)
    return response, io.TextIOWrapper(response, encoding="utf-8", newline="")


def write(path, region, services):
    body = {
        "version": 1,
        "region": region,
        "savedOn": datetime.date.today().isoformat(),
        "url": URL.replace("{region}", region),
        "published": {s: services[s][1] for s in sorted(services)},
        "implied": {"regionCode": region, "locationType": "AWS Region"},
    }
    # One product per line: small diffs when prices change.
    head = json.dumps(body, indent=2)[:-2]
    parts = [head + ',\n  "products": {']
    names = sorted(services)
    for i, s in enumerate(names):
        rows = ",\n".join("      " + json.dumps(p, separators=(",", ":")) for p in services[s][0])
        parts.append(f'\n    {json.dumps(s)}: [\n{rows}\n    ]' + ("," if i < len(names) - 1 else ""))
    parts.append("\n  }\n}\n")
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        f.write("".join(parts))
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--regions", nargs="*", default=REGIONS)
    ap.add_argument("--services", nargs="*", default=sorted(KEEP))
    ap.add_argument("--from", dest="source", help="read DIR/<service>.csv instead of downloading (one region)")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "prices"))
    ap.add_argument("--merge", action="store_true", help="keep the services not asked for from the existing file")
    args = ap.parse_args()
    if args.source and len(args.regions) != 1:
        sys.exit("--from reads one region's files: give --regions <region>")
    os.makedirs(args.out, exist_ok=True)
    for region in args.regions:
        services = {}
        for service in args.services:
            if args.source:
                path = os.path.join(args.source, f"{service}.csv")
                with open(path, newline="", encoding="utf-8") as f:
                    services[service] = read_offer(iter(f), service, region)
            else:
                response, text = lines_of_url(URL.format(service=service, region=region))
                with response:
                    services[service] = read_offer(iter(text), service, region)
            print(f"{region} {service}: {len(services[service][0])} products", flush=True)
        path = os.path.join(args.out, f"{region}.json")
        if args.merge and os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            for name, products in old.get("products", {}).items():
                if name not in services:
                    services[name] = (products, old.get("published", {}).get(name))
        write(path, region, services)
        print(f"wrote {os.path.relpath(path)} ({os.path.getsize(path) // 1024} KB)", flush=True)


if __name__ == "__main__":
    main()
