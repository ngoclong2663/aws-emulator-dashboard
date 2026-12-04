An EBS volume is created in one Availability Zone and attaches to instances in that zone. You choose a **volume type**, a size and, for some types, IOPS and throughput.

## The volume types

| Type | Media | Size | Max IOPS | Max throughput | Choose it for |
|---|---|---|---|---|---|
| `gp3` | SSD | 1 GiB – 64 TiB | 80,000 (3,000 included) | 2,000 MiB/s (125 included) | The default: boot volumes, most applications and databases |
| `gp2` | SSD | 1 GiB – 16 TiB | 16,000 (3 per GiB; bursts to 3,000 under 1 TiB) | 250 MiB/s | Older volumes; move them to `gp3` |
| `io2` | SSD | 4 GiB – 64 TiB | 256,000 (up to 1,000 per GiB) | 4,000 MiB/s | Sub-millisecond latency, 99.999% durability, more than 80,000 IOPS, Multi-Attach |
| `io1` | SSD | 4 GiB – 16 TiB | 64,000 (up to 50 per GiB) | 1,000 MiB/s | Previous Provisioned IOPS type; `io2` is better for the same job |
| `st1` | HDD | 125 GiB – 16 TiB | 500 | 500 MiB/s | Large sequential reads: logs, big data, data warehouses |
| `sc1` | HDD | 125 GiB – 16 TiB | 250 | 250 MiB/s | Cold data read rarely, at the lowest price per GiB |

What decides between them:

- **gp3 vs gp2.** `gp3` includes 3,000 IOPS and 125 MiB/s at any size, sells more separately from capacity, and costs 20% less per GiB. `gp2` gets performance only from size (3 IOPS per GiB). A `gp2` volume can be changed to `gp3` in place.
- **gp3 vs io2.** `gp3` now reaches 80,000 IOPS and 2,000 MiB/s (since September 2025; older material says 16,000 IOPS and 1,000 MiB/s, and sends anything above 16,000 IOPS to `io1`/`io2`). Choose `io2` for consistent sub-millisecond latency, the higher durability, more than 80,000 IOPS, or Multi-Attach. Every `io2` volume runs on the Block Express architecture since April 2025, so "io2 Block Express" is no longer a separate choice.
- **SSD vs HDD.** HDD types are measured in throughput for large, sequential I/O, and **can't be boot volumes**. Small random I/O (a database) needs SSD.
- **The instance matters too.** 256,000 IOPS needs a Nitro-based instance (others reach 32,000), and every instance type has its own EBS bandwidth limit. A fast volume on a small instance is capped by the instance.

**Trap:** "Throughput-intensive, sequential, lowest cost" is `st1`; "infrequently accessed, lowest cost" is `sc1`. Neither works for a boot volume or a transactional database.

## Changing a volume: Elastic Volumes

You can grow a volume, change its type, IOPS or throughput while it stays attached and in use. Afterwards, extend the file system inside the operating system to use the new space.

- You **can't shrink** a volume. To get a smaller one, create it and copy the data.
- You can modify a volume up to four times in a rolling 24 hours, each after the previous one completes (older material says you must wait 6 hours between changes).

## Encryption

EBS encryption uses a KMS key. It covers data at rest, data moving between the instance and the volume, every snapshot of the volume, and every volume created from those snapshots. The encryption happens on the servers that host the instance, and every instance type supports it.

- **Encryption by default** is a setting per account and per Region: once on, every new volume is encrypted.
- You can't encrypt an existing unencrypted volume in place, and you can't remove encryption. To encrypt one: snapshot it, then create an encrypted volume from the snapshot (or make an encrypted copy of the snapshot).

## Delete on termination

| Volume | Default when the instance is terminated |
|---|---|
| Root volume created at launch | Deleted |
| Data volume attached after launch | Kept (and still billed) |

The flag (`DeleteOnTermination`) can be changed per volume.

## Sharing a volume: Multi-Attach

An `io1` or `io2` volume with **Multi-Attach** can be attached to up to 16 Nitro-based instances in the **same Availability Zone**, all reading and writing. Ordinary file systems (XFS, ext4) aren't safe on it: the application needs a cluster-aware file system. It can't be a boot volume.

**Trap:** "Several instances need the same files" is EFS or FSx, not Multi-Attach. Multi-Attach is for clustered applications that manage shared block storage themselves.

## New in 2026, not yet in exam questions

- **Multi-AZ volumes** (`gp3` and `io2`) replicate every write synchronously to a standby replica in a second zone. You fail over with an API call (`FailoverVolumes`); EBS doesn't fail over by itself. Questions written for the exam still assume that a volume lives in one zone, and that surviving a zone loss takes snapshots or replication at a higher layer.
- **Adaptive volumes** (`gp3a`, `io2a`) bill for the storage actually used rather than the provisioned size.

```tryit
{
  "title": "A root volume and a data volume",
  "href": "/ec2/launch",
  "steps": [
    "Name the instance `course-disk`. Keep the image and type. Under **Storage and user data**, set **Root volume (GiB)** to `20`, then press **Launch instance**.",
    "On the instance's page, open the **Storage** tab. **Volumes** lists the root volume: its device, 20 GiB, its type, and **On termination**: Deleted.",
    {
      "text": "In a shell set up as in unit 0, create a 100 GiB `gp3` volume in the instance's zone, with more IOPS and throughput than the included ones, and attach it (put your instance's ID in the first line):",
      "code": "ID=i-0123456789abcdef0\nAZ=$(aws ec2 describe-instances --instance-ids $ID --query 'Reservations[0].Instances[0].Placement.AvailabilityZone' --output text)\nVOL=$(aws ec2 create-volume --availability-zone $AZ --volume-type gp3 --size 100 --iops 6000 --throughput 500 --query VolumeId --output text)\naws ec2 wait volume-available --volume-ids $VOL\naws ec2 attach-volume --volume-id $VOL --instance-id $ID --device /dev/sdf"
    },
    "Reload the instance's page. **Storage** now lists two volumes. The new one is `gp3`, 100 GiB, and **On termination** says Kept: a volume attached after launch outlives the instance unless you change the flag.",
    "Press **Terminate** and confirm with the instance ID to clean up. The data volume is still billed on AWS until you delete it: `aws ec2 delete-volume --volume-id $VOL`."
  ],
  "note": "The emulator records volume types, sizes, IOPS, throughput and attachments, but no disk exists: nothing is measured. On AWS, the root volume is deleted at termination and the data volume becomes available for another instance."
}
```
