# Amazon CloudFront in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2, curl and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What CloudFront is, in one minute
CloudFront is a content delivery network: a **distribution** answers viewers from edge locations near them, and fetches what it doesn't have from an **origin**.

- An origin is an S3 bucket, a load balancer, or any HTTP server.
- **Cache behaviours** decide, by path pattern, which origin answers and how long answers are cached (a **cache policy**). The **default behaviour** answers the rest.
- **Origin access control (OAC)** signs CloudFront's requests to an S3 bucket. The bucket stays private: its policy lets only `cloudfront.amazonaws.com` read, for this distribution's ARN (`AWS:SourceArn`).
- The **viewer protocol policy** can redirect HTTP to HTTPS.
- An **invalidation** removes paths from the caches before their time to live ends.
- A **price class** limits the edge locations used: fewer locations cost less.
- Its domain name looks like `d111111abcdef8.cloudfront.net`. A Route 53 alias record can point a domain at it ([route53.md](route53.md)).

```text
viewer ─→ distribution (default behaviour, redirect to HTTPS, cache) ─→ S3 origin, signed by OAC
                                                                   └─→ bucket policy: only this distribution
```

## 2. How the API works
REST with XML bodies, under the service name `cloudfront`. CloudFront is global: it signs in `us-east-1`. A distribution is addressed by its **ID**; its ARN is `arn:aws:cloudfront::<account>:distribution/<id>`. Changing a distribution takes its current `ETag` (`If-Match`).

| Group | Operations |
|---|---|
| Distributions | `CreateDistribution`, `CreateDistributionWithTags`, `GetDistribution`, `GetDistributionConfig`, `UpdateDistribution`, `ListDistributions`, `DeleteDistribution` (after disabling it) |
| Origin access | `CreateOriginAccessControl`, `GetOriginAccessControl`, `ListOriginAccessControls`, `DeleteOriginAccessControl` |
| Invalidations | `CreateInvalidation`, `GetInvalidation`, `ListInvalidations` |
| Policies | `ListCachePolicies`, `ListOriginRequestPolicies` (managed policies such as CachingOptimized have the same ID in every account) |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

