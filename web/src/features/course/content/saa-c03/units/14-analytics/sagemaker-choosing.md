**Amazon SageMaker AI** is the managed service for building, training and deploying your own machine learning models. It was called Amazon SageMaker until December 2024; the name **Amazon SageMaker** now means a wider platform for data, analytics and AI that includes SageMaker AI, Unified Studio and a lakehouse. API names, CLI commands and console URLs still say `sagemaker`.

## The ML workflow in SageMaker AI

| Step | Feature | What it does |
|---|---|---|
| Label data | **Ground Truth** | Human labelling of images, text and video, with workers you choose |
| Prepare features | **Feature Store** | Stores features once for training and for live predictions |
| Build | **Studio** (JupyterLab and other IDEs), notebooks | A development environment on managed instances |
| Build without code | **Canvas** | Point-and-click models for business analysts |
| Start from a model | **JumpStart** | Pre-trained and foundation models to deploy or fine-tune |
| Train | **Training jobs** | Managed instances that start, train and stop; **managed Spot training** cuts cost, with checkpoints to resume |
| Check | **Clarify** | Bias in data and models, and explanations of predictions |
| Deploy | **Endpoints**, batch transform | Predictions (see below) |
| Watch | **Model Monitor** | Alerts when live data or quality drifts from training |
| Automate | **Pipelines**, Model Registry | Repeatable ML workflows (MLOps) and versioned models |

## Choosing an inference option

| Option | Choose it when |
|---|---|
| **Real-time endpoint** | Steady traffic that needs low-latency answers; instances run all the time, with auto scaling |
| **Serverless inference** | Traffic with idle periods between bursts that can accept a cold start; no instances to manage |
| **Asynchronous inference** | Large payloads (up to 1 GB) or long processing (up to an hour); requests are queued, and it can scale to zero |
| **Batch transform** | Predictions for a whole dataset in S3 at once, with no endpoint left running |

**Trap:** "Predictions for 10 million records once a night" is **batch transform**, not a real-time endpoint that runs all day. "Requests with 500 MB video files that take 20 minutes to process" is **asynchronous** inference.

**Trap:** "Business analysts without ML skills want to build a forecast model" is SageMaker **Canvas**. "A ready-made API for a common task" (sentiment, OCR, translation) is an AI service from the previous lesson, with no model to train at all.

## Which kind of service?

| Situation | Choose |
|---|---|
| A common task that an AI service already does | Comprehend, Translate, Transcribe, Polly, Lex, Rekognition, Textract |
| Your own data and your own model | SageMaker AI |
| Generative AI with foundation models through an API | Amazon Bedrock (beyond this exam's service list) |

## The whole unit in one table

| Requirement | Choose |
|---|---|
| SQL on files in S3, serverless, pay per query | Athena (Parquet, compression, partitions) |
| Discover schemas and keep a central catalogue | Glue crawlers and Data Catalog |
| Serverless Spark ETL | Glue jobs |
| Column-, row- and cell-level permissions on the lake | Lake Formation |
| Existing Hadoop or Spark jobs, full control | EMR (transient clusters, Spot task nodes) |
| Spark jobs without managing clusters | EMR Serverless or Glue |
| Data warehouse, complex SQL, BI at scale | Redshift (Serverless for spiky use) |
| Query S3 data from Redshift | Redshift Spectrum |
| Full-text search, log analytics | OpenSearch Service |
| Managed Kafka, no code changes | Amazon MSK |
| Live video from many devices | Kinesis Video Streams |
| Third-party datasets | Data Exchange |
| Scheduled data movement for a new design | Glue, Step Functions or MWAA (Data Pipeline is closed to new customers) |
| Business dashboards | AWS Quick (Quick Sight) |
| Train and host your own ML models | SageMaker AI |
| Pre-built AI for text, speech, images, documents | The AI services |

Next: the unit's quiz.
