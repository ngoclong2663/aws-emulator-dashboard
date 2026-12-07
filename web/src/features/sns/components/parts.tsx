"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { CopyText } from "@/components/console/CopyText";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { JsonBlock } from "@/features/iam/components/JsonBlock";

import { endpointInfo, keyStatement, nameOf, permissionCommand, queueStatement, topicHref } from "../lib/sns";
import type { TSubscription } from "../types";

export const ROOT = { label: "Amazon SNS", href: "/sns" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const SnsNotice = () => (
  <ConsoleAlert>
    AWS Emulator delivers to SQS queues and Lambda functions and checks their policies and keys, as AWS does. Email, SMS and HTTP endpoints get nothing. Topics are lost when it stops.
  </ConsoleAlert>
);

export const TopicLink = ({ arn }: { arn: string }) => (
  <Link href={topicHref(arn)} className={linkClass}>
    {nameOf(arn)}
  </Link>
);

/** Named, and linked when it has a page. A missing queue or function has none. */
export function EndpointText({ s }: { s: TSubscription }) {
  const { kind, name, href } = endpointInfo(s.protocol, s.endpoint);
  return (
    <span className="break-all">
      <span className="text-counter">{kind}</span>{" "}
      {href && s.check?.access !== "missing" ? (
        <Link href={href} className={linkClass}>
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
    </span>
  );
}

const Fix = ({ intro, text, label }: { intro: string; text: string; label: string }) => (
  <div className="flex flex-col gap-2">
    <p>
      {intro} <CopyText value={text} label={label} iconOnly />
    </p>
    <JsonBlock text={text} label={label[0].toUpperCase() + label.slice(1)} />
  </div>
);

/** What to add so the topic can deliver: a queue statement, a key statement, or a Lambda permission. */
export function Fixes({ s, topicArn }: { s: TSubscription; topicArn: string }) {
  const c = s.check;
  if (!c || s.pending) return null;
  const { name } = endpointInfo(s.protocol, s.endpoint);
  const deadLetter = s.deadLetterQueueArn && c.deadLetterAccess === "refused" ? s.deadLetterQueueArn : null;
  return (
    <>
      {c.access === "refused" && s.protocol === "sqs" ? <Fix intro={`${name} needs this statement in its queue policy:`} text={queueStatement(s.endpoint, topicArn)} label={`statement for ${name}`} /> : null}
      {c.access === "refused" && s.protocol === "lambda" ? (
        <div className="flex flex-col gap-2">
          <p>
            {name} needs this permission before the topic may call it: <CopyText value={permissionCommand(name, topicArn)} label={`permission for ${name}`} iconOnly />
          </p>
          <pre aria-label={`Permission for ${name}`} className="max-h-64 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
            {permissionCommand(name, topicArn)}
          </pre>
        </div>
      ) : null}
      {c.key?.access === "refused" ? <Fix intro={`The key of ${name} needs this statement in its key policy:`} text={keyStatement(topicArn)} label={`key statement for ${name}`} /> : null}
      {deadLetter ? <Fix intro={`The dead-letter queue ${nameOf(deadLetter)} needs this statement in its queue policy:`} text={queueStatement(deadLetter, topicArn)} label={`statement for ${nameOf(deadLetter)}`} /> : null}
    </>
  );
}

export const Count = ({ value }: { value: number | null }) => <span className="num">{value === null ? "No record" : value.toLocaleString("en-US")}</span>;

export const TypeText = ({ fifo }: { fifo: boolean }) => <StatusIndicator type="info">{fifo ? "FIFO" : "Standard"}</StatusIndicator>;
