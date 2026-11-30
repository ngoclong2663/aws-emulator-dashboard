import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createSecretApi,
  deleteSecretApi,
  fetchRandomPassword,
  fetchSecret,
  fetchSecrets,
  fetchSecretValue,
  fetchSecretVersions,
  putSecretValueApi,
  restoreSecretApi,
  updateSecretApi,
} from "../api/secrets-api";
import { secretKeys } from "../query-keys";
import type { TDeleteSecretBody, TUpdateSecretBody } from "../schemas/secrets-schemas";

export const useSecret = (id: string) => useQuery({ queryKey: secretKeys.secret(id), queryFn: () => fetchSecret(id), enabled: id !== "" });
export const useSecretVersions = (id: string) => useQuery({ queryKey: secretKeys.versions(id), queryFn: () => fetchSecretVersions(id) });

/** Mutations, so secret values stay out of the query cache. */
export const useRetrieveValue = (id: string) => useMutation({ mutationFn: (stage: string) => fetchSecretValue(id, stage), gcTime: 0 });
export const useRandomPassword = () => useMutation({ mutationFn: fetchRandomPassword, gcTime: 0 });

export function useSecretsScreen() {
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const query = useQuery({ queryKey: secretKeys.list(includeDeleted), queryFn: () => fetchSecrets(includeDeleted) });
  const secrets = useMemo(() => query.data?.secrets ?? [], [query.data]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? secrets.filter((s) => s.name.toLowerCase().includes(needle)) : secrets;
  }, [secrets, filter]);
  const selected = visible.find((s) => s.name === selectedName) ?? null;
  return { query, secrets, visible, selected, setSelectedName, filter, setFilter, includeDeleted, setIncludeDeleted };
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: secretKeys.all });
}

export function useCreateSecret() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: createSecretApi, onSuccess, gcTime: 0 });
}

export function useUpdateSecret(id: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (body: TUpdateSecretBody) => updateSecretApi(id, body), onSuccess });
}

export function usePutValue(id: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (value: string) => putSecretValueApi(id, value), onSuccess, gcTime: 0 });
}

/** Measured: a force-deleted secret stays listed as "scheduled for deletion" for up to about 0.5 s. */
const FORCE_DELETE_SETTLE_MS = 1000;

/** After a force delete only the lists are refreshed: the secret's own page would refetch a 404. */
export function useDeleteSecret() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; body: TDeleteSecretBody }) => deleteSecretApi(input.id, input.body),
    onSuccess: async (_data, { body }) => {
      if (body.force) await new Promise((resolve) => setTimeout(resolve, FORCE_DELETE_SETTLE_MS));
      await queryClient.invalidateQueries({ queryKey: body.force ? secretKeys.lists() : secretKeys.all });
    },
  });
}

export function useRestoreSecret() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: restoreSecretApi, onSuccess });
}
