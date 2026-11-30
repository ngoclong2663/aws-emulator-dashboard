import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  attachPoliciesApi,
  createAccessKeyApi,
  createPolicyApi,
  createRoleApi,
  createUserApi,
  deleteAccessKeyApi,
  deletePolicyApi,
  deleteRoleApi,
  deleteUserApi,
  detachPolicyApi,
  updateAccessKeyApi,
  type TEntityKind,
} from "../api/iam-api";
import { iamKeys } from "../query-keys";

/** IAM objects reference each other (attachment counts, entity lists), so writes refresh all of IAM. */
function useInvalidateIam() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: iamKeys.all });
}

export function useCreateUser() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: createUserApi, onSuccess: invalidate });
}
export function useDeleteUser() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: deleteUserApi, onSuccess: invalidate });
}
export function useCreateRole() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: createRoleApi, onSuccess: invalidate });
}
export function useDeleteRole() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: deleteRoleApi, onSuccess: invalidate });
}
export function useCreatePolicy() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: createPolicyApi, onSuccess: invalidate });
}
export function useDeletePolicy() {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: deletePolicyApi, onSuccess: invalidate });
}
export function useAttachPolicies(kind: TEntityKind, name: string) {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: (arns: string[]) => attachPoliciesApi(kind, name, arns), onSuccess: invalidate });
}
export function useDetachPolicy(kind: TEntityKind, name: string) {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: (arn: string) => detachPolicyApi(kind, name, arn), onSuccess: invalidate });
}
export function useCreateAccessKey(user: string) {
  const invalidate = useInvalidateIam();
  return useMutation({ gcTime: 0, mutationFn: () => createAccessKeyApi(user), onSuccess: invalidate });
}
export function useUpdateAccessKey(user: string) {
  const invalidate = useInvalidateIam();
  return useMutation({
    mutationFn: ({ keyId, status }: { keyId: string; status: "Active" | "Inactive" }) => updateAccessKeyApi(user, keyId, status),
    onSuccess: invalidate,
  });
}
export function useDeleteAccessKey(user: string) {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn: (keyId: string) => deleteAccessKeyApi(user, keyId), onSuccess: invalidate });
}

/** Any other IAM write. */
export function useIamMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const invalidate = useInvalidateIam();
  return useMutation({ mutationFn, onSuccess: invalidate });
}
