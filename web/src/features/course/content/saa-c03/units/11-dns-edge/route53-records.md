**Amazon Route 53** is AWS's DNS service. It registers domain names, answers DNS queries for them, and checks the health of the endpoints behind them. Its name comes from DNS's port, 53.

*The console has no Route 53 or CloudFront page, but the designer places both: this unit's lab serves a static site through them.*

## Hosted zones

A **hosted zone** holds the records for one domain.

| | Public hosted zone | Private hosted zone |
|---|---|---|
| Answers | Anyone on the internet | Only queries from the **VPCs you associate** with it |
| Use | `example.com` for customers | `db.internal.example.com` for your own services |
| Needs | The domain's registrar pointing at the zone's four name servers | `enableDnsHostnames` and `enableDnsSupport` turned on in each VPC |

A private hosted zone can be associated with VPCs in other accounts and Regions. The same name can exist in a public and a private zone ("split-horizon"): VPCs get the private answer, the internet the public one.

Route 53 can also **register domains**. Registering with Route 53 and hosting the zone in Route 53 are separate: you can register elsewhere and host here, or the reverse.

## Records

Each record has a name, a type, a value and a **TTL** (how long resolvers may cache the answer).

| Type | Holds |
|---|---|
| `A` / `AAAA` | An IPv4 / IPv6 address |
| `CNAME` | Another name (`www.example.com` → `shop.example.net`) |
| `MX` | Mail servers |
| `TXT` | Text, for example domain ownership checks |
| `NS` / `SOA` | The zone's name servers and authority (created with the zone) |
| `CAA` | Which certificate authorities may issue certificates for the domain |

**TTL trade-off:** a long TTL means fewer queries (lower cost, faster answers from caches); a short TTL means changes and failovers reach clients sooner. Before a planned migration, lower the TTL a day ahead, so the switch takes effect quickly.

## Alias records

An **alias record** is Route 53's own extension to DNS. It points a name at an AWS resource, and Route 53 answers with the resource's current IP addresses.

Alias targets include:

- Elastic Load Balancing load balancers (Application, Network, Classic)
- CloudFront distributions
- API Gateway APIs, App Runner services, Elastic Beanstalk environments
- Global Accelerator accelerators
- VPC interface endpoints
- S3 buckets configured as static websites
- Another record of the same type in the same hosted zone

An alias **can't** point to an EC2 instance's DNS name, or to a record outside AWS.

| | Alias | CNAME |
|---|---|---|
| At the **zone apex** (`example.com` itself) | **Yes** | **No**: DNS forbids a CNAME at the apex |
| Points to | Selected AWS resources, records in the same zone | Any DNS name |
| Query charge | **None** for queries to AWS resources | Charged |
| TTL | The target's (you can't set it for an AWS resource) | Yours |
| Follows the target's IP changes | Yes, automatically | The target's DNS does that |
| Health | "Evaluate target health" uses the resource's own health | Needs a health check |

**Trap:** "Point `example.com` (not `www`) at an Application Load Balancer." A CNAME is impossible at the apex, and an `A` record with the balancer's IPs breaks when they change. The answer is an **alias record**.

**Trap:** "Reduce the cost of DNS queries for names that point to CloudFront." Alias queries to AWS resources are free; CNAME queries are not.

## Availability

Route 53 answers from a global network of name servers and is designed for very high availability. That's why it's the front door of multi-Region designs: when a Region fails, DNS can still send users to another one, as the next lesson shows.
