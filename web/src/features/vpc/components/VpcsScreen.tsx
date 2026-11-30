"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { TextFilter } from "@/components/console/TextFilter";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useVpcs } from "../hooks/use-vpc";
import { CreateVpcDialog } from "./CreateDialogs";
import { DeleteVpcDialog } from "./DeleteVpcDialog";
import { NetworkNotice } from "./NetworkNotice";

export function VpcsScreen() {
  const query = useVpcs();
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"create" | "delete" | null>(null);
  const vpcs = useMemo(() => query.data?.vpcs ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? vpcs.filter((v) => `${v.name ?? ""} ${v.id} ${v.cidrs.join(" ")}`.toLowerCase().includes(needle)) : vpcs;
  }, [vpcs, filter]);
  const selected = visible.find((v) => v.id === picked) ?? null;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "VPC", href: "/vpc" }, { label: "Your VPCs" }]} />
      <NetworkNotice />
      <ConsoleContainer
        level={1}
        title="Your VPCs"
        counter={query.data ? `(${vpcs.length})` : undefined}
        description="Networks created here or by your infrastructure code."
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton disabled={!selected} onClick={() => setDialog("delete")}>
              Delete
            </ConsoleButton>
            <ConsoleButton variant="primary" onClick={() => setDialog("create")}>
              Create VPC
            </ConsoleButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextFilter value={filter} onChange={setFilter} placeholder="Find VPCs by name, ID or range" countText={pluralize(visible.length, "match", "matches")} />
          {query.error instanceof ApiClientError && query.error.status === 503 ? (
            <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
          ) : query.isError ? (
            <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load VPCs: {query.error.message}</p>
          ) : query.isPending ? (
            <Skeleton className="h-32 w-full" />
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">{filter ? `No VPC matches “${filter}”.` : "No VPCs."}</p>
          ) : (
            <Table>
              <TableHeader className="[&_tr]:border-border">
                <TableRow className="hover:bg-transparent">
                  <DataHead className="w-10">
                    <span className="sr-only">Select</span>
                  </DataHead>
                  <DataHead>Name</DataHead>
                  <DataHead>VPC ID</DataHead>
                  <DataHead>IPv4 range</DataHead>
                  <DataHead>State</DataHead>
                  <DataHead numeric>Subnets</DataHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((v) => (
                  <DataRow key={v.id} data-state={v.id === selected?.id ? "selected" : undefined}>
                    <TableCell>
                      <input type="radio" name="vpc" checked={v.id === selected?.id} onChange={() => setPicked(v.id)} aria-label={`Select ${v.name ?? v.id}`} className="size-4 accent-primary" />
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {v.name ?? "-"}
                        {v.isDefault ? <Badge variant="outline">Default</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Link href={`/vpc/${v.id}`} className="font-bold text-link hover:text-link-hover hover:underline">
                        {v.id}
                      </Link>
                    </TableCell>
                    <TableCell className="num">{v.cidrs.join(", ")}</TableCell>
                    <TableCell className="text-interactive">{v.state}</TableCell>
                    <TableCell className="num text-right">{v.subnetCount}</TableCell>
                  </DataRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </ConsoleContainer>
      {dialog === "create" ? <CreateVpcDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "delete" && selected ? <DeleteVpcDialog id={selected.id} onClose={() => setDialog(null)} /> : null}
    </PageContent>
  );
}
