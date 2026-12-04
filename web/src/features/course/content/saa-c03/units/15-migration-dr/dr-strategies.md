High availability keeps a workload running through the loss of a server or an Availability Zone. **Disaster recovery (DR)** is about bigger losses: a Region, a data centre, or data destroyed by a bug or an attacker. Two numbers set how much you spend on it.

*The emulator can't show a disaster or a recovery, so this unit is theory only.*

## RPO and RTO

| | **RPO**: recovery point objective | **RTO**: recovery time objective |
|---|---|---|
| Question | How much data may be lost? | How long may the workload be down? |
| Measured | Back from the disaster to the last good copy of the data | Forward from the disaster to service restored |
| Lowered by | Copying data more often (continuous replication instead of nightly backups) | Having more of the system already running in the recovery site |

Both come from the business, not from IT: what an hour of lost orders or an hour of downtime costs. Lower numbers cost more, so the exam's DR questions are really cost questions: choose the **cheapest strategy that still meets both numbers**.

## The four strategies

AWS describes four strategies, from cheapest and slowest to most expensive and fastest:

| Strategy | What runs in the recovery Region before the disaster | Typical RPO / RTO | Cost |
|---|---|---|---|
| **Backup and restore** | Nothing but **backups** (and infrastructure as code to rebuild) | Hours / hours to a day | Lowest |
| **Pilot light** | **Data** replicated live (a database replica); servers defined but **switched off** | Minutes / tens of minutes | Low |
| **Warm standby** | A **scaled-down but working** copy of the whole stack, data replicated | Seconds to minutes / minutes | Higher |
| **Multi-site active/active** | A **full** copy, serving users all the time | Near zero / near zero | Highest |

How to tell pilot light and warm standby apart: a pilot light **can't serve requests** until you start and scale its servers. A warm standby **can serve immediately**, at reduced capacity, and only needs to scale out.

Active/active has a cousin, **hot standby**: a full copy that doesn't take traffic until failover.

### What each strategy uses

- **Backup and restore:** AWS Backup (next lesson) with copies to another Region, EBS snapshots, RDS snapshots, S3 replication, and **CloudFormation** (or other infrastructure as code) to rebuild the network and servers. Without infrastructure as code, rebuilding takes too long.
- **Pilot light:** a cross-Region read replica (RDS), an **Aurora Global Database**, **DynamoDB global tables** or **S3 Cross-Region Replication** keep data current; AMIs and launch templates are ready; Route 53 or Global Accelerator moves users at failover.
- **Warm standby:** the same, plus a small Auto Scaling group and load balancer already running, scaled out at failover.
- **Active/active:** every Region serves users (Route 53 latency or weighted routing, or Global Accelerator), and data is written in more than one Region, such as with DynamoDB global tables.

**Trap:** continuous replication protects against losing a Region, not against bad data: a deleted table or an encrypted-by-ransomware bucket is replicated too. Even active/active needs **point-in-time backups**.

**Trap:** "RTO of 4 hours, RPO of 24 hours, lowest cost" is backup and restore. Paying for a warm standby would meet it too, but costs more than needed.

## AWS Elastic Disaster Recovery

**AWS Elastic Disaster Recovery** (DRS) gives a pilot light for whole servers with little effort. An agent on each source server (on-premises, another cloud, or EC2 in another Region) **continuously replicates its disks at block level** to a low-cost staging area in your chosen Region. In a drill or a disaster, DRS launches recovery instances within minutes, from the latest state or an earlier point in time, and can fail back to the original site later.

Choose it when the requirement is "recover on-premises servers (or EC2 instances) to AWS with RPO in seconds and RTO in minutes, without running a full copy". It isn't in the exam guide's list of services, but its technique is the same as Application Migration Service's (lesson 4), and both come up in the same kind of question.

## Testing

A DR plan that hasn't been tested doesn't work. Run drills: restore backups regularly (AWS Backup can run **restore tests** on a schedule), launch DRS drill instances, and fail over between Regions. Fail over with **data plane** actions (such as Route 53 health checks changing answers) rather than **control plane** actions (creating resources), because control planes are more likely to be impaired during a large event.
