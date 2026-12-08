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

```tryit
{
  "title": "A group that scales on its queue's backlog per instance",
  "href": "/ec2/auto-scaling-groups",
  "steps": [
    "Start from the group `course-web` of the previous lesson's Try it (its first two steps are enough). On its page, delete the hook `course-launch` under **Lifecycle hooks**, so that new instances go straight into service. Then choose **Edit** and set minimum `1`, desired `1`, maximum `4`.",
    {
      "text": "Make the work queue, and turn on the group's metrics so CloudWatch knows how many instances are in service:",
      "code": "QURL=$(aws sqs create-queue --queue-name course-jobs --query QueueUrl --output text)\naws autoscaling enable-metrics-collection --auto-scaling-group-name course-web --granularity 1Minute"
    },
    "Under **What will scale it**, choose **Create policy**: **Step scaling**, name `course-backlog-out`, **Add or remove instances**, one step from `0` to blank with adjustment `1`. It says no alarm runs it yet.",
    {
      "text": "Make the alarm: messages visible ÷ instances in service, above 5 per instance:",
      "code": "POLICY=$(aws autoscaling describe-policies --auto-scaling-group-name course-web --policy-names course-backlog-out --query 'ScalingPolicies[0].PolicyARN' --output text)\naws cloudwatch put-metric-alarm --alarm-name course-backlog-per-instance \\\n  --evaluation-periods 1 --threshold 5 --comparison-operator GreaterThanThreshold --alarm-actions \"$POLICY\" \\\n  --metrics '[{\"Id\":\"m1\",\"MetricStat\":{\"Metric\":{\"Namespace\":\"AWS/SQS\",\"MetricName\":\"ApproximateNumberOfMessagesVisible\",\"Dimensions\":[{\"Name\":\"QueueName\",\"Value\":\"course-jobs\"}]},\"Period\":60,\"Stat\":\"Sum\"},\"ReturnData\":false},{\"Id\":\"m2\",\"MetricStat\":{\"Metric\":{\"Namespace\":\"AWS/AutoScaling\",\"MetricName\":\"GroupInServiceInstances\",\"Dimensions\":[{\"Name\":\"AutoScalingGroupName\",\"Value\":\"course-web\"}]},\"Period\":60,\"Stat\":\"Average\"},\"ReturnData\":false},{\"Id\":\"e1\",\"Expression\":\"m1/m2\",\"Label\":\"Backlog per instance\",\"ReturnData\":true}]'"
    },
    {
      "text": "Queue 20 jobs, 20 per instance with one instance:",
      "code": "for i in $(seq 1 20); do aws sqs send-message --queue-url $QURL --message-body job-$i > /dev/null; done"
    },
    "Watch the group's page. Within about two minutes the alarm in **What will scale it** is **In alarm**, desired goes from 1 to 2, and **Activity** says alarm `course-backlog-per-instance` ran `course-backlog-out`.",
    "Read the policy's notes: the alarm is still in alarm (20 ÷ 2 = 10 per instance), and AWS would run the policy again every minute until the backlog per instance is 5 or less, or the group reaches its maximum of 4. The emulator runs it once per change of state, so the group stays at 2.",
    {
      "text": "Empty the queue. The alarm goes back to OK. Scaling in would need a second policy, on an alarm for a low backlog:",
      "code": "aws sqs purge-queue --queue-url $QURL"
    }
  ],
  "note": "AWS's own example scales on backlog per instance with a target tracking policy on this same metric math. The emulator stores such a policy but makes no alarm for it, so it never scales: an alarm with metric math and a step policy does the same job here. On AWS, SQS publishes its metrics every minute and the alarm can take a few minutes."
}
```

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
