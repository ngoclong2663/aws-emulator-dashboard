import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { useTopology, useVpcs } from "@/features/vpc/hooks/use-vpc";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { launchApi } from "../api/ec2-api";
import { launchSchema, type TLaunchBody, type TLaunchValues } from "../schemas/ec2-schemas";
import { useEc2Mutation, useImages, useInstanceTypes, useKeyPairs } from "./use-ec2";

const FIELDS = ["name", "imageId", "instanceType", "keyName", "subnetId", "groupIds", "volumeSize", "userData", "count"] as const;
type TField = (typeof FIELDS)[number];

/** Where an error belongs: the field it names, or the field its code is about. */
function fieldOf(err: unknown): TField | "root" {
  const named = errorField(err);
  if (FIELDS.includes(named as TField)) return named as TField;
  return err instanceof ApiClientError && err.code === "KEY_PAIR_NOT_FOUND" ? "keyName" : "root";
}

/** The launch form with everything it chooses from. Defaults fill in as the lists arrive. */
export function useLaunchForm(vpcId: string | null, onLaunched: (ids: string[]) => void) {
  const images = useImages();
  const types = useInstanceTypes();
  const keyPairs = useKeyPairs();
  const vpcs = useVpcs();
  const vpc = vpcId ?? (vpcs.data?.vpcs.find((v) => v.isDefault) ?? vpcs.data?.vpcs[0])?.id ?? "";
  const topology = useTopology(vpc, vpc !== "");
  const mutation = useEc2Mutation((body: TLaunchBody) => launchApi(body));
  const form = useForm<TLaunchValues, unknown, TLaunchBody>({
    resolver: zodResolver(launchSchema),
    defaultValues: { name: "", imageId: "", instanceType: "t3.micro", keyName: "", subnetId: "", groupIds: [], publicIp: "subnet", volumeSize: null, userData: "", count: 1 },
  });
  const values = useWatch({ control: form.control });

  // Derived rather than set in effects: an untouched field follows the latest list.
  const imageId = values.imageId || images.data?.latest || "";
  const image = images.data?.images.find((i) => i.id === imageId);
  const subnets = topology.data?.subnets ?? [];
  const subnetId = subnets.some((s) => s.id === values.subnetId) ? (values.subnetId ?? "") : (subnets[0]?.id ?? "");
  const groups = topology.data?.securityGroups ?? [];
  const groupIds = (values.groupIds ?? []).filter((id) => groups.some((g) => g.id === id));
  const usableTypes = (types.data?.types ?? []).filter((t) => !image || t.architectures.includes(image.architecture));

  const submit = async () => {
    form.setValue("imageId", imageId);
    form.setValue("subnetId", subnetId);
    form.setValue("groupIds", groupIds);
    await form.handleSubmit(async (body) => {
      try {
        onLaunched((await mutation.mutateAsync(body)).ids);
      } catch (err) {
        form.setError(fieldOf(err), { message: errorMessage(err, "The instance could not be launched") });
      }
    })();
  };

  return { form, values, submit, images, types, keyPairs, vpcs, vpc, topology, imageId, image, subnets, subnetId, groups, groupIds, usableTypes, errors: form.formState.errors, isSubmitting: form.formState.isSubmitting };
}
