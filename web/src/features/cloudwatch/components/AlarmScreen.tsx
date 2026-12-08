"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { groupHref, groupOfPolicyArn } from "@/features/autoscaling/lib/autoscaling";
import { deliveryText, endpointInfo, topicHref } from "@/features/sns/lib/sns";
import type { TSubscription } from "@/features/sns/types";
import { errorMessage } from "@/lib/form-errors";

import { useAlarm, useDeleteAlarm } from "../hooks/use-cloudwatch";
import { conditionText, dimensionsText, metricsHref, MISSING_LABELS, periodText, stateText } from "../lib/cloudwatch";
import type { TAlarmAction, TAlarmDetails, THistoryItem } from "../types";
import { AlarmDialog } from "./AlarmDialog";
import { MetricChart } from "./MetricChart";
import { AlarmLink, AlarmState, CloudWatchNotice, linkClass, none, ROOT, stamp } from "./parts";
import { SetStateDialog } from "./SetStateDialog";

/** `to`: when the window was read. */
function WhyPanel({ a, to }: { a: TAlarmDetails; to: number }) {
  const window = a.window;
  const from = a.metric ? to - a.metric.period * 1000 * Math.max((a.evaluationPeriods ?? 1) + 10, 15) : to;
  return (
    <ConsoleContainer title="Why it is in this state" description="CloudWatch's own reason, and how the alarm decides.">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <AlarmState state={a.state} />
          <p className="max-w-4xl break-words text-pretty">{a.reason || "No reason yet: the alarm hasn't been evaluated."}</p>
        </div>
        <ul aria-label="How the alarm decides" className="flex max-w-4xl list-disc flex-col gap-1 pl-5 text-pretty">
          {a.explain.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
        {window && a.metric ? (
          <div className="flex flex-col gap-1">
            <h3 className="font-bold">
              {a.metric.stat} of {a.metric.name} per {periodText(a.metric.period)}
            </h3>
            <MetricChart points={window} from={from} to={to} period={a.metric.period} label={`${a.metric.stat} of ${a.metric.name}`} threshold={a.threshold} breaching={window.map((p) => p.breaching)} />
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function ChildrenPanel({ a }: { a: TAlarmDetails }) {
  if (a.kind !== "composite") return null;
  return (
    <ConsoleContainer title={`Alarms in the rule (${a.children.length})`} description="The composite alarm changes when its rule's result changes; its children notify on their own as well.">
      <div className="flex flex-col gap-3">
        <pre className="overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">{a.rule}</pre>
        <SimpleTable<{ name: string; state: TAlarmDetails["state"] | null }>
          rows={a.children}
          keyOf={(c) => c.name}
          empty="The rule names no alarm."
          columns={[
            { header: "Alarm", cell: (c) => (c.state ? <AlarmLink name={c.name} /> : <span className="break-all">{c.name}</span>) },
            { header: "State", cell: (c) => (c.state ? <AlarmState state={c.state} /> : <StatusIndicator type="error">Doesn&apos;t exist</StatusIndicator>) },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function Subscribers({ subs }: { subs: TSubscription[] }) {
  if (!subs.length) return <StatusIndicator type="error">No subscriptions: nobody gets it</StatusIndicator>;
  return (
    <ul className="flex flex-col gap-1">
      {subs.map((s) => {
        const e = endpointInfo(s.protocol, s.endpoint);
        const d = deliveryText(s);
        return (
          <li key={s.arn ?? s.endpoint} className="flex flex-col">
            <span className="break-all">
              {e.kind}{" "}
              {e.href ? (
                <Link href={e.href} className={linkClass}>
                  {e.name}
                </Link>
              ) : (
                e.name
              )}
            </span>
            <StatusIndicator type={d.type}>{d.text}</StatusIndicator>
          </li>
        );
      })}
    </ul>
  );
}

const KIND_LABELS: Record<TAlarmAction["kind"], string> = { sns: "SNS topic", autoscaling: "Auto Scaling policy", ec2: "EC2 action", lambda: "Lambda function", other: "Other" };

function ActionsPanel({ a }: { a: TAlarmDetails }) {
  return (
    <ConsoleContainer title={`Notifications (${a.actions.length})`} description="What runs when the state changes, followed to who gets the message.">
      <SimpleTable<TAlarmAction>
        rows={a.actions}
        keyOf={(x) => `${x.on}:${x.arn}`}
        empty={a.actionsEnabled ? "No actions: a change of state notifies no one." : "No actions."}
        columns={[
          { header: "On", cell: (x) => stateText(x.on) },
          {
            header: "Target",
            cell: (x) => (
              <span className="flex flex-col break-all">
                <span className="text-xs text-counter">{KIND_LABELS[x.kind]}</span>
                {x.kind === "sns" && x.topic?.exists ? (
                  <Link href={topicHref(x.arn)} className={linkClass}>
                    {x.name}
                  </Link>
                ) : x.kind === "autoscaling" && groupOfPolicyArn(x.arn) ? (
                  <span>
                    {x.name.replace(/^policyName\//, "")} in{" "}
                    <Link href={groupHref(groupOfPolicyArn(x.arn) ?? "")} className={linkClass}>
                      {groupOfPolicyArn(x.arn)}
                    </Link>
                  </span>
                ) : (
                  x.name
                )}
              </span>
            ),
          },
          {
            header: "Who gets it",
            cell: (x) =>
              !a.actionsEnabled ? (
                <StatusIndicator type="stopped">Actions are disabled</StatusIndicator>
              ) : x.topic ? (
                x.topic.exists ? (
                  <Subscribers subs={x.topic.subscriptions} />
                ) : (
                  <StatusIndicator type="error">The topic doesn&apos;t exist</StatusIndicator>
                )
              ) : x.kind === "autoscaling" ? (
                <span className="text-counter">Changes the group&apos;s capacity: its page says how</span>
              ) : (
                <span className="text-counter">Not checked: the emulator doesn&apos;t run it</span>
              ),
          },
        ]}
      />
    </ConsoleContainer>
  );
}

function HistoryPanel({ items }: { items: THistoryItem[] }) {
  return (
    <ConsoleContainer title="History" description="The last 20 changes, newest first. An action's entry means SNS took the message, not that it arrived.">
      <SimpleTable<THistoryItem>
        rows={items}
        keyOf={(h) => `${h.at}:${h.type}:${h.summary}`}
        empty="No history yet."
        columns={[
          { header: "Time", cell: (h) => stamp(h.at) },
          { header: "Type", cell: (h) => ({ StateUpdate: "State update", ConfigurationUpdate: "Configuration", Action: "Action" })[h.type] ?? h.type },
          { header: "Summary", cell: (h) => <span className="break-words">{h.summary}</span> },
        ]}
      />
    </ConsoleContainer>
  );
}

export function AlarmScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useAlarm(name);
  const remove = useDeleteAlarm();
  const [dialog, setDialog] = useState<"edit" | "state" | "delete" | null>(null);
  const a = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Alarms"
      sectionHref="/cloudwatch"
      name={name || "Alarm"}
      noun="alarm"
      missingCode="ALARM_NOT_FOUND"
      notice={<CloudWatchNotice />}
      query={query}
      actions={
        a ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("state")}>Set state</ConsoleButton>
            {a.kind === "metric" && a.metric ? <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton> : null}
          </>
        ) : null
      }
    >
      {a ? (
        <>
          <WhyPanel a={a} to={query.dataUpdatedAt} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: a.kind === "composite" ? "Composite alarm" : "Metric alarm" },
                { label: "Last change", value: stamp(a.updatedAt) },
                { label: "Actions", value: a.actionsEnabled ? "Enabled" : "Disabled" },
                ...(a.metric
                  ? [
                      { label: "Namespace", value: <Link href={metricsHref(a.metric.namespace)} className={linkClass}>{a.metric.namespace}</Link> },
                      { label: "Metric", value: a.metric.name },
                      { label: "Dimensions", value: a.metric.dimensions.length ? <span className="break-all">{dimensionsText(a.metric.dimensions)}</span> : "None" },
                      { label: "Condition", value: conditionText(a) },
                      { label: "Missing data", value: MISSING_LABELS[a.treatMissing ?? "missing"] ?? a.treatMissing },
                    ]
                  : []),
                { label: "Description", value: a.description || none },
                { label: "ARN", value: <CopyText value={a.arn} label="alarm ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ChildrenPanel a={a} />
          <ActionsPanel a={a} />
          <HistoryPanel items={a.history} />
          {dialog === "edit" ? <AlarmDialog alarm={a} onClose={() => setDialog(null)} onSaved={() => toast.success(`Alarm ${a.name} saved`)} /> : null}
          {dialog === "state" ? <SetStateDialog alarm={a} onClose={() => setDialog(null)} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete alarm ${a.name}?`}
            description="Its history goes with it. CloudWatch refuses while a composite alarm names it in its rule."
            confirmText={a.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(a.name, {
                onSuccess: () => {
                  toast.success(`Alarm ${a.name} deleted`);
                  router.push("/cloudwatch");
                },
                onError: (err) => toast.error(errorMessage(err, "CloudWatch refused to delete the alarm")),
              })
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
