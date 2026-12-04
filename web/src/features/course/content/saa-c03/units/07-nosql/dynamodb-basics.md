**DynamoDB** is a serverless key-value and document database. There is no instance to size, patch or fail over: AWS replicates every table across several Availability Zones in the Region, and it answers in single-digit milliseconds at any scale. In exchange, you design the table around the questions the application will ask, because DynamoDB has no joins and no ad hoc SQL over large tables.

## Tables, items and keys

- A **table** holds **items**. An item is a set of attributes, like a JSON object, up to **400 KB** including attribute names. Larger objects go to S3, with the S3 key stored in the item.
- Only the **primary key** is declared. Every other attribute is free-form and can differ between items.
- The primary key is either a **partition key** alone, or a partition key plus a **sort key**.
- DynamoDB hashes the partition key to decide where an item is stored. Items with the same partition key are stored together, ordered by sort key: an **item collection**.

| Key design | Example | Reads it allows |
|---|---|---|
| Partition key only | `userId` | Get one user |
| Partition + sort key | `customerId` + `orderDate` | One customer's orders, by date range, newest first |

**Trap:** a partition key with few values (`status`, `country`, today's date) sends most traffic to a few partitions: a **hot partition** that throttles while the table's total capacity is unused. Choose a key with many distinct, evenly used values, such as a user ID.

## Reading: Query or Scan

- **GetItem** reads one item by its full key.
- **Query** reads one item collection: a partition key value, optionally narrowed with a sort key condition (`=`, `<`, `between`, `begins_with`). It reads only what it returns.
- **Scan** reads the **whole table** and filters afterwards. A filter reduces what is returned, not what is read and paid for.
- A Query or Scan returns at most **1 MB** per call; the application pages through the rest.

**Trap:** "the report scans the table and is slow and expensive" is answered with a key or index that lets it **Query**, not with more capacity.

## Secondary indexes

| | Global secondary index (GSI) | Local secondary index (LSI) |
|---|---|---|
| Key | Any partition key and sort key | Same partition key, different sort key |
| When | Added or removed **at any time** | Only **when the table is created** |
| How many | 20 per table (default quota) | 5 per table |
| Consistency | **Eventually consistent** only | Strongly consistent reads possible |
| Capacity | Its own (in provisioned mode) | Shares the table's |
| Size limit | None | 10 GB per partition key value |

An index copies the attributes you **project** into it: keys only, chosen attributes, or all. More projected attributes cost more storage and writes, but avoid a second read.

**Trap:** in provisioned mode, a GSI with too little write capacity **throttles writes to the table**. Give it at least the table's write capacity.

## Consistency and transactions

- Reads are **eventually consistent** by default and usually see a write within a second. A **strongly consistent** read returns the latest write, costs twice as much, and isn't available on GSIs.
- **Transactions** (`TransactWriteItems`, `TransactGetItems`) change up to **100 items** in one or more tables all-or-nothing, at twice the cost of normal writes.
- **Conditional writes** (`attribute_not_exists(pk)`) prevent overwriting an item someone else changed.
- **PartiQL** runs SQL-like `SELECT`, `INSERT`, `UPDATE` and `DELETE` on a table. A `SELECT` without the key in its `WHERE` clause is still a Scan.

```tryit
{
  "title": "A key design, a query and PartiQL",
  "href": "/dynamodb",
  "steps": [
    "Press **Create table**. Set **Table name** to `course-orders`, **Partition key** to `customerId` and **Sort key - optional** to `orderDate`, both String. Press **Create table**.",
    "Open `course-orders`. **General information** shows **Capacity mode** On-demand.",
    {
      "text": "Under **Items returned**, press **Create item** and save these three items one at a time:",
      "code": "{\"customerId\": \"c1\", \"orderDate\": \"2026-10-02\", \"total\": 30}\n{\"customerId\": \"c1\", \"orderDate\": \"2026-11-15\", \"total\": 42}\n{\"customerId\": \"c2\", \"orderDate\": \"2026-11-20\", \"total\": 18}"
    },
    "In **Scan or query items**, choose **Query**, enter `c1` as the partition key value, choose **Begins with** and enter `2026-11`. Press **Run**: only c1's November order comes back.",
    "Set the sort key condition back to **None**, check **Sort descending** and press **Run**: c1's orders, newest first.",
    "Open the **PartiQL editor** at /partiql and run `SELECT * FROM \"course-orders\" WHERE customerId = 'c1'`."
  ],
  "note": "Keys, queries and PartiQL behave as on AWS. The emulator doesn't throttle, so hot partitions and capacity limits can't be seen here."
}
```
