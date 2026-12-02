"use client";

import { toast } from "sonner";
import { CopyIcon } from "lucide-react";

/** A value with a copy icon, as in the AWS console (ARNs, key IDs). `iconOnly`: the value is shown elsewhere. */
export function CopyText({ value, label, mono = true, iconOnly = false }: { value: string; label: string; mono?: boolean; iconOnly?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-start gap-1.5">
      <button
        type="button"
        aria-label={`Copy ${label}`}
        className="mt-0.5 shrink-0 text-interactive hover:text-link"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          toast.success(`Copied ${label}`);
        }}
      >
        <CopyIcon className="size-4" />
      </button>
      {iconOnly ? null : <span className={mono ? "font-mono text-[13px] break-all" : "break-all"}>{value}</span>}
    </span>
  );
}
