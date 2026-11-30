import { ConsoleAlert } from "@/components/console/ConsoleAlert";

export function NetworkNotice() {
  return <ConsoleAlert>AWS Emulator records your network configuration but doesn&apos;t route or filter traffic. Test connectivity on real AWS.</ConsoleAlert>;
}
