A **VPC** is your own private network in one AWS Region. Everything else in this unit is a part of it, or a way in or out of it.

## Addresses

A VPC has an IPv4 range written in **CIDR** notation, such as `10.0.0.0/16`. The number after the slash is how many bits are fixed: a `/16` holds 65,536 addresses, a `/24` holds 256, a `/28` holds 16.

- A VPC range, and a subnet range, can be from `/16` (largest) to `/28` (smallest).
- Use private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) and plan them so they **don't overlap** with your other VPCs or your data centre. Peering and most hybrid connections refuse or break on overlapping ranges, and a range can't be changed later.
- A VPC that runs out of space can take more ranges: up to 5 IPv4 ranges by default (the quota can be raised to 50).

## Subnets

A **subnet** is a slice of the VPC range in **one Availability Zone**. A subnet never spans zones, so a design that must survive the loss of a zone needs subnets in at least two zones.

In every subnet, AWS keeps **5 addresses**: the first four and the last. A `/24` gives you 251 usable addresses, not 256. A `/28` gives you 11.

**Trap:** "How many instances fit in a `/27`?" The answer is 27 (32 − 5), not 32.

## Routes decide what a subnet is

Each subnet uses one **route table**. Every route table has the `local` route, which lets everything in the VPC reach everything else in the VPC. What else it holds decides the subnet's type:

| Subnet type | Its `0.0.0.0/0` route goes to | Typical contents |
|---|---|---|
| **Public** | An **internet gateway** | Load balancers, NAT gateways, bastion hosts |
| **Private** | A **NAT gateway** (or nothing but internal routes) | App servers that call out but take no calls from the internet |
| **Isolated** | Nowhere | Databases |

"Public" is about routing, not a setting on the subnet. A subnet whose route table sends `0.0.0.0/0` to an internet gateway is public.

A subnet that doesn't name a route table uses the VPC's **main route table**. Keep the main table private, and give public subnets their own table, so a new subnet is never public by accident.

## Internet gateway and public addresses

An **internet gateway** is attached to the VPC. It is highly available and scales by itself, and it has no hourly charge. For an instance to be reachable from the internet, three things must be true:

1. Its subnet routes `0.0.0.0/0` to the internet gateway.
2. It has a **public IPv4 address** (assigned at launch) or an **Elastic IP address** (a fixed one you own until you release it).
3. Its security group (and the subnet's network ACL) allow the traffic.

A public IPv4 address that is assigned at launch changes when the instance stops and starts. An Elastic IP stays.

Since February 2024, AWS charges **$0.005 an hour for every public IPv4 address**, in use or idle, Elastic IPs included. Older material says an Elastic IP is free while attached. That is one more reason to keep servers in private subnets behind a load balancer.

## A three-tier VPC

The classic layout for the exam, in two or three zones:

- **Public subnets:** the internet-facing load balancer and the NAT gateways.
- **Private subnets:** the application servers, reachable only from the load balancer.
- **Isolated subnets:** the database, reachable only from the application servers.

```tryit
{
  "title": "A three-tier VPC and its route tables",
  "href": "/vpc",
  "steps": [
    "Press **Create VPC**. Enter the name `course-net` and the IPv4 range `10.0.0.0/16`, keep the template **3-tier**, and read the six ranges the dialog lists: two public, two private, two isolated, one of each per zone.",
    "Press **Create VPC**. The console opens the new VPC.",
    "On the **Subnets** tab, read the **Type** column: `public`, `private` and `isolated`. Each `/20` shows 4,091 free IPs: 4,096 minus the 5 that AWS keeps.",
    "Open **Route tables**. `course-net-public` sends `0.0.0.0/0` to an internet gateway, `course-net-private` sends it to a NAT gateway, and `course-net-isolated` has only the route inside the VPC.",
    "Open **Gateways and endpoints**: one NAT gateway, in `course-net-public-a`, with a public IP. The private subnets in both zones use it, so on AWS that zone is a single point of failure for their outbound traffic (see the next lesson).",
    "In the **Resource map**, select a subnet to trace where its traffic would go."
  ],
  "note": "The emulator stores the network and checks it (an overlapping subnet is refused, as on AWS), but it doesn't route or filter traffic. Delete the VPC with **Delete VPC** when you're done, or keep it for the next lessons."
}
```

## The default VPC

Each Region starts with a **default VPC** (`172.31.0.0/16`) with a public subnet in every zone, so an instance launched there gets a public address. It is handy for a test and wrong for most production designs.
