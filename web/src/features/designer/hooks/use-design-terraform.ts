import { useMemo, useState } from "react";
import { toast } from "sonner";

import { downloadBlob } from "@/lib/download";

import { fileName } from "../lib/links";
import { checkDesign } from "../model/checks";
import type { TDesign } from "../model/design";
import { designToTerraform } from "../terraform/generate";
import { zip } from "../terraform/zip";

/** The Terraform tab: the design's files (none while it has errors), the one shown, and the download. */
export function useDesignTerraform(design: TDesign) {
  const problems = useMemo(() => checkDesign(design), [design]);
  const errors = problems.filter((p) => p.level === "error");
  const warnings = problems.filter((p) => p.level === "warning");
  const blocked = errors.length > 0 || design.components.length === 0;
  const files = useMemo(() => (blocked ? [] : designToTerraform(design)), [design, blocked]);
  const [chosen, setChosen] = useState("main.tf");
  const file = files.find((f) => f.name === chosen) ?? files[0] ?? null;
  const folder = `design-${design.name}`;

  return {
    errors,
    warnings,
    files,
    file,
    choose: setChosen,
    zipName: fileName(design.name, "zip"),
    commands: {
      unzip: `unzip ~/Downloads/${fileName(design.name, "zip")} -d infra/${folder}`,
      emulator: `make tf-apply TF_DIR=${folder}`,
      aws: `make tf-apply TF_DIR=${folder} TARGET=aws AWS_PROFILE=<your-profile>`,
      destroy: `make tf-destroy TF_DIR=${folder}`,
    },
    download: () => {
      if (files.length) downloadBlob(fileName(design.name, "zip"), new Blob([zip(files)], { type: "application/zip" }));
    },
    copy: async () => {
      if (!file) return;
      await navigator.clipboard.writeText(file.text);
      toast.success(`Copied ${file.name}`);
    },
  };
}
