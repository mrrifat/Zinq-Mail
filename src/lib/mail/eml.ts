/** A safe file name for a downloaded message: the subject, cleaned, plus .eml. */
export function emlFilename(subject: string | null | undefined): string {
  const base = (subject || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, "");
  return `${base || "message"}.eml`;
}
