import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  allowTriggerApi,
  credentialsApi,
  deleteClientApi,
  deleteDomainApi,
  deleteGroupApi,
  deleteIdentityPoolApi,
  deletePoolApi,
  deleteResourceServerApi,
  deleteUserApi,
  fetchIdentityPool,
  fetchIdentityPools,
  fetchPool,
  fetchPools,
  fetchUsers,
  putClientApi,
  putDomainApi,
  putGroupApi,
  putIdentityPoolApi,
  putPoolApi,
  putResourceServerApi,
  putUserApi,
  signInApi,
  userActionApi,
} from "../api/cognito-api";
import { cognitoKeys } from "../query-keys";

export const usePools = () => useQuery({ queryKey: cognitoKeys.pools(), queryFn: fetchPools });
export const usePool = (id: string) => useQuery({ queryKey: cognitoKeys.pool(id), queryFn: () => fetchPool(id), enabled: Boolean(id) });
export const useUsers = (poolId: string, filter: string) =>
  useQuery({ queryKey: cognitoKeys.users(poolId, filter), queryFn: () => fetchUsers(poolId, filter), enabled: Boolean(poolId), placeholderData: keepPreviousData });
export const useIdentityPools = () => useQuery({ queryKey: cognitoKeys.identityPools(), queryFn: fetchIdentityPools });
export const useIdentityPool = (id: string) => useQuery({ queryKey: cognitoKeys.identityPool(id), queryFn: () => fetchIdentityPool(id), enabled: Boolean(id) });

/** Sign-in and credentials change nothing the pages show, except a user's status after a new password. */
export const useSignIn = () => {
  const client = useQueryClient();
  return useMutation({ mutationFn: signInApi, onSuccess: (r, b) => (b.newPassword ? client.invalidateQueries({ queryKey: cognitoKeys.all }) : undefined) });
};
export const useCredentials = () => useMutation({ mutationFn: credentialsApi });

/** Every write can change what any Cognito page shows: refresh them all. */
function useCognitoMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: cognitoKeys.all }) });
}

export const usePutPool = () => useCognitoMutation(putPoolApi);
export const useDeletePool = () => useCognitoMutation(deletePoolApi);
export const usePutClient = () => useCognitoMutation(putClientApi);
export const useDeleteClient = () => useCognitoMutation(deleteClientApi);
export const usePutUser = () => useCognitoMutation(putUserApi);
export const useDeleteUser = () => useCognitoMutation(deleteUserApi);
export const useUserAction = () => useCognitoMutation(userActionApi);
export const usePutGroup = () => useCognitoMutation(putGroupApi);
export const useDeleteGroup = () => useCognitoMutation(deleteGroupApi);
export const usePutDomain = () => useCognitoMutation(putDomainApi);
export const useDeleteDomain = () => useCognitoMutation(deleteDomainApi);
export const usePutResourceServer = () => useCognitoMutation(putResourceServerApi);
export const useDeleteResourceServer = () => useCognitoMutation(deleteResourceServerApi);
export const usePutIdentityPool = () => useCognitoMutation(putIdentityPoolApi);
export const useDeleteIdentityPool = () => useCognitoMutation(deleteIdentityPoolApi);
export const useAllowTrigger = () => useCognitoMutation(allowTriggerApi);
