"use client";

import { XIcon } from "lucide-react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useCrypto } from "../hooks/use-crypto";

const mono = "h-24 resize-y rounded-lg border-control font-mono text-[13px] leading-5 break-all";

/** Text through the key and back, as an app would with Encrypt and Decrypt, and a data key for envelope encryption. */
export function CryptoPanel({ keyId, usable }: { keyId: string; usable: boolean }) {
  const c = useCrypto(keyId);
  return (
    <ConsoleContainer title="Encrypt and decrypt" description="Up to 4 KB goes through the key itself. For more, make a data key and encrypt with it yourself (envelope encryption).">
      <div className="flex flex-col gap-4">
        {!usable ? (
          <ConsoleAlert type="warning" title="This key can't be used now">
            Try anyway to see the error an app would get.
          </ConsoleAlert>
        ) : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-bold">Encryption context (optional)</legend>
          <p className="text-xs text-counter">Pairs bound to the ciphertext: decrypting needs exactly the same ones. They are logged, not secret.</p>
          {c.pairs.map((p, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <Input aria-label={`Context ${i + 1} key`} placeholder="app" autoComplete="off" spellCheck={false} value={p.key} onChange={(e) => c.setPair(i, { ...p, key: e.target.value })} />
              <Input aria-label={`Context ${i + 1} value`} placeholder="shop" autoComplete="off" spellCheck={false} value={p.value} onChange={(e) => c.setPair(i, { ...p, value: e.target.value })} />
              <ConsoleButton type="button" variant="icon" aria-label={`Remove context ${i + 1}`} onClick={() => c.removePair(i)}>
                <XIcon className="size-4" />
              </ConsoleButton>
            </div>
          ))}
          <div>
            <ConsoleButton type="button" onClick={c.addPair}>
              Add pair
            </ConsoleButton>
          </div>
        </fieldset>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="kms-plain">Plain text</FieldLabel>
            <Textarea id="kms-plain" spellCheck={false} className={mono} value={c.plaintext} onChange={(e) => c.setPlaintext(e.target.value)} />
            <div>
              <ConsoleButton variant="primary" disabled={c.pending !== null || !c.plaintext} onClick={c.encrypt}>
                {c.pending === "encrypt" ? "Encrypting…" : "Encrypt"}
              </ConsoleButton>
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="kms-cipher">Ciphertext (base64)</FieldLabel>
            <Textarea id="kms-cipher" spellCheck={false} className={mono} value={c.ciphertext} onChange={(e) => c.setCiphertext(e.target.value)} />
            <FieldDescription>It names its key: decrypting needs no key ID.</FieldDescription>
            <div className="flex flex-wrap items-center gap-2">
              <ConsoleButton disabled={c.pending !== null || !c.ciphertext.trim()} onClick={c.decrypt}>
                {c.pending === "decrypt" ? "Decrypting…" : "Decrypt"}
              </ConsoleButton>
              {c.ciphertext ? <CopyText value={c.ciphertext} label="ciphertext" iconOnly /> : null}
            </div>
          </Field>
        </div>
        {c.decrypted ? (
          <div aria-live="polite" className="flex flex-col gap-1">
            <p className="font-bold">Decrypted</p>
            <pre aria-label="Decrypted text" className="max-h-48 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
              {c.decrypted.text ?? `base64 ${c.decrypted.base64}`}
            </pre>
            <p className="text-xs break-all text-counter">By {c.decrypted.keyArn}</p>
          </div>
        ) : null}
        {c.error ? (
          <ConsoleAlert type="error" title="KMS refused">
            {c.error}
          </ConsoleAlert>
        ) : null}
        <div className="flex flex-col gap-2 border-t border-rule pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <ConsoleButton disabled={c.pending !== null} onClick={c.makeDataKey}>
              {c.pending === "data-key" ? "Making…" : "Generate data key"}
            </ConsoleButton>
            <span className="text-xs text-counter">An AES-256 key, in plain text to use now and encrypted to keep.</span>
          </div>
          {c.dataKey ? (
            <KeyValueGrid
              items={[
                { label: "Plain key (use, then forget)", value: <CopyText value={c.dataKey.plaintext} label="plain data key" /> },
                { label: "Encrypted key (keep next to the data)", value: <CopyText value={c.dataKey.ciphertext} label="encrypted data key" /> },
                { label: "Size", value: `${c.dataKey.bytes * 8} bits` },
              ]}
            />
          ) : null}
        </div>
      </div>
    </ConsoleContainer>
  );
}
