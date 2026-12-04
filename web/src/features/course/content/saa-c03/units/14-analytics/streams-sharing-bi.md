Data has to arrive, move between systems, sometimes come from outside the company, and finally reach people as dashboards. This lesson covers the services for each step: **Amazon MSK**, **Kinesis Video Streams**, **AWS Data Pipeline** (and what replaced it), **AWS Data Exchange** and **AWS Quick**.

## Amazon MSK

**Amazon MSK** (Managed Streaming for Apache Kafka) runs open-source Apache Kafka for you. Existing Kafka producers, consumers and tools work without code changes.

| Option | What you manage |
|---|---|
| **MSK Provisioned**, Standard brokers | Brokers per Availability Zone, their size and storage |
| **MSK Provisioned**, Express brokers | Brokers, with storage managed for you and faster scaling |
| **MSK Serverless** | Nothing about brokers: capacity follows the traffic |

**MSK Connect** runs Kafka Connect connectors (for example to S3 or OpenSearch), and **MSK Replicator** copies topics between clusters in the same or another Region.

**Trap:** "The company already runs Kafka and wants a managed service without rewriting producers and consumers" is MSK. Kinesis Data Streams (unit 9) does a similar job with its own API, so moving to it means changing code.

## Amazon Kinesis Video Streams

**Kinesis Video Streams** ingests live video (and other time-ordered data such as audio, thermal or radar) from millions of devices: phones, security cameras, car cameras, drones.

- It stores the media durably for a retention period you set, encrypted and indexed by time.
- Applications read it frame by frame in real time, or later in batches; viewers play it back live or recorded through HLS or DASH.
- **WebRTC** support gives two-way, low-latency media between devices and browsers.
- Frames can go to Rekognition or SageMaker AI models for analysis.

**Trap:** "Stream video from thousands of cameras to AWS for playback and analysis" is Kinesis Video Streams, not Kinesis Data Streams, which carries data records, not live media with playback.

## AWS Data Pipeline, and what replaced it

**AWS Data Pipeline** scheduled data movement and processing (for example, copy logs to S3 every day, then run a weekly EMR job). It's **no longer available to new customers** since July 25, 2024, and it's in maintenance mode: existing users keep it, with no new features. The exam guide still lists Data Pipeline, and older material answers "move data between DynamoDB, RDS and S3 on a schedule" with it. Today, AWS points to:

| Old use of Data Pipeline | Use now |
|---|---|
| Spark ETL, copying between data stores | AWS Glue jobs and workflows |
| Orchestrating several AWS services, with retries | AWS Step Functions (unit 9) |
| Python-defined workflows (Apache Airflow) | Amazon Managed Workflows for Apache Airflow (MWAA) |

## AWS Data Exchange

**AWS Data Exchange** shares data between organizations. Receivers subscribe to third-party data products in AWS Marketplace (financial, weather, health, geospatial and more), or accept **data grants** that another company sends them directly. A data set can be **files** exported to S3, an **API**, a **Redshift** data share queried in place, direct access to a provider's **S3** data, or Lake Formation permissions (in preview). Providers set their own terms and prices, and subscriptions are billed through the receiver's AWS account. Senders don't build any delivery or entitlement system.

**Trap:** "Use a provider's market data in Redshift, kept up to date, without building a feed" is Data Exchange with a Redshift data share.

## AWS Quick

**AWS Quick** began as **Amazon QuickSight**, the serverless BI service. In October 2025 it became **Amazon Quick Suite**, then Amazon Quick, and it's now called **AWS Quick**. The BI part continues as **Quick Sight**, and the old QuickSight APIs keep working.

Quick today is an AI workspace with several parts:

| Part | What it does |
|---|---|
| **Quick Sight** | Dashboards and BI: connects to Athena, Redshift, RDS, S3, OpenSearch and more; embeds dashboards in applications |
| **Quick Flows** and **Quick Automate** | Automate routine tasks and larger business processes |
| **Quick Index** | Connects company documents and data so AI answers use them |
| **Quick Research** | In-depth research reports, with citations |

For the exam, the BI facts still matter:

- **SPICE** is Quick Sight's in-memory engine. Importing a dataset into SPICE makes dashboards fast and avoids paying the source (for example Athena) on every view; you refresh it on a schedule.
- Access is per user, with **row-level security** so each viewer sees only their rows.
- Dashboards can be **embedded** in web applications, also for users who aren't AWS users.

**Trap:** "Interactive dashboards for business users over data in S3 and Redshift, serverless, pay per user" is Quick Sight. OpenSearch Dashboards is for exploring logs and search data, not company BI.
