Every architecture on the exam sits somewhere in AWS's global infrastructure, and the security domain starts with one question: who is responsible for what. This lesson covers both.

## Regions, zones and the edge

| Piece | What it is | Why you choose it |
|---|---|---|
| **Region** | A geographic area (`us-east-1`, `eu-west-3`) with its own copy of most services | Data stays where you put it, so a Region answers data-residency rules. Latency to users, services available there and price differ by Region |
| **Availability Zone (AZ)** | One or more data centres with their own power, cooling and network, in a Region. Zones are far enough apart (up to about 100 km) to fail separately, close enough for synchronous replication | Spread a workload over two or more zones and it survives the loss of one: the basis of every highly available design |
| **Local Zone** | An extension of a Region in a large city, with a subset of services (EC2, EBS, some databases) | Single-digit millisecond latency to users in that city, or data that must stay in that metro area |
| **Wavelength Zone** | AWS compute inside a telecom carrier's 5G network | Ultra-low latency to mobile devices (games, live video, connected vehicles) |
| **Outposts** | AWS racks installed in your own data centre (AWS no longer sells the 1U and 2U Outposts servers) | AWS services on premises, for latency to local systems or data that can't leave the building |
| **Edge location** | A point of presence used by CloudFront, Route 53, Global Accelerator and Shield | Caching and DNS close to users. You don't run your own servers there |

A Region's zones have names like `us-east-1a`. In nine older Regions (`us-east-1` among them), accounts created before November 2025 have their own mapping of letters to zones, so your `us-east-1a` may be another account's `us-east-1c`. Newer Regions and newer accounts use one mapping (older material says the letters are shuffled everywhere). The **AZ ID** (`use1-az1`) is the same physical zone in every account: use it when two accounts must agree, for example when sharing a subnet.

**Trap:** "highly available" means more than one **Availability Zone**, not more than one Region. A second Region is for disaster recovery or global users, and it costs more. Choose it only when the question asks for it.

## Global and Regional services

Most services are Regional: an EC2 instance, a VPC or an RDS database lives in one Region. A few are **global**: IAM, Organizations, Route 53 and CloudFront have one configuration for the whole account.

S3 is a trap here. Bucket names are global (no two accounts can share one), but each bucket and its data live in the Region you choose.

## The shared responsibility model

AWS is responsible for security **of** the cloud: the facilities, the hardware, the network and the software that runs the services. You are responsible for security **in** the cloud: your data, who can reach it, and how you configure what you use.

Where the line falls depends on the service:

| You use | AWS manages | You manage |
|---|---|---|
| EC2 (infrastructure) | Hardware, hypervisor, physical network | The guest operating system and its patches, installed software, security groups, IAM, encryption of your data |
| RDS (managed) | The above, plus the database engine's OS, engine patching (in the window you set), backups as configured | Who can connect, security groups, parameter settings, encryption choice, IAM |
| S3, DynamoDB, Lambda (abstracted) | The above, plus the platform | Your data, its encryption settings, bucket or table policies, IAM permissions, your function code |

Some controls are **shared**: AWS patches the infrastructure and you patch your guest systems; AWS trains its staff and you train yours.

**Trap:** "Who patches the operating system of an EC2 instance?" You do. AWS patches the host underneath. On RDS, AWS patches the database's operating system and engine, but you pick the maintenance window.

**Trap:** encryption is a customer choice in every model. AWS gives you the switch (and turns some on by default, such as S3 and SQS), but deciding what's encrypted and with which keys is yours. Unit 12 covers keys.

## Ways in: the console and the CLI

Everything in AWS is an API call. You make them three ways:

- The **AWS Management Console**, in a browser, signed in as a user or through single sign-on.
- The **AWS CLI**, from a shell. AWS now recommends short-term credentials here too: `aws login` with your console sign-in, or `aws configure sso` then `aws sso login` for IAM Identity Center users. Long-term access keys in `~/.aws/credentials` are marked "not recommended".
- The **SDKs**, from code. On AWS, code should get credentials from a role (an EC2 instance profile, a Lambda execution role), never from keys in the code.

The CLI reads credentials in a fixed order: command-line options first, then environment variables, then the files, and last the container or instance role. A stray `AWS_ACCESS_KEY_ID` in the environment wins over the role, which is a common surprise.

This course's emulator works the same way: the CLI setup in unit 0 points those environment variables at the emulator, which is why it takes priority over any AWS profile you have.
