# AWS KMS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What KMS is, in one minute
KMS keeps encryption keys that never leave it. You ask it to encrypt, decrypt, or make data keys.

- A **customer managed key** is yours: you set its key policy, rotation, and whether it is enabled. AWS managed keys (`aws/s3`…) are made by services. A key has no name: an **alias** (`alias/app`) names it.
- A **symmetric** key (`SYMMETRIC_DEFAULT`) encrypts and decrypts up to 4 KB directly. For more, **envelope encryption**: `GenerateDataKey` returns a data key in plain text and encrypted; you encrypt with the plain one and keep the encrypted one.
- Services use keys for you: S3 **SSE-KMS**, SQS, DynamoDB, Secrets Manager, RDS, EFS, Kinesis, EBS, Parameter Store SecureStrings. **A disabled key makes their data unreadable** until it is enabled again.
- The **key policy** says who may use the key. With a statement for the account root, IAM policies decide. A service that writes to an encrypted resource for you (SNS to a queue, EventBridge to a queue, CloudFront reading a bucket) needs its own statement.
- **Rotation** makes new key material every year (365 days by default); what the old material encrypted still decrypts.
- A key is never deleted at once: **ScheduleKeyDeletion** waits 7 to 30 days (`PendingDeletion`), and the deletion can be cancelled until then.

```text
role (kms:Decrypt, kms:GenerateDataKey) ─→ queue, table, bucket, secret, stream ─ encrypts with ─→ key ─ alias/app
SNS, EventBridge, CloudFront ─ key policy statement ─────────────────────────────────────────────┘
```

## 2. How the API works
AWS JSON protocol (`X-Amz-Target: TrentService.<Operation>`), under the service name `kms`. Most operations take a key ID, key ARN, alias name or alias ARN.

| Group | Operations |
|---|---|
| Keys | `CreateKey`, `DescribeKey` (`KeyState`: `Enabled`, `Disabled`, `PendingDeletion`…), `ListKeys`, `EnableKey`, `DisableKey`, `ScheduleKeyDeletion`, `CancelKeyDeletion` |
| Policies | `GetKeyPolicy`, `PutKeyPolicy` |
| Aliases | `CreateAlias`, `ListAliases` (all, or `--key-id`), `DeleteAlias` |
| Crypto | `Encrypt`, `Decrypt`, `GenerateDataKey`, `ReEncrypt` |
| Rotation | `EnableKeyRotation`, `GetKeyRotationStatus` (key ID or ARN only) |
| Tags | `TagResource`, `UntagResource`, `ListResourceTags` |

