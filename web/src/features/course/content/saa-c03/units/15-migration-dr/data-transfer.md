Files and objects need moving too: a file share into S3 or EFS, a nightly feed from a partner, a petabyte archive. Choose by how much data there is, how fast the network is, and whether the move happens once or keeps happening.

## Do the arithmetic first

Time over the network = data ÷ usable bandwidth. Plan on about 80% of the link.

| Data | 1 Gbps link (~0.8 Gbps usable) | 10 Gbps link (~8 Gbps usable) |
|---|---|---|
| 10 TB | About 28 hours | About 3 hours |
| 100 TB | About 12 days | About 28 hours |
| 1 PB | About 4 months | About 12 days |

(100 TB = 800,000,000 megabits; at 800 Mbps that's 1,000,000 seconds, 11.6 days.) If the result fits the deadline, transfer online. If it doesn't, get a faster link for the project or move the data physically.

## AWS DataSync

**DataSync** copies files and objects, once or on a schedule, between:

- **On-premises or other storage:** NFS and SMB shares, HDFS, self-managed object storage, and other clouds' object storage
- **AWS storage:** **S3**, **EFS** and every **FSx** file system

For storage you manage (on-premises), you deploy a **DataSync agent**, a virtual machine next to the storage. Between AWS storage services in the same account, and between S3 and other clouds' object storage, no agent is needed.

What makes it better than a copy script:

- A purpose-built protocol: **one task can use up to 10 Gbps** of a link to AWS, with compression
- **Incremental** runs: only changed files are sent
- **Verification** of the data, **encryption** in transit, keeping metadata (permissions, timestamps)
- **Scheduling** and **bandwidth limits**, so a daytime run doesn't saturate the office link
- Over **Direct Connect** or a VPN, through a VPC endpoint, for private transfers

**Trap:** "Copy 50 TB of NFS data to EFS, then keep it in sync until cutover, with the least operational effort" is DataSync. Storage Gateway (unit 4) is for **ongoing hybrid access** from on-premises servers, not a one-time move.

## AWS Transfer Family

Many businesses exchange files with partners over **SFTP**, **FTPS**, **FTP** or **AS2** (EDI), and the partners won't change their scripts. **Transfer Family** runs managed servers for those protocols, plus browser-based **web apps**, storing files directly in **S3** or **EFS**.

| Choice | Options |
|---|---|
| Endpoint | **Public**; or **VPC-hosted**: internal only, or internet-facing with Elastic IPs and **security groups** to allow-list partner IPs |
| Users | **Service managed** (SSH keys stored in the service), **AWS Managed Microsoft AD**, or a **custom identity provider** through Lambda or API Gateway |
| After upload | **Managed workflows**: copy, tag, decrypt or run a Lambda function on each file |

Plain **FTP** isn't encrypted, so it's only allowed on an **internal VPC-hosted endpoint**. Over the internet, use SFTP or FTPS.

**Trap:** "Partners upload files over SFTP to an on-premises server; move this to AWS without changing the partners' clients" is Transfer Family with S3. Scheduled bulk copies between storage systems are DataSync.

## Snow Family: what's left

The Snow Family moved data **physically**: AWS shipped a rugged device, you filled it, shipped it back, and AWS loaded the data into S3. Most of it is gone:

| Device | Status |
|---|---|
| **Snowmobile** (a truck, up to 100 PB) | Retired in 2024 |
| **Snowcone** | Discontinued on November 12, 2024 |
| Previous-generation **Snowball Edge** models | Discontinued on November 12, 2024 |
| **Snowball Edge** (Storage Optimized 210 TB, Compute Optimized) | **Closed to new customers since November 7, 2025**. AWS no longer offers any Snow device to new customers. **Support ends on December 31, 2026** in commercial Regions |

Older material says "more than about 10 TB over a slow link, use Snowball; exabytes, Snowmobile". The exam guide still lists the Snow Family, so recognise the classic answer: **offline transfer when the network is too slow or absent, and edge compute in disconnected places**. For a real project today, AWS recommends:

- **Online:** DataSync, if needed over a temporary **Direct Connect hosted connection** from a partner for the project's duration
- **Offline:** **AWS Data Transfer Terminal**, a secure AWS facility where you bring your own storage devices and upload at high speed, or partner solutions
- **Edge compute:** **AWS Outposts** (racks or 2U servers) instead of Snowball Edge Compute Optimized

## Choosing

| Requirement | Choose |
|---|---|
| One-time or scheduled copy of NFS/SMB shares into S3, EFS or FSx | DataSync |
| Partners keep using SFTP, FTPS or AS2 | Transfer Family |
| On-premises apps keep reading and writing files that live in S3 | Storage Gateway (unit 4) |
| Database data, with changes until cutover | DMS (lesson 3) |
| Servers as a whole | AWS Transform MGN (lesson 4) |
| Hundreds of TB, deadline too short for the link | Exam: Snowball Edge. Today: a faster temporary link with DataSync, or Data Transfer Terminal |
| Upload faster to S3 from far away over the internet | S3 Transfer Acceleration (unit 8) |
