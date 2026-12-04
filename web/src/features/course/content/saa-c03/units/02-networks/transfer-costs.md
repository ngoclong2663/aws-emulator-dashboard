Task 4.4 of the exam is about network costs. Most of them come from a few rules about **where data goes**, plus the hourly and per-GB charges of the gateways in the path.

## Where data goes

| Data moving | Charged? |
|---|---|
| **Into AWS** from the internet | Free |
| Within one Availability Zone, over **private** IPs | Free |
| **Between Availability Zones** in one Region | Yes, in **each direction** (about $0.01 per GB each way) |
| Between instances in one Region over **public** or Elastic IPs | Yes, like cross-zone traffic, even in the same zone |
| **Between Regions** | Yes, per GB out of the source Region, at a rate that depends on the two Regions |
| **Out to the internet** | Yes, the highest rate, in tiers that fall with volume. The first 100 GB a month, across all services, are free |
| From an AWS origin (S3, a load balancer, EC2) **to CloudFront** | Free |
| Out to the internet **through CloudFront** | Charged at CloudFront's rates, often lower than serving from the Region, and cached content leaves the origin only once |
| **Into AWS over Direct Connect** | Free; data out over Direct Connect costs less than out to the internet |

Two consequences the exam likes:

- **Multi-AZ isn't free.** Application servers in two zones talking to a database in one zone pay cross-zone charges on half the traffic. That's usually worth it for availability, but chatty components (a cache and its clients, a broker and its consumers) are better kept in the same zone when the requirement allows. Replication between an RDS primary and its Multi-AZ standby isn't charged.
- **Use private IPs** between instances. Talking to a neighbour's public IP costs money and leaves the VPC path.

## Gateways in the path

| Path | What you pay |
|---|---|
| Internet gateway | Nothing for the gateway; data out to the internet as above |
| **NAT gateway** | Per hour, plus **per GB processed**, plus the data transfer itself |
| **Gateway endpoint** (S3, DynamoDB) | Nothing |
| Interface endpoint | Per hour per zone, plus per GB |
| VPC peering | Nothing for the connection; cross-zone or cross-Region data as above |
| Transit gateway | Per attachment per hour, plus per GB processed |
| Site-to-Site VPN | Per connection hour, plus data out |
| Direct Connect | Per port hour, plus data out (at Direct Connect rates) |
| Public IPv4 address | $0.005 an hour each, in use or idle |

## Patterns that save money

| Situation | Cheaper design |
|---|---|
| Private instances read terabytes from S3 or DynamoDB through a NAT gateway | Add a **gateway endpoint**: free, and the NAT gateway stops processing that traffic |
| Each zone's private subnets send traffic to a NAT gateway in another zone | One NAT gateway per zone, routed locally: no cross-zone charges, and no single point of failure |
| A website serves the same images and files to users worldwide from EC2 or S3 | **CloudFront** in front: origin-to-CloudFront transfer is free, edge rates are lower, and cached content isn't fetched again |
| Users upload large files to a bucket from far away | **S3 Transfer Acceleration** speeds it up (it costs extra); upload straight to S3 with presigned URLs instead of through your servers |
| Large, steady transfers between a data centre and AWS every month | **Direct Connect**: lower and predictable data-out rates, consistent bandwidth |
| Many public IPv4 addresses on servers | Servers in private subnets behind one load balancer; IPv6 where clients support it |

**Trap:** "Reduce the NAT gateway's data processing charges for traffic to S3." Bigger or more NAT gateways don't help; a NAT instance shifts the work onto you. The answer is a gateway endpoint for S3.

**Trap:** a cheaper design that breaks a requirement is wrong. Removing the second zone's NAT gateway saves an hourly charge, but if the question asks for high availability, it isn't the answer.

## The whole unit in one table

| Requirement | Choose |
|---|---|
| Servers that call out but take no calls in | Private subnet + NAT gateway (one per zone) |
| Outbound-only internet over IPv6 | Egress-only internet gateway |
| Shell access with no inbound ports | Systems Manager Session Manager |
| Allow the app tier only | Security group referencing the app tier's group |
| Block an IP range | Network ACL deny rule |
| See why traffic is rejected | VPC Flow Logs |
| Private S3 or DynamoDB access, no cost | Gateway endpoint |
| Private access to other AWS services, or to S3 from on-premises | Interface endpoint |
| Offer a service to many VPCs, overlapping ranges | PrivateLink |
| Connect a few VPCs | Peering (not transitive) |
| Connect many VPCs and sites | Transit Gateway |
| Encrypted office link, fast to set up | Site-to-Site VPN |
| Consistent, private, high bandwidth | Direct Connect (weeks to set up) |
| Remote users | Client VPN |
