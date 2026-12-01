import { useEffect } from "react";

import { NAVIGATION_STORAGE_KEY, useNavigationStore } from "@/store/navigation-store";

/** Takes over pins changed in another tab, which this tab would otherwise overwrite on its next change. */
export function useNavigationSync() {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === NAVIGATION_STORAGE_KEY || event.key === null) void useNavigationStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
}
