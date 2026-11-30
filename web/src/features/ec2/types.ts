/** Shapes returned by `/api/v1/ec2/...`. Mirrors the contract in pdm/epic8_ec2_instances. */

export type TTag = { key: string; value: string };

export type TInstance = {
  id: string;
  name: string | null;
  /** pending, running, stopping, stopped, shutting-down or terminated. */
  state: string;
  type: string;
  imageId: string;
  architecture: string;
  privateIp: string | null;
  publicIp: string | null;
  availabilityZone: string;
  subnetId: string | null;
  vpcId: string | null;
  keyName: string | null;
  launchedAt: string | null;
  groups: { id: string; name: string }[];
  tags: TTag[];
};

export type TVolume = { id: string; device: string; size: number; type: string; state: string; deleteOnTermination: boolean };

export type TInstanceDetails = TInstance & {
  /** Null unless the instance is running. */
  systemStatus: string | null;
  instanceStatus: string | null;
  terminationProtection: boolean;
  userData: string | null;
  volumes: TVolume[];
};

export type TInstanceAction = "start" | "stop" | "reboot" | "terminate";
export type TStateChange = { id: string; state: string };
export type TConsoleOutput = { output: string };

export type TImage = { id: string; name: string; description: string | null; architecture: string; rootVolumeSize: number };
export type TImages = { latest: string | null; images: TImage[] };
export type TInstanceType = { name: string; vcpus: number; memoryMib: number; architectures: string[] };

export type TKeyPair = { name: string; id: string; type: string; fingerprint: string; createdAt: string | null };
/** `material` is the private key: returned once, never stored. */
export type TNewKeyPair = { name: string; fingerprint: string; material: string };

export type TLaunchTemplate = { id: string; name: string; defaultVersion: number; latestVersion: number; createdAt: string | null };
export type TLaunchTemplateData = {
  imageId: string | null;
  instanceType: string | null;
  keyName: string | null;
  subnetId: string | null;
  groupIds: string[];
  userData: string | null;
  volumes: { device: string; size: number | null; type: string | null }[];
  tags: TTag[];
};
export type TLaunchTemplateVersion = { version: number; description: string | null; isDefault: boolean; createdAt: string | null; data: TLaunchTemplateData };
export type TLaunchTemplateDetails = TLaunchTemplate & { versions: TLaunchTemplateVersion[] };
