import "server-only";

import {
  DeleteGroupPolicyCommand,
  DeleteRolePolicyCommand,
  DeleteUserPolicyCommand,
  PutGroupPolicyCommand,
  PutRolePolicyCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";

import type { TInlinePolicyBody } from "@/features/iam/schemas/iam-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { EMULATOR_USER } from "./users";

export type TIdentityKind = "users" | "roles" | "groups";

function assertEditable(kind: TIdentityKind, name: string) {
  if (kind === "users" && name === EMULATOR_USER) {
    throw new ApiError(409, "IAM_PROTECTED", "The emulator user is the console's own identity and can't be edited");
  }
}

/** Creates the inline policy, or replaces the one with this name. */
export async function putInline(kind: TIdentityKind, name: string, body: TInlinePolicyBody): Promise<void> {
  assertEditable(kind, name);
  const { iam } = await getClients();
  const policy = { PolicyName: body.name, PolicyDocument: body.document };
  if (kind === "users") await iam.send(new PutUserPolicyCommand({ UserName: name, ...policy }));
  else if (kind === "roles") await iam.send(new PutRolePolicyCommand({ RoleName: name, ...policy }));
  else await iam.send(new PutGroupPolicyCommand({ GroupName: name, ...policy }));
}

export async function deleteInline(kind: TIdentityKind, name: string, policy: string): Promise<void> {
  assertEditable(kind, name);
  const { iam } = await getClients();
  if (kind === "users") await iam.send(new DeleteUserPolicyCommand({ UserName: name, PolicyName: policy }));
  else if (kind === "roles") await iam.send(new DeleteRolePolicyCommand({ RoleName: name, PolicyName: policy }));
  else await iam.send(new DeleteGroupPolicyCommand({ GroupName: name, PolicyName: policy }));
}
