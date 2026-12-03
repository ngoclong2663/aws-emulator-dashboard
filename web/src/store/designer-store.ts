import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

import { defaultOptions, designSchema, freeId, freeName, type TComponent, type TComponentKind, type TDesign, type TOptions } from "@/features/designer/model/design";

export const DESIGNER_STORAGE_KEY = "emulator-console-designs";

export type TStoredDesign = { design: TDesign; updatedAt: string };

type TDesignerState = {
  /** Most recently changed first. Names are unique. */
  designs: TStoredDesign[];
  /** Adds a design; false when its name is taken. */
  add: (design: TDesign) => boolean;
  remove: (name: string) => void;
  /** False when the new name is taken. */
  rename: (from: string, to: string) => boolean;
  setRegion: (name: string, region: TDesign["region"]) => void;
  /** The new component's ID. */
  addComponent: (name: string, kind: TComponentKind) => string;
  updateComponent: (name: string, id: string, change: { name?: string; options?: TOptions }) => void;
  removeComponent: (name: string, id: string) => void;
  setConnection: (name: string, from: string, to: string, on: boolean) => void;
};

const now = () => new Date().toISOString();

/** Changes one design and moves it first. */
const edit = (designs: TStoredDesign[], name: string, change: (d: TDesign) => TDesign): { designs: TStoredDesign[] } | Record<string, never> => {
  const found = designs.find((s) => s.design.name === name);
  if (!found) return {};
  return { designs: [{ design: change(found.design), updatedAt: now() }, ...designs.filter((s) => s !== found)] };
};

/** What is stored may be from another version of the console, or edited by hand: what doesn't parse is dropped. */
function storedDesigns(value: unknown): TStoredDesign[] {
  if (!Array.isArray(value)) return [];
  const out: TStoredDesign[] = [];
  for (const item of value) {
    const parsed = designSchema.safeParse((item as { design?: unknown })?.design);
    const updatedAt = (item as { updatedAt?: unknown })?.updatedAt;
    if (parsed.success && typeof updatedAt === "string" && !out.some((s) => s.design.name === parsed.data.name)) out.push({ design: parsed.data as TDesign, updatedAt });
  }
  return out;
}

export const useDesignerStore = create<TDesignerState>()(
  devtools(
    persist(
      (set, get) => ({
        designs: [],
        add: (design) => {
          if (get().designs.some((s) => s.design.name === design.name)) return false;
          set(({ designs }) => ({ designs: [{ design, updatedAt: now() }, ...designs] }), false, "designer/add");
          return true;
        },
        remove: (name) => set(({ designs }) => ({ designs: designs.filter((s) => s.design.name !== name) }), false, "designer/remove"),
        rename: (from, to) => {
          if (from === to) return true;
          if (get().designs.some((s) => s.design.name === to)) return false;
          set(({ designs }) => edit(designs, from, (d) => ({ ...d, name: to })), false, "designer/rename");
          return true;
        },
        setRegion: (name, region) => set(({ designs }) => edit(designs, name, (d) => ({ ...d, region })), false, "designer/setRegion"),
        addComponent: (name, kind) => {
          const design = get().designs.find((s) => s.design.name === name)?.design;
          if (!design) return "";
          const component = { id: freeId(design, kind), kind, name: freeName(design, kind), options: defaultOptions(kind, design.name) } as TComponent;
          set(({ designs }) => edit(designs, name, (d) => ({ ...d, components: [...d.components, component] })), false, "designer/addComponent");
          return component.id;
        },
        updateComponent: (name, id, change) =>
          set(
            ({ designs }) => edit(designs, name, (d) => ({ ...d, components: d.components.map((c) => (c.id === id ? ({ ...c, ...change } as TComponent) : c)) })),
            false,
            "designer/updateComponent",
          ),
        removeComponent: (name, id) =>
          set(
            ({ designs }) =>
              edit(designs, name, (d) => ({
                ...d,
                components: d.components
                  .filter((c) => c.id !== id)
                  .map((c) => (c.kind === "parameter" && c.options.refersTo === id ? { ...c, options: { ...c.options, refersTo: null } } : c)),
                connections: d.connections.filter((k) => k.from !== id && k.to !== id),
              })),
            false,
            "designer/removeComponent",
          ),
        setConnection: (name, from, to, on) =>
          set(
            ({ designs }) =>
              edit(designs, name, (d) => {
                const rest = d.connections.filter((k) => !(k.from === from && k.to === to));
                return { ...d, connections: on ? [...rest, { from, to }] : rest };
              }),
            false,
            "designer/setConnection",
          ),
      }),
      {
        name: DESIGNER_STORAGE_KEY,
        // Read from localStorage after the first render, so the server's HTML and the browser's first render agree.
        skipHydration: true,
        partialize: ({ designs }) => ({ designs }),
        merge: (stored, current) => ({ ...current, designs: storedDesigns((stored as { designs?: unknown } | undefined)?.designs) }),
      },
    ),
    { name: "designer-store" },
  ),
);

/** True once the saved designs are read: before that the list is empty only because it isn't loaded yet. */
export function useDesignsLoaded(): boolean {
  useEffect(() => {
    if (!useDesignerStore.persist.hasHydrated()) void useDesignerStore.persist.rehydrate();
  }, []);
  return useSyncExternalStore(
    (onChange) => useDesignerStore.persist.onFinishHydration(onChange),
    () => useDesignerStore.persist.hasHydrated(),
    () => false,
  );
}
