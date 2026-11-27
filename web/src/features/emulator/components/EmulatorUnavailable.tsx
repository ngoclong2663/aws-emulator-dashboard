"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";

import { useEmulatorHealth } from "../hooks/use-emulator-health";

type EmulatorUnavailableProps = {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
};

/** Shown inside the block that failed when the emulator can't be reached. */
export function EmulatorUnavailable({ message, onRetry, isRetrying }: EmulatorUnavailableProps) {
  const { data } = useEmulatorHealth();
  const endpoint = data?.endpoint ?? "https://127.0.0.1:9297";

  return (
    <ConsoleAlert
      type="error"
      title={`Can't reach AWS Emulator at ${endpoint}`}
      action={
        <ConsoleButton onClick={onRetry} disabled={isRetrying}>
          {isRetrying ? "Retrying…" : "Retry"}
        </ConsoleButton>
      }
    >
      <p>{message}. Start it, then retry. Its data lives in memory, so a restarted emulator starts empty.</p>
      <pre className="mt-2 w-fit rounded-lg bg-background px-3 py-1.5 font-mono text-[13px]">cd infra/aws-emulator && ./run.sh</pre>
    </ConsoleAlert>
  );
}
