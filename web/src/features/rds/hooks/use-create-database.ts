import { useState } from "react";

import { createDatabaseApi } from "../api/rds-api";
import { sortClasses } from "../lib/classes";
import { problemOf, problemsOf, toNumber, type TErrors } from "../lib/form";
import { createDatabaseSchema, type TEngine } from "../schemas/rds-schemas";
import { useNetwork } from "./use-network";
import { useOptions, useRdsMutation } from "./use-rds";

type TValues = {
  id: string;
  engine: TEngine;
  username: string;
  databaseName: string;
  storage: string;
  storageType: "gp3" | "gp2";
  backupDays: string;
  multiAz: boolean;
  deletionProtection: boolean;
};
const FIELDS = ["id", "engineVersion", "instanceClass", "storage", "username", "databaseName", "subnetGroup", "securityGroupIds", "backupDays"] as const;
type TField = (typeof FIELDS)[number];

const EMPTY: TValues = { id: "", engine: "postgres", username: "app", databaseName: "", storage: "20", storageType: "gp3", backupDays: "1", multiAz: false, deletionProtection: false };

export function useCreateDatabase(onCreated: (id: string) => void) {
  const [values, setValues] = useState(EMPTY);
  const [pickedVersion, setVersion] = useState("");
  const [pickedClass, setClass] = useState("");
  const [errors, setErrors] = useState<TErrors<TField>>({});
  const network = useNetwork();
  const create = useRdsMutation(createDatabaseApi);
  // Versions of another engine drop out by themselves, and so do classes.
  const engine = useOptions(values.engine, "");
  const version = engine.data?.versions.includes(pickedVersion) ? pickedVersion : (engine.data?.defaultVersion ?? "");
  const ofVersion = useOptions(values.engine, version);
  const classes = sortClasses(ofVersion.data?.classes ?? []);
  const instanceClass = [pickedClass, "db.t3.micro", classes[0]].find((c) => c && classes.includes(c)) ?? "";

  /** An error goes as soon as what it is about changes. */
  const clear = (...fields: TField[]) => setErrors((now) => Object.fromEntries(Object.entries(now).filter(([f]) => f !== "root" && !fields.some((x) => x === f))));

  const submit = async () => {
    const parsed = createDatabaseSchema.safeParse({
      ...values,
      ...network.body,
      engineVersion: version,
      instanceClass,
      storage: toNumber(values.storage),
      backupDays: toNumber(values.backupDays),
    });
    if (!parsed.success) return setErrors(problemsOf(parsed.error, FIELDS));
    setErrors({});
    try {
      onCreated((await create.mutateAsync(parsed.data)).id);
    } catch (err) {
      setErrors(problemOf(err, FIELDS, { DATABASE_ALREADY_EXISTS: "id" }, "The database could not be created"));
    }
  };

  return {
    values,
    set: (patch: Partial<TValues>) => {
      setValues((now) => ({ ...now, ...patch }));
      // What an engine accepts differs.
      clear(...FIELDS.filter((f) => f in patch), ...("engine" in patch ? (["username", "databaseName", "engineVersion", "instanceClass"] as const) : []), ...("storageType" in patch ? (["storage"] as const) : []));
    },
    options: engine,
    versions: engine.data?.versions ?? [],
    version,
    setVersion: (next: string) => {
      setVersion(next);
      clear("engineVersion", "instanceClass");
    },
    classes,
    instanceClass,
    setClass: (next: string) => {
      setClass(next);
      clear("instanceClass");
    },
    network,
    networkChanged: () => clear("subnetGroup", "securityGroupIds"),
    errors,
    submit,
    isPending: create.isPending,
    // Still loading what must be chosen from.
    isBlocked: !instanceClass || !network.isReady,
  };
}
