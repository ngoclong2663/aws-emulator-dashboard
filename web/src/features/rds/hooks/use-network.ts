import { useState } from "react";

import { useTopology, useVpcs } from "@/features/vpc/hooks/use-vpc";

import { useSubnetGroups } from "./use-rds";

/** The default VPC: no subnet group is sent. */
export const DEFAULT = "-";

/** Where a new database goes. `initial`: the source's subnet group. Security groups of another VPC drop out by themselves. */
export function useNetwork(initial = "") {
  const [picked, setPicked] = useState(initial);
  const [pickedGroups, setPickedGroups] = useState<string[]>([]);
  const subnetGroups = useSubnetGroups();
  const vpcs = useVpcs();
  const defaultVpc = vpcs.data?.vpcs.find((v) => v.isDefault)?.id ?? null;
  // The default VPC's own group is "Default VPC" here.
  const groups = (subnetGroups.data?.subnetGroups ?? []).filter((g) => g.name !== "default");
  const options = [
    ...(defaultVpc ? [{ value: DEFAULT, label: "Default VPC" }] : []),
    ...groups.map((g) => ({ value: g.name, label: `${g.name} (${vpcs.data?.vpcs.find((v) => v.id === g.vpcId)?.name ?? g.vpcId ?? "no VPC"})` })),
  ];
  const value = options.some((o) => o.value === picked) ? picked : (options[0]?.value ?? "");
  const vpcId = value === DEFAULT ? defaultVpc : (groups.find((g) => g.name === value)?.vpcId ?? null);
  const topology = useTopology(vpcId ?? "", vpcId !== null);
  const securityGroups = topology.data?.securityGroups ?? [];
  const groupIds = pickedGroups.filter((id) => securityGroups.some((g) => g.id === id));
  return {
    isReady: subnetGroups.isSuccess && vpcs.isSuccess,
    error: subnetGroups.error ?? vpcs.error,
    options,
    value,
    pick: setPicked,
    securityGroups,
    groupIds,
    toggleGroup: (id: string) => setPickedGroups((current) => (current.includes(id) ? current.filter((g) => g !== id) : [...current, id])),
    body: { subnetGroup: value === DEFAULT ? "" : value, securityGroupIds: groupIds },
  };
}
export type TNetworkForm = ReturnType<typeof useNetwork>;
