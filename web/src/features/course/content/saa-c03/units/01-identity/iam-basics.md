**IAM** (Identity and Access Management) decides who may call which AWS API on which resource. It's global, free, and every request to AWS passes through it. Questions in task 1.1 usually come down to one idea: give each person and each workload only the permissions it needs, with credentials that expire.

## The identities

| Identity | Credentials | Use it for |
|---|---|---|
| **Root user** | The account's email and password (and optionally access keys) | Only the few tasks that need it. Never for daily work, never with access keys |
| **IAM user** | A console password and/or **access keys** (long-term: they never expire on their own) | Workloads that can't use a role (a tool outside AWS that only takes keys), break-glass access. Not for people when you can federate |
| **IAM group** | None: a group is a set of users | Attaching the same policies to many users. Groups can't contain groups, and a group can't be named as a principal in a policy |
| **IAM role** | None of its own. Whoever **assumes** it gets temporary credentials from STS | Workloads on AWS (EC2, Lambda, ECS), people signing in through federation or IAM Identity Center, access from another account |

AWS's best practices put it plainly: **humans** sign in through federation (IAM Identity Center, covered later in this unit) and get temporary credentials; **workloads** use roles. An IAM user with access keys is the exception, kept for cases that can't do either.

## The root user

The root user has full access, and you can't attach an IAM policy to it. Only an organization's policies (SCPs) can narrow it, and only in a member account. Lock it away:

- **MFA on the root user is enforced** for every type of account now. Older material calls it "recommended".
- Delete any root access keys.
- In an organization, the management account can **remove root credentials from member accounts** entirely (centralized root access, November 2024). New member accounts are created with none. The few root-only tasks on a member account, such as unlocking an S3 bucket whose policy denies everyone, are then run as short sessions from the management account (`sts:AssumeRoot`).

Tasks that still need root include closing a standalone account, changing its root email or password, restoring access when the only administrator removed their own permissions, turning on **MFA Delete** on an S3 bucket, and registering as a seller in the Reserved Instance Marketplace.

## MFA

An IAM user or root user can register **up to eight MFA devices** of any mix: **passkeys and security keys** (FIDO, phishing-resistant, what AWS recommends), **virtual authenticator apps** (TOTP codes) and **hardware TOTP tokens**. SMS codes are no longer offered.

MFA can also be a policy condition. `"Condition": {"Bool": {"aws:MultiFactorAuthPresent": "true"}}` allows a sensitive action, such as terminating instances, only in a session that signed in with MFA.

**Trap:** "require MFA to delete objects" can mean two things. A policy condition on `s3:DeleteObject` checks the caller's session. **S3 MFA Delete** is a bucket versioning setting that only the root user can turn on, and it asks for a code with each delete request.

## Policies attach to identities

Permissions come from **policies**, JSON documents described in the next lesson. Attach them to a group (for every member), a user or a role.

| Kind | What it is | When |
|---|---|---|
| **AWS managed** | Written and updated by AWS (`ReadOnlyAccess`, `AmazonS3ReadOnlyAccess`) | Getting started, or a job function. Broad: often more than least privilege |
| **Customer managed** | Your own, reusable, versioned (up to 5 versions) | The normal choice for least privilege |
| **Inline** | Embedded in one user, group or role, and deleted with it | A strict one-to-one link you never want reused |

By default a user can have 10 managed policies attached and a role 20 (older material says 10 for both). Each managed policy can be up to 6,144 characters.

## Finding too much access

| Tool | What it tells you |
|---|---|
| **Credential report** | Every user, with password and access key age and last use: find old keys |
| **Last accessed information** | Which services (and for some, which actions) a user, role or policy actually used: remove the rest |
| **IAM Access Analyzer** | Resources shared outside your account or organization (external access), unused roles, keys and permissions (unused access), policies generated from CloudTrail activity, and policy validation |

**Trap:** an "unused credentials" or "least privilege" question with "LEAST operational overhead" points to Access Analyzer or last accessed information, not to a script that reads CloudTrail.

## Access keys

An access key is an ID (`AKIA…`) and a secret shown once, at creation. Each user can have two, so you can rotate: create the second, move the application, deactivate then delete the first.

**Trap:** keys in code, in an AMI, or in a file on an instance are the wrong answer every time an instance role is possible. The role's credentials are delivered by the instance metadata service and rotated automatically.
