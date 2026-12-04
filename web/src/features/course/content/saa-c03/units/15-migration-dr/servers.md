A data centre migration starts with a question per application: move it, change it, replace it, or leave it? Then come the tools that find what runs where and copy servers to AWS. This corner of AWS has changed a lot since 2024, and older material is out of date on most of it.

## The 7 Rs

AWS names seven migration strategies:

| Strategy | What happens | Example |
|---|---|---|
| **Retire** | Switch it off | An app nobody has used in 90 days |
| **Retain** | Keep it where it is, for now | Data residency rules; hardware with no cloud equivalent |
| **Rehost** ("lift and shift") | Move servers to EC2 unchanged | Hundreds of VMs, deadline in 6 months |
| **Relocate** | Move a whole platform without changing it | VMware VMs to a VMware environment on AWS |
| **Repurchase** ("drop and shop") | Replace with another product, often SaaS | An on-premises CRM replaced by a SaaS CRM |
| **Replatform** ("lift, tinker and shift") | Small changes for a managed service, same architecture | Self-managed MySQL moved to RDS; an app moved to Elastic Beanstalk |
| **Refactor** (re-architect) | Rebuild cloud-native | A monolith split into Lambda functions and queues |

Rehost, relocate, replatform and retire are the usual strategies in large migrations. Refactor is the slowest and is better done after the move, once the workload runs on AWS.

**Trap:** "Migrate quickly with the fewest changes" is rehost. "Reduce the time spent managing the database during the migration" is replatform (to RDS). "Take advantage of serverless" is refactor.

## Discovery: what runs where

Before planning waves, you need an inventory: servers, their CPU, memory and disk use, and which servers talk to which.

**AWS Application Discovery Service** collected that data, with an **agent** on each server (detailed: processes and network connections) or an **agentless collector** for VMware (inventory and use, from vCenter). **AWS Migration Hub** tracked migrations across tools in one place.

Both **closed to new customers on November 7, 2025**. Existing customers can still use them. Their replacement is **AWS Transform** (launched May 2025), an agentic AI service that discovers and assesses servers, maps dependencies, plans waves and estimates costs, then drives the migration.

Older material says "use Application Discovery Service and Migration Hub" for discovery and tracking. The exam guide still lists Application Discovery Service, so know what it does: **collect server inventory, use and dependencies to plan a migration**. For a new project today, AWS points to AWS Transform.

## Rehosting servers: AWS Transform MGN

**AWS Application Migration Service** (MGN) is the main rehost tool. Since June 8, 2026 it's called **AWS Transform MGN**: the same service, now also the replication engine behind AWS Transform.

How it works:

1. Install the **replication agent** on each source server: physical, virtual (VMware, Hyper-V) or in another cloud, Windows or Linux. (Older material mentions agentless replication through vCenter; it's no longer available for new deployments.)
2. MGN **continuously replicates the disks at block level** to a low-cost staging area in your AWS account. The source keeps running.
3. Launch **test instances** to check the application, without stopping replication.
4. At **cutover**, MGN converts the servers to boot natively on EC2 and launches them. The cutover window is typically minutes.

Servers are grouped into **applications** and **waves**, so that launch and cutover can be done for a whole group at once. Launch and post-launch templates set instance types, subnets and actions to run after launch.

The same technique, kept running instead of cut over, is **AWS Elastic Disaster Recovery** (lesson 1).

**Trap:** "Migrate 500 VMs to EC2 with minimal downtime and minimal changes" is MGN (AWS Transform MGN). **VM Import/Export** imports one disk image as an AMI: no continuous replication, longer downtime.

## VMware: relocate

Many data centres run VMware vSphere. Relocating keeps the VMs, tools and skills as they are.

- **VMware Cloud on AWS**: VMware's software stack on dedicated bare-metal hosts in AWS, operated by VMware. Since **April 30, 2024, AWS no longer resells it**; it's sold by **Broadcom** (which owns VMware) and its resellers. Existing customers keep using it.
- **Amazon Elastic VMware Service (Amazon EVS)**, generally available since **August 2025**: runs **VMware Cloud Foundation** on EC2 bare-metal instances **inside your own VPC**, with your own VCF licences.

Older material says "buy VMware Cloud on AWS from AWS". The idea still holds (relocate VMware workloads without converting the VMs), but the purchase path changed.

## Choosing

| Requirement | Choose |
|---|---|
| Inventory servers and their dependencies before a migration | Application Discovery Service (exam guide), AWS Transform (new projects) |
| Rehost many servers to EC2 with minutes of downtime | AWS Transform MGN (Application Migration Service) |
| Keep VMware VMs and tools unchanged on AWS | VMware Cloud on AWS (from Broadcom), or Amazon EVS |
| Import one VM image as an AMI | VM Import/Export |
| Recover servers to AWS after a disaster, RPO in seconds | Elastic Disaster Recovery |
| Self-managed Oracle on a VM to a managed service | Replatform: RDS (with DMS, previous lesson) |
