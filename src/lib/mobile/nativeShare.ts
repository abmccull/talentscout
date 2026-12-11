import { isNativeMobile } from "./nativeRuntime";

/**
 * Exports a UTF-8 text/JSON payload using the native iOS/Android share sheet
 * inside Capacitor, falling back to a standard browser blob download on web/desktop.
 */
export async function exportTextFileNativeOrBrowser(
  filename: string,
  content: string,
  title = "TalentScout Export",
): Promise<void> {
  if (isNativeMobile()) {
    const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    const written = await Filesystem.writeFile({
      path: `exports/${safeName}`,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    await Share.share({
      title,
      url: written.uri,
      dialogTitle: title,
    });
    return;
  }

  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  if (document.body?.appendChild && document.body?.removeChild) {
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } else {
    anchor.click();
  }
  URL.revokeObjectURL(url);
}
