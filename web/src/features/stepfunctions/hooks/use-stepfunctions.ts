import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  deleteMachineApi,
  fetchExecution,
  fetchMachine,
  fetchMachines,
  putMachineApi,
  redriveExecutionApi,
  sendTokenApi,
  startExecutionApi,
  stopExecutionApi,
  testStateApi,
} from "../api/stepfunctions-api";
import { stepfunctionsKeys } from "../query-keys";

export const useMachines = () => useQuery({ queryKey: stepfunctionsKeys.machines(), queryFn: fetchMachines });
export const useMachine = (arn: string) => useQuery({ queryKey: stepfunctionsKeys.machine(arn), queryFn: () => fetchMachine(arn), enabled: Boolean(arn) });

/** A running execution is read again every 2 seconds, until it ends. */
export const useExecution = (arn: string) =>
  useQuery({
    queryKey: stepfunctionsKeys.execution(arn),
    queryFn: () => fetchExecution(arn),
    enabled: Boolean(arn),
    refetchInterval: (q) => (q.state.data?.status === "RUNNING" ? 2000 : false),
  });

/** Every write can change what any Step Functions page shows: refresh them all. */
function useStatesMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: stepfunctionsKeys.all }) });
}

export const usePutMachine = () => useStatesMutation(putMachineApi);
export const useDeleteMachine = () => useStatesMutation(deleteMachineApi);
export const useStartExecution = () => useStatesMutation(startExecutionApi);
export const useStopExecution = () => useStatesMutation(stopExecutionApi);
export const useRedriveExecution = () => useStatesMutation(redriveExecutionApi);
export const useSendToken = () => useStatesMutation(sendTokenApi);
export const useTestState = () => useMutation({ mutationFn: testStateApi });
