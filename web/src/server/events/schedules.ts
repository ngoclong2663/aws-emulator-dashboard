import "server-only";

import { GetScheduleCommand, ListSchedulesCommand, type GetScheduleCommandOutput } from "@aws-sdk/client-scheduler";

import type { TInput, TSchedule, TScheduleDetails } from "@/features/events/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { events, order, pages } from "./shared";

const toSchedule = (s: GetScheduleCommandOutput): TSchedule => ({
  name: s.Name ?? "",
  group: s.GroupName ?? "",
  arn: s.Arn ?? "",
  state: s.State ?? "",
  expression: s.ScheduleExpression ?? "",
  timezone: s.ScheduleExpressionTimezone || "UTC",
  targetArn: s.Target?.Arn ?? "",
  createdAt: s.CreationDate?.toISOString() ?? null,
});

const read = async (group: string, name: string): Promise<GetScheduleCommandOutput> => {
  const { scheduler } = await getClients();
  return scheduler.send(new GetScheduleCommand({ GroupName: group, Name: name }));
};

/** Of one group, or of all. One that ends and deletes itself meanwhile is left out. */
export async function listSchedules(group: string | undefined): Promise<TSchedule[]> {
  const { scheduler } = await getClients();
  const found = await pages(async (NextToken) => {
    try {
      const out = await scheduler.send(new ListSchedulesCommand({ GroupName: group, NextToken }));
      return { items: out.Schedules, next: out.NextToken };
    } catch (err) {
      if ((err as { name?: string })?.name === "ResourceNotFoundException") throw new ApiError(404, "SCHEDULE_GROUP_NOT_FOUND", "The schedule group does not exist");
      throw err;
    }
  });
  // The list has neither the expression nor the time zone.
  const all = await Promise.all(
    found.map((s) =>
      read(s.GroupName ?? "", s.Name ?? "").catch((err: unknown) => {
        if ((err as { name?: string })?.name === "ResourceNotFoundException") return null;
        throw err;
      }),
    ),
  );
  return all
    .flatMap((s) => (s ? [toSchedule(s)] : []))
    .sort((a, b) => order(a.group, b.group) || order(a.name, b.name));
}

export function getSchedule(group: string, name: string): Promise<TScheduleDetails> {
  return events(async () => {
    const s = await read(group, name);
    return {
      ...toSchedule(s),
      description: s.Description || null,
      startAt: s.StartDate?.toISOString() ?? null,
      endAt: s.EndDate?.toISOString() ?? null,
      flexibleMinutes: s.FlexibleTimeWindow?.Mode === "FLEXIBLE" ? (s.FlexibleTimeWindow.MaximumWindowInMinutes ?? null) : null,
      afterCompletion: s.ActionAfterCompletion ?? "NONE",
      roleArn: s.Target?.RoleArn ?? "",
      hasInput: Boolean(s.Target?.Input),
      deadLetterArn: s.Target?.DeadLetterConfig?.Arn || null,
      retryAttempts: s.Target?.RetryPolicy?.MaximumRetryAttempts ?? null,
      maxAgeSeconds: s.Target?.RetryPolicy?.MaximumEventAgeInSeconds ?? null,
      modifiedAt: s.LastModificationDate?.toISOString() ?? null,
    };
  });
}

export function getScheduleInput(group: string, name: string): Promise<TInput> {
  return events(async () => ({ input: (await read(group, name)).Target?.Input ?? null }));
}
