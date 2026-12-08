"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { useAttachPolicies } from "@/features/iam/hooks/use-iam-mutations";
import { roleHref } from "@/features/stepfunctions/lib/stepfunctions";
import { errorMessage } from "@/lib/form-errors";

import { useJob, useStartBackup } from "../hooks/use-backup";
import { BACKUP_POLICY, JOBS_HREF, jobHref, policyArn } from "../lib/backup";
import type { TJob, TJobKind } from "../types";
import { BackupNotice, CheckList, JobState, linkClass, mono, none, ResourceName, ROOT, stamp, VaultLink } from "./parts";

const KIND_NOUNS: Record<TJobKind, string> = { backup: "Backup job", restore: "Restore job", copy: "Copy job" };

/** The role lacks the backup policy: attach it, then back up again. */
function PermissionFix({ job }: { job: TJob }) {
  const router = useRouter();
  const roleName = job.roleArn?.split("/").pop() ?? "";
  const attach = useAttachPolicies("roles", roleName);
  const again = useStartBackup();
  const [attached, setAttached] = useState(false);
  const retry = () =>
    job.vault &&
    job.resourceArn &&
    job.roleArn &&
    again.mutate(
      { vault: job.vault, resourceArn: job.resourceArn, roleArn: job.roleArn },
      { onSuccess: (r) => (toast.success("Backup job started"), router.push(jobHref(r.kind, r.id))), onError: (e) => toast.error(errorMessage(e, "AWS Backup refused the backup")) },
    );
  return (
    <ConsoleAlert
      type="warning"
      title={attached ? `${BACKUP_POLICY} is attached to ${roleName}` : `Role ${roleName} lacks ${BACKUP_POLICY}`}
      action={
        attached ? (
          <ConsoleButton variant="primary" disabled={again.isPending} onClick={retry}>
            Back up again
          </ConsoleButton>
        ) : (
          <ConsoleButton
            disabled={attach.isPending}
            onClick={() =>
              attach.mutate([policyArn(BACKUP_POLICY)], {
                onSuccess: () => (setAttached(true), toast.success(`${BACKUP_POLICY} attached to ${roleName}`)),
                onError: (e) => toast.error(errorMessage(e, "IAM refused to attach the policy")),
              })
            }
          >
            Attach the policy
          </ConsoleButton>
        )
      }
    >
      {attached ? "Start the same backup again: this time the role may create it." : "It's the AWS managed policy that lets AWS Backup back up DynamoDB, EBS, EFS, RDS and the other supported services."}
    </ConsoleAlert>
  );
}

function VerdictPanel({ job }: { job: TJob }) {
  const lacksPolicy = job.kind === "backup" && job.state === "FAILED" && job.checks.some((c) => c.step === "Permissions" && c.result === "fail");
  return (
    <ConsoleContainer title={job.state === "FAILED" ? "Why did it fail?" : "What happened?"} description="Read from the job, its role and its policies.">
      <div className="flex flex-col gap-3">
        <p aria-label="Verdict" className="max-w-[75ch] font-bold">
          {job.verdict}
        </p>
        <CheckList checks={job.checks} label="Checks for this job" />
        {lacksPolicy ? <PermissionFix job={job} /> : null}
      </div>
    </ConsoleContainer>
  );
}

export function JobScreen({ kind, id }: { kind: TJobKind; id: string }) {
  const query = useJob(kind, id);
  const j = query.data;
  const role = j?.roleArn?.split("/").pop() ?? "";
  return (
    <DetailPage root={ROOT} section="Jobs" sectionHref={JOBS_HREF} name={id.slice(0, 13) || KIND_NOUNS[kind]} noun="job" missingCode="JOB_NOT_FOUND" notice={<BackupNotice />} query={query}>
      {j ? (
        <>
          <VerdictPanel job={j} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: KIND_NOUNS[j.kind] },
                { label: "Status", value: <JobState state={j.state} /> },
                { label: "Resource", value: <ResourceName arn={j.resourceArn} name={j.resourceName} /> },
                { label: "Resource type", value: j.resourceType ?? none },
                { label: j.kind === "copy" ? "From vault" : "Vault", value: <VaultLink name={j.vault} /> },
                ...(j.kind === "copy" ? [{ label: "To vault", value: <VaultLink name={j.targetVault} /> }] : []),
                ...(j.kind === "restore" ? [{ label: "New resource", value: <ResourceName arn={j.createdResourceArn} /> }] : []),
                {
                  label: "IAM role",
                  value: role ? (
                    <Link href={roleHref(role)} className={linkClass}>
                      {role}
                    </Link>
                  ) : (
                    none
                  ),
                },
                { label: "Created", value: stamp(j.created) },
                { label: "Completed", value: stamp(j.completed) },
                { label: "Size", value: `${j.bytes.toLocaleString("en-US")} bytes` },
                { label: "Recovery point", value: j.recoveryPointArn ? mono(j.recoveryPointArn) : none },
                { label: "Message", value: j.message ?? none },
                { label: "Job ID", value: mono(j.id) },
              ]}
            />
          </ConsoleContainer>
        </>
      ) : null}
    </DetailPage>
  );
}
