Large companies don't run everything in one AWS account. Separate accounts for production, development, security and each team limit the blast radius of a mistake, keep bills apart and make permissions simpler. **AWS Organizations** is how you manage many accounts as one; **Control Tower** sets up a well-run set of accounts for you; **Resource Access Manager** shares resources between them.

## AWS Organizations

An **organization** has one **management account** (it creates the organization and pays the bill) and **member accounts**, grouped in a tree of **organizational units (OUs)** under a single **root**. OUs nest up to five levels deep.

| Feature | What it gives |
|---|---|
| **Consolidated billing** | One bill. Usage is combined for volume pricing tiers, and Reserved Instance and Savings Plans discounts are shared across accounts (the management account can turn sharing off for an account) |
| **All features** (versus consolidated billing only) | Organization policies (SCPs and the others below), trusted access for other services, delegated administrators. A new organization has all features |
| **Account management** | Create accounts by API, invite existing ones, close member accounts and update their settings from the management account |
| **Delegated administrator** | Let a member account (say, a security account) administer a service such as GuardDuty or IAM Identity Center for the whole organization, so nobody needs to work in the management account |

### Organization policies

| Policy | Controls |
|---|---|
| **SCP** (service control policy) | The maximum permissions of IAM users and roles in member accounts, including the root user |
| **RCP** (resource control policy, 2024) | The maximum permissions on resources in member accounts (S3, KMS, SQS, Secrets Manager, STS and others), whoever calls, even from outside the organization |
| **Declarative policy** (2024) | A service's configuration, enforced by the service itself: for example, only approved AMIs, or VPC Block Public Access on everywhere. Unlike SCPs, it also applies to service-linked roles |
| Tag, backup, AI services opt-out and other management policies | Consistent tags, AWS Backup plans, opting out of AI training on your content |

### How SCPs work

When SCPs are enabled, every root, OU and account starts with the AWS managed `FullAWSAccess` SCP. An action is possible in an account only if **every level** from the root to the account allows it. Two styles:

- **Deny list** (the common one): keep `FullAWSAccess` and add `Deny` statements, such as denying Regions outside the EU (`aws:RequestedRegion`), or denying `organizations:LeaveOrganization` and `cloudtrail:StopLogging`.
- **Allow list**: replace `FullAWSAccess` with policies that allow only listed services. Every level must then allow each service explicitly.

Limits, as of May 2026: an SCP can be up to **10,240 characters** and up to **10 SCPs** can be attached directly to each root, OU or account. Older material says 5,120 characters and 5 SCPs.

**Trap:** SCPs never affect the **management account**. A question that needs a restriction "in every account, including the management account" has no SCP answer; the fix is to keep workloads out of the management account.

**Trap:** an SCP that denies an action blocks it even for a user with `AdministratorAccess`. When an admin in a member account gets an unexplained `AccessDenied`, look at the SCPs.

**SCP or RCP?** "Nobody in our accounts may do X" is an SCP (it follows the principal). "Our resources may never be reached by anyone outside the organization" is an RCP (it follows the resource), for example a deny unless `aws:PrincipalOrgID` is ours.

## AWS Control Tower

**Control Tower** builds and runs a **landing zone**: a multi-account environment set up with best practices, in under an hour, on top of Organizations, IAM Identity Center and Service Catalog.

| Part | What it is |
|---|---|
| Landing zone | OUs, a **log archive** account (central CloudTrail and Config logs) and an **audit** account (for the security team), with single sign-on through IAM Identity Center |
| **Account Factory** | A template for new accounts with approved settings and networking: teams get accounts without a ticket |
| **Controls** (formerly *guardrails*) | **Preventive** (SCPs, RCPs and declarative policies: the action is refused), **detective** (AWS Config rules: noncompliant resources are reported), **proactive** (CloudFormation hooks: a noncompliant resource is refused before it is created). Mandatory, strongly recommended or elective |
| Dashboard and drift detection | Which accounts and resources are noncompliant, and changes made outside Control Tower |

**Trap:** "set up a new multi-account environment with governance, following best practices, with the LEAST effort" is Control Tower. "Write SCPs and create accounts by hand in Organizations" works but is more effort.

## AWS Resource Access Manager (RAM)

**RAM** shares a resource you own with other accounts, an OU or the whole organization, so it isn't duplicated in every account. Once sharing with the organization is turned on, accounts in it need no invitation.

Things commonly shared: **VPC subnets** (VPC sharing: several accounts launch into one centrally managed network), **Transit Gateways**, **Route 53 Resolver rules**, prefix lists, License Manager configurations, Aurora clusters for cloning, and more.

The owner keeps the resource and pays for it. Participants use it as if it were theirs, within the permissions of the share, and their own IAM policies and SCPs still apply.

**Trap:** a shared VPC subnet lets other accounts launch their own instances into it, but they can't change the subnet, its route tables or other accounts' resources. It's the low-overhead answer to "many accounts, one network, central control", where peering every account's own VPC would be more work.
