"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";

import { useCreateLoadBalancer } from "../hooks/use-create-load-balancer";
import { loadBalancerHref } from "../lib/arn";
import { ActionFields } from "./ActionFields";
import { ElbNotice } from "./ElbNotice";

const NONE = "none";

export function CreateLoadBalancerScreen() {
  const router = useRouter();
  const f = useCreateLoadBalancer((arn, name) => {
    toast.success(`Created load balancer ${name}`);
    router.push(loadBalancerHref(arn));
  });
  const { values, errors, set } = f;
  const unavailable = f.vpcs.error instanceof ApiClientError && f.vpcs.error.status === 503;

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "EC2", href: "/ec2/instances" }, { label: "Load balancers", href: "/ec2/load-balancers" }, { label: "Create" }]} />
      <h1 className="text-2xl leading-8 font-bold">Create load balancer</h1>
      <ElbNotice />
      {unavailable ? (
        <EmulatorUnavailable message={f.vpcs.error?.message ?? ""} onRetry={() => f.vpcs.refetch()} isRetrying={f.vpcs.isFetching} />
      ) : (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void f.submit();
          }}
        >
          <ConsoleContainer title="Basics">
            <div className="flex max-w-2xl flex-col gap-5">
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="lb-name">Name</FieldLabel>
                <Input id="lb-name" autoComplete="off" spellCheck={false} value={values.name} onChange={(e) => set({ name: e.target.value })} />
                <FieldDescription>Letters, digits and hyphens.</FieldDescription>
                {errors.name ? <FieldError>{errors.name}</FieldError> : null}
              </Field>
              <RadioRow
                label="Type"
                value={values.type}
                onChange={f.setType}
                options={[
                  { value: "application", label: "Application", hint: "HTTP, with rules" },
                  { value: "network", label: "Network", hint: "TCP connections" },
                ]}
              />
              <RadioRow
                label="Scheme"
                value={values.scheme}
                onChange={(scheme) => set({ scheme })}
                options={[
                  { value: "internet-facing", label: "Internet-facing", hint: "Its VPC needs an internet gateway" },
                  { value: "internal", label: "Internal", hint: "Inside the VPC only" },
                ]}
              />
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Network">
            <div className="flex max-w-2xl flex-col gap-5">
              <Field>
                <FieldLabel>VPC</FieldLabel>
                {f.vpcs.data ? (
                  <ConsoleSelect label="VPC" value={f.vpcId} options={f.vpcs.data.vpcs.map((v) => ({ value: v.id, label: `${v.name ?? (v.isDefault ? "default" : v.id)} (${v.cidrs.join(", ")})` }))} onChange={f.setVpc} />
                ) : (
                  <Skeleton className="h-8 w-full" />
                )}
                {f.vpcs.isError ? <FieldError>{f.vpcs.error.message}</FieldError> : null}
              </Field>
              {values.scheme === "internet-facing" && f.topology.data && f.topology.data.internetGateways.length === 0 ? (
                <FieldError>This VPC has no internet gateway: choose Internal, or add a gateway first.</FieldError>
              ) : null}
              <Field>
                <FieldLabel>Subnets</FieldLabel>
                <FieldDescription>{values.type === "application" ? "One per zone, in at least two zones." : "One per zone."}</FieldDescription>
                {!f.topology.data ? (
                  <Skeleton className="h-16 w-full" />
                ) : f.zones.length === 0 ? (
                  <FieldDescription>This VPC has no subnets.</FieldDescription>
                ) : (
                  <div className="grid gap-x-4 gap-y-2 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center">
                    {f.zones.map((z) => (
                      <div key={z.name} className="contents">
                        <span>{z.name}</span>
                        <ConsoleSelect
                          label={`Subnet in ${z.name}`}
                          value={f.subnetIn(z.name) || NONE}
                          options={[{ value: NONE, label: "None" }, ...z.subnets.map((s) => ({ value: s.id, label: `${s.name ?? s.id} (${s.cidr}, ${s.kind})` }))]}
                          onChange={(id) => f.setSubnet(z.name, id === NONE ? "" : id)}
                        />
                      </div>
                    ))}
                  </div>
                )}
                {errors.subnetIds ? <FieldError>{errors.subnetIds}</FieldError> : null}
              </Field>
              {values.type === "application" ? (
                <Field>
                  <FieldLabel>
                    Security groups <span className="font-normal text-counter">- optional</span>
                  </FieldLabel>
                  <FieldDescription>None: the VPC&apos;s default group.</FieldDescription>
                  <div className="flex flex-col gap-1.5">
                    {(f.topology.data?.securityGroups ?? []).map((g) => (
                      <label key={g.id} className="flex w-fit items-center gap-2">
                        <input type="checkbox" className="size-4 accent-primary" checked={f.groupIds.includes(g.id)} onChange={() => f.toggleGroup(g.id)} />
                        <span>
                          {g.name} <span className="font-mono text-[13px] text-counter">{g.id}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {errors.securityGroupIds ? <FieldError>{errors.securityGroupIds}</FieldError> : null}
                </Field>
              ) : null}
            </div>
          </ConsoleContainer>

          <ConsoleContainer title="Listener" description="More can be added later.">
            <div className="flex max-w-2xl flex-col gap-5">
              <Field data-invalid={Boolean(errors.port)}>
                <FieldLabel htmlFor="lb-port">{values.type === "network" ? "TCP" : "HTTP"} port</FieldLabel>
                <Input id="lb-port" type="number" min={1} max={65535} className="max-w-40" value={values.port} onChange={(e) => set({ port: e.target.value })} />
                {errors.port ? <FieldError>{errors.port}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel>Default action</FieldLabel>
                <ActionFields value={values.action} onChange={(action) => set({ action })} groups={f.groups.data?.targetGroups ?? []} type={values.type} error={errors.action} />
              </Field>
            </div>
          </ConsoleContainer>

          {errors.root ? <FieldError>{errors.root}</FieldError> : null}
          <div className="flex justify-end gap-2">
            <ConsoleButton type="button" variant="link" onClick={() => router.push("/ec2/load-balancers")}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={f.isPending}>
              {f.isPending ? "Creating…" : "Create load balancer"}
            </ConsoleButton>
          </div>
        </form>
      )}
    </PageContent>
  );
}
