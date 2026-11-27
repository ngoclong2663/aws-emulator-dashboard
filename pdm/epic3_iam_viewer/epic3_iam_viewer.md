# Epic 3: IAM Viewer

| | |
|---|---|
| **Status** | In progress: users, roles, policies and access keys built; groups and inline-policy editing next |
| **Goal** | A developer can see the IAM users, roles and policies that their infrastructure code created in the emulator, and edit them |
| **Depends on** | Epic 1 foundation |

## How the emulator treats IAM (measured, see [docs/aws-emulator/iam.md](../../docs/aws-emulator/iam.md))
The emulator **does evaluate identity policies** for users you create:
- with their own access key, a missing permission gives `AccessDenied`;
- detaching a policy takes effect immediately.

The limits:
- The default `emulator` user (the console's own keys) has full access.
- **Inactive access keys still work.**
- Some advanced cases differ from AWS.

The UI says so on every IAM page:

> AWS Emulator evaluates IAM policies, but not exactly like AWS. … Confirm security rules on real AWS.

The emulator is also a single account (`000000000000`), so there are no cross-account roles to show.

Fidelity: 1,180 of 1,377 IAM checks pass (about 86%) in release v1.0.635.

## Scope

**In scope**
- Users: list, details (attached and inline policies, groups, access keys), create, delete.
- Roles: list, details (trust policy, attached and inline policies), create, delete.
- Policies: list customer-managed policies, view the default version's JSON document, create, delete.
- Groups: list, members, attached policies.

**Out of scope**
- A policy simulator or "can X do Y" checks, because the emulator doesn't enforce policies.
- Identity Center (SSO) and Organizations.

## User stories (draft)
- **IAM-1:** A banner on every IAM page explains that policies are not enforced.
- **IAM-2:** List users and open a user's details.
- **IAM-3:** List roles and open a role's details with its formatted trust policy.
- **IAM-4:** List customer-managed policies and view a policy's document.
- **IAM-5:** Create a user, role or policy from a form or a JSON editor.
- **IAM-6:** Attach and detach managed policies on users, roles and groups.
- **IAM-7:** Delete a user, role or policy, detaching it first where needed.

## API contract (draft)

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

## Next
- Groups pages (members, attached policies).
- Edit a policy (new version) and inline policies.
- "Act as this user": run a request with a user's key to show allowed or denied.
