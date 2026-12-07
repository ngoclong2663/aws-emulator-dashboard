# Amazon Route 53 in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What Route 53 is, in one minute
Route 53 is AWS's DNS service.

- A **hosted zone** holds the records of one domain, such as `shop.example`. A public zone comes with **NS** and **SOA** records and four AWS name servers. You make the zone authoritative by setting those name servers at the domain's registrar.
- A **record** has a name, a type (`A`, `AAAA`, `CNAME`, `MX`, `TXT`…), a TTL and values.
- An **alias record** points at an AWS resource (a CloudFront distribution, a load balancer, an S3 website) instead of fixed values. It works at the zone's apex, where a CNAME can't, and queries to it are free.
- **Routing policies** answer differently for the same name: **simple**, **weighted** (by weight), **failover** (primary while healthy, then secondary), latency, geolocation, geoproximity, IP-based, multivalue. Records of one name are told apart by a **set identifier**.
- **Health checks** call an endpoint from AWS's checkers; failover and other policies can follow them.

## 2. How the API works
REST with XML bodies, under the service name `route53`. Route 53 is global: it signs in `us-east-1`. A zone's ID looks like `Z…`; the API returns it as `/hostedzone/<id>`. Records are changed in batches; a change is `PENDING`, then `INSYNC`.

| Group | Operations |
|---|---|
| Zones | `CreateHostedZone`, `GetHostedZone`, `ListHostedZones`, `DeleteHostedZone` (only its NS and SOA records left) |
| Records | `ChangeResourceRecordSets` (`CREATE`, `UPSERT`, `DELETE`), `ListResourceRecordSets`, `GetChange` |
| Testing | `TestDNSAnswer`: what a name server of the zone would answer |
| Health checks | `CreateHealthCheck`, `GetHealthCheck`, `GetHealthCheckStatus`, `DeleteHealthCheck` |
| Tags | `ChangeTagsForResource`, `ListTagsForResource`, `ListTagsForResources` (10 at a time) |

## 3. What AWS Emulator gives you
- **An API only: no DNS server.** Zones and records are stored and returned, and `TestDNSAnswer` answers, but nothing resolves the zone's names.

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_route53_zone` and `aws_route53_record` (an alias to a distribution, a weighted pair) apply, re-plan with **no changes**, and destroy. Each zone and record took 15 s to create and to destroy: the provider waits for its change |
| Zone | ID like `ZD6OY5368QJYH69`. **NS and SOA records** made with it (SOA `ns-….awsdns-….com. awsdns-hostmaster.amazon.com. 1 7200 900 1209600 86400`) |
| Name servers | Four, as on AWS: `ns-….awsdns-….com`, `.net`, `.org`, `.co.uk` |
| Weighted records | Stored and returned with their set identifiers (`w0`, `w1`) and weights (90, 10) |
| **Weights in answers** (measured again 2026-12-07) | **Applied.** 40 `test-dns-answer` calls on a 90/10 pair returned the weight-90 value 39 times and the weight-10 value once; a weight-0 record never answered beside a weight-1 one. (An earlier sample of 6 calls split 3 and 3 and looked unweighted) |
| Record types | A (several values), AAAA, CNAME, MX, TXT and alias records are stored and answered; an unknown name gives `NXDOMAIN`. A CNAME at the zone's apex is refused (`InvalidChangeBatch`: "RRSet of type CNAME … is not permitted at apex") |
| Alias to a record | An alias `A` record to another record of the zone answers with that record's values |
| **Failover** | **Not applied in answers.** With the primary's health check failing (`Failure: Connection timed out`) the primary's value still answered, 3 times out of 3 |
| **Latency, geolocation** | **Not applied.** `--edns0-client-subnet-ip` with a German or a US address changed nothing: the first latency record and the geolocation default always answered |
| Multivalue | Every record answered, the one with a failing health check included (AWS returns up to 8 healthy ones) |
| Geoproximity | Stored and answered |
| Private zone | Created with a VPC; `get-hosted-zone` gives `PrivateZone: true` and the VPC |
| Health check types | `CALCULATED` and `CLOUDWATCH_METRIC` are accepted |
| **A health check that succeeds** | HTTPS to `127.0.0.1:<a distribution's port>/index.html`: `Success: HTTP Status Code 200, OK` from each of the 15 checker addresses; a path the distribution refused: `Failure: HTTP Status Code 403`. TCP to the emulator's API port timed out. The checks run inside the emulator, so they reach only what listens there |
| CloudWatch | `AWS/Route53` `HealthCheckStatus` per `HealthCheckId`, 1.0 while healthy |
| Alias to a distribution | Stored with the distribution's domain name (`127.0.0.1:<port>.`). `test-dns-answer` returns `127.0.0.1`, `NOERROR`, from one of the zone's name servers |
| Health check | HTTPS on port 443 to an unreachable name (`example.invalid`): `Failure: Connection timed out` within 5 s |
| **DNS queries** | **Not answered.** `getent hosts` on a record of the zone found nothing |
| Tags | `list-tags-for-resource --resource-type hostedzone` returns them. The tagging API doesn't find zones ([tagging.md](tagging.md)) |

