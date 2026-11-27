# Epic 3: IAM Viewer

| | |
|---|---|
| **Status** | Planned (after Epic 2) |
| **Goal** | A developer can see the IAM users, roles and policies that their infrastructure code created in the emulator, and edit them |
| **Depends on** | Epic 1 foundation |

## Important limitation
The emulator **doesn't check IAM policies the way AWS does**. A request that AWS would deny can succeed in the emulator. So this epic is a **viewer and editor of IAM objects**, not a permissions tester. The UI must say so clearly:

> IAM policies are stored but not enforced by AWS Emulator. Test permissions on real AWS.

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
| GET / DELETE | `/iam/users/:name` | `GetUser`, `ListAttachedUserPolicies`, `ListUserPolicies`, `ListGroupsForUser`, `DeleteUser` |
| GET / POST | `/iam/roles` | `ListRoles`, `CreateRole` |
| GET / DELETE | `/iam/roles/:name` | `GetRole`, `ListAttachedRolePolicies`, `ListRolePolicies`, `DeleteRole` |
| GET / POST | `/iam/policies` | `ListPolicies (Scope=Local)`, `CreatePolicy` |
| GET / DELETE | `/iam/policies/:arn` | `GetPolicy`, `GetPolicyVersion`, `DeletePolicy` |

## To do before starting
- Write `docs/aws-emulator/iam.md`.