## 3. What AWS Emulator gives you

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_kms_key` (`enable_key_rotation = true`, `deletion_window_in_days = 7`, a key policy) and `aws_kms_alias` apply (the key in 8 s), re-plan with **no changes**, and destroy |
| Key | `DescribeKey`: `Enabled`, `CUSTOMER`, `SYMMETRIC_DEFAULT`, `ENCRYPT_DECRYPT`, and the description |
| Rotation | `GetKeyRotationStatus` with the key ID: enabled, a rotation period of 365 days, and the next rotation a year after creation |
| `GetKeyRotationStatus` with an alias | `InvalidArnException`: "Key Aliases are not supported for this operation". AWS also wants a key ID or ARN there |
| Key policy | `GetKeyPolicy` returns the policy as written (an account root statement for `kms:*` and an SNS statement) |
| Aliases, tags | `list-aliases --key-id` returns the alias; `list-resource-tags` the tags |
| Encrypt, decrypt | Round trip through the alias returns the plain text |
| `GenerateDataKey` `AES_256` | Returns a 32-byte key |
| **Services report the key** | Each returns the key's full ARN (`arn:aws:kms:us-east-1:000000000000:key/<id>`): S3 `GetBucketEncryption` (`KMSMasterKeyID`, `aws:kms`, `BucketKeyEnabled: true`), SQS `KmsMasterKeyId` (with `KmsDataKeyReusePeriodSeconds` 300), DynamoDB `SSEDescription` (`ENABLED`, `KMS`, `KMSMasterKeyArn`), Secrets Manager `DescribeSecret` `KmsKeyId`, RDS `StorageEncrypted` and `KmsKeyId`, EFS `KmsKeyId` ([efs.md](efs.md)), Kinesis `KeyId` with `EncryptionType: KMS` ([kinesis.md](kinesis.md)) |
| **S3 SSE-KMS** | `put-object --server-side-encryption aws:kms --ssekms-key-id alias/…` returns `aws:kms` and the key's ARN |
| **Disabled key** | **Blocks every service measured.** S3 `GetObject` fails with `KMS.DisabledException`. SQS `SendMessage`: `KMS.DisabledException` ("… is disabled"). DynamoDB `PutItem`: `ValidationException` ("KMS key disabled error … DisabledException"). Secrets Manager `GetSecretValue`: `DecryptionFailure` ("Secrets Manager can't decrypt the secret value: … is disabled"). After `enable-key`, S3 and Secrets Manager answered again |
| SNS → encrypted queue | A message published to a topic reached the queue encrypted with the key, whose policy lets `sns.amazonaws.com` use it |
| Kinesis | `PutRecord` and `GetRecords` work on a stream encrypted with the key |
| Tagging API | Finds the key ([tagging.md](tagging.md)), not its alias |
| **Destroyed key** | Terraform's destroy schedules the deletion (7 days here). The key is then `PendingDeletion`, and **the tagging API still lists it, with its tags**, for that wait |
| Key list (measured 2026-12-07) | `ListKeys` includes AWS managed keys. `DescribeKey` on `alias/aws/<service>` creates that AWS managed key, as on AWS |
| **Encryption context** | **Enforced.** Decrypting with another context fails with `InvalidCiphertextException` and an empty message |
| Limits | `Encrypt` takes at most 4,096 bytes of plain text |
| Key states | A disabled key gives `DisabledException`; a key pending deletion `KMSInvalidStateException`. A cancelled deletion leaves the key `Disabled`. `DisableKey`, `EnableKey` and `ScheduleKeyDeletion` refuse an alias (`InvalidArnException`) |
| Rotation | Periods from 90 to 2,560 days. `RotateKeyOnDemand` is asynchronous: the new rotation is listed about a second later. `ListKeyRotations` gives each one's `KeyMaterialState` (`CURRENT` or `NON_CURRENT`), and ciphertext from before a rotation still decrypts |
| **Key policy and SNS** | **Enforced**: SNS can't deliver to a queue encrypted with a key whose policy doesn't allow `sns.amazonaws.com` ([sns.md](sns.md)) |
| Disabled key, more services | A Kinesis `GetRecords` fails with `KMSDisabledException`; SNS deliveries to an encrypted queue fail |
| Other key types | Signing (asymmetric), HMAC and multi-Region keys can be created and used |
| Designs | Two design stacks with keys (one with rotation, used by a bucket, a queue and its dead-letter queue, a table, a secret, a database and a file system; one without, used by a stream) applied, re-planned clean, and were read back block for block ([§5](#5-in-the-console)) |

### Known gaps
- Not measured: grants, EventBridge and CloudFront through an encrypted target, imported key material, whether a key is gone after its wait, what a disabled key does to RDS and EFS.
- Everything is in memory: keys, and the data encrypted with them, disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws kms describe-key --key-id alias/app --query 'KeyMetadata.[KeyId,KeyState,KeySpec,KeyManager]' --output text
KID=$(aws kms describe-key --key-id alias/app --query KeyMetadata.KeyId --output text)
aws kms get-key-rotation-status --key-id $KID    # not the alias
aws kms get-key-policy --key-id $KID --policy-name default --query Policy --output text
CT=$(aws kms encrypt --key-id alias/app --plaintext $(printf secret | base64) --query CiphertextBlob --output text)
aws kms decrypt --ciphertext-blob $CT --query Plaintext --output text | base64 -d
aws kms generate-data-key --key-id alias/app --key-spec AES_256
aws s3api put-object --bucket site --key enc.txt --body enc.txt --server-side-encryption aws:kms --ssekms-key-id alias/app
# Which key a resource uses:
aws s3api get-bucket-encryption --bucket site
aws sqs get-queue-attributes --queue-url https://127.0.0.1:9297/000000000000/jobs --attribute-names KmsMasterKeyId
aws dynamodb describe-table --table-name items --query Table.SSEDescription
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_kms_key" "k" {
  description             = "app"
  enable_key_rotation     = true
  deletion_window_in_days = 7
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "Account", Effect = "Allow", Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.me.account_id}:root" }, Action = "kms:*", Resource = "*" },
      { Sid = "Sns", Effect = "Allow", Principal = { Service = "sns.amazonaws.com" }, Action = ["kms:Decrypt", "kms:GenerateDataKey"], Resource = "*" },
    ]
  })
}
resource "aws_kms_alias" "k" {
  name          = "alias/app"
  target_key_id = aws_kms_key.k.key_id
}

resource "aws_sqs_queue" "q" {
  name              = "jobs"
  kms_master_key_id = aws_kms_key.k.arn
}
resource "aws_s3_bucket_server_side_encryption_configuration" "b" {
  bucket = aws_s3_bucket.b.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.k.arn
    }
    bucket_key_enabled = true
  }
}
```
Add `kms = "https://127.0.0.1:9297"` to the provider's `endpoints` (see [terraform.md](terraform.md)).

