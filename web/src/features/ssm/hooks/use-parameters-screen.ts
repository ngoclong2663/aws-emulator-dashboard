import { useMemo, useState } from "react";

import { buildTreeRows, type TTreeRow } from "../tree";
import type { TParameterType } from "../types";
import { useParameters } from "./use-parameters";

export type TView = "tree" | "list";
export type TTypeFilter = "all" | TParameterType;
export type TTierFilter = "all" | "Standard" | "Advanced";

/** Filters, the folder tree and a multi-selection by name. */
export function useParametersScreen() {
  const query = useParameters();
  const [view, setView] = useState<TView>("tree");
  const [filter, setFilter] = useState("");
  const [type, setType] = useState<TTypeFilter>("all");
  const [tier, setTier] = useState<TTierFilter>("all");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  const parameters = useMemo(() => query.data?.parameters ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return parameters.filter(
      (p) => (!needle || p.name.toLowerCase().includes(needle)) && (type === "all" || p.type === type) && (tier === "all" || p.tier === tier),
    );
  }, [parameters, filter, type, tier]);

  const rows = useMemo<TTreeRow[]>(() => {
    if (view === "list") return visible.map((parameter) => ({ kind: "parameter", parameter, label: parameter.name, depth: 0 }));
    // Folders are open unless closed; every ancestor of a name is a folder.
    const open = new Set<string>();
    for (const { name } of visible) {
      const segments = name.split("/").filter(Boolean);
      for (let i = 1; i < segments.length; i += 1) open.add(`/${segments.slice(0, i).join("/")}`);
    }
    for (const path of closed) open.delete(path);
    return buildTreeRows(visible, open);
  }, [view, visible, closed]);

  // Only what is still on screen counts: a filtered-out row must not be deleted by accident.
  const selected = useMemo(() => visible.map((p) => p.name).filter((n) => picked.has(n)), [visible, picked]);
  const setPickedNames = (names: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const name of names) {
        if (on) next.add(name);
        else next.delete(name);
      }
      return next;
    });
  const toggleFolder = (path: string) =>
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  return {
    query,
    parameters,
    visible,
    rows,
    view,
    setView,
    filter,
    setFilter,
    type,
    setType,
    tier,
    setTier,
    filtered: filter.trim() !== "" || type !== "all" || tier !== "all",
    toggleFolder,
    selected,
    setPickedNames,
    clearSelection: () => setPicked(new Set()),
  };
}
