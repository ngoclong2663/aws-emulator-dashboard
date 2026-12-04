The same instance can cost very different amounts depending on how you buy it. Cost questions (domain 4) often come down to matching the workload's pattern to the right purchasing option.

## The options

| Option | You commit to | Discount vs On-Demand | Fits |
|---|---|---|---|
| **On-Demand** | Nothing | None | Short, spiky or unknown workloads; anything that can't be interrupted and isn't steady yet |
| **Savings Plans** | A spend in $/hour for 1 or 3 years | Up to 66% (Compute) or 72% (EC2 Instance) | Steady baseline usage |
| **Reserved Instances** | An instance configuration for 1 or 3 years | Up to 72% (Standard) or 66% (Convertible) | Steady usage, where RIs are already in place |
| **Spot Instances** | Nothing, but AWS can take the capacity back | Up to 90% | Fault-tolerant, flexible work: batch, CI, rendering, stateless workers |
| **Dedicated Hosts** | A whole physical server (On-Demand or reserved) | – | Licences tied to sockets or cores; compliance that needs a known server |
| **Dedicated Instances** | Instances on hardware no other account uses | – | Compliance that forbids sharing hardware, without host-level control |
| **Capacity Reservations** | Capacity in one AZ, no term | None by itself | Capacity that must be there: a planned event, disaster recovery |

On-Demand Linux and Windows instances are billed **per second**, with a 60-second minimum.

## Savings Plans

You commit to spending, say, $10 an hour on compute for 1 or 3 years. Usage up to that amount is billed at the plan's lower rates; usage above it is On-Demand. Paying more up front (All, Partial or No Upfront) gives a bigger discount.

| Plan | Applies to | Up to |
|---|---|---|
| **Compute** | EC2 in any family, size, Region, OS or tenancy, plus **Fargate** and **Lambda** | 66% |
| **EC2 Instance** | One instance family in one Region (any size, OS or tenancy in it) | 72% |
| Database | Aurora, RDS, DynamoDB, ElastiCache and other databases (1 year) | 35% |
| SageMaker AI | SageMaker AI instances | 64% |

AWS now recommends Savings Plans over Reserved Instances. A question that says the company "will move between instance families, Regions, or to containers" wants a **Compute Savings Plan**: it's the only one that follows the workload.

## Reserved Instances

A Reserved Instance (RI) is a billing discount for a matching instance: type, platform, tenancy, Region.

- **Standard** RIs give the larger discount and can be sold on the **Reserved Instance Marketplace** when no longer needed.
- **Convertible** RIs can be exchanged for another family, OS or tenancy; they can't be sold.
- **Regional** RIs apply in any AZ of the Region (and to other sizes in the family, for Linux). **Zonal** RIs apply in one AZ and also **reserve capacity** there.

## Spot Instances

Spot uses spare EC2 capacity at up to 90% off. When EC2 needs it back, it gives a **two-minute interruption notice**, then terminates (the default), stops or hibernates the instance. A **rebalance recommendation** can arrive earlier, when the risk of interruption rises.

Use Spot for work that can stop and resume: checkpointing batch jobs, stateless workers behind a queue, CI builds, big data. Don't use it for a database or anything that must not stop.

- Spread the request over **many instance types and AZs**, and use the **price-capacity-optimized** allocation strategy (AWS's recommendation): fewer interruptions.
- In an Auto Scaling group, mix an On-Demand base with Spot above it (unit 5).
- *Spot blocks* (Spot for a fixed 1 to 6 hours) no longer exist; older material still mentions them.

**Trap:** "the job can be interrupted and restarted" plus "lowest cost" means Spot. "Must run without interruption" rules Spot out, whatever the price.

## Dedicated Hosts or Dedicated Instances

Both run on hardware no other customer uses. The difference is **control**:

| | Dedicated Host | Dedicated Instance |
|---|---|---|
| Billed | Per host | Per instance |
| See sockets, cores, host ID | Yes | No |
| Keep an instance on the same host (affinity) | Yes | No |
| Bring your own per-socket or per-core licence | Yes | Not fully |

**Trap:** "use existing server-bound software licences" (Windows Server, SQL Server, Oracle per core) points to **Dedicated Hosts**. "Must not share hardware with other customers" and nothing about licences is enough for Dedicated Instances.

## Capacity Reservations

An **On-Demand Capacity Reservation** holds capacity for a type in one AZ, with no term: cancel it any time. You pay the On-Demand rate whether instances use it or not. Savings Plans and regional RIs apply to it, so you can have the discount and the guarantee together.

**Capacity Blocks for ML** reserve GPU instances for a set period in the future, for training runs.

**Trap:** Savings Plans and regional RIs are **discounts only**; they don't guarantee capacity. When a question needs both, the answer is a Capacity Reservation (plus a Savings Plan for the price), or a zonal RI.

## Putting it together

A typical fleet uses several options at once: Savings Plans for the always-on baseline, On-Demand for the daily peak above it, and Spot for batch work that can wait.
