Servers in private subnets still need to reach out: to download patches, call a partner's API, or reach an AWS service. And administrators need a way in. This lesson covers both directions.

## NAT gateway

A **NAT gateway** lets instances in private subnets start connections to the internet, while nothing on the internet can start a connection to them. You create it in a **public subnet** with an Elastic IP, and point the private route table's `0.0.0.0/0` route at it.

What the exam expects you to know:

- **It is zonal.** A NAT gateway lives in one Availability Zone (redundant inside it). If every private subnet uses one NAT gateway and its zone fails, the other zones lose outbound access. For high availability, create **one NAT gateway per zone** and give each zone's private subnets a route to their own zone's gateway. That also avoids cross-zone data charges.
- **It scales by itself:** 5 Gbps, growing automatically to 100 Gbps.
- **You can't attach a security group to it.** Control traffic with the security groups of the instances behind it, and with the network ACL of its subnet.
- **It costs** an hourly charge plus a charge for **every GB it processes** (both about $0.045 in US Regions). Heavy traffic to S3 or DynamoDB through a NAT gateway is a classic cost trap: use a gateway endpoint instead (lesson 4).
- **Private NAT gateways** (no Elastic IP) translate addresses toward other VPCs or on-premises networks, for example when ranges overlap.

### Regional NAT gateway (November 2025)

AWS added a **regional availability mode**. A regional NAT gateway spans zones by itself: it needs no public subnet, follows your workloads into new zones, and one gateway ID serves every private subnet. It is billed per hour for each zone it runs in. Zonal mode is still needed for private NAT. The exam guide predates it, so expect questions written for zonal gateways: "one NAT gateway per Availability Zone" is still the answer they look for.

## NAT gateway or NAT instance

A **NAT instance** is an EC2 instance that you configure to do NAT. It's the older way, and the exam uses it as a distractor.

| | NAT gateway | NAT instance |
|---|---|---|
| Managed by | AWS | You: patches, failover scripts, sizing |
| Availability | Redundant within its zone | One instance, unless you build failover |
| Bandwidth | 5 to 100 Gbps, automatic | That of the instance type |
| Security groups | Not supported | Supported |
| Use as a bastion, port forwarding | No | Yes |
| Must disable | — | The **source/destination check** on the instance, or it drops traffic not addressed to itself |

Choose the NAT gateway unless the question demands something only an instance does (port forwarding, a very small budget with low traffic).

## IPv6: egress-only internet gateway

IPv6 addresses are globally unique, so they are **public by default**: there is no NAT in the usual sense. To let instances reach the internet over IPv6 while blocking connections from it, route `::/0` to an **egress-only internet gateway**. It is stateful, free (you pay for data transfer), and IPv6 only. For IPv4, the answer is still a NAT gateway.

**Trap:** "Private instances with IPv6 must reach the internet, but must not be reachable from it." A NAT gateway is for IPv4; the answer is an egress-only internet gateway.

A VPC can be dual-stack (IPv4 and IPv6) or have IPv6-only subnets. Running out of private IPv4 addresses in a subnet is solved with a new subnet or an extra VPC range, not with IPv6 alone, unless the workload can run IPv6-only.

## Getting in: bastions and their replacements

| Option | How it works | When |
|---|---|---|
| **Bastion host** | A hardened instance in a public subnet; you SSH to it, then on to private instances | Older designs. You must patch it, open port 22 to it, and pay for its public IP |
| **Systems Manager Session Manager** | The agent on the instance opens an outbound connection to Systems Manager (through a NAT gateway or interface endpoints); you get a shell through the console or CLI | The usual answer: no inbound port, no bastion, no SSH keys, sessions logged |
| **EC2 Instance Connect Endpoint** | An endpoint in your VPC that lets you SSH to private instances by their private IP, with access controlled by IAM | When you need SSH itself, with no public IP and no bastion. No extra charge |

For a bastion, the security group of the private instances allows SSH **from the bastion's security group**, and the bastion's group allows SSH only from the company's address range.

**Trap:** "Administrators need shell access to private instances with the least operational overhead and no open inbound ports." That's Session Manager, not a bastion host.
