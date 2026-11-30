# AWS Systems Manager Parameter Store in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3. Lines marked **measured** come from our own probes. Fidelity numbers come from that release's `scores.json.gz`.

## 1. What Parameter Store is, in one minute

Parameter Store keeps **configuration values** under hierarchical names, such as `/my-app/prod/db/host`. Apps read them at startup instead of hard-coding them.

- **Types:**
  - `String` (plain text);
  - `StringList` (comma-separated);
  - `SecureString` (encrypted with KMS, and only shown in plain text when you ask for decryption).
- **Hierarchy:** names are paths, and `GetParametersByPath` reads a whole branch (`/my-app/prod/`), optionally recursively.
- **Versions:** every overwrite creates a new version. Old versions stay readable, and **labels** (such as `stable`) can point at a version: `/my-app/prod/db/host:stable`.
- **Tiers:**
  - `Standard`: values up to 4 KB;
  - `Advanced`: up to 8 KB, policies.
- **Public parameters:** AWS publishes read-only parameters under `/aws/service/...` (Region names, latest AMI IDs).

SSM has many other features (Run Command, Session Manager, patching). **This console only covers Parameter Store.** Those other features need real instances.

## 2. How the API works

JSON protocol (`X-Amz-Target: AmazonSSM.<Operation>`).

| Operation | Use |
|---|---|
| `PutParameter` | Create, or overwrite with `Overwrite: true` (otherwise `ParameterAlreadyExists`) |
| `GetParameter` / `GetParameters` | Read; `WithDecryption: true` for SecureString |
| `GetParametersByPath` | Read a branch: `Path`, `Recursive`, `WithDecryption`, paged with `NextToken` |
| `DescribeParameters` | Metadata only (type, version, tier, last modified), with filters such as `Path` |
| `GetParameterHistory` | Every version, with values and labels |
| `LabelParameterVersion` / `UnlabelParameterVersion` | Point labels at versions |
| `DeleteParameter` / `DeleteParameters` | Delete (up to 10 per call; unknown names come back as `InvalidParameters`) |
| `AddTagsToResource` / `ListTagsForResource` | Tags |

## 3. What AWS Emulator gives you

- **Fidelity:** 654 of 819 SSM checks pass (80%). For SSM-only checks, 441 of 489 pass (**90%**). The failures are mostly in non-Parameter-Store features (documents, automation, associations).

| Area | Result (measured) |
|---|---|
| String, StringList, SecureString | Work. A SecureString comes back as **ciphertext** without `WithDecryption`, and as plain text with it |
| Overwrite | Needs `Overwrite: true`; otherwise `ParameterAlreadyExists` |
| Versions and history | Overwrite → version 2. History returns both values |
| Labels | `LabelParameterVersion` works; `name:label` resolves to that version |
| By path | Recursive returns the whole tree. Non-recursive on `/probe` returned 0 (only direct children count) |
| Tiers | Standard takes 4,096 and Advanced 8,192 **bytes** (UTF-8). The error says "characters", but 1,366 `€` signs (4,098 bytes) are rejected. Advanced can't go back to Standard |
| Type | Fixed at creation: changing it → `HierarchyTypeMismatchException` |
| Empty value | Accepted (the console rejects it) |
| Overwrite with tags | `ValidationException`: tags only at creation, then `AddTagsToResource`. Leaving `Description` out keeps it |
| Names | Spaces → `ValidationException`; names starting with `aws` → `AccessDeniedException` |
| One-level `DescribeParameters` | Returns direct parameters only, **never folders**: a tree must be built from the full list |
| Public parameters in lists | Not listed by `DescribeParameters`; `GetParameter` reads them |
| Missing version or label | `ParameterVersionNotFound`. Error messages for `ParameterNotFound` are empty |
| Invalid labels | Returned in `InvalidLabels` (starting with a digit, `aws` or `ssm`), not as an error |
| Tags | Work |
| Public parameters | `/aws/service/global-infrastructure/regions/us-east-1/longName` → `US East (N. Virginia)` |
| Batch delete | Works; unknown names are listed in `InvalidParameters` |

## 4. Using it

```bash
aws ssm put-parameter --name /my-app/dev/api-url --type String --value https://api.local
aws ssm put-parameter --name /my-app/dev/db-password --type SecureString --value 's3cr3t'
aws ssm get-parameters-by-path --path /my-app/dev --recursive --with-decryption
```

```ts
import { SSMClient, GetParametersByPathCommand } from "@aws-sdk/client-ssm";
const ssm = new SSMClient({ region: "us-east-1", endpoint: "https://127.0.0.1:9297", credentials, requestHandler });
const { Parameters } = await ssm.send(new GetParametersByPathCommand({ Path: "/my-app/dev", Recursive: true, WithDecryption: true }));
```

## 5. Practical rules
1. Name parameters by app and environment (`/app/env/...`) and read them by path.
2. Remember `WithDecryption: true` for SecureString, or you get ciphertext.
3. Overwrite needs `Overwrite: true`. Use labels to pin a known-good version.
4. Standard values are at most 4 KB, counted in bytes: accented or non-Latin text reaches it sooner.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Parameter Store user guide](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-parameter-store.html)
- Our probe scripts (JS SDK v3 and AWS CLI v2, emulator 1.0.635), 2026-11-27 and 2026-11-30
