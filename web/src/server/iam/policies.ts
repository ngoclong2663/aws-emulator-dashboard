import "server-only";

import {
  CreatePolicyCommand,
  DeletePolicyCommand,
  DeletePolicyVersionCommand,
  DetachGroupPolicyCommand,
  DetachRolePolicyCommand,
  DetachUserPolicyCommand,
  GetPolicyCommand,
  GetPolicyVersionCommand,
  ListEntitiesForPolicyCommand,
  ListPoliciesCommand,
  ListPolicyVersionsCommand,
  type Policy,
} from "@aws-sdk/client-iam";

import { prettyPolicy } from "@/features/iam/lib/policy-text";
import type { TPolicyDetails, TPolicyScope, TPolicySummary } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./paginate";

function summarize(policy: Policy): TPolicySummary {
  return {
    name: policy.PolicyName ?? "",
    arn: policy.Arn ?? "",
    description: policy.Description ?? null,
    attachmentCount: policy.AttachmentCount ?? 0,
    defaultVersionId: policy.DefaultVersionId ?? null,
    createdAt: policy.CreateDate?.toISOString() ?? null,
    updatedAt: policy.UpdateDate?.toISOString() ?? null,
    awsManaged: (policy.Arn ?? "").startsWith("arn:aws:iam::aws:"),
  };
}

export async function listPolicies(scope: TPolicyScope): Promise<TPolicySummary[]> {
  const { iam } = await getClients();
  const policies = await collect(
    (Marker) => iam.send(new ListPoliciesCommand({ Scope: scope === "aws" ? "AWS" : "Local", Marker, MaxItems: 1000 })),
    (p) => p.Policies,
  );
  return policies.map(summarize).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getPolicy(arn: string): Promise<TPolicyDetails> {
  const { iam } = await getClients();
  const { Policy } = await iam.send(new GetPolicyCommand({ PolicyArn: arn }));
  if (!Policy) throw new ApiError(404, "IAM_NOT_FOUND", "The policy does not exist");
  const [version, entities] = await Promise.all([
    iam.send(new GetPolicyVersionCommand({ PolicyArn: arn, VersionId: Policy.DefaultVersionId })),
    iam.send(new ListEntitiesForPolicyCommand({ PolicyArn: arn })),
  ]);
  return {
    ...summarize(Policy),
    document: prettyPolicy(version.PolicyVersion?.Document ?? ""),
    attachedUsers: (entities.PolicyUsers ?? []).map((u) => u.UserName ?? ""),
    attachedRoles: (entities.PolicyRoles ?? []).map((r) => r.RoleName ?? ""),
    attachedGroups: (entities.PolicyGroups ?? []).map((g) => g.GroupName ?? ""),
  };
}

export async function createPolicy(name: string, document: string, description: string): Promise<{ arn: string }> {
  const { iam } = await getClients();
  const out = await iam.send(new CreatePolicyCommand({ PolicyName: name, PolicyDocument: document, Description: description || undefined }));
  return { arn: out.Policy?.Arn ?? "" };
}

/** Detaches the policy everywhere and deletes its old versions first (DeletePolicy refuses otherwise). */
export async function deletePolicy(arn: string): Promise<void> {
  if (arn.startsWith("arn:aws:iam::aws:")) {
    throw new ApiError(409, "IAM_PROTECTED", "AWS managed policies can't be deleted");
  }
  const { iam } = await getClients();
  const policy = await getPolicy(arn);
  await Promise.all([
    ...policy.attachedUsers.map((UserName) => iam.send(new DetachUserPolicyCommand({ UserName, PolicyArn: arn }))),
    ...policy.attachedRoles.map((RoleName) => iam.send(new DetachRolePolicyCommand({ RoleName, PolicyArn: arn }))),
    ...policy.attachedGroups.map((GroupName) => iam.send(new DetachGroupPolicyCommand({ GroupName, PolicyArn: arn }))),
  ]);
  const versions = await collect((Marker) => iam.send(new ListPolicyVersionsCommand({ PolicyArn: arn, Marker })), (p) => p.Versions);
  await Promise.all(
    versions.filter((v) => !v.IsDefaultVersion && v.VersionId).map((v) => iam.send(new DeletePolicyVersionCommand({ PolicyArn: arn, VersionId: v.VersionId }))),
  );
  await iam.send(new DeletePolicyCommand({ PolicyArn: arn }));
}
