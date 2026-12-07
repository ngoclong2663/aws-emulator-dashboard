New buckets are **private**: only the account that owns them can use them, until a policy says otherwise. This lesson covers who can reach a bucket and how its data is encrypted.

## Who can access a bucket

| Tool | Attached to | Use it for |
|---|---|---|
| **IAM policy** | A user, group or role | What your own principals may do in S3 |
| **Bucket policy** | The bucket | Other accounts, services, anonymous access, and conditions for everyone (IP range, VPC endpoint, TLS, encryption) |
| **Access point** | A named endpoint on the bucket, with its own policy | One entry point per application or team, instead of one huge bucket policy; can be limited to a VPC |
| **ACLs** | Bucket or object | Legacy. Disabled by default |
| **Presigned URL** | One object and one operation | Temporary access for someone with no AWS credentials |

Rules of evaluation:

- An explicit **Deny** anywhere wins. Otherwise access needs an **Allow**.
- Inside one account, an Allow in either the IAM policy or the bucket policy is enough. **Across accounts**, both sides must allow: the other account's IAM policy *and* your bucket policy.
- Useful bucket policy conditions: `aws:SecureTransport` (deny plain HTTP), `aws:SourceVpce` or `aws:SourceVpc` (only through a VPC endpoint), `aws:SourceIp`, `aws:PrincipalOrgID` (only accounts in your organization).

**Object Ownership** decides who owns uploaded objects. Since April 2023, new buckets use **Bucket owner enforced**: ACLs are disabled and the bucket owner owns every object, even objects other accounts upload. Policies do all access control. Older material asks you to grant `bucket-owner-full-control` ACLs on cross-account uploads; with ACLs disabled that's no longer needed.

## Block Public Access

Four settings that override any policy or ACL that would make data public: `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`. They exist at the **organization**, **account**, **bucket** and **access point** levels, and the most restrictive combination wins. New buckets have all four turned on.

**Trap:** a bucket policy that allows `"Principal": "*"` still doesn't make objects public while Block Public Access is on. And to stop *anyone* in the account from making a bucket public, turn it on at the account (or organization) level, not bucket by bucket.

**Trap:** "Serve a website's files from S3 without making the bucket public" is CloudFront with **origin access control (OAC)**: the bucket policy allows only that distribution (unit 11).

## Presigned URLs

A presigned URL carries the signer's credentials in its query string. Anyone holding it can `GET` (or `PUT`) that one object until it expires.

- It has the **permissions of whoever signed it**. If that principal loses access, the URL stops working.
- Lifetime: up to **7 days** when signed with an IAM user's long-term keys; up to 12 hours from the console. Signed with temporary credentials (a role), it stops working when the session ends, even if it was given a longer expiry.
- Typical design: an app authenticates the user, then hands back a presigned `PUT` URL, so the browser uploads straight to S3 without passing the file through the app's servers.

## Encryption at rest

Every new object is encrypted. Since January 2023 the default is **SSE-S3**.

| Option | Keys | Choose it when |
|---|---|---|
| **SSE-S3** | Managed by S3 | The default; no key management, no extra cost |
| **SSE-KMS** | A KMS key (AWS managed or customer managed) | You need control over the key: its policy, rotation, CloudTrail logs of each use, the ability to disable it |
| **DSSE-KMS** | KMS, two layers of encryption | A rule demands two independent layers |
| **SSE-C** | You send the key with every request | You must hold the keys yourself; S3 never stores them |
| **Client-side** | Yours, before upload | Data must be encrypted before it leaves your systems |

- With SSE-KMS, every request calls KMS, which costs money and counts against KMS request quotas. **S3 Bucket Keys** cut those calls by up to 99%.
- A reader needs `kms:Decrypt` on the key as well as `s3:GetObject`. Cross-account access to SSE-KMS objects needs a customer managed key whose key policy allows the other account.
- **SSE-C is disabled by default** for new buckets since April 2026, and for existing buckets in accounts that have no SSE-C objects. An upload with SSE-C headers gets `403` until the bucket's encryption settings allow it again.
- Changing the default encryption affects only new objects. To re-encrypt existing ones, copy them (S3 Batch Operations does it at scale).

For encryption **in transit**, S3 accepts HTTPS. Enforce it with a bucket policy that denies requests where `aws:SecureTransport` is `false`.

```tryit
{
  "title": "SSE-KMS with your own key",
  "href": "/s3/course-sse",
  "steps": [
    {
      "text": "In a shell pointed at the emulator, create a key, and a bucket whose default encryption is SSE-KMS with that key and a Bucket Key:",
      "code": "KEY=$(aws kms create-key --description \"course s3 key\" --query KeyMetadata.KeyId --output text)\naws kms create-alias --alias-name alias/course-s3 --target-key-id \"$KEY\"\naws s3api create-bucket --bucket course-sse\naws s3api put-bucket-encryption --bucket course-sse --server-side-encryption-configuration \\\n  '{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"aws:kms\",\"KMSMasterKeyID\":\"alias/course-s3\"},\"BucketKeyEnabled\":true}]}'"
    },
    "Open the bucket `course-sse` and upload a small file. Open the object: its encryption is `aws:kms`, although the upload asked for nothing. The bucket's default applied.",
    "Open the key `course-s3` in KMS and press **Find what uses this key**: the bucket `course-sse`.",
    "Press **Disable**. Reload the bucket page and open the file: its preview can't be loaded, because S3 can't decrypt the object's data key without the key. Upload another file: refused too.",
    "Enable the key again, reload, and open the file: the preview is back."
  ],
  "note": "Disabling a key is the quick way to cut off data without deleting it: the objects stay, and enabling the key brings them back."
}
```

*The emulator evaluates bucket policies and encrypts with KMS keys, but doesn't run access points, and presigned URLs fail its checks.*
