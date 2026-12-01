import { z } from "zod";

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9-]{0,62}$/;

export const databaseParamSchema = z.object({ id: z.string().regex(IDENTIFIER, "Not a database identifier") });
/** Parameter groups also have dots ("default.postgres18"). */
export const parameterGroupParamSchema = z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9.-]{0,254}$/, "Not a parameter group name") });
export const databasesQuerySchema = z.object({ vpc: z.string().regex(/^vpc-[0-9a-f]{8,17}$/, "Not a VPC ID").optional() });
export const logQuerySchema = z.object({ file: z.string({ error: "file is required" }).min(1, "file is required").max(1024) });

/** AWS stores identifiers in lower case. The emulator does so for databases only, so snapshots are lowered here. */
const nameSchema = (max: number) =>
  z
    .string({ error: "Enter an identifier" })
    .trim()
    .toLowerCase()
    .min(1, "Enter an identifier")
    .max(max, `At most ${max} characters`)
    .regex(/^[a-z][a-z0-9-]*$/, "Start with a letter, then letters, digits and hyphens")
    .refine((id) => !id.endsWith("-") && !id.includes("--"), "Don't end with a hyphen, or put two together");
const databaseName = nameSchema(63);
const snapshotName = nameSchema(255);

const classSchema = z.string({ error: "Choose a class" }).regex(/^db\.[a-z0-9]+\.[a-z0-9]+$/, "Choose a class");
const STORAGE = "Storage: 20–65536 GiB";
const storageSchema = z.number({ error: STORAGE }).int(STORAGE).min(20, STORAGE).max(65536, STORAGE);
const BACKUPS = "Backups: 0–35 days";
/** Empty: the default VPC's. */
const subnetGroupSchema = z.string().regex(/^([A-Za-z0-9][A-Za-z0-9 ._-]{0,254})?$/, "Choose a subnet group").default("");
/** Empty: the VPC's default group. */
const groupsSchema = z
  .array(z.string().regex(/^sg-[0-9a-f]{8,17}$/, "Not a security group ID"))
  .max(5, "At most 5 security groups")
  .refine((ids) => new Set(ids).size === ids.length, "Choose each security group once")
  .default([]);

/** Words an engine keeps for itself. The emulator accepts most of them, AWS doesn't. */
const RESERVED = { postgres: ["admin", "user", "rdsadmin"], mysql: ["rdsadmin"], mariadb: ["rdsadmin"] };
export type TEngine = keyof typeof RESERVED;
export const USERNAME_MAX: Record<TEngine, number> = { postgres: 63, mysql: 16, mariadb: 16 };
const WORD = /^[A-Za-z][A-Za-z0-9_]*$/;

export const createDatabaseSchema = z
  .object({
    id: databaseName,
    engine: z.enum(["postgres", "mysql", "mariadb"], { error: "Choose PostgreSQL, MySQL or MariaDB" }),
    engineVersion: z.string({ error: "Choose a version" }).regex(/^\d[0-9A-Za-z.-]{0,39}$/, "Choose a version"),
    instanceClass: classSchema,
    storage: storageSchema,
    storageType: z.enum(["gp2", "gp3"], { error: "Choose gp2 or gp3" }).default("gp3"),
    username: z.string({ error: "Enter a user name" }).regex(WORD, "Start with a letter, then letters, digits and underscores"),
    /** Empty: none. */
    databaseName: z.string().regex(/^([A-Za-z][A-Za-z0-9_]*)?$/, "Start with a letter, then letters, digits and underscores").default(""),
    subnetGroup: subnetGroupSchema,
    securityGroupIds: groupsSchema,
    multiAz: z.boolean().default(false),
    backupDays: z.number({ error: BACKUPS }).int(BACKUPS).min(0, BACKUPS).max(35, BACKUPS).default(1),
    deletionProtection: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    const max = USERNAME_MAX[d.engine];
    if (d.username.length > max) ctx.addIssue({ code: "custom", path: ["username"], message: `At most ${max} characters` });
    else if (RESERVED[d.engine].includes(d.username.toLowerCase())) ctx.addIssue({ code: "custom", path: ["username"], message: "The engine keeps this name for itself" });
    const longest = d.engine === "postgres" ? 63 : 64;
    if (d.databaseName.length > longest) ctx.addIssue({ code: "custom", path: ["databaseName"], message: `At most ${longest} characters` });
  });
export type TCreateDatabaseBody = z.output<typeof createDatabaseSchema>;

export const modifyInstanceSchema = z
  .object({
    instanceClass: classSchema.optional(),
    storage: storageSchema.optional(),
    deletionProtection: z.boolean().optional(),
    /** Class and storage only: otherwise they wait for the maintenance window. Protection always changes at once. */
    applyNow: z.boolean().default(false),
  })
  .refine((m) => m.instanceClass !== undefined || m.storage !== undefined || m.deletionProtection !== undefined, "Nothing to change");
export type TModifyInstanceBody = z.output<typeof modifyInstanceSchema>;

export const instanceActionSchema = z.object({ action: z.enum(["start", "stop", "reboot"], { error: "Choose start, stop or reboot" }) });
export type TInstanceAction = z.output<typeof instanceActionSchema>["action"];

/** One or the other, so that nobody loses data by leaving something out. */
export const deleteInstanceQuerySchema = z
  .object({ finalSnapshot: snapshotName.optional(), skipFinalSnapshot: z.enum(["true", "false"], { error: "true or false" }).default("false") })
  .refine((q) => (q.finalSnapshot !== undefined) !== (q.skipFinalSnapshot === "true"), { message: "Name a final snapshot, or skip it", path: ["finalSnapshot"] });

export const createSnapshotSchema = z.object({ databaseId: databaseName, id: snapshotName });
export type TCreateSnapshotBody = z.output<typeof createSnapshotSchema>;
/** Automated ones are called "rds:…". */
const snapshotRef = z.string({ error: "Choose a snapshot" }).regex(/^[A-Za-z][A-Za-z0-9:-]{0,254}$/, "Not a snapshot identifier");
export const snapshotQuerySchema = z.object({ id: snapshotRef });
export const restoreSnapshotSchema = z.object({
  snapshotId: snapshotRef,
  id: databaseName,
  instanceClass: classSchema,
  subnetGroup: subnetGroupSchema,
  securityGroupIds: groupsSchema,
  deletionProtection: z.boolean().default(false),
});
export type TRestoreSnapshotBody = z.output<typeof restoreSnapshotSchema>;

export const optionsQuerySchema = z.object({
  engine: z.string({ error: "Not an engine" }).regex(/^[a-z][a-z-]{0,62}$/, "Not an engine"),
  version: z.string().regex(/^\d[0-9A-Za-z.-]{0,39}$/, "Not a version").optional(),
});
