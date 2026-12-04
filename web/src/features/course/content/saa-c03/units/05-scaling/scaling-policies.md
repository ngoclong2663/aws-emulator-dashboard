A **scaling policy** tells an Auto Scaling group when to change its desired capacity. Which one fits depends on what drives the load, and whether it can be predicted.

## The policies

| Policy | How it works | Fits |
|---|---|---|
| **Target tracking** | Keep a metric at a target, like a thermostat: "average CPU at 50%". The group creates and manages the CloudWatch alarms itself | Most workloads. AWS's recommendation |
| **Step scaling** | Your CloudWatch alarm, with steps: +1 instance above 60% CPU, +3 above 80% | Larger reactions to larger breaches |
| **Simple scaling** | Your alarm, one adjustment, then a **cooldown** (300 s by default) before anything else | Older setups; step or target tracking is better |
| **Scheduled** | Set min, max or desired at a time, once or on a cron schedule | Known patterns: business hours, a weekly report, a planned event |
| **Predictive** | Learns daily and weekly patterns from history and launches capacity **before** the forecast load | Regular cycles where boot time makes reacting too slow |

## Target tracking

Choose a metric that rises and falls with load, and in proportion to the number of instances:

- `ASGAverageCPUUtilization`, average CPU across the group.
- `ALBRequestCountPerTarget`, requests per instance behind an ALB: good for web tiers whose CPU isn't the bottleneck.
- `ASGAverageNetworkIn` or `ASGAverageNetworkOut`.
- A custom metric, such as **queue backlog per instance**: SQS messages visible ÷ running instances, with the target being how many messages one instance can process within the acceptable delay. That's the right way to scale workers on a queue (unit 9); the raw queue length isn't, because it doesn't fall as instances are added.

With several target tracking policies, the group scales out when **any** of them asks, and in only when **all** agree.

## Scheduled and predictive

**Scheduled actions** change capacity at a given time: "every weekday at 08:00, minimum 10; at 19:00, minimum 2". Use them when the timing is known in advance, and keep a target tracking policy for surprises.

**Predictive scaling** needs at least 24 hours of history (it uses up to 14 days), forecasts the next 48 hours hour by hour, and starts in **forecast only** mode so you can compare it with real load before turning on scaling. It only adds capacity ahead of time; it never scales in, so pair it with target tracking.

**Trap:** "traffic rises sharply every morning at 9, and instances take 10 minutes to be ready, so users see slow responses for the first minutes" is solved by scheduled or predictive scaling (or a warm pool), not by a lower CPU target that reacts after the rise.

## Warm-up and cooldown

A new instance needs time before its metrics mean anything. The **default instance warmup** (a group setting, not set unless you set it, and AWS recommends you do) tells the group how long to leave new instances out of the averages, so it doesn't keep adding instances while the first ones are still booting.

The **cooldown** (300 s by default) applies only to simple scaling: no further simple-scaling action until it ends.

## Scaling beyond EC2

| Service | Scales |
|---|---|
| **EC2 Auto Scaling** | EC2 instances in Auto Scaling groups: everything in this unit so far |
| **Application Auto Scaling** | Other services' capacity, with target tracking, step and scheduled policies: ECS service tasks, DynamoDB read and write capacity, Aurora replicas, Lambda provisioned concurrency, Spot Fleet, EMR, SageMaker AI endpoints, ElastiCache and more |
| **AWS Auto Scaling** | A single place to create **scaling plans** across several of those resources at once (EC2 groups, ECS services, DynamoDB tables, Aurora replicas, Spot Fleet), with a strategy such as "optimise for availability" or "for cost", plus predictive scaling for EC2 |

AWS Auto Scaling is how the exam phrases "set up scaling for all the resources of an application together". AWS now recommends configuring predictive scaling directly on each resource (EC2 Auto Scaling has it built in), so scaling plans matter less than they did. Older material presents them as the main way to get predictive scaling.

**Trap:** EC2 Auto Scaling doesn't scale a DynamoDB table or an ECS service; Application Auto Scaling does, behind those services' own auto scaling settings.

## Scaling the database too

Scaling the web tier moves the bottleneck down a layer. Read replicas and caching (unit 6), DynamoDB capacity modes (unit 7) and queues in front of slow writes (unit 9) are the other half of "the application must scale".
