An **instance type** fixes how much CPU, memory, network and local storage an EC2 instance gets. Picking the right family is the first compute decision the exam asks about, and changing it later is the simplest way to scale up or down.

## Reading the name

Take `m7gd.xlarge`:

| Part | Here | Means |
|---|---|---|
| Series | `m` | The family: general purpose |
| Generation | `7` | Higher is newer, and usually better value |
| Options | `g`, `d` | `g` Graviton (Arm), `d` local instance store disks |
| Size | `xlarge` | From `nano` and `micro` up to sizes such as `48xlarge`, or `metal` for the whole bare server |

Other option letters you will meet: `a` AMD, `i` Intel, `n` faster network and EBS, `e` extra memory or storage, `z` high CPU frequency, `flex` (a cheaper type that gives full CPU most of the time).

Within one family, each size up roughly doubles vCPUs, memory and price. So `m7g.2xlarge` costs about twice `m7g.xlarge`.

## The families

| Category | Series | Choose it for |
|---|---|---|
| General purpose | `M`, `T` | Web and app servers, small databases: a balance of CPU and memory |
| Compute optimized | `C` | CPU-bound work: batch processing, video encoding, game servers, scientific models |
| Memory optimized | `R`, `X`, `U`, `z` | Large in-memory data: caches, in-memory databases, real-time analytics |
| Storage optimized | `I`, `D`, `H` | High, sustained IOPS or throughput on local disks: NoSQL databases, data warehouses, HDFS |
| Accelerated computing | `P`, `G`, `Inf`, `Trn`, `F` | GPUs and AI chips: model training (`P`, `Trn`), inference (`Inf`, `G`), graphics (`G`) |
| HPC optimized | `Hpc` | Tightly coupled simulations at scale |

**Trap:** a question that says "the application needs fast local disks for a temporary scratch space" points to a type with instance store (a `d` option or the `I` series), not to a larger EBS volume.

## Burstable instances (T)

`T` instances give a **baseline** share of a CPU and earn **CPU credits** while they run below it. Above the baseline they spend credits.

- **Unlimited** mode (the default for `T3`, `T3a`, `T4g` and newer): the instance can burst for as long as it needs, and you pay extra for CPU used beyond what credits cover.
- **Standard** mode (the default for the older `T2`): when credits run out, the instance drops to its baseline.

T instances suit work that is mostly idle with short peaks: small web servers, dev environments. A workload that runs at high CPU all day costs less on an `M` or `C` instance than on a T instance paying for surplus credits.

## Graviton

Types with a `g` option run on AWS Graviton, AWS's own Arm processors. AWS says they cost up to 20% less than comparable x86 instances and use less energy. The catch: the software must run on Arm (64-bit Arm builds of the OS, the runtime and any native libraries). Interpreted and JVM code usually moves with little or no change.

**Trap:** an AMI is built for one architecture. An x86 AMI can't launch on a Graviton type, and the other way round.

## Changing the type: vertical scaling

To give an instance more power, **stop it, change its type, and start it** again. An EBS-backed instance keeps its volumes and its private IP. An instance store disk is lost on stop. The new type must be compatible: the same architecture, and the drivers the type needs.

Vertical scaling has two limits the exam likes: it means **downtime** while the instance is stopped, and it stops at the largest size. Horizontal scaling (more instances behind a load balancer) has neither problem; it's unit 5.

```tryit
{
  "title": "Choose a type, then resize the instance",
  "href": "/ec2/launch",
  "steps": [
    "Name the instance `course-web`. Open the **Instance type** list: it offers common families such as `t3`, `m6i`, `c6i`, `r6i` and their Graviton twins (`t4g`, `m7g`, `c7g`, `r7g`), with vCPUs and memory for each.",
    "In **Image**, type `arm64` in the filter and choose an Amazon Linux 2023 arm64 image. The **Instance type** box now says *Types that run arm64 images* and lists only Graviton types, and says that `t3.micro` can't run this image. Clear the filter and choose the image marked **(latest)** again: that one is x86.",
    "Keep `t3.micro` and press **Launch instance**. The instance's page opens; wait until its **State** is running.",
    "**Change type** is greyed out: a running instance can't change type. Press **Stop**, and wait for the state to become stopped.",
    "Press **Change type**, choose `t3.small` and press **Change type** in the dialog. Then press **Start**: the summary shows the new **Type**."
  ],
  "note": "The emulator keeps the instance's state and type as AWS does, and refuses a type change while the instance runs. It never boots a machine, so nothing actually runs on the bigger type."
}
```
