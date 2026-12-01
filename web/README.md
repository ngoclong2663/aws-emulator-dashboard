# Emulator Console (web)

A local web console for [AWS Emulator](https://github.com/aws/aws-emulator), styled like the AWS Management Console (Cloudscape tokens on shadcn/ui).

## Run it

From the repository root:

```bash
make web    # starts AWS Emulator in Docker (if needed) and this console at http://localhost:3000
```

Or by hand:

```bash
cd infra/aws-emulator && docker build -t aws-emulator . && ./run.sh   # terminal 1
cd web && pnpm install && pnpm dev                                    # terminal 2
```

The console reads the emulator's keys and certificate from `~/.aws/emulator/<port>/`, and reloads them when the emulator restarts.

## How it is built

| Part | Where |
|---|---|
| API contract `/api/v1/...` (Route Handlers, thin) | `src/app/api/v1/` |
| AWS SDK calls (server only) | `src/server/` |
| Feature modules (API calls, hooks, components, schemas) | `src/features/{emulator,s3}/` |
| Cloudscape-style primitives on shadcn | `src/components/console/` |
| Shell: top navigation, favorites bar, side navigation of each service | `src/components/app-shell/` |
| Every service and its pages (navigation, search, home) | `src/lib/services.ts` |
| Design tokens | `src/app/globals.css` |

The browser only calls `NEXT_PUBLIC_API_BASE_URL` (default `/api/v1`), so the Rust backend planned in `pdm/epic4_rust_backend` can replace `src/app/api` and `src/server` without frontend changes.

See `pdm/epic1_s3_explorer` for scope and `docs/aws-emulator/s3.md` for how S3 behaves in the emulator.
