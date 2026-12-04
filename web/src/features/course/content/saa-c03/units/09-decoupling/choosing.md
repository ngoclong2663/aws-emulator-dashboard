The whole unit in one table. Read the requirement, find the row.

| Requirement | Choose |
|---|---|
| Buffer work, each message processed once, consumers scale independently | SQS standard |
| Same, plus order per key and no duplicates | SQS FIFO, `MessageGroupId` = the key |
| Keep messages that keep failing | A dead-letter queue (SQS, SNS subscription, EventBridge target) |
| Know what happened to a Lambda function's asynchronous calls | **Destinations**: on success and on failure, to SQS, SNS, EventBridge or another function, with the event and the result. A dead-letter queue keeps only failed events |
| One message, many independent consumers | SNS → SQS fan-out, or EventBridge with a rule per consumer |
| Route by content, AWS service events, SaaS events | EventBridge |
| Run on a schedule, no server | EventBridge Scheduler |
| High-volume stream, several readers, ordered per key, replay | Kinesis Data Streams (enhanced fan-out for several low-latency readers) |
| Same, but the application already uses Kafka | Amazon MSK |
| Move data from a queue or stream to a target, with no code | EventBridge Pipes |
| Land streaming data in S3 / Redshift / OpenSearch with the least work | Amazon Data Firehose |
| Move an app that uses JMS or AMQP without code changes | Amazon MQ |
| SaaS data into S3 or Redshift, no code | Amazon AppFlow |

Next: the unit's quiz. Each question is a requirement from this table in disguise. Then the labs: a queue worker, an SNS fan-out to three teams, and a Kinesis clickstream.
