import { useState } from "react";

import { useTopology, useVpcs } from "@/features/vpc/hooks/use-vpc";
import type { TSubnet } from "@/features/vpc/types";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { createLoadBalancerApi } from "../api/elb-api";
import { EMPTY_ACTION, formProblem, toBody, type TActionForm } from "../lib/action-form";
import { createLoadBalancerSchema } from "../schemas/elb-schemas";
import { useElbMutation, useTargetGroups } from "./use-elb";

type TValues = { name: string; type: "application" | "network"; scheme: "internet-facing" | "internal"; port: string; action: TActionForm };
const FIELDS = ["name", "subnetIds", "securityGroupIds", "port", "action"] as const;
type TErrors = Partial<Record<(typeof FIELDS)[number] | "root", string>>;

/** Where an error belongs: the field it names, or the field its code is about. */
function fieldOf(err: unknown): keyof TErrors {
  const named = errorField(err);
  if (FIELDS.some((f) => f === named)) return named as keyof TErrors;
  return err instanceof ApiClientError && err.code === "LOAD_BALANCER_ALREADY_EXISTS" ? "name" : "root";
}

function byZone(subnets: TSubnet[]) {
  const names = [...new Set(subnets.map((s) => s.availabilityZone))].sort();
  return names.map((name) => ({ name, subnets: subnets.filter((s) => s.availabilityZone === name) }));
}

/** The form and everything it chooses from. Choices that belong to another VPC drop out by themselves. */
export function useCreateLoadBalancer(onCreated: (arn: string, name: string) => void) {
  const [values, setValues] = useState<TValues>({ name: "", type: "application", scheme: "internal", port: "80", action: EMPTY_ACTION });
  const [pickedVpc, setVpc] = useState("");
  const [pickedSubnets, setSubnets] = useState<Record<string, string>>({});
  const [pickedGroups, setGroups] = useState<string[]>([]);
  const [errors, setErrors] = useState<TErrors>({});
  const vpcs = useVpcs();
  const vpcId = vpcs.data?.vpcs.some((v) => v.id === pickedVpc) ? pickedVpc : ((vpcs.data?.vpcs.find((v) => v.isDefault) ?? vpcs.data?.vpcs[0])?.id ?? "");
  const topology = useTopology(vpcId, vpcId !== "");
  const groups = useTargetGroups({ vpc: vpcId });
  const create = useElbMutation(createLoadBalancerApi);

  /** An error goes as soon as what it is about changes. */
  const clear = (...fields: (keyof TErrors)[]) => setErrors((current) => Object.fromEntries(Object.entries(current).filter(([f]) => !fields.some((x) => x === f))));
  const set = (patch: Partial<TValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    // A scheme or type that doesn't fit shows on the subnets, and a loop depends on the port.
    clear("root", ...FIELDS.filter((f) => f in patch), ...("scheme" in patch || "type" in patch ? (["subnetIds"] as const) : []), ...("port" in patch ? (["action"] as const) : []));
  };
  const zones = byZone(topology.data?.subnets ?? []);
  // Keyed by VPC too: zones have the same names everywhere.
  const subnetIn = (zone: string) => {
    const id = pickedSubnets[`${vpcId} ${zone}`] ?? "";
    return zones.find((z) => z.name === zone)?.subnets.some((s) => s.id === id) ? id : "";
  };
  const groupIds = pickedGroups.filter((id) => topology.data?.securityGroups.some((g) => g.id === id));

  const submit = async () => {
    const port = /^\d+$/.test(values.port.trim()) ? Number(values.port) : 0;
    const body = {
      ...values,
      port,
      subnetIds: zones.map((z) => subnetIn(z.name)).filter(Boolean),
      securityGroupIds: values.type === "application" ? groupIds : [],
      action: toBody(values.action),
    };
    const parsed = createLoadBalancerSchema.safeParse(body);
    const action = formProblem(values.action, port);
    if (!parsed.success || action) {
      const found: TErrors = action ? { action } : {};
      for (const issue of parsed.error?.issues ?? []) {
        const field = FIELDS.find((f) => f === issue.path[0]) ?? "root";
        found[field] ??= issue.message;
      }
      return setErrors(found);
    }
    setErrors({});
    try {
      const { arn } = await create.mutateAsync(parsed.data);
      onCreated(arn, parsed.data.name);
    } catch (err) {
      setErrors({ [fieldOf(err)]: errorMessage(err, "The load balancer could not be created") });
    }
  };

  return {
    values,
    set,
    /** A network load balancer only forwards, to one group, so a half-made action starts over. */
    setType: (type: TValues["type"]) => set({ type, action: EMPTY_ACTION, port: type === "network" ? "5432" : "80" }),
    vpcs,
    vpcId,
    setVpc: (id: string) => {
      setVpc(id);
      clear("subnetIds", "securityGroupIds");
      // Target groups belong to one VPC.
      set({ action: { ...values.action, groups: EMPTY_ACTION.groups } });
    },
    topology,
    zones,
    subnetIn,
    setSubnet: (zone: string, id: string) => {
      setSubnets((current) => ({ ...current, [`${vpcId} ${zone}`]: id }));
      clear("subnetIds");
    },
    groupIds,
    toggleGroup: (id: string) => {
      setGroups((current) => (current.includes(id) ? current.filter((g) => g !== id) : [...current, id]));
      clear("securityGroupIds");
    },
    groups,
    errors,
    submit,
    isPending: create.isPending,
  };
}
