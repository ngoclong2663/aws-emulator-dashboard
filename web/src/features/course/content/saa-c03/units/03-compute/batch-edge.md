Not every compute problem is "run a server in a Region". Some are many jobs to queue and run; some need AWS compute in your own building or next to mobile users. The exam names a service for each.

## AWS Batch

**AWS Batch** runs batch jobs at any scale without you managing a scheduler or a cluster. You submit **jobs** (a container image and a command) to a **job queue**; Batch starts the right amount of compute in a **compute environment**, runs the jobs, and scales back to zero when the queue is empty.

| Part | What it does |
|---|---|
| Job definition | The container image, vCPUs, memory, retries, timeout |
| Job queue | Holds submitted jobs, with a priority; one queue can feed several compute environments |
| Compute environment | **Managed**: EC2 On-Demand, **EC2 Spot**, **Fargate** or Fargate Spot, or EC2 on an EKS cluster. Unmanaged: instances you run |

Features the exam can name:

- **Array jobs**: one submission fans out into up to 10,000 child jobs, for example one per input file.
- **Dependencies**: a job starts only after others finish.
- **Multi-node parallel jobs**: one job across several EC2 instances, for tightly coupled HPC (with a cluster placement group).
- No runtime limit by default. That's the difference from Lambda, whose functions stop at a timeout.

**Batch or Lambda?** Short, event-driven tasks that fit within a function's timeout and memory: Lambda. Long-running jobs, large memory or GPUs, jobs that need a queue with priorities, or big fan-out batch work: Batch. And Batch with Spot is the usual "MOST cost-effective" answer for interruptible batch processing that would otherwise need a self-managed fleet.

**Trap:** an answer that writes a scheduler on EC2 (cron, a queue poller, scaling scripts) to run nightly container jobs has more operational overhead than Batch.

## Compute closer to the user

| Service | Where the compute runs | Choose it when |
|---|---|---|
| Region | AWS data centres, several AZs | The default |
| **Local Zones** | AWS-run sites in large metro areas, attached to a parent Region | Single-digit millisecond latency to users in that city: media production, gaming, local data residency (unit 1) |
| **Wavelength** | Wavelength Zones inside telecom providers' networks | Ultra-low latency for devices on that carrier's mobile network |
| **Outposts** | AWS racks installed in **your** data centre, run by AWS | Low latency to on-premises systems, local data processing, or data that must stay on site, with the same AWS APIs and tools |

## AWS Outposts

An **Outpost** is AWS infrastructure delivered to and installed in your data centre, connected back to its parent Region. You run EC2, EBS, ECS, EKS, RDS and other services on it with the same console, APIs and tools as in the Region; AWS monitors, patches and replaces the hardware.

- Choose it for workloads that need **very low latency to on-premises systems** (a factory floor, a trading system), **local data processing**, or **data residency** where data must not leave the site.
- It needs a reliable link to the Region: it's managed from there.
- You are responsible for the physical site: power, network, physical security. That's where the shared responsibility line moves.
- Form factors: 42U **racks** (a second generation since 2025). AWS has stopped selling Outposts **servers** (1U and 2U) to new customers; older material still offers them for small sites.

**Trap:** Outposts is AWS hardware on your site running AWS services. *VMware Cloud on AWS* (unit 15) is the reverse: your VMware stack running on AWS hardware in a Region.

## AWS Wavelength

**Wavelength** places AWS compute and storage inside telecom providers' networks. Traffic from a phone or a connected device on that network reaches your application without leaving the carrier's network for the internet. You extend a VPC into a Wavelength Zone with a subnet there, and a **carrier gateway** connects it to the carrier's network.

Choose it for interactive mobile applications that need the lowest latency over the mobile network: game streaming, AR and VR, connected vehicles, live video analytics. Many exam questions describe it as "5G edge", the way AWS first sold it.

**Trap:** "users in one metro area, over any connection" points to a Local Zone; "devices on a mobile carrier's network" points to Wavelength; "inside our own data centre" points to Outposts. CloudFront (unit 11) caches content at the edge, but doesn't run your EC2 instances there.