## 5. In the console
- **Keys** (`/kms`, epic 19): two views, **Customer managed keys** and **AWS managed keys** (`/kms?managed=aws`), with alias, ID, state, type, usage and rotation.
- **Key** (`/kms/key?id=`, an ID, ARN or alias): details, rotation (with its history, **Edit** for automatic rotation and its period, **Rotate now**), the key policy, grants and tags. **Disable**/**Enable** and **Schedule key deletion** (7 to 30 days, after typing the key's name) or **Cancel key deletion**, for customer managed keys only. **Encrypt and decrypt** runs text through the key with an optional encryption context, and **Generate data key** shows envelope encryption. **Used by** scans S3, SQS, DynamoDB, Secrets Manager, Parameter Store, RDS, EFS, Kinesis and SNS for resources that use the key, including those that use an AWS managed key by default.

- **Architecture designer:** the **KMS key** kind (`key`), with one option: "Rotate the key material every year" (on by default). A key sits outside the VPC.
  - **Its Terraform:** a key policy (`data.aws_iam_policy_document`) with the account root allowed `kms:*`, and only when needed, in this order: SNS (`kms:Decrypt`, `kms:GenerateDataKey`) when a topic subscribes a queue the key encrypts; EventBridge (the same) when a bus rule targets such a queue; CloudFront (`kms:Decrypt`, with `AWS:SourceArn` the distributions) when a distribution's origin is a bucket the key encrypts. Then the key (`description` and `Name` tag set to its name, `enable_key_rotation`, `deletion_window_in_days = 7`, the policy) and `alias/<name>`.
  - **Connections:** a bucket, queue, table, secret, database, file system or stream **encrypts with** a key. A bucket gets an SSE-KMS configuration with a bucket key; a queue `kms_master_key_id` (its dead-letter queue too); a table `server_side_encryption`; a secret `kms_key_id`; a database `storage_encrypted = true` and `kms_key_id`; a file system `kms_key_id`; a stream `encryption_type = "KMS"` and `kms_key_id`. A role that uses an encrypted bucket, queue, table, secret or stream may `kms:Decrypt` and `kms:GenerateDataKey` with the key, and a function triggered by an encrypted queue or stream may `kms:Decrypt` (one statement per key, after the others). Clients of a database or file system need no KMS permission. Without a key, nothing changes from older designs. A parameter can hold a key's ARN.
  - **Checks:** a component encrypted with more than one key is an error. A key that encrypts nothing is a warning (it still costs $1 a month).
- **Resources by tag:** keys come from the tagging API. Since it keeps listing a destroyed key for its wait, each key is checked with `DescribeKey`, and keys `PendingDeletion` or `PendingReplicaDeletion` are dropped. A key `DescribeKey` can't find is dropped too; any other `DescribeKey` failure keeps the key. A key's name is its `Name` tag; the alias isn't read.
- **Diagram:** a security tile with an **encrypts with** line from each tagged resource that uses it, read from the services above (S3, SQS, DynamoDB, Secrets Manager, RDS instances and clusters, EFS, Kinesis). A value that is an alias (name or ARN) is resolved with `ListAliases`; an ARN gives its key ID. A bucket without an encryption configuration has no line. These reads happen only when the stack has a tagged key.
- **Open as a design:** the key's fact is its rotation (`GetKeyRotationStatus`). Each `encryption` link becomes an **encrypts with** connection; the dead-letter queue's is folded into its queue. KMS statements in roles are left out: they come back from the connections. The key policy isn't read: the design writes it again, and it came back equal.
- **Cost tab:** at us-east-1 prices: $1 a month per key, and per use $0.03 per 10,000 requests, by you and by the services that use the key. With rotation on, a note says that the first and the second rotation each add $1 a month and later ones cost nothing; that isn't added. On a deployed stack the rotation comes from `GetKeyRotationStatus`.

## 6. Practical rules
1. Use the emulator to check which key each resource uses, the key policy, rotation, the encryption context, and what a disabled key breaks: S3, SQS, SNS, DynamoDB, Kinesis and Secrets Manager refuse.
2. Call `GetKeyRotationStatus` with the key ID or ARN, not the alias.
3. Give the key policy a statement for each service that writes to an encrypted resource for you: here as on AWS, SNS can't deliver without one.
4. Remember the wait: a destroyed key stays `PendingDeletion` (and in the tagging API) for its deletion window.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [AWS KMS developer guide](https://docs.aws.amazon.com/kms/latest/developerguide/), [key policies](https://docs.aws.amazon.com/kms/latest/developerguide/key-policies.html), [rotation](https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html), [deleting keys](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html), [AWS KMS pricing](https://aws.amazon.com/kms/pricing/), [S3 SSE-KMS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingKMSEncryption.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
