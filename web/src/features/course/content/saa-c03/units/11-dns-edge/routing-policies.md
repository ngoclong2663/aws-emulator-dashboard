A **routing policy** decides which value Route 53 returns when a name has several records. With **health checks**, it can also leave out the ones that are down. This is one of the most asked topics in the networking part of the exam.

## The policies

| Policy | Returns | Typical requirement |
|---|---|---|
| **Simple** | The record's value(s); with several values, all of them in random order | One resource. No health checks |
| **Weighted** | Records in proportion to their weights (0 to 255) | Send 10% of users to a new version (canary, blue/green); split load between Regions |
| **Latency** | The record in the AWS Region with the lowest latency for the user | Users worldwide, the app in several Regions, "best performance" |
| **Failover** | The **primary** while its health check passes, otherwise the **secondary** | Active-passive disaster recovery |
| **Geolocation** | The record for the user's continent, country (or US state) | Content by country, legal restrictions, languages. Add a **default** record, or users from unlisted places get no answer |
| **Geoproximity** | The record whose resource is nearest, with a **bias** that grows or shrinks a resource's area | Shift traffic gradually between Regions by location |
| **IP-based** | The record for the user's IP range (CIDR collections you define) | Route by the client's network, for example one ISP to a given endpoint |
| **Multivalue answer** | Up to **8 healthy** records, at random | Simple client-side spreading with health checks. Not a substitute for a load balancer |

How to tell the close ones apart:

- **Latency vs geolocation:** latency is about speed; geolocation is about *where the user is*, whatever is fastest. "Users in France must be served from the EU" is geolocation.
- **Geolocation vs geoproximity:** geolocation maps places to records; geoproximity uses distance to your resources and lets you move the borders with a bias.
- **Weighted vs failover:** weighted spreads traffic all the time; failover sends everything to one until it's unhealthy.
- **Multivalue vs simple:** both can return several values, but only multivalue leaves out the unhealthy ones.

Policies can be **nested**: for example, latency records between two Regions, each pointing to weighted records within the Region.

## Health checks

| Type | Checks |
|---|---|
| **Endpoint** | An IP or domain name over HTTP, HTTPS or TCP, from health checkers around the world, every 30 seconds (or 10, for a higher price). Healthy if more than 18% of checkers say so. Optional string matching on the response |
| **Calculated** | Other health checks: healthy if at least N of its children are |
| **CloudWatch alarm** | The state of a CloudWatch alarm's data, for example a queue's depth or an error rate |

An HTTP check passes on a `2xx` or `3xx` response. A failure threshold (default 3) sets how many checks in a row must fail before the status changes.

**Private resources.** Route 53's health checkers are on the internet, so they can't reach a resource with only a private IP. The classic answer is a **CloudWatch alarm health check** on a metric that reflects the resource's health. In November 2026 AWS added **private endpoint health checks**, run from a *health check source* inside your VPC. The exam guide predates them, so expect the CloudWatch alarm answer.

Records use health checks in two ways:

- A record of any routing policy can name a health check; an unhealthy record is left out of answers.
- An **alias** record can **evaluate target health**: Route 53 uses the target's own health (for a load balancer, whether it has healthy targets), with no separate health check.

## Failover, end to end

1. A primary failover record points to the load balancer in `us-east-1`, with a health check (or evaluate target health).
2. A secondary record points to a load balancer in `eu-west-1`, or to a static "sorry" site in an S3 bucket.
3. When the primary fails its checks, Route 53 answers with the secondary. Clients switch as their cached answer expires, so keep the **TTL short** (for example 60 seconds).

**Trap:** DNS failover isn't instant. Clients and resolvers keep the old answer until the TTL runs out, and the health check needs several failures in a row first. For failover in seconds without depending on DNS caches, look at Global Accelerator (lesson 6).

**Trap:** a failover or weighted design with no health check never fails over: without one, Route 53 treats the record as always healthy.

```tryit
{
  "title": "Failover and geolocation: what the emulator stores, and what AWS answers",
  "href": "/route53/health-checks",
  "steps": [
    "Do the previous lesson's Try it first, so that the zone `course.example` exists.",
    "Open **Route 53**, then **Health checks**, and create a check named `down`: HTTP, IP address `127.0.0.1`, port `9`, path `/`. Nothing listens there, so within a minute its checkers report failures and it turns **Unhealthy**.",
    "In the zone `course.example`, create two `A` records named `app.course.example` with the routing policy **Failover**: record ID `primary`, value `192.0.2.10`, failover type primary, health check `down`; then record ID `secondary`, value `192.0.2.20`, failover type secondary.",
    "Test `app.course.example`. AWS would answer `192.0.2.20`, because the primary's check fails. The emulator's own DNS still answers `192.0.2.10`: it stores failover records but doesn't apply them, and the page says so.",
    "Create two **Geolocation** records named `shop.course.example`: record ID `de`, value `192.0.2.30`, location Germany; then record ID `default`, value `192.0.2.40`, location Default (*).",
    "Test `shop.course.example` with the viewer in Germany (`192.0.2.30`), then in Japan (`192.0.2.40`, from the default record).",
    "Delete the `default` record and test from Japan again: NOERROR with no records. Without a default, viewers from places no record names get no answer."
  ],
  "note": "The emulator's DNS applies simple, weighted and multivalue records itself. For failover, latency and geolocation, the test works out AWS's answer from its documented rules, using each record's real health."
}
```

## Newer than the exam guide

In November 2026 AWS also added **AZ-affinity routing**, which returns the record for the client's own Availability Zone and falls back to the zone group, Region and then a global record. It's useful for cutting cross-zone traffic, but the exam guide doesn't know it yet.
