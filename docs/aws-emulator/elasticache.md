# Amazon ElastiCache in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-01) in Docker on macOS, with the AWS CLI v2, redis-cli 7 and Terraform (provider 5.x). Lines marked **measured** come from our own probes. 1.0.918, the newest LTS that day, was tested in a separate container: see §6.

## 1. In one minute
ElastiCache runs in-memory caches with three engines: **Valkey**, **Redis OSS** and **Memcached**.

- A **replication group** is a Valkey or Redis cache: one primary and up to 5 replicas. With **cluster mode**, keys are spread over several shards, each with its own primary.
- A **cache cluster** is one Redis or Valkey node, or a set of independent Memcached nodes. The nodes of a replication group are cache clusters too.
- A **serverless cache** has no nodes to choose: only a name, an engine and a network.
- **Subnet groups**, **security groups** and **parameter groups** work as for RDS. **Users** and **user groups** say who may run which commands on which keys (RBAC).
- **Snapshots** are copies; restoring one makes a **new** cache. Memcached has none.

## 2. How the API works
The query protocol with XML responses, like RDS. Identifiers are kept in lower case. The data itself doesn't go through this API: applications connect to the cache's endpoint with a Redis or Memcached client.

## 3. What AWS Emulator gives you
- **Fidelity (1.0.635):** 190 of 229 checks pass (**83%**).
- **The control plane is good. The caches really answer, but only for strings.**

| Area | Result (measured) |
|---|---|
| Create | All types of cache, `available` within a few seconds. Unknown engines, versions, node types, subnet groups and security groups (also those of another VPC), bad names, more than 5 replicas, and an AUTH token without encryption are refused, as on AWS |
| Modify | Node type, replica count, number of shards, backups, AUTH token. Correct refusals for versions (no downgrade). **`ApplyImmediately=false` is ignored:** a node type changes at once, and a second change during the first is accepted |
| Failover | Roles swap, and a group without a replica or without automatic failover refuses. **The primary endpoint's address changes: on AWS it stays the same** |
| Removing replicas | Multi-AZ keeps at least one. With automatic failover alone, the last one can be removed |
| Reboot | The data is kept. AWS loses it |
| Snapshots | Of groups and of Redis or Valkey nodes. **Restoring gives a new cache with the data** |
| Delete | With or without a final snapshot. A primary can't be deleted alone. Deletes release the network |
| Users and user groups | Enforced on connections: keys, commands and passwords. **A group with user groups can't be created** (`UserGroupNotFound`): create it, then add them with a modify. **Deleting a cache leaves it in its user group**, which then can't be deleted: detach the group first, or create a cache with the same name and detach it |
| Parameters, events, tags | Work. `CONFIG SET` is refused, as on AWS |
| TLS and AUTH | Work, with the emulator's own certificate (`~/.aws/emulator/<port>/ca.pem`). Both tokens are accepted while one is rotated |
| Cluster mode | `CLUSTER SLOTS` and `NODES`, `MOVED` and `CROSSSLOT` are correct, and `redis-cli -c` follows them |
| Replicas | See the primary's data, and refuse writes |
| **Memcached** | **Nothing listens.** Its endpoint is an AWS-like name |

### The engine: 48 commands, strings only
| Works | Fails (`unknown command`) |
|---|---|
| `GET`, `SET` (`EX`, `PX`, `NX`), `INCR`, `APPEND`, `MGET`, `MSET` | **Hashes, lists, sets, sorted sets, streams**, geo, bitmaps, HyperLogLog, JSON, search |
| `TTL`, `EXPIRE`, and keys really expire | **`MULTI`, `WATCH`, Lua, functions** |
| `SCAN`, `KEYS`, `DBSIZE`, `TYPE`, `FLUSHDB` | **Pub/sub**, blocking commands, `MONITOR`, `GETEX` |
| `INFO`, `SLOWLOG`, `CONFIG GET`, `CLUSTER` | `HELLO 3` (RESP3), `SELECT 1`, values around 5 MB (the connection drops) |

`maxmemory` was 8 MB on every cache we checked, whatever its node type. It is fast (185,000 `GET`/s).

