**AWS Storage Gateway** puts AWS storage behind protocols that on-premises servers already speak. A gateway is a virtual machine in your data centre (VMware ESXi, Hyper-V, KVM or Nutanix AHV), a hardware appliance, or an EC2 instance. It keeps a local cache for fast access and stores the data in AWS.

## The gateway types

| Gateway | On-premises servers see | Data is stored in AWS as | Choose it when |
|---|---|---|---|
| **S3 File Gateway** | An NFS (v3, v4.1) or SMB file share | **Objects in your S3 bucket**, one file per object, readable by any AWS service | Files written on-premises must land in S3 (for analytics, ML, backup), with recent files cached locally |
| **Volume Gateway, cached** | iSCSI block volumes | Volumes in S3 managed by the gateway; the frequently read data stays in the local cache | Primary block storage in AWS, small local footprint |
| **Volume Gateway, stored** | iSCSI block volumes | The **whole** dataset stays on-premises; point-in-time snapshots go to AWS as EBS snapshots | Low latency to all of the data, with backups in AWS |
| **Tape Gateway** | A virtual tape library (iSCSI) for existing backup software | Virtual tapes in S3, archived to S3 Glacier Flexible Retrieval or S3 Glacier Deep Archive | Replace physical tapes without changing the backup software |

**Amazon FSx File Gateway** (local SMB cache in front of FSx for Windows File Server) is **no longer available to new customers** since October 2024; existing customers can keep using it. Older material still offers it as the answer for "low-latency on-premises access to FSx for Windows". Today that's FSx for Windows File Server reached over Direct Connect or VPN, or FSx for NetApp ONTAP with FlexCache.

## Details the exam uses

- **Volume sizes:** cached volumes up to 32 TiB each (32 volumes, 1 PiB per gateway); stored volumes up to 16 TiB each (32 volumes, 512 TiB per gateway).
- Volume snapshots are **EBS snapshots**: you can restore one to the gateway, or create an EBS volume from it and attach it to an EC2 instance. That makes Volume Gateway a path for recovering on-premises servers in AWS.
- Cached-volume data in S3 isn't visible through the S3 API. S3 File Gateway data **is**: the objects are in your bucket, with your lifecycle rules, versioning and replication.
- Tape Gateway archives to the Glacier classes; a retrieved tape comes back to the library before the backup software can read it.

**Trap:** "Keep all data on-premises for low latency and back it up to AWS" is **stored** volumes. "Store data in AWS, keep only hot data locally" is **cached** volumes or S3 File Gateway (block or file, depending on the protocol in the question).

**Trap:** Storage Gateway is for ongoing hybrid access. A one-time or scheduled bulk **move** of files into S3, EFS or FSx is AWS DataSync, and a move with no usable network is the Snow Family (unit 15).

## The whole unit in one table

| Requirement | Choose |
|---|---|
| Boot volume or general-purpose disk for one instance | EBS `gp3` |
| Consistent sub-millisecond latency, more than 80,000 IOPS, highest durability | EBS `io2` |
| Large sequential throughput at low cost (logs, big data) | EBS `st1` |
| Cold block data at the lowest cost | EBS `sc1` |
| Fastest temporary space, lost on stop | Instance store |
| Back up EBS on a schedule | Snapshots with Data Lifecycle Manager (or AWS Backup across services) |
| Move a volume to another zone or Region | Snapshot, copy, create a volume |
| Same server in another Region | Copy the AMI |
| Shared Linux file system, grows by itself | EFS (Regional; lifecycle to IA and Archive) |
| Windows file shares with Active Directory | FSx for Windows File Server |
| HPC or ML over data in S3 | FSx for Lustre (Scratch for temporary, Persistent for long-term) |
| NetApp, or NFS + SMB + iSCSI on the same data | FSx for NetApp ONTAP |
| Move a ZFS or Linux NFS server as is | FSx for OpenZFS |
| On-premises files into S3 over NFS or SMB | S3 File Gateway |
| On-premises iSCSI backed by AWS | Volume Gateway (cached or stored) |
| Replace backup tapes | Tape Gateway |

*Storage Gateway doesn't run in the emulator: this lesson is theory only.* Next: the unit's quiz, then this unit's lab, *Uploads that every server can see*.
