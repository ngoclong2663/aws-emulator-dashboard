import "server-only";

import {
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  GetRandomPasswordCommand,
  GetSecretValueCommand,
  ListSecretsCommand,
  ListSecretVersionIdsCommand,
  PutSecretValueCommand,
  RestoreSecretCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateSecretCommand,
  type DescribeSecretCommandOutput,
  type SecretListEntry,
} from "@aws-sdk/client-secrets-manager";

import type { TCreateSecretBody, TDeleteSecretBody, TUpdateSecretBody } from "@/features/secrets/schemas/secrets-schemas";
import type { TSecretDetails, TSecretSummary, TSecretValue, TSecretVersion } from "@/features/secrets/types";
import { getClients } from "@/server/emulator/clients";

import { mapSecretErrors } from "./errors";

const iso = (date: Date | undefined) => date?.toISOString() ?? null;
const toAwsTags = (tags: { key: string; value: string }[]) => tags.map((t) => ({ Key: t.key, Value: t.value }));

function summarize(s: SecretListEntry | DescribeSecretCommandOutput): TSecretSummary {
  return {
    name: s.Name ?? "",
    arn: s.ARN ?? "",
    description: s.Description || null,
    createdAt: iso(s.CreatedDate),
    lastChangedAt: iso(s.LastChangedDate),
    lastAccessedAt: iso(s.LastAccessedDate),
    deletedAt: iso(s.DeletedDate),
    tags: (s.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

async function describe(id: string): Promise<DescribeSecretCommandOutput> {
  const { secrets } = await getClients();
  return mapSecretErrors(secrets.send(new DescribeSecretCommand({ SecretId: id })));
}

export async function listSecrets(includeDeleted: boolean): Promise<TSecretSummary[]> {
  const { secrets } = await getClients();
  const all: TSecretSummary[] = [];
  let token: string | undefined;
  do {
    const page = await mapSecretErrors(
      secrets.send(new ListSecretsCommand({ IncludePlannedDeletion: includeDeleted, MaxResults: 100, NextToken: token })),
    );
    all.push(...(page.SecretList ?? []).map(summarize));
    token = page.NextToken;
  } while (token);
  return all.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export async function createSecret(body: TCreateSecretBody): Promise<{ name: string; arn: string }> {
  const { secrets } = await getClients();
  const out = await mapSecretErrors(
    secrets.send(
      new CreateSecretCommand({
        Name: body.name,
        Description: body.description || undefined,
        SecretString: body.value,
        Tags: body.tags.length ? toAwsTags(body.tags) : undefined,
      }),
    ),
  );
  return { name: out.Name ?? body.name, arn: out.ARN ?? "" };
}

export async function getSecret(id: string): Promise<TSecretDetails> {
  const out = await describe(id);
  return { ...summarize(out), rotationEnabled: out.RotationEnabled ?? false };
}

export async function updateSecret(id: string, body: TUpdateSecretBody): Promise<void> {
  const { secrets } = await getClients();
  const current = await describe(id);
  if (body.description !== undefined) {
    await mapSecretErrors(secrets.send(new UpdateSecretCommand({ SecretId: id, Description: body.description })));
  }
  if (body.tags) {
    const keep = new Set(body.tags.map((t) => t.key));
    const removed = (current.Tags ?? []).map((t) => t.Key ?? "").filter((key) => !keep.has(key));
    if (removed.length) await mapSecretErrors(secrets.send(new UntagResourceCommand({ SecretId: id, TagKeys: removed })));
    if (body.tags.length) await mapSecretErrors(secrets.send(new TagResourceCommand({ SecretId: id, Tags: toAwsTags(body.tags) })));
  }
}

/** Force delete never reports a missing secret (an AWS rule), so the secret is looked up first. */
export async function deleteSecret(id: string, body: TDeleteSecretBody): Promise<{ deletionDate: string | null }> {
  const { secrets } = await getClients();
  await describe(id);
  const out = await mapSecretErrors(
    secrets.send(
      new DeleteSecretCommand({
        SecretId: id,
        ...(body.force ? { ForceDeleteWithoutRecovery: true } : { RecoveryWindowInDays: body.recoveryWindowDays }),
      }),
    ),
  );
  return { deletionDate: iso(out.DeletionDate) };
}

export async function restoreSecret(id: string): Promise<void> {
  const { secrets } = await getClients();
  await mapSecretErrors(secrets.send(new RestoreSecretCommand({ SecretId: id })));
}

export async function getSecretValue(id: string, stage: string): Promise<TSecretValue> {
  const { secrets } = await getClients();
  const out = await mapSecretErrors(secrets.send(new GetSecretValueCommand({ SecretId: id, VersionStage: stage })));
  return {
    versionId: out.VersionId ?? "",
    stages: [...(out.VersionStages ?? [])].sort(),
    createdAt: iso(out.CreatedDate),
    value: out.SecretString ?? null,
    binary: out.SecretBinary ? Buffer.from(out.SecretBinary).toString("base64") : null,
  };
}

/** The new version becomes AWSCURRENT; the one before becomes AWSPREVIOUS. */
export async function putSecretValue(id: string, value: string): Promise<{ versionId: string; stages: string[] }> {
  const { secrets } = await getClients();
  const out = await mapSecretErrors(secrets.send(new PutSecretValueCommand({ SecretId: id, SecretString: value })));
  return { versionId: out.VersionId ?? "", stages: [...(out.VersionStages ?? [])].sort() };
}

/** Newest first, including versions that no longer carry a stage. */
export async function listVersions(id: string): Promise<TSecretVersion[]> {
  const { secrets } = await getClients();
  const versions: TSecretVersion[] = [];
  let token: string | undefined;
  do {
    const page = await mapSecretErrors(
      secrets.send(new ListSecretVersionIdsCommand({ SecretId: id, IncludeDeprecated: true, MaxResults: 100, NextToken: token })),
    );
    for (const v of page.Versions ?? []) {
      versions.push({ id: v.VersionId ?? "", stages: [...(v.VersionStages ?? [])].sort(), createdAt: iso(v.CreatedDate) });
    }
    token = page.NextToken;
  } while (token);
  return versions.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function randomPassword(length: number, excludePunctuation: boolean): Promise<{ password: string }> {
  const { secrets } = await getClients();
  const out = await mapSecretErrors(
    secrets.send(new GetRandomPasswordCommand({ PasswordLength: length, ExcludePunctuation: excludePunctuation })),
  );
  return { password: out.RandomPassword ?? "" };
}
