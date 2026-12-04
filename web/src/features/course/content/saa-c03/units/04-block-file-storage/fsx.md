**Amazon FSx** runs well-known file systems for you: AWS manages the servers, patches, failures and backups. There are four kinds, and the exam picks one by a single clue in the question.

## The four file systems

| FSx for… | Protocols | Clients | The clue in a question |
|---|---|---|---|
| **Windows File Server** | SMB | Windows (also Linux and macOS SMB clients) | Windows applications, Active Directory, NTFS permissions (ACLs), DFS, "lift and shift a Windows file server" |
| **Lustre** | Lustre client | Linux | High-performance computing, machine learning training, video rendering, "hundreds of GB/s", "process data from S3 at high speed" |
| **NetApp ONTAP** | NFS, SMB, iSCSI, NVMe | Linux, Windows, macOS | Existing NetApp, several protocols on the same data, block (iSCSI) and file together, SnapMirror |
| **OpenZFS** | NFS (v3 to v4.2) | Linux, Windows, macOS | Moving ZFS or Linux file servers, very low latency, snapshots and clones |

## FSx for Windows File Server

- A native Windows file system over **SMB**, joined to **Microsoft Active Directory** (AWS Managed Microsoft AD or your own). Users authenticate with AD; files have Windows ACLs.
- **Single-AZ** or **Multi-AZ** (a standby file server in another zone, with automatic failover).
- **SSD** for databases and latency-sensitive work, **HDD** for home directories and departmental shares at a lower price.
- Daily backups by default (using Windows Volume Shadow Copy), shadow copies so users restore their own files, data deduplication, DFS Namespaces to group several file systems under one name.
- On-premises users reach it over Direct Connect or VPN.

**Trap:** EFS is the wrong answer for any Windows file share: it's NFS for Linux.

## FSx for Lustre

A parallel file system for workloads that read and write huge datasets fast: up to terabytes per second and millions of IOPS, with sub-millisecond latency.

| Deployment | Data | Choose it for |
|---|---|---|
| **Scratch** | Not replicated; lost if a server fails | Short jobs, lowest cost (temporary processing) |
| **Persistent** | Replicated (within the zone; across zones with Intelligent-Tiering), failed servers replaced | Longer-running work that must not lose data |

- Storage classes: **SSD**, **HDD** (Persistent 1, with an optional SSD read cache), and **Intelligent-Tiering** (Persistent 2: pay for what you store, cold data moves to cheaper tiers by itself).
- **S3 integration:** link the file system to an S3 bucket (a data repository). Objects appear as files and load when first read; results can be written back to S3. The pattern is: data lake in S3, a Lustre file system for the compute job, results back to S3.
- Linux clients only.

**Trap:** "HPC" or "Lustre" plus "temporary" or "cost" is Scratch; plus "long-term" or "must not lose data" is Persistent.

## FSx for NetApp ONTAP

NetApp's ONTAP, managed. The answer when the company already runs NetApp, or one dataset must be reachable over **NFS, SMB and iSCSI** at once.

- Single-AZ or Multi-AZ.
- SSD storage plus a **capacity pool** that cold data moves to automatically, so you pay SSD prices for only part of the data.
- Snapshots, instant clones (FlexClone), compression and deduplication, **SnapMirror** replication (to another Region, or from on-premises NetApp), FlexCache for caching near users.

## FSx for OpenZFS

OpenZFS, managed, over NFS. The answer for moving ZFS or Linux NFS file servers without changes.

- Latency of a few hundred microseconds, up to millions of IOPS from cache.
- Instant snapshots and clones, compression.
- Multi-AZ (HA), Single-AZ (HA) or Single-AZ (non-HA); SSD or Intelligent-Tiering storage.

## FSx or EFS

| Requirement | Choose |
|---|---|
| Shared Linux files, no capacity planning, the simplest answer | EFS |
| Windows, SMB, Active Directory | FSx for Windows File Server |
| HPC or ML on data in S3, highest throughput | FSx for Lustre |
| NetApp features, or NFS + SMB + iSCSI on the same data | FSx for NetApp ONTAP |
| ZFS or a Linux NFS server moved as is, lowest latency | FSx for OpenZFS |

Every FSx type encrypts data at rest with KMS and has managed backups, which AWS Backup can also take (for Lustre, only Persistent file systems not linked to S3: on a linked one, the bucket is the durable copy).

*FSx doesn't run in the emulator: this lesson is theory only.*
