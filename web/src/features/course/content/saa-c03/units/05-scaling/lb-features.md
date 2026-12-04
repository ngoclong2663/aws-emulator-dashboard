The settings of a load balancer and its target groups decide which targets get traffic, how failures are detected, and what a user notices when an instance leaves. Each of them has an exam scenario.

## Health checks

A target group checks each target on a schedule and sends traffic only to **healthy** targets. Defaults for an ALB target group:

| Setting | Default |
|---|---|
| Protocol and path | HTTP, `/` |
| Interval | 30 s (5 to 300) |
| Timeout | 5 s |
| Healthy after | 5 successes in a row |
| Unhealthy after | 2 failures in a row |
| Success codes | `200` |

- Point the check at a page that proves the app works (`/health` that also checks its database connection), not just that the web server answers.
- If **every** target is unhealthy, the load balancer *fails open*: it sends traffic to all of them rather than to none.
- The load balancer only stops sending traffic to a failed target. **Replacing** it is the Auto Scaling group's job, and only if the group uses ELB health checks (next lesson).

**Trap:** "instances that fail the load balancer's health check aren't replaced" means the Auto Scaling group still uses only EC2 status checks. Turn on ELB health checks for the group.

## Cross-zone load balancing

Clients' DNS lookups spread them across the load balancer's nodes in each AZ. **Cross-zone load balancing** lets each node send traffic to targets in **all** enabled AZs, not only its own, so uneven numbers of targets per AZ still get even traffic.

| | Default | Data between AZs |
|---|---|---|
| ALB | On (can be turned off per target group) | No charge |
| NLB | Off | Charged when turned on |
| GWLB | Off | Charged when turned on |

**Trap:** with cross-zone off, an AZ with 2 targets gets the same share as an AZ with 8, so the 2 are overloaded. Turn it on, or keep the same number of targets in each AZ.

## Sticky sessions

**Stickiness** sends a client's requests to the same target for a while.

- ALB, **duration-based**: the load balancer sets its own cookie (`AWSALB`), for 1 second to 7 days (1 day by default).
- ALB, **application-based**: follows a cookie your application sets.
- NLB: by **source IP**.

Use it for applications that keep session state in memory and can't change yet. It makes load uneven and loses sessions when a target goes away; an external session store is the better design (first lesson).

## Deregistration delay and slow start

When a target is deregistered (scale-in, a deployment), the load balancer stops sending it **new** requests but lets requests in progress finish for the **deregistration delay** (*connection draining* in older material): **300 s** by default, 0 to 3,600 s. Shorten it for quick requests so scale-in is faster; lengthen it for long uploads or downloads.

**Slow start** (ALB, off by default, 30 to 900 s) ramps traffic up gradually to a newly healthy target, for applications that need to warm a cache or a JIT compiler first.

## TLS

The load balancer can **terminate TLS**: clients connect over HTTPS (ALB) or TLS (NLB), and the load balancer decrypts, so instances don't each manage certificates.

- Certificates come from **ACM** (AWS Certificate Manager), which renews them automatically, or are imported.
- One listener can hold **several certificates**; the client says which host it wants through **SNI** (Server Name Indication), and the load balancer picks the matching certificate. So one ALB can serve `shop.example.com` and `blog.example.com` over HTTPS.
- A **security policy** sets the TLS versions and ciphers the listener accepts.
- To encrypt all the way to the instance, use HTTPS between the load balancer and the targets too, or pass TLS through an NLB with a TCP listener so the instance decrypts.
- ALBs (since 2023) can also check **client certificates** (mutual TLS). NLB TLS listeners gained it in November 2026, after the exam guide.

**Trap:** "host several HTTPS websites with different certificates behind one load balancer" is SNI with several certificates on one listener, not one load balancer per site.

## Who may reach the targets

Put targets in private subnets and let their security group accept traffic only **from the load balancer's security group** (a rule naming the group, not an IP range). Then nothing can bypass the load balancer, whatever addresses it uses.

## Monitoring

CloudWatch has metrics per load balancer and target group: request count, latency (`TargetResponseTime`), HTTP 4xx and 5xx counts, healthy and unhealthy host counts. **Access logs** (to S3) record each request, with the client IP, latency and response code: the answer to "audit every request to the load balancer".
