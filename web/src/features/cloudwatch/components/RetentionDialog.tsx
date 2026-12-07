"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { errorMessage } from "@/lib/form-errors";

import { useSetRetention } from "../hooks/use-cloudwatch";
import { retentionText } from "../lib/cloudwatch";
import { RETENTION_DAYS } from "../schemas/cloudwatch-schemas";

export function RetentionDialog({ group, days, onClose }: { group: string; days: number | null; onClose: () => void }) {
  const set = useSetRetention();
  const [value, setValue] = useState(days === null ? "" : String(days));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      title="Edit retention"
      description={group}
      submitLabel="Save"
      pending={set.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        set.mutate(
          { group, days: value ? Number(value) : null },
          {
            onSuccess: () => {
              toast.success(`Retention set to ${retentionText(value ? Number(value) : null).toLowerCase()}`);
              onClose();
            },
            onError: (err) => setProblem(errorMessage(err, "CloudWatch Logs refused the retention")),
          },
        );
      }}
    >
      <Field>
        <FieldLabel>Keep lines for</FieldLabel>
        <ConsoleSelect label="Keep lines for" value={value} onChange={setValue} options={[{ value: "", label: "Never expire" }, ...RETENTION_DAYS.map((d) => ({ value: String(d), label: retentionText(d) }))]} />
        <FieldDescription>Stored lines cost money each month on AWS; older lines are deleted. Never expire keeps them forever.</FieldDescription>
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="CloudWatch Logs refused the retention">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
