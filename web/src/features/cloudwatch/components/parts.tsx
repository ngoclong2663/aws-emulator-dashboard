"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { alarmHref, logGroupHref, stateText, stateType } from "../lib/cloudwatch";
import type { TAlarmState } from "../types";

export const ROOT = { label: "CloudWatch", href: "/cloudwatch" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const CloudWatchNotice = () => (
  <ConsoleAlert>AWS Emulator evaluates alarms about every 30 seconds and runs their actions. Metrics, alarms and logs are lost when it stops.</ConsoleAlert>
);

export const AlarmState = ({ state }: { state: TAlarmState }) => <StatusIndicator type={stateType(state)}>{stateText(state)}</StatusIndicator>;

export const AlarmLink = ({ name }: { name: string }) => (
  <Link href={alarmHref(name)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const LogGroupLink = ({ name }: { name: string }) => (
  <Link href={logGroupHref(name)} className={`${linkClass} break-all`}>
    {name}
  </Link>
);

export const none = <span className="text-counter">-</span>;

export const stamp = (iso: string | null) => (iso ? <span className="num">{new Date(iso).toLocaleString("en-US", { hour12: false })}</span> : none);
