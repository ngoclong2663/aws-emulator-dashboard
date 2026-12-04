Inside a VPC, DNS just works: every VPC has a resolver at its range's base address plus two (`10.0.0.2` in `10.0.0.0/16`). The exam asks what happens when names must resolve **between** a VPC and a data centre.

## The VPC's resolver

AWS calls it **Route 53 VPC Resolver** (older material says *Route 53 Resolver*; AWS renamed it when it added a separate Global Resolver). By default it answers:

- the VPC's own names (an instance's private DNS name),
- records in **private hosted zones** associated with the VPC,
- public names, by looking them up on the internet.

It can't be reached from outside the VPC, and it knows nothing about names that only your data centre's DNS servers hold. Two kinds of endpoint fix that.

## Resolver endpoints

| Endpoint | Direction | Use |
|---|---|---|
| **Inbound endpoint** | Data centre → VPC | On-premises DNS servers **forward** queries for AWS names (a private hosted zone, such as `aws.example.com`) to the endpoint's IP addresses in your VPC |
| **Outbound endpoint** | VPC → data centre | With a **forwarding rule** ("send `corp.example.com` to `192.168.10.10`"), the resolver forwards those queries to your DNS servers |

- Each endpoint is a set of network interfaces in your VPC, in at least two Availability Zones for availability.
- Queries travel over your private connection: **Site-to-Site VPN or Direct Connect**.
- **Forwarding rules** can be shared with other accounts through **Resource Access Manager**, so one set of outbound endpoints in a shared-services VPC serves the whole organization.
- Endpoints are billed per network interface per hour, plus per query.

**Trap:** "EC2 instances must resolve names hosted on the company's on-premises DNS servers." That's an **outbound** endpoint with a forwarding rule. "On-premises servers must resolve records in a private hosted zone" is an **inbound** endpoint. Remember the direction from the VPC's point of view: inbound queries come *in* to AWS.

**Trap:** running your own DNS forwarders on EC2 also works, but it's more to patch and keep available. "LEAST operational overhead" points to Resolver endpoints.

## Other features worth knowing

- **Route 53 Resolver DNS Firewall** filters the DNS queries that leave your VPCs: block lists, allow lists, and protection against data being smuggled out over DNS. Security groups and network ACLs can't filter traffic to the VPC's resolver.
- **Resolver query logging** records the DNS queries made from your VPCs, to CloudWatch Logs, S3 or Firehose.
- A private hosted zone must be **associated** with every VPC that needs its records, including VPCs in other accounts. Peering a VPC isn't enough: the peer can't use the other VPC's resolver.

## Choosing

| Requirement | Choose |
|---|---|
| Names for your own services, visible only inside your VPCs | Private hosted zone |
| VPC resources resolve on-premises names | Outbound endpoint + forwarding rule |
| On-premises resources resolve private hosted zone names | Inbound endpoint (on-premises DNS forwards to it) |
| Many accounts share the same hybrid DNS setup | Endpoints in one VPC, rules shared with Resource Access Manager |
| Block lookups of known bad domains from your VPCs | Resolver DNS Firewall |
