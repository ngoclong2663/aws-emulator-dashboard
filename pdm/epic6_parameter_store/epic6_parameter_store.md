# Epic 6: Parameter Store and Secrets Manager

| | |
|---|---|
| **Status** | M1–M4 built (2026-11-30), in both APIs and the console |
| **Goal** | A developer can see and edit the configuration their app reads at startup (`/app/env/...` parameters) in the emulator, including encrypted values, versions and labels, **and the secrets it reads from Secrets Manager** |
| **Depends on** | Epics 1 and 4 (the shell, and both APIs at parity) |
| **Background** | [docs/aws-emulator/ssm.md](../../docs/aws-emulator/ssm.md), [docs/aws-emulator/secretsmanager.md](../../docs/aws-emulator/secretsmanager.md) |

## Why
Most apps read configuration from Parameter Store at startup. Locally, those values must exist before the app or its tests run, and editing them with CLI commands is slow. The emulator's Parameter Store is high fidelity (90% of SSM-only checks; every feature we probed works). Database passwords and API keys usually live next door in Secrets Manager (100% fidelity), so both share this epic and one side nav group: **Configuration → Parameter Store, Secrets Manager**.

## Emulator facts this epic relies on (measured)

| Fact | Design impact |
|---|---|
| SecureString comes back as ciphertext unless `WithDecryption` | Values are hidden by default, with a "Show" toggle per parameter that decrypts on demand |
| Overwrite needs `Overwrite: true` | Edit = PutParameter with Overwrite. "Create" fails clearly if the name exists (`PARAMETER_ALREADY_EXISTS`) |
| Every overwrite is a new version; labels point at versions | History tab with every version and its labels; add and move labels |
| Standard values are at most 4,096 **bytes**; Advanced 8,192 | The form counts UTF-8 bytes and offers the Advanced tier above 4 KB |
| One-level listing returns direct parameters only, never folders | The tree is built in the browser from the full list of names (metadata only, no values) |
| Public parameters under `/aws/service/...` | Out of scope for the list, but a "Look up public parameter" box can read one |
| **Secrets Manager:** `PutSecretValue` moves `AWSCURRENT` to the new version and `AWSPREVIOUS` to the old one | Versions tab shows stages; "Read previous" shows the `AWSPREVIOUS` value |
| **Secrets Manager:** deletion has a 7–30 day recovery window; deleted secrets are hidden from `ListSecrets` unless `IncludePlannedDeletion` | "Show scheduled for deletion" toggle; deleted secrets show when deletion was requested and a Restore button |
| **Secrets Manager:** values up to 65,536 characters; `GetRandomPassword` works | The form counts characters and has a "Generate password" button |
| **Secrets Manager:** `RotateSecret` needs a Lambda | Rotation is out of scope (shown as "Not configured") |
| **Secrets Manager:** force-deleting a missing secret returns success, as on AWS | The API calls `DescribeSecret` first, so the console can report `SECRET_NOT_FOUND` |
| **Secrets Manager:** a force-deleted secret stays listed for up to about 0.5 s | The console waits 1 s before refreshing the list |
| **Secrets Manager:** shares `ResourceNotFoundException` with DynamoDB | Its errors are mapped in the secrets module, not in the shared mapping |
| Next.js keeps the previous page alive, hidden (`cacheComponents`) | Pages and dialogs that show values are wrapped in `ResetOnLeave`, so a revealed value doesn't survive leaving the page. Revealed values are never put in the React Query cache, and responses with values are `no-store` |

## Scope
**In scope**
- **Parameters list:** a **tree by path** (folders from the `/` hierarchy) and a flat list with filters (name contains, type, tier), showing name, type, version, tier and last modified.
- **Create / edit:** name, description, type (String, StringList, SecureString), value (multi-line, JSON-formatted if it parses), tier, tags.
- **Parameter page:** value (masked for SecureString), metadata, **history** (versions, values, labels), labels (add or move), tags, delete.
- **Bulk delete:** select several, `DeleteParameters` in batches of 10.
- **Export a branch** as `.env` lines or JSON (copy to clipboard), for running an app locally.
- **Secrets Manager:**
  - secrets list (name, description, last changed, last accessed, tags), with a "scheduled for deletion" toggle;
  - create a secret: plain text, or **key/value pairs** stored as JSON like the AWS console; "Generate password";
  - secret page: value hidden until "Retrieve secret value", versions with stages, new value (`PutSecretValue`), description and tags;
  - delete with a recovery window (7–30 days), or force delete; restore.

