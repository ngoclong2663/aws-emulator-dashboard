# CLAUDE.md

Emulator Console: a local web console for [AWS Emulator](https://github.com/aws/aws-emulator), the official AWS tool that answers AWS API calls on your own machine. The console is styled like the AWS Management Console.

## Layout

| Path | What |
|---|---|
| `web/` | Next.js 16 app (console UI + `/api/v1` Route Handlers) |
| `backend/` | Rust (Axum) API: the same `/api/v1` contract, at parity with the Route Handlers |
| `Makefile` | `make web` runs the emulator + console; `make help` lists targets |
| `infra/aws-emulator/` | Dockerfile and `run.sh` for the emulator (AWS publishes no image) |
| `infra/local-deploy/`, `examples/local-deploy/` | The local deployment of a backend (settings from the emulator, data in real PostgreSQL and Redis) and its FastAPI, NestJS and Go samples: [docs/local-deployment.md](docs/local-deployment.md) |
| `docs/aws-emulator/<service>.md` | How each AWS service behaves in the emulator, with measured limits |
| `web/src/features/course/content/` | The SAA-C03 course (epic 18): `course.json`, `units/<NN>-<slug>/` with `unit.json`, lessons as Markdown, `quiz.json`; `labs/<id>.json` (graded in the designer and on the deployed stack); `exams/<id>.json` (practice exams, 65 questions); checked with zod at build time. **Original content only**: never copy from `data/` (bought material, git-ignored) |
| `pdm/epic<N>_<name>/epic<N>_<name>.md` | Product epics: scope, user stories, API contract, milestones |
| `.agents/skills/` | Project skills: `nextjs-skills` (frontend rules), `rust-skills` (future backend) |

## Commands

```bash
make be                # local: emulator (if needed) + Rust API on this machine, :8081 (needs Rust)
make fe                # local: the console at http://localhost:3000, using make be
make web               # start the emulator (if needed) + the console at http://localhost:3000
make web-rust          # same, with the Rust API (backend/) serving /api/v1 on :8080
make emulator-stop     # stop the emulator (all data is lost: it lives in memory)
make emulator-restart  # restart with empty data
make check             # typecheck + lint the console
make backend-check     # cargo fmt --check + clippy -D warnings (the host's Rust, or Docker without it)
make backend-test      # Rust unit tests
make parity            # compare the Next.js and Rust APIs (needs both running: make web-rust)
make build             # production build
make prices            # save AWS's public prices in prices/ for the Cost tabs (no AWS credentials; downloads several GB)
make tf-apply          # apply infra/terraform-example to the emulator (AWS provider 5.x; tf-plan / tf-destroy)
make tf-apply TARGET=aws  # the same stack on your AWS account, with your credentials (asks first; billed)
make tf-apply TF_DIR=design-<name>  # a design's Terraform from /designer, unzipped in infra/design-<name>/
make console           # the console in a container on http://127.0.0.1:8080 (Next.js: pages and /api/v1)
make local-deploy APP=fastapi  # deploy a sample backend as on AWS (nestjs, go too); make local-deploy-test
make help              # every target
```

`make web` builds the emulator image on first use, runs the emulator in the background, waits for its health check, then runs `pnpm dev`. Ctrl+C stops only the UI.

Use `pnpm` / `pnpx` only, never `npm`, `npx` or `yarn`.

## Rules

- **Read the project skills first.** Read `.agents/skills/nextjs-skills/SKILL.md` before frontend work and `.agents/skills/rust-skills/SKILL.md` before backend work. Claude Code doesn't load them automatically.
- **Next.js 16 has breaking changes.** Check `web/node_modules/next/dist/docs/` before using a Next.js API. `params` is a Promise. Read `params`, `searchParams` and `usePathname()` inside `<Suspense>`.
- **API contract.** The browser calls only `NEXT_PUBLIC_API_BASE_URL` (default `/api/v1`) through `web/src/lib/api-client.ts`. Route Handlers stay thin and go through `route()` in `src/server/http/handler.ts`. AWS SDK code lives in `src/server/` behind `server-only`. Every error has the shape `{ error: { code, message, details } }`. The Rust API in `backend/` implements the same contract: **change both together**, add the new steps to `scripts/api-parity.py`, and keep `make parity` at 0 mismatches.
- **UI looks like the AWS console.** Use Cloudscape tokens (`src/app/globals.css`) and the primitives in `src/components/console/` (ConsoleButton, ConsoleContainer, ConsoleBreadcrumbs, ConsoleAlert, StatusIndicator, TextFilter) on top of shadcn/ui. Never edit `src/components/ui/`. No AWS logos or trademark branding: the product is "Emulator Console".
- **Design checks.** Run them on live pages after UI changes:
  - taste-skill: `node ~/.cache/ui-generation-agent/taste-skill/v2.1.5/skills/taste-skill/scripts/inspect.mjs --app <url>`
  - impeccable: `~/.impeccable/bin/0.1.31/impeccable detect <url>`

  Warnings about Open Sans and the divider colour are expected, because they come from Cloudscape.
- **Emulator facts** (measured on 1.0.635; details in `docs/aws-emulator/s3.md`):
  - Use `127.0.0.1`, never `localhost`, and S3 path style.
  - A request body is at most 16 MiB; use multipart for anything larger.
  - A bucket holds at most 1,000 objects and 64 MiB.
  - A Lambda function that was called keeps about 18 MB of the emulator's 2 GB after it is deleted (never freed): test Lambda on a separate emulator, and restart it.
  - Keys and the CA certificate in `~/.aws/emulator/<port>/` change on every emulator start.
- **Navigation.** Every service is described once in `web/src/lib/services.ts`, and its `layout.tsx` uses `ServiceFrame`. The steps to add one are in `pdm/epic12_console_home/`.
- **Docs.** When you add a service, write `docs/aws-emulator/<service>.md` (what the emulator supports, how the API works, usage, measured limits) and keep its epic in `pdm/` up to date.

## Git conventions

- **Conventional Commits:** `<type>(<scope>): <summary>`
  - Types: `feat`, `fix`, `refactor`, `style`, `docs`, `test`, `chore`, `build`, `ci`, `perf`.
  - Scopes: `web`, `api`, `s3`, `dynamodb`, `iam`, `ui`, `infra`, `docs`, `pdm`, `skills`.
  - Summary in the imperative, lowercase, no period, at most 72 characters. Example: `fix(ui): keep white text on primary button hover`.
  - Add a body when the why isn't obvious: what changed and why, wrapped at 72 characters.
- **No watermark.** Commit messages and PR descriptions have no `Co-Authored-By: Claude …` trailer, no "Generated with Claude Code" line, and no emoji signature or other AI attribution.
- One logical change per commit. Run typecheck and lint before committing.
- Never commit secrets: `.env*` (except `.env.example`), `*.pem`, `*.p12`, `emulator_credentials`.
- `main` is the default branch. Commit and push only when asked.
