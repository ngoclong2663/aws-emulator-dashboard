**Elastic Load Balancing** (ELB) receives client traffic and spreads it over healthy **targets** in several AZs. A **listener** waits on a port and protocol; it sends requests to a **target group**, which holds the targets and their health check. The load balancer itself runs in every AZ you enable, and AWS scales it for you.

## The types

| | Application (ALB) | Network (NLB) | Gateway (GWLB) |
|---|---|---|---|
| Layer | 7 (HTTP) | 4 (connections) | 3 (IP packets) |
| Listener protocols | HTTP, HTTPS (WebSocket, HTTP/2 and gRPC included) | TCP, UDP, TLS, and QUIC since 2025 | All IP traffic, to appliances over GENEVE (port 6081) |
| Routes on | Host, path, headers, method, query string, source IP | Port and protocol | Flows (5-tuple by default) |
| Targets | Instances, IPs, **Lambda functions** | Instances, IPs, **an ALB** | Instances, IPs (the appliances) |
| Addresses | DNS name only; IPs change | **One static IP per AZ**, or your own Elastic IPs | – |
| Client IP | In the `X-Forwarded-For` header | Preserved (for instance targets; configurable for IP targets) | Preserved |
| Security groups | Yes | Yes, if chosen **when it's created** | No |
| Choose it for | Web apps, APIs, microservices, containers | Extreme performance, non-HTTP protocols, static IPs | Inserting firewalls, IDS/IPS, deep packet inspection |

The **Classic Load Balancer** is the previous generation, and AWS recommends migrating away from it. On the exam it's almost always a wrong answer, or the thing to replace.

## Application Load Balancer

An ALB terminates the HTTP connection and reads each request. A listener's **rules** are tried by priority; each has conditions and an action:

- **Conditions:** host (`api.example.com`), path (`/images/*`), HTTP header, method, query string, source IP.
- **Actions:** forward to a target group (or to several with **weights**, for blue/green and canary releases), **redirect** (for example HTTP to HTTPS), return a **fixed response**, or first **authenticate** users with Cognito or any OpenID Connect provider.

One ALB can therefore serve many services: `/api/*` to containers, `/` to a web tier, `admin.example.com` to another group. With **Lambda targets**, an ALB can serve a serverless backend without API Gateway.

**Trap:** "route requests by URL path or host name to different services" is an ALB. An NLB can't read paths.

## Network Load Balancer

An NLB passes connections through at layer 4, with very low latency, and scales to millions of requests per second. What only an NLB gives:

- **Static IPs**: one per AZ, or Elastic IPs you bring. Partners that allow-list IP addresses, or clients that can't use DNS, need this.
- **UDP** (games, IoT, DNS, media) and other non-HTTP TCP protocols.
- **PrivateLink**: to offer your service to other VPCs or accounts as an endpoint service, you put it behind an NLB (unit 2).

Need path routing *and* static IPs? Put the ALB behind an NLB (an ALB is a valid NLB target), or use Global Accelerator in front of the ALB (unit 11).

Older material says NLBs have no security groups. They have, since August 2023, but only if you attach them when you create the load balancer.

## Gateway Load Balancer

A GWLB sends traffic through a fleet of virtual **appliances** (third-party firewalls, intrusion detection) and back, keeping each flow on the same appliance. A **Gateway Load Balancer endpoint** in a VPC's route table steers traffic to it, so inspection is transparent to the application.

**Trap:** "inspect all traffic with third-party virtual appliances, and scale them" is a GWLB, not an NLB in front of the appliances.

## Internet-facing or internal

An **internet-facing** load balancer has public addresses and needs public subnets (with an internet gateway); its targets can stay in private subnets. An **internal** one has only private addresses, for traffic inside the VPC, such as from a web tier to an app tier.

Every load balancer is enabled in subnets of chosen AZs: an ALB needs **at least two AZs**. Each AZ you enable should have healthy targets.

```tryit
{
  "title": "An Application Load Balancer that needs two zones",
  "href": "/vpc",
  "steps": [
    "On **Your VPCs**, press **Create VPC**. Name it `course-web`, keep the range and the **3-tier** template, and press **Create VPC**. It gets public, private and isolated subnets in two zones, and an internet gateway.",
    "Go to **EC2**, **Load balancers**, and press **Create load balancer**. Name it `course-web-alb`, keep **Application**, and choose **Internet-facing**.",
    "Choose the VPC `course-web`. Under **Subnets**, choose `course-web-public-a` in the first zone only, and leave the second zone at **None**.",
    "Under **Listener**, keep **HTTP port** 80, and choose **Fixed response** as the default action, with status code `200` and the body `course-web is up`. Press **Create load balancer**: the form refuses, asking for subnets in at least two zones.",
    "Choose `course-web-public-b` in the second zone and press **Create load balancer** again. The load balancer's page opens.",
    "Copy the command under **Send a request** and run it in a terminal: the load balancer answers `200` with your body."
  ],
  "note": "Fixed responses and redirects really answer in the emulator, and it refuses an internet-facing load balancer without an internet gateway, as AWS does. Forwarding to targets never works here (502 or 503), and the address is inside the emulator's container, which is why the command runs there."
}
```
