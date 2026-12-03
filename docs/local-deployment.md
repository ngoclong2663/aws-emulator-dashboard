# Deploy your backend locally

Your backend runs in Docker the way it runs on AWS: it reads its settings from **SSM Parameter Store**, its database password from **Secrets Manager**, and connects to the database and the cache they name. The settings and the secret live in AWS Emulator. The data lives in **real PostgreSQL and Redis**, because the emulator's RDS and ElastiCache can't hold an app's data ([rds.md](aws-emulator/rds.md), [elasticache.md](aws-emulator/elasticache.md)).

```
Browser ──> forwarder (127.0.0.1:18000) ──┐
                                          ▼
Backend container ── joined to the emulator's network
  ├─ AWS API at https://127.0.0.1:9297, with the emulator's certificate
  ├─ reads /tf-demo/db/host, /tf-demo/db/port, /tf-demo/db/name, /tf-demo/cache/url
  │  and the RDS managed secret named by /tf-demo/db/secret-arn
  └─ connects to ─> PostgreSQL 17 (tf-demo-db) and Redis (tf-demo-cache)
Migrations run first, in a one-shot container of the same image.
```

| | On AWS | Locally |
|---|---|---|
| RDS instance, ElastiCache cache | Hold the data | Created by Terraform, **left empty**: they show in the console |
| Database password | The RDS managed secret (`rds!db-…`) | **The same secret**: the PostgreSQL container takes its username and password |
| `/tf-demo/db/host`, `/tf-demo/cache/url` | The RDS and ElastiCache endpoints | The containers (`tf-demo-db`, `tf-demo-cache`) |
| Your backend's code | Reads SSM and the secret | **The same**, with the same names |

The switch is one Terraform variable, `local_deploy` (in [infra/terraform-example/main.tf](../infra/terraform-example/main.tf)): `true` on the emulator, `false` with `make tf-apply TARGET=aws` ([terraform.md](aws-emulator/terraform.md#the-emulator-or-your-aws-account)).

## Try it
```bash
make tf-apply                      # the stack, with the settings above
make local-deploy APP=fastapi      # or APP=nestjs, APP=go
make local-deploy-test             # settings, secret, database and cache, through the backend
make console                       # the console in a container: http://127.0.0.1:8080
```

In the console: **Parameter Store** shows `/tf-demo/db/*` and `/tf-demo/cache/url`, **Secrets Manager** the RDS secret the backend uses, **RDS** and **ElastiCache** the (empty) database and cache.

| Address | What |
|---|---|
| `http://127.0.0.1:18000` | The backend: `/health`, `POST /orders` (`{"item": "…"}`), `GET /orders` |
| `127.0.0.1:15432` | Its PostgreSQL, for your database client (user and password: the RDS secret) |
| `127.0.0.1:16379` | Its Redis |
| `http://127.0.0.1:8080` | The console (`make console`) |

`make local-deploy-down` stops it all; the data stays in the Docker volume `tf-demo-local_db`. Each sample has its own schema in that database (`fastapi`, `nestjs`, `go`), so switching `APP` keeps their tables apart.

## The three samples
They are in [examples/local-deploy/](../examples/local-deploy/), with the same endpoints and settings.

| Stack | Settings | Migrations |
|---|---|---|
| **FastAPI**, SQLAlchemy, Alembic | `app/config.py`, with boto3 | `migrations/env.py` reads the URL from the same settings; `alembic.ini` has `prepend_sys_path = .` so it can import them |
| **NestJS**, Prisma 6 | `src/config.ts`, with the AWS SDK v3 | `src/migrate.ts` builds `DATABASE_URL` and runs `prisma migrate deploy`; the client gets the URL with `new PrismaClient({ datasourceUrl })`. pnpm must allow Prisma's install scripts (`pnpm-workspace.yaml`) |
| **Go**, pgx, golang-migrate | `main.go`, with the AWS SDK v2 | golang-migrate as a library, with the migrations embedded in the binary |

## Your own backend
1. Read the settings by name, as the samples do: `GetParametersByPath` on your prefix, then `GetSecretValue` on the secret ARN. Use `sslmode=prefer`: the local PostgreSQL has no TLS, RDS has.
2. Give the container these variables locally. On AWS, set only `APP_CONFIG_PREFIX`: the task's role does the rest.

   | Variable | Locally |
   |---|---|
   | `APP_CONFIG_PREFIX` | `/tf-demo` |
   | `AWS_ENDPOINT_URL` | `https://127.0.0.1:9297` |
   | `AWS_CA_BUNDLE` (Python, Go), `NODE_EXTRA_CA_CERTS` (Node.js) | The emulator's `ca.pem`, mounted at `/emulator` |
   | `AWS_SHARED_CREDENTIALS_FILE` | `/emulator/emulator_credentials` (the keys change with every emulator start) |
   | `AWS_REGION` | `us-east-1` |
3. Listen on port 18000, and accept `migrate` and `serve` as the command. Then `make local-deploy APP=<folder>` works with your folder in `examples/local-deploy/`, or change the image in [infra/local-deploy/compose.yaml](../infra/local-deploy/compose.yaml).

## After an emulator restart
Everything in the emulator is gone, its keys change, and containers joined to it lose their network:
1. Move `infra/terraform-example/terraform.tfstate` aside, then `make tf-apply` ([terraform.md](aws-emulator/terraform.md)).
2. `make local-deploy APP=…`: the database keeps its data and takes the new secret's password.
3. `make console`.

## What this doesn't cover
- **A shared server or CI:** the emulator listens on `127.0.0.1`, its certificate is valid only for `localhost` and `127.0.0.1`, and the console has no login. Reach a server through an SSH tunnel; in CI, run an emulator per job ([epic 15](../pdm/epic15_local_deployment/epic15_local_deployment.md)).
- **ECS:** the emulator doesn't run containers.
