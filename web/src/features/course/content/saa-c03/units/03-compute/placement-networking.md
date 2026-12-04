Where instances sit relative to each other, and how they connect to the network, decide their latency, their throughput and what fails together. This lesson covers placement groups, network interfaces, public addresses and the high-performance network options.

## Placement groups

By default EC2 places instances to spread risk. A **placement group** tells it what you want instead.

| Strategy | Placement | For | Limit |
|---|---|---|---|
| **Cluster** | Close together, in **one AZ** | Lowest latency and highest throughput between instances: HPC, tightly coupled jobs | One AZ, so one AZ failure stops them all |
| **Partition** | Groups of instances (partitions) on separate racks | Large distributed systems that know about racks: HDFS, HBase, Cassandra, Kafka | 7 partitions per AZ; no instance limit beyond your account's |
| **Spread** | Each instance on its own rack | A few critical instances that must not fail together | **7 running instances per AZ** per group |

Inside a cluster placement group, a single network flow between instances can reach 10 Gbps, against 5 Gbps outside one.

**Trap:** cluster means *performance*, spread means *availability* for a handful of instances, partition means *availability at scale* for software that can use the partition number. A question with "hundreds of instances" and "rack failures must not affect all replicas" is partition; with "lowest network latency between nodes", cluster.

Launch all instances of a cluster group at once, with one type, so EC2 can find room for all of them together. Adding later can fail with an *insufficient capacity* error.

## Elastic network interfaces

An **ENI** is a virtual network card: private IPs, an optional public IP or Elastic IP, security groups, a MAC address. Every instance has a primary ENI, which can't be detached.

A **secondary ENI** can be detached and attached to another instance **in the same AZ**, and its addresses go with it. That's a classic low-cost failover: move the interface from a failed instance to a standby, and clients keep using the same IP. An instance with interfaces in two subnets can also act as an appliance between them, or keep management traffic apart.

## Public addresses and Elastic IPs

| Address | Kept on stop/start? | Notes |
|---|---|---|
| Auto-assigned public IPv4 | No: a new one after each start | Given by the subnet's setting, or chosen at launch |
| **Elastic IP** | Yes, until you release it | A static public IPv4 you own in a Region; move it between instances or interfaces |
| Private IPv4 | Yes | Released only when the instance terminates |

- An account can hold **5 Elastic IPs per Region** by default (a quota you can raise).
- **Every public IPv4 address is billed**, $0.005 an hour, attached or idle, Elastic or auto-assigned, since February 2024. Older material says an Elastic IP attached to a running instance is free; that's no longer true.
- Prefer a load balancer or a DNS name over Elastic IPs when you can: needing many static IPs is usually a design smell. IPv6 addresses carry no such charge.

**Trap:** "the instance's public IP changes after a restart, and partners allow-list it" asks for an Elastic IP (or a Network Load Balancer with static addresses, unit 5).

## Enhanced networking, ENA and EFA

| Option | What it gives | When |
|---|---|---|
| **ENA** (Elastic Network Adapter) | Enhanced networking with SR-IOV: up to 100 Gbps on supported types, lower latency and jitter. Current instance types use it by default | Any network-heavy workload |
| **EFA** (Elastic Fabric Adapter) | ENA plus **OS-bypass**: HPC and ML libraries (MPI, NCCL) talk to the network card directly, skipping the kernel | Tightly coupled HPC and distributed ML training at scale |

EFA's OS-bypass works on Linux and stays inside one AZ, so it goes together with a **cluster placement group**.

**Trap:** "ENA" answers "more bandwidth"; "EFA" answers "MPI", "tightly coupled HPC" or "inter-node communication for distributed training". An answer that adds more ENIs doesn't add bandwidth per flow.

## HPC on AWS, in one picture

A tightly coupled simulation: compute-optimized or HPC instances with EFA, in a cluster placement group, reading from FSx for Lustre (unit 4), started by AWS Batch or AWS ParallelCluster. A loosely coupled one (each task independent, like rendering frames): many Spot instances over several AZs, fed by a queue.
