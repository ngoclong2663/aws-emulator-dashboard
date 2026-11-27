"use client";

import Link from "next/link";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatCount, formatDateTime } from "@/lib/format";

import type { TQueueSummary } from "../types";

const queueHref = (name: string) => `/sqs/${encodeURIComponent(name)}`;
const link = "font-bold text-link hover:text-link-hover hover:underline";

type QueuesTableProps = { queues: TQueueSummary[]; selectedName: string | null; onSelect: (name: string) => void };

export function QueuesTable({ queues, selectedName, onSelect }: QueuesTableProps) {
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <span className="sr-only">Select</span>
          </DataHead>
          <DataHead className="w-[28%]">Name</DataHead>
          <DataHead>Type</DataHead>
          <DataHead numeric>Messages available</DataHead>
          <DataHead numeric>In flight</DataHead>
          <DataHead numeric>Delayed</DataHead>
          <DataHead>Dead-letter</DataHead>
          <DataHead>Created</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {queues.map((q) => {
          const selected = q.name === selectedName;
          return (
            <DataRow key={q.name} data-state={selected ? "selected" : undefined} onClick={() => onSelect(q.name)} className="cursor-pointer">
              <TableCell>
                <input type="radio" name="queue" checked={selected} onChange={() => onSelect(q.name)} aria-label={`Select ${q.name}`} className="size-4 accent-primary" />
              </TableCell>
              <TableCell className="max-w-0">
                <Link href={queueHref(q.name)} onClick={(e) => e.stopPropagation()} className={`block truncate ${link}`}>
                  {q.name}
                </Link>
              </TableCell>
              <TableCell className="text-interactive">{q.type === "fifo" ? "FIFO" : "Standard"}</TableCell>
              <TableCell className="num text-right">{formatCount(q.available)}</TableCell>
              <TableCell className="num text-right">{formatCount(q.inFlight)}</TableCell>
              <TableCell className="num text-right">{formatCount(q.delayed)}</TableCell>
              <TableCell className="text-interactive">
                {q.sourceQueues.length > 0 ? (
                  <span>DLQ for {q.sourceQueues.join(", ")}</span>
                ) : q.deadLetterQueue ? (
                  <Link href={queueHref(q.deadLetterQueue)} onClick={(e) => e.stopPropagation()} className={link}>
                    {q.deadLetterQueue}
                  </Link>
                ) : (
                  "-"
                )}
              </TableCell>
              <TableCell className="num text-interactive">{formatDateTime(q.createdAt) ?? "-"}</TableCell>
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
