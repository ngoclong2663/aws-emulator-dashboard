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

```tryit
{
  "title": "A private bucket behind CloudFront: refused, a Miss, a Hit, an invalidation",
  "href": "/cloudfront",
  "steps": [
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a bucket with a page in it, an origin access control, and a distribution whose origin is the bucket, signed with that control:",
      "code": "aws s3 mb s3://course-site\necho '<h1>Version 1</h1>' > index.html\naws s3 cp index.html s3://course-site/index.html --content-type text/html\nOAC=$(aws cloudfront create-origin-access-control \\\n  --origin-access-control-config Name=course-site,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3 \\\n  --query OriginAccessControl.Id --output text)\ncat > course-site.json <<EOF\n{\n  \"CallerReference\": \"course-site-1\",\n  \"Comment\": \"course-site\",\n  \"Enabled\": true,\n  \"DefaultRootObject\": \"index.html\",\n  \"Origins\": {\"Quantity\": 1, \"Items\": [{\n    \"Id\": \"site\",\n    \"DomainName\": \"course-site.s3.us-east-1.amazonaws.com\",\n    \"S3OriginConfig\": {\"OriginAccessIdentity\": \"\"},\n    \"OriginAccessControlId\": \"$OAC\"\n  }]},\n  \"DefaultCacheBehavior\": {\n    \"TargetOriginId\": \"site\",\n    \"ViewerProtocolPolicy\": \"redirect-to-https\",\n    \"CachePolicyId\": \"658327ea-f89d-4fab-a63d-7e88639e58f6\"\n  }\n}\nEOF\naws cloudfront create-distribution --distribution-config file://course-site.json --query Distribution.Id --output text"
    },
    "Open **CloudFront**, then the distribution described as `course-site`. Under **Origins**, the bucket policy column says the bucket **refuses this distribution**, and the page shows the statement the bucket needs.",
    "In **Send a request**, send `/index.html`. The reply is `403`, and the page says why: the bucket's policy doesn't let this distribution read. If the console runs on your machine (`make web`), it can't reach the distribution: the page gives a `docker exec` command to run instead, and the reply's `X-Cache` header and body tell the same story.",
    {
      "text": "Add the statement to the bucket's policy:",
      "code": "ARN=$(aws cloudfront list-distributions --query \"DistributionList.Items[?Comment=='course-site'].ARN\" --output text)\naws s3api put-bucket-policy --bucket course-site --policy \"{\\\"Version\\\":\\\"2012-10-17\\\",\\\"Statement\\\":[{\\\"Effect\\\":\\\"Allow\\\",\\\"Principal\\\":{\\\"Service\\\":\\\"cloudfront.amazonaws.com\\\"},\\\"Action\\\":\\\"s3:GetObject\\\",\\\"Resource\\\":\\\"arn:aws:s3:::course-site/*\\\",\\\"Condition\\\":{\\\"StringEquals\\\":{\\\"AWS:SourceArn\\\":\\\"$ARN\\\"}}}]}\""
    },
    "Send `/index.html` again: `200` with `X-Cache: Miss`, fetched from the bucket. Send it once more: `Hit`, answered from the cache without asking the bucket.",
    "Under **Invalidations**, invalidate `/index.html`. Once it shows **Completed**, the next request is a Miss again."
  ],
  "note": "On AWS a changed object stays cached until its TTL ends or you invalidate it. The emulator notices a changed object at once, so here only the invalidation shows the cache being emptied."
}
```

## HTTPS

- The **viewer protocol policy** can redirect HTTP to HTTPS, or allow HTTPS only.
- For your own domain name, the certificate must be in **ACM in `us-east-1`** (N. Virginia), whatever Region the origin is in. A load balancer origin uses a certificate in its own Region.
- CloudFront serves many certificates on the same IPs with **SNI**.

**Trap:** "The ACM certificate in `eu-west-1` doesn't appear when configuring the distribution." It must be requested or imported in `us-east-1`.

## High availability

An **origin group** has a primary and a secondary origin. When the primary fails, or returns a status code you chose (such as `500`, `502`, `503`, `504`), CloudFront retries the request on the secondary. It does this only for **`GET`, `HEAD` and `OPTIONS`** requests, so it suits read traffic: a bucket replicated to another Region is the classic secondary.

## Pricing

You pay for data transferred out to users and for requests, by geographic area. **Price classes** limit which edge locations serve your distribution: **All**, **200** (leaves out the most expensive areas) and **100** (mainly North America and Europe). A smaller class costs less, and distant users get slower answers. Transfer from AWS origins to CloudFront is free. Since November 2025 AWS also sells flat-rate monthly plans that bundle CloudFront with AWS WAF, DDoS protection and Route 53 DNS, next to this pay-as-you-go pricing.
