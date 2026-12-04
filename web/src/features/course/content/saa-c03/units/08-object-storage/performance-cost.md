S3 scales by itself, but how you name keys, send requests and pay for them still changes speed and cost. This lesson ends with a table for the whole unit.

## Request rates

S3 supports at least **3,500** `PUT`/`COPY`/`POST`/`DELETE` and **11,000** `GET`/`HEAD` requests per second **per partitioned prefix**, and there's no limit on the number of prefixes. Older material quotes 5,500 reads per second; the current docs say 11,000.

- To go faster, spread the load over **several prefixes**: ten prefixes allow ten times the rate. Random key prefixes are no longer needed; any distinct prefixes work.
- While S3 adds capacity for a sudden jump, some requests get `503 Slow Down`. Clients retry with exponential backoff, which the SDKs do by themselves.

## Transfer speed

| Need | Feature |
|---|---|
| Faster uploads of large files | **Multipart upload**: parts in parallel (lesson 1) |
| Faster downloads of large files, or only part of a file | **Byte-range fetches**: `GET` with a `Range` header, several in parallel |
| Fast uploads from far away, over long distances | **S3 Transfer Acceleration**: clients send to the nearest CloudFront edge location, then over the AWS network to the bucket. Extra charge per GB, only when it's faster. Bucket names can't contain dots |
| Many users reading the same objects worldwide | **CloudFront** in front of the bucket, caching at the edge (unit 11) |
| Single-digit millisecond latency for compute in one zone | **S3 Express One Zone** in a directory bucket (lesson 2) |

**Trap:** "Users on several continents upload large files to one bucket, slowly" is Transfer Acceleration (or multipart upload as well). "Users download the same files slowly" is CloudFront.

Older material uses **S3 Select** to read part of a CSV or JSON object with SQL. It's closed to new customers since July 2024; query data in S3 with Athena instead (unit 14).

## Events

**Event notifications** send a message when objects are created, deleted, restored or replicated, or change storage class. Destinations: **SNS**, **SQS** (standard queues; FIFO queues aren't supported), **Lambda**, and **EventBridge**. Delivery is at least once and usually takes seconds.

Choose EventBridge for many targets, content filtering, archive and replay, or targets such as Step Functions. A classic design: an upload to a bucket triggers a Lambda function that makes a thumbnail.

**Trap:** a Lambda function triggered by uploads that writes its output into the **same** bucket and prefix calls itself in a loop. Write to another bucket or prefix.

## Paying for S3

You pay for storage (per GB-month, by class), requests, retrievals from the IA and Glacier classes, and data transfer out of the Region. Data coming **in** is free, and so is transfer from S3 to services in the same Region.

- **Requester Pays**: the requester pays for requests and downloads; the bucket owner still pays for storage. Requesters must be authenticated AWS principals (no anonymous access) and accept the charge in each request. Use it to share large datasets.
- **S3 Storage Lens** shows usage and activity across every bucket, account and Region of an organization, with recommendations such as buckets with incomplete multipart uploads.
- **Storage Class Analysis** suggests when to move data to Standard-IA; **S3 Inventory** lists objects, with their class and encryption, on a schedule.
- **S3 Batch Operations** runs one action (copy, tag, restore, invoke Lambda, re-encrypt) on billions of objects from a list.

## The whole unit in one table

| Requirement | Choose |
|---|---|
| Unknown or changing access, no rules to manage | S3 Intelligent-Tiering |
| Rarely read, must open in milliseconds | S3 Glacier Instant Retrieval |
| Archive, read back within hours | S3 Glacier Flexible Retrieval |
| Cheapest archive, kept for years | S3 Glacier Deep Archive |
| Recreatable, infrequent data at lower cost | S3 One Zone-IA |
| Move or delete objects as they age | Lifecycle rules |
| Copy to another Region, with a 15-minute guarantee | CRR with Replication Time Control |
| Undo accidental deletes and overwrites | Versioning |
| WORM records nobody can delete | Object Lock, compliance mode |
| Temporary access to one object without AWS credentials | Presigned URL |
| Stop any bucket in the account from going public | Block Public Access at the account level |
| Control and audit encryption keys | SSE-KMS with a customer managed key (and Bucket Keys) |
| Upload a file larger than 5 GB | Multipart upload |
| Faster uploads from distant users | Transfer Acceleration |

*The emulator doesn't measure request rates or bill anything: this lesson is theory only.* Next: the unit's quiz, then this unit's lab, *Documents encrypted with a key you control*.
