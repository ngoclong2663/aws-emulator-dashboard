The last unit puts the course together. Many exam questions describe one of a few classic architectures and ask what to change. If you can draw these from memory, and say why each piece is there, most scenario questions become a matter of finding the missing piece. The first is the web application whose servers keep no state.

## Starting point: one server

A company runs its site on one EC2 instance with an Elastic IP address, a database on the same instance, and images on its disk. Every requirement the exam can add breaks something:

| Requirement | What fails | Fix |
|---|---|---|
| Survive an instance failure | One instance, one zone | Several instances in an **Auto Scaling group** across **at least two Availability Zones** |
| Handle traffic that rises and falls | Fixed capacity | **Scaling policies**: target tracking on CPU or requests per target |
| One address for many servers | An Elastic IP points at one instance | An **Application Load Balancer**, with Route 53 alias records pointing to it |
| Don't lose data when an instance is replaced | Data on the instance's disk | Database in **RDS Multi-AZ** (or Aurora); files in **S3** or **EFS** |
| Users stay signed in when the load balancer picks another server | Sessions in server memory | Sessions in **ElastiCache** or **DynamoDB** |
| Patch without downtime | Changes made by hand on the server | A new **launch template** version and an **instance refresh** |

## The target design

```
Users ─> Route 53 ─> CloudFront ─> ALB (public subnets, 2+ zones)
                        │             └─> Auto Scaling group (private subnets, 2+ zones)
                        │                   ├─> ElastiCache (sessions, hot data)
                        │                   └─> RDS Multi-AZ / Aurora
                        └─> S3 (static files, through origin access control)
```

What each part buys:

| Part | Why |
|---|---|
| **Route 53** alias to CloudFront or the ALB | A name that follows the load balancer's changing addresses. Health checks and failover routing if a second Region is added (unit 15) |
| **CloudFront** | Caches static files and some pages at the edge, terminates TLS close to users, absorbs DDoS attacks with Shield Standard, and can carry a WAF web ACL |
| **ALB** in public subnets | Spreads requests over healthy targets in every zone, health-checks them, terminates HTTPS with an ACM certificate. With CloudFront in front, the ALB can instead be internal, in private subnets, as a CloudFront **VPC origin** |
| **Instances in private subnets** | No public IP addresses; the security group allows traffic only from the ALB's security group. Outbound internet through a NAT gateway per zone, or VPC endpoints for AWS services |
| **Auto Scaling group** | Replaces unhealthy instances (with ELB health checks on), keeps capacity across zones, scales with demand |
| **Golden AMI** or user data | New instances start ready. A pre-baked AMI starts faster than one that installs everything at boot |
| **Settings** in Parameter Store and Secrets Manager | Instances read them with their role at start-up; nothing is baked into the AMI (unit 12) |

**Trap:** "the application stores session data in memory, and users are signed out when instances scale in" is fixed by moving sessions to ElastiCache or DynamoDB. **Sticky sessions** on the ALB hide the problem until an instance is terminated.

**Trap:** an Auto Scaling group in **one** zone is not highly available, however many instances it runs. Look for "across multiple Availability Zones" in the right answer.

## Scaling choices

| Policy | Use it when |
|---|---|
| **Target tracking** | The default: keep average CPU at 50 percent, or requests per target at a value |
| **Step scaling** | You need different reactions to different alarm levels |
| **Scheduled scaling** | Load rises at known times, such as 08:00 on weekdays |
| **Predictive scaling** | A daily or weekly pattern that a forecast can learn, to add capacity before the rise |
| **Warm pools** | Instances take long to start; keep some pre-initialized and stopped |

**Trap:** "traffic spikes every Monday at 9:00 and instances take 10 minutes to be ready" isn't answered by target tracking alone, which reacts after the spike starts. Scheduled or predictive scaling (or a warm pool) adds capacity in time.

## Costs in this design

The cost-optimized version of the same picture: **Savings Plans** or Reserved Instances for the baseline, **Spot Instances** in a mixed-instances group for interruptible extra capacity, Graviton instance types where the software runs on Arm, CloudFront to cut data transfer out from the origin, and a VPC gateway endpoint for S3 to avoid NAT gateway processing charges.

The practical exam for this unit asks you to build a version of this design in the designer, with a queue added between the web tier and the workers (lesson 3).
