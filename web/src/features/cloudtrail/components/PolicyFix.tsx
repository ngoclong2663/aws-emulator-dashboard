"use client";

import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useBucketPolicy } from "../hooks/use-cloudtrail";

const NAMES = { cloudtrail: "CloudTrail", config: "Config" } as const;

type PolicyFixProps = {
  service: "cloudtrail" | "config";
  bucket: string;
  prefix: string;
  /** The statements the service needs, as JSON. */
  needed: string;
  title: string;
  /** After the policy is saved: retry what was refused. */
  onAdded?: () => void;
};

/** The statements a bucket's policy lacks, and a button that adds them (keeping the policy's other statements). */
export function PolicyFix({ service, bucket, prefix, needed, title, onAdded }: PolicyFixProps) {
  const add = useBucketPolicy();
  return (
    <ConsoleAlert type="warning" title={title}>
      <div className="flex flex-col gap-3">
        <p className="max-w-[75ch]">
          {NAMES[service]} writes to <span className="font-mono text-[13px]">{bucket}</span> as {service}.amazonaws.com, so the bucket&apos;s policy must let that service read the bucket&apos;s ACL and write under its folder. These are the statements it needs:
        </p>
        <JsonBlock text={needed} label={`Statements ${NAMES[service]} needs`} />
        <div>
          <ConsoleButton
            variant="primary"
            disabled={add.isPending}
            onClick={() =>
              add.mutate(
                { bucket, service, prefix },
                {
                  onSuccess: (r) => {
                    toast.success(r.added ? `Added ${NAMES[service]}'s statements to the policy of ${bucket}` : `The policy of ${bucket} already allows ${NAMES[service]}`);
                    onAdded?.();
                  },
                  onError: (e) => toast.error(errorMessage(e, "S3 refused the bucket policy")),
                },
              )
            }
          >
            {add.isPending ? "Adding…" : `Add the policy ${NAMES[service]} needs`}
          </ConsoleButton>
        </div>
      </div>
    </ConsoleAlert>
  );
}
