/** Saves a blob as a file in the browser's downloads. */
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves text as a file in the browser's downloads. */
export function downloadText(name: string, text: string, type: string) {
  downloadBlob(name, new Blob([text], { type }));
}
