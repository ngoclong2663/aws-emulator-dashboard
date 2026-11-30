import type { TParameterSummary } from "./types";

export type TFolderRow = { kind: "folder"; path: string; label: string; depth: number; count: number; open: boolean; names: string[] };
export type TParameterRow = { kind: "parameter"; parameter: TParameterSummary; label: string; depth: number };
export type TTreeRow = TFolderRow | TParameterRow;

type TNode = { path: string; label: string; folders: Map<string, TNode>; parameters: TParameterSummary[] };

const newNode = (path: string, label: string): TNode => ({ path, label, folders: new Map(), parameters: [] });

/**
 * Visible rows of the folder tree. Parameter Store has no folders and its one-level listing
 * doesn't return any, so they are derived from the full list of names.
 */
export function buildTreeRows(parameters: TParameterSummary[], open: ReadonlySet<string>): TTreeRow[] {
  const root = newNode("", "");
  for (const parameter of parameters) {
    const segments = parameter.name.split("/").filter(Boolean);
    let node = root;
    for (const segment of segments.slice(0, -1)) {
      const path = `${node.path}/${segment}`;
      const next = node.folders.get(segment) ?? newNode(path, segment);
      node.folders.set(segment, next);
      node = next;
    }
    node.parameters.push(parameter);
  }

  const namesUnder = (node: TNode): string[] => [...node.parameters.map((p) => p.name), ...[...node.folders.values()].flatMap(namesUnder)];

  const rows: TTreeRow[] = [];
  const visit = (node: TNode, depth: number) => {
    for (const folder of [...node.folders.values()].sort((a, b) => (a.label < b.label ? -1 : 1))) {
      const isOpen = open.has(folder.path);
      const names = namesUnder(folder);
      rows.push({ kind: "folder", path: folder.path, label: folder.label, depth, count: names.length, open: isOpen, names });
      if (isOpen) visit(folder, depth + 1);
    }
    for (const parameter of node.parameters) {
      rows.push({ kind: "parameter", parameter, label: parameter.name.split("/").filter(Boolean).at(-1) ?? parameter.name, depth });
    }
  };
  visit(root, 0);
  return rows;
}

/** Every folder path, shortest first, for the export dialog. "/" is the whole store. */
export function folderPaths(parameters: TParameterSummary[]): string[] {
  const paths = new Set<string>(["/"]);
  for (const { name } of parameters) {
    const segments = name.split("/").filter(Boolean);
    for (let i = 1; i < segments.length; i += 1) paths.add(`/${segments.slice(0, i).join("/")}`);
  }
  return [...paths].sort((a, b) => (a < b ? -1 : 1));
}
