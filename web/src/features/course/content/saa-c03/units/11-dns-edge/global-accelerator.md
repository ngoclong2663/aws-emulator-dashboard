**AWS Global Accelerator** gives an application **two static anycast IPv4 addresses** (four with dual-stack: two IPv4, two IPv6). Users connect to the nearest AWS edge location on those addresses, and their traffic crosses the AWS global network to the best healthy endpoint, instead of the internet.

## How it works

- **Endpoints:** Application Load Balancers, Network Load Balancers, EC2 instances and Elastic IP addresses, in one or several Regions.
- **Listeners** accept **TCP or UDP** on the ports you choose. It isn't limited to HTTP.
- **Endpoint groups**, one per Region, each with a **traffic dial** (the share of traffic the Region takes, for blue/green or maintenance) and **weights** per endpoint.
- **Health checks** are continuous. When an endpoint or a whole Region becomes unhealthy, new connections go to the next best one at once. There's **no DNS cache to wait for**, because the IP addresses never change.
- **Client affinity** can keep a user on the same endpoint.
- The addresses are protected by **AWS Shield Standard**, and the endpoints behind them can stay out of direct reach.
- You can bring your own IP range (BYOIP).
- Pricing: a fixed hourly fee per accelerator plus a per-GB "data transfer premium".

A **custom routing accelerator** maps users to specific EC2 instances and ports (for example, game sessions), with no health-based failover.

## When it's the answer

| Clue in the question | Why Global Accelerator |
|---|---|
| "Static IP addresses" that partners or firewalls must allow-list, for a multi-Region app | Two fixed addresses, whatever happens behind them |
| UDP or non-HTTP TCP: games, VoIP, IoT, MQTT | CloudFront serves HTTP(S) only |
| Regional failover in seconds, not limited by DNS TTLs | Health-based rerouting on fixed IPs |
| Lower latency and jitter for users far from the Region, with no caching possible | The AWS network replaces most of the internet path |

## CloudFront or Global Accelerator?

Both use the edge locations and the AWS network; they solve different problems.

| | **CloudFront** | **Global Accelerator** |
|---|---|---|
| Protocols | HTTP and HTTPS (WebSocket too) | TCP and UDP |
| Caches content | **Yes** | No: every request reaches an endpoint |
| Entry point | A DNS name; edge IPs change | **Two static anycast IPs** |
| Best for | Static and dynamic web content, video, APIs over HTTP | Non-HTTP traffic, static IPs, fast regional failover |
| Edge features | Signed URLs and cookies, WAF, edge functions, geo restriction | Traffic dials, weights, client affinity |

**Trap:** "Improve performance for a global audience downloading the same images." Caching is the point: CloudFront. "A multiplayer game over UDP needs low latency worldwide and fixed IPs" is Global Accelerator.

## Route 53 latency routing or Global Accelerator?

Both can send users to the nearest healthy Region. Route 53 does it with DNS: cheap and simple, but clients cache answers, and traffic crosses the internet. Global Accelerator does it on the network: failover doesn't wait for caches, the path is the AWS backbone, and the IPs are fixed. It costs more. Read the qualifier: "MOST cost-effective" leans to Route 53, "fastest failover" or "static IPs" to Global Accelerator.

## The whole unit in one table

| Requirement | Choose |
|---|---|
| Name at the zone apex pointing to a load balancer or CloudFront | Route 53 alias record |
| Send a share of traffic to a new version | Weighted routing |
| Users to the Region with the lowest latency | Latency routing (or Global Accelerator) |
| Active-passive across Regions | Failover routing + health checks |
| Content by user's country | Geolocation routing (with a default record) |
| Shift traffic between Regions by distance, adjustable | Geoproximity routing with bias |
| Several healthy IPs returned at random | Multivalue answer routing |
| Health of a private resource | CloudWatch alarm health check |
| VPC resolves on-premises names / on-premises resolves AWS names | Outbound / inbound Resolver endpoint |
| Cache content near users | CloudFront |
| Private S3 bucket behind CloudFront | Origin access control |
| Origin in a private subnet | CloudFront VPC origins |
| Paid content, one file / many files | Signed URL / signed cookies |
| Light code on every request | CloudFront Functions |
| Code that calls other services at the edge | Lambda@Edge |
| Static IPs, TCP/UDP, fast regional failover | Global Accelerator |
