"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { formatDateTime, pluralize } from "@/lib/format";

import { fetchScheduleInput } from "../api/events-api";
import { useSchedule, useSchedules } from "../hooks/use-events";
import { scheduleHref, scheduleText } from "../lib/targets";
import type { TSchedule } from "../types";
import { EventsNotice, HiddenInput, linkClass, retryText, ROOT, StateText, TargetText } from "./parts";

const when = (iso: string | null) => <span className="num">{formatDateTime(iso) ?? "-"}</span>;

export function SchedulesScreen() {
  const query = useSchedules();
  const rows = query.data?.schedules ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Schedules"
      count={query.data ? rows.length : undefined}
      description="EventBridge Scheduler: calls a target at a time, or again and again. Rules with a schedule are under Rules."
      notice={<EventsNotice />}
      query={query}
    >
      <SimpleTable<TSchedule>
        rows={rows}
        keyOf={(s) => s.arn}
        empty="No schedules. Create one with Terraform or the AWS CLI."
        columns={[
          {
            header: "Name",
            cell: (s) => (
              <Link href={scheduleHref(s.group, s.name)} className={linkClass}>
                {s.name}
              </Link>
            ),
          },
          { header: "State", cell: (s) => <StateText state={s.state} /> },
          { header: "Group", cell: (s) => s.group },
          { header: "Runs", cell: (s) => <span className="num">{scheduleText(s.expression)}</span> },
          { header: "Time zone", cell: (s) => s.timezone },
          { header: "Target", cell: (s) => <TargetText arn={s.targetArn} /> },
          { header: "Created", cell: (s) => when(s.createdAt) },
        ]}
      />
    </ListPage>
  );
}

export function ScheduleScreen({ group, name }: { group: string; name: string }) {
  const query = useSchedule(group, name);
  const s = query.data;
  return (
    <DetailPage root={ROOT} section="Schedules" sectionHref="/eventbridge/schedules" name={name || "Schedule"} noun="schedule" missingCode="SCHEDULE_NOT_FOUND" notice={<EventsNotice />} query={query}>
      {s ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "State", value: <StateText state={s.state} /> },
                { label: "Group", value: s.group },
                { label: "Runs", value: s.expression === scheduleText(s.expression) ? s.expression : `${scheduleText(s.expression)} (${s.expression})` },
                { label: "Time zone", value: s.timezone },
                { label: "Flexible window", value: s.flexibleMinutes === null ? "Off" : `Within ${pluralize(s.flexibleMinutes, "minute")}` },
                { label: "After the last run", value: s.afterCompletion === "DELETE" ? "The schedule is deleted" : "The schedule stays" },
                { label: "Starts", value: s.startAt ? when(s.startAt) : "At once" },
                { label: "Ends", value: s.endAt ? when(s.endAt) : "Never" },
                { label: "Description", value: s.description ?? "-" },
                { label: "Created", value: when(s.createdAt) },
                { label: "Changed", value: when(s.modifiedAt) },
                { label: "ARN", value: <CopyText value={s.arn} label="schedule ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Target">
            <KeyValueGrid
              items={[
                { label: "Calls", value: <TargetText arn={s.targetArn} /> },
                { label: "Role", value: <CopyText value={s.roleArn} label="role ARN" /> },
                { label: "Input", value: s.hasInput ? <HiddenInput label="input of the schedule" read={() => fetchScheduleInput(group, name)} /> : "None" },
                { label: "Retries", value: retryText(s.retryAttempts, s.maxAgeSeconds) },
                { label: "Dead-letter queue", value: s.deadLetterArn ? <TargetText arn={s.deadLetterArn} /> : "None: what can't be delivered is lost" },
                { label: "Target ARN", value: <CopyText value={s.targetArn} label="target ARN" /> },
              ]}
            />
          </ConsoleContainer>
        </>
      ) : null}
    </DetailPage>
  );
}
