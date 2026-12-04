Two questions run through the whole exam in different words: "make it faster or cheaper by not doing the same work twice" (**caching**) and "stop this traffic" (**blocking**). Both have an answer at every layer, from the user's browser to the database. The right one is usually the layer **closest to the user** that can do the job, because work avoided early is never paid for later.

## Caching at each layer

| Layer | Service or feature | Caches | Use when |
|---|---|---|---|
| Browser and DNS | `Cache-Control` headers; DNS record TTLs | Files in the browser; DNS answers in resolvers | Static files that rarely change; stable records |
| Edge | **CloudFront** | Static files and cacheable dynamic responses, close to users | Users far from the Region; offload the origin; cut data transfer out |
| Edge, write and read path | **Global Accelerator** | Nothing: it routes over AWS's network | Non-HTTP traffic or static IP addresses. Not a cache |
| API | **API Gateway caching** (REST APIs) | Responses per stage, with a TTL | Same requests repeated, backend slow or costly |
| Application | **ElastiCache** (Valkey, Redis OSS, Memcached) | Query results, computed pages, sessions | Read-heavy relational workloads; data that tolerates a little staleness |
| DynamoDB | **DAX** | Item and query results, microseconds | DynamoDB reads in single-digit milliseconds aren't fast enough, or hot keys cost too much |
| Database | **Read replicas** | Not a cache, but a copy for reads | Reads that need SQL and slightly stale data is fine |
| Compute | Lambda execution environment reuse; connection pools; **RDS Proxy** | Connections and initialized clients | Many short invocations opening database connections |

### Cache strategies

| Strategy | How | Trade-off |
|---|---|---|
| **Lazy loading** (cache-aside) | Read the cache; on a miss, read the database and store the result | Only requested data is cached; a miss costs three trips; data can be stale until the TTL |
| **Write-through** | Write to the cache every time you write to the database | Cache always fresh; writes slower; caches data nobody reads (add a TTL) |
| **TTL** | Expire entries after a time | Bounds staleness; choose per data type |

**Trap:** "reduce load on the RDS database from repeated identical queries with the LEAST change to the database" is ElastiCache with lazy loading. "Make DynamoDB reads microsecond-fast with no application rewrite" is **DAX**, which speaks the DynamoDB API. ElastiCache in front of DynamoDB needs cache code.

**Trap:** a cache doesn't help **writes**. "The database can't keep up with bursts of writes" calls for a queue in front (SQS), a bigger or more scalable database (Aurora, DynamoDB on-demand), or sharding, not ElastiCache.

## Blocking at each layer

| Layer | Control | Blocks by |
|---|---|---|
| DNS | **Route 53 Resolver DNS Firewall** (outbound lookups from your VPCs) | Domain names your workloads try to resolve |
| Edge | **CloudFront geographic restrictions**; **signed URLs or signed cookies** | Country; requests without a valid signature (paid content) |
| Edge and app | **AWS WAF** on CloudFront, ALB, API Gateway, AppSync, Cognito | IPs, countries, request content (SQL injection, XSS), rates, bots |
| Edge and network | **Shield** Standard and Advanced | DDoS traffic |
| API | **API Gateway** throttling, usage plans, authorizers, resource policies | Request rate, missing keys or tokens, source VPC or IP |
| VPC edge | **Network Firewall** | Packet contents, domains, intrusion signatures |
| Subnet | **Network ACL** | Address and port, with explicit deny |
| Instance or ENI | **Security group** | Address, port, or another security group; allow only |
| Origin | Allow only the front door: S3 with **origin access control**; an internal ALB in private subnets reached through a CloudFront **VPC origin**; or a public ALB whose security group allows only the CloudFront prefix list, plus a secret header CloudFront adds | Requests that skip CloudFront |
| Data | Bucket policies, key policies, **S3 Block Public Access**, VPC endpoint policies | Principals, networks, organizations |
| Organization | **SCPs**, **RCPs** | Actions and access outside the rules, in every account |

**Trap:** "block one country" has two good answers: CloudFront geographic restrictions (the whole distribution) or a WAF geo match rule (with exceptions, logging and rules per path). Security groups and network ACLs know nothing about countries.

**Trap:** "users must not reach the ALB or the S3 bucket directly, only through CloudFront" is solved at the **origin**: origin access control for S3, and for the ALB either a CloudFront **VPC origin** (the ALB becomes internal, with no public address at all) or, for an internet-facing ALB, a security group limited to CloudFront's managed prefix list plus a secret header checked by a listener rule. Older material, and most likely the exam, knows only the second way.

## Reading a scenario by layers

When a question describes a slow or attacked system, walk the request from the user inward and ask at each layer: can this layer serve it from a cache, or refuse it? The first layer that can is usually the answer the exam wants.
