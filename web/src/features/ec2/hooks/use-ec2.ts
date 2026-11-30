import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { elbKeys } from "@/features/elb/query-keys";
import { vpcKeys } from "@/features/vpc/query-keys";

import {
  createKeyPairApi,
  fetchConsole,
  fetchImages,
  fetchInstance,
  fetchInstances,
  fetchInstanceTypes,
  fetchKeyPairs,
  fetchTemplate,
  fetchTemplates,
} from "../api/ec2-api";
import { isChanging } from "../instance-state";
import { ec2Keys } from "../query-keys";

/** Poll only while something is starting, stopping or terminating. */
const POLL_MS = 3_000;

export const useInstances = () =>
  useQuery({
    queryKey: ec2Keys.instances(),
    queryFn: fetchInstances,
    refetchInterval: (query) => (query.state.data?.instances.some((i) => isChanging(i.state)) ? POLL_MS : false),
  });

export const useInstance = (id: string) =>
  useQuery({
    queryKey: ec2Keys.instance(id),
    queryFn: () => fetchInstance(id),
    refetchInterval: (query) => (query.state.data && isChanging(query.state.data.state) ? POLL_MS : false),
  });

export const useConsole = (id: string, enabled: boolean) => useQuery({ queryKey: ec2Keys.console(id), queryFn: () => fetchConsole(id), enabled });
export const useImages = () => useQuery({ queryKey: ec2Keys.images(), queryFn: fetchImages, staleTime: Infinity });
export const useInstanceTypes = () => useQuery({ queryKey: ec2Keys.types(), queryFn: fetchInstanceTypes, staleTime: Infinity });
export const useKeyPairs = () => useQuery({ queryKey: ec2Keys.keyPairs(), queryFn: fetchKeyPairs });
export const useTemplates = () => useQuery({ queryKey: ec2Keys.templates(), queryFn: fetchTemplates });
export const useTemplate = (id: string) => useQuery({ queryKey: ec2Keys.template(id), queryFn: () => fetchTemplate(id) });

/** Instances also show in the VPC map and as targets, so all three are refreshed. */
export function useEc2Mutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ec2Keys.all }), queryClient.invalidateQueries({ queryKey: vpcKeys.all }), queryClient.invalidateQueries({ queryKey: elbKeys.all })]),
  });
}

/** The answer holds a private key, so it isn't kept in the cache. */
export function useCreateKeyPair() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: createKeyPairApi, gcTime: 0, onSuccess: () => queryClient.invalidateQueries({ queryKey: ec2Keys.keyPairs() }) });
}
