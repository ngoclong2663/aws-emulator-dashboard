import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { deleteFunctionApi, fetchEnvironment, fetchFunction, fetchFunctions, fetchLog, fetchSourceTriggers, invokeApi } from "../api/lambda-api";
import { lambdaKeys } from "../query-keys";
import type { TFunctionDetails } from "../types";

/** While a function is being created or changed, its page looks every second. */
const settling = (f: TFunctionDetails | undefined) => Boolean(f && (f.state === "Pending" || f.lastUpdateStatus === "InProgress"));

/** `fresh`: read the list again on mount, for a picker in a dialog. */
export const useFunctions = (fresh = false) => useQuery({ queryKey: lambdaKeys.functions(), queryFn: fetchFunctions, refetchOnMount: fresh ? "always" : true });
export const useFunction = (name: string) =>
  useQuery({ queryKey: lambdaKeys.function(name), queryFn: () => fetchFunction(name), enabled: Boolean(name), refetchInterval: (q) => (settling(q.state.data) ? 1_000 : false) });
export const useLog = (name: string) => useQuery({ queryKey: lambdaKeys.log(name), queryFn: () => fetchLog(name), enabled: Boolean(name) });
export const useSourceTriggers = (arn: string) => useQuery({ queryKey: lambdaKeys.sources(arn), queryFn: () => fetchSourceTriggers(arn), enabled: Boolean(arn) });

/** A mutation, so that values, which may be secrets, stay out of the query cache. */
export const useRevealEnvironment = (name: string) => useMutation({ mutationFn: () => fetchEnvironment(name), gcTime: 0 });

/** The result may hold what the function read: kept only until the page is left. Its log is read again after. */
export function useInvoke(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (event: unknown) => invokeApi(name, event),
    gcTime: 0,
    onSettled: () => setTimeout(() => client.invalidateQueries({ queryKey: lambdaKeys.log(name) }), 1_000),
  });
}

export function useDeleteFunction(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => deleteFunctionApi(name),
    onSuccess: () => {
      client.removeQueries({ queryKey: lambdaKeys.function(name) });
      return client.invalidateQueries({ queryKey: lambdaKeys.functions() });
    },
  });
}
