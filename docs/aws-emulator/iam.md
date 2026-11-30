# AWS IAM in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3. Lines marked **measured** come from our own probes. Fidelity numbers come from that release's `scores.json.gz`.

## 1. What IAM is, in one minute

IAM decides **who** can do **what** to **which resources**.

- **Principals**:
  - **users** have long-term **access keys** (an ID + a secret) and belong to **groups**;
  - **roles** are assumed for temporary credentials. A role's **trust policy** says who may assume it (for example `lambda.amazonaws.com`).
- **Policies** are JSON documents of `Allow` / `Deny` statements over actions (`s3:GetObject`) and resources (ARNs):
  - **AWS managed** policies are written by AWS (`arn:aws:iam::aws:policy/ReadOnlyAccess`);
  - **customer managed** policies are your own, reusable, and versioned (`v1`, `v2`…);
  - **inline** policies are embedded in one user, group or role.
- **Evaluation**: a request is denied unless some policy allows it (**implicit deny**). An explicit `Deny` always wins. Identity policies (on the user or role) and resource policies (for example a bucket policy) are combined.

```json
{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Action": ["s3:ListAllMyBuckets", "s3:GetObject"], "Resource": "*" }]
}
```

## 2. How the IAM API works

IAM uses the older **AWS Query protocol**: `POST /` with a form body (`Action=CreateUser&UserName=alice&Version=2010-05-08`), and **XML** responses. SDKs hide this. Policy documents come back **URL-encoded**, so decode them (`decodeURIComponent`) before `JSON.parse`.

IAM is a **global** service: it is signed for `us-east-1` whatever Region your other clients use.

| Group | Main operations |
|---|---|
| Users | `CreateUser`, `GetUser`, `ListUsers`, `DeleteUser`, `ListGroupsForUser` |
| Access keys | `CreateAccessKey` (the secret is returned **only once**), `ListAccessKeys`, `UpdateAccessKey` (Active / Inactive), `DeleteAccessKey` |
| Roles | `CreateRole` (needs a trust policy), `GetRole`, `ListRoles`, `DeleteRole` |
| Managed policies | `CreatePolicy`, `GetPolicy`, `GetPolicyVersion`, `ListPolicies` (`Scope=AWS` or `Local`), `ListEntitiesForPolicy`, `DeletePolicy` |
| Attach / detach | `AttachUserPolicy`, `DetachUserPolicy`, `AttachRolePolicy`, `DetachRolePolicy` |
| Inline policies | `PutUserPolicy`, `PutRolePolicy`, `GetRolePolicy`, `DeleteRolePolicy`… |
| Groups | `CreateGroup`, `AddUserToGroup`, `RemoveUserFromGroup`, `DeleteGroup` |
| Testing | `SimulatePrincipalPolicy`, `SimulateCustomPolicy` |

**Deleting is strict.** `DeleteUser` fails with `DeleteConflictException` until the user has no groups, attached or inline policies, or access keys. `DeleteRole` and `DeletePolicy` work the same way. A console has to clean up first (the AWS console does too).

## 3. What AWS Emulator gives you for IAM

### Coverage
- **Fidelity:** 1,180 of 1,377 IAM checks pass (**86%**). For IAM-only checks, 685 of 727 pass (94%).
- Failing areas: service-linked roles, SAML / OIDC providers, some policy-simulator cases, server certificates, MFA devices, and error details on access keys.

### What's already there in a fresh emulator (measured)

| Thing | Value |
|---|---|
| Users | `emulator` (`arn:aws:iam::000000000000:user/emulator`): the identity whose keys are in `~/.aws/emulator/<port>/emulator_credentials` |
| Roles | `AWSServiceRoleForSupport`, `AWSServiceRoleForTrustedAdvisor` (service-linked) |
| AWS managed policies | **262**, for example `ReadOnlyAccess` (default version `v116`) and `AmazonS3ReadOnlyAccess` |

### Policies are evaluated (measured)
The emulator docs say IAM policies are *"not evaluated the way AWS does"*. In practice they **are** evaluated for principals you create:

| Test (user `alice` with her own access key) | Result |
|---|---|
| `s3-read` policy attached (`s3:ListAllMyBuckets`, `s3:GetObject`), then `ListBuckets` | **Allowed** |
| Same user, `CreateBucket` (not in the policy) | **`AccessDenied`**: *"no identity-based policy allows the s3:CreateBucket action"* |
| After `DetachUserPolicy`, `ListBuckets` | **`AccessDenied`** immediately |
| Bucket policy with `Deny s3:GetObject` (see `s3.md`) | **`AccessDenied`** even for the `emulator` user |

