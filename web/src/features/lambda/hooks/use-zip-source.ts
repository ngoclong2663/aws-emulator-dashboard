import { useCallback, useMemo, useState } from "react";

import { formatBytesText } from "@/lib/format";

import { MAX_ZIP_BYTES } from "../schemas/lambda-schemas";

export type TZipSource = "upload" | "s3";

/** Where the code comes from: a zip from this computer, or one already in S3. */
export function useZipSource() {
  const [source, setSource] = useState<TZipSource>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [bucket, setBucket] = useState("");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Stable, so that a field can pick a default in an effect.
  const change = useCallback(<T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setError(null);
  }, []);

  /** A problem to show, or null when the code can be sent. */
  const problem = (): string | null => {
    if (source === "upload") {
      if (!file) return "Choose a zip";
      if (file.size > MAX_ZIP_BYTES) return `This zip is ${formatBytesText(file.size)}. A zip sent from here is at most 12 MB: upload it to S3 and deploy it from there`;
      return null;
    }
    if (!bucket) return "Choose a bucket";
    if (!key.trim()) return "Enter the key of the zip";
    return null;
  };

  const appendTo = (form: FormData) => {
    if (source === "upload" && file) form.set("file", file, file.name);
    if (source === "s3") {
      form.set("s3Bucket", bucket);
      form.set("s3Key", key.trim());
    }
  };

  const setters = useMemo(() => ({ setSource: change(setSource), setFile: change(setFile), setBucket: change(setBucket), setKey: change(setKey) }), [change]);
  const reset = () => {
    setSource("upload");
    setFile(null);
    setBucket("");
    setKey("");
    setError(null);
  };

  return { source, file, bucket, key, ...setters, error, setError, problem, appendTo, reset };
}

export type TZipSourceState = ReturnType<typeof useZipSource>;

/** Errors about the code itself, shown next to it. */
export const CODE_ERRORS = new Set(["INVALID_ZIP", "ZIP_TOO_LARGE", "ZIP_NOT_FOUND"]);
