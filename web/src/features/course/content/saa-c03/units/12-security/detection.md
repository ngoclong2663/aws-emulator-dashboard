Prevention is never complete, so the exam also asks how you **find** problems: an instance talking to a known botnet, a container image with a critical CVE, credit card numbers in a bucket, or a resource that breaks the company's standards. Each has its own service, and the names are easy to mix up. Learn them by the question each one answers.

## One question per service

| Service | Answers | Looks at |
|---|---|---|
| **GuardDuty** | "Is someone attacking us, or is something compromised?" | CloudTrail management events, VPC Flow Logs and DNS logs (no agents, nothing to turn on), plus optional protection plans |
| **Inspector** | "Which software has known vulnerabilities or unintended network exposure?" | EC2 instances, container images in ECR, Lambda functions |
| **Macie** | "Where is our sensitive data in S3, and is that bucket exposed?" | S3 objects and bucket settings |
| **Detective** | "What happened, and how far did it go?" after a finding | A behaviour graph built from CloudTrail, VPC Flow Logs, EKS audit logs and GuardDuty findings |
| **Security Hub** | "What is our overall security posture, in one place?" | Findings from the others and posture checks |
| **AWS Config** | "What does this resource look like, did it change, and is it compliant?" | Resource configuration history and rules |
| **CloudTrail** | "Who called which API, and when?" | API calls |
| **AWS Artifact** | "Where are AWS's compliance reports and agreements?" | Documents, not your resources |

## Amazon GuardDuty

GuardDuty is **threat detection**. It uses threat intelligence and machine learning on logs AWS already has, so turning it on needs no agents and doesn't affect performance. Findings include cryptocurrency mining, communication with command-and-control servers, credential exfiltration (an instance's role credentials used from outside AWS), and unusual API calls. **Extended Threat Detection** links several findings into one attack sequence.

Optional protection plans extend it: **S3 Protection** (data events), **EKS Protection**, **Runtime Monitoring** (an agent on EKS, EC2 or ECS), **Malware Protection** for EC2 volumes, S3 uploads and AWS Backup, **RDS Protection** (suspicious logins) and **Lambda Protection**.

Findings go to **EventBridge**, so a rule can start a Lambda function or Step Functions workflow to isolate an instance automatically. In an organization, a delegated administrator account turns it on everywhere.

## Amazon Inspector

Inspector scans **continuously** and automatically: when a new CVE is published or new software is installed, affected resources are rescanned. It scans EC2 instances (with the Systems Manager agent, or agentless from EBS snapshots), ECR images when pushed and afterwards, and Lambda function code and dependencies. Each finding gets a risk score adjusted to your environment, for example lower if the instance can't be reached from the internet.

**Trap:** "find EC2 instances with unpatched software vulnerabilities" is Inspector, not GuardDuty. GuardDuty watches behaviour; Inspector checks software.

## Amazon Macie

Macie uses machine learning and pattern matching to find **sensitive data** (names, addresses, credit card numbers, credentials) in **S3** only. **Automated sensitive data discovery** samples all buckets continuously; **discovery jobs** scan chosen buckets in depth, once or on a schedule. Custom data identifiers (regular expressions) add your own patterns. Macie also keeps an inventory of buckets and reports ones that are public, unencrypted or shared outside the account.

**Trap:** "find personally identifiable information in RDS" isn't Macie: it reads S3 only.

## Amazon Detective

Detective helps an analyst **investigate** a finding: who did what, from where, with which other resources, compared with normal behaviour. It builds the graph for you; it doesn't detect threats or block anything itself.

## AWS Security Hub

Older material describes Security Hub as one service that aggregates findings and runs compliance checks. Since late 2025 there are two:

| | Does |
|---|---|
| **Security Hub CSPM** (the original service, renamed) | Automated checks against standards (AWS Foundational Security Best Practices, CIS, PCI DSS, NIST), using **AWS Config** rules, so Config must be on. Aggregates findings from GuardDuty, Inspector, Macie and partners in one format, across accounts and Regions |
| **Security Hub** (new) | Correlates signals from GuardDuty, Inspector, Macie and Security Hub CSPM to show prioritized exposures and attack paths in near real time |

Either way, the exam's answer for "a single place to see and prioritize security findings from all accounts" is Security Hub.

## AWS Artifact

**Artifact** is a self-service portal for AWS's compliance documents: SOC reports, PCI DSS attestations, ISO certifications, and agreements such as the HIPAA **Business Associate Addendum** that you accept for your account or organization.

**Trap:** an auditor asks for "proof that AWS's data centres meet PCI DSS". That is a report in **Artifact**. Proof that *your* resources comply is Security Hub CSPM or AWS Config.
