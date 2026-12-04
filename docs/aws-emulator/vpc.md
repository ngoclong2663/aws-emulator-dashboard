# Amazon VPC in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3. Lines marked **measured** come from our own probes. Fidelity numbers come from that release's `scores.json.gz`.

## 1. What a VPC is, in one minute

A VPC is your private network in AWS:

- a **CIDR range** (for example `10.20.0.0/16`), split into **subnets**, each in one Availability Zone;
- **route tables** decide where traffic leaves a subnet. A subnet with a `0.0.0.0/0` route to an **internet gateway** is *public*; one that routes through a **NAT gateway** (or nowhere) is *private*;
- **security groups** are stateful firewalls on resources (allow rules only). **Network ACLs** are stateless allow and deny rules on subnets;
- **VPC endpoints** reach AWS services (such as S3) without the internet.

A classic three-tier layout: public subnets for the load balancer, private subnets for the app, isolated subnets for the database, across two or three Availability Zones.

## 2. How the API works

VPC is part of the **EC2 API** (query protocol, XML): `CreateVpc`, `CreateSubnet`, `CreateRouteTable`, `CreateRoute`, `AssociateRouteTable`, `CreateInternetGateway` + `AttachInternetGateway`, `CreateNatGateway`, `CreateSecurityGroup` + `AuthorizeSecurityGroupIngress`, `CreateVpcEndpoint`, and the matching `Describe*` calls, which take `Filters` such as `vpc-id`. Deleting goes in reverse order. `DeleteVpc` fails with `DependencyViolation` while anything is still inside.

## 3. What AWS Emulator gives you

- **Fidelity:** about **75%** of VPC-related EC2 checks pass (513 of 682). For EC2 as a whole, 1,298 of 1,816 pass. Failures: default-VPC setup details, VPC peering, network interfaces, IPAM, and error precedence.
- **Nothing runs and no traffic flows.** VPC resources are records: rules and routes are stored and returned, never enforced.

| Area | Result (measured) |
|---|---|
| Starting state | A default VPC `172.31.0.0/16` (`IsDefault: true`) and six Availability Zones `us-east-1a`–`f` |
| CIDR validation | **Real**: an overlapping subnet → `InvalidSubnet.Conflict`; outside the VPC → `InvalidSubnet.Range` |
| Subnets | Created in the AZ you choose; `AvailableIpAddressCount` is realistic (251 in a /24) |
| Defaults on CreateVpc | Main route table with the `local` route, a `default` security group, and a network ACL |
| Routing | Internet gateway attach, custom route tables, `0.0.0.0/0 → igw-…`, and subnet associations work |
| Security groups | Ingress and egress rules stored; `DescribeSecurityGroupRules` lists them (the default egress allow-all included) |
| NAT gateway, Elastic IP | `pending` → `available` in about 2 s; `deleting` → `deleted` in about 2 s. The NAT has an Elastic IP but `DescribeNetworkInterfaces` doesn't list its interface |
| CIDR details | Host bits are cleared (`10.0.0.5/16` → `10.0.0.0/16`). `InvalidSubnet.Range` means outside the VPC **or** not /16–/28. A second VPC range works, and subnets can use it |
| Changing a subnet's route table | Associating again → `Resource.AlreadyAssociated`; use `ReplaceRouteTableAssociation` |
| Deleted gateway | Its routes stay as `blackhole` |
| Detaching an internet gateway | Succeeds even while a NAT gateway with a public IP uses the VPC: check the order yourself |
| Security groups | Duplicate group or rule, unknown peer group and bad ports are rejected. Groups that reference each other can't be deleted (`DependencyViolation`): revoke the rules first. `default` → `CannotDelete` |
| **No network interface, so nothing keeps the network** (measured, once active) | RDS, Aurora, DocumentDB, Neptune, EFS, transit gateway attachments, ElastiCache serverless caches, OpenSearch, Redshift, EKS, MSK, MQ, MemoryDB, DAX, FSx, API Gateway VPC links. **The emulator deletes the subnet under them; AWS refuses.** The console refuses for the first seven, and warns about the others: no API lists them by VPC (Cloud Control only knows what it created itself) |
| Protected, as on AWS | Lambda, ElastiCache clusters and replication groups, ECS tasks, Route 53 Resolver endpoints |
| Load balancers, standalone network interfaces | They keep the subnet and VPC from being deleted. The console refuses before deleting anything, and lists them |
| Instances | Keep their subnet and VPC from being deleted. Terminated ones drop out of `vpc-id` filters |
| Missing resources | One code per type: `InvalidVpcID.NotFound`, `InvalidRouteTableID.NotFound`, `InvalidGroup.NotFound`… |
| VPC endpoint (S3 gateway) | Created as `available` |
| Delete with dependencies | `DependencyViolation`, as on AWS; deleting in reverse order works |
| IDs | Predictable: `vpc-000000000000000a9`, `subnet-…b1` |

