Running many resources by hand doesn't scale and isn't repeatable. This lesson covers the managed tools for operating servers (**Systems Manager**), describing infrastructure as code (**CloudFormation**), letting other teams deploy approved stacks (**Service Catalog**), and tracking licences (**License Manager**). It also explains what happened to **Proton**.

## Systems Manager

**Systems Manager** operates EC2 instances, on-premises servers and other machines that run the **SSM Agent** and have an instance profile (or a hybrid activation) allowing it. Those machines become **managed nodes**.

| Capability | Use it for |
|---|---|
| **Session Manager** | A shell on an instance with **no SSH key, no bastion host and no inbound port**. Access is controlled by IAM, and sessions can be logged to S3 or CloudWatch Logs |
| **Run Command** | Run a script or command on many instances at once, chosen by tag |
| **Patch Manager** | Scan and install OS patches on a schedule, with patch baselines |
| **Automation** | Runbooks for common tasks: create an AMI, restart a service, remediate a Config finding |
| **State Manager** | Keep instances in a defined state (agent installed, setting applied) |
| **Parameter Store** | Configuration values and secrets under a path (`/app/prod/db-url`). Standard tier: free, up to 10,000 parameters of 4 KB. Advanced tier: charged, 8 KB, parameter policies such as expiry |
| **Inventory** | Collect installed software and configuration from instances |

Instances in private subnets with no internet access reach Systems Manager through **VPC interface endpoints** (`ssm`, `ssmmessages`, `ec2messages`).

**Trap:** "administrators need shell access to private instances without opening port 22 or running a bastion" is **Session Manager**, not a bastion host in a public subnet.

## CloudFormation

**CloudFormation** creates and updates a **stack** of resources from a **template** (YAML or JSON). The same template builds the same environment every time.

- **Change sets** preview what an update will add, change or replace before you run it.
- **Drift detection** finds resources that were changed outside CloudFormation.
- **StackSets** deploy one template to many accounts and Regions, for example a baseline in every account of an organization.
- **`DeletionPolicy`** (`Retain` or `Snapshot`) keeps a database or bucket when its stack is deleted.
- If an update fails, CloudFormation **rolls back** to the last working state.
- Values can come from Parameter Store or Secrets Manager at deploy time, so secrets stay out of the template.

**Trap:** "deploy the same baseline (roles, Config rules, a CloudTrail trail) to every new account automatically" is **StackSets** with automatic deployment to the organization, or Control Tower, not a script run by hand.

## Service Catalog

**Service Catalog** lets administrators publish approved **products** (CloudFormation or Terraform templates) in **portfolios**. Users in other teams launch them self-service, without permissions to create the resources directly.

- A **launch constraint** names an IAM role that Service Catalog uses to create the resources, so the user needs only permission to launch the product.
- Portfolios can be shared with other accounts or the whole organization.
- Template parameters can be limited, for example to small instance types.

**Trap:** "developers must create only approved, tagged and compliant environments, and must not get broad IAM permissions" is Service Catalog with launch constraints.

## Proton: support has ended

**AWS Proton** let platform teams publish templates that developers used to deploy services. AWS stopped new sign-ups on 7 October 2025 and **ended support on 7 October 2026**. CloudFormation stacks it deployed keep running. AWS suggests CloudFormation with Git sync, CodePipeline, or GitHub Actions instead. Proton is still in the exam guide's list, so recognise the name; for a new design today, the answer is CloudFormation or Service Catalog.

## License Manager

**License Manager** tracks software licences that you bring (Microsoft, Oracle, SAP and others) against rules you define: count by vCPU, core or instance, with **hard limits** that block a launch or **soft limits** that alert. It works across an organization, with EC2 Dedicated Hosts, and with RDS for Oracle and Db2.

**Trap:** "prevent launching instances that would exceed our purchased Windows Server licences" is License Manager with a hard limit.

```tryit
{
  "title": "Parameter Store: a public parameter and versions",
  "href": "/ssm",
  "steps": [
    "Under **Public parameters**, keep the name `/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64` and press **Look up**. Launch templates and CloudFormation can read the latest AMI ID this way instead of hard-coding it.",
    "Press **Create parameter**. Set **Name** to `/course/ops/log-level`, **Type** to String, **Tier** to Standard and **Value** to `info`. Press **Create parameter**.",
    "Open the parameter, press **Edit**, change the value to `debug` and press **Save changes**.",
    "**History** now shows two versions. An application can read a fixed one as `/course/ops/log-level:1`."
  ],
  "note": "Parameter Store behaves as on AWS here, versions included. The public parameter's value comes from the emulator, not from AWS's current AMI list."
}
```
