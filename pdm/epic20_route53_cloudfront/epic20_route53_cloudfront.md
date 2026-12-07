# Epic 20: Route 53 and CloudFront pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-07) |
| **Goal** | A developer or learner who made zones, health checks and distributions (with Terraform, a design, or the course) can see them, test a record and learn what AWS would answer under each routing policy, and request a path through a distribution and see which behaviour, cache and access rule decided the result |
| **Depends on** | Epic 1 (S3: the origins' buckets), Epic 9 (load balancers as alias targets and origins), Epic 12 (navigation), Epic 13 (the policy evaluator, reused for bucket policies), Epic 18 (the designer kinds `dns` and `cdn`, unit 11 of the course) |
| **Background** | [route53.md](../../docs/aws-emulator/route53.md), [cloudfront.md](../../docs/aws-emulator/cloudfront.md); the probe below |

## Why
Unit 11 (DNS and the edge) is the only unit about core architecture with no **Try it**: the console has no Route 53 or CloudFront page. Routing policies, health checks and failover, alias records, origin access control, caching, signed URLs and geo restriction are classic exam questions. Most of them work in the emulator (measured below). Where the emulator doesn't apply a routing policy, the console can still show what AWS would answer and why, as the SNS page does for deliveries.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: Correct the docs** | **Yes, first** | `route53.md` says weights don't look applied (6 calls); 40 calls show they are. Fix it there and in the designer notes |
| **M1: See** | **Yes** | Hosted zones (public and private), a zone's records with their routing, health checks with each checker's status. Distributions, a distribution's origins, behaviours, error pages, restrictions, functions, key groups and invalidations. Tiles, navigation, search, home counts |
| **M2: Act and explain** | **Yes** | **Test a record**: the emulator's answer next to the answer AWS would give, worked out from the routing policy, the health checks and a viewer location you pick. **Request a path** through a distribution: status, cache result, the behaviour and origin that matched. **Can CloudFront read this bucket?** with the statement to add. Invalidate; test a CloudFront Function |
| **M3: Change state** | **Yes, small** | Records: create, change, delete (simple, weighted, failover, latency, geolocation, multivalue, alias). Health checks: create (HTTP, HTTPS, TCP, calculated) and delete. A distribution: enable or disable, geo restriction |
| **M4: The course** | **Yes** | Try it steps in unit 11: records and alias, routing policies with a health check, CloudFront with OAC, caching, signed URLs and geo restriction |
| Create and delete zones and distributions | **No** | Terraform, designs and the CLI do it |
| Origin groups (failover origins) | **No** | The emulator answers 502 (measured). The lesson explains them; the page lists a group and says the emulator doesn't serve it |
| WAF, Shield, Global Accelerator, Resolver endpoints | **No** | Not probed and out of this epic; the lessons cover them |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-07)
| Fact | Design impact |
|---|---|
| Zones: public and private (with a VPC), NS and SOA made with the zone, four name servers | M1 lists both kinds; a private zone shows its VPCs |
| Record types A, AAAA, CNAME, MX, TXT and alias records are stored and answered by `TestDNSAnswer`; an unknown name gives `NXDOMAIN`; a CNAME at the apex is refused (`InvalidChangeBatch`) | M2 shows the answer and the code; M3 shows the refusal as the API's message |
| An alias to a record of the same zone answers with the target's values; an alias to a distribution answers `127.0.0.1` | M1 links an alias to its target; M2 shows the alias resolved |
| **Weighted routing is applied**: 40 answers on a 90/10 pair gave 39 and 1; a weight 0 record never answered | M2 shows each record's share; the emulator's answer can differ from call to call |
| **Failover, latency and geolocation aren't applied**: the primary answers while its health check fails; `--edns0-client-subnet-ip` (a German or a US address) changes nothing; the default or first record always answers | M2 works out AWS's answer itself and says the emulator answers differently |
| Multivalue answers return every record, a failing one included | M2: AWS returns up to 8 healthy records |
| Geoproximity records are stored and answered | M1 shows them; M2 treats them as "AWS picks by distance and bias", without a map |
| **Health checks run** from 15 checker addresses (Regions): HTTPS to `127.0.0.1:<distribution port>/index.html` → `Success: HTTP Status Code 200`; to a 403 path → `Failure: HTTP Status Code 403`; to an unreachable name → `Failure: Connection timed out`. TCP to the emulator's API port timed out | M1 shows each checker's last report; M2 uses the status; the Try it uses a distribution as the healthy or failing target |
| `CALCULATED` and `CLOUDWATCH_METRIC` health checks are accepted | M1 shows them; M3 creates calculated ones |
| CloudWatch `AWS/Route53` `HealthCheckStatus` per check (1.0 when healthy) | M1 shows the last hour |
| Distributions answer at `127.0.0.1:<port>` inside the emulator container, not from the Mac. `make backend` and `make console` share the container's network and reach it; `make be`, `make fe` and `make web` don't | M2's request is made by the API when it can; otherwise the page gives the `docker exec … curl` command, as the load balancer page does |
| **Path behaviours** send `/img/*` to its own origin; **caching**: `Miss` then `Hit`; a changed object is a `Miss` with the new content (AWS keeps the cached copy) | M2 names the matched behaviour and shows `X-Cache`; the page says the emulator doesn't keep stale copies |
| **OAC with a bucket policy** for `cloudfront.amazonaws.com` and `AWS:SourceArn` → 200; without it 403 `AccessDenied`; a missing object → 403 (no `s3:ListBucket`), as on AWS | M2's bucket check, with the statement to add; the page explains 403 for a missing object |
| A custom error response for 404 isn't used when S3 answers 403 for a missing object | M2 says why; the lesson's single-page app case maps 403 |
| **CloudFront Functions run** at viewer request (a 301 with `X-Cache: FunctionGeneratedResponse`); `TestFunction` runs the code and returns its output | M2 tests a function with a URI; M1 shows each behaviour's functions |
| **Signed URLs are enforced** on a behaviour with a trusted key group: no key → `MissingKey`; a valid canned-policy signature → the object; expired or tampered → `AccessDenied` | M2 explains the 403s; the Try it signs a URL with `openssl` |
| **Geo restriction is enforced**: a whitelist without the viewer's country → 403; a blacklist with `US` blocks the container's requests (they count as US) | M3 sets it; M2 says which rule refused |
| A disabled distribution answers 403 | M3 enables and disables |
| Invalidations go `InProgress` then `Completed` within 3 s | M2 creates one and lists them |
| Origin groups answer 502 | M1 shows the group and says it isn't served |
| CloudWatch `AWS/CloudFront`: `Requests`, `BytesDownloaded`, `BytesUploaded`, `4xxErrorRate`, `5xxErrorRate`, `TotalErrorRate` | M1 shows the last hour's requests and error rates |

