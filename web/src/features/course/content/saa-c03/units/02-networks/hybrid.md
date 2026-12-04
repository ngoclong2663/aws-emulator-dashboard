Most companies keep a data centre or offices for a while after they move to AWS. Three services connect them: two over the internet, one over a private line.

## AWS Site-to-Site VPN

An encrypted IPsec connection between your network and AWS, over the internet.

- **Customer gateway**: the AWS record of your side (your router's public IP and BGP number). **Customer gateway device**: the router or software itself.
- On the AWS side, a **virtual private gateway** (attached to one VPC) or a **transit gateway** (serves many VPCs).
- Each connection has **two tunnels**, to two different AWS endpoints. Configure both on your device, or a maintenance on the AWS side cuts you off.
- Up to **1.25 Gbps per tunnel**. Large bandwidth tunnels go up to **5 Gbps**, on a transit gateway (or Cloud WAN) only. On a transit gateway, **ECMP** spreads traffic over several tunnels for more.
- Routing is **static** or **dynamic (BGP)**. ECMP and automatic failover need BGP.
- Set up in minutes to hours. Billed per connection hour plus data out.
- **Accelerated VPN** sends the tunnels through Global Accelerator to the nearest edge location, for a steadier path. It needs a transit gateway.
- **VPN CloudHub**: several branch offices, each with its own VPN to one virtual private gateway, can reach each other through it (hub and spoke).

Its weakness is the internet: bandwidth and latency vary.

## AWS Client VPN

A managed remote-access VPN for **people**, not sites. Users run an OpenVPN-based client on their laptops and connect over TLS to a **Client VPN endpoint** associated with subnets in your VPC (or with a transit gateway).

- Authentication: **Active Directory** (through Directory Service), **SAML federation** (single sign-on), or **mutual certificates**.
- **Authorization rules** decide which user groups reach which networks; security groups apply too.
- Through the VPC, users can reach peered VPCs, on-premises networks over Site-to-Site VPN or Direct Connect, and the internet if you route it. **Split tunnel** sends only AWS-bound traffic through the VPN.
- Billed per subnet association hour and per connection hour.

**Trap:** "Remote employees must reach private resources in a VPC from home." That's Client VPN, not Site-to-Site VPN, which connects networks, not individual devices.

## AWS Direct Connect

A **private, dedicated network connection** from your network to AWS, through a Direct Connect location (a colocation facility). Traffic doesn't cross the internet, so bandwidth and latency are consistent.

| | Dedicated connection | Hosted connection |
|---|---|---|
| Ordered from | AWS | An AWS Direct Connect Partner |
| Speeds | 1, 10, 100 or 400 Gbps | 50 Mbps to 25 Gbps |

**It takes weeks**, not hours: AWS provisions a port, then you or a partner order a cross connect or a circuit to the location. A question that needs connectivity *this week* is answered with a VPN, possibly as a bridge until Direct Connect is ready.

### Virtual interfaces

On the connection you create **virtual interfaces** (VIFs):

| VIF | Reaches |
|---|---|
| **Private** | One VPC through its virtual private gateway, or several through a **Direct Connect gateway** |
| **Public** | AWS public endpoints (S3, DynamoDB, any public AWS IP) over the private line |
| **Transit** | Transit gateways, through a Direct Connect gateway |

A **Direct Connect gateway** is a global resource: one connection in one location can reach VPCs in any Region (except China).

### Encryption

Direct Connect is private, but it isn't IPsec-encrypted. To encrypt:

- **MACsec** encrypts the link between your router and the AWS device, on dedicated 10, 100 and 400 Gbps connections.
- Or run a **Site-to-Site VPN over Direct Connect** (over a public VIF, or a private IP VPN over a transit VIF): encryption end to end, with Direct Connect's steady path.

### Resilience

One connection is one point of failure: a device, a location, a fibre cut. AWS's resiliency models:

| Model | Connections |
|---|---|
| Development and test | Two connections (separate devices) at **one location** |
| **High resiliency** | One connection at each of **two locations** |
| **Maximum resiliency** | Two connections (separate devices) at each of **two locations** |

A cheaper backup for a single Direct Connect connection is a **Site-to-Site VPN**: with BGP, AWS prefers the Direct Connect path and uses the VPN only when it fails.

## Choosing

| Requirement | Choose |
|---|---|
| Connect an office quickly and cheaply, encrypted | Site-to-Site VPN |
| Consistent bandwidth and latency, large steady transfers | Direct Connect |
| Direct Connect, encrypted | MACsec, or VPN over Direct Connect |
| Direct Connect, highly available at low cost | Direct Connect + Site-to-Site VPN backup |
| Direct Connect, highest resilience | Two connections at each of two locations |
| Many VPCs, one on-premises connection | Transit gateway, with the VPN or a transit VIF attached |
| Individual users working remotely | Client VPN |
