"use client";

import type { ReactNode } from "react";
import { DownloadIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useDesignScreen } from "../hooks/use-design-screen";
import { DESIGNS_HREF, type TDesignView } from "../lib/links";
import type { TDesign } from "../model/design";
import { DesignCostPanel } from "./DesignCostPanel";
import { DesignDiagramPanel } from "./DesignDiagramPanel";
import { DesignPanel } from "./DesignPanel";
import { DesignTerraformPanel } from "./DesignTerraformPanel";

type DesignScreenProps = {
  name: string;
  view: TDesignView;
  /** Shown above the tabs, with the design as it is now (a course lab's requirements). */
  banner?: (design: TDesign) => ReactNode;
  /** URL parameters to keep when the tab or the name changes. */
  keep?: Record<string, string>;
};

export function DesignScreen({ name, view, banner, keep }: DesignScreenProps) {
  const s = useDesignScreen(name, view, keep);
  const d = s.design;
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Architecture designer", href: DESIGNS_HREF }, { label: "Designs", href: DESIGNS_HREF }, { label: name || "Design" }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{name || "Design"}</h1>
        {d ? (
          <div className="flex flex-wrap gap-2">
            <ConsoleButton onClick={s.download}>
              <DownloadIcon className="size-4" aria-hidden />
              Download .json
            </ConsoleButton>
            <ConsoleButton onClick={() => s.setDeleting(true)}>Delete</ConsoleButton>
          </div>
        ) : null}
      </div>
      {!s.loaded ? (
        <Skeleton className="h-64 w-full rounded-container" />
      ) : !d ? (
        <ConsoleAlert type="error" title="This design doesn't exist" action={<ConsoleButton onClick={s.backToList}>Go to designs</ConsoleButton>}>
          Designs are saved in this browser: it may have been deleted or renamed, or saved in another browser.
        </ConsoleAlert>
      ) : (
        <>
          {banner ? banner(d) : null}
          <Tabs value={view} onValueChange={(v) => s.chooseView(v as TDesignView)} className="gap-4">
            <TabsList variant="line">
              <TabsTrigger value="design" className="px-3">
                Design
              </TabsTrigger>
              <TabsTrigger value="diagram" className="px-3">
                Diagram
              </TabsTrigger>
              <TabsTrigger value="cost" className="px-3">
                Cost
              </TabsTrigger>
              <TabsTrigger value="terraform" className="px-3">
                Terraform
              </TabsTrigger>
            </TabsList>
            <TabsContent value="design">
              <DesignPanel design={d} onRenamed={s.renamed} />
            </TabsContent>
            <TabsContent value="diagram">
              <DesignDiagramPanel design={d} />
            </TabsContent>
            <TabsContent value="cost">{view === "cost" ? <DesignCostPanel design={d} /> : null}</TabsContent>
            <TabsContent value="terraform">{view === "terraform" ? <DesignTerraformPanel design={d} onEdit={() => s.chooseView("design")} /> : null}</TabsContent>
          </Tabs>
        </>
      )}
      <ConfirmDeleteDialog
        open={s.deleting}
        title={`Delete design ${name}?`}
        description="It is removed from this browser. Resources applied from its Terraform are not touched."
        confirmText={name}
        pending={false}
        onConfirm={s.confirmDelete}
        onOpenChange={s.setDeleting}
      />
    </PageContent>
  );
}
