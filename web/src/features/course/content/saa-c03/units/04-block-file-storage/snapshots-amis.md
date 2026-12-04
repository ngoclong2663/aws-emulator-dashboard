AWS doesn't back up your EBS volumes for you. **Snapshots** are how you do it, and they are also how a volume moves to another zone, Region or account.

## How snapshots work

- A snapshot is a **point-in-time, incremental** copy: the first one holds every written block, later ones only the blocks that changed. Each snapshot can still restore the whole volume by itself.
- Snapshots are stored in S3 that EBS manages. You can't see them in a bucket or with the S3 API.
- A snapshot belongs to a **Region**, not a zone: you can create a volume from it in any zone of that Region. That's how a volume "moves" to another zone.
- **Copy** a snapshot to another Region for disaster recovery, or to the same Region with encryption turned on (the way to encrypt an unencrypted volume's data).
- **Share** a snapshot with other accounts, or make it public. Encrypted snapshots can't be public; to share one, it needs a customer managed KMS key (used for it or associated with it) that the other account may use.
- Deleting an old snapshot doesn't break the newer ones: blocks still referenced are kept. It also may not save much, for the same reason.
- **Block public access for snapshots**, a Region setting, stops anyone from sharing snapshots publicly.

**Trap:** "Move an EBS volume to another Availability Zone" is never "detach and attach in the other zone". It's snapshot, then create a volume from the snapshot in the new zone.

## Features that change the price or the speed

| Feature | What it does | Choose it when |
|---|---|---|
| **Snapshots Archive** | Moves a snapshot to a tier up to 75% cheaper. It becomes a full (not incremental) snapshot. Minimum 90 days; restoring takes up to 72 hours, and you must restore it before using it | Monthly or yearly snapshots kept for compliance and rarely needed |
| **Fast snapshot restore** | A volume created from the snapshot, in a zone you chose, is fully initialized at once, with no first-read delay. Billed for the time it's enabled, per snapshot and per zone | Volumes must deliver full performance as soon as they're created (fast scaling, quick recovery) |
| **Recycle Bin** | Deleted snapshots, EBS-backed AMIs and volumes are kept for a retention period you set, and can be recovered. Rules can be locked | Protect against accidental or malicious deletion |
| **Snapshot lock** | Prevents deleting a snapshot for a set time (write once, read many) | Compliance that needs backups nobody can delete early |

Without fast snapshot restore, a volume created from a snapshot loads its blocks from S3 the first time each is read, so first reads are slow. You can also read every block once yourself to initialize it.

**Trap:** archiving daily incremental snapshots usually costs **more**, because each archived snapshot is full. The archive tier is for long-kept, rarely read ones.

## Automating backups

| Tool | What it covers |
|---|---|
| **Amazon Data Lifecycle Manager** | Creates, keeps and deletes EBS snapshots and EBS-backed AMIs on a schedule, chosen by tags; can copy them to other Regions and accounts. No extra cost. Only for EBS |
| **AWS Backup** | One backup plan across many services (EBS, EC2, EFS, FSx, RDS, DynamoDB, S3 and more), across accounts with Organizations, with vaults and vault locks (unit 15) |

A question that's only about EBS snapshots on a schedule fits Data Lifecycle Manager. One that spans services, accounts or central compliance fits AWS Backup.

## AMIs

An **Amazon Machine Image** is what an instance boots from: for an EBS-backed AMI, snapshots of its volumes, a block device mapping and launch permissions.

- An AMI belongs to one **Region**. To launch the same server elsewhere, **copy the AMI** to that Region.
- You can share an AMI with other accounts, or across an organization. With encrypted snapshots, the accounts also need access to the KMS key.
- A **golden AMI** (an image with the software already installed) shortens the time to boot a ready server, compared with installing everything in user data at each launch. Auto Scaling uses this (unit 5).

**Trap:** "Launch identical instances in another Region quickly" is copy the AMI, not copy the instance or the running volume.

*This console has no snapshot or AMI pages: this lesson is theory only.*
