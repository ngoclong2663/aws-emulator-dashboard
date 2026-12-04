A database password in the source code ends up in every clone, every build log and every backup of the repository. The fix is to keep settings and secrets in a service, give the application's role permission to read them, and fetch them at start-up. AWS has two services for this: **Parameter Store**, part of **AWS Systems Manager**, and **AWS Secrets Manager**. This unit's lab, "Settings and secrets out of the code", asks you to use both.

## Which one?

| | Parameter Store | Secrets Manager |
|---|---|---|
| Made for | Configuration: URLs, feature flags, AMI IDs, and simple secrets | Secrets: database credentials, API keys, tokens |
| Encryption | `String` and `StringList` are plain text. `SecureString` is encrypted with KMS (the `aws/ssm` key or yours) | Always encrypted with KMS |
| Rotation | None built in | **Automatic rotation**: managed rotation for secrets that a service manages (such as an RDS master password), a Lambda function for others, or a partner for external secrets. As often as every four hours |
| Size | Standard tier 4 KB, Advanced 8 KB | 64 KB |
| Versions | Every save is a version (the last 100 kept), with labels | Staging labels: `AWSCURRENT`, `AWSPREVIOUS`, `AWSPENDING` |
| Cross-account | Advanced parameters can be shared with RAM | A resource policy on the secret |
| Cross-Region | No | **Replicate** a secret to other Regions |
| Deletion | Immediate | A recovery window of 7 to 30 days, unless you force it |
| Price | Standard parameters are free; Advanced cost per parameter per month | Per secret per month, plus per 10,000 API calls |

**Trap:** "rotate the database password automatically every 30 days with the LEAST operational effort" is **Secrets Manager**. Parameter Store can hold the password, but rotating it would be your own scheduled code.

**Trap:** "store 300 configuration values that aren't secret, at the lowest cost" is **Parameter Store**, standard tier. Secrets Manager would charge for every one.

## Parameter Store details

- Names form a **hierarchy**: `/orders/prod/db-host`. `GetParametersByPath` reads a whole branch, and IAM policies can allow one branch (`arn:aws:ssm:…:parameter/orders/prod/*`).
- Reading a `SecureString` needs `ssm:GetParameter` **and** `kms:Decrypt` on its key, and the call must ask for `WithDecryption`. Without it you get the ciphertext.
- **Standard** tier: up to 10,000 parameters per Region, free. **Advanced**: up to 100,000, 8 KB values, **parameter policies** (expire a parameter, or notify before it expires or if it hasn't changed), and sharing. You can move a parameter from Standard to Advanced, never back.
- Throughput is shared and modest by default; you can pay for **higher throughput** when many instances read at start-up.
- Public parameters are published by AWS, such as the latest Amazon Linux AMI ID under `/aws/service/…`.
- A Secrets Manager secret can be read through Parameter Store, with the name `/aws/reference/secretsmanager/<secret-name>`. That lets code that only knows Parameter Store read a rotated secret.

## Secrets Manager details

- During rotation, the new value is `AWSPENDING` until it's tested, then becomes `AWSCURRENT`, and the old one becomes `AWSPREVIOUS`. Applications that always ask for `AWSCURRENT` pick up the change on their next read.
- RDS and Aurora can **manage the master password in Secrets Manager** for you, with rotation built in.
- Use client-side caching so a busy application doesn't call the API on every request.
- Lambda functions can read secrets and parameters through the **AWS Parameters and Secrets Lambda Extension**, which caches them.

```tryit
{
  "title": "A secret with two versions",
  "href": "/secrets",
  "steps": [
    "Press **Store a new secret**. Enter the **Name** `course/app/db`. Leave **Value format** on **Key/value pairs**.",
    "In the first row, type the **Key** `username` and the **Value** `app`. Press **Add row**, type the **Key** `password`, then press **Generate password**: it fills the value of the last row.",
    "Press **Store secret**. The secret's page opens. In **Secret value**, press **Retrieve secret value** to see the JSON. **Versions** lists one version, labelled `AWSCURRENT`.",
    "Press **Edit** in **Secret value**, press **Generate password** again and press **Save new version**. **Versions** now lists two: the new one is `AWSCURRENT`, the old one `AWSPREVIOUS`. This is what rotation does, step by step."
  ],
  "note": "Rotation itself needs a Lambda function or a managed secret, so on AWS you would turn it on instead of saving versions by hand."
}
```

```tryit
{
  "title": "A SecureString parameter",
  "href": "/ssm",
  "steps": [
    "Press **Create parameter**. Enter the **Name** `/course/app/db-host`, choose the **Type** **SecureString**, keep the **Tier** **Standard**, type any host name as the **Value** and press **Create parameter**.",
    "On the parameter's page, the **Value** panel says **Encrypted. Your app needs WithDecryption to read it.** Press **Show** to decrypt it, as an application with `kms:Decrypt` would.",
    "Press **Edit**, change the value and press **Save changes**. **History** now lists version 2, and version 1 can still be read as `/course/app/db-host:1`."
  ],
  "note": "The emulator encrypts SecureString values, but it doesn't check ssm:PutParameter or ssm:DeleteParameter against IAM policies. Test permissions on AWS."
}
```
