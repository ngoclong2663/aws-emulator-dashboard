import { apiClient } from "@/lib/api-client";

import type { TEmulatorHealth } from "../types";

export function fetchEmulatorHealth(): Promise<TEmulatorHealth> {
  return apiClient.get<TEmulatorHealth>("/health");
}
