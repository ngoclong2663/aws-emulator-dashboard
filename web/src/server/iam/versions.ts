import "server-only";

import { CreatePolicyVersionCommand, DeletePolicyVersionCommand, GetPolicyVersionCommand, ListPolicyVersionsCommand, SetDefaultPolicyVersionCommand } from "@aws-sdk/client-iam";

import { prettyPolicy } from "@/features/iam/lib/policy-text";
import type { TPolicyVersion } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./paginate";

function assertCustomer(arn: string) {
  if (arn.startsWith("arn:aws:iam::aws:")) throw new ApiError(409, "IAM_PROTECTED", "AWS managed policies can't be edited");
}

const number = (id: string) => Number(id.slice(1));

/** Newest first, with documents. A policy has at most 5 versions. */
export async function listVersions(arn: string): Promise<TPolicyVersion[]> {
  const { iam } = await getClients();
  const versions = await collect((Marker) => iam.send(new ListPolicyVersionsCommand({ PolicyArn: arn, Marker })), (p) => p.Versions);
  const full = await Promise.all(
    versions.map(async (v) => {
      const out = await iam.send(new GetPolicyVersionCommand({ PolicyArn: arn, VersionId: v.VersionId }));
      return { id: v.VersionId ?? "", isDefault: v.IsDefaultVersion ?? false, createdAt: v.CreateDate?.toISOString() ?? null, document: prettyPolicy(out.PolicyVersion?.Document ?? "") };
    }),
  );
  return full.sort((a, b) => number(b.id) - number(a.id));
}

/** Saving a policy is a new version, which becomes the default. */
export async function createVersion(arn: string, document: string): Promise<{ id: string }> {
  assertCustomer(arn);
  const { iam } = await getClients();
  const out = await iam.send(new CreatePolicyVersionCommand({ PolicyArn: arn, PolicyDocument: document, SetAsDefault: true }));
  return { id: out.PolicyVersion?.VersionId ?? "" };
}

export async function setDefaultVersion(arn: string, versionId: string): Promise<void> {
  assertCustomer(arn);
  const { iam } = await getClients();
  await iam.send(new SetDefaultPolicyVersionCommand({ PolicyArn: arn, VersionId: versionId }));
}

export async function deleteVersion(arn: string, versionId: string): Promise<void> {
  assertCustomer(arn);
  const { iam } = await getClients();
  await iam.send(new DeletePolicyVersionCommand({ PolicyArn: arn, VersionId: versionId }));
}
