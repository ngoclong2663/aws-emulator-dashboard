# Epic 12: Console Home and navigation

| | |
|---|---|
| **Status** | M1 and M2 built (2026-12-01) |
| **Goal** | A developer who knows the AWS console finds their way in this one: a home page, pinned services, and one side navigation per service |
| **Depends on** | Every service's list endpoint. No new API |

## Scope
**In scope (M1)**
- **Console Home** (`/`): recently visited services, get started, the emulator's state, a count of each kind of resource, how to connect code.
- **Favorites bar** under the top navigation: pinned services, in the order the user gives them.
- **Services menu** (grid button) and **All services** (`/services`): by category, with a star that pins.
- **Search** (Option+S, or Alt+S): services and pages, also by other names ("redis" finds ElastiCache).
- **Side navigation of one service at a time**, in place of one list of everything. Its button moved to the bar with the breadcrumbs.
- A light top navigation, like the AWS console's since 2026.

**In scope (M2): the AWS console's 2026 look, on every page**
- Black buttons with 4px corners, square containers on a grey ground, black links on a thin line.
- Cloudscape doesn't publish these values yet, so they were matched by eye to a screenshot. They are all in `globals.css`, `ConsoleButton` and `ConsoleContainer`: replace them there once they are published.
- Blue stays for what is selected, focused or informative. Every text has a contrast of 4.5:1 or more, in both themes.

**Out of scope**
- Moving, resizing and adding widgets. Searching resources by name.

## Design decisions
| Decision | Why |
|---|---|
| `web/src/lib/services.ts` describes every service once | The side navigation, favorites, menu, search and home page can't disagree |
| Each service has its own `layout.tsx` that names it (`ServiceFrame`) | The right side navigation is in the prerendered HTML. Reading the URL would show it only after loading |
| Pins and visits are in `localStorage` (Zustand `persist`), not on the server | Nothing to add to the API, and they survive an emulator restart. Unknown or broken content falls back, and other tabs follow |
| Every service is pinned at first | The old side navigation showed them all: nothing gets harder to reach |
| Counts use the lists' own query keys | Opening a list right after the home page asks nothing again |
| Terminated instances aren't counted | The emulator keeps them until it stops |
| Service tiles are our own glyphs on one colour per category | No AWS icons |

## Adding a service
1. Add it to `SERVICE_IDS` and `SERVICES` in `web/src/lib/services.ts`.
2. Add `web/src/app/(console)/<service>/layout.tsx` with `<ServiceFrame service="<id>">`.
3. Add its counts to `web/src/features/home/hooks/use-resource-counts.ts`.
