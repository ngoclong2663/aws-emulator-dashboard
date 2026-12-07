import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { cancelDeletionApi, fetchKey, fetchKeys, fetchKeyUsers, rotateNowApi, scheduleDeletionApi, setKeyStateApi, setRotationApi } from "../api/kms-api";
import { kmsKeys } from "../query-keys";

export const useKeys = () => useQuery({ queryKey: kmsKeys.keys(), queryFn: fetchKeys });
export const useKey = (id: string) => useQuery({ queryKey: kmsKeys.key(id), queryFn: () => fetchKey(id) });
/** Reads every bucket, queue, table, secret, parameter, database, file system, stream and topic: asked for, not polled. */
export const useKeyUsers = (id: string, enabled: boolean) => useQuery({ queryKey: kmsKeys.users(id), queryFn: () => fetchKeyUsers(id), enabled, staleTime: 30_000 });

/** Every change refreshes the key and the list; a rotation shows up a moment later, so it is read again then. */
export function useKeyActions(id: string) {
  const client = useQueryClient();
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: kmsKeys.key(id) }), client.invalidateQueries({ queryKey: kmsKeys.keys() })]);
  const later = () => setTimeout(() => void refresh(), 2_000);
  return {
    setState: useMutation({ mutationFn: setKeyStateApi, onSuccess: refresh }),
    setRotation: useMutation({ mutationFn: setRotationApi, onSuccess: refresh }),
    rotateNow: useMutation({ mutationFn: rotateNowApi, onSuccess: () => refresh().then(later) }),
    scheduleDeletion: useMutation({ mutationFn: scheduleDeletionApi, onSuccess: refresh }),
    cancelDeletion: useMutation({ mutationFn: cancelDeletionApi, onSuccess: refresh }),
  };
}
