import { apiClient } from "@/lib/api-client";

import type { TCreateKeyPairBody, TLaunchBody, TLaunchFromTemplateBody } from "../schemas/ec2-schemas";
import type {
  TConsoleOutput,
  TImages,
  TInstance,
  TInstanceAction,
  TInstanceDetails,
  TInstanceType,
  TKeyPair,
  TLaunchTemplate,
  TLaunchTemplateDetails,
  TNewKeyPair,
  TStateChange,
} from "../types";

const instance = (id: string, suffix = "") => `/ec2/instances/${encodeURIComponent(id)}${suffix}`;
const template = (id: string, suffix = "") => `/ec2/launch-templates/${encodeURIComponent(id)}${suffix}`;

export const fetchInstances = () => apiClient.get<{ instances: TInstance[] }>("/ec2/instances");
export const fetchInstance = (id: string) => apiClient.get<TInstanceDetails>(instance(id));
export const fetchConsole = (id: string) => apiClient.get<TConsoleOutput>(instance(id, "/console"));
export const launchApi = (body: TLaunchBody) => apiClient.post<{ ids: string[] }>("/ec2/instances", body);
export const runActionApi = (action: TInstanceAction, ids: string[]) =>
  apiClient.post<{ changes: TStateChange[] }>("/ec2/instances/actions", { action, ids });
export const changeTypeApi = (id: string, instanceType: string) => apiClient.request<void>(instance(id, "/type"), "PATCH", { instanceType });

export const fetchImages = () => apiClient.get<TImages>("/ec2/images");
export const fetchInstanceTypes = () => apiClient.get<{ types: TInstanceType[] }>("/ec2/instance-types");

export const fetchKeyPairs = () => apiClient.get<{ keyPairs: TKeyPair[] }>("/ec2/key-pairs");
export const createKeyPairApi = (body: TCreateKeyPairBody) => apiClient.post<TNewKeyPair>("/ec2/key-pairs", body);
export const deleteKeyPairApi = (name: string) => apiClient.delete<void>("/ec2/key-pairs", { query: { name } });

export const fetchTemplates = () => apiClient.get<{ launchTemplates: TLaunchTemplate[] }>("/ec2/launch-templates");
export const fetchTemplate = (id: string) => apiClient.get<TLaunchTemplateDetails>(template(id));
export const launchTemplateApi = (id: string, body: TLaunchFromTemplateBody) => apiClient.post<{ ids: string[] }>(template(id, "/launch"), body);
