An instance starts from an image, configures itself at boot, and then runs, stops, hibernates or terminates. Each step has a behaviour the exam tests: what survives, what runs again, what you pay for.

## Configuring at boot: user data

**User data** is a script (or cloud-init directives) passed at launch. By default it runs **once, at the first boot, as root**. It's the usual way to install packages, pull the application and register it, so that every new instance in an Auto Scaling group configures itself.

- At most **16 KB**, before base64 encoding.
- Changing user data of an existing instance requires stopping it, and the script still won't run again unless you configure it to.
- Heavy setup at boot makes scaling slow. Bake what you can into a custom **AMI** (a "golden image") and keep user data for the last steps, such as reading settings. That trade-off is the classic answer to "new instances take 20 minutes to become ready".

## Instance metadata

From inside an instance, `http://169.254.169.254` serves the **instance metadata service** (IMDS): the instance ID, its AZ, its user data, and the **temporary credentials of its IAM role**.

- **IMDSv2** requires a session token obtained with a `PUT` request first. That blocks many server-side request forgery attacks that could read the role's credentials through a vulnerable app.
- Console Quick Start launches default to IMDSv2 only (since November 2023), and since March 2024 an account can make IMDSv2 the default for its new launches. Otherwise an instance accepts both versions. **Trap:** "MOST secure" metadata access means requiring IMDSv2.
- Applications on EC2 get AWS credentials from the **instance profile** (its role), never from access keys stored on the disk.

## States and what they cost

| State | Billed for compute? | EBS volumes | Instance store | Public IPv4 |
|---|---|---|---|---|
| Running | Yes | Kept | Kept | Kept |
| Stopped | No (EBS storage still billed) | Kept | **Lost** | Released (an Elastic IP stays) |
| Hibernated | No (EBS storage still billed) | Kept, RAM saved on the root volume | **Lost** | Released (an Elastic IP stays) |
| Terminated | No | Root deleted by default; other volumes kept by default | Lost | Released |

- A **reboot** keeps everything, instance store included.
- **Termination protection** stops an accidental terminate from the console or API. It doesn't stop a shutdown from inside the OS that's set to terminate, nor an Auto Scaling group scaling in.
- "Delete on termination" decides per volume whether it goes with the instance: true for the root volume by default, false for volumes attached later.

## Hibernation

**Hibernation** saves the RAM to the EBS root volume, then stops the instance. On start, the RAM is restored: processes, caches and open state come back, much faster than a cold boot plus warm-up.

Requirements:

- Turned on **at launch** (it can't be added later).
- The root volume is EBS, **encrypted**, and large enough to hold the RAM.
- RAM under 150 GiB on Linux (at most 16 GiB on Windows), on a supported family.
- An instance can stay hibernated **at most 60 days**.
- Not for instances in an Auto Scaling group or ECS (use a **warm pool** in hibernated state for that, unit 5).

**Trap:** "the application takes a long time to load data into memory after each start" and "stop it at night to save money" is hibernation. A plain stop loses the memory.

## Instance store or EBS

**Instance store** is disk physically attached to the host: very fast, included in the price, and **temporary**. Its data survives a reboot, but not a stop, hibernation, termination, a type change or a disk failure. Use it for caches, buffers, scratch data, or data replicated elsewhere (a distributed database that keeps copies on other nodes).

**EBS** is network storage that lives on independently of the instance; it's what you use for anything that must survive. Unit 4 covers volume types, snapshots and AMIs.

**Trap:** an answer that stores the only copy of important data on instance store is wrong, however fast.

## Recovering an instance

EC2 status checks report two kinds of failure: **system** (the AWS host: power, network, hardware) and **instance** (your OS: a bad kernel, a full disk). Supported instance types **recover automatically** from a system failure by default (*simplified automatic recovery*): AWS moves the instance to new hardware with the same instance ID, IP addresses (the public one too), metadata and EBS volumes. The contents of RAM are lost, as in a reboot. A CloudWatch alarm with the *recover* action does the same on demand. Neither protects against an AZ failure: that takes several instances in several AZs (unit 5).
