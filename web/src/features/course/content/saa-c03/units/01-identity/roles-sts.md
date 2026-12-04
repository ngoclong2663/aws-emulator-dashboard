A **role** is an identity with permissions but no password and no keys. Someone or something **assumes** it and receives temporary credentials from **STS** (AWS Security Token Service): an access key, a secret and a session token that expire. Roles are the exam's default answer for "give access" whenever the caller isn't a person typing a password.

## Two policies on every role

| Policy | Says | Example |
|---|---|---|
| **Trust policy** (a resource-based policy on the role) | **Who** may assume it: a `Principal` and `sts:AssumeRole` | `"Principal": {"Service": "lambda.amazonaws.com"}`, or another account `"AWS": "arn:aws:iam::111122223333:root"` |
| **Permissions policies** | **What** the session may do | `dynamodb:PutItem` on one table |

Assuming a role also needs permission on the caller's side: a user in account A needs an identity policy that allows `sts:AssumeRole` on the role's ARN.

## Roles for workloads

| Workload | How it gets the role |
|---|---|
| EC2 | An **instance profile** holds one role. Code on the instance reads credentials from the instance metadata service; SDKs do it for you and refresh them before they expire |
| Lambda | The **execution role**, set on the function |
| ECS | A **task role** for the application's calls, separate from the task execution role ECS uses to pull images and write logs |
| Outside AWS | **IAM Roles Anywhere** (with an X.509 certificate from your PKI), or OIDC federation, such as a CI pipeline's identity token |

Handing a role to a service needs **`iam:PassRole`** on that role. That's how you stop a developer from launching an instance with an admin role they couldn't assume themselves.

A **service-linked role** is created and defined by an AWS service (Auto Scaling, Organizations) with exactly the permissions it needs. You can't change its permissions, and SCPs don't restrict it.

**Trap:** "an application on EC2 needs to read from S3; what is MOST secure?" An instance role with a policy for that bucket. Access keys in a config file, in environment variables baked into the AMI, or in user data are all wrong.

## Session length

| Case | Duration |
|---|---|
| `AssumeRole` with no duration given | 1 hour |
| Range you can ask for | 15 minutes up to the role's **maximum session duration**, which you set between 1 and 12 hours |
| **Role chaining** (using a role's session to assume another role) | At most 1 hour, whatever the role's maximum |

Credentials from STS can't be revoked one by one before they expire. To cut off a leaked session, revoke the role's active sessions (IAM adds a deny for sessions issued before now) or remove its permissions.

## Access from another account

Account A's developers need to read a bucket in account B. Two designs work:

1. **A role in B.** B creates a role whose trust policy names account A (or one role in A), with read permissions on the bucket. A allows its developers `sts:AssumeRole` on that role's ARN. While in the role, a developer acts as B: what they create belongs to B.
2. **A resource-based policy in B.** The bucket policy allows account A's principals. A still has to allow its developers in their identity policies. The developers keep their own identity and permissions, so they can copy objects from B's bucket into a bucket in A in the same session.

Not every service has resource-based policies (S3, SQS, SNS, KMS and Lambda do). For the others, a role is the only way.

**Trap:** when a role in B is assumed, the caller gives up its own permissions in A for that session. A question that needs both sides at once (copy from B's bucket to A's) points to the resource-based policy.

### Third parties and the external ID

A vendor that monitors many customers' accounts assumes a role in each. To stop another customer tricking the vendor into using *your* role (the **confused deputy** problem), the vendor gives you a unique **external ID** and your trust policy requires it with the condition `sts:ExternalId`. The vendor generates it, one per customer. It isn't a secret: anyone who can read the role can see it.

## Federation

**Federation** lets people sign in with an identity that lives outside IAM, then receive a role's temporary credentials.

| Source of identity | STS call | Typical case |
|---|---|---|
| A corporate identity provider over **SAML 2.0** (Active Directory Federation Services, Okta, Microsoft Entra ID) | `AssumeRoleWithSAML` | Employees sign in to the console with their company account. Today IAM Identity Center usually does this for you, for many accounts at once |
| An **OIDC** provider (a CI platform, Google, a Kubernetes service account) | `AssumeRoleWithWebIdentity` | A pipeline deploys without stored keys |
| Users of your mobile or web app | Use **Amazon Cognito** identity pools, which call STS for you | Unit 10 |

`GetSessionToken` is the other STS call to know: an IAM user exchanges their long-term keys plus an MFA code for temporary credentials, so the CLI can call APIs that require MFA.

**Trap:** "thousands of employees already in Active Directory need console access; don't create IAM users" never means creating IAM users from a script. It means federation, through IAM Identity Center with AD as the identity source.
