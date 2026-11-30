# Epic 2: DynamoDB Explorer

| | |
|---|---|
| **Status** | M1–M2 built (2026-11-30), in both APIs and the console |
| **Goal** | A developer can see DynamoDB tables and their data in the emulator, and edit items, from a browser |
| **Depends on** | Epic 1 foundation (shell, connection status, `/api/v1` layer) |

## Why DynamoDB next
In the emulator, DynamoDB stores and returns real data, and it scores well in the fidelity suite: 2,564 of 2,778 checks pass (about 92%) in release v1.0.635. A table browser is one of the most useful things to have when debugging local tests.

## Scope

**In scope**
- Tables: list, create (partition key, optional sort key, on-demand billing), delete, details (key schema, indexes, item count).
- Items: scan with pagination, query by key condition, view an item as JSON, create, edit and delete items.
- Secondary indexes (GSI/LSI): show them and query them; create and delete GSIs.
- Settings: TTL, streams (on/off and view type), deletion protection.
- PartiQL editor.

**Out of scope (for now)**
- Reading stream records, global tables, backups and export to S3.
- GSIs on the Create table form: add them on the table's page.

## User stories
- **DDB-1:** List tables with item count and status.
- **DDB-2:** Create a table from a form (name, keys and their types, billing mode).
- **DDB-3:** Delete a table after typing its name to confirm.
- **DDB-4:** Table details: key schema, attributes, GSIs and LSIs.
- **DDB-5:** Scan items in a table with columns built from the item attributes, and "load more" with `ExclusiveStartKey`.
- **DDB-6:** Query items by partition key (and an optional sort key condition) on the table or an index.
- **DDB-7:** Create or edit an item in a JSON editor, using the plain JSON form, converted to and from DynamoDB's attribute value format.
- **DDB-8:** Delete one or several items.
- **DDB-9:** Create a global secondary index (keys, projection) and delete one, watching its status.
- **DDB-10:** Turn TTL, the stream and deletion protection on and off. The TTL dialog warns that expired items really go.
- **DDB-11:** Run PartiQL statements, with results as a table and Load more.

## API contract (Next.js and Rust, at parity)

| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/dynamodb/tables` | `ListTables` + `DescribeTable`, `CreateTable` |
| GET / DELETE | `/dynamodb/tables/:table` | `DescribeTable`, `DeleteTable` |
| POST | `/dynamodb/tables/:table/count` | `Scan` (`Select: COUNT`), the live item count |
| POST | `/dynamodb/tables/:table/scan` | `Scan` |
| POST | `/dynamodb/tables/:table/query` | `Query` |
| PUT / DELETE | `/dynamodb/tables/:table/items` | `PutItem`, `DeleteItem` / `BatchWriteItem` |
| POST / DELETE | `/dynamodb/tables/:table/indexes[?name=]` | `UpdateTable` (create or delete a GSI) |
| GET / PUT | `/dynamodb/tables/:table/ttl` | `DescribeTimeToLive`, `UpdateTimeToLive` (body `{ enabled, attribute }`) |
| PUT | `/dynamodb/tables/:table/stream` | `UpdateTable` (body `{ viewType }`, null = off) |
| PUT | `/dynamodb/tables/:table/protection` | `UpdateTable` (body `{ enabled }`) |
| POST | `/dynamodb/partiql` | `ExecuteStatement` (body `{ statement, limit, nextToken }`) |

New error codes (409): `INDEX_ALREADY_EXISTS`, `ITEM_ALREADY_EXISTS`, `TTL_CHANGED_RECENTLY`, `DELETION_PROTECTED`.

## Emulator facts this epic relies on
Measured on 1.0.635. Details are in [docs/aws-emulator/dynamodb.md](../../docs/aws-emulator/dynamodb.md).

| Fact | Design impact |
|---|---|
| `DescribeTable` `ItemCount` / `TableSizeBytes` are always 0 | "Get live item count" button: a Scan with `Select: COUNT` (`POST /tables/:table/count`) |
| A new table is `CREATING` for about 3 s; `UpdateTable` leaves it `UPDATING` for a few seconds | Status indicator; the list and details poll every 2 s until `ACTIVE`; Delete is blocked until `ACTIVE`. Items stay usable while `UPDATING` |
| A new index is `CREATING` after its table is `ACTIVE` again; one index change at a time | Polling goes on until every index is `ACTIVE`; index buttons are disabled meanwhile |
| Expired items are deleted within seconds | The TTL dialog warns before turning it on |
| TTL can't change twice in a row | `TTL_CHANGED_RECENTLY`, explained in the dialog |
| Reserved keywords (`status`, `total`, `name`…) are enforced in expressions | The server always uses `#name` / `:value` placeholders |
| Item size limit is 400 KB; no per-table item limit seen | `ITEM_TOO_LARGE` error mapping; no capacity meter (unlike S3) |
| BatchWriteItem takes up to 25 items | Deletes go in batches of 25, retrying unprocessed keys |

## Built (M1)
- **Tables list** (`/dynamodb`): status, keys, index count and capacity mode. Select a table, then Delete (type `confirm`) or Create table (partition key, optional sort key, on-demand).
- **Table page** (`/dynamodb/:table`): general information (keys, status, ARN copy, stream, deletion protection, live item count), indexes, and a **Scan or query items** panel (table or index, partition value, sort condition with =, <, <=, >, >=, between or begins_with, descending).
- **Items**: columns built from the attributes (keys first), Load more with `LastEvaluatedKey`, multi-select, Edit item, Delete items, Create item. The editor uses plain JSON or **DynamoDB JSON** (switch); items with sets or binary values open in DynamoDB JSON.

## Built (M2)
- **Table page:** a **Settings** panel (TTL, stream, deletion protection) and an **Indexes** panel (create and delete GSIs, with live status). If the index being browsed is deleted, the explorer returns to the table.
- **PartiQL editor** (`/partiql`; not under `/dynamodb`, where it would hide a table named `partiql`): ⌘/Ctrl + Enter runs, results as a table. Load more continues the statement that ran, not the edited text.
