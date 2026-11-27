import { ConsoleAlert } from "@/components/console/ConsoleAlert";

/** What the emulator does with IAM policies (measured; see docs/aws-emulator/iam.md). */
export function IamEvaluationNotice() {
  return (
    <ConsoleAlert type="info" title="AWS Emulator evaluates IAM policies, but not exactly like AWS">
      Requests signed with a user&apos;s own access key are checked against its policies, and bucket policies apply. The default{" "}
      <span className="font-mono">emulator</span> user (this console) has full access, and inactive access keys still work. Confirm security
      rules on real AWS.
    </ConsoleAlert>
  );
}
