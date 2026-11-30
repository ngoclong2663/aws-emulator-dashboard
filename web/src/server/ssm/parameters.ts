import "server-only";

import {
  DeleteParameterCommand,
  DeleteParametersCommand,
  DescribeParametersCommand,
  GetParameterCommand,
  GetParameterHistoryCommand,
  LabelParameterVersionCommand,
  ListTagsForResourceCommand,
  PutParameterCommand,
  type ParameterMetadata,
  type ParameterStringFilter,
} from "@aws-sdk/client-ssm";

import type { TCreateParameterBody, TLabelVersionBody, TUpdateParameterBody } from "@/features/ssm/schemas/ssm-schemas";
import type { TParameterDetails, TParameterSummary, TParameterValue, TParameterVersion } from "@/features/ssm/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

const iso = (date: Date | undefined) => date?.toISOString() ?? null;
const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function summarize(p: ParameterMetadata): TParameterSummary {
  return {
    name: p.Name ?? "",
    arn: p.ARN ?? "",
    type: p.Type ?? "String",
    tier: p.Tier ?? "Standard",
    version: p.Version ?? 0,
    description: p.Description || null,
    lastModifiedAt: iso(p.LastModifiedDate),
  };
}

async function describe(filters?: ParameterStringFilter[]): Promise<ParameterMetadata[]> {
  const { ssm } = await getClients();
  const all: ParameterMetadata[] = [];
  let token: string | undefined;
  do {
    const page = await ssm.send(new DescribeParametersCommand({ ParameterFilters: filters, MaxResults: 50, NextToken: token }));
    all.push(...(page.Parameters ?? []));
    token = page.NextToken;
  } while (token);
  return all;
}

async function describeOne(name: string): Promise<ParameterMetadata> {
  const [found] = await describe([{ Key: "Name", Option: "Equals", Values: [name] }]);
  if (!found) throw new ApiError(404, "PARAMETER_NOT_FOUND", "The parameter does not exist");
  return found;
}

/** Metadata only, never values. "/" lists every parameter, including those without a path. */
export async function listParameters(path: string, recursive: boolean): Promise<TParameterSummary[]> {
  const everything = path === "/" && recursive;
  const filters = everything ? undefined : [{ Key: "Path", Option: recursive ? "Recursive" : "OneLevel", Values: [path] }];
  return (await describe(filters)).map(summarize).sort(byName);
}

export async function createParameter(body: TCreateParameterBody): Promise<{ name: string; version: number }> {
  const { ssm } = await getClients();
  const out = await ssm.send(
    new PutParameterCommand({
      Name: body.name,
      Type: body.type,
      Tier: body.tier,
      Value: body.value,
      Description: body.description || undefined,
      Tags: body.tags.length ? body.tags.map((t) => ({ Key: t.key, Value: t.value })) : undefined,
    }),
  );
  return { name: body.name, version: out.Version ?? 0 };
}

export async function getParameter(name: string): Promise<TParameterDetails> {
  const { ssm } = await getClients();
  const metadata = await describeOne(name);
  const tags = await ssm.send(new ListTagsForResourceCommand({ ResourceType: "Parameter", ResourceId: name }));
  return {
    ...summarize(metadata),
    lastModifiedBy: metadata.LastModifiedUser ?? null,
    tags: (tags.TagList ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}

/** Every save is a new version. Overwrite would also create, so the parameter must exist first. */
export async function updateParameter(name: string, body: TUpdateParameterBody): Promise<{ name: string; version: number }> {
  const { ssm } = await getClients();
  const current = await describeOne(name);
  const out = await ssm.send(
    new PutParameterCommand({
      Name: name,
      Type: current.Type,
      Value: body.value,
      Description: body.description,
      Tier: body.tier ?? current.Tier,
      Overwrite: true,
    }),
  );
  return { name, version: out.Version ?? 0 };
}

export async function deleteParameter(name: string): Promise<void> {
  const { ssm } = await getClients();
  await ssm.send(new DeleteParameterCommand({ Name: name }));
}

/** DeleteParameters takes 10 names per call. */
export async function deleteParameters(names: string[]): Promise<{ deleted: number; notFound: string[] }> {
  const { ssm } = await getClients();
  let deleted = 0;
  const notFound: string[] = [];
  for (let i = 0; i < names.length; i += 10) {
    const out = await ssm.send(new DeleteParametersCommand({ Names: names.slice(i, i + 10) }));
    deleted += out.DeletedParameters?.length ?? 0;
    notFound.push(...(out.InvalidParameters ?? []));
  }
  return { deleted, notFound };
}

/** Also reads public parameters (`/aws/service/...`), which DescribeParameters doesn't list. */
export async function getParameterValue(name: string, selector: string, decrypt: boolean): Promise<TParameterValue> {
  const { ssm } = await getClients();
  const out = await ssm.send(new GetParameterCommand({ Name: selector ? `${name}:${selector}` : name, WithDecryption: decrypt }));
  const type = out.Parameter?.Type ?? "String";
  return {
    name: out.Parameter?.Name ?? name,
    type,
    version: out.Parameter?.Version ?? 0,
    value: out.Parameter?.Value ?? "",
    encrypted: type === "SecureString" && !decrypt,
  };
}

/** Newest first. SecureString values are left out: without decryption they are only ciphertext. */
export async function getHistory(name: string): Promise<TParameterVersion[]> {
  const { ssm } = await getClients();
  const versions: TParameterVersion[] = [];
  let token: string | undefined;
  do {
    const page = await ssm.send(new GetParameterHistoryCommand({ Name: name, MaxResults: 50, NextToken: token }));
    for (const p of page.Parameters ?? []) {
      versions.push({
        version: p.Version ?? 0,
        value: p.Type === "SecureString" ? null : (p.Value ?? ""),
        labels: p.Labels ?? [],
        tier: p.Tier ?? "Standard",
        lastModifiedAt: iso(p.LastModifiedDate),
        lastModifiedBy: p.LastModifiedUser ?? null,
      });
    }
    token = page.NextToken;
  } while (token);
  return versions.sort((a, b) => b.version - a.version);
}

/** A label points at one version: adding it to another version moves it. */
export async function labelVersion(name: string, body: TLabelVersionBody): Promise<{ invalidLabels: string[] }> {
  const { ssm } = await getClients();
  const out = await ssm.send(new LabelParameterVersionCommand({ Name: name, ParameterVersion: body.version, Labels: body.labels }));
  return { invalidLabels: out.InvalidLabels ?? [] };
}
