# Epic 9: Load Balancers

| | |
|---|---|
| **Status** | M1–M3 built (2026-11-30), in both APIs and the console |
| **Goal** | A developer can see the load balancers their IaC created, understand which rule answers a request, and manage them, like in the AWS console |
| **Depends on** | Epic 7 (VPC Viewer) and Epic 8 (EC2 instances are targets) |
| **Background** | [docs/aws-emulator/elbv2.md](../../docs/aws-emulator/elbv2.md) |

## Why
With VPC and EC2 done, the load balancer is the missing layer of a 3-tier application. It also closes a gap: a load balancer keeps a VPC from being deleted, and today the console can name it but not show or delete it.

## Important limitation
Listeners answer, but nothing is forwarded. Every load balancer page says so:

> AWS Emulator answers fixed responses and redirects, but never forwards a request: targets always show as unhealthy, and forwarding returns 502 or 503. Only the listener with the lowest port number can be reached.

## Emulator facts this epic relies on (measured)
| Fact | Design impact |
|---|---|
| Forwarding never works; health is `unused`, `initial` or `unhealthy` | `unhealthy` with `Target.Timeout` (ALB) or `Target.FailedHealthChecks` (NLB) is shown as a neutral "Not reachable in the emulator", with the reason. Any other state is shown as it is |
| Only the lowest port answers | The listener that answers is marked; the others say they can't be reached. Only for ALBs whose listeners are all HTTP and NLBs whose listeners are all TCP: nothing is claimed about the rest |
| The address is inside the container | It is shown with a ready `docker exec` command, never as a link that would fail |
| The emulator accepts what AWS refuses (missing VPC, wrong protocol for the load balancer type, rules on an NLB) | Both APIs check first and report it on the form field |
| Deleting a missing load balancer or target group succeeds | Look it up first, so the API answers 404 |
| A malformed ARN is a `ValidationError`, a missing one is `…NotFound` | ARNs are checked by the API (400, field `arn`) |
| A target group outlives its load balancer, and can't be deleted while used | The delete dialog lists the groups that stay; "used by" on each group |
| Creating an identical resource succeeds and returns the existing one | Look up the name (or port) first: 409 instead of a silent success |
| A load balancer is made before its listener | If the listener is refused, the load balancer is deleted again: nothing half-made stays, and the form can be sent again |
| Condition values are almost unchecked | Both APIs enforce AWS's documented syntax, and the form says what is wrong with each condition |
| Header and query values are compared with their case, unlike on AWS | The form says so on those conditions |
| A page can be out of date when its rules are reordered | The whole order is sent. If it isn't exactly the listener's rules, nothing changes: 409 `RULES_CHANGED`. The rules share out the priorities they have, so numbers from Terraform stay |
| Regular expressions, transforms, rules without conditions | Shown as they are, and not editable: 409 `RULE_NOT_EDITABLE` |
| Stickiness isn't on the listener form | An edit keeps it. A listener that the form can't show completely (HTTPS, authentication) isn't editable: 409 `LISTENER_NOT_EDITABLE` |
| Network interfaces block deleting the VPC | The VPC delete dialog links to the load balancer |
| `active` within 2 s | Poll every 2 s while `provisioning` |

## Scope
**In scope**
- **Load balancers** (ALB and NLB): list, page (listeners, rules, network, attributes, tags), create, deletion protection, delete.
- **Listeners:** HTTP on ALBs, TCP on NLBs: add, edit, delete.
- **Rules:** shown in order in plain words ("If path is /api/* → return 418"); add, edit, reorder, delete. Actions: forward (weighted too), redirect, fixed response.
- **Target groups** (instance and IP): list, page, create, edit the health check, register and deregister targets, delete.
- **VPC map:** load balancers on their subnets, and a Load balancers tab on the VPC page.
- **EC2:** the target groups an instance belongs to.

**Out of scope**
- HTTPS and TLS listeners, certificates, authentication actions: existing ones are shown, not created.
- Lambda and ALB targets, Gateway Load Balancers, Classic Load Balancers, WAF, access logs.
- A proxy that forwards for the emulator: it would show behaviour the emulator doesn't have.
- **Calling a listener from the Mac:** it needs the emulator restarted with more ports, which loses all data. A separate decision (see below).

## User stories
- **ELB-1:** List load balancers with type, scheme, state, VPC and address.
- **ELB-2:** Open one: listeners with their rules, subnets, security groups, attributes, tags, and which listener answers.
- **ELB-3:** List target groups; open one: settings, targets with health, and the listeners and rules that use it.
- **ELB-4:** See load balancers in the VPC map and on the VPC page; from a blocked VPC delete, open the one in the way.
- **ELB-5:** Create a load balancer (type, scheme, subnets per zone, security groups) with its first listener.
- **ELB-6:** Add, edit and delete listeners.
- **ELB-7:** Add, edit, reorder and delete rules.
- **ELB-8:** Create, edit and delete target groups; register instances or IPs, and deregister them.
- **ELB-9:** Turn deletion protection on and off; delete a load balancer after typing its name.

## API contract (Next.js and Rust, at parity)
ARNs contain `/` and `:`, so they travel in the query string, as for IAM policies.

