import { RefreshCwIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { ConsoleButton } from "./ConsoleButton";

export function RefreshButton({ onClick, spinning }: { onClick: () => void; spinning: boolean }) {
  return (
    <ConsoleButton variant="icon" aria-label="Refresh" onClick={onClick} disabled={spinning} className="border-link text-link">
      <RefreshCwIcon className={cn(spinning && "animate-spin")} />
    </ConsoleButton>
  );
}
