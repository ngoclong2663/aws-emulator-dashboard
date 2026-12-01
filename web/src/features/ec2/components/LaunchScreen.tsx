"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { TextFilter } from "@/components/console/TextFilter";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { pluralize } from "@/lib/format";

import { useLaunchForm } from "../hooks/use-launch-form";
import type { TInstanceType } from "../types";
import { ComputeNotice } from "./ComputeNotice";
import { KeyPairDialog } from "./KeyPairDialog";

const NO_KEY = "__none__";
const gib = (mib: number) => `${mib / 1024} GiB`;
const typeLabel = (t: TInstanceType) => `${t.name} (${pluralize(t.vcpus, "vCPU")}, ${gib(t.memoryMib)})`;
/** A number field: empty means null, text means "not a number" for the schema to reject. */
const toNumber = (text: string) => (text.trim() === "" ? null : Number(text));

export function LaunchScreen() {
  const router = useRouter();
  const [vpcId, setVpcId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const l = useLaunchForm(vpcId, (ids) => {
    toast.success(ids.length === 1 ? `Launching ${ids[0]}` : `Launching ${pluralize(ids.length, "instance")}`);
    router.push(ids.length === 1 ? `/ec2/instances/${ids[0]}` : "/ec2/instances");
  });
  const { form, values, errors } = l;
  const needle = search.trim().toLowerCase();
  const found = (l.images.data?.images ?? []).filter((i) => !needle || `${i.name} ${i.id}`.toLowerCase().includes(needle));
  // The chosen image stays in the list even when the search hides it.
  const shown = l.image && !found.includes(l.image) ? [l.image, ...found] : found;
  const type = l.usableTypes.find((t) => t.name === values.instanceType);
  const subnet = l.subnets.find((s) => s.id === l.subnetId);
  const loadError = [l.images, l.types, l.keyPairs, l.vpcs, l.topology].find((q) => q.isError)?.error;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Instances", href: "/ec2/instances" }, { label: "Launch" }]} />
      <h1 className="text-2xl leading-8 font-bold">Launch an instance</h1>
      <ComputeNotice />
      {loadError ? (
        <ConsoleAlert type="error" title="Couldn't load the form">
          {loadError.message}
        </ConsoleAlert>
      ) : null}
      <form
        noValidate
        className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"
        onSubmit={(e) => {
          e.preventDefault();
          void l.submit();
        }}
      >
        <div className="flex min-w-0 flex-col gap-5">
          <ConsoleContainer title="Name">
            <Field>
              <FieldLabel htmlFor="launch-name" className="sr-only">
                Name
              </FieldLabel>
              <Input id="launch-name" autoComplete="off" placeholder="my-web-server" {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
          </ConsoleContainer>

          <ConsoleContainer title="Image" description="Amazon Linux 2023 unless you choose another.">
            <div className="flex flex-col gap-3">
              <TextFilter value={search} onChange={setSearch} placeholder="Find images by name or ID" countText={pluralize(found.length, "match", "matches")} />
              <ConsoleSelect
                label="Image"
                value={l.imageId}
                onChange={(v) => form.setValue("imageId", v)}
                options={shown.map((i) => ({ value: i.id, label: `${i.name}${i.id === l.images.data?.latest ? " (latest)" : ""}` }))}
              />
              <FieldDescription>
                {l.image ? `${l.image.id}, ${l.image.architecture}, ${l.image.rootVolumeSize} GiB. ${l.image.description ?? ""}` : "Choose an image."}
              </FieldDescription>
              <FieldError errors={[errors.imageId]} />
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Instance type" description={l.image ? `Types that run ${l.image.architecture} images.` : undefined}>
            <Field>
              <ConsoleSelect
                label="Instance type"
                value={type?.name ?? ""}
                onChange={(v) => {
                  form.setValue("instanceType", v);
                  form.clearErrors("instanceType");
                }}
                options={l.usableTypes.map((t) => ({ value: t.name, label: typeLabel(t) }))}
              />
              {!type && l.types.data ? <FieldDescription>{values.instanceType} can&apos;t run this image. Choose another type.</FieldDescription> : null}
              <FieldError errors={[errors.instanceType]} />
            </Field>
          </ConsoleContainer>

          <ConsoleContainer title="Key pair" actions={<ConsoleButton type="button" onClick={() => setCreatingKey(true)}>Create key pair</ConsoleButton>}>
            <Field>
              <ConsoleSelect
                label="Key pair"
                value={values.keyName || NO_KEY}
                onChange={(v) => form.setValue("keyName", v === NO_KEY ? "" : v)}
                options={[{ value: NO_KEY, label: "No key pair" }, ...(l.keyPairs.data?.keyPairs ?? []).map((k) => ({ value: k.name, label: `${k.name} (${k.type.toUpperCase()})` }))]}
              />
              <FieldError errors={[errors.keyName]} />
            </Field>
          </ConsoleContainer>

          <ConsoleContainer title="Network">
            <div className="flex flex-col gap-4">
              <Field>
                <FieldLabel>VPC</FieldLabel>
                <ConsoleSelect
                  label="VPC"
                  value={l.vpc}
                  onChange={setVpcId}
                  options={(l.vpcs.data?.vpcs ?? []).map((v) => ({ value: v.id, label: `${v.name ?? v.id} (${v.cidrs.join(", ")})${v.isDefault ? ", default" : ""}` }))}
                />
              </Field>
              <Field>
                <FieldLabel>Subnet</FieldLabel>
                {l.topology.data && l.subnets.length === 0 ? (
                  <FieldDescription>This VPC has no subnets yet. Create one on its page, or choose another VPC.</FieldDescription>
                ) : (
                  <ConsoleSelect
                    label="Subnet"
                    value={l.subnetId}
                    onChange={(v) => form.setValue("subnetId", v)}
                    options={l.subnets.map((s) => ({ value: s.id, label: `${s.name ?? s.id} (${s.cidr}, ${s.availabilityZone}, ${s.kind})` }))}
                  />
                )}
                <FieldError errors={[errors.subnetId]} />
              </Field>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Public IP</p>
                <RadioRow
                  label="Public IP"
                  value={values.publicIp ?? "subnet"}
                  onChange={(v) => form.setValue("publicIp", v)}
                  options={[
                    { value: "subnet", label: "Subnet setting", hint: subnet?.autoAssignPublicIp ? "Assigns one" : "Doesn't assign one" },
                    { value: "on", label: "Assign" },
                    { value: "off", label: "Don't assign" },
                  ]}
                />
              </div>
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 text-sm font-medium">Security groups</legend>
                {l.groups.map((g) => (
                  <label key={g.id} className="flex w-fit cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={l.groupIds.includes(g.id)}
                      onChange={(e) => form.setValue("groupIds", e.target.checked ? [...l.groupIds, g.id] : l.groupIds.filter((id) => id !== g.id))}
                    />
                    {g.name} <span className="font-mono text-xs text-counter">{g.id}</span>
                  </label>
                ))}
                <FieldDescription>None selected: the VPC&apos;s default group.</FieldDescription>
                <FieldError errors={[errors.groupIds as { message?: string } | undefined]} />
              </fieldset>
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Storage and user data">
            <div className="flex flex-col gap-4">
              <Field data-invalid={Boolean(errors.volumeSize)}>
                <FieldLabel htmlFor="launch-volume">Root volume (GiB)</FieldLabel>
                <Input id="launch-volume" type="number" placeholder={l.image ? `${l.image.rootVolumeSize}` : ""} {...form.register("volumeSize", { setValueAs: (v: string | number | null) => (typeof v === "string" ? toNumber(v) : v) })} />
                <FieldDescription>Empty keeps the image&apos;s size. It can&apos;t be smaller.</FieldDescription>
                <FieldError errors={[errors.volumeSize]} />
              </Field>
              <Field data-invalid={Boolean(errors.userData)}>
                <FieldLabel htmlFor="launch-user-data">
                  User data <span className="font-normal text-counter">- optional</span>
                </FieldLabel>
                <Textarea id="launch-user-data" rows={4} spellCheck={false} className="max-h-72 border-control font-mono text-[13px]" {...form.register("userData")} />
                <FieldDescription>Recorded, but never run.</FieldDescription>
                <FieldError errors={[errors.userData]} />
              </Field>
            </div>
          </ConsoleContainer>
        </div>

        <ConsoleContainer title="Summary" className="xl:sticky xl:top-[calc(var(--shell-top)+3.5rem)]">
          <div className="flex flex-col gap-4">
            <Field data-invalid={Boolean(errors.count)}>
              <FieldLabel htmlFor="launch-count">Number of instances</FieldLabel>
              <Input id="launch-count" type="number" min={1} max={20} {...form.register("count", { valueAsNumber: true })} />
              <FieldError errors={[errors.count]} />
            </Field>
            <dl className="flex flex-col gap-2">
              {[
                ["Image", l.image?.name ?? "-"],
                ["Type", type ? typeLabel(type) : "-"],
                ["Subnet", subnet ? `${subnet.name ?? subnet.id} (${subnet.kind})` : "-"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="font-bold text-interactive">{label}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
            </dl>
            {errors.root ? <FieldError>{errors.root.message}</FieldError> : null}
            <div className="flex gap-2">
              <ConsoleButton type="submit" variant="primary" disabled={l.isSubmitting || !type || !subnet}>
                {l.isSubmitting ? "Launching…" : "Launch instance"}
              </ConsoleButton>
              <ConsoleButton type="button" variant="link" onClick={() => router.push("/ec2/instances")}>
                Cancel
              </ConsoleButton>
            </div>
          </div>
        </ConsoleContainer>
      </form>
      {creatingKey ? <KeyPairDialog onClose={() => setCreatingKey(false)} onCreated={(name) => form.setValue("keyName", name)} /> : null}
    </PageContent>
  );
}
