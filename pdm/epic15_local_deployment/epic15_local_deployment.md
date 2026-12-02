# Epic 15: Local deployment

| | |
|---|---|
| **Status** | M1 and M2 built (2026-12-02). M3 (CI) to be decided |
| **Goal** | A developer deploys their backend, in Docker, the way it is deployed on AWS: its settings and secrets come from SSM and Secrets Manager in the emulator, its data lives in real PostgreSQL and Redis, and its code and variable names are the same as on AWS |
| **Depends on** | Epic 6 (SSM and Secrets Manager), Epics 10 and 11 (RDS and ElastiCache, to check Terraform), the Terraform example |
| **Background** | [rds.md](../../docs/aws-emulator/rds.md), [elasticache.md](../../docs/aws-emulator/elasticache.md), [lambda.md §8](../../docs/aws-emulator/lambda.md) |

## Recommendation
**M1 and M2 are built. Decide about M3 (CI) after using them.**

| Milestone | Worth it? | Why |
|---|---|---|
| **M1: One backend, end to end** | **Yes** | It proves the whole path once: settings and secret from the emulator, migrations and data on real PostgreSQL, a cache on real Redis, the backend reachable from the browser |
| **M2: The three stacks** | **Yes** | NestJS with Prisma, FastAPI with Alembic and Go with golang-migrate each fail against the emulator's RDS in their own way. Each gets a working sample |
| **M3: In CI** | Maybe | The same deployment in a GitHub Actions job, with an emulator of its own |

