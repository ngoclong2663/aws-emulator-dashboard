"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { useExport } from "../hooks/use-parameters";
import { folderPaths } from "../tree";
import type { TExportFormat, TParameterSummary } from "../types";

/** Mounted only while open, so the decrypted text goes away with it. */
export function ExportDialog({ parameters, onClose }: { parameters: TParameterSummary[]; onClose: () => void }) {
  const [path, setPath] = useState("/");
  const [format, setFormat] = useState<TExportFormat>("env");
  const run = useExport();
  const result = run.data;
  const options = folderPaths(parameters).map((p) => ({ value: p, label: p === "/" ? "/ (everything)" : p }));

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Export parameters</DialogTitle>
          <DialogDescription>SecureString values are decrypted. Don&apos;t commit the result.</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-4">
          <ConsoleSelect
            label="Path"
            value={path}
            options={options}
            onChange={(next) => {
              setPath(next);
              run.reset();
            }}
          />
          <RadioRow
            label="Format"
            value={format}
            onChange={(next) => {
              setFormat(next);
              run.reset();
            }}
            options={[
              { value: "env", label: ".env", hint: "db-url becomes DB_URL" },
              { value: "json", label: "JSON", hint: "Names relative to the path" },
            ]}
          />
          {run.isError ? (
            <ConsoleAlert type="error" title="Couldn't export">
              {errorMessage(run.error, "Try again")}
            </ConsoleAlert>
          ) : null}
          {result?.duplicates.length ? (
            <ConsoleAlert type="warning" title="Several parameters share a variable name">
              {result.duplicates.join(", ")}: the last one wins when the file is loaded.
            </ConsoleAlert>
          ) : null}
          {result ? (
            <div className="flex min-w-0 flex-col gap-1">
              <p className="num text-counter">{pluralize(result.count, "parameter")}</p>
              <pre tabIndex={0} aria-label="Exported parameters" className="max-h-72 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-xs leading-5">
                {result.content || "No parameters under this path."}
              </pre>
            </div>
          ) : null}
        </div>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={onClose}>
            Close
          </ConsoleButton>
          {result?.count ? (
            <ConsoleButton
              variant="primary"
              onClick={async () => {
                await navigator.clipboard.writeText(result.content);
                toast.success(`Copied ${pluralize(result.count, "parameter")}`);
              }}
            >
              Copy
            </ConsoleButton>
          ) : (
            <ConsoleButton variant="primary" disabled={run.isPending} onClick={() => run.mutate({ path, format })}>
              {run.isPending ? "Exporting…" : "Export"}
            </ConsoleButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
