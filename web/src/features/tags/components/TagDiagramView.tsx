"use client";

import Link from "next/link";
import {
  BlocksIcon,
  BoxIcon,
  CylinderIcon,
  DatabaseIcon,
  GlobeIcon,
  KeyRoundIcon,
  ListFilterIcon,
  type LucideIcon,
  MemoryStickIcon,
  ServerIcon,
  SlidersHorizontalIcon,
  SplitIcon,
  SquareFunctionIcon,
  Table2Icon,
  UsersIcon,
  WaypointsIcon,
  CopyIcon,
  MegaphoneIcon,
  EarthIcon,
  SignpostIcon,
  WebhookIcon,
  FolderTreeIcon,
  AudioWaveformIcon,
  LockKeyholeIcon,
} from "lucide-react";

import { anchor, ICON, ICON_X, ICON_Y, type TBox, type TCategory, type TIconKey, type TLayout, type TLine, TILE, type TTile } from "../diagram/layout";

/** The console's own icons, as in its navigation: no AWS icons in the UI. The download has AWS's. */
const ICONS: Record<TIconKey, LucideIcon> = {
  server: ServerIcon,
  group: CopyIcon,
  balancer: SplitIcon,
  database: DatabaseIcon,
  cache: MemoryStickIcon,
  function: SquareFunctionIcon,
  queue: BlocksIcon,
  topic: MegaphoneIcon,
  bus: WaypointsIcon,
  rule: ListFilterIcon,
  bucket: CylinderIcon,
  table: Table2Icon,
  parameter: SlidersHorizontalIcon,
  secret: KeyRoundIcon,
  role: UsersIcon,
  gateway: GlobeIcon,
  cdn: EarthIcon,
  dns: SignpostIcon,
  api: WebhookIcon,
  files: FolderTreeIcon,
  stream: AudioWaveformIcon,
  key: LockKeyholeIcon,
  generic: BoxIcon,
};

const COLOR: Record<TCategory, string> = {
  compute: "#ED7100",
  database: "#C925D1",
  networking: "#8C4FFF",
  storage: "#3F8624",
  integration: "#E7157B",
  analytics: "#8C4FFF",
  management: "#E7157B",
  security: "#DD344C",
  general: "#687078",
};

const CATEGORY_LABEL: Record<TCategory, string> = {
  compute: "Compute",
  database: "Database",
  networking: "Networking",
  storage: "Storage",
  integration: "App integration",
  analytics: "Analytics",
  management: "Management",
  security: "Security",
  general: "General",
};

const BOX: Record<TBox["kind"], { color: string; dashed?: boolean }> = {
  cloud: { color: "transparent" },
  region: { color: "#00A4A6", dashed: true },
  vpc: { color: "#8C4FFF" },
  public: { color: "#248814" },
  private: { color: "#147EBA" },
  aux: { color: "#687078", dashed: true },
};

function Box({ box }: { box: TBox }) {
  const look = BOX[box.kind];
  return (
    <g>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={look.color} fillOpacity={0.04} stroke={look.color} strokeWidth={1.5} strokeDasharray={look.dashed ? "6 4" : undefined} />
      <text x={box.x + 12} y={box.y + 22} fontSize={14} fontWeight={700} fill={look.color}>
        {box.label}
      </text>
    </g>
  );
}

function Tile({ tile }: { tile: TTile }) {
  const color = COLOR[tile.look.category];
  const Icon = ICONS[tile.look.icon];
  const body = (
    <g>
      <title>{[tile.title, tile.sub, ...tile.arns].join("\n")}</title>
      <rect x={tile.x} y={tile.y} width={TILE} height={TILE} rx={8} fill={color} fillOpacity={0.08} stroke={color} strokeWidth={1.5} />
      <text x={tile.x + TILE / 2} y={tile.y + 18} fontSize={11} fontWeight={700} fill={color} textAnchor="middle">
        {CATEGORY_LABEL[tile.look.category]}
      </text>
      <rect x={tile.x + ICON_X} y={tile.y + ICON_Y} width={ICON} height={ICON} rx={6} fill={color} />
      <Icon x={tile.x + ICON_X + 10} y={tile.y + ICON_Y + 10} width={28} height={28} color="#ffffff" strokeWidth={1.75} aria-hidden />
      <foreignObject x={tile.x + 4} y={tile.y + ICON_Y + ICON + 3} width={TILE - 8} height={TILE - ICON_Y - ICON - 5}>
        <div className="text-center text-[11px] leading-tight [overflow-wrap:anywhere] text-foreground">
          <div className="truncate font-bold">{tile.title}</div>
          <div className="truncate italic">{tile.sub}</div>
        </div>
      </foreignObject>
    </g>
  );
  return tile.href ? (
    <Link href={tile.href} aria-label={`${tile.title}, ${tile.sub}`} className="cursor-pointer [&:hover>g>rect:first-of-type]:stroke-[3px]">
      {body}
    </Link>
  ) : (
    body
  );
}

/** The middle of the longest straight part: where the label goes. */
function labelAt(points: [number, number][]): [number, number] {
  let best: [number, number] = points[0];
  let length = -1;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const l = Math.abs(bx - ax) + Math.abs(by - ay);
    if (l > length) {
      length = l;
      best = [(ax + bx) / 2, (ay + by) / 2];
    }
  }
  return best;
}

function Line({ line, tiles }: { line: TLine; tiles: Map<string, TTile> }) {
  const from = tiles.get(line.from);
  const to = tiles.get(line.to);
  if (!from || !to) return null;
  const all: [number, number][] = [anchor(from, line.exit, line.exitAt), ...line.points, anchor(to, line.entry, line.entryAt)];
  const [lx, ly] = labelAt(all);
  return (
    <g>
      <path d={`M${all.map(([x, y]) => `${x} ${y}`).join(" L")}`} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} markerEnd="url(#tag-diagram-arrow)" />
      {line.label ? (
        <text x={lx} y={ly - 5} fontSize={11} textAnchor="middle" className="fill-foreground stroke-background" strokeWidth={4} paintOrder="stroke">
          {line.label}
        </text>
      ) : null}
    </g>
  );
}

type TagDiagramViewProps = { layout: TLayout; fit: boolean };

/** The diagram on the page: the download's layout, from the region box inward. */
export function TagDiagramView({ layout, fit }: TagDiagramViewProps) {
  const region = layout.boxes.find((b) => b.kind === "region");
  const tiles = new Map(layout.tiles.map((t) => [t.id, t]));
  const pad = 10;
  const [x, y, w, h] = region ? [region.x - pad, region.y - pad, region.w + 2 * pad, region.h + 2 * pad] : [0, 0, layout.width, layout.height];
  return (
    <svg
      viewBox={`${x} ${y} ${w} ${h}`}
      width={fit ? "100%" : w}
      className="block max-w-none font-sans"
      role="img"
      aria-label={`${layout.title}: ${layout.tiles.length} items, ${layout.lines.length} links`}
    >
      <defs>
        <marker id="tag-diagram-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="fill-muted-foreground" />
        </marker>
      </defs>
      {layout.boxes
        .filter((b) => b.kind !== "cloud")
        .map((b) => (
          <Box key={b.id} box={b} />
        ))}
      {layout.tiles.map((t) => (
        <Tile key={t.id} tile={t} />
      ))}
      {layout.lines.map((l) => (
        <Line key={l.id} line={l} tiles={tiles} />
      ))}
    </svg>
  );
}
