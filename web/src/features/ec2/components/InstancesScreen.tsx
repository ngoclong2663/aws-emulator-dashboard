"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RefreshButton } from "@/components/console/RefreshButton";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { TextFilter } from "@/components/console/TextFilter";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime, pluralize } from "@/lib/format";

import { useInstances } from "../hooks/use-ec2";
import { stateStatus, stateText } from "../instance-state";
import type { TInstance } from "../types";
import { ComputeNotice } from "./ComputeNotice";
import { InstanceActions } from "./InstanceActions";

const STATES = ["running", "stopped", "pending", "stopping", "shutting-down", "terminated"];
type TStateFilter = "active" | "all" | (typeof STATES)[number];

function useInstancesScreen() {
  const query = useInstances();
  const [filter, setFilter] = useState("");
  const [state, setState] = useState<TStateFilter>("active");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const instances = useMemo(() => query.data?.instances ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return instances.filter(
      (i) =>
        (state === "all" || (state === "active" ? i.state !== "terminated" : i.state === state)) &&
        (!needle || `${i.name ?? ""} ${i.id} ${i.type} ${i.privateIp ?? ""} ${i.publicIp ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [instances, filter, state]);
  // Only rows on screen count, so a hidden instance is never acted on.
  const selected = useMemo(() => visible.filter((i) => picked.has(i.id)), [visible, picked]);
  const pick = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  return { query, instances, visible, selected, pick, clear: () => setPicked(new Set()), filter, setFilter, state, setState };
}

function InstancesTable({ rows, selected, onPick }: { rows: TInstance[]; selected: TInstance[]; onPick: (ids: string[], on: boolean) => void }) {
  const picked = new Set(selected.map((i) => i.id));
  const all = rows.length > 0 && selected.length === rows.length;
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <Checkbox aria-label="Select all instances" checked={all} indeterminate={selected.length > 0 && !all} onCheckedChange={() => onPick(rows.map((i) => i.id), !all)} />
          </DataHead>
          {["Name", "Instance ID", "State", "Type", "Private IP", "Public IP", "Zone", "Launched"].map((h) => (
            <DataHead key={h}>{h}</DataHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((i) => (
          <DataRow key={i.id} data-state={picked.has(i.id) ? "selected" : undefined}>
            <TableCell>
              <Checkbox aria-label={`Select ${i.name ?? i.id}`} checked={picked.has(i.id)} onCheckedChange={() => onPick([i.id], !picked.has(i.id))} />
            </TableCell>
            <TableCell className="max-w-48 truncate">{i.name ?? "-"}</TableCell>
            <TableCell>
              <Link href={`/ec2/instances/${i.id}`} className="font-bold text-link hover:text-link-hover hover:underline">
                {i.id}
              </Link>
            </TableCell>
            <TableCell>
              <StatusIndicator type={stateStatus(i.state)}>{stateText(i.state)}</StatusIndicator>
            </TableCell>
            <TableCell>{i.type}</TableCell>
            <TableCell className="num">{i.privateIp ?? "-"}</TableCell>
            <TableCell className="num">{i.publicIp ?? "-"}</TableCell>
            <TableCell className="text-interactive">{i.availabilityZone || "-"}</TableCell>
            <TableCell className="num text-interactive">{formatDateTime(i.launchedAt) ?? "-"}</TableCell>
          </DataRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function InstancesScreen() {
  const router = useRouter();
  const s = useInstancesScreen();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Instances" }]} />
      <ComputeNotice />
      <ConsoleContainer
        level={1}
        title="Instances"
        counter={s.query.data ? `(${s.selected.length ? `${s.selected.length}/` : ""}${s.visible.length})` : undefined}
        actions={
          <>
            <RefreshButton onClick={() => s.query.refetch()} spinning={s.query.isFetching} />
            <InstanceActions instances={s.selected} onDone={s.clear} />
            <ConsoleButton variant="primary" onClick={() => router.push("/ec2/launch")}>
              Launch instance
            </ConsoleButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <TextFilter className="min-w-64 flex-1" value={s.filter} onChange={s.setFilter} placeholder="Find instances by name, ID, type or IP" countText={pluralize(s.visible.length, "match", "matches")} />
            <ConsoleSelect
              label="State"
              className="w-48"
              value={s.state}
              onChange={s.setState}
              options={[{ value: "active", label: "Not terminated" }, { value: "all", label: "Any state" }, ...STATES.map((v) => ({ value: v, label: stateText(v) }))]}
            />
          </div>
          {s.query.error instanceof ApiClientError && s.query.error.status === 503 ? (
            <EmulatorUnavailable message={s.query.error.message} onRetry={() => s.query.refetch()} isRetrying={s.query.isFetching} />
          ) : s.query.isError ? (
            <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load instances: {s.query.error.message}</p>
          ) : s.query.isPending ? (
            <Skeleton className="h-32 w-full" />
          ) : s.visible.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">{s.instances.length ? "No instance matches these filters." : "No instances yet."}</p>
          ) : (
            <InstancesTable rows={s.visible} selected={s.selected} onPick={s.pick} />
          )}
        </div>
      </ConsoleContainer>
    </PageContent>
  );
}
