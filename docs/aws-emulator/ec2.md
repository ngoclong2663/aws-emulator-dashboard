# Amazon EC2 in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-11-27) in Docker on macOS, with the AWS SDK for JavaScript v3 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. In one minute
EC2 runs virtual machines (**instances**) from machine images (**AMIs**), with an **instance type** (CPU and memory), in a **subnet**, behind **security groups**, reachable with a **key pair**, with **EBS volumes** for disks. **Launch templates** save launch settings for reuse (for example by Auto Scaling).

## 2. What AWS Emulator gives you
- **Fidelity:** 1,298 of 1,816 EC2-only checks pass (**about 72%**). Failures: many less-used operations are stubs, error details differ, network interfaces and IPAM are weak.
- **Instances are realistic records. No virtual machine ever runs.**

| Area | Result (measured) |
|---|---|
| AMIs | `DescribeImages` lists Amazon images; the public parameter `/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64` returns an AMI ID, and so does `…-arm64` (a `t4g.small` started from it through Terraform, 2026-12-03) |
| Instance types | `DescribeInstanceTypes` has real specs (`t3.micro`: 2 vCPU, 1,024 MiB) |
| Key pairs | Create (with fingerprint), delete |
| `RunInstances` | `pending` → **`running` in about 2 s**, with a private IP from the subnet (`172.31.0.4` in the default VPC, `10.30.0.4` in a Terraform VPC) and a public IP (`54.0.0.x`) |
| Status checks | `DescribeInstanceStatus`: `running`, system `ok`, instance `ok` |
| Stop / start / terminate | Correct state sequence (`stopping` → `stopped`; `shutting-down` → `terminated`). The public IP is released on stop, as on AWS |
| Change instance type | `t3.micro` → `t3.small` while stopped works |
| EBS volumes | Create and attach (`attaching`) work |
| Launch templates | Create works (version 1) |
| Console output | A **synthetic** Linux boot log (kernel, systemd, cloud-init lines). It isn't from a real boot |
| **SSH / network** | **Nothing listens**: port 22 on the instance IP is closed |
| **User data** | **Never runs**: the boot log doesn't show it, and there's no machine to run it |
| **Launches AWS refuses** | **Accepted by the emulator:** an unknown AMI, a subnet that doesn't exist (the instance then has no VPC), a root volume smaller than the image, and a type of another architecture. The console checks these itself |
| Launches the emulator refuses | Unknown type, key pair or security group; a group of another VPC; a count of 0 |
| Actions on several instances | All or nothing: one unknown ID fails the whole call |
| Starting a running instance, stopping a stopped one | Succeeds, changes nothing. Rebooting a stopped one, or acting on a terminated one → `IncorrectInstanceState` |
| Changing the type | Stopped instances only. A type of another architecture is accepted, and the instance's architecture changes with it |
| Termination protection | Enforced (`OperationNotPermitted`) |
| Missing instance | `InvalidInstanceID.NotFound` in some calls, `.Malformed` in others, for the same well-formed ID |
| Missing launch template | A deleted one → `InvalidLaunchTemplateId.NotFound`; an ID the emulator never issued → `.Malformed` |
| Key pairs | RSA and ED25519, PEM and PPK. Deleting a missing one succeeds |
| Launch templates, continued | Versions inherit from a source version; launching from a version, and overriding its settings, work |
| Catalogue | 73 Amazon images (20 match `al2023`) and 1,437 instance types |
| Terraform `aws_instance` | Created and stable (no drift) with provider 5.x |

## 3. Using it
```bash
AMI=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value --output text)
aws ec2 run-instances --image-id $AMI --instance-type t3.micro --count 1
aws ec2 describe-instances --query 'Reservations[].Instances[].[InstanceId,State.Name,PrivateIpAddress]'
```

## 4. Practical rules
1. Use the emulator to check **what** your code launches (type, AMI, subnet, security groups, tags, launch templates), not **whether it works** on the machine.
2. Run your app's processes locally (Docker Compose) and point them at the emulator for S3, SQS, DynamoDB and the rest.
3. A launch that works here can still fail on AWS: check the image, subnet, volume size and architecture (the console's form does).
4. Don't wait for user data or for SSM agents to report in: nothing boots.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon EC2 user guide](https://docs.aws.amazon.com/ec2/latest/userguide/)
- Our probe scripts (JS SDK v3, AWS CLI v2, Terraform), 2026-11-27 and 2026-11-30
