import { ConsoleAlert } from "@/components/console/ConsoleAlert";

export function ComputeNotice() {
  return <ConsoleAlert>AWS Emulator tracks instances but doesn&apos;t boot them: there&apos;s no SSH, and user data doesn&apos;t run.</ConsoleAlert>;
}