So session stores, queues, rate limiters with Lua, leaderboards and pub/sub **can't be tested here**. Use a real Valkey or Redis container for the app.

### Network
| Area | Result (measured) |
|---|---|
| Endpoints | `127.0.x.y` and a random port, **inside the emulator's container**. The port you ask for is ignored |
| **Security groups are enforced** | An inbound TCP rule must allow **the port asked for at creation** (6379 by default), or connections are reset. The API doesn't return that port: the endpoint's is another one. The source doesn't matter: any range or group opens it, IPv6 too. Serverless caches need 6379 for both endpoints. A cache without a subnet group has no security group, and is open |
| Clusters and replication groups | Leave network interfaces, so their VPC, subnets and groups can't be deleted, as on AWS |
| **Serverless caches** | **Leave nothing: the emulator deletes their security group, subnets and VPC under them**, for all three engines. AWS refuses. **The console refuses too**, in both APIs: a serverless cache lists its subnets and security groups |
| `EMULATOR_LISTENER_PORT_RANGE` | Caches take their ports from it, with the address `127.0.0.1`. **When it is used up there is no error:** the cache gets an AWS-like name that nothing answers |

**Never connect to an endpoint that ends in `.amazonaws.com`**: it isn't the emulator.

A container on Docker's network also reaches a cache at the emulator container's address and the cache's port, with no port range (measured 2026-12-02), as for RDS.

## 4. Terraform (measured)
`aws_elasticache_subnet_group`, `_parameter_group`, `_replication_group` (also sharded, and with an AUTH token), `_cluster`, `_serverless_cache`, `_user` and `_user_group` apply and destroy. Each cache takes 30 s: the provider waits before it checks.

Adding replicas or shards and changing the node type happen in place, and the data of a group without cluster mode was still there after each. Four problems:
1. **A replication group is replaced by every later apply, which deletes its data**, because the port it reports isn't the one that was asked for. Add this until it is fixed:
   ```hcl
   lifecycle { ignore_changes = [port] }
   ```
   With it, the plan says "No changes".
2. `user_group_ids` on a new replication group fails (see above).
3. Write access strings as AWS returns them (`on ~app:* -@all +@read +set`, with `-@all`), or each plan shows a change.
4. With cluster mode, turning backups on later fails (`SnapshottingClusterId cannot be set…`): the provider sends a setting that cluster mode doesn't allow. Set `snapshot_retention_limit` when you create the group; it can be changed afterwards.

AUTH tokens and user passwords are **written in Terraform's state**.

A replication group's `port` attribute is **empty (null)** in Terraform, so `"redis://${…primary_endpoint_address}:${…port}"` fails to plan. Write `:6379` (measured 2026-12-03, with Valkey 8.0 and Redis 7.1 groups).

## 5. Using it
```bash
aws elasticache create-replication-group --replication-group-id shop --replication-group-description shop \
  --engine valkey --cache-node-type cache.t3.micro --num-cache-clusters 2 --automatic-failover-enabled
aws elasticache describe-replication-groups --replication-group-id shop \
  --query 'ReplicationGroups[0].NodeGroups[0].PrimaryEndpoint'
docker run --rm -it --network container:aws-emulator-9297 redis:7-alpine redis-cli -h <address> -p <port>
```

## 6. Newer releases
1.0.918: the engine has the same 48 commands, serverless caches still leave nothing in the network, and Terraform still replaces replication groups. Creating a group with a user group works. Endpoints are `127.0.0.1`.

## 7. Practical rules
1. Use it to check **infrastructure code**: subnet, parameter and security groups, users, replicas, snapshots.
2. Use a **real Valkey or Redis container** for your app and its tests.
3. Put `ignore_changes = [port]` on every replication group.
4. A refused connection is usually a security group without 6379. The cache's page in the console says so.
5. Remove user groups from a cache before deleting it.
6. Test failover on AWS: the endpoint behaves differently.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator) (fidelity scores, `issues/`)
- [Amazon ElastiCache user guide](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/)
- Our probe scripts (AWS CLI v2, redis-cli, Terraform), 2026-12-01
