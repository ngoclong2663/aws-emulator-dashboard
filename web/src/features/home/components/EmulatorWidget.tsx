"use client";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { useHydrated } from "@/hooks/use-hydrated";

/** In place of AWS Health: whether the emulator answers, and where. */
export function EmulatorWidget() {
  const health = useEmulatorHealth();
  const data = useHydrated() ? health.data : undefined;
  const rows: [string, string][] = [
    ["Endpoint", data?.endpoint ?? "-"],
    ["Region", data?.region ?? "-"],
    ["Account", data?.accountId ?? "-"],
    ["Data", "In memory, lost when it stops"],
  ];
  return (
    <ConsoleContainer title="Emulator">
      {!data ? (
        <StatusIndicator type={health.isError ? "error" : "pending"}>{health.isError ? "The console's API doesn't answer" : "Checking"}</StatusIndicator>
      ) : data.status === "connected" ? (
        <StatusIndicator type="success">Connected</StatusIndicator>
      ) : (
        <>
          <StatusIndicator type="error">{data.status === "auth_error" ? "Refused the keys" : "Not running"}</StatusIndicator>
          <p className="mt-1 text-muted-foreground">
            {data.status === "auth_error" ? (data.message ?? "Restart the API to read the new keys.") : <>Start it with <code className="font-mono text-[13px] text-foreground">make emulator</code>.</>}
          </p>
        </>
      )}
      <dl className="mt-3 flex flex-col">
        {rows.map(([label, value]) => (
          <div key={label} className="border-t border-rule py-2">
            <dt className="text-counter">{label}</dt>
            <dd className="num break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </ConsoleContainer>
  );
}