### Known gaps
- **No DNS server**: test what your records hold, not name resolution. Code that resolves a name of the zone fails.
- Failover, latency and geolocation routing aren't applied in `test-dns-answer`, and multivalue answers include unhealthy records (above).
- A health check that records still use can be deleted (204); AWS refuses with `HealthCheckInUse`.
- A disabled health check reports healthy, as on AWS (Route 53 treats it as healthy).
- Not measured: IP-based routing, alias records to load balancers, Resolver endpoints, DNSSEC, query logging.
- Everything is in memory: zones disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
Z=$(aws route53 list-hosted-zones --query 'HostedZones[0].Id' --output text | sed 's#/hostedzone/##')
aws route53 list-resource-record-sets --hosted-zone-id $Z \
  --query 'ResourceRecordSets[].[Name,Type,SetIdentifier,Weight,AliasTarget.DNSName]' --output text
aws route53 get-hosted-zone --id $Z --query 'DelegationSet.NameServers' --output text
aws route53 test-dns-answer --hosted-zone-id $Z --record-name www.shop.example --record-type A
aws route53 create-health-check --caller-reference hc-$(date +%s) \
  --health-check-config Type=HTTPS,FullyQualifiedDomainName=example.invalid,Port=443,ResourcePath=/
aws route53 get-health-check-status --health-check-id <id> --query 'HealthCheckObservations[0].StatusReport.Status'
```

### Terraform (what we applied)
```hcl
resource "aws_route53_zone" "z" { name = "shop.example" }

resource "aws_route53_record" "www" {
  zone_id = aws_route53_zone.z.zone_id
  name    = "www.shop.example"
  type    = "A"
  alias {
    name                   = aws_cloudfront_distribution.cdn.domain_name
    zone_id                = aws_cloudfront_distribution.cdn.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "w" {
  count          = 2
  zone_id        = aws_route53_zone.z.zone_id
  name           = "api.shop.example"
  type           = "A"
  ttl            = 60
  records        = ["10.0.0.${count.index + 1}"]
  set_identifier = "w${count.index}"
  weighted_routing_policy { weight = count.index == 0 ? 90 : 10 }
}
```
Add `route53 = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
- **Route 53** (`/route53`, epic 20): hosted zones and health checks.
  - **A zone's page** (`/route53/zone?id=`): its type, name servers or VPCs, and every record with its routing (weight, failover role, Region, location), its values or alias target (linked to the distribution, load balancer or record), TTL and health check. Records can be created, edited (the old one out and the new one in, in one batch) and deleted; the zone's own `NS` and `SOA`, geoproximity and IP-based records are read-only.
  - **Test record:** asks the emulator's DNS (`TestDNSAnswer`) and works out what AWS would answer a viewer in a chosen country, nearest a chosen Region, from AWS's documented rules and each record's health: weighted shares, failover, latency, geolocation (country, continent, default), multivalue, aliases and CNAMEs. It says when the two answers differ.
  - **Health checks** (`/route53/health-checks`): status (healthy while more than 18% of checkers succeed; disabled counts as healthy; inverted flips; calculated counts its children), what each checker last reported, the `HealthCheckStatus` metric, and the records that use the check. Create an HTTP, HTTPS, TCP or calculated check, and delete one. AWS refuses to delete a check that records use (`HealthCheckInUse`, which the API maps to 409 `HEALTH_CHECK_IN_USE`); **the emulator deletes it anyway** (204, measured 2026-12-07), so the dialog warns first.
- **Architecture designer:** the **Route 53 hosted zone** kind (`dns`). Options: the domain (default `<design>.example`), one record name (default `www`; empty for the domain itself), and the routing policy: simple (one target), failover (two: the first is primary, the second secondary), or weighted (two or more, split evenly).
  - **Connections:** a zone's **aliases** point at distributions and load balancers.
  - **Its Terraform:** a public zone (tagged `Name`) and an alias `A` record per target. Failover records get the set identifiers `primary` and `secondary`; weighted ones the target's name and weight 1. An alias to a distribution uses its `domain_name` and `hosted_zone_id`, without target health; one to a load balancer uses its `dns_name` and `zone_id`, with target health. The outputs give the zone's name servers. The README says the zone isn't delegated.
  - **Checks:** the target count must fit the routing policy; an internal load balancer can't be a target of a public zone; two zones can't have the same domain.
- **Resources by tag:** both APIs read zones with `ListHostedZones` and `ListTagsForResources` (10 zones a call), since the tagging API leaves them out. A zone's ID is its ID without `/hostedzone/`.
- **Diagram:** an **alias** line from the zone to each distribution or load balancer its alias records name, matched by DNS name. The label gives the routing: "alias, primary", "alias, secondary", "alias, weighted", or "alias" for simple.
- **Open as a design:** the zone's fact is its domain and its alias `A` records (name, failover role, weight). Plain records, like the weighted pair above, aren't read. The routing policy is failover if a record has a failover role, weighted if one has a weight, simple otherwise; weights themselves aren't kept (a design's weighted records all weigh 1). A design has one record name: with several, the first is kept, with a note.
- **Cost tab:** per use: DNS queries (alias queries to AWS resources are free). **The zone's monthly charge isn't added**: it is in AWS's global price file, not the regional ones the console reads.

## 6. Practical rules
1. Use the emulator to check which records your code or Terraform makes, with `list-resource-record-sets` and `test-dns-answer`.
2. Weighted splits show in `test-dns-answer`; failover, latency and geolocation don't. The console's record test shows what AWS would answer for those; test name resolution itself on AWS.
3. On AWS, point the domain's name servers at the zone's, or nothing outside sees its records.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon Route 53 developer guide](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/), [routing policies](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html), [alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
