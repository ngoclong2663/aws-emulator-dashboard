"use client";

import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { createGroupApi, createRouteApi, createRouteTableApi, createSubnetApi, createVpcApi } from "../api/vpc-api";
import { nextFreeCidr, parseCidr, splitCidr } from "../cidr";
import { useVpcMutation, useZones } from "../hooks/use-vpc";
import {
  createGroupSchema,
  createRouteSchema,
  createRouteTableSchema,
  createSubnetSchema,
  createVpcSchema,
  type TCreateGroupBody,
  type TCreateRouteBody,
  type TCreateSubnetBody,
  type TCreateSubnetValues,
  type TCreateVpcBody,
  type TCreateVpcValues,
} from "../schemas/vpc-schemas";
import type { TRouteTable, TTopology } from "../types";
import { FormDialog } from "@/components/console/FormDialog";

const optional = <span className="font-normal text-counter">- optional</span>;

export function CreateVpcDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useVpcMutation(createVpcApi);
  const form = useForm<TCreateVpcValues, unknown, TCreateVpcBody>({
    resolver: zodResolver(createVpcSchema),
    defaultValues: { name: "", cidr: "10.0.0.0/16", template: "three-tier" },
  });
  const { errors, isSubmitting } = form.formState;
  const [cidr, template] = useWatch({ control: form.control, name: ["cidr", "template"] });
  const parsed = parseCidr(cidr);
  const blocks = template === "three-tier" && parsed && parsed.prefix >= 16 && parsed.prefix <= 24 ? splitCidr(cidr, 4, 6) : [];

  const submit = form.handleSubmit(async (values) => {
    try {
      const { id } = await create.mutateAsync(values);
      toast.success(`Created VPC ${values.name || id}`);
      onClose();
      router.push(`/vpc/${id}`);
    } catch (err) {
      form.setError("cidr", { message: errorMessage(err, "The VPC could not be created") });
    }
  });

  return (
    <FormDialog title="Create VPC" submitLabel="Create VPC" pending={isSubmitting} onSubmit={submit} onClose={onClose}>
      <Field>
        <FieldLabel htmlFor="vpc-name">Name {optional}</FieldLabel>
        <Input id="vpc-name" autoComplete="off" placeholder="my-app" {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.cidr)}>
        <FieldLabel htmlFor="vpc-cidr">IPv4 range</FieldLabel>
        <Input id="vpc-cidr" autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.cidr)} {...form.register("cidr")} />
        <FieldDescription>From /16 to /28.</FieldDescription>
        <FieldError errors={[errors.cidr]} />
      </Field>
      <RadioRow
        label="Template"
        value={template ?? "none"}
        onChange={(v) => {
          form.setValue("template", v);
          if (errors.cidr) void form.trigger("cidr");
        }}
        options={[
          { value: "three-tier", label: "3-tier", hint: "Public, private and isolated subnets" },
          { value: "none", label: "VPC only", hint: "Add subnets yourself" },
        ]}
      />
      {blocks.length ? (
        <div className="rounded-lg bg-raised px-3 py-2.5 text-xs leading-5 text-interactive">
          <p>Two zones, one internet gateway, one NAT gateway with an Elastic IP, and a route table per tier:</p>
          <ul className="num">
            <li>Public: {blocks.slice(0, 2).join(", ")}</li>
            <li>Private (through NAT): {blocks.slice(2, 4).join(", ")}</li>
            <li>Isolated: {blocks.slice(4, 6).join(", ")}</li>
          </ul>
        </div>
      ) : null}
    </FormDialog>
  );
}

const AUTO_ZONE = "auto";

export function CreateSubnetDialog({ topology, onClose }: { topology: TTopology; onClose: () => void }) {
  const { id, cidrs } = topology.vpc;
  const used = topology.subnets.map((s) => s.cidr);
  const zones = useZones();
  const create = useVpcMutation((body: TCreateSubnetBody) => createSubnetApi(id, body));
  const suggestion = nextFreeCidr(cidrs, used, 24) ?? nextFreeCidr(cidrs, used, 28) ?? "";
  const form = useForm<TCreateSubnetValues, unknown, TCreateSubnetBody>({
    resolver: zodResolver(createSubnetSchema),
    defaultValues: { name: "", cidr: suggestion, availabilityZone: "", autoAssignPublicIp: false },
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      const subnet = await create.mutateAsync(values);
      toast.success(`Created subnet ${values.name || subnet.id}`);
      onClose();
    } catch (err) {
      form.setError("cidr", { message: errorMessage(err, "The subnet could not be created") });
    }
  });
  return (
    <FormDialog title="Create subnet" submitLabel="Create subnet" pending={isSubmitting} onSubmit={submit} onClose={onClose}>
      <Field>
        <FieldLabel htmlFor="subnet-name">Name {optional}</FieldLabel>
        <Input id="subnet-name" autoComplete="off" {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.cidr)}>
        <FieldLabel htmlFor="subnet-cidr">IPv4 range</FieldLabel>
        <Input id="subnet-cidr" autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.cidr)} {...form.register("cidr")} />
        <FieldDescription>
          Inside {cidrs.join(", ")}. {suggestion ? `Next free: ${suggestion}.` : "No free range left."}
        </FieldDescription>
        <FieldError errors={[errors.cidr]} />
      </Field>
      <Field>
        <FieldLabel>Availability Zone</FieldLabel>
        <Controller
          control={form.control}
          name="availabilityZone"
          render={({ field }) => (
            <ConsoleSelect
              label="Availability Zone"
              value={field.value || AUTO_ZONE}
              onChange={(v) => field.onChange(v === AUTO_ZONE ? "" : v)}
              options={[{ value: AUTO_ZONE, label: "No preference" }, ...(zones.data?.zones ?? []).map((z) => ({ value: z.name, label: `${z.name} (${z.id})` }))]}
            />
          )}
        />
      </Field>
      <label className="flex w-fit items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" {...form.register("autoAssignPublicIp")} />
        Give new instances a public IP
      </label>
    </FormDialog>
  );
}

