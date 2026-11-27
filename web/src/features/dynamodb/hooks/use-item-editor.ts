import { useMemo, useState } from "react";

import { ApiClientError } from "@/lib/api-client";

import { itemFromPlain, itemNeedsDynamoJson, itemToPlain, keyId } from "../lib/attribute-values";
import { itemSchema } from "../schemas/dynamodb-schemas";
import type { TItem, TTableDetails } from "../types";
import { usePutItem } from "./use-item-mutations";

function template(details: TTableDetails): TItem {
  const item: TItem = {};
  for (const key of [details.partitionKey, details.sortKey]) {
    if (!key) continue;
    item[key.name] = key.type === "N" ? { N: "0" } : key.type === "B" ? { B: "" } : { S: "" };
  }
  return item;
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/**
 * Item editor state: the text, the format (plain JSON or DynamoDB JSON), parsing and saving.
 * Items with sets or binary values open in DynamoDB JSON, because plain JSON can't hold them.
 */
export function useItemEditor(table: string, details: TTableDetails, original: TItem | null, onSaved: () => void) {
  const start = original ?? template(details);
  const forceDynamo = itemNeedsDynamoJson(start);
  const [dynamoJson, setDynamoJson] = useState(forceDynamo);
  const [text, setText] = useState(() => (forceDynamo ? pretty(start) : pretty(itemToPlain(start))));
  const [error, setError] = useState<string | null>(null);
  const mutation = usePutItem(table);
  const tableKeys = useMemo(() => [details.partitionKey, details.sortKey], [details]);

  const parse = (source: string, asDynamo: boolean): TItem => {
    const value = JSON.parse(source) as unknown;
    return asDynamo ? (itemSchema.parse(value) as TItem) : itemFromPlain(value);
  };

  const switchFormat = (toDynamo: boolean) => {
    try {
      const item = parse(text, dynamoJson);
      if (!toDynamo && itemNeedsDynamoJson(item)) {
        setError("This item has sets or binary values, which plain JSON can't hold. Keep editing in DynamoDB JSON.");
        return;
      }
      setText(toDynamo ? pretty(item) : pretty(itemToPlain(item)));
      setDynamoJson(toDynamo);
      setError(null);
    } catch {
      setError("Fix the JSON before switching format.");
    }
  };

  let keyChanged = false;
  try {
    keyChanged = original !== null && keyId(parse(text, dynamoJson), tableKeys) !== keyId(original, tableKeys);
  } catch {
    keyChanged = false;
  }

  const save = async () => {
    let item: TItem;
    try {
      item = parse(text, dynamoJson);
    } catch (err) {
      setError(err instanceof SyntaxError ? `Invalid JSON: ${err.message}` : dynamoJson ? "Each value must be DynamoDB JSON, like {\"S\": \"text\"} or {\"N\": \"42\"}." : (err as Error).message);
      return;
    }
    try {
      await mutation.mutateAsync(item);
      setError(null);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "The item could not be saved");
    }
  };

  return { text, setText, dynamoJson, switchFormat, forceDynamo, error, save, isSaving: mutation.isPending, keyChanged };
}
