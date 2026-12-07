import "server-only";

import {
  type AliasListEntry,
  CancelKeyDeletionCommand,
  DecryptCommand,
  DescribeKeyCommand,
  DisableKeyCommand,
  DisableKeyRotationCommand,
  EnableKeyCommand,
  EnableKeyRotationCommand,
  EncryptCommand,
  GenerateDataKeyCommand,
  GetKeyPolicyCommand,
  GetKeyRotationStatusCommand,
  type KeyMetadata,
  ListAliasesCommand,
  ListGrantsCommand,
  ListKeyRotationsCommand,
  ListKeysCommand,
  ListResourceTagsCommand,
  RotateKeyOnDemandCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";

import type { TDataKeyBody, TDecryptBody, TDeletionBody, TEncryptBody, TKeyState, TRotationBody } from "@/features/kms/schemas/kms-schemas";
import type { TDataKey, TDecrypted, TEncrypted, TGrant, TKey, TKeyDetails, TRotation, TTag } from "@/features/kms/types";
import { getClients } from "@/server/emulator/clients";
import { order, pages } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();
const iso = (d: Date | undefined) => (d ? d.toISOString() : null);
const b64 = (data: Uint8Array | undefined) => Buffer.from(data ?? new Uint8Array()).toString("base64");

/** KMS's errors, in the console's words. */
export async function kms<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const code = codeOf(err);
    const message = messageOf(err);
    switch (code) {
      case "NotFoundException":
        throw new ApiError(404, "KEY_NOT_FOUND", "The key or alias does not exist");
      case "DisabledException":
        throw new ApiError(400, "KEY_DISABLED", `The key is disabled: ${message}`);
      case "KMSInvalidStateException":
        if (/pending deletion/i.test(message)) throw new ApiError(400, "KEY_PENDING_DELETION", `The key is pending deletion: cancel the deletion to use it. (${message})`);
        throw new ApiError(409, "KEY_INVALID_STATE", message || "The key's state doesn't allow this");
      case "InvalidCiphertextException":
      case "IncorrectKeyException":
        throw new ApiError(400, "INVALID_CIPHERTEXT", "KMS can't decrypt this: it wasn't made by a key here, it was changed, or the encryption context isn't exactly the one used to encrypt");
      case "InvalidKeyUsageException":
      case "UnsupportedOperationException":
      case "ValidationException":
      case "InvalidArnException":
        throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "KMS refused the request");
      default:
        throw err;
    }
  }
}

const allAliases = async (): Promise<AliasListEntry[]> => {
  const { kms: client } = await getClients();
  return pages(async (Marker) => {
    const out = await client.send(new ListAliasesCommand({ Marker }));
    return { items: out.Aliases, next: out.Truncated ? out.NextMarker : undefined };
  });
};

/** Rotation applies to symmetric encryption keys that are enabled or disabled; null elsewhere, or when it can't be read. */
async function rotationOf(m: KeyMetadata | undefined) {
  if (!m || m.KeySpec !== "SYMMETRIC_DEFAULT" || (m.KeyState !== "Enabled" && m.KeyState !== "Disabled") || m.Origin !== "AWS_KMS") return null;
  const { kms: client } = await getClients();
  try {
    return await client.send(new GetKeyRotationStatusCommand({ KeyId: m.KeyId }));
  } catch {
    return null;
  }
}

function keyOf(m: KeyMetadata | undefined, aliases: string[], rotation: boolean | null): TKey {
  return {
    id: m?.KeyId ?? "",
    arn: m?.Arn ?? "",
    aliases: [...aliases].sort(order),
    description: m?.Description ?? "",
    state: m?.KeyState ?? "",
    manager: m?.KeyManager === "AWS" ? "AWS" : "CUSTOMER",
    spec: m?.KeySpec ?? "",
    usage: m?.KeyUsage ?? "",
    origin: m?.Origin ?? "",
    multiRegion: m?.MultiRegion ?? false,
    createdAt: iso(m?.CreationDate),
    deletionDate: iso(m?.DeletionDate),
    rotation,
  };
}

