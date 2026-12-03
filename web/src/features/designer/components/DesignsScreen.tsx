"use client";

import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format";
import type { TStoredDesign } from "@/store/designer-store";

import { useDesignsScreen } from "../hooks/use-designs-screen";
import { designHref, DESIGNS_HREF } from "../lib/links";
import { checkDesign } from "../model/checks";
import { CreateDesignDialog } from "./CreateDesignDialog";
import { OpenDesignButton } from "./OpenDesignButton";

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

function ProblemsCell({ stored }: { stored: TStoredDesign }) {
  const problems = checkDesign(stored.design);
  const errors = problems.filter((p) => p.level === "error").length;
  if (problems.length === 0) return <span className="text-muted-foreground">-</span>;
  return <span className={errors ? "text-negative" : "text-warning"}>{errors ? `${errors} to fix` : `${problems.length} to read`}</span>;
}

/** The designs saved in this browser. */
export function DesignsScreen() {
  const s = useDesignsScreen();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture designer", href: DESIGNS_HREF }, { label: "Designs" }]} />
      <ConsoleContainer
        level={1}
        title="Designs"
        counter={s.loaded ? `(${s.designs.length})` : undefined}
        description="Pick AWS services, link them, and see the architecture as a diagram. Designs are saved in this browser; download one to keep or share it."
        actions={
          <>
            <OpenDesignButton onFile={s.openFile} />
            <ConsoleButton variant="primary" onClick={() => s.setCreating(true)}>
              Create design
            </ConsoleButton>
          </>
        }
      >
        {!s.loaded ? (
          <Skeleton className="h-24 w-full" />
        ) : s.designs.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="font-bold">No designs</p>
            <p className="max-w-lg text-muted-foreground">Create one, open a design file, or start from the example: the tf-demo stack (a load balancer, an instance, PostgreSQL, Valkey, queues, a function, an event bus) as a design.</p>
            <ConsoleButton onClick={s.startExample}>Start from the example</ConsoleButton>
          </div>
        ) : (
          <SimpleTable<TStoredDesign>
            rows={s.designs}
            keyOf={(r) => r.design.name}
            empty="No designs."
            columns={[
              {
                header: "Name",
                cell: (r) => (
                  <Link href={designHref(r.design.name)} className={linkClass}>
                    {r.design.name}
                  </Link>
                ),
              },
              { header: "Region", cell: (r) => r.design.region },
              { header: "Components", numeric: true, cell: (r) => r.design.components.length },
              { header: "Problems", cell: (r) => <ProblemsCell stored={r} /> },
              { header: "Last changed", cell: (r) => formatDateTime(r.updatedAt) },
              {
                header: "Actions",
                cell: (r) => (
                  <div className="flex justify-end gap-1">
                    <ConsoleButton variant="link" onClick={() => s.download(r.design)}>
                      Download
                    </ConsoleButton>
                    <ConsoleButton variant="link" onClick={() => s.setDeleting(r.design.name)}>
                      Delete
                    </ConsoleButton>
                  </div>
                ),
              },
            ]}
          />
        )}
      </ConsoleContainer>
      {s.creating ? <CreateDesignDialog onCreated={s.created} onClose={() => s.setCreating(false)} /> : null}
      <ConfirmDeleteDialog
        open={s.deleting !== null}
        title={`Delete design ${s.deleting ?? ""}?`}
        description="It is removed from this browser. Resources applied from its Terraform are not touched."
        confirmText={s.deleting ?? ""}
        pending={false}
        onConfirm={s.confirmDelete}
        onOpenChange={(open) => !open && s.setDeleting(null)}
      />
    </PageContent>
  );
}