## 3. What AWS Emulator gives you
- **The distribution really answers HTTP**, fetches from its S3 origin, caches, and checks the bucket policy. Caching is shorter than on AWS (below).

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_cloudfront_origin_access_control` and `aws_cloudfront_distribution` (S3 origin with OAC, `redirect-to-https`, the CachingOptimized managed policy, default certificate) apply, re-plan with **no changes**, and destroy. Create took 30 s, destroy 45 s |
| Domain name | **`127.0.0.1:<port>`**, a port of its own (43119 in the probe), like a load balancer's ([elbv2.md](elbv2.md)). Status `Deployed` |
| HTTP | `http://<domain>/` with `redirect-to-https` → **301** "Moved Permanently", from "CloudFront" |
| HTTPS | Answers. We skipped the certificate check (`curl -k`) |
| Without a bucket policy | **403** `AccessDenied` from S3, with `X-Cache: Error from cloudfront`, `Via: 1.1 <id>.cloudfront.net (CloudFront)` and `X-Amz-Cf-Id` |
| **With OAC and a bucket policy** | **200.** The policy allows `s3:GetObject` to `cloudfront.amazonaws.com` with `AWS:SourceArn` = the distribution's ARN. First request `X-Cache: Miss from cloudfront`, then `Hit from cloudfront` with `Age: 0` |
| Default root object | `/` returns `index.html` |
| **After the object changed** | The next request was a **`Miss`, with the new content**. AWS keeps serving the cached copy until its time to live ends (CachingOptimized: a day by default) or an invalidation: **a difference** |
| Invalidation | `/*`: `InProgress`, then `Completed` within 3 s |
| The bucket directly | Without credentials → 403: the bucket stays private |
| Tags | `list-tags-for-resource` returns them. The tagging API doesn't find distributions ([tagging.md](tagging.md)) |
| Destroy | The bucket must be empty first (`BucketNotEmpty`, 409), as on AWS |
| Reachability | The port answers **only inside the emulator's container** (`127.0.0.1:<port>` there). From the Mac the connection fails (measured on 2026-12-07). Containers that share its network (`make backend`, `make console`) reach it; `make web`, `make be` and `make fe` don't |
| TLS | The distribution's certificate is "rcgen self signed cert", not the emulator's CA: callers must skip the check for `127.0.0.1` |
| Several behaviours | Path patterns route to their own origins, the first match first, the default last (`/img/*` to one bucket, `*` to another) |
| A bucket policy for another distribution | **403** `AccessDenied` from S3: OAC is enforced per distribution, with `AWS:SourceArn`. A cached copy keeps being a `Hit` until it is invalidated |
| No OAC on an S3 origin | **403** `AccessDenied`: CloudFront asks as an anonymous viewer |
| A missing object | **403** `AccessDenied`, not 404 (the reader can't list the bucket), as on AWS |
| Custom error response | A 404 → `/error.html` response is stored but **not used**: the origin's error comes back as it is |
| Origin group | Stored; a request to a behaviour that targets it gets **502** "CloudFront wasn't able to connect to the origin" |
| CloudFront Functions | A viewer-request function runs: a redirect comes back with `X-Cache: FunctionGeneratedResponse from cloudfront`. `TestFunction` on the development stage returns the output and the compute utilization |
| Signed URLs (trusted key group) | No signature: 403 `MissingKey`, "Missing Key-Pair-Id query parameter or cookie value". An expired or changed signature: 403 `AccessDenied`. A valid one: 200 |
| Geo restriction | Enforced. The emulator puts every viewer in the **US**: an allow list without US, or a block list with it, gives 403 "The Amazon CloudFront distribution is configured to block access from your country." |
| Disabled | `Enabled: false` → 403 to every request. One probe saw the domain's port change while the distribution was disabled: read the domain again after enabling it |
| Update | `UpdateDistribution` needs the `ETag` as `IfMatch`; the status goes `InProgress`, then `Deployed` within seconds |
| Metrics | `AWS/CloudFront`: `Requests`, `BytesDownloaded`, `BytesUploaded`, `4xxErrorRate`, `5xxErrorRate`, `TotalErrorRate`, with the dimensions `DistributionId` and `Region=Global` |

### Known gaps
- **Caching doesn't hold** an object that changed at the origin, so you can't test stale content or the need for an invalidation.
- The distribution's port is a random one, reachable only inside the emulator's container.
- **Origin groups** answer 502 and **custom error responses** aren't used: failover between origins and friendly error pages can't be tested.
- Geo restriction always sees a US viewer.
- Not measured: load balancer and custom origins (load balancers never reach their targets anyway: [elbv2.md](elbv2.md)), Lambda@Edge, signed cookies, custom domains and certificates, price classes other than the default, access logs.
- Everything is in memory: distributions disappear when the emulator stops.

## 4. Using it

### AWS CLI and curl (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws s3api put-object --bucket site --key index.html --body index.html --content-type text/html
read ID D ARN <<< "$(aws cloudfront list-distributions --query 'DistributionList.Items[0].[Id,DomainName,ARN]' --output text)"
curl -si http://$D/                         # 301 to HTTPS
curl -sk -D - -o /dev/null https://$D/      # X-Cache: Miss, then Hit
aws cloudfront create-invalidation --distribution-id $ID --paths '/*'
aws cloudfront list-invalidations --distribution-id $ID
```
Run curl where the distribution's port is reachable (see Known gaps).

### Terraform (what we applied, trimmed)
```hcl
resource "aws_cloudfront_origin_access_control" "oac" {
  name                              = "site-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "cdn" {
  enabled             = true
  default_root_object = "index.html"
  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "s3"
    origin_access_control_id = aws_cloudfront_origin_access_control.oac.id
  }
  default_cache_behavior {
    target_origin_id       = "s3"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = "658327ea-f89d-4fab-a63d-7e88639e58f6"   # CachingOptimized
  }
  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate { cloudfront_default_certificate = true }
}
```
The bucket policy we added by hand:
```json
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"cloudfront.amazonaws.com"},
 "Action":"s3:GetObject","Resource":"arn:aws:s3:::site/*",
 "Condition":{"StringEquals":{"AWS:SourceArn":"<distribution ARN>"}}}]}
