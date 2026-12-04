Most questions have the same three parts: a **situation**, the **requirements**, and a **qualifier** that says which of the working answers is best.

> A company runs a reporting job every night on an EC2 instance that is idle the rest of the day. *(situation)* The job must keep running at the same time each night, and a failed run must be retried. *(requirements)* Which solution meets these requirements **MOST cost-effectively**? *(qualifier)*

## Read the requirements first

Each requirement rules answers out. Before reading the options, note what's required:

- **Hard limits**: "must not lose any data", "within 5 minutes", "without changing the application code", "in two Regions".
- **What's already decided**: "the company uses Kafka", "the data is in an on-premises NFS share". An answer that ignores it is wrong.
- **What's allowed**: "a few minutes of delay is acceptable" opens the door to cheaper, batched answers.

## Then the qualifier

Several answers often *work*. The qualifier picks the one the question wants:

| Qualifier | Usually means |
|---|---|
| LEAST operational overhead | A managed or serverless service over anything you run yourself (no servers to patch, no scripts to keep running) |
| MOST cost-effective, lowest cost | The cheapest option that still meets **every** requirement. A cheaper answer that misses one is wrong |
| MOST secure | Least privilege, temporary credentials (roles) over long-term keys, private over public, encrypted |
| Highly available | More than one Availability Zone, nothing that fails alone |
| Fault tolerant | Keeps working through a failure with no interruption: more than a fast recovery |
| Loosely coupled, independently | Something in the middle (a queue, a topic, an event bus) |

## Rule out, then choose

1. Strike each answer that breaks a requirement. That's usually two.
2. Strike each answer that names a feature that doesn't exist or doesn't do what it says (a queue that "delivers to a database", a service in the wrong place).
3. Between what's left, the qualifier decides.

In the example: keeping the instance running all day costs the most; a schedule that starts a job only at night is cheaper; a managed scheduler calling a function, with retries, has nothing idle at all. If the job runs longer than a function may (15 minutes), the answer changes, which is why the details in the situation matter.

## Traps to watch for

- **It works, but…**: a custom script on an instance does the job, but a managed feature does it with less to run.
- **Half an answer**: it meets the performance requirement and ignores the cost one.
- **Old facts**: limits change. SQS messages can be up to 1 MiB today; older material says 256 KB. This course dates every fact it checks.
- **Familiar words in the wrong place**: "Multi-AZ" is about availability, "read replica" about read scaling. They aren't interchangeable.

## Time

About 2 minutes a question. If one takes longer, pick your best answer, flag it, and come back at the end. A flagged question with an answer still scores; a blank one never does.
