# Amazon EFS in AWS Emulator

> Tested against **AWS Emulator 1.0.635** (2026-12-04) in Docker on macOS, with the AWS CLI v2 and Terraform (provider 5.x). Lines marked **measured** come from our own probes.

**Measured, works; not in the console or the designer yet.**

## 1. In one minute
EFS is a shared file system over NFS. Many instances, in several Availability Zones, mount the same files.

- A **file system** has a performance mode (`generalPurpose` or `maxIO`), a throughput mode (`bursting`, `elastic`, `provisioned`), and can be encrypted at rest.
- A **mount target** gives it an IP address in one subnet, through a network interface with a security group. One per Availability Zone.
- A **lifecycle policy** moves files not read for a while (for example 30 days) to the cheaper Infrequent Access class.

## 2. How the API works
REST with JSON bodies, under the service name `elasticfilesystem` (CLI: `efs`). IDs look like `fs-…` and `fsmt-…`.

| Group | Operations |
|---|---|
| File systems | `CreateFileSystem`, `DescribeFileSystems`, `UpdateFileSystem`, `DeleteFileSystem` |
| Mount targets | `CreateMountTarget`, `DescribeMountTargets`, `DeleteMountTarget` |
| Lifecycle | `PutLifecycleConfiguration`, `DescribeLifecycleConfiguration` |
| Tags | `TagResource`, `UntagResource`, `ListTagsForResource` |

## 3. What AWS Emulator gives you

| Area | Result (measured) |
|---|---|
| Terraform | `aws_efs_file_system` (encrypted, `transition_to_ia = "AFTER_30_DAYS"`) and two `aws_efs_mount_target` apply in 2 s each, re-plan with **no changes**, and destroy |
| File system | `available`, encrypted, `generalPurpose`, `bursting`, size 0 bytes |
| Mount targets | `available`, one in each private subnet (`us-east-1a`, `us-east-1b`), each with an IP address of its subnet (`10.77.10.4`, `10.77.11.4`) and a network interface ID |
| Lifecycle policy | `AFTER_30_DAYS` returned |
| Tags | `list-tags-for-resource` returns them. **The tagging API doesn't find file systems** ([tagging.md](tagging.md)) |
| Mounting | **Not measured.** No instance boots in the emulator ([ec2.md](ec2.md)), so nothing mounts it |

Known gaps:
- Not measured: mounting and reading files, access points, file system policies, backups, replication, other throughput modes, One Zone file systems.
- The emulator lets a subnet with an EFS mount target be deleted; AWS refuses ([vpc.md](vpc.md)).

## 4. Using it
```bash
FS=$(aws efs describe-file-systems --query 'FileSystems[0].FileSystemId' --output text)
aws efs describe-mount-targets --file-system-id $FS \
  --query 'MountTargets[].[MountTargetId,LifeCycleState,AvailabilityZoneName,IpAddress,NetworkInterfaceId]' --output text
aws efs describe-lifecycle-configuration --file-system-id $FS
```

```hcl
resource "aws_efs_file_system" "fs" {
  encrypted = true
  lifecycle_policy { transition_to_ia = "AFTER_30_DAYS" }
}
resource "aws_efs_mount_target" "mt" {
  count          = 2
  file_system_id = aws_efs_file_system.fs.id
  subnet_id      = aws_subnet.priv[count.index].id
}
```
Add `efs = "https://127.0.0.1:9297"` to the provider's `endpoints`.

## 5. In the console
Not yet. There is no EFS page, no designer kind, and Resources by tag doesn't list file systems: the tagging API leaves them out, and the console doesn't read EFS.

## Sources
- [AWS Emulator repository](https://github.com/aws/aws-emulator)
- [Amazon EFS user guide](https://docs.aws.amazon.com/efs/latest/ug/)
- Our probe scripts (AWS CLI v2, Terraform), 2026-12-04
