import { designSchema, type TDesign } from "../model/design";

export const designJson = (design: TDesign) => `${JSON.stringify(design, null, 2)}\n`;

/** A design file's text as a design, or why it isn't one ("components.2.name: At least 3 characters"). */
export function readDesign(text: string): { design: TDesign; error: null } | { design: null; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { design: null, error: "The file isn't JSON." };
  }
  const parsed = designSchema.safeParse(raw);
  if (parsed.success) return { design: parsed.data as TDesign, error: null };
  const issue = parsed.error.issues[0];
  const where = issue.path.join(".");
  return { design: null, error: `Not a design file: ${where ? `${where}: ` : ""}${issue.message}` };
}
