# Epic 7: VPC Viewer

| | |
|---|---|
| **Status** | M1–M3 built (2026-11-30), in both APIs and the console |
| **Goal** | A developer who applies their infrastructure code (Terraform, CDK, CloudFormation) to the emulator can **see** the network it produced, and check subnets, routes and security rules before deploying to AWS |
| **Depends on** | Epics 1 and 4 |
| **Background** | [docs/aws-emulator/vpc.md](../../docs/aws-emulator/vpc.md) |

## Important limitation
The emulator stores VPC configuration realistically, but **no traffic flows**: routes, security groups and NACLs are never enforced. Every VPC page says so:

> AWS Emulator records your network configuration but doesn't route or filter traffic. Test connectivity on real AWS.

## Emulator facts this epic relies on (measured)

| Fact | Design impact |
|---|---|
| A default VPC (`172.31.0.0/16`) and six Availability Zones exist | Show the default VPC with a "Default" badge. Availability Zones come from `DescribeAvailabilityZones` |
| CIDR validation is real (`InvalidSubnet.Conflict` / `InvalidSubnet.Range`) | The create-subnet form shows these errors on the CIDR field, and suggests the next free /24 |
| CreateVpc adds a main route table, a default security group and a NACL | The topology shows the main route table; subnets with no explicit association use it |
| Routes and associations are stored accurately | **Public / private / isolated** classification per subnet, derived from its route table (`0.0.0.0/0 → igw` = public, `→ nat` = private, neither = isolated) |
| `DeleteVpc` fails with `DependencyViolation` while resources remain | "Delete VPC" deletes in reverse order (endpoints → NAT + Elastic IPs → route tables → security groups → gateways → subnets → VPC), showing progress |
| Instances and other services' network interfaces (load balancers, for example) block deletion, and the emulator lets a gateway detach while in use | Deleting a VPC with instances or such interfaces, with databases, EFS mount targets or transit gateway attachments (they have no interface in the emulator), or the default VPC, is refused **before anything is touched** |
| Routes to a deleted gateway become `blackhole` | Only an active default route makes a subnet public or private; blackholes are drawn in red |
| `aws-sdk-ec2` needs 4 GB to compile natively and is killed in an 8 GB Docker VM | `make backend` refuses to build with less than 12 GB of Docker memory; `make be` is the normal way |
| About 75% fidelity; peering, network interfaces and IPAM are weak | Out of scope |

## Scope
**In scope**
- **VPCs list:** name (Name tag), ID, CIDR, default flag, subnet count.
- **VPC page, topology:** a diagram in the AWS console's "resource map" style. Columns: **Availability Zones → subnets** (coloured by public / private / isolated) → **route tables** → **gateways** (internet, NAT, endpoints). Selecting a subnet highlights its route table and target.
- **VPC page, tabs:** Subnets (CIDR, AZ, free IPs, route table, type), Route tables (routes, associations), Security groups (inbound and outbound rules in a readable table), Network ACLs, Gateways and endpoints, Tags.
- **Create:**
  - a VPC with a "3-tier template" option: 2 AZs × public, private and isolated subnets, IGW, one NAT, route tables;
  - a subnet (with next-free-CIDR help);
  - a security group with rules.
- **Delete:** a VPC with its dependencies, and single resources.

**Out of scope**
- Connectivity tests, flow logs, peering, Transit Gateway, IPAM, network interfaces.
- Load balancers (ELBv2 is a separate candidate), Lambda in VPC. EC2 instances are Epic 8, which adds them to this topology.

## User stories
- **VPC-1:** List VPCs (default badge, CIDR, subnet count); select, then Delete or Create VPC.
- **VPC-2:** Create a VPC by hand or from the 3-tier template.
- **VPC-3:** VPC page with the topology diagram and the public / private / isolated classification.
- **VPC-4:** Subnets tab and create subnet (with CIDR errors on the field and next-free-CIDR help).
- **VPC-5:** Route tables tab: routes and associations; add a route to an IGW or NAT; associate a subnet.
- **VPC-6:** Security groups tab: rules in plain words ("HTTPS 443 from anywhere"); create a group and add rules.
- **VPC-7:** Delete a VPC with all dependencies, in order, with progress.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/vpc/vpcs` | `DescribeVpcs` + `DescribeSubnets` (counts); `CreateVpc`, with the 3-tier template as an option |
| GET | `/vpc/vpcs/:id` | The whole topology in one response, including instances that aren't terminated |
| POST | `/vpc/vpcs/:id/delete-next` | Deletes the next layer and says what it deleted; call again until `done`. Gives real progress, and a stopped delete resumes |
| POST | `/vpc/vpcs/:id/subnets`, `/route-tables`, `/internet-gateway`, `/security-groups` | Create in the VPC (the gateway is also attached) |
| DELETE | `/vpc/subnets/:id`, `/vpc/route-tables/:id`, `/vpc/security-groups/:id` | Delete one resource |
| PUT | `/vpc/subnets/:id/route-table` | Associate, replace or disassociate (`routeTableId: null` goes back to the main table) |
| POST / DELETE | `/vpc/route-tables/:id/routes[?destination=]` | `CreateRoute` (internet or NAT gateway), `DeleteRoute` |
| POST | `/vpc/security-groups/:id/rules` | `AuthorizeSecurityGroupIngress/Egress` |
| DELETE | `/vpc/security-groups/:id/rules/:ruleId?direction=` | `RevokeSecurityGroupIngress/Egress` |
| GET | `/vpc/availability-zones` | `DescribeAvailabilityZones` |

New error codes: `VPC_NOT_FOUND` and `VPC_RESOURCE_NOT_FOUND` (404), `SECURITY_GROUP_ALREADY_EXISTS`, `RULE_ALREADY_EXISTS`, `ROUTE_ALREADY_EXISTS`, `ALREADY_ASSOCIATED`, `CANNOT_DELETE` and `DEFAULT_VPC` (409), `CIDR_CONFLICT` and `CIDR_OUT_OF_RANGE` (400, field `cidr`), `DEPENDENCY_VIOLATION` (409).

## Build plan
1. Both APIs (Next.js `web/src/server/vpc`, Rust `backend/crates/vpc` with `aws-sdk-ec2`), and VPC steps in `scripts/api-parity.py`.
2. UI: `web/src/features/vpc`, pages `/vpc` and `/vpc/:id`, and the side nav entry "VPC → Your VPCs". The topology diagram is inline SVG built from the topology response (no chart library), in Cloudscape colours.
3. Checks: as in Epic 6.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: See the network | VPC-1, VPC-3, VPC-4 (read), VPC-5 (read), VPC-6 (read) | Any VPC made by IaC shows its full topology and rules |
| M2: Build | VPC-2, VPC-4, VPC-5, VPC-6 | VPCs, subnets, routes and security groups can be created from the console, including the 3-tier template |
| M3: Clean up | VPC-7 | A VPC with all its parts deletes in one action |