**Enforcement is per operation, not per service** (measured with a user that has no policies, so every call should be denied):

| | Operations |
|---|---|
| Denied, as on AWS | Every S3, DynamoDB, Secrets Manager, EC2, IAM, RDS, SNS, KMS, CloudWatch Logs, CloudFormation and API Gateway call we tried; `sqs:SendMessage`, `sqs:ReceiveMessage`, `sqs:DeleteQueue`; `ssm:GetParameter` |
| **Allowed: never checked** | `ssm:PutParameter`, `ssm:DeleteParameter`, `ssm:DescribeParameters`, `sqs:ListQueues`, `elasticloadbalancing:DescribeLoadBalancers`, `lambda:ListFunctions`, `ecs:ListClusters`, `events:ListRules` |
| Always allowed, on AWS too | `sts:GetCallerIdentity` |

We tried a few operations per service, so one that isn't listed may behave either way. An explicit `Deny` works wherever a policy is checked.

Limits of that evaluation:
- The **`emulator` user has full access without any policy**. It behaves like an account root or admin for identity policies, so tests run with the default keys never hit an implicit deny.
- An **`Inactive` access key still works** (**measured**: `ListBuckets` succeeded after `UpdateAccessKey Status=Inactive`). On AWS it fails with `InvalidClientTokenId`.
- Session policies, `aws:SourceVpce` conditions and some deny combinations differ (fidelity report).
- `SimulatePrincipalPolicy` answered correctly in every case we tried (`allowed`, `implicitDeny`, `explicitDeny`; policies on the user, its groups and inline), **including for the operations above that are never checked**. Use it when the request itself proves nothing.

So: use the emulator to **catch missing permissions early** (create a user per service and give it only the policies you deploy), but **confirm on real AWS** before relying on a policy for security.

### Other measured behaviour
- `CreatePolicy` rejects documents with no actions (`MalformedPolicyDocumentException: Policy statement must contain actions`), and `CreateRole` rejects an empty trust policy (*"Policy has no statements"*). Some other malformed documents are still accepted (known issue).
- `DetachUserPolicy`, `DetachRolePolicy`, `PutRolePolicy` / `DeleteRolePolicy` and `ListEntitiesForPolicy` work. Some older issue files in the repo say otherwise; they are out of date for 1.0.635.
- `DeleteUser` / `DeleteGroup` return `DeleteConflictException` while something is still attached, as on AWS.
- **Groups:** `DeleteGroup` fails until members and policies are gone. Policies on a group apply to its members.
- **Policy versions:** at most 5 (`LimitExceeded`). The default version can't be deleted, and AWS managed policies can't be changed (`InvalidInput`).
- **Inline policy names** take letters, digits and `+=,.@_-`.
- One account only: no cross-account roles or trust between accounts.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws iam create-user --user-name alice
aws iam create-policy --policy-name s3-read --policy-document file://s3-read.json
aws iam attach-user-policy --user-name alice --policy-arn arn:aws:iam::000000000000:policy/s3-read
aws iam create-access-key --user-name alice    # note the SecretAccessKey: shown once

# Act as alice to test her permissions:
AWS_ACCESS_KEY_ID=EMULATOR... AWS_SECRET_ACCESS_KEY=... aws s3 ls          # allowed
AWS_ACCESS_KEY_ID=EMULATOR... AWS_SECRET_ACCESS_KEY=... aws s3 mb s3://x   # AccessDenied
```

### JavaScript / TypeScript
```ts
import { IAMClient, GetRoleCommand } from "@aws-sdk/client-iam";

const iam = new IAMClient({ region: "us-east-1", endpoint: "https://127.0.0.1:9297", credentials, requestHandler });
const { Role } = await iam.send(new GetRoleCommand({ RoleName: "lambda-exec" }));
const trustPolicy = JSON.parse(decodeURIComponent(Role!.AssumeRolePolicyDocument!));
```

## 5. Practical rules

1. To test permissions, **don't use the default `emulator` keys**: create a user with only the policies your service gets, and use its access key.
2. An `AccessDenied` is a real finding. A call that succeeds proves little: the operation may not be checked at all. Ask `SimulatePrincipalPolicy` too (the console's "Check access"). Confirm security-relevant policies on AWS.
3. Don't rely on deactivating keys in tests: inactive keys still work.
4. Decode policy documents (`decodeURIComponent`) before parsing.
5. Clean up before deleting: groups, attached and inline policies, access keys.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator) (fidelity scores, `issues/`)
- [IAM user guide: policy evaluation logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html)
- Our probe scripts (JS SDK v3, AWS CLI v2, emulator 1.0.635), 2026-11-27 and 2026-11-30
