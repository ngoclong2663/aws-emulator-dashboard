# EC2 Auto Scaling in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04, and scaling on 2026-12-07) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What Auto Scaling is, in one minute
An **Auto Scaling group** keeps a number of EC2 instances running for you.

- It launches them from a **launch template**: the AMI, instance type, security groups, volumes, tags and instance profile.
- It keeps the count between a **minimum** and a **maximum**, at the **desired capacity**. You change the desired capacity yourself, or a **scaling policy** changes it.
- It spreads the instances over the subnets you give it, one per Availability Zone or more.
- It **replaces unhealthy instances**: unhealthy by EC2's status checks, or by the load balancer's health checks when the health check type is `ELB`.
- It **registers its instances in target groups**, so a load balancer reaches new instances without more work.
- A **target tracking policy** keeps a metric near a value, for example average CPU at 50%. AWS makes two CloudWatch alarms for it: one to add instances, one to remove them.
- Tags marked "propagate at launch" are copied to its instances. AWS also tags each instance with `aws:autoscaling:groupName`.

```text
launch template ─→ Auto Scaling group (min 2, desired 2, max 4) ─→ instances in us-east-1a and us-east-1b
                                │                                      └─→ registered in the target group
                                └─ target tracking policy ─→ CloudWatch alarms (high, low)
```

## 2. How the API works
Query protocol with XML responses, under the service name `autoscaling`. Groups and policies are addressed by **name**. Launch templates belong to the EC2 API.

| Group | Operations |
|---|---|
| Groups | `CreateAutoScalingGroup`, `DescribeAutoScalingGroups`, `UpdateAutoScalingGroup`, `SetDesiredCapacity`, `DeleteAutoScalingGroup` |
| Instances | `DescribeAutoScalingInstances`, `SetInstanceHealth`, `TerminateInstanceInAutoScalingGroup`, `AttachInstances`, `DetachInstances` |
| Load balancers | The group's `TargetGroupARNs`; `AttachLoadBalancerTargetGroups`, `DetachLoadBalancerTargetGroups` |
| Policies | `PutScalingPolicy` (target tracking, step, simple), `DescribePolicies`, `ExecutePolicy`, `DeletePolicy` |
| Schedule | `PutScheduledUpdateGroupAction`, `DescribeScheduledActions`, `DeleteScheduledAction` |
| Lifecycle hooks | `PutLifecycleHook`, `DescribeLifecycleHooks`, `CompleteLifecycleAction`, `RecordLifecycleActionHeartbeat`, `DeleteLifecycleHook` |
| Instances in and out | `EnterStandby`, `ExitStandby`, `SuspendProcesses`, `ResumeProcesses` |
| Replacing instances | `StartInstanceRefresh`, `DescribeInstanceRefreshes`, `CancelInstanceRefresh` |
| Warm pool | `PutWarmPool`, `DescribeWarmPool`, `DeleteWarmPool` |
| History | `DescribeScalingActivities` |
| Tags | `CreateOrUpdateTags`, `DescribeTags`, `DeleteTags` |
| Launch templates (EC2) | `CreateLaunchTemplate`, `CreateLaunchTemplateVersion`, `DescribeLaunchTemplateVersions`, `DeleteLaunchTemplate` |

An instance's **lifecycle state** (`Pending`, `InService`, `Terminating`…) and **health status** (`Healthy`, `Unhealthy`) come with the group in `DescribeAutoScalingGroups`.

