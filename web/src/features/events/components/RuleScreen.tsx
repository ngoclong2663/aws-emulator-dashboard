"use client";

import { useRouter } from "next/navigation";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { addPermissionCommand } from "@/features/lambda/lib/commands";
import { ApiClientError } from "@/lib/api-client";
import { formatCount, pluralize } from "@/lib/format";

import { fetchRuleInput } from "../api/events-api";
import { useRule } from "../hooks/use-events";
import { INPUT_TEXT, isFunctionArn, prettyJson, queueStatement, scheduleText, sendHref, targetInfo } from "../lib/targets";
import type { TRuleDetails, TTarget } from "../types";
import { AccessText, EventsNotice, HiddenInput, retryText, ROOT, StateText, TargetText } from "./parts";

/** Where the target's events come from, and whether they can get there. */
function TargetPanel({ rule, target: t }: { rule: TRuleDetails; target: TTarget }) {
  const { needs } = targetInfo(t.arn);
  const refused = [t.access === "refused" ? t.arn : null, t.deadLetterAccess === "refused" ? t.deadLetterArn : null].filter((arn) => arn !== null);
  const hidden = t.input === "constant" || t.input === "transformer";
  return (
    <ConsoleContainer title={`Target ${t.id}`}>
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            { label: "Sends to", value: <TargetText arn={t.arn} access={t.access} /> },
            { label: "Delivery", value: <AccessText access={t.access} arn={t.arn} /> },
            { label: "It needs", value: needs },
            {
              label: "Receives",
              value: (
                <span>
                  {INPUT_TEXT[t.input]}
                  {t.inputPath ? <span className="font-mono text-[13px]"> {t.inputPath}</span> : null}
                </span>
              ),
            },
            ...(hidden ? [{ label: "Input", value: <HiddenInput label={`input of target ${t.id}`} read={() => fetchRuleInput(rule.bus, rule.name, t.id)} /> }] : []),
            { label: "Role", value: t.roleArn ? <CopyText value={t.roleArn} label="role ARN" /> : "None" },
            { label: "Retries", value: retryText(t.retryAttempts, t.maxAgeSeconds) },
            {
              label: "Dead-letter queue",
              value: t.deadLetterArn ? (
                <span className="flex flex-col">
                  <TargetText arn={t.deadLetterArn} access={t.deadLetterAccess} />
                  <AccessText access={t.deadLetterAccess} arn={t.deadLetterArn} />
                </span>
              ) : (
                "None: what can't be delivered is lost"
              ),
            },
            { label: "ARN", value: <CopyText value={t.arn} label={`ARN of target ${t.id}`} /> },
          ]}
        />
        {refused.map((arn) =>
          isFunctionArn(arn) ? (
            <div key={arn} className="flex flex-col gap-2">
              <p>
                <span className="font-bold">{targetInfo(arn).name}</span> needs this permission before the rule may call it:{" "}
                <CopyText value={addPermissionCommand(targetInfo(arn).name, rule.name, rule.arn)} label={`permission for ${targetInfo(arn).name}`} iconOnly />
              </p>
              <pre aria-label={`Permission for ${targetInfo(arn).name}`} className="max-h-64 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
                {addPermissionCommand(targetInfo(arn).name, rule.name, rule.arn)}
              </pre>
            </div>
          ) : (
            <div key={arn} className="flex flex-col gap-2">
              <p>
                <span className="font-bold">{targetInfo(arn).name}</span> needs this statement in its queue policy:{" "}
                <CopyText value={queueStatement(arn, rule.arn)} label={`statement for ${targetInfo(arn).name}`} iconOnly />
              </p>
              <JsonBlock text={queueStatement(arn, rule.arn)} label={`Statement for ${targetInfo(arn).name}`} />
            </div>
          ),
        )}
      </div>
    </ConsoleContainer>
  );
}

function Delivery({ rule }: { rule: TRuleDetails }) {
  if (!rule.failedLastHour) return null;
  return (
    <ConsoleAlert type="error" title={`${pluralize(rule.failedLastHour, "delivery", "deliveries")} failed in the last hour`}>
      The sender saw no error. Look at what each target needs below.
    </ConsoleAlert>
  );
}

export function RuleScreen({ bus, name }: { bus: string; name: string }) {
  const router = useRouter();
  const query = useRule(bus, name);
  const r = query.data;
  const noBus = query.error instanceof ApiClientError && query.error.code === "BUS_NOT_FOUND";
  return (
    <DetailPage
      root={ROOT}
      section="Rules"
      sectionHref="/eventbridge/rules"
      name={name || "Rule"}
      noun="rule"
      missingCode={noBus ? "BUS_NOT_FOUND" : "RULE_NOT_FOUND"}
      notice={<EventsNotice />}
      query={query}
      actions={
        r?.pattern && !r.managedBy ? (
          <ConsoleButton variant="primary" onClick={() => router.push(sendHref(bus))}>
            Send event
          </ConsoleButton>
        ) : null
      }
    >
      {r ? (
        <>
          <Delivery rule={r} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "State", value: <StateText state={r.state} /> },
                { label: "Event bus", value: r.bus },
                { label: "Failed deliveries, last hour", value: <span className="num">{r.failedLastHour === null ? "No record" : formatCount(r.failedLastHour)}</span> },
                { label: "Description", value: r.description ?? "-" },
                ...(r.schedule ? [{ label: "Schedule", value: `${scheduleText(r.schedule)} (${r.schedule}), UTC` }] : []),
                { label: "Made by", value: r.managedBy ?? "You" },
                ...(r.roleArn ? [{ label: "Role", value: <CopyText value={r.roleArn} label="rule role ARN" /> }] : []),
                { label: "ARN", value: <CopyText value={r.arn} label="rule ARN" /> },
              ]}
            />
          </ConsoleContainer>
          {r.targets.length === 0 ? (
            <ConsoleAlert type="warning" title="This rule has no targets">
              Nothing receives its events.
            </ConsoleAlert>
          ) : (
            r.targets.map((t) => <TargetPanel key={t.id} rule={r} target={t} />)
          )}
          {r.pattern ? (
            <ConsoleContainer title="Event pattern" description="An event that matches goes to every target above.">
              <JsonBlock text={prettyJson(r.pattern)} label="Event pattern" />
            </ConsoleContainer>
          ) : null}
        </>
      ) : null}
    </DetailPage>
  );
}
