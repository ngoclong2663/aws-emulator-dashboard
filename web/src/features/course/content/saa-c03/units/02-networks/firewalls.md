A VPC has two layers of firewall. **Security groups** protect resources; **network ACLs** protect subnets. The exam tests the differences more than anything else in networking.

## Security groups

A **security group** is attached to a network interface: an instance, a load balancer, a database, a Lambda function in a VPC.

- **Allow rules only.** Anything no rule allows is denied. You can't write "deny this address".
- **Stateful.** If a request is allowed in, its response is allowed out, whatever the outbound rules say (and the other way round).
- A new group has **no inbound rules** and an outbound rule that allows everything.
- All rules are evaluated together; order doesn't matter.
- A rule's source can be a range (`203.0.113.0/24`) or **another security group**. "Allow PostgreSQL from the app servers' group" keeps working as instances come and go, with no addresses to maintain. This is how tiers are chained: load balancer group → app group → database group.
- Up to 5 groups per network interface and 60 inbound plus 60 outbound rules per group, by default.

Older material says a security group can be used only in its own VPC. Since October 2024 a group can be **associated with other VPCs** in the same Region, and shared with the accounts of a shared VPC in your organization. Rules that reference a group across a *peering* connection work only within one Region.

## Network ACLs

A **network ACL** is attached to subnets. Each subnet has exactly one; one ACL can serve many subnets.

- **Allow and deny rules**, each with a number from 1 to 32766. They are evaluated **in order, lowest first**, and the first match decides. The last rule, `*`, denies whatever nothing matched.
- **Stateless.** Return traffic is checked like any other traffic, so you must allow it explicitly. Responses go to the client's **ephemeral port**, a high port the client picked. A rule that allows inbound HTTPS needs an outbound rule for ports `1024-65535` back to the clients.
- The **default** ACL of a VPC allows everything in and out. A **custom** ACL you create denies everything until you add rules.
- 20 inbound and 20 outbound rules by default.

## Which one?

| Requirement | Use |
|---|---|
| Allow only the app tier to reach the database | Security group on the database, source = the app tier's security group |
| **Block** a specific IP address or range | Network ACL deny rule (security groups can't deny) |
| A guard rail for a whole subnet, whatever groups people attach | Network ACL |
| Rules that follow an instance wherever it is launched | Security group |

**Trap:** "A security group allows inbound port 443, the network ACL allows inbound port 443, and clients still time out." The ACL is missing the outbound rule for the ephemeral ports. Security groups would have allowed the response by themselves.

**Trap:** blocking an attacker's address with a security group isn't possible. The answer is a network ACL deny rule with a lower number than the allow rules, or AWS WAF in front of a load balancer or CloudFront (unit 12).

Neither filters traffic to the Amazon DNS server, instance metadata (`169.254.169.254`), DHCP or the Time Sync Service. To filter DNS queries, use Route 53 Resolver DNS Firewall.

## VPC Flow Logs

**Flow logs** record the IP traffic going to and from network interfaces: source, destination, ports, protocol, bytes, and whether it was **ACCEPT**ed or **REJECT**ed. You turn them on for a VPC, a subnet or one interface.

- They go to **CloudWatch Logs**, **S3** or **Amazon Data Firehose**. Query them in S3 with Athena.
- They are collected outside the traffic path, so they don't slow anything down.
- They record metadata, not packet contents. For contents, use Traffic Mirroring.
- They don't record traffic to the Amazon DNS server, instance metadata, DHCP, the Time Sync Service or Windows license activation.

Use them to find out why a connection fails (a `REJECT` names the layer to look at), to spot unexpected traffic, and as evidence for an audit.

**Trap:** the flow log shows the inbound request `ACCEPT`ed and the response `REJECT`ed on its way out. That's the network ACL's outbound rules: a security group, being stateful, never rejects the response to a request it accepted.

This unit's lab, *A private database behind a public tier*, puts this lesson into a design: the load balancer's group, the servers' group, and a database that accepts connections only from the servers.
