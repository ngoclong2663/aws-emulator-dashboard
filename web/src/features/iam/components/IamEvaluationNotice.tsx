import { ConsoleAlert } from "@/components/console/ConsoleAlert";

/** What the emulator does with IAM policies (measured; see docs/aws-emulator/iam.md). */
export function IamEvaluationNotice() {
  return (
    <ConsoleAlert type="info" title="AWS Emulator evaluates IAM policies, but not exactly like AWS">
      Most requests signed with a user&apos;s own access key are checked against its policies, and bucket policies apply.{" "}
      <b>Some operations are never checked</b>: a user with no policies can still call <span className="font-mono">ssm:PutParameter</span>,{" "}
      <span className="font-mono">ssm:DeleteParameter</span> and <span className="font-mono">sqs:ListQueues</span>, among others. The default{" "}
      <span className="font-mono">emulator</span> user (this console) has full access, and inactive access keys still work. Confirm security
      rules on real AWS.
    </ConsoleAlert>
  );
}
