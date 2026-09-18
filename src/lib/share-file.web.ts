import type { ExportFile } from "@/lib/export";

/** The browser build: an ordinary download, as the website's export links are. */
export async function shareFile(file: ExportFile): Promise<string | null> {
  const url = URL.createObjectURL(new Blob([file.body], { type: `${file.mimeType};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
}
