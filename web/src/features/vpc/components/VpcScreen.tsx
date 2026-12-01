"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RefreshButton } from "@/components/console/RefreshButton";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

import { useTopology } from "../hooks/use-vpc";
import { CachesTab } from "./CachesTab";
import { DatabasesTab } from "./DatabasesTab";
import { DeleteVpcDialog } from "./DeleteVpcDialog";
import { LoadBalancersTab } from "./LoadBalancersTab";
import { NetworkNotice } from "./NetworkNotice";
import { GatewaysTab, NetworkAclsTab, TagsTab } from "./OtherTabs";
import { RouteTablesTab } from "./RouteTablesTab";
import { SecurityGroupsTab } from "./SecurityGroupsTab";
import { SubnetsTab } from "./SubnetsTab";
import { TopologyMap } from "./TopologyMap";

const TABS = [
  ["subnets", "Subnets"],
  ["routes", "Route tables"],
  ["groups", "Security groups"],
  ["acls", "Network ACLs"],
  ["gateways", "Gateways and endpoints"],
  ["balancers", "Load balancers"],
  ["databases", "Databases"],
  ["caches", "Caches"],
  ["tags", "Tags"],
] as const;

/** Missing, malformed or deleted: all mean there is no such VPC to show. */
const isMissing = (err: unknown) => err instanceof ApiClientError && (err.code === "VPC_NOT_FOUND" || err.code === "VALIDATION_FAILED");

export function VpcScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useTopology(id);
  const [deleting, setDeleting] = useState(false);
  const t = query.data;
  const err = query.error;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "VPC", href: "/vpc" }, { label: "Your VPCs", href: "/vpc" }, { label: t?.vpc.name ?? id }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{t?.vpc.name ?? id}</h1>
        <div className="flex gap-2">
          <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
          <ConsoleButton disabled={!t} onClick={() => setDeleting(true)}>
            Delete VPC
          </ConsoleButton>
        </div>
      </div>
      <NetworkNotice />
      {isMissing(err) ? (
        <ConsoleAlert type="error" title={`VPC ${id} doesn't exist`} action={<ConsoleButton onClick={() => router.push("/vpc")}>Go to VPCs</ConsoleButton>}>
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the VPC">
          {err?.message}
        </ConsoleAlert>
      ) : !t ? (
        <Skeleton className="h-64 w-full rounded-container" />
      ) : (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "VPC ID", value: <span className="font-mono text-[13px]">{t.vpc.id}</span> },
                { label: "IPv4 ranges", value: <span className="num">{t.vpc.cidrs.join(", ")}</span> },
                { label: "State", value: t.vpc.state },
                { label: "Default VPC", value: t.vpc.isDefault ? "Yes" : "No" },
                { label: "DNS resolution", value: t.vpc.dnsSupport ? "On" : "Off" },
                { label: "DNS hostnames", value: t.vpc.dnsHostnames ? "On" : "Off" },
                { label: "Instances", value: t.instances.length ? t.instances.map((i) => `${i.name ?? i.id} (${i.state})`).join(", ") : "None" },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Resource map" description="Select a resource to trace where its traffic would go.">
            <TopologyMap topology={t} />
          </ConsoleContainer>
          <Tabs defaultValue="subnets" className="gap-4">
            <div className="overflow-x-auto border-b border-border pb-1.5">
              <TabsList variant="line">
                {TABS.map(([value, label]) => (
                  <TabsTrigger key={value} value={value} className="px-3">
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="subnets">
              <SubnetsTab topology={t} />
            </TabsContent>
            <TabsContent value="routes">
              <RouteTablesTab topology={t} />
            </TabsContent>
            <TabsContent value="groups">
              <SecurityGroupsTab topology={t} />
            </TabsContent>
            <TabsContent value="acls">
              <NetworkAclsTab topology={t} />
            </TabsContent>
            <TabsContent value="gateways">
              <GatewaysTab topology={t} />
            </TabsContent>
            <TabsContent value="balancers">
              <LoadBalancersTab topology={t} />
            </TabsContent>
            <TabsContent value="databases">
              <DatabasesTab topology={t} />
            </TabsContent>
            <TabsContent value="caches">
              <CachesTab topology={t} />
            </TabsContent>
            <TabsContent value="tags">
              <TagsTab topology={t} />
            </TabsContent>
          </Tabs>
        </>
      )}
      {deleting ? <DeleteVpcDialog id={id} onClose={() => setDeleting(false)} /> : null}
    </PageContent>
  );
}
