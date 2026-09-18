import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import type { ExportFile } from "@/lib/export";

/**
 * Hand a file to the phone: written to the app's cache, then the system share
 * sheet — Save to Files, Drive, email, whatever the person has. The browser
 * build downloads instead (share-file.web.ts). Null when it went, or why not.
 */
export async function shareFile(file: ExportFile): Promise<string | null> {
  if (!(await Sharing.isAvailableAsync())) return "This phone has no way to share a file.";
  const out = new File(Paths.cache, file.filename);
  if (out.exists) out.delete();
  out.create();
  out.write(file.body);
  await Sharing.shareAsync(out.uri, { mimeType: file.mimeType, dialogTitle: file.filename, UTI: file.mimeType === "application/json" ? "public.json" : "public.comma-separated-values-text" });
  return null;
}
