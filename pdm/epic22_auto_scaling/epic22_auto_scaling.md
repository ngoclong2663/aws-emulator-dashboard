# Epic 22: Auto Scaling pages

| | |
|---|---|
| **Status** | M0–M4 built (2026-12-07) |
| **Goal** | A developer or learner can see their Auto Scaling groups, find out why a group has the number of instances it has and what will change it, and try every way a group scales: by hand, by schedule, by an alarm, and by replacing an unhealthy instance |
| **Depends on** | Epic 8 (EC2: instances and launch templates), Epic 9 (load balancers: a group's target groups), Epic 21 (CloudWatch: the alarms that drive policies, and the SQS metrics), Epic 5 (SQS: the backlog to scale on), Epic 12 (navigation), Epic 18 (unit 5 of the course) |
| **Background** | The probe below and [docs/aws-emulator/autoscaling.md](../../docs/aws-emulator/autoscaling.md) |

## Why
Unit 5 (scaling) is one of the heaviest parts of the exam: groups, health checks, lifecycle hooks, warm pools, and the policies (target tracking, step, simple, scheduled). Its lessons have **no Try it**, because the console has no Auto Scaling page. Groups are only seen indirectly: in the designer, in resources by tag, and as an "Auto Scaling policy" action on the CloudWatch alarm page, which links nowhere.

Epic 21 made alarms visible, and today's probe shows the emulator **really scales**:
- An alarm crossing its threshold runs a step policy and launches instances. The scaling activity names the alarm and the policy.
- Target tracking makes its two alarms and acts on them.
- A scheduled action runs on time.
- A lifecycle hook holds an instance in `Pending:Wait`.
- An instance refresh replaces every instance with the new template version.

The probe also found five places where the emulator differs from AWS, and the page must say so: two kinds of target tracking that never scale, the missing repeat, a manual alarm state that changes nothing, and an empty `Alarms` field. "Why is my group still at 2?" is exactly what a page can answer and a CLI can't.

## Recommendation
| Milestone | Worth it? | What |
|---|---|---|
| **M0: The doc** | **Yes, first** | Update `docs/aws-emulator/autoscaling.md` with the facts below. Its "Not measured" lines and its rule "Don't test scaling on CPU here" change |
| **M1: See** | **Yes** | **Groups:** min, desired and max; instances in service; health check type; launch template and version; zones; target groups. **A group:** its instances (lifecycle state, health, zone, template version), policies with their alarms, scheduled actions, lifecycle hooks, warm pool, suspended processes, tags, and the activity history. Navigation under EC2 ("Auto Scaling groups"), search, home count, the tag page's link, and a link from the alarm page's "Auto Scaling policy" action |
| **M2: Act and explain** | **Yes** | **Why this capacity:** each activity with its cause, linked to the alarm, policy, scheduled action or user request. **What will scale it:** each policy, its alarms and their state and metric, with what the emulator does differently (see the facts). **Act:** set the desired capacity; run a policy (honour cooldown or not); mark an instance unhealthy or terminate it, and watch the replacement; standby in and out; suspend and resume processes; complete a lifecycle action; start and cancel an instance refresh, with its progress |
| **M3: Change state** | **Yes** | Create, edit and delete a group (template and version, subnets, min, desired, max, health check type and grace period, target groups). Create and delete a policy: target tracking (predefined or a custom metric), step, simple. Create and delete a scheduled action (one-off or cron, with a time zone) and a lifecycle hook |
| **M4: The course** | **Yes** | Try it steps in unit 5: a group that replaces an instance marked unhealthy, with a launch hook that holds the new one until you complete it; a group that scales on its queue's backlog per instance |
| Warm pool editing | **No, list only** | The pool works (measured), but its settings matter little on the exam. M1 shows its state and instances |
| Predictive scaling, mixed instances and Spot | **No** | Not probed; the lessons cover them |
| Launch template editing | **No** | The EC2 pages already have launch templates (epic 8) |

## Emulator facts this epic relies on (measured on 1.0.635, 2026-12-07)
| Fact | Design impact |
|---|---|
| **A step policy runs from an alarm**: a custom metric at 20 against a threshold of 5 → the alarm went to `ALARM` within 50 s, and the group went from 1 to 3 (`ScalingAdjustment=2`). The activity's cause: "a monitor alarm p22-backlog-high in state ALARM triggered policy p22-step-out changing the desired capacity from 1 to 3" | M2 links each activity to its alarm and policy |
| A scale-in step policy on a "low" alarm took the group from 3 to 2, choosing an instance to terminate | M2 shows scale-in the same way |
| **An alarm that stays in `ALARM` runs its Auto Scaling action only once.** On AWS, an alarm keeps running an Auto Scaling action once a minute while it stays in the state (["the alarm continues to invoke the action once per minute that the alarm remains in the new state"](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/AlarmThatSendsEmail.html)). Measured: 2.5 minutes in `ALARM` above the threshold, one scaling only | M2 says so next to an alarm that has been in `ALARM` for more than a period |
| **`SetAlarmState` to `ALARM` changes nothing with a step policy**, though the alarm's history says "Successfully executed action". A step policy picks its step from the metric's value, and a manual state has none | M2 explains it; to try a policy, the page offers "Run this policy" (`ExecutePolicy`) instead |
| `ExecutePolicy` works for simple (`ChangeInCapacity` +1), `ExactCapacity` (4 → 2) and `PercentChangeInCapacity` (+50% of 2 → 3). With `--honor-cooldown` during the cooldown it is refused: `ScalingActivityInProgress`. A step policy needs a metric value and a breach threshold, and picks the step that holds their difference (measured during the build) | M2's "Run this policy" with the option and its refusal, and for a step policy the value and threshold |
| **Target tracking scales on a custom metric**: target 10, value 40 at 2 instances → the high alarm (3 of 3 periods of 60 s) went to `ALARM` after about 2 minutes, and the group to 4, its maximum. Deleting the policy deletes its two alarms | M2 shows target tracking's alarms and the cap at the maximum |
| **Target tracking on `ASGAverageCPUUtilization` never scales.** Its alarms are made, but they stay `INSUFFICIENT_DATA`: the emulator publishes `CPUUtilization` per instance (`InstanceId`), not per group (`AutoScalingGroupName`) | M2 says why; the designer's "Scale on CPU" makes this policy, so the doc and the lesson say so |
| **Target tracking with metric math** (`CustomizedMetricSpecification.Metrics`) is stored and makes **no alarms**, so it never scales | M2 says why. The backlog Try it uses an alarm with metric math and a step policy instead, which works (next line) |
| **An alarm with metric math runs a step policy**: `ApproximateNumberOfMessagesVisible / GroupInServiceInstances` = 6 against 2 → the group went from 1 to 2 | M4's backlog per instance Try it |
| **SQS publishes its metrics** (`ApproximateNumberOfMessagesVisible` went from 0 to 6 after six messages), and `EnableMetricsCollection` makes the group's metrics (`GroupInServiceInstances` and 24 others) | M2 reads the group's metrics; M4 scales on a real queue |
| **`DescribePolicies` leaves `Alarms` empty for step and simple policies** (filled for target tracking) | The API finds a policy's alarms itself, from the alarms whose actions name the policy's ARN |
| **Scheduled actions run**: one-off, 70 s ahead → desired 1 → 3 on time; the activity says "a scheduled action p22-once update of AutoScalingGroup constraints to min: 1, max: 4, desired: 3". A one-off action is deleted after it runs. A cron with a time zone (`0 9 * * 1-5`, `Asia/Ho_Chi_Minh`) gets the right next start (02:00 UTC) | M1 lists them with the next start; M3 creates both kinds |
| **Lifecycle hooks work**: a launch hook holds new instances in `Pending:Wait`, and the default result applies after the heartbeat timeout (60 s → `InService`). A terminate hook holds `Terminating:Wait`; `RecordLifecycleActionHeartbeat` and `CompleteLifecycleAction` work. Global timeout = 100 × heartbeat, as on AWS | M2 shows the wait with its deadline and a "Complete" action |
| **Standby** (with and without decrementing desired), **suspend and resume processes** (with `Launch` suspended, desired 3 launched nothing until it was resumed), **`SetInstanceHealth Unhealthy`** (replaced within 8 s) all work | M2's instance actions |
| **Instance refresh works**: after a new template version (`t3.small`), the refresh at 50% minimum healthy replaced 3 instances in 6 steps (0, 33, 66, 100%) in about 60 s, then `Successful`; the instances are `t3.small` | M2 shows the refresh's progress |
| **Warm pool**: `PutWarmPool` (stopped, min 1) made a `Warmed:Stopped` instance; group metrics include the warm pool's | M1 lists it |
| Self-healing, target group registration, tags propagated at launch, Terraform (measured 2026-12-04, autoscaling.md) | M1 shows target groups and tags |

## Scope
- **M0:** update `autoscaling.md`: the facts above, a section on scaling from an alarm (step, simple, target tracking, metric math), the five differences from AWS, and the practical rules (test scaling on a custom metric or a queue, not on CPU).
- **M1:** Groups list (name, min/desired/max, in service, health check type, template and version, zones). Group page: summary; instances; policies, each with its alarms (state, metric, threshold) linked to the alarm page; scheduled actions with the next start; lifecycle hooks; warm pool; suspended processes; target groups (linked to epic 9's pages); tags; activities (newest first, status, cause, start and end). The alarm page's "Auto Scaling policy" action links to the group.
- **M2:** "Why this capacity": the activities read as a timeline with their causes parsed (alarm, policy, scheduled action, user request, health replacement, instance refresh). "What will scale it": each policy and what will trigger it, with the emulator's differences where they apply (CPU target tracking without data; metric math target tracking without alarms; an alarm in `ALARM` that won't repeat; step policies and `SetAlarmState`). Actions: desired capacity (checked against min and max), run a policy, set an instance's health, terminate an instance (with or without decrementing desired), standby, suspend and resume processes, complete a lifecycle action, start and cancel an instance refresh.
- **M3:** Group form (create and edit) and delete (with force, saying instances are terminated); policy form (target tracking predefined: CPU, network in and out, ALB requests per target; custom metric; step with adjustments; simple with cooldown); scheduled action form (one-off at a time, or cron with a time zone, with min, max and desired); lifecycle hook form (transition, heartbeat timeout, default result).
- **M4:** Unit 5 Try its: (1) `auto-scaling-groups.md`: a group of 2 with a launch hook; mark an instance unhealthy, watch the group launch a replacement that waits in `Pending:Wait`, complete the hook, watch it go `InService`; (2) `scaling-policies.md`: a queue, a group of 1, an alarm on backlog per instance (metric math) with a step policy; send messages, watch the alarm and the new instance, and read why the group stops at one step (the emulator's missing repeat).

## User stories
- **AS-1:** See every Auto Scaling group with its instances, policies, schedule, hooks and history.
- **AS-2:** Find out why a group has the capacity it has, and what will change it next.
- **AS-3:** Scale a group by hand, run a policy, replace an instance, complete a lifecycle action, or refresh the instances.
- **AS-4 (M3):** Create or change a group, a policy, a scheduled action or a lifecycle hook.

## API contract (Next.js and Rust, at parity)
| Method | Path | AWS operations |
|---|---|---|
| GET | `/autoscaling/groups` | `DescribeAutoScalingGroups` |
| GET | `/autoscaling/groups/detail?name=` | `DescribeAutoScalingGroups`, `DescribePolicies`, `DescribeAlarms` (alarms whose actions name a policy), `DescribeScheduledActions`, `DescribeLifecycleHooks`, `DescribeWarmPool`, `DescribeInstanceRefreshes`, `DescribeScalingActivities` |
| PUT, DELETE | `/autoscaling/groups` (M3; `DELETE ?name=&force=`) | `CreateAutoScalingGroup` or `UpdateAutoScalingGroup`, `DeleteAutoScalingGroup` |
| POST | `/autoscaling/groups/capacity` (`{ name, desired }`) | `SetDesiredCapacity` |
| POST | `/autoscaling/groups/processes` (`{ name, processes, suspend }`) | `SuspendProcesses`, `ResumeProcesses` |
| POST, DELETE | `/autoscaling/groups/refresh` (`{ name, minHealthyPercentage, warmup }`; `DELETE ?name=`) | `StartInstanceRefresh`, `CancelInstanceRefresh` |
| POST | `/autoscaling/instances/health` (`{ instanceId, healthy }`) | `SetInstanceHealth` |
| POST | `/autoscaling/instances/terminate` (`{ instanceId, decrement }`) | `TerminateInstanceInAutoScalingGroup` |
| POST | `/autoscaling/instances/standby` (`{ group, instanceIds, enter, decrement }`) | `EnterStandby`, `ExitStandby` |
| PUT, DELETE | `/autoscaling/policies` (M3) | `PutScalingPolicy`, `DeletePolicy` |
| POST | `/autoscaling/policies/execute` (`{ group, policy, honorCooldown }`) | `ExecutePolicy` |
| PUT, DELETE | `/autoscaling/scheduled-actions` (M3) | `PutScheduledUpdateGroupAction`, `DeleteScheduledAction` |
| PUT, DELETE | `/autoscaling/lifecycle-hooks` (M3) | `PutLifecycleHook`, `DeleteLifecycleHook` |
| POST | `/autoscaling/lifecycle-hooks/complete` (`{ group, hook, instanceId, result }`) | `CompleteLifecycleAction` |

New error codes: `GROUP_NOT_FOUND`, `POLICY_NOT_FOUND`, `HOOK_NOT_FOUND`, `SCHEDULED_ACTION_NOT_FOUND` (404); `GROUP_EXISTS` (409); `SCALING_IN_PROGRESS` (409, AWS's `ScalingActivityInProgress`, such as running a policy during its cooldown or deleting a group with instances without force). Other refusals come as 400 `AWS_VALIDATION_ERROR` with AWS's message. Both APIs already have an Auto Scaling client (resources by tag): no new SDK.

## Build plan
1. M0 doc.
2. M1 and M2: Next.js server and routes, pages under EC2's navigation, then the Rust API (background agent, as for epics 19 to 21) and parity steps. Scaling depends on time: parity compares configurations and the results of direct actions (desired capacity, `ExecutePolicy`, standby, processes), not what an alarm does later.
3. M3, then M4's Try it steps, each run on the emulator with the lesson's own steps.
4. Prove the explanations by breaking them: a CPU target tracking policy (alarms without data), a metric math target tracking policy (no alarms), a step policy whose alarm is set by hand, an alarm left in `ALARM`, `Launch` suspended while desired goes up, a launch hook left to time out.
5. Browser tests, design checks, docs, navigation (epic 12's steps). Test on a separate emulator: every instance and group stays in its memory.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M0: The doc | – | `autoscaling.md` holds the facts above |
| M1: See | AS-1 | Groups made by Terraform, the designer or the CLI show with their instances, policies and alarms, schedule, hooks and history |
| M2: Act and explain | AS-2, AS-3 | A group scaled by an alarm shows which alarm and policy did it; a CPU target tracking policy says why it will never act; a replaced instance and a completed hook show in the history |
| M3: Change state | AS-4 | A group, a policy, a scheduled action and a hook can be made from the console |
| M4: The course | – | Unit 5 has Try it steps on these pages, run on the emulator |

## What was built (2026-12-07)
- **M0:** `docs/aws-emulator/autoscaling.md` now holds scaling from alarms, the rest of the lifecycle, the differences from AWS and the console pages. Found during the build: `ExecutePolicy` on a step policy needs a metric value and a breach threshold and picks the right step; `SetInstanceHealth` respects the grace period; `ExitStandby` raises desired capacity by one, after `EnteringStandby`.
- **M1–M3:** `/ec2/auto-scaling-groups` (list, create) and `/ec2/auto-scaling-groups/view?name=` (why it has its capacity, instances and their actions, what will scale it, scheduled actions, lifecycle hooks, instance refreshes, warm pool, activity, details, tags; edit, desired capacity, processes, delete). Group, policy (target tracking on a predefined or custom metric, step with steps, simple with cooldown), scheduled action (once or cron with a time zone) and hook forms. Explanations are written by the API (`explain` on the group and on each policy), so both APIs say the same. The group's details include `vpcId` (from its subnets), for the edit form. Navigation under EC2, home count, tag page links, and the alarm page links an Auto Scaling action to its group.
- Not built: ALB requests per target in the policy form (it needs the load balancer's resource label), warm pool editing, predictive scaling.
- **M4:** unit 5 Try its in `auto-scaling-groups.md` (replace an instance marked unhealthy while a launch hook holds the new one; grace period 0, since the emulator respects it) and `scaling-policies.md` (backlog per instance: an alarm with metric math and a step policy, and the missing repeat). Both were run on the emulator with the lessons' own steps.
- **Rust:** crate `backend/crates/autoscaling`, parity steps in `scripts/api-parity.py` (`epic22`).

