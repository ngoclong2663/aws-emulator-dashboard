import "server-only";

import {
  AttachRolePolicyCommand,
  CreateRoleCommand,
  DeleteRoleCommand,
  DeleteRolePolicyCommand,
  DetachRolePolicyCommand,
  GetRoleCommand,
  GetRolePolicyCommand,
  ListAttachedRolePoliciesCommand,
  ListInstanceProfilesForRoleCommand,
  ListRolePoliciesCommand,
  ListRolesCommand,
  RemoveRoleFromInstanceProfileCommand,
  type Role,
} from "@aws-sdk/client-iam";

import { prettyPolicy, trustedEntities } from "@/features/iam/lib/policy-text";
import type { TRoleDetails, TRoleSummary } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./paginate";

function summarize(role: Role): TRoleSummary {
  const path = role.Path ?? "/";
  return {
    name: role.RoleName ?? "",
    arn: role.Arn ?? "",
    path,
    description: role.Description ?? null,
    createdAt: role.CreateDate?.toISOString() ?? null,
    trustedEntities: trustedEntities(role.AssumeRolePolicyDocument ?? ""),
    serviceLinked: path.startsWith("/aws-service-role/"),
  };
}

export async function listRoles(): Promise<TRoleSummary[]> {
  const { iam } = await getClients();
  const roles = await collect((Marker) => iam.send(new ListRolesCommand({ Marker })), (p) => p.Roles);
  return roles.map(summarize).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getRole(name: string): Promise<TRoleDetails> {
  const { iam } = await getClients();
  const { Role } = await iam.send(new GetRoleCommand({ RoleName: name }));
  if (!Role) throw new ApiError(404, "IAM_NOT_FOUND", `Role ${name} does not exist`);
  const [attached, inlineNames] = await Promise.all([
    collect((Marker) => iam.send(new ListAttachedRolePoliciesCommand({ RoleName: name, Marker })), (p) => p.AttachedPolicies),
    collect((Marker) => iam.send(new ListRolePoliciesCommand({ RoleName: name, Marker })), (p) => p.PolicyNames),
  ]);
  const inline = await Promise.all(
    inlineNames.map(async (policyName) => {
      const out = await iam.send(new GetRolePolicyCommand({ RoleName: name, PolicyName: policyName }));
      return { name: policyName, document: prettyPolicy(out.PolicyDocument ?? "") };
    }),
  );
  return {
    ...summarize(Role),
    trustPolicy: prettyPolicy(Role.AssumeRolePolicyDocument ?? ""),
    maxSessionDuration: Role.MaxSessionDuration ?? null,
    attached: attached.map((p) => ({ name: p.PolicyName ?? "", arn: p.PolicyArn ?? "" })),
    inline,
  };
}

export async function createRole(name: string, trustPolicy: string, description: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(
    new CreateRoleCommand({ RoleName: name, AssumeRolePolicyDocument: trustPolicy, Description: description || undefined }),
  );
}

/** Detaches policies, deletes inline policies and leaves instance profiles first (DeleteRole refuses otherwise). */
export async function deleteRole(name: string): Promise<void> {
  const { iam } = await getClients();
  const role = await getRole(name);
  if (role.serviceLinked) {
    throw new ApiError(409, "IAM_PROTECTED", "Service-linked roles are managed by their AWS service");
  }
  const profiles = await collect(
    (Marker) => iam.send(new ListInstanceProfilesForRoleCommand({ RoleName: name, Marker })),
    (p) => p.InstanceProfiles,
  ).catch(() => []);
  await Promise.all([
    ...role.attached.map((p) => iam.send(new DetachRolePolicyCommand({ RoleName: name, PolicyArn: p.arn }))),
    ...role.inline.map((p) => iam.send(new DeleteRolePolicyCommand({ RoleName: name, PolicyName: p.name }))),
    ...profiles.map((p) =>
      iam.send(new RemoveRoleFromInstanceProfileCommand({ RoleName: name, InstanceProfileName: p.InstanceProfileName })),
    ),
  ]);
  await iam.send(new DeleteRoleCommand({ RoleName: name }));
}

export async function attachRolePolicies(name: string, policyArns: string[]): Promise<void> {
  const { iam } = await getClients();
  for (const PolicyArn of policyArns) await iam.send(new AttachRolePolicyCommand({ RoleName: name, PolicyArn }));
}

export async function detachRolePolicy(name: string, policyArn: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new DetachRolePolicyCommand({ RoleName: name, PolicyArn: policyArn }));
}