export async function listKeys(): Promise<{ keys: TKey[] }> {
  const { kms: client } = await getClients();
  const [ids, aliases] = await Promise.all([
    pages(async (Marker) => {
      const out = await client.send(new ListKeysCommand({ Marker }));
      return { items: out.Keys?.map((k) => k.KeyId ?? ""), next: out.Truncated ? out.NextMarker : undefined };
    }),
    allAliases(),
  ]);
  const keys = await Promise.all(
    ids.filter(Boolean).map(async (id) => {
      const m = (await client.send(new DescribeKeyCommand({ KeyId: id }))).KeyMetadata;
      const rotation = await rotationOf(m);
      return keyOf(
        m,
        aliases.filter((a) => a.TargetKeyId === id).map((a) => a.AliasName ?? ""),
        rotation ? (rotation.KeyRotationEnabled ?? false) : null,
      );
    }),
  );
  return { keys: keys.sort((x, y) => order(x.aliases[0] ?? "~", y.aliases[0] ?? "~") || order(x.id, y.id)) };
}

/** The key's metadata, from an ID, ARN or alias. */
export async function describe(id: string): Promise<KeyMetadata> {
  const { kms: client } = await getClients();
  const m = (await client.send(new DescribeKeyCommand({ KeyId: id }))).KeyMetadata;
  if (!m?.KeyId) throw new ApiError(404, "KEY_NOT_FOUND", "The key or alias does not exist");
  return m;
}

export function getKey(id: string): Promise<TKeyDetails> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const m = await describe(id);
    const KeyId = m.KeyId;
    const [aliases, policy, rotation, rotations, grants, tags] = await Promise.all([
      pages(async (Marker) => {
        const out = await client.send(new ListAliasesCommand({ KeyId, Marker }));
        return { items: out.Aliases, next: out.Truncated ? out.NextMarker : undefined };
      }),
      client.send(new GetKeyPolicyCommand({ KeyId, PolicyName: "default" })).then(
        (o) => o.Policy ?? null,
        () => null,
      ),
      rotationOf(m),
      pages(async (Marker) => {
        const out = await client.send(new ListKeyRotationsCommand({ KeyId, Marker }));
        return { items: out.Rotations, next: out.Truncated ? out.NextMarker : undefined };
      }).catch(() => []),
      pages(async (Marker) => {
        const out = await client.send(new ListGrantsCommand({ KeyId, Marker }));
        return { items: out.Grants, next: out.Truncated ? out.NextMarker : undefined };
      }).catch(() => []),
      pages(async (Marker) => {
        const out = await client.send(new ListResourceTagsCommand({ KeyId, Marker }));
        return { items: out.Tags, next: out.Truncated ? out.NextMarker : undefined };
      }).catch(() => []),
    ]);
    return {
      ...keyOf(
        m,
        aliases.map((a) => a.AliasName ?? ""),
        rotation ? (rotation.KeyRotationEnabled ?? false) : null,
      ),
      policy,
      rotationPeriodDays: rotation?.KeyRotationEnabled ? (rotation.RotationPeriodInDays ?? null) : null,
      nextRotation: rotation?.KeyRotationEnabled ? iso(rotation.NextRotationDate) : null,
      rotations: rotations.map((r): TRotation => ({ materialId: r.KeyMaterialId ?? "", date: iso(r.RotationDate), type: r.RotationType ?? "", state: r.KeyMaterialState ?? "" })).sort((a, b) => order(a.date ?? "", b.date ?? "") || order(a.materialId, b.materialId)),
      grants: grants.map((g): TGrant => ({ id: g.GrantId ?? "", name: g.Name ?? "", grantee: g.GranteePrincipal ?? "", operations: [...(g.Operations ?? [])].sort(order) })).sort((a, b) => order(a.id, b.id)),
      tags: tags.map((t): TTag => ({ key: t.TagKey ?? "", value: t.TagValue ?? "" })).sort((a, b) => order(a.key, b.key)),
      encryptionAlgorithms: m.EncryptionAlgorithms ?? [],
      signingAlgorithms: m.SigningAlgorithms ?? [],
    };
  });
}

