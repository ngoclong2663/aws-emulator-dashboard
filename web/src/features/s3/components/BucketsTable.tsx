"use client";

import Link from "next/link";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatBytes, formatDateTime } from "@/lib/format";

import type { TBucketSummary } from "../types";
import { CapacityMeter } from "./CapacityMeter";

type BucketsTableProps = {
  buckets: TBucketSummary[];
  max: number;
  region: string;
  selectedName: string | null;
  onSelect: (name: string) => void;
};

/** Single-selection table, like the AWS console bucket list: select a row, then act from the header. */
export function BucketsTable({ buckets, max, region, selectedName, onSelect }: BucketsTableProps) {
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <span className="sr-only">Select</span>
          </DataHead>
          <DataHead className="w-[38%]">Name</DataHead>
          <DataHead>AWS Region</DataHead>
          <DataHead numeric>Objects</DataHead>
          <DataHead numeric>Size</DataHead>
          <DataHead>Creation date</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {buckets.map((bucket) => {
          const size = formatBytes(bucket.totalBytes);
          const selected = bucket.name === selectedName;
          return (
            <DataRow key={bucket.name} data-state={selected ? "selected" : undefined} onClick={() => onSelect(bucket.name)} className="cursor-pointer">
              <TableCell>
                <input
                  type="radio"
                  name="bucket"
                  checked={selected}
                  onChange={() => onSelect(bucket.name)}
                  aria-label={`Select ${bucket.name}`}
                  className="size-4 accent-primary"
                />
              </TableCell>
              <TableCell className="max-w-0">
                <Link
                  href={`/s3/${encodeURIComponent(bucket.name)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="block truncate font-bold text-link hover:text-link-hover hover:underline"
                >
                  {bucket.name}
                </Link>
              </TableCell>
              <TableCell className="text-interactive">{region}</TableCell>
              <TableCell className="text-right">
                <CapacityMeter count={bucket.objectCount} max={max} />
              </TableCell>
              <TableCell className="num text-right">
                {size.value} <span className="text-counter">{size.unit}</span>
              </TableCell>
              <TableCell className="num text-interactive">{formatDateTime(bucket.createdAt) ?? "—"}</TableCell>
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