| Method | Path | AWS operations |
|---|---|---|
| GET / POST | `/elb/load-balancers[?vpc=]` | `DescribeLoadBalancers`; `CreateLoadBalancer` + `CreateListener` |
| GET / DELETE | `/elb/load-balancers/detail?arn=` | One response with listeners, rules, attributes and tags; `DeleteLoadBalancer` |
| PUT | `/elb/load-balancers/protection?arn=` | `ModifyLoadBalancerAttributes` (body `{ enabled }`) |
| POST / PUT / DELETE | `/elb/listeners[?arn=]` | `CreateListener`, `ModifyListener`, `DeleteListener` |
| POST / PUT / DELETE | `/elb/rules[?arn=]` | `CreateRule`, `ModifyRule`, `DeleteRule` |
| PUT | `/elb/rules/priorities?listener=` | `SetRulePriorities` (body `{ order }`: the ARNs of every rule except the default one) |
| GET / POST | `/elb/target-groups[?vpc=][&instance=]` | `DescribeTargetGroups` (`instance`: also `DescribeTargetHealth`, only the groups it is registered in), `CreateTargetGroup` |
| GET / PUT / DELETE | `/elb/target-groups/detail?arn=` | `DescribeTargetHealth`, attributes, users; `ModifyTargetGroup`; `DeleteTargetGroup` |
| POST / DELETE | `/elb/target-groups/targets?arn=` | `RegisterTargets`, `DeregisterTargets` |

`GET /vpc/vpcs/:id` gains `loadBalancers`, and a blocker that belongs to one gains its ARN.

New error codes: `LOAD_BALANCER_NOT_FOUND`, `TARGET_GROUP_NOT_FOUND`, `LISTENER_NOT_FOUND`, `RULE_NOT_FOUND` (404); `LOAD_BALANCER_ALREADY_EXISTS`, `TARGET_GROUP_ALREADY_EXISTS`, `LISTENER_ALREADY_EXISTS`, `PRIORITY_IN_USE`, `TARGET_GROUP_IN_USE`, `LISTENER_NOT_EDITABLE`, `RULE_NOT_EDITABLE`, `DEFAULT_RULE`, `RULES_CHANGED`, `TOO_MANY_RULES` (409). `DELETION_PROTECTED` is reused.

## Build plan
1. **Measure the Rust SDK first** (`aws-sdk-elasticloadbalancingv2`). Done: 22 s and 1 GB on this Mac, so it needs no special profile.
2. Both APIs: `web/src/server/elb`, `backend/crates/elb`. Rule conditions and actions are validated by the same rules on both sides.
3. Parity steps in `scripts/api-parity.py`. They compare what the emulator holds, read only, and then make their own VPC and load balancers. Deleting a VPC is only ever tried on that one, never on the user's. They also give **the VPC delete fix of Epic 7 its missing regression step** (delete refused, nothing touched, while a load balancer exists): no API could create a load balancer before.
4. UI: `web/src/features/elb`, pages `/ec2/load-balancers` and `/ec2/target-groups` (and their detail pages), under EC2 in the side nav, as on AWS.
5. VPC map and tab, the VPC delete link, and the instance page.
6. Add a load balancer, a target group and a listener to `infra/terraform-example`. `make tf-apply` then takes about 1 minute longer.
7. Checks: as in the earlier epics, with browser tests **on both APIs**, and requests sent to a real listener to check what the rule list says.

## Milestones
| Milestone | Stories | Done when |
|---|---|---|
| M1: See | ELB-1 to ELB-4 | A load balancer made by Terraform shows with its rules, targets and place in the VPC map |
| M2: Manage | ELB-5, ELB-6, ELB-8, ELB-9 | A load balancer with listener and target group can be created and deleted from the console |
| M3: Rules | ELB-7 | Rules can be written and reordered, and the listener answers in that order |

## Built (M1)
- **Load balancers** (`/ec2/load-balancers`, `/view?arn=`): list; page with listeners, rules in plain words and in order, which listener answers, the command to call it, network, attributes and tags.
- **Target groups** (`/ec2/target-groups`, `/view?arn=`): list; page with targets and health, the rules that use it, health check, attributes and tags.
- **VPC:** load balancers on the map (a square, in each of their subnets), a Load balancers tab, and a link from the blocked delete dialog.
- **EC2:** the target groups of an instance, on its Network tab.
- **Terraform example:** a load balancer, target group, listener and rule.

## Built (M2)
- **Create load balancer** (`/ec2/load-balancers/create`): type, scheme, VPC, a subnet per zone, security groups, and the first listener with its action. Every wrong field says what is wrong, until it is changed.
- **Load balancer page:** add, edit and delete listeners (forward with weights, fixed response, redirect); deletion protection; delete, naming the target groups that stay. Only target groups that fit are offered: same VPC, right protocol, no other load balancer.
- **Target groups:** create, edit the health check, register running instances or IP addresses, deregister, delete (disabled while a rule uses it).
- **Parity:** 662 steps. The VPC delete protection is tested for good: with the protection removed on purpose, three of them fail.

## Built (M3)
- **Rules on the load balancer page:** add (conditions, action, optional priority), edit, delete, and move up and down. The new order counts at once.
- **Conditions:** path, host, HTTP header, method, query string and source IP, with several values each.
- Checked against the **real listener**: every rule written in the browser test is called, before and after each reorder and edit.
- **Parity:** 754 steps.

## Decision left to the user: reaching listeners from the Mac
Publishing a small port range (`EMULATOR_LISTENER_PORT_RANGE`, off by default, for example `ELB_PORTS=9400-9409 make emulator-restart`) would allow a "Send a request" panel that shows the real answer. It means **one emulator restart, which loses all data**. It is not part of this epic unless asked for, and nothing above depends on it.
