"use client";

import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { useItemEditor } from "../hooks/use-item-editor";
import type { TItem, TTableDetails } from "../types";

type ItemEditorProps = {
  details: TTableDetails;
  /** null = create a new item. */
  item: TItem | null;
  onClose: () => void;
};

function ItemEditor({ details, item, onClose }: ItemEditorProps) {
  const editor = useItemEditor(details.name, details, item, () => {
    toast.success(item ? "Item saved" : "Item created");
    onClose();
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl font-bold">{item ? "Edit item" : "Create item"}</DialogTitle>
        <DialogDescription>
          Saving replaces the whole item (PutItem). Keys: {details.partitionKey.name}
          {details.sortKey ? `, ${details.sortKey.name}` : ""}.
        </DialogDescription>
      </DialogHeader>

      <label className="flex w-fit items-center gap-2">
        <Switch checked={editor.dynamoJson} onCheckedChange={(on) => editor.switchFormat(on)} aria-label="View DynamoDB JSON" />
        View DynamoDB JSON
      </label>
      {editor.forceDynamo ? <p className="text-xs text-counter">This item has sets or binary values, so it opens as DynamoDB JSON.</p> : null}

      <Textarea
        value={editor.text}
        onChange={(e) => editor.setText(e.target.value)}
        spellCheck={false}
        aria-label="Item JSON"
        className="h-80 resize-y rounded-lg border-control font-mono text-[13px] leading-5"
      />

      {editor.keyChanged ? (
        <ConsoleAlert type="info">You changed the key, so this saves a new item. The original item stays.</ConsoleAlert>
      ) : null}
      {editor.error ? <ConsoleAlert type="error">{editor.error}</ConsoleAlert> : null}

      <DialogFooter className="bg-transparent">
        <ConsoleButton variant="link" onClick={onClose}>
          Cancel
        </ConsoleButton>
        <ConsoleButton variant="primary" onClick={editor.save} disabled={editor.isSaving}>
          {editor.isSaving ? "Saving…" : item ? "Save changes" : "Create item"}
        </ConsoleButton>
      </DialogFooter>
    </>
  );
}

type ItemEditorDialogProps = {
  details: TTableDetails;
  /** undefined = closed, null = create, item = edit. */
  item: TItem | null | undefined;
  onClose: () => void;
};

export function ItemEditorDialog({ details, item, onClose }: ItemEditorDialogProps) {
  return (
    <Dialog open={item !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        {/* Remount per item so the editor starts from that item's JSON. */}
        {item !== undefined ? <ItemEditor key={item ? JSON.stringify(item) : "new"} details={details} item={item} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
