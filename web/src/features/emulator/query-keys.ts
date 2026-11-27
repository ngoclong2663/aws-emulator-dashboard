export const emulatorKeys = {
  all: ["emulator"] as const,
  health: () => [...emulatorKeys.all, "health"] as const,
};
