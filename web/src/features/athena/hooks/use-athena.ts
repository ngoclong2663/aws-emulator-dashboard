import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { glueKeys } from "@/features/glue/query-keys";
import { s3Keys } from "@/features/s3/query-keys";

import { cleanupApi, deleteSavedApi, deleteWorkgroupApi, fetchQueries, fetchQuery, fetchSaved, fetchWorkgroups, loadPartitionsApi, putSavedApi, putWorkgroupApi, runQueryApi, stopQueryApi } from "../api/athena-api";
import { athenaKeys } from "../query-keys";

export const useQueries = (workgroup: string) => useQuery({ queryKey: athenaKeys.queries(workgroup), queryFn: () => fetchQueries(workgroup) });
export const useQueryExecution = (id: string, next = "") =>
  useQuery({
    queryKey: athenaKeys.query(id, next),
    queryFn: () => fetchQuery(id, next),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
    // A query that hasn't ended is asked about again.
    refetchInterval: (q) => (q.state.data && (q.state.data.state === "QUEUED" || q.state.data.state === "RUNNING") ? 1000 : false),
  });
export const useWorkgroups = () => useQuery({ queryKey: athenaKeys.workgroups(), queryFn: fetchWorkgroups });
export const useSaved = () => useQuery({ queryKey: athenaKeys.saved(), queryFn: fetchSaved });

/** A statement can create or drop tables, and writes result files to S3: refresh those pages too. */
function useAthenaMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: athenaKeys.all }), client.invalidateQueries({ queryKey: glueKeys.all }), client.invalidateQueries({ queryKey: s3Keys.all })]),
  });
}

export const useRunQuery = () => useAthenaMutation(runQueryApi);
export const useStopQuery = () => useAthenaMutation(stopQueryApi);
export const usePutWorkgroup = () => useAthenaMutation(putWorkgroupApi);
export const useDeleteWorkgroup = () => useAthenaMutation(deleteWorkgroupApi);
export const usePutSaved = () => useAthenaMutation(putSavedApi);
export const useDeleteSaved = () => useAthenaMutation(deleteSavedApi);
export const useLoadPartitions = () => useAthenaMutation(loadPartitionsApi);
export const useCleanup = () => useAthenaMutation(cleanupApi);
