Almost every encryption question on the exam comes back to **AWS KMS** (Key Management Service). KMS holds keys that never leave its hardware security modules unencrypted, and AWS services call it to encrypt your data at rest. To pick the right answer you need to know the three kinds of key, who controls each one, and how a key policy decides who may use it.

## Three kinds of KMS key

| Kind | Who creates and controls it | Cost | Rotation | You can |
|---|---|---|---|---|
| **Customer managed key** | You | A monthly fee per key, plus requests | Optional automatic rotation, or on demand | Write the key policy, add grants, disable, schedule deletion, share with other accounts, audit every use in CloudTrail |
| **AWS managed key** (`aws/s3`, `aws/rds`, `aws/ebs`…) | A service creates it in your account the first time you use it | No monthly fee; requests may be charged | Every year, automatically; you can't change it | View it and audit its use in CloudTrail. You can't change its policy, use it in your own code, or share it with another account |
| **AWS owned key** | The service, in an AWS account | Free | Managed by the service | Nothing: you can't see or audit it |

AWS managed keys are a legacy type: services added since 2021 use an AWS owned key or let you choose a customer managed key. Older material says AWS managed keys rotate every three years; since 2022 they rotate every year.

**Trap:** "the company must control who can use the key, rotate it on its own schedule and share encrypted snapshots with another account" rules out AWS managed keys. Only a **customer managed key** can be shared, and an encrypted RDS or EBS snapshot can only be shared if its key can be.

## Key policies and grants

Every KMS key has exactly one **key policy**, a resource-based policy. Unlike most services, KMS doesn't let IAM policies work on their own: the key policy must allow it, either by naming principals directly or by trusting the account (`"Principal": {"AWS": "arn:aws:iam::111122223333:root"}`), which hands the decision to IAM policies in that account.

| Mechanism | Use it for |
|---|---|
| Key policy | The main rule: who administers the key, who may use it, which accounts may use it |
| IAM policy | Users and roles in the account, if the key policy trusts the account |
| **Grant** | Temporary, narrow permission for a principal, often created by a service on your behalf (EBS and RDS create grants to use your key for a volume or database) |
| Condition `kms:ViaService` | Allow the key only when the request comes through a given service, such as S3 in one Region |

Cross-account use needs both sides: the key policy in account A allows account B, and an IAM policy in account B allows its role to use the key.

**Trap:** an application gets `AccessDenied` from KMS although its IAM role allows `kms:Decrypt`. The key policy doesn't trust the account or the role. Fix the key policy.

## Envelope encryption

The KMS `Encrypt` operation takes at most **4 KB** of data. Services encrypt gigabytes with **envelope encryption**:

1. Call `GenerateDataKey`. KMS returns a data key twice: in plaintext, and encrypted under your KMS key.
2. Encrypt the data locally with the plaintext data key, then throw the plaintext key away.
3. Store the encrypted data key next to the encrypted data.
4. To read, send the encrypted data key to KMS `Decrypt`, then decrypt the data locally.

S3, EBS, RDS and DynamoDB all do this for you. Your own code does it with the **AWS Encryption SDK**. Every `Decrypt` is a KMS request, so a busy workload can hit KMS request quotas (`ThrottlingException`). S3 **Bucket Keys** reduce S3's calls to KMS (next lesson), and the Encryption SDK can cache data keys.

## Rotation and deletion

| Feature | How it works |
|---|---|
| Automatic rotation | Customer managed **symmetric** keys whose material KMS generated. Off by default; once on, every 365 days by default, configurable from 90 to 2,560 days |
| On-demand rotation | Rotate now, whatever the schedule; also works for imported key material |
| Manual rotation | Asymmetric keys, HMAC keys and keys in a custom key store: create a new key and move the **alias** to it |
| What rotation keeps | The key ID and ARN don't change. Older key material is kept, so data encrypted before the rotation still decrypts. Nothing is re-encrypted |
| Deletion | Only customer managed keys. You schedule it with a **waiting period of 7 to 30 days** (30 by default) and can cancel during it. After that, data encrypted with the key is lost for good |

**Trap:** if you aren't sure a key is unused, **disable** it instead of deleting it. A disabled key can be enabled again.

```tryit
{
  "title": "Encryption context, a disabled key, rotation and deletion",
  "href": "/kms/key?id=alias%2Fcourse-app",
  "steps": [
    {
      "text": "In a shell pointed at the emulator, create a key with an alias, and a secret encrypted with it:",
      "code": "KEY=$(aws kms create-key --description \"course app key\" --query KeyMetadata.KeyId --output text)\naws kms create-alias --alias-name alias/course-app --target-key-id \"$KEY\"\naws secretsmanager create-secret --name course-db --secret-string 'p4ssw0rd' --kms-key-id alias/course-app"
    },
    "Open the key `course-app`. In **Encrypt and decrypt**, add the context pair `tenant` = `acme`, type any text and press **Encrypt**, then **Decrypt**: the text comes back.",
    "Change the context value to `globex` and press **Decrypt**: KMS refuses. The context isn't secret, but it is bound to the ciphertext, so a ciphertext copied to another tenant's record can't be decrypted there. Set it back to `acme`.",
    "Press **Generate data key**: one key in plain text, to encrypt data yourself and then forget, and the same key encrypted, to store next to the data. That is envelope encryption.",
    "In **Used by**, press **Find what uses this key**: the secret `course-db`.",
    "Press **Disable**. Open `course-db` in Secrets Manager and press **Retrieve secret value**: refused, because its key is disabled. Back on the key, press **Enable**, and the secret reads again.",
    "Under **Key rotation**, press **Edit**, turn rotation on with 90 days, and save. Press **Rotate now**: a second rotation is listed shortly after. The key ID doesn't change, and the ciphertext from step 2 still decrypts with `tenant` = `acme`.",
    "Press **Schedule key deletion** with a waiting period of 7 days. Try **Encrypt**: refused, the key is pending deletion. Press **Cancel key deletion**: the key comes back disabled. Press **Enable**."
  ],
  "note": "The emulator enforces the encryption context, the key's state and its key policy as KMS does, so these refusals are the ones an application gets on AWS."
}
```

## Keys are regional

A KMS key lives in one Region. Copying an encrypted snapshot or replicating encrypted objects to another Region means naming a key **in the destination Region**. **Multi-Region keys** are related keys in several Regions that share the same key ID and key material, so data encrypted in one Region can be decrypted in another without a call across Regions. Each replica still has its own key policy. You can't convert an existing single-Region key into a multi-Region key. Use them only when you need this, such as client-side encryption of data that moves between Regions or a DynamoDB global table encrypted by your own code.

*In the emulator a customer managed key really encrypts: disable it and S3, SQS, SNS, DynamoDB, Kinesis and Secrets Manager refuse to read or write what it protects. The designer places keys too; unit 8's lab encrypts a bucket and a table with one.*
