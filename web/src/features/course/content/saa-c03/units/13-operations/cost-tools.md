Cost questions come in two kinds. Domain 4 asks for the cheapest design; this lesson covers the other kind: how to **see**, **attribute**, **limit** and **report** what an organization spends. Each need has its own tool, and the exam likes to offer the wrong one.

## Who pays: consolidated billing

In **AWS Organizations**, the **management account** pays for every **member account**: **consolidated billing**, at no extra cost.

- One bill for all accounts, with a cost report per account.
- Usage is **combined** for volume pricing tiers (S3 storage, data transfer), so the organization reaches cheaper tiers sooner.
- **Reserved Instance and Savings Plans discounts are shared** across accounts by default. The management account can turn sharing off for chosen accounts.

## Who spent it: cost allocation tags

A **cost allocation tag** turns a resource tag into a column in billing data, so costs can be split by `Project`, `CostCenter` or `Environment`.

- Two kinds: **AWS-generated** tags (prefix `aws:`, such as `aws:createdBy`) and **user-defined** tags.
- Tags must be **activated** in the Billing console, by the **management account** in an organization. They appear in billing data up to 24 hours after activation.
- Costs before activation can be **backfilled** for up to 12 months. Older material says tags only count from the day they are activated.
- Enforce tagging with **tag policies** (Organizations), SCPs that refuse untagged creates, or Config rules (`required-tags`).

**Trap:** tagging the resources isn't enough: "costs per project don't appear in Cost Explorer" means the tag hasn't been **activated** as a cost allocation tag.

## Seeing and forecasting: Cost Explorer

**Cost Explorer** charts costs and usage, grouped and filtered by service, account, Region, usage type or tag.

- The last **13 months** of data by default, and a forecast for the next **18 months** (older material says 12).
- Data refreshes at least every 24 hours. The console is free; each API request costs $0.01.
- It recommends **Savings Plans** and **Reserved Instances** purchases and shows their utilization and coverage, plus rightsizing recommendations for EC2.

**Cost Anomaly Detection** uses machine learning on the same data to find unusual spend and alert by email or SNS, checking about three times a day.

## Limiting and alerting: Budgets

**AWS Budgets** sets a threshold and alerts when **actual** or **forecasted** spend crosses it.

- Budget types: **cost**, **usage**, and Savings Plans or RI **utilization** and **coverage**.
- Alerts go to email or an **SNS** topic (and from there to chat or Lambda). Data updates up to three times a day.
- **Budget actions** respond automatically or after approval: attach an IAM policy or an SCP that denies new resources, or stop chosen EC2 or RDS instances.

**Trap:** "notify the team when this month's spend is forecast to exceed $5,000" is a **budget with a forecasted alert**, not a CloudWatch billing alarm on actual charges and not Cost Explorer, which doesn't alert.

## Detailed data: Cost and Usage Report and Data Exports

The **Cost and Usage Report (CUR)** is the most detailed billing data: one line per resource per hour (or day), with tags, prices and discounts, delivered to **S3**. Query it with **Athena** or chart it in QuickSight.

- AWS now calls the original report **legacy CUR**. The recommended way is **Data Exports**, which delivers **CUR 2.0** (a fixed schema, with columns you choose by SQL) and other exports such as **FOCUS** (an open billing format) and cost optimization recommendations.
- Older material describes only CUR. On the exam, "the most granular cost data, queried with Athena" is the answer either way.

## Which tool?

| Need | Tool |
|---|---|
| See which service grew last month | Cost Explorer |
| Forecast next quarter's spend | Cost Explorer (or a forecast budget alert) |
| Alert or act when spend passes a limit | Budgets |
| Find a sudden, unexpected spike | Cost Anomaly Detection |
| Split costs by project | Cost allocation tags, activated |
| Hourly, per-resource data for a custom analysis | CUR 2.0 through Data Exports, with Athena |
| One bill, shared discounts across accounts | Consolidated billing in Organizations |
| Rightsize instances, functions and volumes | Compute Optimizer |

```tryit
{
  "title": "Resources by tag, priced",
  "href": "/resources",
  "steps": [
    {
      "text": "Create three tagged resources with the AWS CLI, set up as in unit 0:",
      "code": "aws sqs create-queue --queue-name course-ops-queue --tags CostCenter=course-ops\naws dynamodb create-table --table-name course-ops-table \\\n  --attribute-definitions AttributeName=id,AttributeType=S \\\n  --key-schema AttributeName=id,KeyType=HASH --billing-mode PAY_PER_REQUEST \\\n  --tags Key=CostCenter,Value=course-ops\naws secretsmanager create-secret --name course-ops-secret --secret-string demo \\\n  --tags Key=CostCenter,Value=course-ops"
    },
    "On **Resources by tag**, choose **Tag key** `CostCenter` and **Tag value** `course-ops`. The **Resources** tab lists the queue, the table and the secret (the table may take a few seconds to appear).",
    "Open the **Cost** tab. Under **Monthly charges**, the secret costs a fixed amount and the table pays only for its storage. The queue's requests and the table's request units appear under **Paid per use**: nothing until they are used."
  ],
  "note": "Prices come from AWS's public price list; Savings Plans and other discounts aren't applied. On AWS, CostCenter would also have to be activated as a cost allocation tag before Cost Explorer could group by it."
}
```
