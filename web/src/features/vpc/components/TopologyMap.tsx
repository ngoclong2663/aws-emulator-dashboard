"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

import { CHIP, connectedTo, layoutTopology, NODE, type TInstanceChip, type TNode } from "../topology-layout";
import type { TSubnetKind, TTopology } from "../types";

const KIND: Record<TSubnetKind, { box: string; mark: string; hint: string }> = {
  public: { box: "fill-pill-positive stroke-positive", mark: "bg-positive", hint: "routes to the internet gateway" },
  private: { box: "fill-pill-info stroke-info", mark: "bg-info", hint: "routes out, for example through NAT" },
  isolated: { box: "fill-pill-neutral stroke-counter", mark: "bg-counter", hint: "no route out" },
};

/** About 30 characters fit in a node; the full text is in its title. */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

type NodeBoxProps = { node: TNode; box: string; selected: boolean; dim: boolean; onSelect: () => void };

function NodeBox({ node, box, selected, dim, onSelect }: NodeBoxProps) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${node.title}, ${node.detail}`}
      transform={`translate(${node.x},${node.y})`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onSelect();
      }}
      className={cn("group/node cursor-pointer outline-none transition-opacity", dim && "opacity-30")}
    >
      <title>{`${node.title}\n${node.id}\n${node.detail}`}</title>
      <rect width={NODE.width} height={NODE.height} rx={8} strokeWidth={selected ? 2.5 : 1} className={cn(box, "group-focus-visible/node:stroke-link group-focus-visible/node:[stroke-width:3]")} />
      <text x={12} y={19} className="fill-foreground text-[13px] font-bold">
        {clip(node.title, 30)}
      </text>
      <text x={12} y={36} className="fill-interactive text-xs">
        {clip(node.detail, 36)}
      </text>
    </g>
  );
}

/** An instance inside its subnet: green when running, grey otherwise. Opens the instance. */
function InstanceChip({ chip, dim }: { chip: TInstanceChip; dim: boolean }) {
  return (
    <Link href={`/ec2/instances/${chip.id}`} aria-label={`Instance ${chip.title}, ${chip.state}`} className={cn("group/chip outline-none transition-opacity", dim && "opacity-30")}>
      <title>{`${chip.title}\n${chip.id}\n${chip.state}`}</title>
      <g transform={`translate(${chip.x},${chip.y})`}>
        <rect width={CHIP.width} height={CHIP.height} rx={6} className="fill-card stroke-border group-hover/chip:stroke-link group-focus-visible/chip:stroke-link group-focus-visible/chip:[stroke-width:2.5]" />
        <circle cx={12} cy={11} r={4} className={chip.state === "running" ? "fill-positive" : "fill-counter"} />
        <text x={24} y={15} className="fill-foreground text-xs">
          {clip(`${chip.title} · ${chip.state}`, 32)}
        </text>
      </g>
    </Link>
  );
}

/** The AWS console's "resource map": zones and subnets, route tables, gateways. Click a node to trace its path. */
export function TopologyMap({ topology }: { topology: TTopology }) {
  const layout = useMemo(() => layoutTopology(topology), [topology]);
  const [picked, setPicked] = useState<string | null>(null);
  // A resource deleted since the click no longer selects anything.
  const selected = [...layout.subnets, ...layout.tables, ...layout.gateways].some((n) => n.id === picked) ? picked : null;
  const lit = useMemo(() => (selected ? connectedTo(layout, selected) : null), [layout, selected]);
  const box = (node: TNode, style: string) => (
    <NodeBox
      key={node.id}
      node={node}
      box={style}
      selected={node.id === selected}
      dim={lit !== null && !lit.has(node.id)}
      onSelect={() => setPicked(node.id === selected ? null : node.id)}
    />
  );
  const heading = "fill-counter text-xs font-bold";

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-interactive">
        {(Object.keys(KIND) as TSubnetKind[]).map((kind) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-full", KIND[kind].mark)} aria-hidden="true" />
            <span>
              <b>{kind}</b>: {KIND[kind].hint}
            </span>
          </li>
        ))}
        <li>Dashed line: uses the main route table. Red: the target is gone.</li>
      </ul>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} role="group" aria-label="VPC resource map">
          <text x={16} y={16} className={heading}>{`Subnets (${layout.subnets.length})`}</text>
          <text x={366} y={16} className={heading}>{`Route tables (${layout.tables.length})`}</text>
          <text x={716} y={16} className={heading}>{`Gateways and endpoints (${layout.gateways.length})`}</text>
          {layout.zones.map((z) => (
            <g key={z.name}>
              <rect x={4} y={z.y} width={NODE.width + 24} height={z.height} rx={10} className="fill-none stroke-border" strokeDasharray="4 4" />
              <text x={16} y={z.y + 18} className="fill-interactive text-xs">
                {z.name}
              </text>
            </g>
          ))}
          {layout.edges.map((e) => (
            <path
              key={e.key}
              d={e.path}
              fill="none"
              strokeWidth={lit?.has(e.key) ? 2.5 : 1.5}
              strokeDasharray={e.style === "solid" ? undefined : "5 4"}
              className={cn("transition-opacity", e.style === "broken" ? "stroke-negative" : lit?.has(e.key) ? "stroke-link" : "stroke-control", lit && !lit.has(e.key) && "opacity-20")}
            />
          ))}
          {layout.subnets.map((n) => box(n, KIND[n.kind].box))}
          {layout.subnets.flatMap((n) => n.instances.map((i) => <InstanceChip key={i.id} chip={i} dim={lit !== null && !lit.has(n.id)} />))}
          {layout.tables.map((n) => box(n, "fill-card stroke-control"))}
          {layout.gateways.map((n) => box(n, "fill-card stroke-control"))}
        </svg>
      </div>
      {topology.subnets.length === 0 ? <p className="text-muted-foreground">This VPC has no subnets yet.</p> : null}
    </div>
  );
}