## 3. What AWS Emulator gives you
- **The group really manages instances.** It launches, registers, replaces and removes them. The instances themselves are records, as everywhere in the emulator: nothing boots (see [ec2.md](ec2.md)).

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_launch_template`, `aws_autoscaling_group` (with `target_group_arns`, `health_check_type = "ELB"` and a propagated tag) and `aws_autoscaling_policy` apply, re-plan with **no changes**, and destroy. The launch template took 5 s, the group 1 s |
| Launch | Desired 2 → two instances `InService` and `Healthy`, one in each private subnet (`us-east-1a`, `us-east-1b`). EC2 lists them as `running` |
| Instance tags | Each instance has `aws:autoscaling:groupName`, and the group's propagated `Project` tag. `describe-instances --filters Name=tag:aws:autoscaling:groupName,Values=<group>` finds them |
| Target group | Both instances registered. Their state was `unused`, because the target group had no listener in the probe |
| Health check type `ELB` | The instances stayed `Healthy` while their target group was `unused` |
| Scale out by hand | `set-desired-capacity 3` → a third instance `InService` within 5 s, and 3 targets in the target group |
| **Self-healing** | **Works.** `ec2 terminate-instances` on a member → within 20 s the group listed it as `Terminating` and `Unhealthy`, and launched a replacement (`Pending`) |
| Scaling activities | Recorded: "Launching a new EC2 instance: i-…" (`Successful`) for each launch, "Terminating EC2 instance: i-…" (`InProgress`) |
| Target tracking policy | `ASGAverageCPUUtilization` at 50 is stored as `TargetTrackingScaling`, with **two CloudWatch alarms** made for it: `TargetTracking-<group>-AlarmHigh-<id>` and `TargetTracking-<group>-AlarmLow-<id>`, as on AWS. `describe-alarms` lists them |
| Scale in by hand | Desired back to 2 → two instances `InService` within 5 s |
| Tagging API | Finds the group's instances and the launch template, **not the group** (see [tagging.md](tagging.md)) |
| Does the policy scale on CPU? | **No.** Its two alarms stay `INSUFFICIENT_DATA`: the emulator publishes `CPUUtilization` per instance (`InstanceId`), never per group (`AutoScalingGroupName`), which is what the alarms watch (measured 2026-12-07) |

### Scaling from an alarm (measured 2026-12-07)
Alarms are evaluated about every 30 s ([cloudwatch.md](cloudwatch.md)), and an alarm whose action is a scaling policy really changes the group.

| Area | Result (measured) |
|---|---|
| **Step policy from an alarm** | A custom metric at 20 against a threshold of 5 → the alarm went to `ALARM` within 50 s and the group from 1 to 3 (`ScalingAdjustment=2`). The activity's cause: "a monitor alarm p22-backlog-high in state ALARM triggered policy p22-step-out changing the desired capacity from 1 to 3" |
| Scale in | A step policy with `-1` on a "low" alarm took the group from 3 to 2 and terminated one instance |
| **Target tracking on a custom metric** | Target 10, value 40 at 2 instances → its high alarm (3 of 3 periods of 60 s) went to `ALARM` after about 2 minutes, and the group to 4, its maximum. Its low alarm is 15 of 15 periods at 90% of the target. Deleting the policy deletes both alarms |
| **Target tracking with metric math** | `CustomizedMetricSpecification.Metrics` is stored, but **no alarm is made**, so the policy never scales |
| **An alarm with metric math** | `ApproximateNumberOfMessagesVisible / GroupInServiceInstances` (a queue's backlog per instance) = 6 against 2 → a step policy took the group from 1 to 2. This is the way to scale on a queue here |
| **An alarm that stays in `ALARM`** | Runs its scaling action **once**. AWS runs it again once a minute while the alarm stays in `ALARM` ([CloudWatch](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html)): a group here stops after one step |
| **`SetAlarmState`** | To `ALARM`, with a step policy: the history says "Successfully executed action", **and the group doesn't change**. A step policy picks its step from the metric's value, and a state set by hand has none. Use `ExecutePolicy` to try a policy |
| `ExecutePolicy` | Simple `ChangeInCapacity` +1, `ExactCapacity` 2 and `PercentChangeInCapacity` +50% (2 → 3) work. With `--honor-cooldown` during the cooldown: `ScalingActivityInProgress`. **A step policy needs `--metric-value` and `--breach-threshold`**, as on AWS: without them "Metric value must be specified for policy type StepScaling"; 20 against 5 took the +2 step (10 to ∞), 7 against 5 the +1 step (0 to 10), and 2 against 5 is refused ("No StepAdjustment of the policy matches the metric value 2 for the breach threshold 5"). A simple policy refuses a metric value |
| `ExitStandby` | Raises the desired capacity by one, as on AWS. The instance goes through `EnteringStandby` before `Standby`, and `ExitStandby` refuses it until then ("is not in Standby") |
| `DescribePolicies` | **`Alarms` is empty for step and simple policies**, even when an alarm names them; filled for target tracking. Find a policy's alarms by their `AlarmActions` |
| Metrics | SQS publishes its queue metrics (`ApproximateNumberOfMessagesVisible` went from 0 to 6). `EnableMetricsCollection` gives the group's 25 metrics (`GroupInServiceInstances`, `GroupDesiredCapacity`, the warm pool's…) |

### The rest of the lifecycle (measured 2026-12-07)
| Area | Result (measured) |
|---|---|
| **Scheduled actions** | A one-off 70 s ahead set desired 1 → 3 on time: "a scheduled action p22-once update of AutoScalingGroup constraints to min: 1, max: 4, desired: 3". It is then deleted. A cron with a time zone (`0 9 * * 1-5`, `Asia/Ho_Chi_Minh`) gets the right next start (02:00 UTC) |
| **Lifecycle hooks** | A launch hook holds new instances in `Pending:Wait`; after the heartbeat timeout (60 s) the default result applied and they went `InService`. A terminate hook holds `Terminating:Wait`; `RecordLifecycleActionHeartbeat` and `CompleteLifecycleAction` work. The global timeout is 100 × the heartbeat, as on AWS. The activity's status is `MidLifecycleAction` while it waits |
| Standby | `EnterStandby` with `--should-decrement-desired-capacity` (2 → 1) and `ExitStandby` work |
| Suspended processes | With `Launch` suspended, desired 3 launched nothing; resuming `Launch` launched the instance |
| `SetInstanceHealth` | `Unhealthy` → `Terminating` and a replacement `Pending` within 8 s. **The grace period is respected**, as on AWS: on an instance younger than it, "The age of the instance (58 seconds) is less than the configured grace period of 300 seconds" |
| **Instance refresh** | After a new template version (`t3.small`), a refresh at 50% minimum healthy and 10 s warm-up replaced 3 instances in steps of 33% in about 60 s, then `Successful`. The instances are `t3.small` |
| Warm pool | `PutWarmPool` (stopped, minimum 1) made a `Warmed:Stopped` instance; `DeleteWarmPool --force-delete` removed it |

### Known gaps
- **No machine runs.** An instance's health is what EC2 or the target group says, never your app. `user_data` never runs.
- **Behind a listener, targets are always unhealthy** in the emulator ([elbv2.md](elbv2.md)). What a group with health check type `ELB` then does with its instances wasn't measured: in the probe the target group had no listener.
- The tagging API doesn't return groups: read them with `DescribeAutoScalingGroups`.
- **CPU target tracking never scales**, and **target tracking with metric math makes no alarms** (see above). Scale on a custom metric, or on an alarm with metric math and a step policy.
- **An alarm left in `ALARM` scales once**, where AWS repeats every minute. **`SetAlarmState` doesn't run a step policy.**
- `DescribePolicies` doesn't list the alarms of step and simple policies.
- Not measured: predictive scaling, mixed instances policies and Spot, a lifecycle hook's notification target, a group in one subnet only.
- Everything is in memory: groups and instances disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names web \
  --query 'AutoScalingGroups[0].Instances[].[InstanceId,AvailabilityZone,LifecycleState,HealthStatus]' --output text
aws autoscaling set-desired-capacity --auto-scaling-group-name web --desired-capacity 3
aws ec2 terminate-instances --instance-ids i-0123456789abcdef0   # the group replaces it
aws autoscaling describe-scaling-activities --auto-scaling-group-name web --query 'Activities[].[StatusCode,Description]' --output text
aws autoscaling describe-policies --auto-scaling-group-name web
aws cloudwatch describe-alarms --query 'MetricAlarms[].AlarmName' --output text
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_launch_template" "lt" {
  name_prefix   = "web-"
  image_id      = data.aws_ssm_parameter.al2023.value   # /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64
  instance_type = "t3.micro"
}

resource "aws_autoscaling_group" "asg" {
  name                = "web"
  min_size            = 2
  max_size            = 4
  desired_capacity    = 2
  vpc_zone_identifier = aws_subnet.priv[*].id
  target_group_arns   = [aws_lb_target_group.tg.arn]
  health_check_type   = "ELB"
  launch_template {
    id      = aws_launch_template.lt.id
    version = "$Latest"
  }
  tag {
    key                 = "Project"
    value               = "web"
    propagate_at_launch = true
  }
}

resource "aws_autoscaling_policy" "cpu" {
  name                   = "web-cpu"
  autoscaling_group_name = aws_autoscaling_group.asg.name
  policy_type            = "TargetTrackingScaling"
  target_tracking_configuration {
    predefined_metric_specification { predefined_metric_type = "ASGAverageCPUUtilization" }
    target_value = 50
  }
}
```
Add `autoscaling = "https://127.0.0.1:9297"` to the provider's `endpoints` (see [terraform.md](terraform.md)). The provider's `default_tags` don't reach a group, so they don't reach its instances either: write the tags in `tag` blocks with `propagate_at_launch`.

