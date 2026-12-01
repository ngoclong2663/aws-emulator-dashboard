# Epic 11: ElastiCache

| | |
|---|---|
| **Status** | M0 and M1 approved (2026-12-01) |
| **Goal** | A developer who creates caches with Terraform can see them, with their endpoints and network, find out why a connection is refused, and manage their life cycle |
| **Depends on** | Epic 7 (VPC) |
| **Background** | [docs/aws-emulator/elasticache.md](../../docs/aws-emulator/elasticache.md) |

## Recommendation
**Build M0 and M1. Decide about M2 after using M1 with your Terraform. Skip M3.**

| Milestone | Worth it? | Why |
|---|---|---|
| **M0: Protect serverless caches from a VPC delete** | **Yes, first** | The console's "Delete VPC" deletes the VPC under a serverless cache today, in both APIs. Small |
| **M1: See** | **Yes** | The control plane is faithful (83%), and the page can explain a refused connection: the emulator enforces security groups |
| **M2: Manage** | Probably | Create, change, failover, snapshot and restore work, with data. Terraform covers most of it |
| **M3: Key browser** | **No** | The engine only knows strings. RedisInsight with a real Valkey or Redis container is better |

## Important limitation
Every ElastiCache page says so:

> AWS Emulator's caches answer, but only string commands: use a Valkey or Redis container for your app. Memcached doesn't answer.

## Emulator facts this epic relies on (measured)
| Fact | Design impact |
|---|---|
| A serverless cache leaves no network interface, and its VPC can be deleted | M0: the topology lists serverless caches as blockers, found by their subnets and security groups. `delete-next`, and deleting one subnet or group, refuse before touching anything |
| Clusters leave interfaces | Already protected. M1 names the cache behind each interface |
| Security groups are enforced on the logical port 6379, whatever the source | M1 shows "Reachable" or "Refused by its security groups", and says which port must be allowed |
| The endpoint is inside the container, on a random port | A ready `docker run … redis-cli` command, never a link. It handles TLS and cluster mode, and asks for a password instead of containing one |
| Memcached, and caches beyond the port range, have an `.amazonaws.com` endpoint that nothing answers | Shown as "not served", with no command |
| AUTH tokens and user passwords are never returned by AWS | The console never sees or sends one |
| `ApplyImmediately=false` is ignored | M2 has no "later" choice, and says so |
| A second change during the first, and removing the last replica under automatic failover, are accepted | M2: both APIs check first |
| A failover changes the primary's address, and a reboot keeps the data | M2's dialogs say that AWS behaves differently |
| User groups can't be given at creation | M2 doesn't offer them |
| Terraform replaces replication groups because of `port` | The Terraform example has `ignore_changes = [port]` |
| `available` within a few seconds | Poll every 2 s while a state is changing |

## Scope
**In scope**
- **M0:** serverless caches as VPC blockers, in the delete dialog and in both APIs, with permanent steps in `make parity`.
- **M1 (read only):** Caches (replication groups with their nodes, single clusters, serverless, in one list), their pages (configuration, nodes and shards, endpoints, reachability, network, pending changes, events, tags), snapshots, subnet groups, parameter groups, users and user groups. Caches on the VPC map and in a tab of the VPC page. A small Valkey group in the Terraform example.
- **M2:** create a replication group (Valkey or Redis; subnet group, security groups, replicas, encryption, no password), change node type and replica count, failover, reboot a node, snapshots, restore, delete (with or without a final snapshot, never neither).

**Out of scope**
- Reading or writing keys (M3), AUTH tokens and passwords, creating users.
- Creating Memcached, serverless caches, subnet or parameter groups: use Terraform.
- Global datastores, reserved nodes, log delivery, data tiering, migrations.

## User stories
- **EC-0:** Deleting a VPC that holds a serverless cache is refused, with its name, and nothing is touched.
- **EC-1:** List caches with type, engine, state, nodes, VPC and endpoint.
- **EC-2:** Open one: configuration, shards and nodes with their roles, endpoints, network, events, tags.
- **EC-3:** See whether its security groups let a client in, and a command that connects.
- **EC-4:** List snapshots, subnet groups, parameter groups, users and user groups.
- **EC-5:** See caches on the VPC map and on the VPC page.
- **EC-6:** Create a Valkey or Redis replication group.
- **EC-7:** Change its node type and replicas, fail over, reboot a node.
- **EC-8:** Take, restore and delete snapshots. Delete a cache, with or without a final snapshot.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/elasticache/caches[?vpc=]` | `DescribeReplicationGroups`, `DescribeCacheClusters`, `DescribeServerlessCaches`; `CreateReplicationGroup` (M2) |
| GET / PATCH / DELETE | `/elasticache/groups/:id` | Details, `DescribeEvents`, tags; `ModifyReplicationGroup`, `Increase/DecreaseReplicaCount`, `DeleteReplicationGroup` (M2) |
| POST | `/elasticache/groups/:id/actions` | `TestFailover`, `RebootCacheCluster` (M2) |
| GET | `/elasticache/clusters/:id`, `/elasticache/serverless/:name` | Details |
| GET / POST / DELETE | `/elasticache/snapshots[?name=]` | `DescribeSnapshots`, `DescribeServerlessCacheSnapshots`; `CreateSnapshot`, `DeleteSnapshot` (M2) |
| POST | `/elasticache/snapshots/restore` | `CreateReplicationGroup` from a snapshot (M2) |
| GET | `/elasticache/subnet-groups`, `/parameter-groups[/:name]`, `/users`, `/user-groups` | `Describe…` |
| GET | `/elasticache/options?engine=` | `DescribeCacheEngineVersions`, node types (M2) |

`GET /vpc/vpcs/:id` gains `caches`, and a blocker kind `serverless-cache`.

New error codes: `CACHE_NOT_FOUND`, `USER_GROUP_NOT_FOUND` (404); `CACHE_ALREADY_EXISTS`, `INVALID_CACHE_STATE` (409). `SNAPSHOT_NOT_FOUND`, `SNAPSHOT_ALREADY_EXISTS` and `PARAMETER_GROUP_NOT_FOUND` are reused.

## Build plan
1. **M0 first, on its own.** It adds `@aws-sdk/client-elasticache` and `aws-sdk-elasticache`. Measure the crate's compile memory first, alone and with `-j 1`: RDS needed 2.7 GB, and this API is smaller. Give it the same dev profile if needed.
2. Check the protection by removing it on purpose in each API, one at a time: the parity steps must fail.
3. M1: both APIs, parity steps in their own VPC, pages under "Amazon ElastiCache". Reuse `ResourcePages`, the topology's chips, and RDS's network panel and forms.
4. Add a Valkey group to `infra/terraform-example` (about 30 s longer), with `ignore_changes = [port]` and no password.
5. M2 only if approved.

**Memory:** one heavy job at a time, at most two web builds per milestone, probe containers of at most 600 MB.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: Protect | EC-0 | "Delete VPC" is refused under a serverless cache, in both APIs, and parity proves it |
| M1: See | EC-1 to EC-5 | A cache made by Terraform shows on its page and on the VPC map, and the shown command connects |
| M2: Manage | EC-6 to EC-8 | A cache can be created, changed, failed over, snapshotted, restored and deleted from the console |

## Decisions
1. The Terraform will create Valkey or Redis replication groups, with or without cluster mode (2026-12-01). Serverless and Memcached are listed, and nothing more.

## Not measured yet
- The compile memory of `aws-sdk-elasticache`.
- Reachability from inside a Lambda function.
