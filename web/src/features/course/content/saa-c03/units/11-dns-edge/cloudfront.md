**Amazon CloudFront** is AWS's content delivery network (CDN). Users connect to the nearest of hundreds of **edge locations**; CloudFront answers from its cache there, or fetches the content from your **origin** over the AWS network and keeps a copy for the next user.

It makes sites faster for distant users, takes load off the origin, lowers data transfer costs, and gives one place to add HTTPS, a firewall and DDoS protection.

## Distributions and origins

A **distribution** has a domain name (`d111111abcdef8.cloudfront.net`, or your own through a Route 53 alias) and one or more origins:

| Origin | Notes |
|---|---|
| **S3 bucket** | Keep the bucket private and let only CloudFront read it, with **origin access control** (below) |
| **S3 static website endpoint** | Treated as a custom (HTTP) origin; OAC can't be used with it |
| **Application or Network Load Balancer, EC2** | Public, or private through **VPC origins** (below) |
| **Any HTTP server** | On-premises or another cloud: a *custom origin* |

**Cache behaviours** map path patterns to origins and settings: `/api/*` to the load balancer with no caching, `/images/*` to the bucket with long caching, `*` as the default.

## Caching

- The **cache key** decides what counts as the same object: by default the URL; you can add query strings, headers or cookies. Every value you add splits the cache, so include only what changes the response. **Cache policies** set the key and the TTLs; **origin request policies** pass extra values to the origin without adding them to the key.
- **TTL**: how long an object stays at the edge. The origin can set it with `Cache-Control` headers, within the minimum and maximum the policy allows.
- **Invalidation** removes objects from the caches before their TTL ends (`/images/*`). For frequent updates, **versioned names** (`app.v42.js`) are cheaper and take effect at once.
- **Origin Shield** adds a central cache layer in front of the origin, so fewer requests reach it.
- Dynamic content (an API, personalised pages) still benefits: TLS ends near the user, and the request crosses the AWS network instead of the internet.

**Trap:** "The cache hit ratio is low" usually means the cache key holds values that differ per request (all headers, all cookies, a timestamp query string). Remove them from the key.

## Restricting access to the origin

Users should reach the content only **through** CloudFront, so the firewall and the signed URLs (next lesson) can't be bypassed.

- **S3 origin:** create an **origin access control (OAC)** and a bucket policy that allows only the CloudFront service principal for your distribution. OAC replaces the older **origin access identity (OAI)**, which doesn't support SSE-KMS encrypted objects, `PUT`/`DELETE`, or Regions launched after December 2022. Questions written earlier may still say OAI; either way, the bucket stays private.
- **VPC origins** (since November 2024): an Application Load Balancer, Network Load Balancer or EC2 instance **in a private subnet** as the origin, reachable only from CloudFront. No public load balancer at all.
- **Public load balancer origin:** allow only CloudFront's managed prefix list in the load balancer's security group, and have CloudFront add a secret custom header that the load balancer checks.

## HTTPS

- The **viewer protocol policy** can redirect HTTP to HTTPS, or allow HTTPS only.
- For your own domain name, the certificate must be in **ACM in `us-east-1`** (N. Virginia), whatever Region the origin is in. A load balancer origin uses a certificate in its own Region.
- CloudFront serves many certificates on the same IPs with **SNI**.

**Trap:** "The ACM certificate in `eu-west-1` doesn't appear when configuring the distribution." It must be requested or imported in `us-east-1`.

## High availability

An **origin group** has a primary and a secondary origin. When the primary fails, or returns a status code you chose (such as `500`, `502`, `503`, `504`), CloudFront retries the request on the secondary. It does this only for **`GET`, `HEAD` and `OPTIONS`** requests, so it suits read traffic: a bucket replicated to another Region is the classic secondary.

## Pricing

You pay for data transferred out to users and for requests, by geographic area. **Price classes** limit which edge locations serve your distribution: **All**, **200** (leaves out the most expensive areas) and **100** (mainly North America and Europe). A smaller class costs less, and distant users get slower answers. Transfer from AWS origins to CloudFront is free. Since November 2025 AWS also sells flat-rate monthly plans that bundle CloudFront with AWS WAF, DDoS protection and Route 53 DNS, next to this pay-as-you-go pricing.