## Why the data can't live in the emulator (measured on 1.0.635)
| | Emulator | Design impact |
|---|---|---|
| RDS PostgreSQL | SQLite behind the PostgreSQL protocol ([issue #69](https://github.com/aws/aws-emulator/issues/69)). golang-migrate fails on its lock; SQLAlchemy can't connect; Prisma is refused ("text format only"); tables made from Prisma's SQL refuse every insert | The data lives in a PostgreSQL container. The RDS instance is created only to check the Terraform, and stays empty |
| ElastiCache | 48 string commands, 8 MB. No hashes, lists, sets, pub/sub, transactions or Lua | Redis runs in a container. Queues (BullMQ, Celery, asynq) need it |
| SSM and Secrets Manager | Faithful | The backend reads them as on AWS |

## Design
```
Browser ──> forwarder (socat, a published port) ──┐
                                                  ▼
Backend container ── joined to the emulator's network (network_mode: container:aws-emulator-9297)
  ├─ AWS API: https://127.0.0.1:9297, with the emulator's ca.pem: valid, no tricks
  ├─ reads /<app>/db/host, /<app>/db/port, /<app>/redis/url (SSM) and <app>/db (Secrets Manager)
  └─ connects to ─> PostgreSQL 17 and Redis 8 containers of its own
Migrations: a one-shot container of the same image, before the backend starts
```

- **The same credentials as on AWS:** the RDS instance is created with a managed password, so its secret (`rds!db-…`) exists in Secrets Manager as on AWS. `make local-deploy` reads it and starts the PostgreSQL container with that username and password. The backend reads that secret in both places.
- **Terraform switch:** `local = true` writes the containers' addresses into SSM (`/<app>/db/host`, `/<app>/db/port`, `/<app>/redis/url`). `false` writes the RDS endpoint and the ElastiCache endpoint. The names are the same in both. The RDS instance and the cache are created in both; locally they stay empty, and the RDS page still shows the emulator's own endpoint, which nothing uses.
- **The backend's code doesn't know which one it is.** It reads the same names, with the AWS SDK pointed at the emulator by `AWS_ENDPOINT_URL` and `AWS_CA_BUNDLE`, or `NODE_EXTRA_CA_CERTS` for Node.js.
- **Its own containers**, on ports that don't collide with yours (5432 and 6379 are taken on this machine).
- **Keys change with every emulator start:** the backend reads the mounted credentials file, and is restarted after the emulator.
- **Why a forwarder:** a container joined to the emulator's network can't publish a port. Containers on Docker's network do reach it (measured for databases and caches), so a forwarder exposes the backend. The alternative is restarting the emulator once with the backend's port published, which loses its data.

## Scope
**In scope**
- **M1:** the Terraform switch in `infra/terraform-example`; the console in a container (a Next.js image, which serves its own `/api/v1`), next to the deployment, so the resources can be seen there; a `docker compose` file (PostgreSQL, Redis, migrations, backend, forwarder); `make local-deploy` and `make local-deploy-down`; a FastAPI sample backend with Alembic; a guide ("Deploy your backend locally"); a smoke test that calls the backend, which reads SSM and the secret, writes and reads a row, and uses the cache.
- **M2:** NestJS with Prisma and Go with golang-migrate samples, with the same smoke test. One guide section per stack: the variables, the CA certificate, the migration command.
- **M3 (to be decided):** a GitHub Actions workflow that builds the emulator, applies Terraform, deploys the sample and runs the smoke test.

**Out of scope**
- Running containers through ECS: the emulator doesn't run them.
- Using the emulator's RDS or ElastiCache for data.
- Exposing the emulator or the console beyond this machine (see "A shared instance" below).

## User stories
- **LD-1:** Run my backend in Docker with its settings and secrets from the emulator, without changing its code.
- **LD-2:** Run my migrations, Prisma, Alembic or golang-migrate, against a real database before the backend starts.
- **LD-3:** Switch the Terraform between local and AWS values with one variable.
- **LD-4:** Open my backend in the browser, and see its settings and secret in the console.
- **LD-5 (M3):** Run the same deployment in CI.

## The console in a container
The Next.js console serves both the pages and `/api/v1`, so one image is a complete console. The Rust API's image needs 12 GB of Docker memory to build (the EC2 SDK), and this machine's Docker has 8 GB: it is built only if that memory is raised.

## Facts to measure first
| Question | Why |
|---|---|
| Does a container joined to the emulator's network reach `host.docker.internal`? | The backend reaches the databases that way. If not, the databases join the emulator's network too |
| Does a forwarder on Docker's network reach a backend that listens in the emulator's network? | Measured for databases and caches, not yet for an app |
| Do Prisma, Alembic and golang-migrate read their URL from variables made at startup from SSM? | Each stack builds the URL differently |

## A shared instance (answer to "can we deploy it on a server?")
Not as it is today, for four reasons (measured): the emulator listens on `127.0.0.1` only; its certificate is valid only for `localhost` and `127.0.0.1`, so a client connecting by the server's name fails TLS; its keys change with every start; and the console has no login, so anyone who reaches it can delete resources and read secrets. Long-lived emulators also fill up: metrics stop at 20,000, and called Lambda functions keep their memory. **For CI, an emulator per job is the right shape (M3).** For a team, a server reached through an SSH tunnel works without any change.

## Built (M1 and M2)
- `make local-deploy APP=fastapi|nestjs|go`, `make local-deploy-test`, `make local-deploy-down`, and `make console` (the console's image, joined to the emulator's network, on port 8080). Guide: [docs/local-deployment.md](../../docs/local-deployment.md).
- Terraform: `local_deploy` (true by default) and five settings under `/tf-demo/`, among them the ARN of the RDS managed secret, whose username and password the PostgreSQL container takes.
- **Tested on a separate emulator:** Terraform applied 49 resources; each of the three samples deployed, migrated real PostgreSQL with its own tool and passed the smoke test (settings from SSM, user from the RDS secret, an order written and read back, a counter in Redis). After an emulator restart, Terraform and `make local-deploy` brought it back, and the database took the new secret's password. The console container passed the home browser test (93 of 93).

Measured while building: a container joined to the emulator's network reaches `host.docker.internal`, and reaches containers by name once the emulator is connected to their network; a forwarder on that network reaches a backend listening in the emulator's network.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: One backend | LD-1 to LD-4 | The FastAPI sample deploys with `make local-deploy`, migrates, and its smoke test passes, with Terraform on a separate emulator |
| M2: Three stacks | LD-1, LD-2 for each | The NestJS and Go samples pass the same smoke test |
| M3: CI (to be decided) | LD-5 | The workflow passes on GitHub Actions |

## Build plan
1. Measure the three facts above on a separate emulator.
2. The Terraform switch, tested in isolation: `local = true` adds the parameters and the secret, and changes nothing that exists.
3. The FastAPI sample and the compose file. Images are built one at a time, with memory limits, and removed by name.
4. The smoke test, then the guide.
5. M2: NestJS (pnpm), then Go.
