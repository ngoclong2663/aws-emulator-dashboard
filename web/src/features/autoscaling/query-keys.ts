export const autoscalingKeys = {
  all: ["autoscaling"] as const,
  groups: () => [...autoscalingKeys.all, "groups"] as const,
  group: (name: string) => [...autoscalingKeys.all, "group", name] as const,
};
