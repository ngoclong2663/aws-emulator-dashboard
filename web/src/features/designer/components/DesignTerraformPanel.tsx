"use client";

import Link from "next/link";
import { CopyIcon, DownloadIcon } from "lucide-react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useDesignTerraform } from "../hooks/use-design-terraform";
import { appliedHref } from "../lib/links";
import type { TDesign } from "../model/design";

type DesignTerraformPanelProps = { design: TDesign; onEdit: () => void };

function Command({ text, label }: { text: string; label: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-raised px-3 py-2">
      <code className="min-w-0 flex-1 font-mono text-[13px] leading-5 break-all">{text}</code>
      <CopyText value={text} label={label} iconOnly />
    </div>
  );
}

/** The Terraform tab: how to apply the design, its download, and its files. */
export function DesignTerraformPanel({ design, onEdit }: DesignTerraformPanelProps) {
  const t = useDesignTerraform(design);

  if (design.components.length === 0) return <p className="py-6 text-center text-muted-foreground">Add a component on the Design tab to get its Terraform.</p>;

  return (
    <div className="flex flex-col gap-4">
      {t.errors.length ? (
        <ConsoleAlert
          type="error"
          title={t.errors.length === 1 ? "Fix 1 problem to get the Terraform" : `Fix ${t.errors.length} problems to get the Terraform`}
          action={<ConsoleButton onClick={onEdit}>Edit design</ConsoleButton>}
        >
          <ul className="list-disc pl-5">
            {t.errors.map((p) => (
              <li key={`${p.component}-${p.message}`}>{p.message}</li>
            ))}
          </ul>
        </ConsoleAlert>
      ) : null}
      {t.warnings.map((p) => (
        <ConsoleAlert key={`${p.component}-${p.message}`} type="warning">
          {p.message}
        </ConsoleAlert>
      ))}

      <ConsoleContainer
        title="Apply the design"
        description="Terraform for AWS Emulator or your AWS account: the same resources as the diagram and the cost."
        actions={
          <ConsoleButton variant="primary" onClick={t.download} disabled={t.files.length === 0}>
            <DownloadIcon className="size-4" aria-hidden />
            Download .zip
          </ConsoleButton>
        }
      >
        <ol className="flex max-w-4xl flex-col gap-4 text-pretty">
          <li className="flex flex-col gap-1.5">
            <p>
              <span className="font-bold">1. Unzip it</span> in the Emulator Console&apos;s repository.
            </p>
            <Command text={t.commands.unzip} label="the unzip command" />
          </li>
          <li className="flex flex-col gap-1.5">
            <p>
              <span className="font-bold">2. Apply it</span> to the emulator. Terraform runs in Docker.
            </p>
            <Command text={t.commands.emulator} label="the apply command" />
            <p className="text-sm text-muted-foreground">
              Or to your AWS account, with your own credentials. What it makes is billed, and Terraform asks before it changes anything.
            </p>
            <Command text={t.commands.aws} label="the AWS apply command" />
          </li>
          <li className="flex flex-col gap-1.5">
            <p>
              <span className="font-bold">3. See what it made.</span> Every resource is tagged Project = {design.name}:{" "}
              <Link href={appliedHref(design.name)} className="text-link hover:text-link-hover hover:underline">
                Resources by tag
              </Link>{" "}
              lists them, with their diagram and cost. To remove them:
            </p>
            <Command text={t.commands.destroy} label="the destroy command" />
          </li>
        </ol>
      </ConsoleContainer>

      {t.file ? (
        <ConsoleContainer
          title="Files"
          counter={`(${t.files.length})`}
          description={`In ${t.zipName}. design.json is the design: open it here to change it.`}
          actions={
            <ConsoleButton onClick={t.copy}>
              <CopyIcon className="size-4" aria-hidden />
              Copy {t.file.name}
            </ConsoleButton>
          }
        >
          {/* On a narrow screen the file names scroll sideways on their own, not the page. */}
          <Tabs value={t.file.name} onValueChange={(v) => t.choose(String(v))} className="max-w-full gap-3 overflow-x-auto">
            <TabsList variant="line" aria-label="Files">
              {t.files.map((f) => (
                <TabsTrigger key={f.name} value={f.name} className="px-3 font-mono text-[13px]">
                  {f.name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <pre aria-label={t.file.name} className="max-h-[36rem] overflow-auto rounded-lg bg-raised p-3 font-mono text-[13px] leading-5" tabIndex={0}>
            {t.file.text}
          </pre>
        </ConsoleContainer>
      ) : null}
    </div>
  );
}