## 5. In the console
- **Auto Scaling groups** (EC2, epic 22): `/ec2/auto-scaling-groups` lists groups with instances in service, min, desired and max, template and zones; create a group (template and version, VPC and subnets, min, desired, max, health check type and grace period, target groups).
  - **A group's page:** *Why it has N instances* (the capacity against min and max, instances by lifecycle state, instances waiting for a hook with its timeout, suspended processes, an instance refresh in progress, and the last change of capacity read from the activity history). *Instances* with mark unhealthy or healthy, standby and back, terminate (replace it or shrink the group) and complete a hook. *What will scale it*: each policy with the alarms whose actions name it (found from the alarms, since `DescribePolicies` leaves them out for step and simple policies), whether CloudWatch has the alarm's metric, and the emulator's differences (CPU target tracking without data, metric math target tracking without alarms, an alarm left in `ALARM` that won't repeat, `SetAlarmState` and step policies). Run a step policy with a metric value and threshold, or a simple one, honouring the cooldown or not. Scheduled actions, lifecycle hooks, instance refreshes (start, cancel, progress), warm pool, activity (with the alarm that caused each change), details and tags. Edit, set desired capacity, suspend or resume processes, delete (instances are terminated).
  - **The alarm page** links an Auto Scaling action to its group. Home counts groups; *Resources by tag* links to a group's page.
  - **Course:** unit 5 has two Try its: a group that replaces an instance marked unhealthy while a launch hook holds the new one, and a group that scales on its queue's backlog per instance (an alarm with metric math and a step policy).
