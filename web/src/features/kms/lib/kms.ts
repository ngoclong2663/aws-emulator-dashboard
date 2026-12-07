import type { TStatus } from "@/features/sns/lib/sns";

export const keyHref = (id: string) => `/kms/key?id=${encodeURIComponent(id)}`;

/** "PendingDeletion" → "Pending deletion". */
export const stateText = (state: string) => state.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/ (\w)/g, (_, c: string) => ` ${c.toLowerCase()}`) || "-";

export const stateStatus = (state: string): TStatus => (state === "Enabled" ? "success" : state === "Disabled" ? "stopped" : state.startsWith("Pending") ? "warning" : "info");

/** What a key's usage lets it do, in words. */
export const usageText = (usage: string) =>
  ({ ENCRYPT_DECRYPT: "Encrypt and decrypt", SIGN_VERIFY: "Sign and verify", GENERATE_VERIFY_MAC: "Make and check MACs", KEY_AGREEMENT: "Agree on keys" })[usage] ?? usage;

/** A key's shortest name: its first alias, or its ID. */
export const keyName = (k: { aliases: string[]; id: string }) => k.aliases[0]?.replace(/^alias\//, "") ?? k.id;

/** Crypto here is for symmetric encryption keys only. */
export const canEncrypt = (k: { spec: string; usage: string; state: string }) => k.spec === "SYMMETRIC_DEFAULT" && k.usage === "ENCRYPT_DECRYPT";
