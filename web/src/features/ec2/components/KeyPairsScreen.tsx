"use client";

import { useState } from "react";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { deleteKeyPairApi } from "../api/ec2-api";
import { useEc2Mutation, useKeyPairs } from "../hooks/use-ec2";
import { KeyPairDialog } from "./KeyPairDialog";

export function KeyPairsScreen() {
  const query = useKeyPairs();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const del = useEc2Mutation(deleteKeyPairApi);
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Key pairs" }]} />
      <ConsoleContainer
        level={1}
        title="Key pairs"
        counter={query.data ? `(${query.data.keyPairs.length})` : undefined}
        description="The emulator records the public half. Nothing listens for SSH."
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
              Create key pair
            </ConsoleButton>
          </>
        }
      >
        {query.error instanceof ApiClientError && query.error.status === 503 ? (
          <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
        ) : query.isError ? (
          <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load key pairs: {query.error.message}</p>
        ) : query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <SimpleTable
            rows={query.data.keyPairs}
            keyOf={(k) => k.id}
            empty="No key pairs yet."
            columns={[
              { header: "Name", cell: (k) => <span className="font-bold">{k.name}</span> },
              { header: "Type", cell: (k) => k.type.toUpperCase() },
              { header: "Fingerprint", cell: (k) => <span className="font-mono text-xs break-all whitespace-normal">{k.fingerprint}</span> },
              { header: "Created", cell: (k) => <span className="num">{formatDateTime(k.createdAt) ?? "-"}</span> },
              {
                header: "Actions",
                cell: (k) => (
                  <span className="flex justify-end">
                    <RowAction label={`Delete key pair ${k.name}`} onClick={() => setDeleting(k.name)}>
                      Delete
                    </RowAction>
                  </span>
                ),
              },
            ]}
          />
        )}
      </ConsoleContainer>
      {creating ? (
        <ResetOnLeave>
          <KeyPairDialog onClose={() => setCreating(false)} />
        </ResetOnLeave>
      ) : null}
      <ConfirmDeleteDialog
        key={deleting}
        open={deleting !== null}
        title="Delete key pair"
        description={<>Deletes {deleting}. Instances launched with it keep its name.</>}
        confirmText={deleting ?? ""}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(deleting ?? "");
            toast.success(`Deleted key pair ${deleting}`);
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err, "The key pair could not be deleted"));
          }
        }}
      />
    </PageContent>
  );
}
