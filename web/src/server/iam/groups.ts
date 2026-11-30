import "server-only";

import {
  AddUserToGroupCommand,
  AttachGroupPolicyCommand,
  CreateGroupCommand,
  DeleteGroupCommand,
  DeleteGroupPolicyCommand,
  DetachGroupPolicyCommand,
  GetGroupCommand,
  GetGroupPolicyCommand,
  ListAttachedGroupPoliciesCommand,
  ListGroupPoliciesCommand,
  ListGroupsCommand,
  RemoveUserFromGroupCommand,
  type Group,
} from "@aws-sdk/client-iam";

import { prettyPolicy } from "@/features/iam/lib/policy-text";
import type { TGroupDetails, TGroupSummary } from "@/features/iam/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { collect } from "./paginate";

const summarize = (g: Group): TGroupSummary => ({ name: g.GroupName ?? "", arn: g.Arn ?? "", path: g.Path ?? "/", createdAt: g.CreateDate?.toISOString() ?? null });

export async function listGroups(): Promise<TGroupSummary[]> {
  const { iam } = await getClients();
  const groups = await collect((Marker) => iam.send(new ListGroupsCommand({ Marker })), (p) => p.Groups);
  return groups.map(summarize).sort((a, b) => (a.name < b.name ? -1 : 1));
}

export async function getGroup(name: string): Promise<TGroupDetails> {
  const { iam } = await getClients();
  let group: Group | undefined;
  const members = await collect(
    async (Marker) => {
      const page = await iam.send(new GetGroupCommand({ GroupName: name, Marker }));
      group = page.Group ?? group;
      return page;
    },
    (p) => p.Users,
  );
  if (!group) throw new ApiError(404, "IAM_NOT_FOUND", `Group ${name} does not exist`);
  const [attached, inlineNames] = await Promise.all([
    collect((Marker) => iam.send(new ListAttachedGroupPoliciesCommand({ GroupName: name, Marker })), (p) => p.AttachedPolicies),
    collect((Marker) => iam.send(new ListGroupPoliciesCommand({ GroupName: name, Marker })), (p) => p.PolicyNames),
  ]);
  const inline = await Promise.all(
    inlineNames.map(async (policyName) => {
      const out = await iam.send(new GetGroupPolicyCommand({ GroupName: name, PolicyName: policyName }));
      return { name: policyName, document: prettyPolicy(out.PolicyDocument ?? "") };
    }),
  );
  return {
    ...summarize(group),
    members: members.map((u) => u.UserName ?? "").sort(),
    attached: attached.map((p) => ({ name: p.PolicyName ?? "", arn: p.PolicyArn ?? "" })),
    inline,
  };
}

export async function createGroup(name: string, path: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new CreateGroupCommand({ GroupName: name, Path: path }));
}

/** IAM refuses DeleteGroup while anything is in it, so members and policies go first. */
export async function deleteGroup(name: string): Promise<void> {
  const { iam } = await getClients();
  const group = await getGroup(name);
  await Promise.all([
    ...group.members.map((UserName) => iam.send(new RemoveUserFromGroupCommand({ GroupName: name, UserName }))),
    ...group.attached.map((p) => iam.send(new DetachGroupPolicyCommand({ GroupName: name, PolicyArn: p.arn }))),
    ...group.inline.map((p) => iam.send(new DeleteGroupPolicyCommand({ GroupName: name, PolicyName: p.name }))),
  ]);
  await iam.send(new DeleteGroupCommand({ GroupName: name }));
}

export async function addMember(group: string, userName: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new AddUserToGroupCommand({ GroupName: group, UserName: userName }));
}

export async function removeMember(group: string, userName: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new RemoveUserFromGroupCommand({ GroupName: group, UserName: userName }));
}

export async function attachGroupPolicies(name: string, policyArns: string[]): Promise<void> {
  const { iam } = await getClients();
  for (const PolicyArn of policyArns) await iam.send(new AttachGroupPolicyCommand({ GroupName: name, PolicyArn }));
}

export async function detachGroupPolicy(name: string, policyArn: string): Promise<void> {
  const { iam } = await getClients();
  await iam.send(new DetachGroupPolicyCommand({ GroupName: name, PolicyArn: policyArn }));
}
