import "server-only";

import {
  AttachUserPolicyCommand,
  CreateAccessKeyCommand,
  CreateUserCommand,
  DeleteAccessKeyCommand,
  DeleteLoginProfileCommand,
  DeleteUserCommand,
  DeleteUserPolicyCommand,
  DetachUserPolicyCommand,
  GetUserCommand,
  GetUserPolicyCommand,
  ListAccessKeysCommand,
  ListAttachedUserPoliciesCommand,
  ListGroupsForUserCommand,
  ListUserPoliciesCommand,
  ListUsersCommand,
  RemoveUserFromGroupCommand,
  UpdateAccessKeyCommand,
  type User,
} from "@aws-sdk/client-iam";

import { prettyPolicy } from "@/features/iam/lib/policy-text";
import type { TNewAccessKey, TUserDetails, TUserSummary } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./paginate";

/** The emulator's own identity: the console signs with its keys. */
export const EMULATOR_USER = "emulator";

function summarize(user: User): TUserSummary {
  return {
    name: user.UserName ?? "",
    arn: user.Arn ?? "",
    path: user.Path ?? "/",
    createdAt: user.CreateDate?.toISOString() ?? null,
    isEmulatorUser: user.UserName === EMULATOR_USER,
  };
}

export async function listUsers(): Promise<TUserSummary[]> {
  const { iam } = await getClients();
  const users = await collect((Marker) => iam.send(new ListUsersCommand({ Marker })), (p) => p.Users);
  return users.map(summarize).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getUser(name: string): Promise<TUserDetails> {
  const { iam } = await getClients();
  const { User } = await iam.send(new GetUserCommand({ UserName: name }));
  if (!User) throw new ApiError(404, "IAM_NOT_FOUND", `User ${name} does not exist`);
  const [groups, attached, inlineNames, keys] = await Promise.all([
    collect((Marker) => iam.send(new ListGroupsForUserCommand({ UserName: name, Marker })), (p) => p.Groups),
    collect((Marker) => iam.send(new ListAttachedUserPoliciesCommand({ UserName: name, Marker })), (p) => p.AttachedPolicies),
    collect((Marker) => iam.send(new ListUserPoliciesCommand({ UserName: name, Marker })), (p) => p.PolicyNames),
    collect((Marker) => iam.send(new ListAccessKeysCommand({ UserName: name, Marker })), (p) => p.AccessKeyMetadata),
  ]);
  const inline = await Promise.all(
    inlineNames.map(async (policyName) => {
      const out = await iam.send(new GetUserPolicyCommand({ UserName: name, PolicyName: policyName }));
      return { name: policyName, document: prettyPolicy(out.PolicyDocument ?? "") };
    }),
  );
  return {
    ...summarize(User),
    groups: groups.map((g) => g.GroupName ?? ""),
    attached: attached.map((p) => ({ name: p.PolicyName ?? "", arn: p.PolicyArn ?? "" })),
    inline,
    accessKeys: keys.map((k) => ({
      id: k.AccessKeyId ?? "",
      status: (k.Status as "Active" | "Inactive") ?? "Active",
      createdAt: k.CreateDate?.toISOString() ?? null,
    })),
  };
}

export async function createUser(name: string, path: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new CreateUserCommand({ UserName: name, Path: path }));
}

/**
 * IAM refuses DeleteUser while anything is attached (DeleteConflict), so this removes
 * group memberships, policies, access keys and the login profile first, like the AWS console.
 */
export async function deleteUser(name: string): Promise<void> {
  if (name === EMULATOR_USER) {
    throw new ApiError(409, "IAM_PROTECTED", "The emulator user is the console's own identity and can't be deleted");
  }
  const { iam } = await getClients();
  const user = await getUser(name);
  await Promise.all([
    ...user.groups.map((GroupName) => iam.send(new RemoveUserFromGroupCommand({ GroupName, UserName: name }))),
    ...user.attached.map((p) => iam.send(new DetachUserPolicyCommand({ UserName: name, PolicyArn: p.arn }))),
    ...user.inline.map((p) => iam.send(new DeleteUserPolicyCommand({ UserName: name, PolicyName: p.name }))),
    ...user.accessKeys.map((k) => iam.send(new DeleteAccessKeyCommand({ UserName: name, AccessKeyId: k.id }))),
  ]);
  await iam.send(new DeleteLoginProfileCommand({ UserName: name })).catch(() => undefined);
  await iam.send(new DeleteUserCommand({ UserName: name }));
}

export async function attachUserPolicies(name: string, policyArns: string[]): Promise<void> {
  const { iam } = await getClients();
  for (const PolicyArn of policyArns) await iam.send(new AttachUserPolicyCommand({ UserName: name, PolicyArn }));
}

export async function detachUserPolicy(name: string, policyArn: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new DetachUserPolicyCommand({ UserName: name, PolicyArn: policyArn }));
}

export async function createAccessKey(name: string): Promise<TNewAccessKey> {
  if (name === EMULATOR_USER) {
    throw new ApiError(409, "IAM_PROTECTED", "The emulator user's keys are managed by the emulator itself");
  }
  const { iam } = await getClients();
  const { AccessKey } = await iam.send(new CreateAccessKeyCommand({ UserName: name }));
  if (!AccessKey?.AccessKeyId || !AccessKey.SecretAccessKey) throw new ApiError(502, "AWS_SERVER_ERROR", "No key returned");
  return { id: AccessKey.AccessKeyId, secret: AccessKey.SecretAccessKey, userName: name };
}

export async function updateAccessKey(name: string, keyId: string, status: "Active" | "Inactive"): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new UpdateAccessKeyCommand({ UserName: name, AccessKeyId: keyId, Status: status }));
}

export async function deleteAccessKey(name: string, keyId: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new DeleteAccessKeyCommand({ UserName: name, AccessKeyId: keyId }));
}
