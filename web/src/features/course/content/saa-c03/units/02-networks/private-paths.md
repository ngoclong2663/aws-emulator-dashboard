Traffic between your VPC and an AWS service, another VPC or another company doesn't have to cross the internet. This lesson covers the private paths and when each one is the answer.

## VPC endpoints for AWS services

By default, an instance reaches S3 or SQS at their public endpoints: through an internet gateway, or from a private subnet through a NAT gateway. A **VPC endpoint** gives a private path instead.

| | **Gateway endpoint** | **Interface endpoint** (PrivateLink) |
|---|---|---|
| Services | **S3 and DynamoDB only** | Most AWS services (S3 and DynamoDB too), and services from other accounts |
| How it works | A route in the route tables you choose: destination is the service's **prefix list** (`pl-…`), target is the endpoint | A network interface with a private IP in each subnet you choose; DNS resolves the service name to it |
| Cost | **Free** | Per hour per zone, plus per GB |
| Reachable from on-premises, a peered VPC in another Region, or through a transit gateway | **No**: only from inside its VPC | **Yes** |
| Security | Endpoint policy | Endpoint policy and a security group |

Rules of thumb:

- Private instances move a lot of data to S3 or DynamoDB through a NAT gateway: add a **gateway endpoint**. It costs nothing and removes the NAT gateway's per-GB charge for that traffic.
- On-premises servers must reach S3 privately over Direct Connect or VPN: an **interface endpoint** for S3, because a gateway endpoint can't be used from outside the VPC.
- An instance in a subnet with no internet route must call SQS, Secrets Manager or Systems Manager: an **interface endpoint** for each service.

**Endpoint policies** limit what can be done through the endpoint (for example, only one bucket). From the other side, a **bucket policy** can refuse any request that doesn't arrive through your endpoint, with the condition `aws:SourceVpce` (or `aws:SourceVpc` for the whole VPC). Behind an endpoint, `aws:SourceIp` no longer sees the public address, so use those conditions instead.

```tryit
{
  "title": "A gateway endpoint for S3",
  "href": "/vpc",
  "steps": [
    "Open the VPC `course-net` from the previous lesson's Try it (or create it again with the **3-tier** template). Copy its ID from **Details**, and the ID of the route table `course-net-private` from **Route tables**.",
    {
      "text": "In a shell pointed at the emulator (see the lesson *This course and the emulator*), create a gateway endpoint for S3 on the private route table. Replace the two IDs with yours:",
      "code": "VPC=vpc-0123456789abcdef0\nRT=rtb-0123456789abcdef0\naws ec2 create-vpc-endpoint --vpc-id \"$VPC\" --vpc-endpoint-type Gateway \\\n  --service-name com.amazonaws.us-east-1.s3 --route-table-ids \"$RT\""
    },
    "Refresh the page and open **Gateways and endpoints**: the endpoint is listed with the service `com.amazonaws.us-east-1.s3` and the type `Gateway`.",
    "On AWS, the route table `course-net-private` now also holds a route whose destination is the S3 prefix list (`pl-…`) and whose target is the endpoint. Open **Route tables**: the emulator adds it too, and the route shows **Endpoint** under **Goes to**."
  ],
  "note": "The emulator creates the endpoint as available and adds the prefix-list route, as on AWS (measured 2026-12-04). It doesn't carry traffic, so it can't show the private path itself."
}
```

## PrivateLink for your own services

**AWS PrivateLink** also lets you offer *your* service to other VPCs and accounts. The provider puts a **Network Load Balancer** (or a Gateway Load Balancer, for appliances) in front of the service and creates an **endpoint service**; each consumer creates an interface endpoint in its own VPC.

- Traffic flows one way: consumers connect to the service, never the reverse.
- **Overlapping CIDR ranges don't matter**, because no routes are exchanged.
- The consumer sees one service, not the provider's whole network.
- A provider can make the service available to consumers in other Regions.

**Trap:** "A SaaS company must expose one API to hundreds of customer VPCs, some with overlapping ranges." Peering fails on overlaps and exposes whole networks. The answer is PrivateLink.

## VPC peering

A **peering connection** joins two VPCs (same or different account, same or different Region) so they talk over private IPs.

- **No overlapping ranges.**
- **Not transitive.** If A peers with B and B with C, A can't reach C through B. Each pair needs its own connection.
- **No edge-to-edge routing.** A peered VPC can't use the other VPC's internet gateway, NAT gateway, VPN, Direct Connect or gateway endpoint.
- Both sides add routes to the other's range.
- No hourly charge. Data within one zone over peering is free; across zones or Regions it is billed.

Good for a few VPCs. With many, the number of connections grows quickly (10 VPCs fully meshed need 45).

## AWS Transit Gateway

A **transit gateway** is a regional hub. VPCs, Site-to-Site VPN connections, Direct Connect gateways and other transit gateways (in other Regions, by peering) **attach** to it, and its route tables decide which attachments can reach which.

- **Transitive by design:** every spoke reaches the others through the hub, if the routes allow it. Separate route tables keep, for example, production and development apart.
- Share it with other accounts through **Resource Access Manager**.
- One VPN or Direct Connect connection to the hub serves every attached VPC.
- Up to 100 Gbps per VPC attachment per zone. **ECMP** over several VPN tunnels gives more VPN bandwidth.
- Costs: per attachment per hour, plus per GB processed.

| Need | Choose |
|---|---|
| Two or three VPCs, lowest cost | Peering |
| Dozens of VPCs and on-premises networks, central routing | Transit Gateway |
| One service offered to many VPCs, overlapping ranges | PrivateLink |
| Private access to S3 or DynamoDB from inside the VPC | Gateway endpoint |
