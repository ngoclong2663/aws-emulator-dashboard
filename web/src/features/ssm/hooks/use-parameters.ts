import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createParameterApi,
  deleteParameterApi,
  deleteParametersApi,
  fetchExport,
  fetchHistory,
  fetchParameter,
  fetchParameters,
  fetchValue,
  labelVersionApi,
  updateParameterApi,
} from "../api/ssm-api";
import { ssmKeys } from "../query-keys";
import type { TLabelVersionBody, TUpdateParameterBody } from "../schemas/ssm-schemas";
import type { TExportFormat } from "../types";

export const useParameters = () => useQuery({ queryKey: ssmKeys.list(), queryFn: fetchParameters });
export const useParameter = (name: string) => useQuery({ queryKey: ssmKeys.parameter(name), queryFn: () => fetchParameter(name), enabled: name !== "" });
export const useHistory = (name: string, enabled: boolean) =>
  useQuery({ queryKey: ssmKeys.history(name), queryFn: () => fetchHistory(name), enabled });

/** Plain values only. SecureString values are revealed with {@link useRevealValue}. */
export const usePlainValue = (name: string, enabled: boolean) =>
  useQuery({ queryKey: ssmKeys.value(name), queryFn: () => fetchValue(name), enabled });

/** A mutation, so decrypted values stay out of the query cache. */
export const useRevealValue = (name: string) =>
  useMutation({ mutationFn: (selector?: string) => fetchValue(name, { decrypt: true, selector }), gcTime: 0 });

export const useLookupValue = () => useMutation({ mutationFn: (name: string) => fetchValue(name), gcTime: 0 });

export const useExport = () =>
  useMutation({ mutationFn: (input: { path: string; format: TExportFormat }) => fetchExport(input.path, input.format), gcTime: 0 });

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ssmKeys.all });
}

export function useCreateParameter() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: createParameterApi, onSuccess });
}

export function useUpdateParameter(name: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (body: TUpdateParameterBody) => updateParameterApi(name, body), onSuccess });
}

export function useDeleteParameters() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: deleteParametersApi, onSuccess });
}

/** Only the list is refreshed: the page of the deleted parameter is still open and would refetch a 404. */
export function useDeleteParameter() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: deleteParameterApi, onSuccess: () => queryClient.invalidateQueries({ queryKey: ssmKeys.list() }) });
}

export function useLabelVersion(name: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (body: TLabelVersionBody) => labelVersionApi(name, body), onSuccess });
}
