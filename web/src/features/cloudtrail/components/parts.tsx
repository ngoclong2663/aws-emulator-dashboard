"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { EVENTS_HREF, trailHref } from "../lib/cloudtrail";

export { CheckList, linkClass, mono, none, stamp, Toggle } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "CloudTrail", href: EVENTS_HREF };

export const TrailNotice = () => (
  <ConsoleAlert>
    <span className="block max-w-[75ch]">
      AWS Emulator records every API call in event history, and trails deliver real log files to S3. It keeps only about the newest 20,000 calls, and credits calls by IAM users other than its own to the user <span className="font-mono text-[13px]">emulator</span>; calls made under an assumed role name the role.
    </span>
  </ConsoleAlert>
);

export const TrailLink = ({ name }: { name: string }) => (
  <Link href={trailHref(name)} className="font-bold break-all text-link hover:text-link-hover hover:underline">
    {name}
  </Link>
);

export const Result = ({ error }: { error: string | null }) =>
  error ? <StatusIndicator type="error">{error}</StatusIndicator> : <StatusIndicator type="success">Succeeded</StatusIndicator>;

export const Logging = ({ on }: { on: boolean }) => (on ? <StatusIndicator type="success">Logging</StatusIndicator> : <StatusIndicator type="stopped">Not logging</StatusIndicator>);
