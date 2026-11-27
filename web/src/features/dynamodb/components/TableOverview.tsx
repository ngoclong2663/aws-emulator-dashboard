"use client";

import type { ReactNode } from "react";
import { toast } from "sonner";
import { CopyIcon } from "lucide-react";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";
import { formatCount, formatDateTime, formatTime } from "@/lib/format";

import { useLiveItemCount } from "../hooks/use-table";
import { KEY_TYPE_LABEL } from "../lib/attribute-values";
import type { TKeyAttribute, TTableDetails } from "../types";
import { TableStatus } from "./TableStatus";

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="font-bold text-interactive">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const keyText = (attr: TKeyAttribute | null) => (attr ? `${attr.name} (${KEY_TYPE_LABEL[attr.type]})` : "-");

export function TableOverview({ details }: { details: TTableDetails }) {
  const live = useLiveItemCount(details.name);

  const copyArn = async () => {
    if (!details.arn) return;
    await navigator.clipboard.writeText(details.arn);
    toast.success("Copied the table ARN");
  };

  return (
    <div className="flex flex-col gap-5">
      <ConsoleContainer title="General information">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Pair label="Partition key">{keyText(details.partitionKey)}</Pair>
          <Pair label="Sort key">{keyText(details.sortKey)}</Pair>
          <Pair label="Status">
            <TableStatus status={details.status} />
          </Pair>
          <Pair label="Capacity mode">{details.billingMode === "PAY_PER_REQUEST" ? "On-demand" : "Provisioned"}</Pair>
          <Pair label="Item count">
            {live.data ? (
              <span className="num">
                {formatCount(live.data.count)} <span className="text-counter">at {formatTime(live.data.countedAt)}</span>
              </span>
            ) : live.isError ? (
              <span className="text-negative">{live.error instanceof ApiClientError ? live.error.message : "Count failed"}</span>
            ) : (
              <span className="text-counter">Not counted yet</span>
            )}
            <button
              type="button"
              onClick={() => live.mutate()}
              disabled={live.isPending}
              className="ml-2 font-bold text-link hover:text-link-hover hover:underline disabled:text-counter"
            >
              {live.isPending ? "Counting…" : "Get live item count"}
            </button>
          </Pair>
          <Pair label="Created">{formatDateTime(details.createdAt) ?? "-"}</Pair>
          <Pair label="Amazon Resource Name (ARN)">
            <span className="inline-flex max-w-full items-start gap-1.5">
              <button type="button" onClick={copyArn} aria-label="Copy ARN" className="mt-0.5 shrink-0 text-interactive hover:text-link">
                <CopyIcon className="size-4" />
              </button>
              <span className="font-mono text-[13px] break-all">{details.arn ?? "-"}</span>
            </span>
          </Pair>
          <Pair label="DynamoDB stream">{details.streamEnabled ? `On (${details.streamViewType ?? "-"})` : "Off"}</Pair>
          <Pair label="Deletion protection">{details.deletionProtection ? "On" : "Off"}</Pair>
        </dl>
      </ConsoleContainer>

      {details.indexes.length > 0 ? (
        <ConsoleContainer title="Indexes" counter={`(${details.indexes.length})`}>
          <Table>
            <TableHeader className="[&_tr]:border-border">
              <TableRow className="hover:bg-transparent">
                <DataHead>Name</DataHead>
                <DataHead>Type</DataHead>
                <DataHead>Status</DataHead>
                <DataHead>Partition key</DataHead>
                <DataHead>Sort key</DataHead>
                <DataHead>Projected attributes</DataHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {details.indexes.map((index) => (
                <DataRow key={index.name}>
                  <TableCell className="font-bold">{index.name}</TableCell>
                  <TableCell className="text-interactive">{index.kind === "GSI" ? "Global" : "Local"}</TableCell>
                  <TableCell>{index.status ? <TableStatus status={index.status} /> : <span className="text-counter">-</span>}</TableCell>
                  <TableCell className="text-interactive">{keyText(index.partitionKey)}</TableCell>
                  <TableCell className="text-interactive">{keyText(index.sortKey)}</TableCell>
                  <TableCell className="text-interactive">{index.projection.replace("_", " ").toLowerCase()}</TableCell>
                </DataRow>
              ))}
            </TableBody>
          </Table>
        </ConsoleContainer>
      ) : null}
    </div>
  );
}
