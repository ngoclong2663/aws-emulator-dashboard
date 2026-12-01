"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatCount } from "@/lib/format";

import { useEmulatorHealth } from "../hooks/use-emulator-health";

type ConnectPanelProps = {
  limits?: { maxObjectsPerBucket: number; maxRequestBytes: number; maxUploadBytes: number };
  /** Limit rows for a service other than S3; replaces the S3 rows. */
  rows?: [string, string][];
};

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return { copied, copy };
}

/** How to point code at this emulator. */
export function ConnectSnippet({ className }: { className?: string }) {
  const health = useEmulatorHealth();
  // The top bar hydrates first, so its answer can be here before this panel has matched the server's text.
  const data = useHydrated() ? health.data : undefined;
  const { copied, copy } = useCopy();
  const dir = data?.filesDir ?? "~/.aws/emulator/9297";
  const endpoint = data?.endpoint ?? "https://127.0.0.1:9297";
  const region = data?.region ?? "us-east-1";

  const snippet = [
    `export AWS_ENDPOINT_URL=${endpoint}`,
    `export AWS_SHARED_CREDENTIALS_FILE=${dir}/emulator_credentials`,
    `export AWS_CONFIG_FILE=${dir}/config`,
    `export AWS_CA_BUNDLE=${dir}/ca.pem`,
    `export NODE_EXTRA_CA_CERTS=${dir}/ca.pem`,
    `export AWS_REGION=${region}`,
    "unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE",
  ].join("\n");

  return (
    <ConsoleContainer
      title="Connect your code"
      className={className}
      description="For the shell of your app or tests. The keys change on every start."
      actions={
        <ConsoleButton onClick={() => copy(snippet)}>
          {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {copied ? "Copied" : "Copy"}
        </ConsoleButton>
      }
    >
      <pre className="overflow-x-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-xs leading-5">{snippet}</pre>
    </ConsoleContainer>
  );
}

/** Reference data beside a short list: how to point code at this emulator, and its limits. */
export function ConnectPanel({ limits, rows: customRows }: ConnectPanelProps) {
  const health = useEmulatorHealth();
  const data = useHydrated() ? health.data : undefined;

  const mib = (bytes: number) => `${formatCount(bytes / 1024 / 1024)} MiB`;
  const rows: [string, string][] = customRows ?? [
    ["Objects per bucket", limits ? formatCount(limits.maxObjectsPerBucket) : "1,000"],
    ["Request body", limits ? mib(limits.maxRequestBytes) : "16 MiB"],
    ["Upload in this console", limits ? mib(limits.maxUploadBytes) : "64 MiB"],
    ["Account", data?.accountId ?? "000000000000"],
    ["Data", "In memory, lost on stop"],
  ];

  return (
    <div className="flex flex-col gap-5">
      <ConnectSnippet />

      <ConsoleContainer title="Emulator limits">
        <dl className="flex flex-col">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5 border-b border-rule py-2 last:border-0">
              <dt className="text-counter">{label}</dt>
              <dd className="num">{value}</dd>
            </div>
          ))}
        </dl>
      </ConsoleContainer>
    </div>
  );
}
