/**
 * The layout as a draw.io file, following the aws-architecture-diagram skill of AWS's
 * deploy-on-aws plugin (Claude plugin marketplace): uncompressed XML in mxfile > diagram >
 * mxGraphModel, AWS4 shapes only (mxgraph.aws4.*), a 48x48 icon in a 120x120 category box, the
 * AWS group shapes for cloud, region, VPC and subnets, light-dark() fills, Helvetica, a title block,
 * labels as their own cells, no background. The page draws the same layout with the console's icons.
 */
import { ICON, ICON_X, ICON_Y, type TBox, type TCategory, type TLayout, type TSide, type TTile } from "./layout";

/** The skill's category tints (box fill, stroke) and AWS4 icon colours. */
const CATEGORY: Record<TCategory, { tint: string; stroke: string; icon: string; label: string }> = {
  compute: { tint: "#FFF2E8", stroke: "#ED7100", icon: "#ED7100", label: "Compute" },
  database: { tint: "#F5E6F7", stroke: "#C925D1", icon: "#C925D1", label: "Database" },
  networking: { tint: "#EDE7F6", stroke: "#8C4FFF", icon: "#8C4FFF", label: "Networking" },
  storage: { tint: "#E8F5E9", stroke: "#3F8624", icon: "#3F8624", label: "Storage" },
  integration: { tint: "#FCE4EC", stroke: "#E7157B", icon: "#E7157B", label: "App integration" },
  analytics: { tint: "#EDE7F6", stroke: "#8C4FFF", icon: "#8C4FFF", label: "Analytics" },
  management: { tint: "#FCE4EC", stroke: "#E7157B", icon: "#E7157B", label: "Management" },
  security: { tint: "#FFEBEE", stroke: "#DD344C", icon: "#DD344C", label: "Security" },
  general: { tint: "#F5F5F5", stroke: "#666666", icon: "#232F3D", label: "General" },
};

const POINTS =
  "points=[[0,0],[0.25,0],[0.5,0],[0.75,0],[1,0],[1,0.25],[1,0.5],[1,0.75],[1,1],[0.75,1],[0.5,1],[0.25,1],[0,1],[0,0.75],[0,0.5],[0,0.25]];";
const ICON_POINTS =
  "points=[[0,0,0],[0.25,0,0],[0.5,0,0],[0.75,0,0],[1,0,0],[0,1,0],[0.25,1,0],[0.5,1,0],[0.75,1,0],[1,1,0],[0,0.25,0],[0,0.5,0],[0,0.75,0],[1,0.25,0],[1,0.5,0],[1,0.75,0]];";
const GROUP = `${POINTS}outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=12;fontStyle=0;shape=mxgraph.aws4.group;verticalAlign=top;align=left;spacingLeft=30;dashed=0;container=1;pointerEvents=0;collapsible=0;recursiveResize=0;fontFamily=Helvetica;`;

const BOX_STYLE: Record<TBox["kind"], string> = {
  cloud: `${GROUP}grIcon=mxgraph.aws4.group_aws_cloud;strokeColor=#232F3E;fillColor=light-dark(#232F3E0D,#232F3E0D);fillStyle=auto;fontColor=#232F3E;`,
  // Decoration only: what is drawn inside it belongs to the cloud.
  region: `${GROUP}grIcon=mxgraph.aws4.group_region;strokeColor=#00A4A6;fillColor=light-dark(#0C7B7D0D,#0C7B7D0D);fillStyle=auto;fontColor=#00A4A6;fontSize=14;fontStyle=1;dashed=1;container=0;`,
  vpc: `${GROUP}grIcon=mxgraph.aws4.group_vpc2;strokeColor=#8C4FFF;fillColor=light-dark(#8C4FFF0D,#8C4FFF0D);fillStyle=auto;fontColor=#8C4FFF;`,
  public: `${GROUP}grIcon=mxgraph.aws4.group_public_subnet;strokeColor=#248814;fillColor=light-dark(#2488140D,#2488140D);fillStyle=auto;fontColor=#248814;`,
  private: `${GROUP}grIcon=mxgraph.aws4.group_private_subnet;strokeColor=#147EBA;fillColor=light-dark(#147EBA0D,#147EBA0D);fillStyle=auto;fontColor=#147EBA;`,
  aux: "rounded=0;fillColor=none;dashed=1;verticalAlign=top;align=left;spacingLeft=10;html=1;whiteSpace=wrap;fontSize=12;fontStyle=1;fontColor=#666666;strokeColor=#666666;container=1;pointerEvents=0;collapsible=0;recursiveResize=0;fontFamily=Helvetica;",
};

const xml = (s: string) => s.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
/** A label with html=1 is HTML: escaped once as HTML, then once more as an XML attribute. */
const html = (s: string) => s.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

/** Where on the icon: `at` runs along the side. */
const onSide = (side: TSide, at: number): [number, number] => (side === "left" ? [0, at] : side === "right" ? [1, at] : side === "top" ? [at, 0] : [at, 1]);

function cell(attrs: Record<string, string>, geometry: string): string {
  const list = Object.entries(attrs)
    .map(([k, v]) => `${k}="${xml(v)}"`)
    .join(" ");
  return `        <mxCell ${list}>\n          ${geometry}\n        </mxCell>`;
}

const geo = (x: number, y: number, w: number, h: number) => `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" />`;

/** Cells nest in their box; a child's position is from its parent's corner. The region holds nothing. */
function origin(boxes: Map<string, TBox>, parent: string | null): [number, number] {
  const box = parent ? boxes.get(parent) : undefined;
  return box ? [box.x, box.y] : [0, 0];
}

