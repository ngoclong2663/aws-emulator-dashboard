export type TKeyManager = "CUSTOMER" | "AWS";

export type TKey = {
  id: string;
  arn: string;
  aliases: string[];
  description: string;
  /** Enabled, Disabled, PendingDeletion, PendingImport… */
  state: string;
  manager: TKeyManager;
  /** SYMMETRIC_DEFAULT, RSA_2048, ECC_NIST_P256, HMAC_256… */
  spec: string;
  /** ENCRYPT_DECRYPT, SIGN_VERIFY, GENERATE_VERIFY_MAC, KEY_AGREEMENT. */
  usage: string;
  origin: string;
  multiRegion: boolean;
  createdAt: string | null;
  deletionDate: string | null;
  /** Null where rotation doesn't apply or can't be read: asymmetric and HMAC keys, a key pending deletion. */
  rotation: boolean | null;
};

/** `type`: AUTOMATIC or ON_DEMAND. `state`: CURRENT or NON_CURRENT. */
export type TRotation = { materialId: string; date: string | null; type: string; state: string };
export type TGrant = { id: string; name: string; grantee: string; operations: string[] };
export type TTag = { key: string; value: string };

export type TKeyDetails = TKey & {
  policy: string | null;
  rotationPeriodDays: number | null;
  nextRotation: string | null;
  rotations: TRotation[];
  grants: TGrant[];
  tags: TTag[];
  encryptionAlgorithms: string[];
  signingAlgorithms: string[];
};

/** A resource that reports this key. `href`: its page in the console, when there is one. */
export type TKeyUser = { service: string; type: string; name: string; href: string | null };

/** `unreadable`: services whose resources couldn't be read; the list may miss some there. */
export type TKeyUsers = { users: TKeyUser[]; unreadable: string[] };

export type TEncrypted = { ciphertext: string; keyArn: string };
/** `text`: the plain text as UTF-8, or null when it isn't. */
export type TDecrypted = { text: string | null; base64: string; keyArn: string };
export type TDataKey = { plaintext: string; ciphertext: string; keyArn: string; bytes: number };
