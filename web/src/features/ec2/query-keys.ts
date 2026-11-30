export const ec2Keys = {
  all: ["ec2"] as const,
  instances: () => [...ec2Keys.all, "instances"] as const,
  instance: (id: string) => [...ec2Keys.all, "instance", id] as const,
  console: (id: string) => [...ec2Keys.instance(id), "console"] as const,
  images: () => [...ec2Keys.all, "images"] as const,
  types: () => [...ec2Keys.all, "types"] as const,
  keyPairs: () => [...ec2Keys.all, "key-pairs"] as const,
  templates: () => [...ec2Keys.all, "templates"] as const,
  template: (id: string) => [...ec2Keys.all, "template", id] as const,
};