export function CreateRouteTableDialog({ vpcId, onClose }: { vpcId: string; onClose: () => void }) {
  const create = useVpcMutation((name: string) => createRouteTableApi(vpcId, name));
  const form = useForm({ resolver: zodResolver(createRouteTableSchema), defaultValues: { name: "" } });
  const submit = form.handleSubmit(async ({ name }) => {
    try {
      const table = await create.mutateAsync(name ?? "");
      toast.success(`Created route table ${name || table.id}`);
      onClose();
    } catch (err) {
      form.setError("name", { message: errorMessage(err, "The route table could not be created") });
    }
  });
  return (
    <FormDialog title="Create route table" submitLabel="Create route table" pending={form.formState.isSubmitting} onSubmit={submit} onClose={onClose}>
      <Field>
        <FieldLabel htmlFor="table-name">Name {optional}</FieldLabel>
        <Input id="table-name" autoComplete="off" {...form.register("name")} />
        <FieldError errors={[form.formState.errors.name]} />
      </Field>
    </FormDialog>
  );
}

export function AddRouteDialog({ table, topology, onClose }: { table: TRouteTable; topology: TTopology; onClose: () => void }) {
  const create = useVpcMutation((body: TCreateRouteBody) => createRouteApi(table.id, body));
  const targets = [
    ...topology.internetGateways.map((g) => ({ value: g.id, label: `Internet gateway ${g.name ?? g.id}` })),
    ...topology.natGateways.map((n) => ({ value: n.id, label: `NAT gateway ${n.name ?? n.id}` })),
  ];
  const form = useForm<TCreateRouteBody>({ resolver: zodResolver(createRouteSchema), defaultValues: { destination: "0.0.0.0/0", target: targets[0]?.value ?? "" } });
  const { errors, isSubmitting } = form.formState;
  const target = useWatch({ control: form.control, name: "target" });
  const submit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync(values);
      toast.success("Added the route");
      onClose();
    } catch (err) {
      form.setError("destination", { message: errorMessage(err, "The route could not be added") });
    }
  });
  return (
    <FormDialog title="Add route" description={`To route table ${table.name ?? table.id}.`} submitLabel="Add route" pending={isSubmitting} onSubmit={submit} onClose={onClose}>
      <Field data-invalid={Boolean(errors.destination)}>
        <FieldLabel htmlFor="route-destination">Destination</FieldLabel>
        <Input id="route-destination" autoComplete="off" spellCheck={false} {...form.register("destination")} />
        <FieldDescription>0.0.0.0/0 is everything outside the VPC.</FieldDescription>
        <FieldError errors={[errors.destination]} />
      </Field>
      <Field data-invalid={Boolean(errors.target)}>
        <FieldLabel>Target</FieldLabel>
        {targets.length ? (
          <ConsoleSelect label="Target" value={target} options={targets} onChange={(v) => form.setValue("target", v)} />
        ) : (
          <FieldDescription>This VPC has no internet or NAT gateway yet.</FieldDescription>
        )}
        <FieldError errors={[errors.target]} />
      </Field>
    </FormDialog>
  );
}

export function CreateGroupDialog({ vpcId, onClose }: { vpcId: string; onClose: () => void }) {
  const create = useVpcMutation((body: TCreateGroupBody) => createGroupApi(vpcId, body));
  const form = useForm<TCreateGroupBody>({ resolver: zodResolver(createGroupSchema), defaultValues: { name: "", description: "" } });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync(values);
      toast.success(`Created security group ${values.name}`);
      onClose();
    } catch (err) {
      form.setError("name", { message: errorMessage(err, "The security group could not be created") });
    }
  });
  return (
    <FormDialog
      title="Create security group"
      description="It starts with no inbound rules and allows all outbound traffic."
      submitLabel="Create security group"
      pending={isSubmitting}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="group-name">Name</FieldLabel>
        <Input id="group-name" autoComplete="off" {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      <Field data-invalid={Boolean(errors.description)}>
        <FieldLabel htmlFor="group-description">Description</FieldLabel>
        <Input id="group-description" autoComplete="off" {...form.register("description")} />
        <FieldDescription>Can&apos;t change later.</FieldDescription>
        <FieldError errors={[errors.description]} />
      </Field>
    </FormDialog>
  );
}