**Out of scope**
- The rest of SSM (Run Command, Session Manager, documents, automation): they need real instances.
- Parameter policies (expiration), and custom KMS keys for SecureString or secrets.
- Secret rotation (needs Lambda), resource policies and replication to other Regions.

## User stories
- **PS-1:** Browse parameters as a tree by path, or filter a flat list.
- **PS-2:** Create a parameter (with a SecureString warning that the value is encrypted with the default key).
- **PS-3:** Edit a value; each save is a new version.
- **PS-4:** Parameter page: masked value with Show, metadata, tags.
- **PS-5:** History: every version and its labels; label a version; read a value by label.
- **PS-6:** Delete one or several parameters.
- **PS-7:** Export a branch as `.env` or JSON.
- **SM-1:** List secrets, including those scheduled for deletion.
- **SM-2:** Create a secret as key/value pairs or plain text, with a generated password.
- **SM-3:** Secret page: retrieve the value, see versions and stages, store a new value.
- **SM-4:** Delete with a recovery window or force delete; restore a scheduled deletion.

## API contract (Next.js and Rust, at parity)

Names contain `/`, so they travel as `?name=`.

| Method | Path | AWS operations |
|---|---|---|
| GET | `/ssm/parameters?path=&recursive=` | `DescribeParameters` (metadata only). Name, type and tier filters run in the browser |
| POST | `/ssm/parameters` | `PutParameter` (create, no overwrite) |
| GET / PUT / DELETE | `/ssm/parameter?name=` | `GetParameter`, `PutParameter` with `Overwrite`, `DeleteParameter` |
| GET | `/ssm/parameter/value?name=&selector=&decrypt=true` | `GetParameter` with `WithDecryption` (`Cache-Control: no-store`). `selector` is a version or a label; also reads public parameters |
| GET | `/ssm/parameter/history?name=` | `GetParameterHistory`. SecureString values are `null`: read them with `value` |
| POST | `/ssm/parameter/labels?name=` | `LabelParameterVersion` (body: version, labels) |
| DELETE | `/ssm/parameters` | `DeleteParameters` (body: names, 10 per call) |
| GET | `/ssm/export?path=&format=env\|json` | `GetParametersByPath` recursive, with decryption |
| GET / POST | `/secrets?includeDeleted=` | `ListSecrets`; `CreateSecret` |
| GET / PATCH / DELETE | `/secrets/secret?id=` | `DescribeSecret`; `UpdateSecret` (description), `TagResource` / `UntagResource`; `DeleteSecret` (body: `recoveryWindowDays` or `force`) |
| GET / PUT | `/secrets/secret/value?id=&stage=` | `GetSecretValue` (`Cache-Control: no-store`); `PutSecretValue` |
| GET | `/secrets/secret/versions?id=` | `ListSecretVersionIds` |
| POST | `/secrets/secret/restore?id=` | `RestoreSecret` |
| GET | `/secrets/random-password?length=&excludePunctuation=` | `GetRandomPassword` (`no-store`) |

New error codes: `PARAMETER_NOT_FOUND` (404), `PARAMETER_VERSION_NOT_FOUND` (404), `PARAMETER_ALREADY_EXISTS` (409), `PARAMETER_TOO_LARGE` (400), `SECRET_NOT_FOUND` (404), `SECRET_VALUE_NOT_FOUND` (404), `SECRET_ALREADY_EXISTS` (409), `SECRET_SCHEDULED_FOR_DELETION` (409).

## Build plan
1. Next.js API (`web/src/server/{ssm,secrets}`, `web/src/app/api/v1/{ssm,secrets}/**`) and the Rust `backend/crates/{ssm,secrets}` crates, then SSM and Secrets Manager steps in `scripts/api-parity.py`, with `make parity` at 0 mismatches.
2. UI: `web/src/features/{ssm,secrets}`, pages `/ssm`, `/ssm/parameter?name=`, `/secrets` and `/secrets/secret?id=`, and the side nav group "Configuration → Parameter Store, Secrets Manager".
3. Checks: typecheck, lint, `make backend-check`, `make backend-test`, `make parity`, taste-skill inspect and impeccable.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: Browse and edit | PS-1, PS-2, PS-3, PS-4, PS-6 | Parameters can be listed by path, created, edited, viewed (SecureString masked) and deleted, through both APIs |
| M2: Versions | PS-5 | History and labels work |
| M3: Export | PS-7 | A branch exports as `.env` and JSON |
| M4: Secrets | SM-1, SM-2, SM-3, SM-4 | Secrets can be created, read, versioned, deleted and restored, through both APIs |
