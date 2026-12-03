"use client";

import { useMemo, useState } from "react";
import { DownloadIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Skeleton } from "@/components/ui/skeleton";

import { toDrawio } from "../diagram/drawio";
import { layoutDiagram } from "../diagram/layout";
import { useTagDiagram } from "../hooks/use-tags";
import { TagDiagramView } from "./TagDiagramView";

/** "Project-tf-demo.drawio": letters, digits, dots and dashes only. */
export const drawioName = (key: string, value: string | null) => `${[key, value].filter((p) => p !== null && p !== "").join("-").replace(/[^\w.-]+/gu, "-") || "tag"}.drawio`;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/vnd.jgraph.mxfile" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type TagDiagramPanelProps = { tagKey: string; tagValue: string | null };

/** The tag's resources as a diagram, and the same diagram for draw.io with AWS's icons. */
export function TagDiagramPanel({ tagKey, tagValue }: TagDiagramPanelProps) {
  const diagram = useTagDiagram(tagKey, tagValue, true);
  const [fit, setFit] = useState(true);
  const layout = useMemo(() => (diagram.data ? layoutDiagram(diagram.data, tagKey, tagValue) : null), [diagram.data, tagKey, tagValue]);

  if (diagram.isError) return <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the diagram: {diagram.error?.message}</p>;
  if (!layout) return <Skeleton className="h-96 w-full" />;
  if (layout.tiles.length === 0) return <p className="py-6 text-center text-muted-foreground">No resource has this tag.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ConsoleButton onClick={() => download(drawioName(tagKey, tagValue), toDrawio(layout))}>
          <DownloadIcon className="size-4" aria-hidden />
          Download .drawio
        </ConsoleButton>
        <ConsoleButton variant="link" onClick={() => setFit((f) => !f)} aria-pressed={!fit}>
          {fit ? "Actual size" : "Fit to width"}
        </ConsoleButton>
      </div>
      <div className="overflow-auto rounded-lg border border-border bg-background p-2" data-testid="tag-diagram">
        <TagDiagramView layout={layout} fit={fit} />
      </div>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p>Lines are what the services link: listeners and their targets, event rules, event source mappings, security group rules.</p>
        {layout.notDrawn.length ? <p>Shown as groups or lines, not boxes: {layout.notDrawn.join(", ")}.</p> : null}
        <p>The download opens in draw.io (diagrams.net) with AWS architecture icons.</p>
      </div>
    </div>
  );
}
