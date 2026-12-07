CloudFront is also where you decide **who** may download content, block attacks before they reach the origin, and run small pieces of code next to the user.

## Private content: signed URLs and signed cookies

For content only paying or signed-in users may get (training videos, invoices, downloads), the application gives each user a time-limited permission that CloudFront checks at the edge.

| | **Signed URL** | **Signed cookies** |
|---|---|---|
| Grants access to | **One file** per URL | **Many files**: a whole path, such as all segments of a video or a members' area |
| URLs | Change (the signature is in the query string) | Stay the same |
| Clients | Any, including ones that don't support cookies | Browsers and clients that keep cookies |

Both can limit by expiry time, and with a custom policy by start time and client IP range. The application signs with a private key; CloudFront checks with the public key in a **trusted key group**. (The older alternative, CloudFront key pairs, needs the root user and isn't recommended.)

**Trap:** S3 **presigned URLs** are different: they grant access to one object straight from S3, signed with IAM credentials. When the content is served through CloudFront and the bucket is closed with OAC, the answer is a CloudFront signed URL or signed cookies.

**Trap:** signed URLs are pointless if users can fetch from the origin directly. Close the origin to everyone but CloudFront (OAC, VPC origins), as in the previous lesson.

## Blocking at the edge

- **Geographic restriction:** an allow list or a block list of countries for the whole distribution, for licensing or sanctions. Users elsewhere get `403`. For finer rules (by path), use AWS WAF or an edge function.
- **AWS WAF:** attach a web ACL to the distribution to block SQL injection, cross-site scripting, bad bots, or too many requests from one IP (rate-based rules). Rules run at the edge, before the request reaches the origin.
- **AWS Shield Standard** protects every distribution against common network and transport layer DDoS attacks, at no charge. **Shield Advanced** adds a response team, cost protection and more detection, for a monthly fee.

Units 12 and 16 come back to blocking at each layer.

```tryit
{
  "title": "Geographic restriction at the edge",
  "href": "/cloudfront",
  "steps": [
    "Do the previous lesson's Try it first, so that the distribution `course-site` serves `/index.html`.",
    "On the distribution's page choose **Edit**, set the geographic restriction to an **allow list** with `DE`, and save. Its status goes to **InProgress**, and back to **Deployed** within seconds.",
    "Send `/index.html`: `403`. The page explains that only viewers in DE are allowed, and that the emulator treats every viewer as being in the US.",
    "Edit again and make it a **block list** with `DE`. The request succeeds: a viewer in the US isn't blocked.",
    "Set the restriction back to **None**."
  ],
  "note": "Geographic restriction applies to the whole distribution. To block by path, or by more than the country, use AWS WAF or an edge function."
}
```

## Code at the edge

Two ways to run code in CloudFront, at four points in a request: **viewer request** (after CloudFront receives it), **origin request** (before it goes to the origin, on a cache miss), **origin response** and **viewer response**.

| | **CloudFront Functions** | **Lambda@Edge** |
|---|---|---|
| Events | Viewer request, viewer response | All four |
| Language | JavaScript | Node.js, Python |
| Duration | Sub-millisecond | Up to 30 seconds |
| Code size | 10 KB | 50 MB |
| Memory | 2 MB | 128 MB on viewer events, up to 10 GB on origin events |
| Network calls | One, to an origin of the same distribution, within 1 second | Any destination: other AWS services, APIs |
| Request body | No | Yes |
| Scale and price | Millions of requests a second; much cheaper | Up to 10,000 requests a second per Region; priced like Lambda |
| Where you create it | CloudFront | Lambda in `us-east-1`, then replicated to the edge |

**CloudFront Functions** fit light, high-volume work: rewriting or redirecting URLs, normalising headers to improve the cache hit ratio, adding security headers, checking a token in a header.

**Lambda@Edge** fits heavier work: calling another service or a database, reading the request body, choosing an origin dynamically, generating a response from data, or any logic that needs libraries.

Older material gives smaller Lambda@Edge limits (5 seconds and 1 MB on viewer events) and says CloudFront Functions have no network access. Current quotas are in the table; the choice between the two is still the same: light and fast at the edge, or full Lambda.

**Trap:** "Rewrite URLs on every request, at millions of requests per second, at the lowest cost." That's CloudFront Functions. "Look up the user's profile in DynamoDB before choosing the origin" is Lambda@Edge.

## Logging

CloudFront writes **standard logs** (every request, delivered to S3, CloudWatch Logs or Firehose within minutes) and **real-time logs** (to Kinesis Data Streams within seconds). CloudWatch metrics show requests, errors and the cache hit ratio.