### NAT gateway
A **NAT gateway** sits in a public subnet with an **Elastic IP**. Private subnets send their internet traffic to it with a `0.0.0.0/0` route, so their instances reach out while nothing outside can reach in. On AWS it is billed by the hour and by the GB, even when idle. Measured on 2026-12-04 with Terraform (provider 5.x) and the AWS CLI v2:

| Area | Result (measured) |
|---|---|
| Terraform | `aws_eip` (`domain = "vpc"`), `aws_nat_gateway` in the first public subnet, and a private route table with `0.0.0.0/0 → nat-…` apply, re-plan with **no changes**, and destroy. The gateway took 1 s to create and 10 s to destroy |
| State | `available`, connectivity type `public` |
| Elastic IP | A public address such as `54.0.0.2` |
| Tagging API | Finds the NAT gateway and its Elastic IP |
| **A deleted NAT gateway** | **EC2 keeps listing it for a while**, in state `deleting` or `deleted`, with its tags, and the tagging API keeps returning it (AWS also shows deleted NAT gateways for about an hour). **The console leaves those out** of Resources by tag, its diagram, design and cost |
| Traffic | None flows, as for every VPC resource here: test reachability on AWS |

**In the console:**
- **Architecture designer:** the **NAT gateway** kind (`nat`), with one option, "One in each zone". Without it, one NAT gateway in the first zone's public subnet, and both private subnets go out through it; with it, one in each zone, and each private subnet goes out through its own zone's. Its Terraform: the Elastic IPs, the NAT gateways (after the internet gateway), a private route table per gateway with `0.0.0.0/0` to it, and the private subnets' associations. A design holds one NAT gateway component. A function in the VPC that uses services outside it (queues, tables, buckets…) gets a warning when the design has no NAT gateway: it works in the emulator, but on AWS it needs one (or a VPC endpoint).
- **Resources by tag:** the NAT gateway and its Elastic IP come from the tagging API. The **diagram** places the gateway in its subnet.
- **Open as a design:** every tagged NAT gateway becomes one component, named after the first without its `-a` or `-b`; two or more mean "one in each zone". Their Elastic IPs are folded in.
- **Cost tab:** NAT gateway hours, plus data processed per GB (per use); each Elastic IP's public IPv4 hours.

## 4. Using it

```bash
VPC=$(aws ec2 create-vpc --cidr-block 10.20.0.0/16 --query Vpc.VpcId --output text)
aws ec2 create-subnet --vpc-id $VPC --cidr-block 10.20.1.0/24 --availability-zone us-east-1a
aws ec2 describe-route-tables --filters Name=vpc-id,Values=$VPC
```

Terraform, CDK and CloudFormation can create the same resources against the emulator: point their AWS endpoint at `https://127.0.0.1:9297`.

## 5. Practical rules
1. Use the emulator to check that your network code produces the subnets, routes and rules you expect, not to test connectivity.
2. Test reachability (security groups, NACLs, NAT) on real AWS.
3. Delete in reverse order: endpoints → NAT gateways (then release their Elastic IPs) → custom route tables → security groups → internet gateways → subnets → VPC.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon VPC user guide](https://docs.aws.amazon.com/vpc/latest/userguide/)
- Our probe scripts (JS SDK v3 and AWS CLI v2, emulator 1.0.635), 2026-11-27 and 2026-11-30; the NAT gateway with Terraform, 2026-12-04
