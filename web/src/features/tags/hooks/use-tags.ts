import { useQuery } from "@tanstack/react-query";

import { fetchTagCost, fetchTagDiagram, fetchTaggedResources, fetchTags } from "../api/tags-api";
import { tagKeys } from "../query-keys";

export const useTags = () => useQuery({ queryKey: tagKeys.list(), queryFn: fetchTags });

export const useTaggedResources = (key: string, value: string | null) =>
  useQuery({ queryKey: tagKeys.resources(key, value), queryFn: () => fetchTaggedResources(key, value), enabled: Boolean(key) });

/** Only while the diagram is shown: it reads more of every service than the list. */
export const useTagDiagram = (key: string, value: string | null, enabled: boolean) =>
  useQuery({ queryKey: tagKeys.diagram(key, value), queryFn: () => fetchTagDiagram(key, value), enabled: enabled && Boolean(key) });

/** Only while the cost is shown: it may call AWS's Price List API (or read the saved prices). */
export const useTagCost = (key: string, value: string | null, enabled: boolean) =>
  useQuery({ queryKey: tagKeys.cost(key, value), queryFn: () => fetchTagCost(key, value), enabled: enabled && Boolean(key) });
