DynamoDB bills for two things: the **reads and writes** a table serves and the **data** it stores. How you pay for reads and writes is the **capacity mode**, and choosing it is a frequent task 4.3 question.

## Units

| Unit | Covers |
|---|---|
| 1 read capacity unit (**RCU**) | 1 strongly consistent read per second of an item up to **4 KB**, or 2 eventually consistent reads |
| 1 write capacity unit (**WCU**) | 1 write per second of an item up to **1 KB** |
| Transactional read or write | Twice the units of a normal one |

Sizes round **up** to the next 4 KB (reads) or 1 KB (writes). In on-demand mode the same sizes count as **read request units** and **write request units**.

Worked example: 100 reads per second of 6 KB items. Each read needs 2 units (6 KB rounds up to 8 KB). Strongly consistent: **200 RCU**. Eventually consistent: **100 RCU**. Writing 50 items per second of 2.5 KB: 3 WCU each, **150 WCU**.

## On-demand and provisioned

| | On-demand | Provisioned |
|---|---|---|
| You set | Nothing (an optional maximum) | RCU and WCU, with optional auto scaling |
| You pay | Per request | Per capacity-hour, used or not |
| Fits | New, spiky or unpredictable traffic; tables idle most of the time | Steady, predictable traffic with high use of what you provision |
| A sudden spike | Instantly serves up to **double the previous peak**; more than that within 30 minutes can be throttled (pre-warm with **warm throughput**) | Throttled until auto scaling catches up, which takes minutes |

- **On-demand is now the default** and AWS's recommended mode for most tables. In **November 2024** AWS cut on-demand prices by **50%**, so older material that calls on-demand "much more expensive" is out of date. Provisioned still wins for steady, well-used capacity.
- **Auto scaling** adjusts provisioned capacity to keep use near a target (70% is the usual choice). It reacts in minutes, so a sudden spike can still be throttled.
- You can switch a table from provisioned to on-demand up to **4 times in 24 hours** (older material says once a day), and from on-demand to provisioned at any time.
- A table's default quota is **40,000** read and **40,000** write units per second, and it can be raised. An on-demand table can also have a **maximum throughput** that caps its cost.

**Trap:** "traffic is unpredictable and the team doesn't want to manage capacity" is on-demand. "Traffic is steady and known, minimize cost" is provisioned, often with reserved capacity. Auto scaling doesn't make provisioned the right answer for sudden spikes.

## Paying less

| Option | What it does |
|---|---|
| **Reserved capacity** | 1- or 3-year commitment for provisioned capacity on Standard tables in one Region |
| **Database Savings Plans** | A 1-year dollar-per-hour commitment that also covers on-demand throughput, across database services and Regions |
| **Standard-IA table class** | Storage at about 40% of the Standard price, reads and writes cost more. Pays off when storage is the main cost; same performance |
| **TTL** | Deletes expired items for free, so you don't store or write to remove them |
| **Eventually consistent reads** | Half the cost of strongly consistent reads |
| **Smaller items, fewer projected attributes** | Fewer units per read and write, less index storage |
| **DAX or a cache** | Repeated reads served from memory instead of the table |

A table can change its class at most twice in 30 days. The free tier includes 25 RCU, 25 WCU and 25 GB of Standard storage per Region.

**Trap:** Standard-IA is for tables that are rarely read but large: old orders, logs, past game data. For a busy table it costs more.

## Global tables cost

Each replica Region stores its own copy and pays for **replicated writes** in every Region. In November 2024 AWS cut replicated write prices by 67% for on-demand and 33% for provisioned. Cross-Region replication also adds data transfer.

```tryit
{
  "title": "On-demand or provisioned, priced",
  "href": "/designer",
  "steps": [
    "Press **Create design**. Name it `course-capacity`, keep **Start from** at **Empty design**, and press **Create design**.",
    "Press **Add component** and choose **DynamoDB table**. Leave **Capacity** at **On-demand**.",
    "Open the **Cost** tab. Under **Monthly charges** the table has only **Storage**, near zero for an empty table. **Read request units** and **Write request units** appear under **Paid per use**, priced per unit.",
    "Back on **Design**, set **Capacity** to **Provisioned** with `200` **Read capacity units** and `150` **Write capacity units**, the numbers from the worked example.",
    "Open **Cost** again: **Monthly charges** now has **200 read capacity units** and **150 write capacity units**, billed every hour whether they are used or not. Work out how many requests a month on-demand would serve for the same amount."
  ],
  "note": "Prices come from AWS's public price list. The emulator never throttles a table, so the behaviour behind the numbers (bursts, auto scaling) is only on AWS."
}
```
