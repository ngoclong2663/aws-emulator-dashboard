Most EC2 fleets are larger than they need to be: sized for a guess, never revisited. **Right-sizing** means matching each instance to what it really uses, and it comes before buying any commitment. This lesson ends with the unit in one table.

## AWS Compute Optimizer

**AWS Compute Optimizer** reads your resources' CloudWatch metrics, compares them with machine-learning models of the instance types, and recommends a better size or type, with the expected cost and the risk of running short.

| It looks at | It recommends |
|---|---|
| EC2 instances | Another type or size (including Graviton), or that the instance is idle |
| Auto Scaling groups | A better instance type for the group |
| EBS volumes | Another volume type, size, IOPS or throughput |
| Lambda functions | A better memory size |
| ECS services on Fargate | Task CPU and memory |
| RDS and Aurora, and more | Instance classes and storage; idle resources; commercial licences |

What to know about it:

- It's **opt-in**, for one account or the whole organization, and the recommendations themselves cost nothing.
- By default it looks back **14 days**. **Enhanced infrastructure metrics**, a paid option, extend that to 93 days, so monthly peaks are seen.
- EC2 doesn't measure memory from outside the instance. To include memory in the analysis, install the **CloudWatch agent** (or send memory metrics from a supported monitoring tool). Without it, a recommendation to downsize a memory-heavy server can be wrong.

**Trap:** "Recommend the right instance types, with the LEAST effort" is Compute Optimizer, not a custom script reading CloudWatch metrics. Cost Explorer also shows rightsizing recommendations (unit 13), but Compute Optimizer is the service built for it, and covers more than EC2.

## The order that saves the most

1. **Turn off** what isn't used (idle instances; dev environments outside working hours, with a schedule).
2. **Right-size** what's left, with Compute Optimizer.
3. **Modernise**: a newer generation or Graviton type often costs less for the same work.
4. **Then commit**: buy Savings Plans for the baseline that remains. Committing first locks in the waste.
5. Use **Spot** for whatever can be interrupted, and Auto Scaling so the fleet follows demand (unit 5).

## Choosing

| Requirement | Choose |
|---|---|
| Balanced web or app server | General purpose `M` (or `T` if mostly idle with short peaks) |
| CPU-bound processing | Compute optimized `C` |
| Large in-memory data set | Memory optimized `R` or `X` |
| Very high IOPS on local disks, temporary or replicated data | Storage optimized `I`, or a type with instance store (`d`) |
| Model training or GPU rendering | Accelerated `P`, `G` or `Trn` |
| Lower price for the same performance, software runs on Arm | Graviton (`g`) types |
| Steady usage for 1 to 3 years, may change family or move to Fargate or Lambda | Compute Savings Plan |
| Steady usage of one family in one Region, largest discount | EC2 Instance Savings Plan (or Standard RI) |
| Interruptible, flexible work, lowest cost | Spot, over several types and AZs |
| Short or unpredictable work that can't be interrupted | On-Demand |
| Per-socket or per-core licences | Dedicated Hosts |
| Hardware not shared with other accounts, no licence constraint | Dedicated Instances |
| Capacity guaranteed in one AZ for an event, no long term | On-Demand Capacity Reservation |
| Lowest latency between nodes | Cluster placement group (with EFA for MPI) |
| A few critical instances that must not share hardware | Spread placement group |
| Rack-aware distributed system, hundreds of nodes | Partition placement group |
| Same public IP after a restart | Elastic IP |
| Keep memory state across a stop | Hibernation |
| Batch jobs in containers, no scheduler to run | AWS Batch (with Spot for cost) |
| AWS services in your own data centre | Outposts |
| Lowest latency for devices on a mobile carrier's network | Wavelength |
| Recommended instance sizes from real usage | Compute Optimizer (with the CloudWatch agent for memory) |

Next: the unit's quiz, then this unit's lab, *Right-size a fleet that was sized by guesswork*.
