"use client";

import { FileIcon, FolderIcon } from "lucide-react";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatBytes, formatDateTime } from "@/lib/format";

import type { TFolderEntry, TObjectEntry } from "../types";

type ObjectsTableProps = {
  folders: TFolderEntry[];
  objects: TObjectEntry[];
  selected: Record<string, "object" | "folder">;
  allSelected: boolean;
  someSelected: boolean;
  onToggle: (id: string, kind: "object" | "folder") => void;
  onToggleAll: () => void;
  onOpenFolder: (prefix: string) => void;
  onOpenObject: (key: string) => void;
};

function typeOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "-";
}

/** Like the AWS console's Objects table: multi-select, then act from the container header. */
export function ObjectsTable(props: ObjectsTableProps) {
  const { folders, objects, selected } = props;

  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <Checkbox checked={props.allSelected} indeterminate={props.someSelected} onCheckedChange={props.onToggleAll} aria-label="Select all in this folder" />
          </DataHead>
          <DataHead className="w-[40%]">Name</DataHead>
          <DataHead>Type</DataHead>
          <DataHead>Last modified</DataHead>
          <DataHead numeric>Size</DataHead>
          <DataHead>Storage class</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {folders.map((folder) => (
          <DataRow key={folder.prefix} data-state={selected[folder.prefix] ? "selected" : undefined}>
            <TableCell>
              <Checkbox checked={Boolean(selected[folder.prefix])} onCheckedChange={() => props.onToggle(folder.prefix, "folder")} aria-label={`Select folder ${folder.name}`} />
            </TableCell>
            <TableCell className="max-w-0">
              <button
                type="button"
                onClick={() => props.onOpenFolder(folder.prefix)}
                className="flex max-w-full items-center gap-2 text-left font-bold text-link hover:text-link-hover hover:underline"
              >
                <FolderIcon className="size-4 shrink-0 text-interactive" aria-hidden="true" />
                <span className="truncate">{folder.name}/</span>
              </button>
            </TableCell>
            <TableCell className="text-interactive">Folder</TableCell>
            <TableCell className="text-counter">-</TableCell>
            <TableCell className="text-right text-counter">-</TableCell>
            <TableCell className="text-counter">-</TableCell>
          </DataRow>
        ))}
        {objects.map((object) => {
          const size = formatBytes(object.size);
          return (
            <DataRow key={object.key} data-state={selected[object.key] ? "selected" : undefined}>
              <TableCell>
                <Checkbox checked={Boolean(selected[object.key])} onCheckedChange={() => props.onToggle(object.key, "object")} aria-label={`Select ${object.name}`} />
              </TableCell>
              <TableCell className="max-w-0">
                <button
                  type="button"
                  onClick={() => props.onOpenObject(object.key)}
                  className="flex max-w-full items-center gap-2 text-left font-bold text-link hover:text-link-hover hover:underline"
                >
                  <FileIcon className="size-4 shrink-0 text-interactive" aria-hidden="true" />
                  <span className="truncate">{object.name}</span>
                </button>
              </TableCell>
              <TableCell className="text-interactive">{typeOf(object.name)}</TableCell>
              <TableCell className="num text-interactive">{formatDateTime(object.lastModified) ?? "-"}</TableCell>
              <TableCell className="num text-right">
                {size.value} <span className="text-counter">{size.unit}</span>
              </TableCell>
              <TableCell className="text-interactive">{object.storageClass ? object.storageClass.charAt(0) + object.storageClass.slice(1).toLowerCase() : "-"}</TableCell>
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
