A **policy** is a JSON document of statements. Each statement says **Effect** (`Allow` or `Deny`), **Action** (`s3:GetObject`), **Resource** (an ARN) and, optionally, **Condition**. Exam questions show you a policy and ask what it allows, or describe a requirement and ask which policy type enforces it.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["s3:GetObject", "s3:PutObject"],
    "Resource": "arn:aws:s3:::reports-bucket/*",
    "Condition": { "Bool": { "aws:SecureTransport": "true" } }
  }]
}
```

## Policy types

| Type | Attached to | Grants? | Use |
|---|---|---|---|
| **Identity-based** | A user, group or role | Yes | What this identity may do |
| **Resource-based** | A resource: S3 bucket policy, SQS queue policy, KMS key policy, Lambda function policy, a role's **trust policy** | Yes, and names a `Principal` | Who may use this resource, including other accounts and AWS services |
| **Permissions boundary** | A user or role (a managed policy) | No: sets the maximum | Let developers create roles without letting them create admins |
| **SCP** (Organizations) | An account, OU or the root of an organization | No: sets the maximum for principals in member accounts | Company-wide guardrails: "nobody uses Regions outside the EU" |
| **RCP** (Organizations) | Same | No: sets the maximum for resources in member accounts | "Our buckets and keys are never reachable from outside the organization" |
| **Session policy** | Passed when assuming a role or federating | No: narrows that session | One session with less than the role allows |

## How a request is decided

Every request starts **denied** (implicit deny). Then:

1. An **explicit `Deny`** in any applicable policy ends it: denied. Nothing overrides an explicit deny.
2. In an organization, the **SCPs** (for the caller) and **RCPs** (for the resource) must allow it. Every level from the root down to the account must allow.
3. Within one account, an `Allow` in **either** the identity-based policy **or** the resource-based policy is enough: the union of the two.
4. A **permissions boundary** or a **session policy**, if set, must also allow it: the intersection.

**Across accounts**, both sides must say yes: the caller's identity policy in account A must allow the action, and the resource's policy in account B (or the role's trust policy, if A assumes a role in B) must allow account A.

**Trap:** an SCP or a boundary that allows `s3:*` gives nobody S3 access. Those policies only set limits. A user with no identity policy has no access, whatever the SCP says.

**Trap:** SCPs don't apply to the **management account**, nor to service-linked roles. A guardrail "for every account" fails for the management account, which is why it should run no workloads.

## Conditions worth knowing

| Condition key | Use |
|---|---|
| `aws:SourceIp` | Only from the office's public IP range. Not useful for calls through a VPC endpoint, which carry private addresses |
| `aws:SourceVpce`, `aws:SourceVpc` | Only through this VPC endpoint or VPC (a bucket that only the private network can reach) |
| `aws:PrincipalOrgID` | Any principal in our organization, without listing every account ID |
| `aws:SecureTransport` | Refuse plain HTTP |
| `aws:RequestedRegion` | Only these Regions (often in an SCP) |
| `aws:MultiFactorAuthPresent` | Only in a session signed in with MFA |
| `aws:SourceArn`, `aws:SourceAccount` | When an AWS service acts for a resource (SNS for a topic, S3 for a bucket): only for this one. Prevents the *confused deputy* problem |
| `aws:PrincipalTag`, `aws:ResourceTag` | **ABAC**: allow when the caller's `team` tag equals the resource's `team` tag, so one policy covers every team and new resources need no policy change |

## Permissions boundaries in practice

A team lead must be able to create roles for Lambda functions, but must not be able to create a role more powerful than their own. Give the lead `iam:CreateRole` only with the condition `iam:PermissionsBoundary` set to a boundary policy you control. Every role they create then carries that boundary, and its effective permissions are the intersection of its policies and the boundary.

**Trap:** a boundary doesn't limit a resource-based policy that grants access directly to an IAM **user** in the same account (an implicit deny in the boundary doesn't block it). It does limit one that names a **role**.

```tryit
{
  "title": "Implicit deny, allow, then an explicit deny",
  "href": "/iam/users",
  "steps": [
    "Press **Create user**, enter the **User name** `course-dev` and press **Create user**. The user's page opens. Its **Permissions policies** say it has none.",
    "In **Check access**, replace the **Actions** with `s3:GetObject` and `s3:PutObject` on two lines, and press **Check access**. Both rows say **Denied: nothing allows it**: the implicit deny.",
    "Press **Add permissions**, type `AmazonS3ReadOnlyAccess` in **Find policies by name**, tick it and press **Add 1 policy**.",
    "Press **Check access** again. `s3:GetObject` is now **Allowed**, and **Because of** shows the policy that matched. `s3:PutObject` is still denied: a read-only policy doesn't allow writes.",
    {
      "text": "Press **Create inline policy**. Name it `course-no-get`, replace the **Policy document (JSON)** with this one and press **Save policy**:",
      "code": "{\n  \"Version\": \"2012-10-17\",\n  \"Statement\": [{ \"Effect\": \"Deny\", \"Action\": \"s3:GetObject\", \"Resource\": \"*\" }]\n}"
    },
    "Press **Check access** once more. `s3:GetObject` now says **Denied by a policy**: the explicit deny wins over the managed policy's allow."
  ],
  "note": "Check access asks IAM's policy simulator (SimulatePrincipalPolicy) and sends no request. The emulator answered it correctly in every case measured, but it doesn't enforce every operation the way AWS does: the page marks the ones it never checks. Confirm security rules on AWS."
}
```
