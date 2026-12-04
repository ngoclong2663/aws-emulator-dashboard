KMS is the default answer, but not the only one. Some companies must hold their keys in hardware nobody else controls, some must supply the key themselves, and every storage service has its own switches. This lesson sorts the choices and the steps to encrypt something that was created without encryption.

## AWS CloudHSM

**CloudHSM** gives you **single-tenant** hardware security modules in your VPC. You create a cluster, put HSMs in at least two Availability Zones for high availability, and manage the users and keys yourself. AWS runs the hardware but can't see or use your keys: if you lose the HSM credentials, nobody can recover the keys.

| Question | KMS | CloudHSM |
|---|---|---|
| Who manages the keys | AWS runs the service, you control use through policies | You alone, inside the HSM |
| Tenancy | Multi-tenant service | Dedicated HSMs |
| Validation | FIPS 140-3 Security Level 3 | FIPS 140-3 Level 3 (current `hsm2m.medium` type) |
| Interfaces | AWS APIs, integrated with most services | Industry standards: PKCS #11, JCE, Microsoft CNG and KSP, OpenSSL |
| Typical use | Encryption at rest in AWS services | SSL/TLS offload for your own web servers, Oracle TDE, a certificate authority's private keys, apps that need PKCS #11 |

Older material says KMS is validated only at FIPS 140-2 Level 2 and that you need CloudHSM for Level 3. Today the KMS HSMs are validated at FIPS 140-3 Level 3, so "Level 3" alone no longer points to CloudHSM. **Single tenancy**, **exclusive control of the keys**, or a standard API such as **PKCS #11** still do.

### Custom key stores and imported keys

Two KMS features sit between the two services:

| Feature | What it does |
|---|---|
| **AWS CloudHSM key store** | KMS keys whose material lives in *your* CloudHSM cluster. Services still call KMS, but every operation runs in your HSMs. Symmetric keys only, lower throughput, and you keep the cluster running |
| **External key store** (XKS) | KMS keys backed by an HSM **outside AWS**. Every request leaves AWS, so latency and availability depend on you |
| **Imported key material** (BYOK) | You generate the material and import it into a normal KMS key. You can set an expiry and delete the material at once, which KMS-generated material doesn't allow |

AWS recommends custom key stores only when a regulation requires them. Imported material is usually the lighter answer to "we must generate the key ourselves".

## S3 encryption options

Every new object in S3 is encrypted. **SSE-S3** has been the default since January 2023; the bucket's default encryption can be changed to another option.

| Option | Who holds the key | Choose when |
|---|---|---|
| **SSE-S3** | S3, with keys you never see | The default. Encrypted, no cost, nothing to manage |
| **SSE-KMS** | A KMS key (AWS managed `aws/s3` or customer managed) | You need to control or audit key use, or separate permissions: a reader needs both `s3:GetObject` and `kms:Decrypt` |
| **DSSE-KMS** | KMS, applied in two layers | A rule demands two independent layers of encryption |
| **SSE-C** | You send the key with every request; S3 doesn't store it | Keys must stay entirely outside AWS. Lose the key and you lose the object |
| **Client-side** | You encrypt before uploading | S3 must never see plaintext |

With SSE-KMS on a busy bucket, turn on an **S3 Bucket Key**: S3 gets a short-lived bucket-level key from KMS and makes data keys from it, which cuts KMS request costs by up to 99 percent. Bucket Keys don't work with DSSE-KMS.

**Trap:** SSE-C is now off by default. Since April 2026 it's blocked on new general purpose buckets (and on existing buckets in accounts that had no SSE-C objects) until you allow it in the bucket's encryption settings. Older material presents it as always available.

To require encryption in transit, a bucket policy denies requests where `aws:SecureTransport` is `false`.

## Encryption at rest in other services

| Service | How |
|---|---|
| **EBS** | Encrypt volumes with a KMS key. Turn on **EBS encryption by default** per Region so every new volume and snapshot copy is encrypted. Snapshots of an encrypted volume are encrypted |
| **RDS and Aurora** | Choose encryption when you create the database; it covers storage, logs, backups, snapshots and replicas. You can't turn it off |
| **DynamoDB** | Always encrypted; choose an AWS owned key (default), the AWS managed key or a customer managed key |
| **EFS** | Encryption at rest is chosen at creation; in transit uses TLS through the mount helper |

### Encrypting something that wasn't encrypted

| Resource | Steps |
|---|---|
| EBS volume | Snapshot it, copy the snapshot with encryption on (or create a volume from it with encryption on), then swap the volume |
| RDS instance | Snapshot it, **copy the snapshot with encryption**, restore a new instance from the copy and point the application at it. RDS **blue/green deployments** can also create an encrypted green environment and switch over |
| S3 objects | Copy them onto themselves (S3 Batch Operations for many objects) with the new encryption setting |

**Trap:** you can't create an encrypted read replica of an unencrypted RDS instance, and you can't encrypt an existing instance in place. Older material gives the snapshot copy as the only route; blue/green is now documented too.
