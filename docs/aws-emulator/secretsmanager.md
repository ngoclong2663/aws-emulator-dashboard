# AWS Secrets Manager in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS CLI v2 (`amazon/aws-cli`). Every result below is **measured**.

## 1. In one minute
Secrets Manager stores secrets (database passwords, API keys) as **versions**. Each version carries **staging labels**: `AWSCURRENT` is the value apps read, and `AWSPREVIOUS` is the one before. Deleting a secret starts a **recovery window** (7–30 days) during which it can be restored. **Rotation** replaces the value on a schedule, using a Lambda function.

**Compared with Parameter Store** ([ssm.md](ssm.md)): Parameter Store holds general configuration (with optional encryption). Secrets Manager is made for credentials: versions with stages, recovery windows, rotation and random passwords.

## 2. What AWS Emulator gives you
- **Fidelity:** 100% of the Secrets Manager checks in the emulator's suite pass.

| Area | Result |
|---|---|
| Create | String or binary secrets, with description and tags. ARN suffix like AWS (`probe/db-YwIQKz`) |
| Duplicate name | `ResourceExistsException` |
| `PutSecretValue` | New version becomes `AWSCURRENT`; the old one moves to `AWSPREVIOUS` |
| Versions | `ListSecretVersionIds` and `DescribeSecret.VersionIdsToStages` are correct; `KmsKeyIds: ["DefaultEncryptionKey"]` |
| Read by stage | `GetSecretValue --version-stage AWSPREVIOUS` returns the earlier value |
| Size limit | 65,536 characters accepted; 65,537 → `ValidationException` (same as AWS) |
| `GetRandomPassword` | Works with length and exclude options |
| `UpdateSecret` | Description change works |
| `RotateSecret` | Without a Lambda: `InvalidRequestException` ("No Lambda rotation function ARN…"), as on AWS |
| Delete with a recovery window | `DeletionDate` = now + window. Reads fail with `InvalidRequestException` ("marked for deletion"); `ListSecrets` hides it unless `--include-planned-deletion` |
| `RestoreSecret` | Brings it back with the current value |
| Force delete | `--force-delete-without-recovery` takes effect within about 0.5 s. Until then the secret is still described and listed as scheduled for deletion, and its name can't be reused (`InvalidRequestException`). Force-deleting a name that doesn't exist returns success, **as on AWS** ([documented](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_DeleteSecret.html)) |
| Missing secret | `ResourceNotFoundException` (the same name DynamoDB uses for a missing table) |
| Secret with no value, or no such stage | `GetSecretValue` → `ResourceNotFoundException` ("…secret value for staging label…") |
| `DeletedDate` | When deletion was **requested**. Only the `DeleteSecret` answer has the date it ends |
| Reusing the name of a secret scheduled for deletion | `InvalidRequestException` |
| `RestoreSecret` on an active secret | Succeeds, changes nothing |
| `LastAccessedDate` | Rounded to the day, like AWS |

## 3. Using it
```bash
aws secretsmanager create-secret --name app/dev/db --secret-string '{"user":"app","password":"s3cret"}'
aws secretsmanager put-secret-value --secret-id app/dev/db --secret-string '{"user":"app","password":"new"}'
aws secretsmanager get-secret-value --secret-id app/dev/db --query SecretString --output text
aws secretsmanager delete-secret --secret-id app/dev/db --recovery-window-in-days 7
aws secretsmanager restore-secret --secret-id app/dev/db
```
Add `--endpoint-url https://127.0.0.1:9297` and set `AWS_CA_BUNDLE=~/.aws/emulator/9297/ca.pem`.

## 4. Practical rules
1. Seed the secrets your app reads at startup with a script after every emulator start: the emulator keeps everything in memory.
2. Rotation needs a Lambda function. Test rotation logic against real AWS, or call your rotation code directly.
3. Force delete never reports a missing secret, here or on AWS. Call `DescribeSecret` first if you need to know.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [AWS Secrets Manager user guide](https://docs.aws.amazon.com/secretsmanager/latest/userguide/)
- Our probe scripts (AWS CLI v2), 2026-11-27 and 2026-11-30
