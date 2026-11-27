import { create } from "zustand";
import { devtools } from "zustand/middleware";

type TS3BrowserState = {
  /** Selected object keys and folder prefixes in the current listing. */
  selected: Record<string, "object" | "folder">;
  /** Object whose details sheet is open. */
  openKey: string | null;
  toggle: (id: string, kind: "object" | "folder") => void;
  setMany: (items: { id: string; kind: "object" | "folder" }[], on: boolean) => void;
  clearSelection: () => void;
  openDetails: (key: string) => void;
  closeDetails: () => void;
};

export const useS3BrowserStore = create<TS3BrowserState>()(
  devtools(
    (set) => ({
      selected: {},
      openKey: null,
      toggle: (id, kind) =>
        set(
          (state) => {
            const next = { ...state.selected };
            if (next[id]) delete next[id];
            else next[id] = kind;
            return { selected: next };
          },
          false,
          "s3/toggle",
        ),
      setMany: (items, on) =>
        set(
          (state) => {
            const next = { ...state.selected };
            for (const item of items) {
              if (on) next[item.id] = item.kind;
              else delete next[item.id];
            }
            return { selected: next };
          },
          false,
          "s3/setMany",
        ),
      clearSelection: () => set({ selected: {} }, false, "s3/clearSelection"),
      openDetails: (key) => set({ openKey: key }, false, "s3/openDetails"),
      closeDetails: () => set({ openKey: null }, false, "s3/closeDetails"),
    }),
    { name: "s3-browser-store" },
  ),
);
