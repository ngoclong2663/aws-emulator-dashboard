"use client";

import { useState } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useLookupValue } from "../hooks/use-parameters";

const EXAMPLE = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64";

/** AWS's public parameters aren't listed, but can be read by name. */
export function PublicParameterPanel() {
  const [name, setName] = useState(EXAMPLE);
  const lookup = useLookupValue();
  return (
    <ConsoleContainer title="Public parameters" description="Read a value AWS publishes, such as the latest AMI ID.">
      <form
        className="flex flex-col items-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) lookup.mutate(name.trim());
        }}
      >
        <Field>
          <FieldLabel htmlFor="public-name">Name</FieldLabel>
          <Input id="public-name" value={name} autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} className="font-mono text-[13px]" />
          {lookup.isError ? <FieldError>{errorMessage(lookup.error, "Couldn't read the parameter")}</FieldError> : null}
        </Field>
        <ConsoleButton type="submit" disabled={lookup.isPending || !name.trim()}>
          {lookup.isPending ? "Reading…" : "Look up"}
        </ConsoleButton>
        {lookup.data ? <CopyText value={lookup.data.value} label="value" /> : null}
      </form>
    </ConsoleContainer>
  );
}
