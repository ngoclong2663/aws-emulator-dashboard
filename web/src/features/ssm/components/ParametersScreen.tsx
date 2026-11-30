"use client";

import { useState } from "react";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { RefreshButton } from "@/components/console/RefreshButton";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectPanel } from "@/features/emulator/components/ConnectPanel";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { useDeleteParameters } from "../hooks/use-parameters";
import { useParametersScreen } from "../hooks/use-parameters-screen";
import { CreateParameterDialog } from "./CreateParameterDialog";
import { ExportDialog } from "./ExportDialog";
import { ParametersTable } from "./ParametersTable";
import { PublicParameterPanel } from "./PublicParameterPanel";

const LIMITS: [string, string][] = [
  ["Standard value", "4,096 bytes"],
  ["Advanced value", "8,192 bytes"],
  ["Type", "Fixed at creation"],
  ["Data", "In memory, lost on stop"],
];

export function ParametersScreen() {
  const screen = useParametersScreen();
  const { query, selected } = screen;
  const del = useDeleteParameters();
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const what = selected.length === 1 ? selected[0] : pluralize(selected.length, "parameter");

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Configuration", href: "/ssm" }, { label: "Parameter Store" }]} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ConsoleContainer
          level={1}
          title="Parameters"
          counter={query.data ? `(${selected.length ? `${selected.length}/` : ""}${screen.parameters.length})` : undefined}
          description="Configuration your app reads at startup. Values are loaded only when you open a parameter."
          actions={
            <>
              <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
              <ConsoleButton disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                Delete
              </ConsoleButton>
              <ConsoleButton disabled={screen.parameters.length === 0} onClick={() => setExporting(true)}>
                Export
              </ConsoleButton>
              <ResetOnLeave>
                <CreateParameterDialog />
              </ResetOnLeave>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <RadioRow
              label="View"
              value={screen.view}
              onChange={screen.setView}
              options={[
                { value: "tree", label: "By path" },
                { value: "list", label: "Flat list" },
              ]}
            />
            <div className="flex flex-wrap items-center gap-3">
              <TextFilter
                className="min-w-64 flex-1"
                value={screen.filter}
                onChange={screen.setFilter}
                placeholder="Find parameters by name"
                countText={pluralize(screen.visible.length, "match", "matches")}
              />
              <ConsoleSelect
                label="Type"
                className="w-40"
                value={screen.type}
                onChange={screen.setType}
                options={[
                  { value: "all", label: "Any type" },
                  { value: "String", label: "String" },
                  { value: "StringList", label: "StringList" },
                  { value: "SecureString", label: "SecureString" },
                ]}
              />
              <ConsoleSelect
                label="Tier"
                className="w-36"
                value={screen.tier}
                onChange={screen.setTier}
                options={[
                  { value: "all", label: "Any tier" },
                  { value: "Standard", label: "Standard" },
                  { value: "Advanced", label: "Advanced" },
                ]}
              />
            </div>
            {query.error instanceof ApiClientError && query.error.status === 503 ? (
              <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
            ) : query.isError ? (
              <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load parameters: {query.error.message}</p>
            ) : query.isPending ? (
              <Skeleton className="h-32 w-full" />
            ) : screen.parameters.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No parameters</p>
                <p className="text-muted-foreground">You don&apos;t have any parameters in this emulator.</p>
                <ResetOnLeave>
                  <CreateParameterDialog variant="normal" />
                </ResetOnLeave>
              </div>
            ) : screen.visible.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">No parameter matches these filters.</p>
            ) : (
              <ParametersTable
                rows={screen.rows}
                allNames={screen.visible.map((p) => p.name)}
                selected={selected}
                onPick={screen.setPickedNames}
                onToggleFolder={screen.toggleFolder}
              />
            )}
          </div>
        </ConsoleContainer>
        <div className="flex flex-col gap-5">
          <PublicParameterPanel />
          <ConnectPanel rows={LIMITS} />
        </div>
      </div>

      {exporting ? (
        <ResetOnLeave>
          <ExportDialog parameters={screen.parameters} onClose={() => setExporting(false)} />
        </ResetOnLeave>
      ) : null}
      <ConfirmDeleteDialog
        open={deleting && selected.length > 0}
        title={selected.length === 1 ? "Delete parameter" : "Delete parameters"}
        description={<>Deletes {what} with every version. There is no undo.</>}
        confirmText="delete"
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            const { deleted, notFound } = await del.mutateAsync(selected);
            toast.success(`Deleted ${pluralize(deleted, "parameter")}${notFound.length ? ` (${notFound.length} no longer existed)` : ""}`);
            setDeleting(false);
            screen.clearSelection();
          } catch (err) {
            toast.error(errorMessage(err, "The parameters could not be deleted"));
          }
        }}
      />
    </PageContent>
  );
}