## Scope
- **M0:** `docs/aws-emulator/route53.md` weighted row and gaps; `pdm/epic17` or designer notes if they repeat it.
- **M1:** Route 53 zones (name, public or private, record count, comment, VPCs) and one zone (records grouped by name and type, with routing policy, set identifier, weight, Region, location, failover role, health check, alias target linked to its distribution, load balancer or record; name servers; tags). Health checks (type, target, status from each checker, the metric, which records use it). CloudFront distributions (domain, status, enabled, origins, price class, aliases) and one distribution (origins with their OAC and bucket; behaviours in order with path, origin, viewer protocol, cache policy, functions, trusted key groups; error responses; geo restriction; default root object; invalidations; the last hour's metrics; tags). Tiles, navigation, search entries, home counts. Links from Resources by tag and the diagram.
- **M2:** Test a record (name, type, viewer country or Region): the emulator's answer and code, and AWS's answer with its reason ("the primary's health check is failing, so the secondary answers", "no record for DE, so the default answers", each weighted record's share). Request a path: status, `X-Cache`, `Location`, the first bytes, and the behaviour and origin that matched, worked out from the path patterns. Bucket check per S3 origin: OAC present, bucket policy allows this distribution, statement to add. Create an invalidation. Test a function with a method and URI.
- **M3:** Records: UPSERT and DELETE through a form per routing policy. Health checks: create HTTP, HTTPS or TCP (IP or domain, port, path) and calculated; delete. Distribution: enable, disable, geo restriction (none, allow list, block list), with the ETag.
- **M4:** Unit 11 Try it steps in `route53-records.md`, `routing-policies.md`, `cloudfront.md` and `edge-security.md`; update the notes that say the console has no page.

## User stories
- **R53-1:** List hosted zones and open one: its records, how each is routed, and which health check guards it.
- **R53-2:** Test a record and see what the emulator answers and what AWS would answer, and why.
- **R53-3 (M3):** Add, change or remove a record, and create or remove a health check.
- **CF-1:** List distributions and open one: origins, behaviours, error pages, restrictions, functions, invalidations.
- **CF-2:** Request a path and see the result, the cache, and which behaviour and origin answered; see whether CloudFront may read each bucket, and what to add.
- **CF-3 (M3):** Enable or disable a distribution, change its geo restriction, invalidate paths, test a function.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/route53/zones` | `ListHostedZones` |
| GET | `/route53/zones/detail?id=` | `GetHostedZone`, `ListResourceRecordSets`, `ListTagsForResource` |
| GET | `/route53/health-checks` | `ListHealthChecks`, `GetHealthCheckStatus` |
| GET | `/route53/health-checks/detail?id=` | `GetHealthCheck`, `GetHealthCheckStatus`, `GetMetricData` (`HealthCheckStatus`), records that use it |
| POST | `/route53/test` (`{ zoneId, name, type, country?, region? }` → `{ emulator: { code, values }, aws: { values, reason, records } }`) | `TestDNSAnswer`, `ListResourceRecordSets`, `GetHealthCheckStatus` |
| PUT | `/route53/records` (`{ zoneId, remove?, put? }`: an edit takes the old record out and puts the new one in, in one batch; the same identity is one `UPSERT`) (M3) | `ChangeResourceRecordSets` |
| POST, DELETE | `/route53/health-checks` (M3) | `CreateHealthCheck`, `DeleteHealthCheck` |
| GET | `/cloudfront/distributions` | `ListDistributions` |
| GET | `/cloudfront/distributions/detail?id=` | `GetDistribution`, `ListInvalidations`, `ListTagsForResource`, `GetBucketPolicy` per S3 origin, `GetMetricData` |
| POST | `/cloudfront/request` (`{ id, path }` → `{ status, headers, body, behaviour, origin }`) | An HTTPS request to the distribution |
| POST | `/cloudfront/invalidations` (`{ id, paths }`) | `CreateInvalidation` |
| POST | `/cloudfront/functions/test` (`{ name, event?, method?, uri }`) | `DescribeFunction`, `TestFunction` |
| PUT | `/cloudfront/distributions` (`{ id, enabled?, geo?: { type, countries } }`) (M3) | `GetDistributionConfig`, `UpdateDistribution` |

The computed AWS answer is pure domain code in both APIs, from AWS's documented rules: failover (secondary when the primary's check is unhealthy), geolocation (the most specific match, then the default, else no answer), latency (the record for the Region picked), weighted (shares; weight 0 only when all are 0), multivalue (up to 8 healthy records), simple. Each answer says it is AWS's documented behaviour, not the emulator's.

New error codes: `ZONE_NOT_FOUND`, `HEALTH_CHECK_NOT_FOUND`, `DISTRIBUTION_NOT_FOUND`, `FUNCTION_NOT_FOUND` (404); `INVALID_CHANGE` (400, the API's message, such as a CNAME at the apex); `DISTRIBUTION_UNREACHABLE` (503, with `details.command`: the `docker exec` line); `DISTRIBUTION_BUSY` (409, an update in progress or a stale ETag). Also used: `HEALTH_CHECK_IN_USE` (409, a record still names the check) and `AWS_VALIDATION_ERROR` (400: a record name outside the zone, with `details.fields.name`; CloudFront's `InvalidArgument`).

## Build plan
1. M0 docs.
2. M1 and M2, Route 53 then CloudFront: Next.js server and routes, pages, then the Rust API, parity steps for each (the request step only where both APIs reach the distribution, else both answer `DISTRIBUTION_UNREACHABLE`).
3. M3, then M4's Try it steps, each run on a fresh emulator with the lesson's own steps.
4. Prove the explanations by breaking them: a failing health check on a failover primary, a geolocation record without a default, a bucket policy for another distribution, a missing OAC, an expired signed URL, a blocked country: each gives a different, right answer in both APIs.
5. Browser tests, design checks, docs (`route53.md`, `cloudfront.md` §3 and §5), navigation (epic 12's steps).

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: Correct the docs | – | The weighted fact is right everywhere |
| M1: See | R53-1, CF-1 | Zones, health checks and distributions made by Terraform or a design show with their parts |
| M2: Act and explain | R53-2, CF-2 | A failover record shows AWS's answer flip when its health check fails; a 403 through a distribution can be explained from the console |
| M3: Change state | R53-3, CF-3 | Records and health checks can be made from the console; a distribution can be disabled and geo-restricted |
| M4: The course | – | Unit 11 has Try it steps on these pages, run on a fresh emulator |

## What was built (2026-12-07)
- **Pages:** `/route53` (hosted zones), `/route53/zone?id=` (details, **Test record**, records with create, edit and delete), `/route53/health-checks` (with create) and `/route53/health-checks/view?id=` (checkers, metric, records that use it, delete). `/cloudfront` and `/cloudfront/distribution?id=` (details and metrics, **Send a request**, origins with the bucket check and statement, behaviours, **Test a function**, invalidations, custom error responses, **Edit** for enabled and geo restriction). Tiles in Networking, side navigation, search, home counts (hosted zones, distributions), links from Resources by tag.
- **Explanations proven by breaking them** (Next.js API, emulator 9397): a failing check on a failover primary (secondary), geolocation without a default (NOERROR, no records), a bucket policy for another distribution (refused, statement shown; a cached copy still a Hit), no OAC (anonymous, refused), an expired and a changed signed URL, an allow list and a block list, a disabled distribution, an origin group's 502, a missing object.
- **Course:** Try it steps in all four lessons (records and alias at the apex; failover and geolocation with a failing health check; a private bucket behind CloudFront with a Miss, a Hit and an invalidation; geo restriction), each run on the emulator with the lesson's own commands and steps.
- **Changed from the plan:** no signed-URL Try it. It needs a key group, a second behaviour (a distribution config edited by hand) and `openssl` signing: too long for a lesson step. The request panel explains `MissingKey` and an expired or changed signature, and the lesson covers them. The health check page moved to `/route53/health-checks/view` so the side navigation marks **Health checks**.
- **Testing the request panel from the Mac:** a scratch forwarder (host port → `docker exec … bash /dev/tcp`) stood in for `make console`; the console itself has no such tunnel.

## Open questions
- **Requests from the Mac.** With `make web` the console can't reach a distribution, so M2 shows a command instead. Publishing a port range (`EMULATOR_LISTENER_PORT_RANGE`) would fix it, and load balancers too, but restarts the emulator and loses its data: still the user's decision (epic 9).
