**AWS Elastic Beanstalk** builds the pattern of this unit for you. You upload your application code, and Beanstalk creates and runs the environment: EC2 instances in an Auto Scaling group, a load balancer, health monitoring, logs, and platform updates. Beanstalk itself costs nothing extra; you pay for what it creates. The resources stay yours to see and tune.

## The model

| Term | Means |
|---|---|
| Application | A container for versions and environments |
| Application version | One upload of your code (a zip in S3) |
| Environment | The running resources for one version, such as `prod` or `test` |
| Platform | The language and runtime: Java, .NET, Node.js, Python, Ruby, PHP, Go, or Docker |

An environment is one of two **tiers**:

- **Web server**: a load balancer and an Auto Scaling group serving HTTP. Or a **single instance**, for development.
- **Worker**: an Auto Scaling group that processes messages from an **SQS queue**. A daemon on each instance reads the queue and POSTs each message to your application; a `cron.yaml` file schedules periodic tasks. Use it to move slow work out of the web tier.

Settings live in the console or in `.ebextensions` configuration files in the code bundle. In 2026 Beanstalk also gained a *cluster mode* that runs applications on EKS; the exam guide predates it, and this lesson describes the EC2-based environments.

## Deployment policies

| Policy | How | Downtime | Extra cost | Rollback |
|---|---|---|---|---|
| **All at once** | New version on every instance at the same time | Yes, briefly | None | Redeploy the old version |
| **Rolling** | Batch by batch | No, but less capacity during the deployment | None | Redeploy |
| **Rolling with additional batch** | Launches an extra batch first, then rolls | No, full capacity kept | A batch of instances, briefly | Redeploy |
| **Immutable** | New instances in a temporary Auto Scaling group; old ones go only when the new ones are healthy | No | Double the instances, briefly | Fast: terminate the new instances |
| **Traffic splitting** | Like immutable, but sends a percentage of traffic to the new version for a while (canary) | No | Double, briefly | Fast |
| **Blue/green** | A second environment, then **swap environment URLs** (a CNAME swap) | No | A whole second environment | Swap back |

**Trap:** "no reduction in capacity during deployments, and the quickest rollback if it fails" points to **immutable** (or traffic splitting). "Test the new version in a separate environment before any user sees it" points to **blue/green**. All at once is the fastest and the only one with downtime.

## Beanstalk or build it yourself?

Beanstalk is the "LEAST operational overhead" answer for a developer team that wants to deploy a standard web application or worker without designing the infrastructure. When the question needs full control of each resource, or containers at scale, other answers win: CloudFormation for the infrastructure as code (unit 13), ECS or EKS for containers (unit 10).

## Choosing

| Requirement | Choose |
|---|---|
| More load, no downtime, survive an AZ failure | Horizontal scaling: an Auto Scaling group in 2+ AZs behind a load balancer |
| Instances can be terminated at any time | Stateless app: sessions in ElastiCache or DynamoDB, files in S3 or EFS |
| HTTP routing by path or host, Lambda targets, user authentication | ALB |
| Static IPs, UDP, millions of requests per second, PrivateLink | NLB |
| Third-party firewalls or inspection appliances in the traffic path | GWLB |
| Several HTTPS sites with their own certificates on one load balancer | SNI with certificates from ACM |
| Uneven traffic between AZs with uneven targets | Cross-zone load balancing |
| Let requests in progress finish before an instance leaves | Deregistration delay |
| Instances that hang are never replaced | ELB health checks on the Auto Scaling group |
| Launch settings with versions | Launch template |
| Keep a metric at a level | Target tracking policy |
| Known daily or weekly peaks | Scheduled scaling, or predictive scaling |
| Long boot times, fast scale-out | Warm pool (or a custom AMI) |
| Run something before an instance starts serving or before it terminates | Lifecycle hook |
| Spot and On-Demand in one group | Mixed instances policy, with an On-Demand base |
| Roll out a new AMI safely | Instance refresh |
| Scale ECS, DynamoDB or Aurora replicas | Application Auto Scaling |
| One scaling plan for all the resources of an application | AWS Auto Scaling |
| Deploy a web app with the least infrastructure work | Elastic Beanstalk |

Next: the unit's quiz, then this unit's labs: *A web tier that survives the loss of a zone*, and *A web tier that heals and grows by itself* with an Auto Scaling group.
