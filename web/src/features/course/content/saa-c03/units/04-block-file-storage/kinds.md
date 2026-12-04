Storage questions on the exam start with one decision: does the data live on a **disk** that one machine uses, in a **file system** that many machines share, or as **objects** that applications fetch over HTTPS? Get that right and most wrong options fall away.

## Three kinds of storage

| Kind | What the application sees | Shared by | AWS services |
|---|---|---|---|
| **Block** | A raw disk: the operating system puts a file system on it | One instance at a time (with one exception, Multi-Attach) | EBS volumes, instance store |
| **File** | A mounted directory tree, over NFS or SMB | Many instances, containers and functions at once | EFS, FSx |
| **Object** | Whole objects addressed by key, read and written over an API | Any number of clients, anywhere | S3 (unit 8) |

Clues in a question:

- "Database on an instance", "boot volume", "lowest latency for one server": **block**.
- "Shared by many instances", "home directories", "lift and shift a file server", "POSIX permissions", "SMB": **file**.
- "Store images and backups", "static website", "data lake", "unlimited and cheap": **object**.

**Trap:** S3 is not a disk. An application that needs a file system with locking and in-place edits needs EFS or FSx. (Since April 2026, **S3 Files** can mount a general purpose bucket over NFS, built on EFS; the exam guide predates it, so read "mount" in a question as EFS or FSx.)

## Instance store

Some instance types come with **instance store** volumes: disks physically attached to the host. They are very fast and cost nothing extra, because they're part of the instance price. But they're temporary:

| Event | Instance store data |
|---|---|
| Reboot | Kept |
| Stop, hibernate, terminate | Lost (every block is erased) |
| The instance type changes | Lost |
| The underlying disk fails | Lost on that disk |

You can't detach an instance store volume or add one after launch, and an EBS snapshot can't back it up. Use it for buffers, caches, scratch space, and data that's already replicated across a fleet (a node of a distributed database that keeps copies elsewhere).

**Trap:** "The data must survive a stop" or "must persist" rules out instance store, however fast it is. "Highest I/O for temporary data, at the lowest cost" points to it.

## EBS in one paragraph

An **EBS volume** is a network-attached disk in one Availability Zone. It lives on independently of the instance: you can detach it, attach it to another instance in the same zone, resize it while in use, and back it up with **snapshots**. To move data to another zone or Region, you take a snapshot and create a new volume from it. The next two lessons cover the volume types and snapshots.

## Where this unit goes

| Lesson | Answers |
|---|---|
| EBS volumes | Which volume type, how big and fast, encrypted, shared |
| Snapshots, backups and AMIs | How to back up, copy, restore and automate |
| Amazon EFS | A shared Linux file system that grows by itself |
| Amazon FSx | Windows, Lustre, NetApp ONTAP and OpenZFS file systems, managed |
| Storage Gateway and choosing | AWS storage for an on-premises data centre; the whole unit in one table |