const contextOf = (c: Record<string, string>) => (Object.keys(c).length ? c : undefined);
const decoder = new TextDecoder("utf-8", { fatal: true });

export function encrypt(body: TEncryptBody): Promise<TEncrypted> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const out = await client.send(new EncryptCommand({ KeyId: body.keyId, Plaintext: new TextEncoder().encode(body.plaintext), EncryptionContext: contextOf(body.context) }));
    return { ciphertext: b64(out.CiphertextBlob), keyArn: out.KeyId ?? "" };
  });
}

/** A symmetric ciphertext names its key: none is asked for. */
export function decrypt(body: TDecryptBody): Promise<TDecrypted> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const out = await client.send(new DecryptCommand({ CiphertextBlob: Buffer.from(body.ciphertext, "base64"), EncryptionContext: contextOf(body.context) }));
    const plain = out.Plaintext ?? new Uint8Array();
    let text: string | null;
    try {
      text = decoder.decode(plain);
    } catch {
      text = null;
    }
    return { text, base64: b64(plain), keyArn: out.KeyId ?? "" };
  });
}

export function dataKey(body: TDataKeyBody): Promise<TDataKey> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const out = await client.send(new GenerateDataKeyCommand({ KeyId: body.keyId, KeySpec: body.spec, EncryptionContext: contextOf(body.context) }));
    return { plaintext: b64(out.Plaintext), ciphertext: b64(out.CiphertextBlob), keyArn: out.KeyId ?? "", bytes: out.Plaintext?.length ?? 0 };
  });
}

/** Only customer managed keys change here: AWS manages its own. KMS wants the key ID, not an alias. */
async function customer(id: string): Promise<string> {
  const m = await describe(id);
  if (m.KeyManager === "AWS") throw new ApiError(400, "AWS_MANAGED_KEY", "AWS manages this key: it can't be disabled, rotated on demand or deleted");
  return m.KeyId ?? id;
}

export function setKeyState(body: TKeyState): Promise<{ id: string }> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const KeyId = await customer(body.id);
    await client.send(body.enabled ? new EnableKeyCommand({ KeyId }) : new DisableKeyCommand({ KeyId }));
    return { id: KeyId };
  });
}

export function setRotation(body: TRotationBody): Promise<{ id: string }> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const KeyId = await customer(body.id);
    await client.send(body.enabled ? new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays: body.periodDays }) : new DisableKeyRotationCommand({ KeyId }));
    return { id: KeyId };
  });
}

/** The new key material is listed a moment later: the emulator rotates in the background (measured). */
export function rotateNow(id: string): Promise<{ id: string }> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const KeyId = await customer(id);
    await client.send(new RotateKeyOnDemandCommand({ KeyId }));
    return { id: KeyId };
  });
}

export function scheduleDeletion(body: TDeletionBody): Promise<{ id: string; deletionDate: string | null }> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const KeyId = await customer(body.id);
    const out = await client.send(new ScheduleKeyDeletionCommand({ KeyId, PendingWindowInDays: body.days }));
    return { id: KeyId, deletionDate: iso(out.DeletionDate) };
  });
}

/** A key whose deletion is cancelled comes back disabled, on AWS and in the emulator (measured). */
export function cancelDeletion(id: string): Promise<{ id: string }> {
  return kms(async () => {
    const { kms: client } = await getClients();
    const KeyId = await customer(id);
    await client.send(new CancelKeyDeletionCommand({ KeyId }));
    return { id: KeyId };
  });
}
