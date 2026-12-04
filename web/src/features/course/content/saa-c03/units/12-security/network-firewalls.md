Security groups and network ACLs (unit 2) filter by address, port and protocol. Some requirements go further: inspect packet contents, allow outbound traffic only to approved domain names, or apply the same rules in 200 accounts. That's **AWS Network Firewall** and **AWS Firewall Manager**.

## Which layer blocks what

| Control | Where | Filters on | Stateful |
|---|---|---|---|
| Security group | Each network interface | Ports, protocols, CIDRs, other security groups; allow rules only | Yes |
| Network ACL | Each subnet | Ports, protocols, CIDRs; allow and deny, numbered rules | No |
| **Route 53 Resolver DNS Firewall** | DNS queries from the VPC | Domain names in DNS queries | |
| **AWS Network Firewall** | Firewall endpoints in the VPC, by routing | Full packets: 5-tuple, domain names (TLS SNI, HTTP host), protocols on any port, intrusion signatures | Yes (and stateless rules) |
| **AWS WAF** | CloudFront, ALB, API Gateway… | HTTP requests: headers, paths, bodies, rates | |

**Trap:** "block a single known malicious IP address from reaching the subnet" is a network ACL deny rule: security groups can't deny. "Block outbound traffic to all domains except a list" is Network Firewall (or DNS Firewall for DNS lookups). "Block SQL injection" is WAF.

## AWS Network Firewall

Network Firewall is a managed, stateful network firewall and **intrusion detection and prevention** service for VPCs. It scales automatically and is highly available within each zone you deploy it to.

How it's built:

1. Create a **firewall subnet** in each Availability Zone, used only by the firewall. A firewall endpoint can't filter traffic of its own subnet.
2. Create the **firewall** with a **firewall policy** made of **rule groups**.
3. Change **route tables** so traffic passes through the firewall endpoint. For internet traffic, the internet gateway's ingress route table sends traffic for the public subnets to the endpoint, and the public subnets' default route points to the endpoint instead of the internet gateway.

| Rules | What they do |
|---|---|
| Stateless | Per packet, like a network ACL, evaluated first (classic policies) |
| Stateful | Per flow: domain allow and deny lists, 5-tuple rules, and **Suricata-compatible** IPS rules, plus AWS managed threat signatures |
| TLS inspection | Decrypts, inspects and re-encrypts traffic, with certificates from ACM |

For many VPCs, the common design is a central **inspection VPC** attached to a **Transit Gateway**, so every VPC's north-south and east-west traffic passes one firewall. Network Firewall can also be attached directly to a Transit Gateway.

Firewall endpoints are billed per hour per zone plus per GB processed, so a firewall isn't the low-cost answer for a single small VPC that only needs port filtering.

**Trap:** traffic must be **routed** through the endpoint. A firewall with untouched route tables inspects nothing.

## AWS Firewall Manager

**Firewall Manager** applies security rules across all accounts of an **AWS Organization** from one administrator account, and applies them automatically to new accounts and new resources.

Prerequisites: the organization with all features, a Firewall Manager administrator account, and **AWS Config** turned on in each account and Region it manages.

| Policy type | What it applies |
|---|---|
| AWS WAF | Web ACLs and rule groups on ALBs, CloudFront, API Gateway… in every account |
| Shield Advanced | Protection for chosen resources (no extra Firewall Manager charge for Shield Advanced subscribers) |
| Security groups | Common security groups attached everywhere, audits of over-permissive rules, cleanup of unused groups |
| Network ACLs | Required first and last rules in every subnet's ACL |
| Network Firewall | Firewalls and policies deployed into VPCs across accounts |
| Route 53 Resolver DNS Firewall | Domain block lists for every VPC |
| Third-party firewalls | Marketplace firewalls managed the same way |

**Trap:** "the security team must enforce the same WAF rules on every ALB in every account, including accounts created later" is **Firewall Manager**. Writing a CloudFormation template for each account doesn't cover new resources automatically, and AWS Config alone only reports.

## Logging network traffic

| Need | Service |
|---|---|
| Which connections were accepted or rejected (metadata, not contents) | **VPC Flow Logs** to CloudWatch Logs, S3 or Firehose |
| A copy of the packets themselves for analysis | **Traffic Mirroring** to an appliance |
| What the firewall allowed and blocked | Network Firewall alert and flow logs |
| Which HTTP requests WAF blocked | WAF logs |
