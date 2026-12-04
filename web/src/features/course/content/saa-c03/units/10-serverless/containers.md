A **container** packages an application with everything it needs to run, so it behaves the same on a laptop, in a test environment and in production. AWS splits running containers into three decisions: where images are stored (**ECR**), what orchestrates them (**ECS** or **EKS**), and what compute they run on (**EC2** or **Fargate**).

## Amazon ECR

**Elastic Container Registry** stores container images, private (with IAM and repository policies) or public (ECR Public).

- **Image scanning**: basic scanning for known vulnerabilities on push, or **enhanced scanning** with Amazon Inspector, continuously, including language packages.
- **Lifecycle policies** expire (or archive) old images automatically: "keep the last 10 tagged images".
- **Replication** across Regions and accounts, so each Region pulls locally.
- **Pull through cache** keeps copies of images from public registries (Docker Hub, ECR Public, Quay, GitHub and more) in your own registry.
- Tags can be made **immutable**, so a tag always means the same image.

## ECS or EKS

| | **Amazon ECS** | **Amazon EKS** |
|---|---|---|
| What | AWS's own container orchestrator | Managed **Kubernetes**: AWS runs the control plane across AZs |
| Learning curve | Simple, deeply tied to AWS (IAM, ALB, CloudWatch) | Kubernetes skills and tools (kubectl, Helm) |
| Choose it when | You want the simplest managed way to run containers on AWS | You already use Kubernetes, need its ecosystem, or want to stay portable across clouds and on premises |
| Control plane cost | None | Per cluster per hour |

**ECS terms:** a **task definition** describes containers (image, CPU, memory, ports, environment, secrets, IAM roles); a **task** is a running copy; a **service** keeps a number of tasks running, replaces failed ones, registers them with a load balancer, and scales them with Application Auto Scaling; a **cluster** groups them.

Two IAM roles, often confused:

| Role | Used by | For |
|---|---|---|
| **Task role** | Your application's code in the container | Reading S3, writing DynamoDB: what the app may do |
| **Task execution role** | The ECS agent | Pulling the image from ECR, sending logs to CloudWatch, fetching secrets for the task definition |

**Trap:** "the container can't read the S3 bucket" is fixed in the **task role**; "the task fails to start because it can't pull the image" is the **task execution role**.

## EC2 or Fargate

| | EC2 capacity | **AWS Fargate** |
|---|---|---|
| You manage | Instances: AMI, patching, scaling the cluster, packing tasks onto them | Nothing below the task: you give CPU and memory per task |
| Pay for | The instances, used or not | Each task's vCPU, memory and storage per second |
| Choose it for | GPUs, special instance types, steady high utilization, Savings Plans or Reserved Instances on the hosts | The least operational overhead, spiky or small workloads |

- Fargate works with **ECS and EKS**. **Fargate Spot** (ECS only) runs interruptible tasks at a discount, with a two-minute warning.
- An ECS Fargate task can have up to 32 vCPU since June 2026 (16 before), and 20 GiB of ephemeral storage, up to 200 GiB.
- **ECS Managed Instances** (2025) sit in between: EC2 instances that ECS chooses, patches and scales for you.
- For EKS, **managed node groups** and **EKS Auto Mode** (2024) take most of the node work off you too.

**Trap:** "run containers with the LEAST operational overhead, without managing servers" is ECS (or EKS) on **Fargate**. Running containers on EC2 instances you manage yourself is the opposite.

## Containers outside AWS Regions

| Option | What |
|---|---|
| **ECS Anywhere** | Register your own servers or VMs, on premises or elsewhere, as ECS capacity (the *external* launch type). The control plane stays in AWS |
| **EKS Hybrid Nodes** | Your on-premises machines join an EKS cluster whose control plane AWS runs |
| **EKS Anywhere** | Create and run Kubernetes clusters **entirely on your own infrastructure** (VMware vSphere, bare metal, Nutanix), with no link to AWS needed. Now positioned for disconnected and air-gapped sites; AWS support is a paid subscription |
| **EKS Distro** | The open-source Kubernetes distribution that EKS uses, with the same versions and patches, to run yourself anywhere, with no AWS management or support |

**Trap:** "manage on-premises containers from the ECS console" is ECS Anywhere. "Run Kubernetes on premises with no connection to AWS" is EKS Anywhere. "The same Kubernetes build as EKS, managed entirely by us" is EKS Distro.

## App Runner

**AWS App Runner** ran a web container or source repository with one command. On 31 March 2026 AWS announced that it's **closed to new customers** and in maintenance: existing customers can keep using it, with no new features. AWS points new users to **ECS Express Mode**, which creates an ECS service on Fargate with a load balancer and scaling from one call. Older material still offers App Runner as the simplest answer; for a new application today, read it as ECS on Fargate.
