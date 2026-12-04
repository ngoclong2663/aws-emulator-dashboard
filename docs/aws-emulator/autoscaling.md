# EC2 Auto Scaling in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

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
| Policies | `PutScalingPolicy` (target tracking, step, simple), `DescribePolicies`, `DeletePolicy` |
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
| Does the policy scale on CPU? | **Not measured.** Instances don't boot, so there is no real CPU load. Whether the alarms ever change state wasn't measured either |

### Known gaps
- **No machine runs.** An instance's health is what EC2 or the target group says, never your app. `user_data` never runs.
- **Behind a listener, targets are always unhealthy** in the emulator ([elbv2.md](elbv2.md)). What a group with health check type `ELB` then does with its instances wasn't measured: in the probe the target group had no listener.
- The tagging API doesn't return groups: read them with `DescribeAutoScalingGroups`.
- Not measured: step, simple, scheduled and predictive policies; lifecycle hooks; warm pools; instance refresh; mixed instances policies and Spot; `SetInstanceHealth`; a group in one subnet only.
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
- **Architecture designer:** the **Auto Scaling group** kind (`group`). Options: instance type, volume size and type, minimum (0–10), desired (0–10), maximum (1–20), and "Scale on CPU" with an average CPU target (10–90%). Defaults: `t3.micro`, 8 GB gp3, 2 / 2 / 4, CPU target 50%. A group always sits in both private subnets. The design check refuses a desired count outside minimum and maximum.
  - **Its Terraform:** a launch template (the Amazon Linux 2023 AMI from the public SSM parameter, x86 or arm64 by instance type; the group's security group; the root volume; an instance profile when the group uses other components; `Name` tags on instances and volumes, and `Project` and `Environment` on volumes), the group (both private subnets, `$Latest` template, `Project` and `Environment` tags propagated at launch), and, with "Scale on CPU", a target tracking policy on `ASGAverageCPUUtilization`. Then the group ignores later changes to `desired_capacity`, which the policy owns.
  - **Connections:** a load balancer **forwards** to a group (a listener and a target group the group registers its instances in, with `health_check_type = "ELB"`, and a security group rule on the target port). A group **uses** queues, tables, buckets, buses, parameters, secrets and topics (IAM statements in its role), and databases, caches, instances and load balancers (security group rules), like an instance.
- **Resources by tag:** both APIs read groups from `DescribeAutoScalingGroups`, since the tagging API leaves them out. A group's ID is its name. Its instances and launch template come from the tagging API.
- **Diagram:** the group sits in its subnets, with a **launches** line to each of its instances. Its target groups link to the group, so a load balancer draws a line to it. Its security group rules come from its launch template's security groups.
- **Open as a design:** the group's fact is its instance type, volume size and type (from the launch template), minimum, maximum and desired, the target of an `ASGAverageCPUUtilization` target tracking policy (or none), and the role of the template's instance profile. Instances tagged with the group's `aws:autoscaling:groupName`, and the launch template, are folded into the group. An instance type the designer doesn't list becomes `t3.micro`, with a note.
- **Cost tab:** the group itself is free. On a deployed stack, its running instances and their volumes are priced one by one. In the designer, a group counts as `desired` Linux instances on shared tenancy, each with its volume, without public IPv4.

## 6. Practical rules
1. Use the emulator to check the group's settings, its spread over zones, its target group registrations and its replacement of terminated instances.
2. Don't test scaling on CPU here: no instance produces load. Test policies on AWS.
3. Read a group with `DescribeAutoScalingGroups`, not the tagging API.
4. Find a group's instances by the `aws:autoscaling:groupName` tag.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon EC2 Auto Scaling user guide](https://docs.aws.amazon.com/autoscaling/ec2/userguide/), [target tracking policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
