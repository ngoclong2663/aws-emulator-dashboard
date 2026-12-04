# Amazon EFS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

## 1. What EFS is, in one minute
EFS is a shared file system over NFS. Many instances, in several Availability Zones, mount the same files.

- A **file system** has a performance mode (`generalPurpose` or `maxIO`), a throughput mode (`bursting`, `elastic`, `provisioned`), and can be encrypted at rest, with AWS's key for EFS or a KMS key of yours ([kms.md](kms.md)).
- A **mount target** gives it an IP address in one subnet, through a network interface with a security group. One per Availability Zone. Clients reach it on NFS, TCP 2049.
- A **lifecycle policy** moves files not read for a while (for example 30 days) to the cheaper Infrequent Access class. A second policy can move a file back to Standard on its first read.
- **Elastic** throughput is paid per GB read and written. **Bursting** throughput grows with the data stored, and costs nothing more.

```text
instance (us-east-1a) ─┐                         ┌─ mount target, private subnet a ─┐
                       ├─ NFS, TCP 2049 ─────────┤                                  ├─ file system
group (both zones) ────┘                         └─ mount target, private subnet b ─┘
```

## 2. How the API works
REST with JSON bodies, under the service name `elasticfilesystem` (CLI: `efs`). IDs look like `fs-…` and `fsmt-…`. ARNs look like `arn:aws:elasticfilesystem:us-east-1:000000000000:file-system/fs-…`.

| Group | Operations |
|---|---|
| File systems | `CreateFileSystem`, `DescribeFileSystems` (with `Name`, from the `Name` tag, and `Tags`), `UpdateFileSystem`, `DeleteFileSystem` |
| Mount targets | `CreateMountTarget`, `DescribeMountTargets`, `DescribeMountTargetSecurityGroups`, `ModifyMountTargetSecurityGroups`, `DeleteMountTarget` |
| Lifecycle | `PutLifecycleConfiguration`, `DescribeLifecycleConfiguration` |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

## 3. What AWS Emulator gives you

### Measured behaviour

