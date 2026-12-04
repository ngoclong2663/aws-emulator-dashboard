Every object has a **storage class**. It sets the price per GB, the cost and speed of reading it back, how many Availability Zones hold it, and the minimum time you pay for. You choose it per object at upload (S3 Standard if you don't, unless the bucket has another default storage class), and lifecycle rules change it later (lesson 3).

## The classes

| Class | Zones | First byte | Minimum duration | Retrieval fee | For |
|---|---|---|---|---|---|
| **S3 Standard** | 3 or more | Milliseconds | – | No | Active data, the default |
| **S3 Intelligent-Tiering** | 3 or more | Milliseconds (archive tiers: hours) | – | No | Unknown or changing access |
| **S3 Standard-IA** | 3 or more | Milliseconds | 30 days | Per GB | Read about once a month, must be fast |
| **S3 One Zone-IA** | **1** | Milliseconds | 30 days | Per GB | Data you can recreate, such as copies |
| **S3 Express One Zone** | **1** | Single-digit ms | – | No | The lowest latency, in directory buckets |
| **S3 Glacier Instant Retrieval** | 3 or more | Milliseconds | 90 days | Per GB, higher | Read a few times a year, must be fast |
| **S3 Glacier Flexible Retrieval** | 3 or more | Minutes to hours | 90 days | Depends on speed | Archives, backups |
| **S3 Glacier Deep Archive** | 3 or more | Hours | 180 days | Depends on speed | Long-term retention, the cheapest |

More details the exam uses:

- Standard-IA, One Zone-IA and Glacier Instant Retrieval bill each object as at least **128 KB**. Many tiny objects belong in Standard.
- Every class except the one-zone classes is designed for eleven nines of durability across zones. **One Zone-IA** and **Express One Zone** are lost if their zone is destroyed.
- Deleting or moving an object before its minimum duration still charges the rest of that duration.
- **Intelligent-Tiering** charges a small monitoring fee per object and moves each object by itself: to an Infrequent Access tier after 30 days without access, to Archive Instant Access after 90 days, and back to Frequent Access when it's read, with no retrieval fee. You can also turn on the optional Archive Access (90 days or more) and Deep Archive Access (180 days or more) tiers, which need a restore like the Glacier classes. Objects under 128 KB stay in the frequent tier and aren't charged for monitoring.
- **Express One Zone** lives in **directory buckets**, which sit in one zone you choose, so place compute in that zone. It suits ML training and analytics that read the same data many times.
- Reduced Redundancy Storage is a legacy class; AWS recommends against it.

**Trap:** "Access pattern is unknown" or "changes over time, and the team doesn't want to manage rules" is **Intelligent-Tiering**. "Accessed once a quarter, must be available in milliseconds" is **Glacier Instant Retrieval**, not Flexible Retrieval.

**Trap:** "Lowest cost, data must survive the loss of an Availability Zone" rules out One Zone-IA, even for infrequent access.

## Restoring from the archive classes

Objects in Glacier Flexible Retrieval and Glacier Deep Archive (and the optional archive tiers of Intelligent-Tiering) can't be read directly. You **restore** them first: S3 makes a temporary copy for the number of days you choose, and the object stays in its archive class.

| Retrieval | Flexible Retrieval | Deep Archive |
|---|---|---|
| **Expedited** | 1 to 5 minutes (buy **provisioned capacity** to guarantee it) | Not available |
| **Standard** | 3 to 5 hours | Within 12 hours |
| **Bulk** | 5 to 12 hours, free | Within 48 hours |

For millions of objects, one **S3 Batch Operations** job sends the restores. An event notification can tell an application when a copy is ready. Each archived object also carries 40 KB of metadata that's billed, so archiving millions of tiny files can cost more than it saves.

**Trap:** "Retrieve archived data within minutes, occasionally" is Flexible Retrieval with Expedited retrieval. If the request must never be refused, add provisioned capacity. Deep Archive has no Expedited option.

## S3 Glacier the service, and S3 Glacier the classes

Two different things share the name.

- The **S3 Glacier storage classes** (above) are part of S3: objects in buckets, the S3 API, lifecycle rules, Object Lock.
- The original standalone service, now called **Amazon Glacier**, stores **archives** in **vaults** through its own API, with **Vault Lock** policies for WORM rules. It **stopped accepting new customers on December 15, 2025**. Existing customers keep their vaults and data, and AWS recommends the S3 Glacier storage classes for anything new.

Older material asks about creating vaults, uploading archives and Vault Lock. For new designs, the same needs are met with a bucket, a Glacier storage class, and **S3 Object Lock** for WORM retention (lesson 5).

*The emulator stores objects in Standard; the classes and restores behave as described only on AWS. This lesson is theory only.*
