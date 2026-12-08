import { apiClient } from "@/lib/api-client";

import type { TMachineBody, TRedriveBody, TStartBody, TStopBody, TTestStateBody, TTokenBody } from "../schemas/stepfunctions-schemas";
import type { TExecution, TMachine, TMachineSummary, TStartResult, TTestStateResult } from "../types";

export const fetchMachines = () => apiClient.get<{ machines: TMachineSummary[] }>("/stepfunctions/state-machines");
export const fetchMachine = (arn: string) => apiClient.get<TMachine>("/stepfunctions/state-machines/detail", { arn });
export const fetchExecution = (arn: string) => apiClient.get<TExecution>("/stepfunctions/executions/detail", { arn });

export const putMachineApi = (body: TMachineBody) => apiClient.put<{ arn: string }>("/stepfunctions/state-machines", body);
export const deleteMachineApi = (arn: string) => apiClient.delete<void>("/stepfunctions/state-machines", { query: { arn } });
export const startExecutionApi = (body: TStartBody) => apiClient.post<TStartResult>("/stepfunctions/executions", body);
export const stopExecutionApi = (body: TStopBody) => apiClient.post<void>("/stepfunctions/executions/stop", body);
export const redriveExecutionApi = (body: TRedriveBody) => apiClient.post<void>("/stepfunctions/executions/redrive", body);
export const sendTokenApi = (body: TTokenBody) => apiClient.post<void>("/stepfunctions/task-token", body);
export const testStateApi = (body: TTestStateBody) => apiClient.post<TTestStateResult>("/stepfunctions/test-state", body);
