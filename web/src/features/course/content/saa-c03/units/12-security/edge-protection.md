Traffic from the internet reaches you through CloudFront, a load balancer or API Gateway. Three services protect that front door: **ACM** gives it TLS certificates, **AWS WAF** filters HTTP requests, and **AWS Shield** absorbs DDoS attacks.

## AWS Certificate Manager (ACM)

ACM issues and renews TLS certificates and deploys them to integrated services.

| Fact | Detail |
|---|---|
| Price | Public certificates are free when used with integrated services: Elastic Load Balancing, CloudFront, API Gateway, App Runner, Amplify, Elastic Beanstalk and others |
| Validation | **DNS validation** (a CNAME record; with Route 53 one click, and renewal is automatic while the record stays) or email validation |
| Renewal | Managed automatically for certificates in use |
| Region | The certificate must be in the same Region as the load balancer or API. For **CloudFront**, it must be in **us-east-1** |
| Private certificates | **AWS Private CA** issues certificates for internal names |
| Validity | Public certificates are now valid for 198 days (older material says 13 months), following CA/Browser Forum rules that keep shortening lifetimes |

Older material says a public ACM certificate can't be exported, so a certificate for an EC2 instance's own web server had to come from elsewhere. Since June 2025, ACM can issue **exportable public certificates**, for a fee, to install anywhere. Certificates used through integrated services stay free and their private key is never exposed.

**Trap:** "HTTPS for an ALB, with the LEAST management of certificate renewal" is an ACM certificate on the ALB's HTTPS listener. The load balancer terminates TLS, so the instances don't need certificates.

## AWS WAF

**AWS WAF** is a web application firewall: it inspects HTTP(S) requests at layer 7 and allows, blocks, counts, or challenges them (CAPTCHA, silent challenge). You attach a **web ACL** (the console now calls it a *protection pack*) to a resource. Each resource has at most one.

| Can protect | Can't protect |
|---|---|
| CloudFront distributions, Application Load Balancers, API Gateway REST APIs, AppSync GraphQL APIs, Cognito user pools, App Runner services, Verified Access instances, Amplify apps | Network Load Balancers, EC2 instances directly, anything that isn't HTTP |

A web ACL holds **rules**, evaluated in priority order:

| Rule type | Example |
|---|---|
| **Managed rule groups** | AWS or Marketplace sets: common exploits (OWASP Top 10), SQL injection, known bad inputs, IP reputation lists, Bot Control, account takeover prevention |
| Match rules | Block a header, a URI path, a body containing a SQL injection or cross-site scripting pattern, a size limit |
| **IP sets** | Allow or block lists of addresses |
| **Geographic match** | Block or allow countries (CloudFront geo restriction does this too) |
| **Rate-based rules** | Block an IP address (or a key such as a header or session) that sends more than N requests in a window. The limit can be as low as 10 requests (older material says 100), over 1, 2, 5 or 10 minutes |

**Trap:** "block a SQL injection attack against an application behind an NLB" can't be done with WAF on the NLB. Put an ALB or CloudFront in front, or use a third-party appliance.

**Trap:** "the application is being flooded with HTTP requests from a few addresses" is a **rate-based rule** in WAF. Security groups can't block by request rate, and network ACLs need you to know each address.

## AWS Shield

| | Shield Standard | Shield Advanced |
|---|---|---|
| Price | Free, on for everyone | A monthly fee per organization with a one-year commitment, plus data transfer |
| Protects against | Common layer 3 and 4 attacks (SYN floods, UDP reflection) on all AWS resources | Larger and layer 7 attacks, with detailed detection and automatic application-layer mitigation (it writes WAF rules for you) |
| Resources | Everything | Those you add: CloudFront distributions, Route 53 hosted zones, Global Accelerator accelerators, Elastic IP addresses (and so EC2 instances and NLBs), ALBs, Classic Load Balancers |
| Extras | | The **Shield Response Team** (with Business or Enterprise Support), proactive engagement, **cost protection** (credits for scaling charges caused by an attack), standard WAF fees covered for protected resources |

**Trap:** "protect against DDoS at no extra cost" is Shield Standard, which you already have. "24/7 access to AWS DDoS experts" or "refund of scaling costs during an attack" is Shield Advanced.

### DDoS-resilient architecture

Services are part of the answer, but so is the shape of the architecture: serve through **CloudFront** and **Route 53**, which spread at AWS's edge; keep origins behind a load balancer and Auto Scaling; allow only CloudFront to reach the origin (an origin access control for S3, the CloudFront managed prefix list in the ALB's security group); and add WAF rate-based rules.