| Area | Result (measured) |
|---|---|
| Terraform | `aws_efs_file_system` and two `aws_efs_mount_target` apply in 2 s each, re-plan with **no changes**, and destroy in 2 s each. Measured twice: encrypted with AWS's key and `bursting`; then encrypted with a KMS key, `elastic`, two lifecycle policies, and mount targets with a security group |
| File system | `available`, encrypted, `generalPurpose`, size 0 bytes. `ThroughputMode` is what was asked: `bursting` or `elastic` |
| KMS key | With `kms_key_id`, `KmsKeyId` returns the key's full ARN (`arn:aws:kms:…:key/<id>`) |
| Name and tags | `DescribeFileSystems` returns `Name` (the `Name` tag) and all the tags |
| Lifecycle policy | `DescribeLifecycleConfiguration` returns both policies: `TransitionToIA: AFTER_30_DAYS` and `TransitionToPrimaryStorageClass: AFTER_1_ACCESS` |
| Mount targets | `available`, one in each private subnet (`us-east-1a`, `us-east-1b`), each with an IP address of its subnet (`10.78.10.4`, `10.78.11.4`) |
| Mount target security groups | `DescribeMountTargetSecurityGroups` returns the group Terraform gave each mount target |
| Network interfaces | The first probe saw a network interface ID on each mount target. `ec2 describe-network-interfaces` filtered on a description that contains the file system's ID returned nothing |
| Tagging API | **Doesn't find file systems**, with a tag filter or with `--resource-type-filters elasticfilesystem:file-system`. `efs list-tags-for-resource` and `DescribeFileSystems` return the tags ([tagging.md](tagging.md)) |
| Mounting | **Not measured.** No instance boots in the emulator ([ec2.md](ec2.md)), so nothing mounts it. An instance's `user_data` with `mount -t efs` never runs |
| Designs | A design stack with a file system mounted by an Auto Scaling group and an instance (elastic, Infrequent Access after 30 days, encrypted with a KMS key) applied, re-planned clean, and was read back block for block ([§5](#5-in-the-console)) |

### Known gaps
- Not measured: mounting and reading files, access points, file system policies, backups, replication, provisioned throughput, `maxIO`, One Zone file systems.
- The emulator lets a subnet with an EFS mount target be deleted; AWS refuses ([vpc.md](vpc.md)).
- Everything is in memory: file systems disappear when the emulator stops.

## 4. Using it

### AWS CLI (with the environment from `docs/aws-emulator/s3.md` §4.2)
```bash
aws efs describe-file-systems --query 'FileSystems[].[FileSystemId,Name,Encrypted,KmsKeyId,ThroughputMode]' --output text
FS=$(aws efs describe-file-systems --query 'FileSystems[0].FileSystemId' --output text)
aws efs describe-lifecycle-configuration --file-system-id $FS
for MT in $(aws efs describe-mount-targets --file-system-id $FS --query 'MountTargets[].MountTargetId' --output text); do
  aws efs describe-mount-targets --mount-target-id $MT --query 'MountTargets[0].[SubnetId,AvailabilityZoneName,IpAddress,LifeCycleState]' --output text
  aws efs describe-mount-target-security-groups --mount-target-id $MT --query SecurityGroups --output text
done
```

### Terraform (what we applied, trimmed)
```hcl
resource "aws_security_group" "efs" {
  name   = "files"
  vpc_id = aws_vpc.v.id
  ingress {
    from_port       = 2049
    to_port         = 2049
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]   # what mounts it
  }
}

resource "aws_efs_file_system" "fs" {
  creation_token  = "files"
  encrypted       = true
  kms_key_id      = aws_kms_key.k.arn   # leave out for AWS's key for EFS
  throughput_mode = "elastic"
  lifecycle_policy { transition_to_ia = "AFTER_30_DAYS" }
  lifecycle_policy { transition_to_primary_storage_class = "AFTER_1_ACCESS" }
  tags = { Name = "files" }
}

resource "aws_efs_mount_target" "mt" {
  count           = 2
  file_system_id  = aws_efs_file_system.fs.id
  subnet_id       = aws_subnet.priv[count.index].id
  security_groups = [aws_security_group.efs.id]
}
```
Add `efs = "https://127.0.0.1:9297"` to the provider's `endpoints` (see [terraform.md](terraform.md)).

## 5. In the console
There is no EFS page. File systems are in the Architecture designer and in Resources by tag.

- **Architecture designer:** the **EFS file system** kind (`efs`). Options: throughput mode (Elastic or Bursting) and "Move to Infrequent Access" (never, or after 7, 30 or 90 days without access). Defaults: Elastic, 30 days. A file system always sits in both private subnets.
  - **Its Terraform:** a security group that lets in NFS (TCP 2049) only from what mounts it, with no egress (nothing mounts it: no rule); the file system (`creation_token` and `Name` tag set to its name, `encrypted = true`, `throughput_mode`, and with a lifecycle the two `lifecycle_policy` blocks above); a mount target in each private subnet with that security group. Without a key it is encrypted with AWS's key for EFS. There is no `user_data`: the mount command (`amazon-efs-utils`, then `mount -t efs <ID>:/ /mnt/<name>`) is a comment in `main.tf` and a README line.
  - **Connections:** an instance or an Auto Scaling group **mounts** a file system (a rule on TCP 2049 in the file system's security group, from the instance's or group's group). Functions don't mount it. A file system **encrypts with** a KMS key (`kms_key_id`, [kms.md](kms.md)); its clients need no KMS permission. A parameter can hold its ID.
- **Resources by tag:** read from EFS (`DescribeFileSystems`, with its tags), since the tagging API leaves file systems out. The ID is `fs-…`, the ARN is `FileSystemArn`, the name is the `Name` tag, and the VPC is its first mount target's (`DescribeMountTargets`).
- **Diagram:** a storage tile in its mount targets' subnets, with their security groups (`DescribeMountTargetSecurityGroups`). So an instance or group that the file system's group lets in draws a `TCP 2049` line to it. An **encrypts with** line goes to a tagged key named by `KmsKeyId`.
- **Open as a design:** the file system's fact is its throughput mode (as EFS gives it) and the days of its move to Infrequent Access (`AFTER_30_DAYS` → 30; none without one), from `DescribeLifecycleConfiguration`. Days other than 7, 30 or 90 become the closest, and `provisioned` throughput becomes Bursting, each with a note. A `TCP 2049` line from an instance or group becomes a **mounts** connection, and an `encryption` link an **encrypts with** connection. Mount targets carry no tags and aren't read; the security group is folded in.
- **Cost tab:** per use only, at us-east-1 prices: Standard storage ($0.30 per GB-month); Infrequent Access storage ($0.025 per GB-month) when a lifecycle policy moves files there; with Elastic throughput, reads ($0.03 per GB) and writes ($0.06 per GB). Bursting throughput adds nothing. Provisioned throughput gets a note and isn't priced. On a deployed stack the facts come from `DescribeFileSystems` and `DescribeLifecycleConfiguration`.

## 6. Practical rules
1. Use the emulator to check the file system's settings, its mount targets in each zone, their security groups and its encryption key.
2. Don't test mounting or file access here: no instance boots. Test it on AWS.
3. Read file systems with `DescribeFileSystems`, not the tagging API.
4. Give the mount targets a security group that lets in TCP 2049 only from the instances that mount it.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon EFS user guide](https://docs.aws.amazon.com/efs/latest/ug/), [lifecycle management](https://docs.aws.amazon.com/efs/latest/ug/lifecycle-management-efs.html), [Amazon EFS pricing](https://aws.amazon.com/efs/pricing/)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
