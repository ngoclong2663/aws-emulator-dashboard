"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useReveal } from "../hooks/use-events";
import { accessOf, ruleHref, targetInfo } from "../lib/targets";
import type { TAccess, TInput } from "../types";

export const ROOT = { label: "EventBridge", href: "/eventbridge/rules" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const EventsNotice = () => (
  <ConsoleAlert>
    AWS Emulator really delivers events. Targets have the emulator&apos;s limits: a Lambda function runs only Node.js or Python, without a database or the internet. Schedules are lost when the emulator stops.
  </ConsoleAlert>
);

export const RuleLink = ({ bus, name }: { bus: string; name: string }) => (
  <Link href={ruleHref(bus, name)} className={linkClass}>
    {name}
  </Link>
);

/** Named, and linked when it has a page. A missing queue has none. */
export function TargetText({ arn, access = null }: { arn: string; access?: TAccess }) {
  const { kind, name, href } = targetInfo(arn);
  return (
    <span className="break-all">
      <span className="text-counter">{kind}</span>{" "}
      {href && access !== "missing" ? (
        <Link href={href} className={linkClass}>
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
    </span>
  );
}

export function AccessText({ access, arn }: { access: TAccess; arn: string }) {
  if (!access) return <span className="text-counter">Not checked</span>;
  const { type, text } = accessOf(access, arn);
  return <StatusIndicator type={type}>{text}</StatusIndicator>;
}

/** "ENABLED" → "Enabled". */
export const StateText = ({ state }: { state: string }) => (
  <StatusIndicator type={state.startsWith("ENABLED") ? "success" : "stopped"}>{state ? state[0] + state.slice(1).toLowerCase().replaceAll("_", " ") : "-"}</StatusIndicator>
);

/** An input may hold a secret: it is read only when asked for, and forgotten when the page is left. */
export const HiddenInput = ({ label, read }: { label: string; read: () => Promise<TInput> }) => (
  <ResetOnLeave>
    <Reveal label={label} read={read} />
  </ResetOnLeave>
);

function Reveal({ label, read }: { label: string; read: () => Promise<TInput> }) {
  const reveal = useReveal(read);
  if (reveal.data) {
    return (
      <pre aria-label={label} className="max-h-64 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
        {reveal.data.input ?? "None"}
      </pre>
    );
  }
  return (
    <span>
      <ConsoleButton variant="link" className="h-auto px-0 py-0 underline underline-offset-4" aria-label={`Show ${label}`} disabled={reveal.isPending} onClick={() => reveal.mutate()}>
        {reveal.isPending ? "Reading…" : "Show"}
      </ConsoleButton>
      {reveal.isError ? <span className="ml-2 text-negative">{reveal.error.message}</span> : null}
    </span>
  );
}

/** The retry settings of a target or a schedule. */
export const retryText = (attempts: number | null, seconds: number | null) =>
  attempts === null && seconds === null ? "Default" : [attempts === null ? null : `${attempts} attempts`, seconds === null ? null : `for at most ${seconds} s`].filter(Boolean).join(", ");
