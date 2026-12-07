"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { healthCheckHref, healthText, healthType, zoneHref } from "../lib/route53";
import type { THealthStatus } from "../types";

export const ROOT = { label: "Route 53", href: "/route53" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const Route53Notice = () => (
  <ConsoleAlert>
    AWS Emulator answers DNS for its zones and runs health checks, but doesn&apos;t apply failover, latency or geolocation: Test record shows AWS&apos;s answer. Zones are lost when it stops.
  </ConsoleAlert>
);

export const ZoneLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={zoneHref(id)} className={linkClass}>
    {name}
  </Link>
);

export const HealthCheckLink = ({ id, name }: { id: string; name?: string }) => (
  <Link href={healthCheckHref(id)} className={`${linkClass} break-all`}>
    {name || id}
  </Link>
);

export const HealthStatus = ({ status }: { status: THealthStatus }) => <StatusIndicator type={healthType(status)}>{healthText(status)}</StatusIndicator>;