function tileCells(t: TTile, boxes: Map<string, TBox>): string[] {
  const c = CATEGORY[t.look.category];
  const [px, py] = origin(boxes, t.parent);
  const box = cell(
    {
      id: t.id,
      value: c.label,
      style: `fillColor=${c.tint};strokeColor=${c.stroke};rounded=1;whiteSpace=wrap;html=1;verticalAlign=top;fontStyle=1;fontSize=12;fontColor=${c.stroke};fontFamily=Helvetica;container=1;collapsible=0;shadow=1;strokeWidth=1.5;`,
      vertex: "1",
      parent: t.parent,
    },
    geo(t.x - px, t.y - py, 120, 120),
  );
  const common = `outlineConnect=0;fontColor=#232F3E;fillColor=${c.icon};dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=10;fontStyle=0;aspect=fixed;fontFamily=Helvetica;`;
  const style = t.look.awsResource
    ? `sketch=0;${common}gradientColor=none;strokeColor=none;pointerEvents=1;shape=mxgraph.aws4.${t.look.aws};`
    : `sketch=0;${ICON_POINTS}${common}strokeColor=#ffffff;shadow=1;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.${t.look.aws};`;
  const icon = cell({ id: `${t.id}-icon`, value: `${html(t.title)}<div><i>${html(t.sub)}</i></div>`, style, vertex: "1", parent: t.id }, geo(ICON_X, ICON_Y, ICON, ICON));
  return [box, icon];
}

export const DRAWIO_TYPE = "application/vnd.jgraph.mxfile";

export function toDrawio(layout: TLayout): string {
  const boxes = new Map(layout.boxes.map((b) => [b.id, b]));
  const cells: string[] = [
    '        <mxCell id="0" />',
    '        <mxCell id="1" parent="0" />',
    cell({ id: "title-group", value: "", style: "group;fontFamily=Helvetica;", vertex: "1", connectable: "0", parent: "1" }, geo(40, 30, layout.width - 80, 83)),
    cell(
      {
        id: "title-text",
        value: layout.title,
        style: "text;html=1;resizable=1;points=[];autosize=1;align=left;verticalAlign=top;spacingTop=-4;fontSize=30;fontStyle=1;fontFamily=Helvetica;",
        vertex: "1",
        parent: "title-group",
      },
      geo(0, 0, layout.width - 80, 42),
    ),
    cell(
      {
        id: "subtitle-text",
        value: layout.subtitle,
        style: "text;html=1;resizable=0;points=[];autosize=1;align=left;verticalAlign=top;spacingTop=-4;fontSize=16;fontFamily=Helvetica;",
        vertex: "1",
        parent: "title-group",
      },
      geo(5, 40, layout.width - 80, 25),
    ),
    cell({ id: "title-separator", value: "", style: "line;strokeWidth=2;html=1;fontSize=14;strokeColor=#FF9900;fontFamily=Helvetica;", vertex: "1", parent: "title-group" }, geo(5, 70, layout.width - 90, 10)),
  ];
  for (const b of layout.boxes) {
    const parent = b.parent ?? "1";
    const [px, py] = origin(boxes, b.parent);
    cells.push(cell({ id: b.id, value: b.label, style: BOX_STYLE[b.kind], vertex: "1", parent }, geo(b.x - px, b.y - py, b.w, b.h)));
  }
  for (const t of layout.tiles) cells.push(...tileCells(t, boxes));
  for (const l of layout.lines) {
    const [ex, ey] = onSide(l.exit, l.exitAt);
    const [nx, ny] = onSide(l.entry, l.entryAt);
    const points = l.points.length ? `\n            <Array as="points">${l.points.map(([x, y]) => `<mxPoint x="${x}" y="${y}" />`).join("")}</Array>\n          ` : "";
    cells.push(
      cell(
        {
          id: l.id,
          style: `edgeStyle=orthogonalEdgeStyle;html=1;endArrow=block;elbow=vertical;startArrow=none;endFill=1;strokeColor=#545B64;rounded=0;fontFamily=Helvetica;exitX=${ex};exitY=${ey};exitDx=0;exitDy=0;entryX=${nx};entryY=${ny};entryDx=0;entryDy=0;`,
          edge: "1",
          parent: "1",
          source: `${l.from}-icon`,
          target: `${l.to}-icon`,
        },
        `<mxGeometry relative="1" as="geometry">${points}</mxGeometry>`,
      ),
    );
    if (l.label)
      cells.push(
        cell(
          {
            id: `${l.id}-label`,
            value: l.label,
            style: "edgeLabel;html=1;align=center;verticalAlign=middle;resizable=0;points=[];labelBackgroundColor=none;fontSize=11;fontFamily=Helvetica;",
            vertex: "1",
            connectable: "0",
            parent: l.id,
          },
          '<mxGeometry relative="1" x="0" y="-10" as="geometry">\n            <mxPoint as="offset" />\n          </mxGeometry>',
        ),
      );
  }
  return [
    '<mxfile host="Emulator Console">',
    `  <diagram name="${xml(layout.title)}" id="diagram-1">`,
    `    <mxGraphModel dx="${layout.width}" dy="${layout.height}" grid="0" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="${layout.width}" pageHeight="${layout.height}" math="0" shadow="0">`,
    "      <root>",
    ...cells,
    "      </root>",
    "    </mxGraphModel>",
    "  </diagram>",
    "</mxfile>",
    "",
  ].join("\n");
}
