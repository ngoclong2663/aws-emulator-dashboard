The last lesson of the unit is about the people. Employees should sign in once, with the account they already have, and reach the AWS accounts they work in with the right permissions. **IAM Identity Center** does that. **AWS Directory Service** puts Microsoft Active Directory where AWS services and your instances can use it.

## IAM Identity Center

**IAM Identity Center** (formerly AWS Single Sign-On) is AWS's recommended way to give the workforce access to AWS. Enabled in the management account of an organization (or delegated to a member account), it provides:

- An **AWS access portal**: users sign in once and see each account and role they're allowed, for the console or the CLI (`aws configure sso`, then `aws sso login`).
- **Permission sets**: templates of policies (AWS managed, customer managed, inline, plus an optional permissions boundary). When you assign a permission set to a user or group for an account, Identity Center creates and maintains a matching IAM role in that account. Sessions last 1 hour by default, up to 12 hours.
- Single sign-on to SAML 2.0 business applications as well as to AWS accounts.
- Built-in MFA, and attributes from the identity source for ABAC.

### Identity sources

You choose **one** identity source per organization:

| Identity source | Users and groups live | Choose when |
|---|---|---|
| **Identity Center directory** (the default) | In Identity Center | A small company with no directory yet |
| **Active Directory** | In AWS Managed Microsoft AD, or in your on-premises AD reached through AD Connector (or a trust) | The company already manages people in AD |
| **External identity provider** | In Okta, Microsoft Entra ID, Google Workspace…, over SAML 2.0, with users and groups synced by **SCIM** | The company signs in with a cloud identity provider |

**Trap:** "employees should use their existing corporate credentials to reach 40 AWS accounts, with the LEAST operational overhead" is IAM Identity Center with the corporate directory as the identity source. A SAML provider set up separately in IAM in each of the 40 accounts also works, but it's 40 configurations to keep.

**Trap:** Identity Center is for your **workforce**. Customers who sign up for your app use **Amazon Cognito** (unit 10).

## AWS Directory Service

Many workloads expect Microsoft Active Directory: Windows servers joined to a domain, SQL Server with Windows authentication, Amazon WorkSpaces, FSx for Windows File Server. **AWS Directory Service** gives three ways to provide it.

| Option | What it is | Choose when |
|---|---|---|
| **AWS Managed Microsoft AD** | A real Microsoft AD, run by AWS on domain controllers in two zones of your VPC (Standard edition: about 30,000 objects; Enterprise: about 500,000). It can have a **trust** with your on-premises AD | You need real AD features in AWS: RDS for SQL Server with Windows authentication, schema extensions, MFA, trusts. Or AD must keep working in AWS when the link to the data centre is down |
| **AD Connector** | A proxy, with no directory of its own: sign-ins are forwarded to your on-premises AD | Users stay in the on-premises AD, and AWS services (WorkSpaces, the console, Identity Center, joining EC2 instances to the domain) should use them. Needs a working VPN or Direct Connect link. Doesn't work with RDS for SQL Server |
| **Simple AD** | A small, low-cost, AD-compatible directory based on Samba 4 | A basic standalone directory for a few users. No trusts, no MFA, no schema extensions, no RDS for SQL Server, and it can't be an Identity Center identity source |

A self-managed AD on EC2 instances is always possible too, at the cost of running it yourself.

**Trap:** "the company wants to keep managing users only in its on-premises Active Directory, and use them to sign in to AWS" points to **AD Connector** (nothing is copied to AWS). "Workloads in AWS need Active Directory even if the on-premises link fails" points to **Managed Microsoft AD**, with a trust to on-premises if users stay there.

**Trap:** Simple AD sounds right for "simple" needs, but rule it out whenever a question mentions a trust with on-premises AD, MFA or SQL Server.

## Putting the unit together

| Requirement | Answer |
|---|---|
| An application on EC2 or Lambda calls AWS | A role (instance profile, execution role), least-privilege policy |
| Employees sign in to many accounts with corporate identities | IAM Identity Center, with the corporate directory or identity provider as its source |
| A vendor's account manages resources in ours | A role in our account trusting theirs, with an external ID |
| A developer may create roles but never more powerful than a limit | Permissions boundary, required by a condition on `iam:CreateRole` |
| No account in the organization may use certain Regions or services | SCP |
| Our resources may never be reached from outside the organization | RCP (or resource policies with `aws:PrincipalOrgID`) |
| A governed multi-account setup, quickly | Control Tower |
| Several accounts use one network or one Transit Gateway | Share it with RAM |
| Find unused permissions or resources shared outside the account | IAM Access Analyzer |
