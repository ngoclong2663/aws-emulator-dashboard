import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

import { SERVICE_IDS, type TServiceId } from "@/lib/services";

export const NAVIGATION_STORAGE_KEY = "emulator-console-navigation";

type TNavigationState = {
  /** Services in the favorites bar, in order. */
  pinned: TServiceId[];
  /** Most recent first. */
  recent: TServiceId[];
  togglePin: (id: TServiceId) => void;
  /** Moves a pinned service one place left (-1) or right (1). */
  movePin: (id: TServiceId, by: -1 | 1) => void;
  recordVisit: (id: TServiceId) => void;
};

/** What is stored may be from another version of the console, or edited by hand. */
function knownServices(value: unknown, fallback: TServiceId[]): TServiceId[] {
  if (!Array.isArray(value)) return fallback;
  return [...new Set(value)].filter((id): id is TServiceId => SERVICE_IDS.includes(id));
}

export const useNavigationStore = create<TNavigationState>()(
  devtools(
    persist(
      (set) => ({
        pinned: [...SERVICE_IDS],
        recent: [],
        togglePin: (id) =>
          set(({ pinned }) => ({ pinned: pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id] }), false, "navigation/togglePin"),
        movePin: (id, by) =>
          set(
            ({ pinned }) => {
              const from = pinned.indexOf(id);
              const to = from + by;
              if (from < 0 || to < 0 || to >= pinned.length) return {};
              const next = [...pinned];
              [next[from], next[to]] = [next[to], next[from]];
              return { pinned: next };
            },
            false,
            "navigation/movePin",
          ),
        recordVisit: (id) => set(({ recent }) => (recent[0] === id ? {} : { recent: [id, ...recent.filter((r) => r !== id)] }), false, "navigation/recordVisit"),
      }),
      {
        name: NAVIGATION_STORAGE_KEY,
        partialize: ({ pinned, recent }) => ({ pinned, recent }),
        merge: (stored, current) => {
          const { pinned, recent } = (stored ?? {}) as { pinned?: unknown; recent?: unknown };
          return { ...current, pinned: knownServices(pinned, current.pinned), recent: knownServices(recent, current.recent) };
        },
      },
    ),
    { name: "navigation-store" },
  ),
);
