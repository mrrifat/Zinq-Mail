/**
 * Which attachments the webmail may open inside the page instead of
 * downloading. Only types a browser shows without running anything the sender
 * wrote: bitmaps, PDF (the browser's own viewer) and plain text. SVG and HTML
 * can carry scripts, so they always download.
 */
export type PreviewKind = "image" | "pdf" | "text";

const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|bmp|avif)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

export function attachmentPreviewKind(
  contentType: string | null | undefined,
  filename: string | null | undefined
): PreviewKind | null {
  const type = (contentType || "").split(";")[0].trim().toLowerCase();
  const name = (filename || "").toLowerCase();
  if (IMAGE_TYPES.test(type)) return "image";
  if (type === "application/pdf") return "pdf";
  if (type === "text/plain" || type === "text/csv") return "text";
  // Some senders label everything application/octet-stream.
  if (type === "application/octet-stream" || type === "") {
    if (IMAGE_EXT.test(name)) return "image";
    if (name.endsWith(".pdf")) return "pdf";
    if (name.endsWith(".txt") || name.endsWith(".csv") || name.endsWith(".log")) return "text";
  }
  return null;
}

/** The content type an inline preview is served with (never the sender's own for octet-stream). */
export function previewContentType(kind: PreviewKind, filename: string): string {
  if (kind === "pdf") return "application/pdf";
  if (kind === "text") return "text/plain; charset=utf-8";
  const ext = (filename.toLowerCase().match(IMAGE_EXT)?.[1] || "png").replace("jpg", "jpeg");
  return `image/${ext}`;
}
