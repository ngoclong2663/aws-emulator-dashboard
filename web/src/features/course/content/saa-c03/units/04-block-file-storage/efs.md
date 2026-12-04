**Amazon EFS** is a managed NFS file system for Linux. Many clients mount it at once, it grows and shrinks with the files you store, and you pay for what's stored, not for a size you chose.

## What it is

- Protocol: **NFS v4.0 and v4.1**. Clients: EC2, ECS, EKS, Fargate and Lambda, and on-premises Linux servers over Direct Connect or VPN.
- **Linux only.** Windows clients aren't supported; a Windows file share is FSx for Windows File Server.
- It scales to petabytes with no capacity to provision.
- You reach it through a **mount target** in each Availability Zone of your VPC. A mount target has a security group, which must allow NFS (TCP port 2049) from the clients.
- POSIX permissions, plus **access points**: an entry point for one application that forces a user identity and a root directory.
- Encryption at rest with KMS is chosen **when you create** the file system. Encryption in transit (TLS) is chosen when you mount it, with the EFS mount helper.

## File system types

| Type | Data is stored | Use when |
|---|---|---|
| **Regional** (recommended) | Redundantly across several Availability Zones | Production: the file system survives the loss of a zone |
| **One Zone** | In one zone, backed up automatically with AWS Backup | Dev and test, or data you can recreate, at a lower price |

**Trap:** "Highly available, shared across Availability Zones" rules out One Zone, even if it's cheaper.

## Storage classes and lifecycle

| Class | For | First-byte latency | Minimum |
|---|---|---|---|
| **Standard** | Active files | As low as about 1 ms for reads | – |
| **Infrequent Access (IA)** | Files read a few times a quarter | Tens of ms | Each file billed as at least 128 KiB |
| **Archive** | Files read a few times a year or less | Tens of ms | 128 KiB a file; 90 days storage |

**Lifecycle management** moves files that haven't been read for a while. Defaults: into IA after 30 days without access, into Archive after 90 days. By default a file **stays** in IA or Archive when it's read again; set **Transition into Standard: On first access** if reads should be fast again. Reading from IA or Archive is charged per GB.

Archive needs a Regional file system with Elastic throughput.

## Performance

**Throughput modes:**

| Mode | How it works | Choose it when |
|---|---|---|
| **Elastic** (default, recommended) | Scales up and down by itself; you pay for the data read and written | Spiky or unpredictable load, or average use at 5% of peak or less |
| **Provisioned** | You set the throughput, independent of size | Steady, known throughput higher than size would give you |
| **Bursting** | Throughput grows with the data stored in Standard (50 KiB/s per GiB baseline), plus burst credits | Throughput that tracks size; if credits run out, move to Elastic or Provisioned |

**Performance modes:** **General Purpose** (default, lowest latency, recommended for every file system) and **Max I/O** (previous generation, higher latency; not available with Elastic throughput or One Zone).

**Trap:** older material answers "thousands of clients in parallel" with Max I/O. Current guidance is General Purpose for every file system (Elastic throughput for spiky load): Max I/O only adds latency, and it can't be combined with Elastic throughput.

**Trap:** a file system with **Bursting** throughput that's small (a few GiB) but busy runs out of credits and slows down. The fix is Elastic (or Provisioned) throughput, not adding dummy data.

## Copies

**EFS replication** keeps a read-only copy in another Region (or the same one), continuously, with an RPO and RTO of minutes. AWS Backup takes scheduled backups.

## EFS or EBS

| | EBS | EFS |
|---|---|---|
| Attached to | One instance (Multi-Attach aside), one zone | Many clients, across zones and on-premises |
| Capacity | You provision it | Grows by itself |
| Pay for | The provisioned size | The data stored |
| Typical | Boot disk, a database on an instance | Shared content, home directories, containers that share state |

A web fleet behind a load balancer that must serve the same uploaded files from every instance is the classic EFS answer.

*The console has no EFS page, but the designer places file systems: this unit's lab, "Uploads that every server can see", shares one between the servers of an Auto Scaling group. The emulator creates the file system and its mount targets; its instances don't boot, so nothing mounts it there.*
