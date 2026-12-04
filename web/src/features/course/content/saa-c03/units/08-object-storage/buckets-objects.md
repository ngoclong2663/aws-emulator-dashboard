**Amazon S3** stores **objects** in **buckets**. An object is a file plus its metadata, found by its **key** (its full name, such as `invoices/2026/12/04.pdf`). There's no file system and no disk to size: you pay for what you store and for the requests you make.

## Buckets

- A general purpose bucket lives in **one Region**, chosen when you create it. Its data doesn't leave that Region unless you copy or replicate it.
- Bucket names are **unique across all accounts** in a partition: 3 to 63 characters, lowercase letters, numbers, hyphens and dots. You can't rename a bucket or move it to another Region.
- Since March 2026 you can also create a bucket in your **account regional namespace**: the name ends with your account ID, the Region and `-an`, and no other account can ever take it.
- An account can create **10,000** general purpose buckets by default (more on request; older material says 100). A bucket has no size limit and no limit on the number of objects.

**Trap:** a bucket is Regional, but the S3 console lists every bucket of the account in one view. "Store data only in the EU" means picking an EU Region for the bucket (and blocking other Regions with a policy), not a setting on each object.

## Objects and keys

There are no real folders. The console shows `invoices/2026/` as a folder, but it's only a **prefix** shared by keys. Prefixes still matter: request-rate limits apply per prefix (lesson 6), and lifecycle rules, replication rules and permissions can target a prefix.

Each object has:

- **System metadata** such as size, content type, last modified, storage class and encryption.
- **User metadata** (`x-amz-meta-…` headers), set at upload. To change it you copy the object onto itself.
- Up to 10 **tags** (key-value pairs) that you can change at any time and use in lifecycle rules, replication rules and IAM policies.
- A **version ID** if the bucket has versioning (lesson 5).

## Size limits

| Limit | Value |
|---|---|
| Largest object | **50 TB** (since December 2025; older material says 5 TB) |
| Largest single `PUT` | 5 GB |
| Multipart upload | Parts of 5 MiB to 5 GiB, up to 10,000 parts |
| Multipart recommended | From about 100 MB |
| Console upload | Up to 160 GB per file |

**Multipart upload** sends the parts in parallel and retries only the parts that fail, which makes large uploads faster and more reliable. The AWS CLI and SDKs switch to it by themselves above a threshold. Parts of an upload that was never completed stay stored and billed until a lifecycle rule aborts them (lesson 3).

**Trap:** "Upload a 20 GB file in one request" can't work: a single `PUT` stops at 5 GB. The answer is multipart upload.

## Consistency and durability

- S3 has **strong read-after-write consistency** for every `PUT`, `DELETE` and `LIST`, at no extra cost. Read an object right after writing it and you get the new data. Older material describes "eventual consistency for overwrites"; that ended in December 2020.
- Most storage classes are designed for **99.999999999% durability** (eleven nines) by storing data across at least three Availability Zones. The exceptions keep data in one zone (lesson 2).
- There's no locking: if two clients write the same key at once, the last write wins, unless the writes are conditional (`If-None-Match`, `If-Match`). Versioning keeps both.

## Ways to reach S3

- The **REST API** over HTTPS, through the console, the CLI or an SDK. Every request is authenticated with Signature Version 4, unless a policy allows anonymous access.
- **Path-style** URLs (`https://s3.region.amazonaws.com/bucket/key`) and **virtual-hosted-style** URLs (`https://bucket.s3.region.amazonaws.com/key`). New buckets use virtual-hosted style.
- From a VPC without internet access, through a **gateway endpoint** (free, route-table based) or an **interface endpoint** (PrivateLink, billed, reachable from on-premises too). Unit 2 covers both.

*The console's S3 pages create buckets, upload, download and delete objects. The emulator stores at most 1,000 objects and 64 MiB per bucket, and 16 MiB per request: limits of the emulator, not of S3.*
