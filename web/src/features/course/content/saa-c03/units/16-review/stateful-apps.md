Some applications can't be made stateless by moving a session table. A content management system writes uploaded files to a local folder; a legacy app keeps state on disk; a game server holds players' state in memory. The design question becomes: where does the state live, and how does it survive a failure?

## Where state can live

| State | Highly available home | Notes |
|---|---|---|
| User sessions | **ElastiCache** (Valkey or Redis OSS, with replicas across zones) or **DynamoDB** with TTL | DynamoDB for durability with no servers; ElastiCache for the lowest latency |
| Files many servers read and write | **EFS** (Linux, NFS, Regional across zones) or **FSx for Windows File Server** (SMB, Multi-AZ) | An EBS volume belongs to one zone and normally one instance |
| Files the app only stores and serves | **S3**, served through CloudFront | Change the app to write objects instead of files when possible |
| Relational data | **RDS Multi-AZ** or **Aurora** | Multi-AZ for availability, read replicas for read scale |
| Key-value data at any scale | **DynamoDB** | Multi-AZ by default; global tables for Regions |
| A single instance's disk | EBS with snapshots (AWS Backup) | Restores in minutes, but the instance itself is a single point of failure |

## A classic: the content site with uploads

A blogging platform runs on two instances behind an ALB. Users upload images; some uploads seem to vanish because the next request lands on the other instance.

| Choice | Verdict |
|---|---|
| Sticky sessions | Hides the problem for one user; other users and replaced instances still don't see the files |
| Copy files between instances with a cron job | Delays, conflicts, custom code |
| **Mount one EFS file system** on every instance | Every instance sees the same files, in every zone, with no code change. The usual answer |
| Change the app to upload to **S3** | The best long-term design, if the app can be changed |

**Trap:** "multiple EC2 instances in several Availability Zones must share a file system with the LEAST changes to the application" is EFS (Linux) or FSx for Windows File Server (Windows). **EBS Multi-Attach** works only within one zone, with io1 or io2 volumes and a cluster-aware file system.

## Database tier choices

| Need | Answer |
|---|---|
| Survive the loss of a zone, automatic failover | **RDS Multi-AZ** (one standby, or a Multi-AZ DB cluster with two readable standbys), or Aurora with a replica in another zone |
| Offload reads | Read replicas, with read traffic pointed at them. Aurora has up to 15 replicas behind one reader endpoint and can add them automatically (Aurora Auto Scaling); RDS read replicas are added by hand |
| Very read-heavy, same queries | Add **ElastiCache** in front (lazy loading), or DAX for DynamoDB |
| Too many connections from Lambda or a large fleet | **RDS Proxy** pools and reuses connections, and shortens failover |
| Unpredictable or intermittent load | **Aurora Serverless v2**, which scales capacity in fine steps |
| Survive the loss of a Region | Aurora Global Database or cross-Region read replicas (unit 15) |

**Trap:** a read replica isn't a high-availability answer on its own. RDS read replicas use asynchronous replication and must be promoted by hand; the Multi-AZ standby fails over automatically.

## Stateful servers that must stay single

Some software can only run as one instance: a licence bound to a machine, a legacy app that can't share state. Make it **recoverable** instead of highly available:

- An Auto Scaling group with minimum, maximum and desired capacity of 1, across two zones: if the instance or zone fails, a new instance starts in the other zone, from an AMI, with data on EFS or restored from a snapshot.
- **EC2 auto recovery** (simplified automatic recovery or a CloudWatch alarm action) moves the instance to new hardware if the underlying host fails, keeping its instance ID, private IP and EBS volumes. It doesn't help if the zone fails.
- An Elastic IP or a Route 53 record that you update, so clients find the new instance.

## Long-running work and state

Long jobs keep state between steps. Rather than holding it in one server's memory:

| Pattern | Service |
|---|---|
| Steps with retries, branches and waits | **Step Functions** keeps the workflow state |
| Work items waiting for a worker | **SQS** keeps each message until a worker deletes it |
| Batches of compute jobs | **AWS Batch**, with Spot for cost |
| Progress checkpoints | DynamoDB items or S3 objects written by each step |

**Trap:** a worker that processes a message and then crashes must not lose it. With SQS, the message reappears after the **visibility timeout** and another worker takes it; after a few failures a **dead-letter queue** keeps it for inspection.
