An **Auto Scaling group** (ASG) keeps a number of identical EC2 instances running across the AZs you choose. It replaces instances that fail, keeps the AZs balanced, and changes the number of instances when its scaling policies say so (next lesson). The group itself costs nothing; you pay for the instances.

## Size and placement

| Setting | Means |
|---|---|
| **Minimum** | Never fewer instances than this |
| **Maximum** | Never more: a cost ceiling |
| **Desired capacity** | How many to run now; scaling policies move it between min and max |
| Subnets | One or more per AZ. The group spreads instances evenly over the AZs, and rebalances when one AZ has too many |
| Target groups | New instances register with them, and leave them before they terminate |

A group with minimum = maximum = desired = 1 across two AZs is a cheap self-healing single instance: if the instance or its AZ fails, a new one starts in the other AZ. It's highly available after a few minutes, not fault tolerant.

## Launch templates

A group launches instances from a **launch template**: AMI, instance type, key pair, security groups, IAM instance profile, user data, volumes, tags. Templates have **versions**, so a change is a new version and a rollback is choosing the old one.

**Launch configurations** are the older, unversioned format. New instance types haven't been added to them since 2023, and accounts created since October 2024 can't create them at all. Older material still uses them; on the exam, a launch template is the answer.

## Health checks

| Health check type | Replaces an instance when |
|---|---|
| **EC2** (always on) | The instance fails its EC2 status checks, or isn't running |
| **ELB** (turn on) | The load balancer's health check marks it unhealthy too |

The **health check grace period** gives a new instance time to boot before health checks count: 300 s by default in the console (0 when the group is created with the CLI or API). Too short, and the group terminates instances that were only starting up; too long, and real failures wait.

**Trap:** a web app that hangs while its instance keeps running passes EC2 checks forever. Turn on **ELB health checks** so the group replaces it.

## Which instance goes first

On scale-in, the **default termination policy** chooses:

1. The AZ with the most instances, to keep AZs balanced.
2. In a group mixing Spot and On-Demand, an instance of the purchase option that is over its target share.
3. An instance with the oldest configuration: a launch configuration, then a different launch template, then the oldest version of the current one.
4. The instance closest to its next billing hour.
5. At random.

Other policies (`OldestInstance`, `NewestInstance` and more, or your own Lambda function) can replace it. **Scale-in protection** keeps chosen instances out of it, for example one that's running a long job.

## Lifecycle hooks

A **lifecycle hook** pauses an instance as it launches (`Pending:Wait`) or terminates (`Terminating:Wait`), so that something can act on it. The wait lasts the heartbeat timeout (1 hour by default, 30 s to 2 hours, renewable up to 48 hours), until your code completes the action with `CONTINUE` or `ABANDON`.

- On launch: install software or register the instance elsewhere before it gets traffic.
- On terminate: copy logs or finish work before the instance disappears.

An EventBridge rule (or SNS or SQS) usually receives the hook's notification and starts a Lambda function or an SSM document.

```tryit
{
  "title": "A group that replaces an unhealthy instance, held by a launch hook",
  "href": "/ec2/auto-scaling-groups",
  "steps": [
    {
      "text": "Make a network in two zones and a launch template:",
      "code": "VPC=$(aws ec2 create-vpc --cidr-block 10.50.0.0/16 --tag-specifications 'ResourceType=vpc,Tags=[{Key=Name,Value=course-asg}]' --query Vpc.VpcId --output text)\naws ec2 create-subnet --vpc-id $VPC --cidr-block 10.50.1.0/24 --availability-zone us-east-1a\naws ec2 create-subnet --vpc-id $VPC --cidr-block 10.50.2.0/24 --availability-zone us-east-1b\nAMI=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value --output text)\naws ec2 create-launch-template --launch-template-name course-web --launch-template-data \"{\\\"ImageId\\\":\\\"$AMI\\\",\\\"InstanceType\\\":\\\"t3.micro\\\"}\""
    },
    "Choose **Create Auto Scaling group**: name `course-web`, launch template `course-web`, VPC `course-asg`, tick both subnets, minimum `2`, desired `2`, maximum `4`, and grace period `0` so that health counts at once (with the default 300 s, the next steps are refused for five minutes). The group's page opens. Within seconds **Why it has 2 instances** says 2 instances in service, one in each zone.",
    "Under **Lifecycle hooks**, choose **Create hook**: name `course-launch`, **Launching**, heartbeat timeout `300`, default result **Continue**.",
    "In **Instances**, choose **Mark unhealthy** on one instance. **Activity** shows it taken out of service \"in response to a user health-check\", and a new instance launched to replace it.",
    "The new instance stays in **Pending:Wait**, and **Why it has 2 instances** says it waits for `course-launch`: complete the lifecycle action, or CONTINUE applies after 300 s. On AWS, your code would now install or register something.",
    "Choose **Complete hook** on that instance, keep **Continue** and press **Complete**. It goes to **InService**, and the group is back to 2 healthy instances."
  ],
  "note": "The emulator never boots the instances, so nothing fails on its own: marking an instance unhealthy stands in for a failed status check. The hook has no notification target here; on AWS an EventBridge rule on the hook's event would start the code that completes it."
}
```

## Warm pools

A **warm pool** keeps pre-initialized instances next to the group, **stopped** (cheapest: you pay only for their volumes), **hibernated** (memory kept) or running. On scale-out, the group takes instances from the pool, which takes far less time than launching and configuring a new one. It's the answer for applications with long boot or warm-up times that still need to scale quickly.

## Changing a running group

- **Instance refresh** replaces instances in rolling batches after a launch template change, keeping a minimum healthy percentage (90% by default), with checkpoints and automatic rollback if it goes wrong.
- A **mixed instances policy** combines several instance types and purchase options: an **On-Demand base** (say, 2 instances), then a percentage split of On-Demand and **Spot** above it, with the price-capacity-optimized strategy for Spot.
- **Capacity Rebalancing** launches a replacement when a Spot instance gets a rebalance recommendation, before the interruption notice.
- Groups can also launch instances by **attributes** (vCPUs, memory, architecture) instead of a list of types, which widens the Spot pools they can use.

**Trap:** an answer that replaces instances by terminating them by hand after a new AMI is built has more work and more risk than an instance refresh.
