/**
 * "Files": every attachment in the person's mail, newest first, with a
 * filename search and a type filter.
 */
export const FILE_KINDS = ["all", "images", "pdfs", "documents", "spreadsheets", "other"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

const DOC_TYPES = [
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.oasis.opendocument.text",
  "application/rtf",
  "text/plain",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
const SHEET_TYPES = [
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.spreadsheet",
  "text/csv",
];
const DOC_EXT = [".doc", ".docx", ".odt", ".rtf", ".txt", ".ppt", ".pptx", ".key", ".pages"];
const SHEET_EXT = [".xls", ".xlsx", ".ods", ".csv", ".numbers"];

function quoted(list: string[]): string {
  return list.map((t) => `'${t}'`).join(", ");
}
function extSql(list: string[]): string {
  return list.map((e) => `LOWER(a.filename) LIKE '%${e}'`).join(" OR ");
}

const IMAGE_SQL = "LOWER(a.content_type) LIKE 'image/%'";
const PDF_SQL = "(LOWER(a.content_type) = 'application/pdf' OR LOWER(a.filename) LIKE '%.pdf')";
const DOC_SQL = `(LOWER(a.content_type) IN (${quoted(DOC_TYPES)}) OR ${extSql(DOC_EXT)})`;
const SHEET_SQL = `(LOWER(a.content_type) IN (${quoted(SHEET_TYPES)}) OR ${extSql(SHEET_EXT)})`;

/** SQL condition on attachments `a` for one kind (empty for "all"). */
export function fileKindSql(kind: FileKind): string {
  switch (kind) {
    case "images":
      return IMAGE_SQL;
    case "pdfs":
      return PDF_SQL;
    case "documents":
      return `${DOC_SQL} AND NOT ${SHEET_SQL}`;
    case "spreadsheets":
      return SHEET_SQL;
    case "other":
      return `NOT (${IMAGE_SQL}) AND NOT ${PDF_SQL} AND NOT ${DOC_SQL} AND NOT ${SHEET_SQL}`;
    default:
      return "";
  }
}

/** Which kind a file is, for its icon (same rules as the filter). */
export function fileKindOf(contentType: string, filename: string): Exclude<FileKind, "all"> {
  const type = (contentType || "").toLowerCase();
  const name = (filename || "").toLowerCase();
  if (type.startsWith("image/")) return "images";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdfs";
  if (SHEET_TYPES.includes(type) || SHEET_EXT.some((e) => name.endsWith(e))) return "spreadsheets";
  if (DOC_TYPES.includes(type) || DOC_EXT.some((e) => name.endsWith(e))) return "documents";
  return "other";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1).replace(/\.0$/, "")} GB`;
}
