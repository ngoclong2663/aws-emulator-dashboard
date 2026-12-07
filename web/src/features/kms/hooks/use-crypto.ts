import { useState } from "react";

import { errorMessage } from "@/lib/form-errors";

import { dataKeyApi, decryptApi, encryptApi } from "../api/kms-api";
import type { TDataKey, TDecrypted } from "../types";

type TPair = { key: string; value: string };

const contextOf = (pairs: TPair[]) => Object.fromEntries(pairs.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]));

/**
 * Encrypt, decrypt and make data keys with one key. The encryption context is shared by all three, so what was
 * encrypted decrypts with the same pairs, and changing one shows KMS refuse.
 */
export function useCrypto(keyId: string) {
  const [pairs, setPairs] = useState<TPair[]>([]);
  const [plaintext, setPlaintext] = useState("");
  const [ciphertext, setCiphertext] = useState("");
  const [decrypted, setDecrypted] = useState<TDecrypted | null>(null);
  const [dataKey, setDataKey] = useState<TDataKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"encrypt" | "decrypt" | "data-key" | null>(null);

  const run = async (what: "encrypt" | "decrypt" | "data-key", work: () => Promise<void>, fallback: string) => {
    setPending(what);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setPending(null);
    }
  };

  return {
    pairs,
    addPair: () => setPairs((all) => [...all, { key: "", value: "" }]),
    setPair: (i: number, next: TPair) => setPairs((all) => all.map((p, j) => (j === i ? next : p))),
    removePair: (i: number) => setPairs((all) => all.filter((_, j) => j !== i)),
    plaintext,
    setPlaintext,
    ciphertext,
    setCiphertext,
    decrypted,
    dataKey,
    error,
    pending,
    encrypt: () =>
      run(
        "encrypt",
        async () => {
          const out = await encryptApi({ keyId, plaintext, context: contextOf(pairs) });
          setCiphertext(out.ciphertext);
          setDecrypted(null);
        },
        "The text could not be encrypted",
      ),
    decrypt: () =>
      run(
        "decrypt",
        async () => {
          setDecrypted(null);
          setDecrypted(await decryptApi({ ciphertext, context: contextOf(pairs) }));
        },
        "The ciphertext could not be decrypted",
      ),
    makeDataKey: () => run("data-key", async () => setDataKey(await dataKeyApi({ keyId, spec: "AES_256", context: contextOf(pairs) })), "No data key could be made"),
  };
}
