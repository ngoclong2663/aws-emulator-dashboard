"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLinkIcon } from "lucide-react";

import { Sidebar, SidebarContent, SidebarFooter } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

type TNavLink = { label: string; href: string; planned?: boolean };
type TNavSection = { service: string; links: TNavLink[] };

const NAV: TNavSection[] = [
  { service: "Amazon S3", links: [{ label: "Buckets", href: "/s3" }] },
  { service: "Amazon DynamoDB", links: [{ label: "Tables", href: "/dynamodb" }, { label: "PartiQL editor", href: "/partiql" }] },
  { service: "Amazon SQS", links: [{ label: "Queues", href: "/sqs" }] },
  {
    service: "Amazon EC2",
    links: [
      { label: "Instances", href: "/ec2/instances" },
      { label: "Key pairs", href: "/ec2/key-pairs" },
      { label: "Launch templates", href: "/ec2/launch-templates" },
      { label: "Load balancers", href: "/ec2/load-balancers" },
      { label: "Target groups", href: "/ec2/target-groups" },
    ],
  },
  {
    service: "Amazon RDS",
    links: [
      { label: "Databases", href: "/rds/databases" },
      { label: "Snapshots", href: "/rds/snapshots" },
      { label: "Subnet groups", href: "/rds/subnet-groups" },
      { label: "Parameter groups", href: "/rds/parameter-groups" },
    ],
  },
  {
    service: "Amazon ElastiCache",
    links: [
      { label: "Caches", href: "/elasticache/caches" },
      { label: "Snapshots", href: "/elasticache/snapshots" },
      { label: "Subnet groups", href: "/elasticache/subnet-groups" },
      { label: "Parameter groups", href: "/elasticache/parameter-groups" },
      { label: "Users", href: "/elasticache/users" },
    ],
  },
  { service: "VPC", links: [{ label: "Your VPCs", href: "/vpc" }] },
  {
    service: "Configuration",
    links: [
      { label: "Parameter Store", href: "/ssm" },
      { label: "Secrets Manager", href: "/secrets" },
    ],
  },
  {
    service: "IAM",
    links: [
      { label: "Users", href: "/iam/users" },
      { label: "User groups", href: "/iam/groups" },
      { label: "Roles", href: "/iam/roles" },
      { label: "Policies", href: "/iam/policies" },
    ],
  },
];

function NavSections({ pathname }: { pathname: string }) {
  return NAV.map((section, i) => (
    <div key={section.service} className={cn("py-3", i > 0 && "border-t border-rule")}>
      <h2 className="mb-1.5 text-sm font-bold text-foreground">{section.service}</h2>
      <ul className="flex flex-col">
        {section.links.map((link) => {
          const active = !link.planned && (pathname === link.href || pathname.startsWith(`${link.href}/`));
          return (
            <li key={link.href}>
              {link.planned ? (
                <span className="flex h-7 items-center justify-between text-muted-foreground">
                  {link.label}
                  <span className="text-xs">Planned</span>
                </span>
              ) : (
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn("flex h-7 items-center hover:text-link hover:underline", active ? "font-bold text-link" : "text-interactive")}
                >
                  {link.label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

/** Reads the URL, so it renders inside Suspense (Next.js 16 prerendering). */
function ActiveNavSections() {
  return <NavSections pathname={usePathname()} />;
}

/** Cloudscape side navigation: white panel, right divider, service headers, blue bold active link. */
export function AppSidebar() {
  return (
    <Sidebar collapsible="offcanvas" className="top-10 h-[calc(100svh-2.5rem)] border-r border-sidebar-border">
      <SidebarContent className="gap-0 px-6 py-5">
        <Suspense fallback={<NavSections pathname="" />}>
          <ActiveNavSections />
        </Suspense>
      </SidebarContent>
      <SidebarFooter className="border-t border-rule px-6 py-4">
        <a
          href="https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 text-interactive hover:text-link hover:underline"
        >
          AWS Emulator user guide
          <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
        </a>
      </SidebarFooter>
    </Sidebar>
  );
}
