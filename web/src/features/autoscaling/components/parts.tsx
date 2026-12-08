"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { groupHref, healthType, lifecycleType } from "../lib/autoscaling";

export const ROOT = { label: "EC2", href: "/ec2/instances" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const AutoScalingNotice = () => (
  <ConsoleAlert>
    AWS Emulator launches, replaces and scales the instances, and its alarms run scaling policies. The instances don&apos;t boot, so no CPU load or app health drives them.
  </ConsoleAlert>
);

export const GroupLink = ({ name }: { name: string }) => (
  <Link href={groupHref(name)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const InstanceLink = ({ id }: { id: string }) => (
  <Link href={`/ec2/instances/${id}`} className={`${linkClass} font-mono text-[13px]`}>
    {id}
  </Link>
);

export const Lifecycle = ({ state }: { state: string }) => <StatusIndicator type={lifecycleType(state)}>{state}</StatusIndicator>;
export const Health = ({ health }: { health: string }) => <StatusIndicator type={healthType(health)}>{health}</StatusIndicator>;

export const none = <span className="text-counter">-</span>;

export const stamp = (iso: string | null) => (iso ? <span className="num">{new Date(iso).toLocaleString("en-US", { hour12: false })}</span> : none);
