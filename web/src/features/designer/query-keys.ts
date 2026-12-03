import type { TEstimateRequest } from "@/features/tags/types";

export const designerKeys = {
  all: ["designer"] as const,
  /** Keyed on what is priced, so the same design asks once. */
  cost: (request: TEstimateRequest) => [...designerKeys.all, "cost", JSON.stringify(request)] as const,
  fromTag: (key: string, value: string) => [...designerKeys.all, "from-tag", key, value] as const,
};
