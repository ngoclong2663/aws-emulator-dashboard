import { useQuery } from "@tanstack/react-query";

import { fetchEmulatorHealth } from "../api/emulator-api";
import { emulatorKeys } from "../query-keys";
import type { TEmulatorHealth } from "../types";

/** Polls the emulator every 10 s and when the window regains focus. */
export function useEmulatorHealth() {
  return useQuery<TEmulatorHealth>({
    queryKey: emulatorKeys.health(),
    queryFn: fetchEmulatorHealth,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
}
