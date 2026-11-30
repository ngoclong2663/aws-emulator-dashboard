# Epic 3: IAM Viewer

| | |
|---|---|
| **Status** | M1–M2 built (2026-11-30), in both APIs and the console |
| **Goal** | A developer can see the IAM users, roles and policies that their infrastructure code created in the emulator, and edit them |
| **Depends on** | Epic 1 foundation |

## How the emulator treats IAM (measured, see [docs/aws-emulator/iam.md](../../docs/aws-emulator/iam.md))
The emulator **does evaluate identity policies** for users you create:
- with their own access key, a missing permission gives `AccessDenied`;
- detaching a policy takes effect immediately.

The limits:
- The default `emulator` user (the console's own keys) has full access.
- **Enforcement is per operation.** Some are never checked, so a user with no policies can call them: `ssm:PutParameter`, `ssm:DeleteParameter`, `sqs:ListQueues` and others.
- The policy simulator answers correctly for all of them.
- **Inactive access keys still work.**
- Some advanced cases differ from AWS.

The UI says so on every IAM page:

> AWS Emulator evaluates IAM policies, but not exactly like AWS. … Some operations are never checked. … Confirm security rules on real AWS.

The emulator is also a single account (`000000000000`), so there are no cross-account roles to show.

Fidelity: 1,180 of 1,377 IAM checks pass (about 86%) in release v1.0.635.

## Scope

**In scope**
- Users: list, details (attached and inline policies, groups, access keys), create, delete.
- Roles: list, details (trust policy, attached and inline policies), create, delete.
- Policies: list customer-managed policies, view the JSON document, create, edit (new version), versions, delete.
- Groups: list, create, delete, members, attached and inline policies.
- Inline policies on users, roles and groups: create, edit, delete.
- Check access: can this identity do that, according to its policies?

**Out of scope**
- Sending real requests as another user: their secret isn't known, and a success proves little where an operation isn't checked. Check access asks the simulator instead.
- Identity Center (SSO) and Organizations.

## User stories
- **IAM-1:** A banner on every IAM page explains how the emulator evaluates policies, and that some operations are never checked.
- **IAM-2:** List users and open a user's details.
- **IAM-3:** List roles and open a role's details with its formatted trust policy.
- **IAM-4:** List customer-managed policies and view a policy's document.
- **IAM-5:** Create a user, role or policy from a form or a JSON editor.
- **IAM-6:** Attach and detach managed policies on users, roles and groups.
- **IAM-7:** Delete a user, role or policy, detaching it first where needed.
- **IAM-8:** Groups: list, create, delete, add and remove members, policies.
- **IAM-9:** Create, edit and delete inline policies.
- **IAM-10:** Edit a managed policy (each save is a version, at most 5), view and delete versions, set the default.
- **IAM-11:** Check access for a user, group or role: each action's verdict, the policy behind it, and a warning when the emulator doesn't enforce it. The verdict refreshes when a policy changes.

## API contract (Next.js and Rust, at parity)

| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/iam/users` | `ListUsers`, `CreateUser` |
| GET / DELETE | `/iam/users/:name` | `GetUser`, `ListGroupsForUser`, `ListAttachedUserPolicies`, `ListUserPolicies` + `GetUserPolicy`, `ListAccessKeys`; delete cleans up first |
| POST / DELETE | `/iam/users/:name/policies` | `AttachUserPolicy` (body `{ policyArns }`), `DetachUserPolicy` (body `{ policyArn }`) |
| POST | `/iam/users/:name/access-keys` | `CreateAccessKey` (the secret is returned once, `Cache-Control: no-store`) |
| PATCH / DELETE | `/iam/users/:name/access-keys/:keyId` | `UpdateAccessKey` (body `{ status }`), `DeleteAccessKey` |
| GET / POST | `/iam/roles` | `ListRoles`, `CreateRole` |
| GET / DELETE | `/iam/roles/:name` | `GetRole`, `ListAttachedRolePolicies`, `ListRolePolicies` + `GetRolePolicy`; delete cleans up first |
| POST / DELETE | `/iam/roles/:name/policies` | `AttachRolePolicy`, `DetachRolePolicy` |
| GET / POST | `/iam/policies?scope=local\|aws` | `ListPolicies`, `CreatePolicy` |
| GET / DELETE | `/iam/policies/detail?arn=` | `GetPolicy`, `GetPolicyVersion`, `ListEntitiesForPolicy`; delete detaches everywhere first |
| GET / POST | `/iam/groups` | `ListGroups`, `CreateGroup` |
| GET / DELETE | `/iam/groups/:name` | `GetGroup`, `ListAttachedGroupPolicies`, `ListGroupPolicies` + `GetGroupPolicy`; delete cleans up first |
| POST / DELETE | `/iam/groups/:name/members` | `AddUserToGroup`, `RemoveUserFromGroup` (body `{ userName }`) |
| POST / DELETE | `/iam/groups/:name/policies` | `AttachGroupPolicy`, `DetachGroupPolicy` |
| PUT / DELETE | `/iam/{users,roles,groups}/:name/inline[?policy=]` | `Put…Policy` (body `{ name, document }`), `Delete…Policy` |
| GET / POST / PUT / DELETE | `/iam/policies/versions?arn=[&versionId=]` | `ListPolicyVersions` + `GetPolicyVersion`, `CreatePolicyVersion`, `SetDefaultPolicyVersion`, `DeletePolicyVersion` |
| POST | `/iam/simulate` | `SimulatePrincipalPolicy` (body `{ principalArn, actions, resources }`) |

Policy ARNs contain `/` and `:`, so they travel in the query string.

## Built (M1)
- **Users** (`/iam/users`, `/iam/users/:name`):
  - the list, create (name, path), and delete (removes groups, policies and keys first);
  - a summary with a copyable ARN, and permissions: attach managed policies, remove, view inline policies;
  - **access keys**: create (the secret is shown once, with a shell snippet), activate/deactivate, delete.
  - The `emulator` user is read-only.
- **Roles** (`/iam/roles`, `/iam/roles/:name`):
  - the list with trusted entities, and create (trust-policy JSON);
  - delete (detaches and leaves instance profiles first);
  - a summary, the trust policy, and permissions.
  - Service-linked roles are read-only.
- **Policies** (`/iam/policies`, `/iam/policies/view?arn=`):
  - customer managed and AWS managed (262) lists;
  - create (JSON document) and delete (detaches everywhere first);
  - details, the document JSON, and attached entities.

## Built (M2)
- **User groups** (`/iam/groups`, `/iam/groups/:name`): list, create, delete (removes members and policies first), members, permissions.
- **Inline policies** on users, roles and groups: create, edit, delete (JSON, checked before saving).
- **Policy versions** on the policy page: edit, view, set as default, delete. AWS managed policies are read-only.
- **Check access** on users, groups and roles, through the policy simulator.

## Maintenance
The operations the emulator never checks are listed in `web/src/features/iam/lib/enforcement.ts`. They were measured on 1.0.635: measure again when the emulator is updated.
