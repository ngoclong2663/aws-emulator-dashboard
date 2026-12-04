# AWS KMS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

**Measured, works; not in the console or the designer yet.**

## 1. In one minute
KMS keeps encryption keys that never leave it. You ask it to encrypt, decrypt, or make data keys.

- A **customer managed key** is yours: you set its key policy, rotation, and whether it is enabled. AWS managed keys (`aws/s3`…) are made by services.
- A **symmetric** key (`SYMMETRIC_DEFAULT`) encrypts and decrypts up to 4 KB directly. For more, **envelope encryption**: `GenerateDataKey` returns a data key in plain text and encrypted; you encrypt with the plain one and keep the encrypted one.
- An **alias** (`alias/app`) names a key.
- Services use keys for you: S3 **SSE-KMS**, EBS, RDS, Secrets Manager, Parameter Store SecureStrings. **A disabled key makes their data unreadable** until it is enabled again.

## 2. How the API works
AWS JSON protocol (`X-Amz-Target: TrentService.<Operation>`), under the service name `kms`. Most operations take a key ID, key ARN, alias name or alias ARN.

| Group | Operations |
|---|---|
| Keys | `CreateKey`, `DescribeKey`, `ListKeys`, `EnableKey`, `DisableKey`, `ScheduleKeyDeletion` |
| Aliases | `CreateAlias`, `ListAliases`, `DeleteAlias` |
| Crypto | `Encrypt`, `Decrypt`, `GenerateDataKey`, `ReEncrypt` |
| Rotation | `EnableKeyRotation`, `GetKeyRotationStatus` (key ID or ARN only) |
| Tags | `TagResource`, `UntagResource`, `ListResourceTags` |

## 3. What AWS Emulator gives you

| Area | Result (measured) |
|---|---|
| Terraform | `aws_kms_key` (`enable_key_rotation = true`) and `aws_kms_alias` apply (the key in 8 s), re-plan with **no changes**, and destroy |
| Key | `Enabled`, `SYMMETRIC_DEFAULT`, `CUSTOMER` |
| `GetKeyRotationStatus` with an alias | `InvalidArnException`: "Key Aliases are not supported for this operation". AWS also wants a key ID or ARN there |
| Encrypt, decrypt | Round trip through the alias returns the plain text |
| `GenerateDataKey` `AES_256` | Returns a 32-byte key |
| **S3 SSE-KMS** | `put-object --server-side-encryption aws:kms --ssekms-key-id alias/…` returns `aws:kms` and the key's ARN |
| **Disabled key** | After `disable-key`, `get-object` on that object fails with `KMS.DisabledException` ("… is disabled"). After `enable-key`, it works again |
| Tags | The tagging API finds the key ([tagging.md](tagging.md)) |

Known gaps:
- Not measured: key policies and grants (are they enforced?), asymmetric and HMAC keys, multi-Region keys, imported key material, whether automatic rotation makes new key material, key deletion waiting periods, other services' use of the key (EBS, RDS, Secrets Manager).

## 4. Using it
```bash
aws kms describe-key --key-id alias/app --query 'KeyMetadata.[KeyId,KeyState,KeySpec,KeyManager]' --output text
CT=$(aws kms encrypt --key-id alias/app --plaintext $(printf secret | base64) --query CiphertextBlob --output text)
aws kms decrypt --ciphertext-blob $CT --query Plaintext --output text | base64 -d
aws kms generate-data-key --key-id alias/app --key-spec AES_256
aws s3api put-object --bucket site --key enc.txt --body enc.txt --server-side-encryption aws:kms --ssekms-key-id alias/app
aws kms get-key-rotation-status --key-id <key ID>    # not the alias
```

```hcl
resource "aws_kms_key" "key" {
  description         = "app"
  enable_key_rotation = true
}
resource "aws_kms_alias" "key" {
  name          = "alias/app"
  target_key_id = aws_kms_key.key.key_id
}
```
Add `kms = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
Not yet: there is no KMS page and no designer kind. **Resources by tag** lists a tagged key, because the tagging API returns it. The diagram draws it as a plain tile, **Open as a design** leaves it out ("Designs don't make this kind of resource"), and the **Cost** tab doesn't price it.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [AWS KMS developer guide](https://docs.aws.amazon.com/kms/latest/developerguide/), [S3 SSE-KMS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingKMSEncryption.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
