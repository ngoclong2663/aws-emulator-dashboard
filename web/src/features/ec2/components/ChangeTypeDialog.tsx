"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FormDialog } from "@/features/vpc/components/FormDialog";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { changeTypeApi } from "../api/ec2-api";
import { useEc2Mutation, useInstanceTypes } from "../hooks/use-ec2";
import type { TInstanceDetails } from "../types";

export function ChangeTypeDialog({ instance, onClose }: { instance: TInstanceDetails; onClose: () => void }) {
  const [value, setValue] = useState(instance.type);
  const [error, setError] = useState<string | null>(null);
  const types = useInstanceTypes();
  const change = useEc2Mutation((type: string) => changeTypeApi(instance.id, type));
  const usable = (types.data?.types ?? []).filter((t) => t.architectures.includes(instance.architecture));
  const options = usable.map((t) => ({ value: t.name, label: `${t.name} (${pluralize(t.vcpus, "vCPU")}, ${t.memoryMib / 1024} GiB)` }));
  // A type outside the common families is still a valid current value.
  if (!usable.some((t) => t.name === instance.type)) options.unshift({ value: instance.type, label: instance.type });
  return (
    <FormDialog
      title="Change instance type"
      description={`Types that run ${instance.architecture}. Only a stopped instance can change.`}
      submitLabel="Change type"
      pending={change.isPending}
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        if (value === instance.type) return onClose();
        try {
          await change.mutateAsync(value);
          toast.success(`Changed to ${value}`);
          onClose();
        } catch (err) {
          setError(errorMessage(err, "The type could not be changed"));
        }
      }}
    >
      <Field>
        <FieldLabel>Instance type</FieldLabel>
        <ConsoleSelect label="New instance type" value={value} options={options} onChange={setValue} />
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </FormDialog>
  );
}
