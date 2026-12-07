"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useAlarms } from "../hooks/use-cloudwatch";
import { alarmHref, conditionText } from "../lib/cloudwatch";
import type { TAlarm, TAlarmState } from "../types";
import { AlarmDialog } from "./AlarmDialog";
import { AlarmLink, AlarmState, CloudWatchNotice, none, ROOT, stamp } from "./parts";

const STATE_ORDER: Record<TAlarmState, number> = { ALARM: 0, INSUFFICIENT_DATA: 1, OK: 2 };

export function AlarmsScreen() {
  const router = useRouter();
  const query = useAlarms();
  const [filter, setFilter] = useState("");
  const [state, setState] = useState<"" | TAlarmState>("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.alarms ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all
    .filter((a) => (!state || a.state === state) && (!needle || [a.name, conditionText(a)].some((x) => x.toLowerCase().includes(needle))))
    .sort((x, y) => STATE_ORDER[x.state] - STATE_ORDER[y.state] || x.name.localeCompare(y.name));
  const inAlarm = all.filter((a) => a.state === "ALARM").length;
  return (
    <ListPage
      root={ROOT}
      title="Alarms"
      count={query.data ? rows.length : undefined}
      description={`An alarm watches one metric, or other alarms, and notifies when its state changes. ${inAlarm ? `${pluralize(inAlarm, "alarm is", "alarms are")} in alarm.` : ""}`.trim()}
      notice={<CloudWatchNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create alarm
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="min-w-0 flex-1">
            <TextFilter value={filter} onChange={setFilter} placeholder="Find alarms by name or condition" countText={pluralize(rows.length, "match", "matches")} />
          </div>
          <ConsoleSelect
            label="State"
            value={state}
            onChange={setState}
            className="md:w-48"
            options={[
              { value: "", label: "Any state" },
              { value: "ALARM", label: "In alarm" },
              { value: "INSUFFICIENT_DATA", label: "Insufficient data" },
              { value: "OK", label: "OK" },
            ]}
          />
        </div>
        <SimpleTable<TAlarm>
          rows={rows}
          keyOf={(a) => a.arn || a.name}
          empty={all.length ? "No alarm matches." : "No alarms."}
          columns={[
            { header: "Name", cell: (a) => <AlarmLink name={a.name} /> },
            { header: "State", cell: (a) => <AlarmState state={a.state} /> },
            { header: "Last change", cell: (a) => stamp(a.updatedAt) },
            { header: "Conditions", cell: (a) => <span className={a.kind === "composite" ? "font-mono text-[13px] break-all" : undefined}>{conditionText(a)}</span> },
            { header: "Notifications", cell: (a) => (!a.actionsEnabled ? "Disabled" : a.alarmActions.length + a.okActions.length + a.insufficientActions.length ? pluralize(a.alarmActions.length + a.okActions.length + a.insufficientActions.length, "action") : none) },
          ]}
        />
      </div>
      {creating ? <AlarmDialog alarm={null} onClose={() => setCreating(false)} onSaved={(name) => router.push(alarmHref(name))} /> : null}
    </ListPage>
  );
}
