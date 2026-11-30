/** Shapes returned by `/api/v1/iam/...`. Mirrors the contract in pdm/epic3_iam_viewer. */

export type TAttachedPolicy = { name: string; arn: string };
export type TInlinePolicy = { name: string; document: string };

export type TUserSummary = { name: string; arn: string; path: string; createdAt: string | null; isEmulatorUser: boolean };
export type TAccessKey = { id: string; status: "Active" | "Inactive"; createdAt: string | null };
export type TUserDetails = TUserSummary & {
  groups: string[];
  attached: TAttachedPolicy[];
  inline: TInlinePolicy[];
  accessKeys: TAccessKey[];
};
export type TNewAccessKey = { id: string; secret: string; userName: string };

export type TRoleSummary = {
  name: string;
  arn: string;
  path: string;
  description: string | null;
  createdAt: string | null;
  trustedEntities: string[];
  serviceLinked: boolean;
};
export type TRoleDetails = TRoleSummary & {
  trustPolicy: string;
  maxSessionDuration: number | null;
  attached: TAttachedPolicy[];
  inline: TInlinePolicy[];
};

export type TPolicyScope = "local" | "aws";
export type TPolicySummary = {
  name: string;
  arn: string;
  description: string | null;
  attachmentCount: number;
  defaultVersionId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  awsManaged: boolean;
};
export type TPolicyDetails = TPolicySummary & {
  document: string;
  attachedUsers: string[];
  attachedRoles: string[];
  attachedGroups: string[];
};

export type TGroupSummary = { name: string; arn: string; path: string; createdAt: string | null };
export type TGroupDetails = TGroupSummary & { members: string[]; attached: TAttachedPolicy[]; inline: TInlinePolicy[] };

export type TPolicyVersion = { id: string; isDefault: boolean; createdAt: string | null; document: string };

/** "allowed", "explicitDeny" or "implicitDeny". */
export type TSimulationResult = { action: string; resource: string; decision: string; matched: string[] };
