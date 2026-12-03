# Elastic Load Balancing (ELBv2) in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-30) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. In one minute
A **load balancer** receives traffic and passes it to **targets**. An **Application Load Balancer** (ALB) understands HTTP; a **Network Load Balancer** (NLB) works on TCP and UDP connections.

- A **listener** waits on one port and protocol.
- An ALB listener has **rules**, tried by **priority** (lowest first). Each has **conditions** (path, host, header, method, query string, source IP) and an action: **forward** to a target group, **redirect**, or a **fixed response**. The **default rule** answers the rest.
- A **target group** holds the targets (instances or IPs) and their **health check**. It belongs to a VPC.

```text
client → load balancer → listener :80 → rule /api/* → target group → targets
                                      → default rule
```

## 2. How the API works
Query protocol with XML responses, like IAM, under the service name `elasticloadbalancing` (CLI: `elbv2`). Everything is identified by **ARN**.

Deleting a load balancer deletes its listeners and rules. Its target groups stay, and a target group can't be deleted while a listener or rule uses it.

## 3. What AWS Emulator gives you
- **Fidelity:** about **90%** of ELBv2 checks pass.
- **Listeners are real; forwarding isn't.** The load balancer answers HTTP requests, but never reaches a target.

| Area | Result (measured) |
|---|---|
| Create | ALB: two subnets in two Availability Zones, as on AWS. NLB: one subnet is enough. `provisioning` → `active` within 2 s. Creating the same one again returns the existing one |
| Internet-facing | Refused without an internet gateway (`InvalidSubnet`) |
| `DNSName` | **`127.0.0.1:<port>`**, a random port **inside the emulator container**. Each load balancer has its own |
| **Fixed responses and redirects** | **Really answer** (status, body, `Location`) |
| **Rules** | All six condition types work: path, host, header, method, query string, source IP. Priorities are respected, and wildcards work |
| **Case** | Path: case counts, and host: it doesn't, as on AWS. **Header and query values: case counts here, but AWS ignores it** ([AWS documentation](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/rule-condition-types.html)) |
| Rule limits | As on AWS: 100 rules on a load balancer (`TooManyRules`), 5 values and 6 wildcards in a rule, one path, host, method and source IP condition, priorities up to 50,000 |
| **Condition values** | **Almost unchecked**: the emulator takes a path with spaces, a host with a port, a lowercase method, a header without a name, and a rule with **no conditions at all** (it matches everything). Only source IPs are checked. The console enforces AWS's rules |
| Reordering | `SetRulePriorities` is all or nothing, and rules can swap. It also takes rules of two listeners at once |
| Editing a rule | Conditions and actions can change separately. The default rule can't be changed through its own ARN (`OperationNotPermitted`): change its listener |
| Regular expressions, transforms | Stored and returned |
| **Several listeners** | **Only the one with the lowest port number answers**, whatever the order they were created in (ALB with HTTP, NLB with TCP). The others can't be reached. An HTTPS listener shares the port: HTTP requests go to the HTTP listener, HTTPS requests to the HTTPS one |
| **Forward** | **Never reaches a target.** 503 at first and for an empty group, then 502 within a few seconds once the group has targets |
| Target health | `unused` until a listener uses the group, then always `unhealthy`: `Target.Timeout` behind an ALB, `Target.FailedHealthChecks` behind an NLB. Within a second for a target added later; after **60 s** as `initial` for one that was there before the listener. A deregistered target is `draining`, and a terminated instance disappears from its groups |
| Targets | Refused: unknown instances, instances of another VPC, public and loopback IPs, IPs outside the VPC. All or nothing: one wrong target fails the call. Deregistering one that isn't there succeeds |
| Target groups | Refused: a bad name or health check, a TCP group on an HTTP listener (`IncompatibleProtocols`), a group that serves another load balancer (`TargetGroupAssociationLimit`) |
| Editing a listener | Keeps its other rules |
| NLB | Answers HTTP too: 502 or 503, like an ALB. A real NLB doesn't speak HTTP |
| HTTPS | Needs a certificate; an imported self-signed one works, and the listener really answers |
| Used port | `DuplicateListener`; an identical listener is returned instead |
| Times | In microseconds (AWS: milliseconds) |
| Rule errors | Used priority → `PriorityInUse`. Bad status code → `ValidationError`. The default rule can't be deleted. Unlike load balancers and target groups, a missing rule is an error when deleted (`RuleNotFound`) |
| Weighted forward | Stored and returned |
| Deletion protection | Enforced (`OperationNotPermitted`) |
| Missing resources | A well-formed ARN → `LoadBalancerNotFound`, `TargetGroupNotFound` or `ListenerNotFound`; anything else → `ValidationError`. **Deleting a missing load balancer or target group succeeds** |
| **Accepted here, refused by AWS** | A target group in a VPC that doesn't exist, or in another VPC than its load balancer; a stopped instance as a target; a TCP listener on an ALB; an HTTP listener, path rules and fixed responses on an NLB; weights over 999; any content type. **The console checks these itself** |
| Redirect loop | Refused when nothing changes (`InvalidLoadBalancerAction`), but **accepted when the listener's own port is named**. The console refuses both |
| Network interfaces | One per subnet. They keep the subnets, security groups and VPC from being deleted |
| IAM | `elasticloadbalancing:DescribeLoadBalancers` is never checked (see [iam.md](iam.md)) |
| Terraform | `aws_lb`, `aws_lb_target_group`, `aws_lb_listener`, `aws_lb_listener_rule` and `aws_lb_target_group_attachment` apply, re-plan with **no changes**, and destroy. `aws_lb` takes 1 minute: the provider waits before it checks |
| Lambda targets (Terraform, 2026-12-03) | A `target_type = "lambda"` group, its `aws_lambda_permission` for `elasticloadbalancing.amazonaws.com` and the attachment apply, re-plan with no changes and destroy, on an internet-facing and an internal ALB, with path rules beside an instance group. One function in a group per load balancer. Requests to them weren't tried (forwarding never reaches a target, above). The ALB's `dns_name` is `127.0.0.1:<port>` |

## 4. Using it
```bash
LB=$(aws elbv2 create-load-balancer --name web --scheme internal --subnets $S1 $S2 --query 'LoadBalancers[0].LoadBalancerArn' --output text)
aws elbv2 create-listener --load-balancer-arn $LB --protocol HTTP --port 80 \
  --default-actions 'Type=fixed-response,FixedResponseConfig={StatusCode=404,ContentType=text/plain,MessageBody=nothing here}'
```

The listener's port is inside the container, so call it from there. The console's load balancer page shows the command:

```bash
docker exec aws-emulator-9297 curl -si http://127.0.0.1:<port>/
```

To call it from the Mac, the emulator must be started with `EMULATOR_LISTENER_PORT_RANGE` and those ports published. That is a restart, which **loses all data**.

## 5. Practical rules
1. Use it to check **routing decisions**: give each rule a fixed response that names it, and send requests.
2. Test one listener per load balancer, or know that the lowest port answers.
3. Test header and query rules with the same case as the rule: the emulator is stricter than AWS there.
4. Don't wait for healthy targets, and don't read a 502 as your app's fault.
5. To run your app behind a proxy locally, use a real one (nginx, Traefik).
6. In Terraform, add `elbv2` to the provider's `endpoints`.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Elastic Load Balancing user guide](https://docs.aws.amazon.com/elasticloadbalancing/), [rule conditions](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/rule-condition-types.html) and [quotas](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-limits.html)
- Our probe scripts (AWS CLI v2, Terraform), 2026-11-30
