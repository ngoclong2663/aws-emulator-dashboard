"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller } from "react-hook-form";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateTableForm } from "../hooks/use-create-table-form";
import { KeyTypeSelect } from "./KeyTypeSelect";

export function CreateTableDialog({ variant = "primary" }: { variant?: "primary" | "normal" }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreateTableForm((name) => {
    setOpen(false);
    toast.success(`Creating table ${name}`);
    router.push(`/dynamodb/${encodeURIComponent(name)}`);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger render={<ConsoleButton variant={variant} />}>Create table</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Create table</DialogTitle>
            <DialogDescription>On-demand capacity. The table is ready about 3 seconds after you create it.</DialogDescription>
          </DialogHeader>

          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="table-name">Table name</FieldLabel>
            <Input id="table-name" autoComplete="off" spellCheck={false} placeholder="orders" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
            <FieldDescription>3–255 characters: letters, digits, underscores, hyphens and dots.</FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>

          <Field data-invalid={Boolean(errors.partitionKey?.name)}>
            <FieldLabel htmlFor="pk-name">Partition key</FieldLabel>
            <div className="flex gap-2">
              <Input id="pk-name" autoComplete="off" spellCheck={false} placeholder="customerId" aria-invalid={Boolean(errors.partitionKey?.name)} {...form.register("partitionKey.name")} />
              <Controller
                control={form.control}
                name="partitionKey.type"
                render={({ field }) => <KeyTypeSelect value={field.value} onChange={field.onChange} label="Partition key type" />}
              />
            </div>
            <FieldDescription>Items with the same partition key are stored together and read with Query.</FieldDescription>
            <FieldError errors={[errors.partitionKey?.name]} />
          </Field>

          <Field data-invalid={Boolean(errors.sortKey?.name)}>
            <FieldLabel htmlFor="sk-name">
              Sort key <span className="font-normal text-counter">- optional</span>
            </FieldLabel>
            <div className="flex gap-2">
              <Input id="sk-name" autoComplete="off" spellCheck={false} placeholder="orderId" aria-invalid={Boolean(errors.sortKey?.name)} {...form.register("sortKey.name")} />
              <Controller
                control={form.control}
                name="sortKey.type"
                render={({ field }) => <KeyTypeSelect value={field.value} onChange={field.onChange} label="Sort key type" />}
              />
            </div>
            <FieldDescription>Orders items within a partition and allows range conditions in queries.</FieldDescription>
            <FieldError errors={[errors.sortKey?.name]} />
          </Field>

          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => setOpen(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create table"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
