# Epic 2: DynamoDB Explorer

| | |
|---|---|
| **Status** | Planned (after Epic 1) |
| **Goal** | A developer can see DynamoDB tables and their data in the emulator, and edit items, from a browser |
| **Depends on** | Epic 1 foundation (shell, connection status, `/api/v1` layer) |

## Why DynamoDB next
In the emulator, DynamoDB stores and returns real data, and it scores well in the fidelity suite: 2,564 of 2,778 checks pass (about 92%) in release v1.0.635. A table browser is one of the most useful things to have when debugging local tests.

## Scope

**In scope**
- Tables: list, create (partition key, optional sort key, on-demand billing), delete, details (key schema, indexes, item count).
- Items: scan with pagination, query by key condition, view an item as JSON, create, edit and delete items.
- Secondary indexes (GSI/LSI): show them, and query them.

**Out of scope (for now)**
- Streams, global tables, backups and export to S3.
- PartiQL editor (to consider after the first release).

## User stories (draft)
- **DDB-1:** List tables with item count and status.
- **DDB-2:** Create a table from a form (name, keys and their types, billing mode).
- **DDB-3:** Delete a table after typing its name to confirm.
- **DDB-4:** Table details: key schema, attributes, GSIs and LSIs.
- **DDB-5:** Scan items in a table with columns built from the item attributes, and "load more" with `ExclusiveStartKey`.
- **DDB-6:** Query items by partition key (and an optional sort key condition) on the table or an index.
- **DDB-7:** Create or edit an item in a JSON editor, using the plain JSON form, converted to and from DynamoDB's attribute value format.
- **DDB-8:** Delete one or several items.

## API contract (draft)

| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/dynamodb/tables` | `ListTables` + `DescribeTable`, `CreateTable` |
| GET / DELETE | `/dynamodb/tables/:table` | `DescribeTable`, `DeleteTable` |
| POST | `/dynamodb/tables/:table/scan` | `Scan` |
| POST | `/dynamodb/tables/:table/query` | `Query` |
| PUT / DELETE | `/dynamodb/tables/:table/items` | `PutItem`, `DeleteItem` / `BatchWriteItem` |

## To do before starting
- Write `docs/aws-emulator/dynamodb.md` (what the emulator supports, known gaps from the `issues/` folder, fidelity score).