```
Add `cloudfront = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
- **CloudFront** (`/cloudfront`, epic 20): the distributions, and a page for each (`/cloudfront/distribution?id=`).
  - **Details:** status, state, domain name, default root object, geo restriction, price class, and the last hour's requests and error rates from CloudWatch.
  - **Origins:** for an S3 origin, the bucket (linked), its origin access control, and whether the bucket policy lets this distribution read (as the CloudFront service with `AWS:SourceArn`, or as anyone without OAC). When it doesn't, the statement to add. Origin groups are listed with the emulator's 502.
  - **Behaviours** in the order CloudFront tries them: path pattern, origin or group, viewer protocol, cache policy (managed policies by name), functions, and the key groups that make signed URLs required.
  - **Send a request:** a GET through the distribution, with the status, `X-Cache`, headers, the start of the body, and why: the behaviour that matched, Hit or Miss, a function's own response, geo restriction (and the US viewer), a disabled distribution, a missing or refused signature (expired, by its `Expires`), the bucket refusing (with or without OAC) or a missing object, an origin group's 502. When the console can't reach the distribution (`make web`, `make be` and `make fe` run on the Mac), the API answers 503 `DISTRIBUTION_UNREACHABLE` with the `docker exec … curl` command to run instead.
  - **Test a function:** runs a behaviour's CloudFront Function (development stage) on a made-up viewer event and shows its output.
  - **Invalidations:** create one (up to 15 paths) and follow it to `Completed`.
  - **Edit:** enabled, and geo restriction (none, allow list, block list), sent with the `ETag`; a change made meanwhile gives 409 `DISTRIBUTION_BUSY`.
- **Architecture designer:** the **CloudFront distribution** kind (`cdn`), with one option: the price class (`PriceClass_100`, North America and Europe, by default; `PriceClass_200`; `PriceClass_All`).
  - **Connections:** a distribution's **origins** are buckets and load balancers. The first one answers by default; each other one answers `/<its name>/*`.
  - **Its Terraform:** the distribution, tagged `Name` (a distribution has no name otherwise), HTTP redirected to HTTPS, the default certificate, no geo restriction. A bucket origin gets an origin access control, the CachingOptimized policy, GET and HEAD, and a bucket policy that lets only the design's distributions read (`AWS:SourceArn`); a bucket as the first origin makes `index.html` the default root object. A load balancer origin is reached over HTTP on its listener port, with CachingDisabled and AllViewer, and all methods.
  - **Checks:** a distribution needs an origin, and a load balancer origin must be internet-facing.
  - A parameter can hold a distribution's domain name.
- **Resources by tag:** both APIs read distributions with `ListDistributions` and `ListTagsForResource`, since the tagging API leaves them out. A distribution's ID is its CloudFront ID; its name comes from its `Name` tag.
- **Diagram:** an **origin** line to each origin, labelled with the behaviour that uses it ("origin" for the default, "origin /path/*" for the others). A bucket is found by its origin domain (`<bucket>.s3[.<region>].amazonaws.com`), a load balancer by its DNS name.
- **Open as a design:** the distribution's fact is its price class and domain name. A price class the designer doesn't list becomes `PriceClass_All`, with a note. Origins become connections, the default one first. A parameter whose value is the domain name refers to it.
- **Cost tab:** **not priced.** CloudFront is paid per GB out and per request at each edge location, and AWS's regional price files, which the console reads, don't hold those prices.

## 6. Practical rules
1. Use the emulator to check that the bucket stays private and that only the distribution reads it: the distribution's page says which origin is refused and gives the statement.
2. Invalidate after a deploy anyway: on AWS the old copy stays cached, even though the emulator serves the new one.
3. Empty the origin bucket before `terraform destroy`.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon CloudFront developer guide](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/), [origin access control](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html), [managed cache policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html)
- Our probe scripts (AWS CLI v2, curl, Terraform), 2026-12-04
