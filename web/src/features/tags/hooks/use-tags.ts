import { useQuery } from "@tanstack/react-query";

import { fetchTaggedResources, fetchTags } from "../api/tags-api";
import { tagKeys } from "../query-keys";

export const useTags = () => useQuery({ queryKey: tagKeys.list(), queryFn: fetchTags });

export const useTaggedResources = (key: string, value: string | null) =>
  useQuery({ queryKey: tagKeys.resources(key, value), queryFn: () => fetchTaggedResources(key, value), enabled: Boolean(key) });