- **Architecture designer:** the **Auto Scaling group** kind (`group`). Options: instance type, volume size and type, minimum (0–10), desired (0–10), maximum (1–20), and "Scale on CPU" with an average CPU target (10–90%). Defaults: `t3.micro`, 8 GB gp3, 2 / 2 / 4, CPU target 50%. A group always sits in both private subnets. The design check refuses a desired count outside minimum and maximum.
  - **Its Terraform:** a launch template (the Amazon Linux 2023 AMI from the public SSM parameter, x86 or arm64 by instance type; the group's security group; the root volume; an instance profile when the group uses other components; `Name` tags on instances and volumes, and `Project` and `Environment` on volumes), the group (both private subnets, `$Latest` template, `Project` and `Environment` tags propagated at launch), and, with "Scale on CPU", a target tracking policy on `ASGAverageCPUUtilization`. Then the group ignores later changes to `desired_capacity`, which the policy owns.
  - **Connections:** a load balancer **forwards** to a group (a listener and a target group the group registers its instances in, with `health_check_type = "ELB"`, and a security group rule on the target port). A group **uses** queues, tables, buckets, buses, parameters, secrets and topics (IAM statements in its role), and databases, caches, instances and load balancers (security group rules), like an instance.
- **Resources by tag:** both APIs read groups from `DescribeAutoScalingGroups`, since the tagging API leaves them out. A group's ID is its name. Its instances and launch template come from the tagging API.
- **Diagram:** the group sits in its subnets, with a **launches** line to each of its instances. Its target groups link to the group, so a load balancer draws a line to it. Its security group rules come from its launch template's security groups.
- **Open as a design:** the group's fact is its instance type, volume size and type (from the launch template), minimum, maximum and desired, the target of an `ASGAverageCPUUtilization` target tracking policy (or none), and the role of the template's instance profile. Instances tagged with the group's `aws:autoscaling:groupName`, and the launch template, are folded into the group. An instance type the designer doesn't list becomes `t3.micro`, with a note.
- **Cost tab:** the group itself is free. On a deployed stack, its running instances and their volumes are priced one by one. In the designer, a group counts as `desired` Linux instances on shared tenancy, each with its volume, without public IPv4.

## 6. Practical rules
1. Use the emulator to check the group's settings, its spread over zones, its target group registrations and its replacement of terminated instances.
2. Test scaling on a **custom metric** (`put-metric-data`) or on a **queue's backlog**, not on CPU: no instance produces load, and the group's CPU metric doesn't exist here.
3. A group stops after one step while an alarm stays in `ALARM`: to see more steps, let the alarm go back to `OK` and cross again, or run the policy with `ExecutePolicy`.
4. Read a group with `DescribeAutoScalingGroups`, not the tagging API.
5. Find a group's instances by the `aws:autoscaling:groupName` tag.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon EC2 Auto Scaling user guide](https://docs.aws.amazon.com/autoscaling/ec2/userguide/), [target tracking policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04 and 2026-12-07
