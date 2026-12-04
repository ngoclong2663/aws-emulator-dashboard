Two kinds of bucket rules work on objects for you: **lifecycle** rules change their storage class or delete them as they age, and **replication** rules copy them to another bucket. Both are configured once and then run without code.

## Lifecycle rules

A rule applies to the whole bucket or to a filter (a prefix, tags, an object size range) and holds actions:

| Action | What it does |
|---|---|
| **Transition** | Moves objects to a cheaper class a number of days after creation |
| **Expiration** | Deletes objects after a number of days (in a versioned bucket, it adds a delete marker) |
| **Noncurrent version** transition or expiration | Acts on old versions, days after they stopped being current; can keep the newest *N* |
| **Expired delete markers** | Removes delete markers that have no versions left behind them |
| **Abort incomplete multipart uploads** | Deletes the parts of uploads not completed within *N* days |

Transitions only go **down** the "waterfall": from Standard to Standard-IA, Intelligent-Tiering, One Zone-IA, Glacier Instant Retrieval, Glacier Flexible Retrieval, then Glacier Deep Archive. A rule never moves an object back up to Standard; for that you copy the object. Flexible Retrieval can still go to Deep Archive, and Deep Archive goes nowhere.

Rules to remember:

- **Small objects aren't transitioned by default.** Since September 2024, objects under 128 KB stay where they are, because the per-object costs of a transition and of the colder class outweigh the saving. A size filter can override this.
- **The 30-day wait is gone.** Older material says an object must stay 30 days in Standard before a rule can move it to Standard-IA or One Zone-IA. AWS removed that limit in July 2026. The classes' minimum storage charges (30, 90, 180 days) still apply, so moving data that's deleted soon after can cost more.
- Each transition is a billed request per object. Millions of small objects can cost more to move than they save.
- A rule runs about once a day, so changes aren't instant.

**Trap:** "Logs are read often for 30 days, sometimes for a year, then deleted after 7 years" is one rule: transition to Standard-IA (or Glacier Instant Retrieval) at 30 days, to Glacier Deep Archive at 365 days, expire at 2,555 days.

**Trap:** a bucket bill that keeps growing although "nothing is stored" often means incomplete multipart uploads or old versions. The fix is a rule that aborts incomplete uploads and expires noncurrent versions.

**Storage Class Analysis** watches a bucket's access patterns and suggests when to move data to Standard-IA, which helps write these rules. When the pattern is unknown, Intelligent-Tiering avoids the rules altogether.

## Replication

| Type | Destination | Typical reason |
|---|---|---|
| **Cross-Region Replication (CRR)** | A bucket in another Region | Disaster recovery, lower latency elsewhere, compliance copies far apart |
| **Same-Region Replication (SRR)** | A bucket in the same Region | Gathering logs in one bucket, a copy in another account, test copies |

How it works:

- **Versioning must be on** in both buckets. S3 assumes an IAM role you give it to read the source and write the destination.
- The destination can be in **another account**. You can make the destination account the owner of the replicas, and choose a different storage class for them (for example Glacier Deep Archive for a DR copy).
- Replication is asynchronous; most objects copy within seconds to minutes. **S3 Replication Time Control (RTC)** adds a 15-minute target for 99.99% of objects, backed by an SLA, plus metrics and alerts.
- Two-way replication (with replica modification sync) keeps buckets in two Regions in step; a **Multi-Region Access Point** gives applications one endpoint in front of them.

What is **not** replicated by default:

- **Objects that existed before** the rule. Copy them with **S3 Batch Replication**.
- **Delete markers**, unless you turn on delete marker replication. A delete **with a version ID** is never replicated, so a malicious delete in the source doesn't remove data in the destination.
- **Replicas of replicas**: replication doesn't chain from bucket B to bucket C. Each rule copies only objects written to its own source (Batch Replication can copy replicas).
- Objects in Glacier Flexible Retrieval, Glacier Deep Archive, or the optional archive tiers of Intelligent-Tiering, until they're restored and copied to another class.
- Actions of the source bucket's lifecycle rules, and changes to bucket settings. Give the destination its own rules.

Encrypted objects (SSE-S3, SSE-KMS, SSE-C) are replicated; for SSE-KMS, the replication role needs permission to use the keys on both sides.

**Trap:** "Turned on CRR, but the old objects aren't in the destination" is expected behaviour: run Batch Replication.

**Trap:** "A copy in another Region within 15 minutes, with a guarantee" is CRR **with RTC**, not CRR alone.

*Lifecycle and replication need time and a second Region to observe; the emulator doesn't run them, so this lesson is theory only.*
