import { ConsoleAlert } from "@/components/console/ConsoleAlert";

export function ElbNotice() {
  return (
    <ConsoleAlert>
      AWS Emulator answers fixed responses and redirects, but never forwards a request: targets are never reachable, and forwarding returns 502 or 503.
    </ConsoleAlert>
  );
}
