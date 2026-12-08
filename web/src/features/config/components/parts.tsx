"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useConfigStatus } from "../hooks/use-config";
import { COMPLIANCE_LABELS, ruleHref, RULES_HREF, SETTINGS_HREF } from "../lib/config";
import type { TCompliance } from "../types";

export { CheckList, linkClass, mono, none, stamp, Toggle } from "@/features/stepfunctions/components/parts";

export const ROOT = { label: "Config", href: RULES_HREF };

const TYPES: Record<TCompliance, "success" | "error" | "info" | "stopped"> = {
  COMPLIANT: "success",
  NON_COMPLIANT: "error",
  INSUFFICIENT_DATA: "info",
  NOT_APPLICABLE: "stopped",
};

export const Compliance = ({ value }: { value: TCompliance | null }) =>
  value ? <StatusIndicator type={TYPES[value]}>{COMPLIANCE_LABELS[value]}</StatusIndicator> : <StatusIndicator type="pending">Not evaluated</StatusIndicator>;

export const RuleLink = ({ name }: { name: string }) => (
  <Link href={ruleHref(name)} className="font-bold break-all text-link hover:text-link-hover hover:underline">
    {name}
  </Link>
);

/** What the emulator records and answers, and whether the recorder runs now. */
export function ConfigNotice() {
  const status = useConfigStatus();
  const r = status.data?.recorder;
  return (
    <>
      <ConsoleAlert>
        <span className="block max-w-[75ch]">
          AWS Emulator records S3 buckets and SQS queues, each when it is created or changed while the recorder runs, and answers four managed rules: bucket versioning, bucket default encryption, required tags and the IAM password policy. Other rules stay at Insufficient data. A running recorder reads every bucket and queue about twice a second, which fills event history in minutes.
        </span>
      </ConsoleAlert>
      {status.data && !r?.recording ? (
        <ConsoleAlert type="warning" title={r ? "The recorder is stopped" : "Config isn't set up"}>
          <span className="block max-w-[75ch]">
            {r ? "Rules still evaluate, but only against what was recorded before it stopped. " : "Rules have nothing to evaluate until a recorder runs. "}
            <Link href={SETTINGS_HREF} className="font-bold text-link hover:text-link-hover hover:underline">
              {r ? "Start it in Settings" : "Set it up in Settings"}
            </Link>
            .
          </span>
        </ConsoleAlert>
      ) : null}
    </>
  );
}
