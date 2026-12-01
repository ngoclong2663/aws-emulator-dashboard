# Epic 1: S3 Explorer

| | |
|---|---|
| **Status** | In progress: M1–M3 built, M4 (bucket properties) next |
| **Goal** | A developer can see and manage everything in the local emulator's S3 from a browser, without using the AWS CLI |
| **Depends on** | AWS Emulator running locally (Docker on macOS, see [infra/aws-emulator](../../infra/aws-emulator/)) |
| **Background** | [docs/aws-emulator/s3.md](../../docs/aws-emulator/s3.md) |

## Problem

AWS Emulator has no graphical interface. To check what a test or app wrote to S3, a developer currently runs `aws s3api ...` commands or writes scripts. That is slow, and it gets harder when the emulator restarts and its credentials change.

## Scope

**In scope**
- App foundation: layout shell, service sidebar, emulator connection status, `/api/v1` API layer.
- S3 buckets: list, create, delete (including emptying a bucket first).
- S3 objects: browse by folder (prefix), paginate, upload, create folder, download, preview, view details, delete.
- Bucket properties: versioning, tags, CORS and bucket policy (view and edit).

**Out of scope (for now)**
- Presigned URLs, website hosting, replication, S3 Control and access points. These are unreliable or unreachable in the emulator, see the [S3 notes](../../docs/aws-emulator/s3.md#what-does-not-work-well).
- Uploads larger than the per-file limit below (64 MiB by default).

## Design direction
- **Look and feel of the AWS Management Console**, so the local experience matches what developers use on AWS. It's built from **Cloudscape**, AWS's open-source (Apache-2.0) design system: real token values from `@cloudscape-design/design-tokens` 3.0.120 (visual refresh), mapped onto shadcn/ui in `web/src/app/globals.css`.
- Layout: light top navigation (search, emulator status, Region, account), favorites bar and one side navigation per service (see [Epic 12](../epic12_console_home/epic12_console_home.md)), breadcrumbs, containers with "Title (count)" headers and actions, row selection then header actions (Copy ARN, Empty, Delete, Create bucket; Copy S3 URI, Download, Delete, Create folder, Upload).
- Cloudscape primitives composed on shadcn in `web/src/components/console/` (ConsoleButton, ConsoleContainer, ConsoleBreadcrumbs, ConsoleAlert, StatusIndicator, TextFilter).
- **No AWS logos or trademarks as branding.** The product is "Emulator Console" with its own mark. Service names (Amazon S3) are used only to say what is emulated.
- **Signature element:** each bucket's object count against the emulator's 1,000-object limit, drawn as a Cloudscape progress bar.
- **Checks:** taste-skill `inspect.mjs --app` for layout, overflow and contrast, and `impeccable detect` on the running pages. Their font and border warnings are expected, because the Cloudscape font and divider colours win here.

## Emulator facts this epic relies on

| Fact | Design impact |
|---|---|
| The endpoint is `https://127.0.0.1:<port>` with a self-signed certificate that changes on every restart | Read `ca.pem` again when the emulator restarts, instead of only once at server start |
| Access keys are generated on every start and written to `~/.aws/emulator/<port>/emulator_credentials` | Read credentials from that file, and read it again after an auth error or when the file changes |
| S3 accepts only path-style addressing (`/bucket/key`) | Use `forcePathStyle: true` and keep `127.0.0.1`, never `localhost` |
| Presigned GET fails the fidelity suite | Downloads are streamed through our API, not presigned URLs |
| **Measured:** every request body is capped at 16 MiB (HTTP 413 above it), but multipart parts up to 16 MiB work (a 40 MiB object succeeded). The container has 2 GiB of memory | Upload files over 16 MiB as multipart with 8 MiB parts. Per-file limit **64 MiB** by default (`S3_MAX_UPLOAD_MB`) |
| **Measured:** a bucket holds at most **1,000 objects** (`ValidationException` on the next write) | Show each bucket's object count against 1,000 as a meter. Warn at 90%. Reject uploads that wouldn't fit |
| Always send an explicit `MaxKeys` (default 200) and use `ContinuationToken` | Paging tested with `MaxKeys=200` |
| **Measured:** a `Deny` bucket policy *is* enforced against the emulator's own user | The policy editor warns that a Deny can lock the dashboard out, and offers "Delete policy" |
| Everything is in memory | The UI says clearly that data is lost when the emulator stops |

## User stories

### Foundation

**F-1: App shell.** As a developer, I see a sidebar listing the services (S3 now; DynamoDB and IAM marked "coming soon"), a top bar, and a main content area.
- [ ] Layout shell built outside-in with shadcn `Sidebar`
- [ ] Light and dark themes from design tokens

**F-2: Emulator connection.** As a developer, I can tell at a glance whether the emulator is reachable.
- [ ] The top bar shows a status badge: Connected / Not running / Auth error
- [ ] It shows the endpoint, the Region and the account (`000000000000`, from STS `GetCallerIdentity`)
- [ ] When not connected, pages show how to start the emulator instead of a raw error
- [ ] The status refreshes every 10 seconds, and when the window regains focus

**F-3: API layer.** As the team, we have a stable `/api/v1` contract that a future backend can implement.
- [ ] Every response error uses `{ "error": { "code", "message", "details?" } }`
- [ ] Input validated with Zod on every route
- [ ] AWS errors are mapped to HTTP status codes (`NoSuchBucket` → 404, `BucketNotEmpty` → 409, ...)

### S3

**S3-1: List buckets.** As a developer, I see every bucket with its name and creation date.
- [ ] Table with search (filter by name), sorting and an empty state
- [ ] A link from each row opens the bucket

**S3-2: Create bucket.** As a developer, I can create a bucket from a dialog.
- [ ] Name checked against the S3 naming rules (3–63 characters, lowercase letters, digits, dots and hyphens, starts and ends with a letter or digit, not an IP address, no reserved prefixes or suffixes)
- [ ] Server errors are shown in the form (for example `BucketAlreadyOwnedByYou`)

**S3-3: Delete bucket.** As a developer, I can delete a bucket.
- [ ] I must type the bucket name to confirm
- [ ] If the bucket isn't empty, I can choose to "empty and delete", which removes all objects and versions first

**S3-4: Browse objects.** As a developer, I browse a bucket like a file explorer.
- [ ] Folders come from `Delimiter=/` (`CommonPrefixes`), files from `Contents`
- [ ] Breadcrumb navigation, and the current folder is stored in the URL (`?prefix=`)
- [ ] Columns: name, size, last modified, storage class
- [ ] "Load more" pagination with `ContinuationToken`
- [ ] Filter by name within the current folder (a prefix search)

**S3-5: Upload.** As a developer, I can upload files into the current folder.
- [ ] Drag-and-drop or file picker, several files at once
- [ ] Per-file progress and result, with files over the size limit rejected before upload
- [ ] Optional content type override

**S3-6: Create folder.** As a developer, I can create an empty folder (a zero-byte object whose key ends in `/`).

**S3-7: Download.** As a developer, I can download any object. The file is streamed through `/api/v1`.

**S3-8: Preview and details.** As a developer, I can open an object and see:
- [ ] Details from `HeadObject`: size, ETag, content type, last modified, user metadata
- [ ] Object tags
- [ ] A preview for text, JSON (formatted) and images, up to 1 MiB

**S3-9: Delete objects.** As a developer, I can select several objects and delete them in one `DeleteObjects` call, after confirming. Deleting a folder deletes everything under that prefix.

**S3-10: Bucket properties.** As a developer, I can see and change a bucket's versioning status, tags, CORS rules and bucket policy (JSON editor).
- [ ] The policy editor shows a warning: *"The emulator evaluates bucket policies, but not exactly like AWS. A Deny can block this console too."*

## API contract (`/api/v1`)

Object keys can contain `/`, so they're passed as a `key` query parameter, not as a path segment.

| Method | Path | AWS operations | Notes |
|---|---|---|---|
| GET | `/health` | `__admin/health`, STS `GetCallerIdentity` | `{ status, endpoint, region, accountId }` |
| GET | `/s3/buckets` | `ListBuckets` | |
| POST | `/s3/buckets` | `CreateBucket` | body `{ name }` |
| DELETE | `/s3/buckets/:bucket?force=true` | `ListObjectVersions`, `DeleteObjects`, `DeleteBucket` | `force` empties the bucket first |
| GET | `/s3/buckets/:bucket/objects?prefix=&token=&limit=&search=` | `ListObjectsV2` (`Delimiter=/`) | `{ folders[], objects[], nextToken }` |
| POST | `/s3/buckets/:bucket/objects` | `PutObject` | `multipart/form-data`: `prefix`, `file[]` |
| DELETE | `/s3/buckets/:bucket/objects` | `DeleteObjects` | body `{ keys[], prefixes[] }` |
| POST | `/s3/buckets/:bucket/folders` | `PutObject` (empty, key ends with `/`) | body `{ key }` |
| GET | `/s3/buckets/:bucket/object?key=` | `GetObject` | streams the bytes |
| GET | `/s3/buckets/:bucket/object/details?key=` | `HeadObject`, `GetObjectTagging` | |
| GET | `/s3/buckets/:bucket/object/preview?key=` | `GetObject` (`Range: bytes=0-1048575`) | text or image only |
| GET / PUT | `/s3/buckets/:bucket/versioning` | `Get/PutBucketVersioning` | |
| GET / PUT | `/s3/buckets/:bucket/tagging` | `Get/PutBucketTagging`, `DeleteBucketTagging` | |
| GET / PUT | `/s3/buckets/:bucket/cors` | `Get/PutBucketCors`, `DeleteBucketCors` | |
| GET / PUT | `/s3/buckets/:bucket/policy` | `Get/PutBucketPolicy`, `DeleteBucketPolicy` | |

## Milestones

| Milestone | Stories | Done when |
|---|---|---|
| M1: Foundation | F-1, F-2, F-3 | The shell runs and shows the live emulator status |
| M2: Buckets | S3-1, S3-2, S3-3 | Buckets can be listed, created and deleted against the real emulator |
| M3: Objects | S3-4 – S3-9 | A full browse / upload / download / delete round trip works |
| M4: Properties | S3-10 | Versioning, tags, CORS and policy can be edited |

## Open questions

- Should we support several emulators (ports) from one dashboard? Each emulator is one Region. For now: one emulator, port from `EMULATOR_PORT` (default 9297).
- Should we show object versions (`ListObjectVersions`) in M3, or in a later milestone?
