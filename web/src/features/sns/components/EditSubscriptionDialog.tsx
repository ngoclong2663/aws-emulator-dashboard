"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useQueues } from "@/features/sqs/hooks/use-queues";

import { takesRaw, useEditSubscription } from "../hooks/use-edit-subscription";
import { endpointInfo } from "../lib/sns";
import type { TSubscription } from "../types";

const NONE = "";

export function EditSubscriptionDialog({ topicArn, s, onClose }: { topicArn: string; s: TSubscription; onClose: () => void }) {
  const edit = useEditSubscription(topicArn, s, onClose);
  const queues = useQueues();
  const { kind, name } = endpointInfo(s.protocol, s.endpoint);
  const options = [
    ...(s.deadLetterQueueArn ? [] : [{ value: NONE, label: "None" }]),
    ...[...new Set([...(queues.data?.queues ?? []).filter((q) => q.type === "standard" || topicArn.endsWith(".fifo")).map((q) => q.arn), ...(s.deadLetterQueueArn ? [s.deadLetterQueueArn] : [])])]
      .sort()
      .map((arn) => ({ value: arn, label: arn.split(":").at(-1) ?? arn })),
  ];
  return (
    <FormDialog title="Edit subscription" description={`${kind} ${name}`} submitLabel="Save changes" pending={edit.pending} blocked={edit.filterInvalid} onSubmit={edit.submit} onClose={onClose}>
      {takesRaw(s.protocol) ? (
        <Field orientation="horizontal">
          <Switch id="sub-raw" checked={edit.raw} onCheckedChange={edit.setRaw} />
          <FieldLabel htmlFor="sub-raw">
            <span className="flex flex-col">
              <span className="font-bold">Raw message delivery</span>
              <span className="text-xs font-normal text-counter">The message as published. Off: SNS&apos;s JSON envelope around it.</span>
            </span>
          </FieldLabel>
        </Field>
      ) : null}
      <Field data-invalid={edit.filterInvalid}>
        <FieldLabel htmlFor="sub-filter">Filter policy</FieldLabel>
        <Textarea
          id="sub-filter"
          spellCheck={false}
          placeholder='{"kind": ["order"]}'
          value={edit.filterPolicy}
          onChange={(e) => edit.setFilterPolicy(e.target.value)}
          className="h-32 resize-y rounded-lg border-control font-mono text-[13px] leading-5"
        />
        <FieldDescription>Only messages that match it are delivered. Empty: every message.</FieldDescription>
        <FieldError errors={edit.filterInvalid ? [{ message: "Enter a JSON object, or nothing" }] : []} />
      </Field>
      <Field>
        <FieldLabel>The filter policy applies to</FieldLabel>
        <RadioRow
          label="The filter policy applies to"
          value={edit.scope}
          onChange={edit.setScope}
          options={[
            { value: "MessageAttributes", label: "Message attributes" },
            { value: "MessageBody", label: "Message body", hint: "The message must be JSON" },
          ]}
        />
      </Field>
      <Field>
        <FieldLabel>Dead-letter queue</FieldLabel>
        <ConsoleSelect label="Dead-letter queue" value={edit.deadLetter} onChange={edit.setDeadLetter} options={options} />
        <FieldDescription>Messages SNS can&apos;t deliver go there. The emulator can change it, but not remove it.</FieldDescription>
      </Field>
      {edit.problem ? (
        <ConsoleAlert type="error" title="SNS refused the change">
          {edit.problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
