"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RefreshButton } from "@/components/console/RefreshButton";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TargetGroupsTable } from "@/features/elb/components/ListScreens";
import { useTargetGroups } from "@/features/elb/hooks/use-elb";
import { useTopology } from "@/features/vpc/hooks/use-vpc";
import { ruleText } from "@/features/vpc/rule-text";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

import { useConsole, useInstance } from "../hooks/use-ec2";
import { stateStatus, stateText } from "../instance-state";
import type { TInstanceDetails } from "../types";
import { ChangeTypeDialog } from "./ChangeTypeDialog";
import { ComputeNotice } from "./ComputeNotice";
import { InstanceActions } from "./InstanceActions";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const code = "max-h-96 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap";

/** Missing or malformed: either way there is no such instance to show. */
const isMissing = (err: unknown) => err instanceof ApiClientError && (err.code === "INSTANCE_NOT_FOUND" || err.code === "VALIDATION_FAILED");

function NetworkTab({ instance }: { instance: TInstanceDetails }) {
  const topology = useTopology(instance.vpcId ?? "", instance.vpcId !== null);
  const targetGroups = useTargetGroups({ instance: instance.id });
  const groups = topology.data?.securityGroups ?? [];
  const mine = groups.filter((g) => instance.groups.some((i) => i.id === g.id));
  const subnet = topology.data?.subnets.find((s) => s.id === instance.subnetId);
  return (
    <div className="flex flex-col gap-5">
      <ConsoleContainer title="Network">
        <KeyValueGrid
          items={[
            { label: "VPC", value: instance.vpcId ? <Link href={`/vpc/${instance.vpcId}`} className={linkClass}>{topology.data?.vpc.name ?? instance.vpcId}</Link> : "-" },
            { label: "Subnet", value: subnet ? `${subnet.name ?? subnet.id} (${subnet.cidr}, ${subnet.kind})` : (instance.subnetId ?? "-") },
            { label: "Availability Zone", value: instance.availabilityZone || "-" },
            { label: "Private IP", value: <span className="num">{instance.privateIp ?? "-"}</span> },
            { label: "Public IP", value: <span className="num">{instance.publicIp ?? "-"}</span> },
          ]}
        />
      </ConsoleContainer>
      {mine.map((g) => (
        <ConsoleContainer key={g.id} title={`Security group ${g.name}`} description={<span className="font-mono text-[13px]">{g.id}</span>}>
          <SimpleTable
            rows={g.rules}
            keyOf={(r) => r.id}
            empty="No rules."
            columns={[
              { header: "Direction", cell: (r) => (r.direction === "inbound" ? "Inbound" : "Outbound") },
              { header: "Allows", cell: (r) => <span className="font-bold">{ruleText(r, g.id, groups)}</span> },
              { header: "Description", cell: (r) => r.description ?? "-" },
            ]}
          />
        </ConsoleContainer>
      ))}
      <ConsoleContainer title="Target groups" counter={targetGroups.data ? `(${targetGroups.data.targetGroups.length})` : undefined}>
        {targetGroups.isError ? (
          <p className="text-muted-foreground">Couldn&apos;t load the target groups: {targetGroups.error.message}</p>
        ) : targetGroups.data ? (
          <TargetGroupsTable groups={targetGroups.data.targetGroups} empty="This instance isn't a target of any load balancer." />
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </ConsoleContainer>
    </div>
  );
}

function LogTab({ id }: { id: string }) {
  const log = useConsole(id, true);
  return (
    <ConsoleContainer title="System log" description="Written by the emulator. It isn't from a real boot." actions={<RefreshButton onClick={() => log.refetch()} spinning={log.isFetching} />}>
      {log.isError ? (
        <p className="text-muted-foreground">Couldn&apos;t load the log: {log.error.message}</p>
      ) : log.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <pre tabIndex={0} aria-label="System log" className={code}>
          {log.data.output || "The log is empty."}
        </pre>
      )}
    </ConsoleContainer>
  );
}

export function InstanceScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useInstance(id);
  const [changing, setChanging] = useState(false);
  const i = query.data;
  const err = query.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Instances", href: "/ec2/instances" }, { label: i?.name ?? id }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{i?.name ?? id}</h1>
        {i ? (
          <div className="flex flex-wrap gap-2">
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <InstanceActions instances={[i]} />
            <ConsoleButton disabled={i.state !== "stopped"} onClick={() => setChanging(true)}>
              Change type
            </ConsoleButton>
          </div>
        ) : null}
      </div>
      <ComputeNotice />
      {isMissing(err) ? (
        <ConsoleAlert type="error" title={`Instance ${id} doesn't exist`} action={<ConsoleButton onClick={() => router.push("/ec2/instances")}>Go to instances</ConsoleButton>}>
          It may have been terminated, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the instance">
          {err?.message}
        </ConsoleAlert>
      ) : !i ? (
        <Skeleton className="h-64 w-full rounded-container" />
      ) : (
        <>
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "Instance ID", value: <span className="font-mono text-[13px]">{i.id}</span> },
                { label: "State", value: <StatusIndicator type={stateStatus(i.state)}>{stateText(i.state)}</StatusIndicator> },
                { label: "Type", value: i.type },
                { label: "Image", value: <span className="font-mono text-[13px]">{i.imageId}</span> },
                { label: "Architecture", value: i.architecture },
                { label: "Key pair", value: i.keyName ?? "-" },
                { label: "Status checks", value: i.systemStatus ? `System ${i.systemStatus}, instance ${i.instanceStatus}` : "-" },
                { label: "Termination protection", value: i.terminationProtection ? "On" : "Off" },
                { label: "Launched", value: formatDateTime(i.launchedAt) ?? "-" },
              ]}
            />
          </ConsoleContainer>
          <Tabs defaultValue="network" className="gap-4">
            <div className="overflow-x-auto border-b border-border pb-1.5">
              <TabsList variant="line">
                {[
                  ["network", "Network"],
                  ["storage", "Storage"],
                  ["user-data", "User data"],
                  ["log", "System log"],
                  ["tags", "Tags"],
                ].map(([value, label]) => (
                  <TabsTrigger key={value} value={value} className="px-3">
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="network">
              <NetworkTab instance={i} />
            </TabsContent>
            <TabsContent value="storage">
              <ConsoleContainer title="Volumes" counter={`(${i.volumes.length})`}>
                <SimpleTable
                  rows={i.volumes}
                  keyOf={(v) => v.id}
                  empty="No volumes."
                  columns={[
                    { header: "Device", cell: (v) => <span className="font-mono text-[13px]">{v.device}</span> },
                    { header: "Volume", cell: (v) => <span className="font-mono text-[13px]">{v.id}</span> },
                    { header: "Size", numeric: true, cell: (v) => `${v.size} GiB` },
                    { header: "Type", cell: (v) => v.type },
                    { header: "State", cell: (v) => v.state },
                    { header: "On termination", cell: (v) => (v.deleteOnTermination ? "Deleted" : "Kept") },
                  ]}
                />
              </ConsoleContainer>
            </TabsContent>
            <TabsContent value="user-data">
              <ConsoleContainer title="User data" description="Recorded, but never run.">
                {i.userData ? <pre className={code}>{i.userData}</pre> : <p className="text-muted-foreground">No user data.</p>}
              </ConsoleContainer>
            </TabsContent>
            <TabsContent value="log">
              <LogTab id={id} />
            </TabsContent>
            <TabsContent value="tags">
              <ConsoleContainer title="Tags" counter={`(${i.tags.length})`}>
                <SimpleTable
                  rows={i.tags}
                  keyOf={(t) => t.key}
                  empty="No tags."
                  columns={[
                    { header: "Key", cell: (t) => t.key },
                    { header: "Value", cell: (t) => t.value },
                  ]}
                />
              </ConsoleContainer>
            </TabsContent>
          </Tabs>
        </>
      )}
      {i && changing ? <ChangeTypeDialog instance={i} onClose={() => setChanging(false)} /> : null}
    </PageContent>
  );
}
