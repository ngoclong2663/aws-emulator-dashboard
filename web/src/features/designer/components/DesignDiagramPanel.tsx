"use client";

import { useMemo, useState } from "react";
import { DownloadIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { TagDiagramView } from "@/features/tags/components/TagDiagramView";
import { DRAWIO_TYPE, toDrawio } from "@/features/tags/diagram/drawio";
import { layoutNodes } from "@/features/tags/diagram/layout";
import { downloadText } from "@/lib/download";
import { pluralize } from "@/lib/format";

import { fileName } from "../lib/links";
import type { TDesign } from "../model/design";
import { designToDiagram } from "../model/to-diagram";

/** The design drawn as epic 16 draws an applied stack, and the same picture for draw.io. */
export function DesignDiagramPanel({ design }: { design: TDesign }) {
  const [fit, setFit] = useState(true);
  const layout = useMemo(
    () =>
      layoutNodes(designToDiagram(design), {
        title: `Design: ${design.name}`,
        subtitle: (count, region) => `${pluralize(count, "resource")} in ${region}, as designed`,
        links: false,
      }),
    [design],
  );

  if (layout.tiles.length === 0) return <p className="py-6 text-center text-muted-foreground">Add a component on the Design tab to see the diagram.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ConsoleButton onClick={() => downloadText(fileName(design.name, "drawio"), toDrawio(layout), DRAWIO_TYPE)}>
          <DownloadIcon className="size-4" aria-hidden />
          Download .drawio
        </ConsoleButton>
        <ConsoleButton variant="link" onClick={() => setFit((f) => !f)} aria-pressed={!fit}>
          {fit ? "Actual size" : "Fit to width"}
        </ConsoleButton>
      </div>
      <div className="overflow-auto rounded-lg border border-border bg-background p-2" data-testid="design-diagram">
        <TagDiagramView layout={layout} fit={fit} />
      </div>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p>Lines are the connections: listeners and their targets, event rules, event source mappings, security group rules, and IAM access (sends, reads, writes).</p>
        {layout.notDrawn.length ? <p>Made too, shown as groups or lines: {layout.notDrawn.join(", ")}.</p> : null}
        <p>The download opens in draw.io (diagrams.net) with AWS architecture icons.</p>
      </div>
    </div>
  );
}
