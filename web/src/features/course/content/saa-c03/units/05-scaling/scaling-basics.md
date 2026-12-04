A system is **scalable** when it can handle more load by adding resources, and **highly available** when it keeps working through the failure of a part. On AWS the same design gives both: several identical instances in several Availability Zones, behind a load balancer, managed by an Auto Scaling group.

## Up or out

| | Vertical (scale up) | Horizontal (scale out) |
|---|---|---|
| How | A larger instance type | More instances |
| Downtime | Yes: stop, change type, start | None: add or remove instances while serving |
| Limit | The largest instance type | Practically none |
| Availability | Still one instance, one AZ | Instances in several AZs survive the loss of one |
| Needs | Nothing from the application | A **stateless** application and something to spread traffic: a load balancer or a queue |

Vertical scaling is fine for a quick fix or for software that can't run as several copies (some databases, licensed software). For the exam, **"scalable" and "highly available" almost always mean horizontal**, across at least two AZs.

## Stateless instances

To scale out and in freely, any instance must be able to serve any request, and an instance must be safe to terminate. So nothing that matters may live only on one instance:

| State | Move it to |
|---|---|
| User sessions | ElastiCache (Redis OSS or Valkey) or DynamoDB, not instance memory |
| Uploaded files | S3, or EFS when the app needs a shared file system |
| Application data | A database (RDS, Aurora, DynamoDB) |
| Logs | CloudWatch Logs, shipped by the CloudWatch agent |
| Work to do | A queue (SQS), so another instance can pick it up |

**Trap:** sticky sessions (next lessons) keep a user on one instance, which hides state rather than removing it. When that instance goes away, so do its sessions. An external session store is the answer that survives instance failures and scale-in.

## Availability in numbers

Each Availability Zone is one or more data centres with independent power, cooling and network, a few miles from the others in the Region. An AZ can fail as a whole, so:

- **Run in at least two AZs.** With two AZs, each must be able to carry the whole load alone if the other fails, or the survivor is overwhelmed. With three AZs, each needs only half the peak load. That's one reason three AZs can cost less than two for the same resilience.
- **Remove single points of failure** at every layer: one NAT gateway, one database instance or one instance with an Elastic IP all fail with their AZ.
- **Let the platform replace failures.** An Auto Scaling group replaces an unhealthy instance and keeps instances balanced across AZs; a load balancer stops sending traffic to an instance that fails its health check.

| Term | Means |
|---|---|
| **Highly available** | Recovers from a failure quickly, with little interruption |
| **Fault tolerant** | Keeps working through a failure with no interruption: the capacity to absorb it is already running |
| **Elastic** | Capacity follows demand automatically, up and down |

**Trap:** "fault tolerant" asks for more than "highly available". An Auto Scaling group of 1 instance across two AZs is highly available (a new instance starts in the other AZ in minutes); it isn't fault tolerant (the site is down during those minutes). Running enough instances in each AZ to carry the load is.

## The pattern of this unit

```text
users → load balancer (in 2+ AZs) → target group → instances of an Auto Scaling group (in 2+ AZs)
                                                     └ launched from a launch template
```

The rest of the unit takes it apart: load balancers and their features, Auto Scaling groups, scaling policies, and Elastic Beanstalk, which builds this pattern for you. This unit's lab asks you to design it.
