export interface VCardContact {
  id: string;
  email: string;
  name: string;
  company?: string;
  phone?: string;
  notes?: string;
}

function escapeVCard(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function unescapeVCard(val: string): string {
  return val
    .replace(/\\n/gi, "\n")
    .replace(/\\;/g, ";")
    .replace(/\\,/g, ",")
    .replace(/\\\\/g, "\\");
}

export function contactToVCard(c: VCardContact): string {
  const fn = escapeVCard(c.name || c.email);
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `UID:${c.id}`,
    `FN:${fn}`,
    `N:${fn};;;;`,
    `EMAIL;TYPE=INTERNET:${c.email}`,
  ];
  if (c.company) lines.push(`ORG:${escapeVCard(c.company)}`);
  if (c.phone) lines.push(`TEL;TYPE=CELL:${escapeVCard(c.phone)}`);
  if (c.notes) lines.push(`NOTE:${escapeVCard(c.notes)}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

export function parseVCard(vcf: string): {
  uid?: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  notes: string;
} {
  const unfolded = vcf.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  let uid = "";
  let name = "";
  let email = "";
  let company = "";
  let phone = "";
  let notes = "";

  for (const line of lines) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const keyPart = line.slice(0, idx).toUpperCase();
    const key = keyPart.split(";")[0];
    const val = unescapeVCard(line.slice(idx + 1).trim());

    if (key === "UID") uid = val;
    else if (key === "FN" && !name) name = val;
    else if (key === "EMAIL" && !email) email = val.toLowerCase();
    else if (key === "ORG" && !company) company = val;
    else if (key === "TEL" && !phone) phone = val;
    else if (key === "NOTE" && !notes) notes = val;
  }

  return { uid: uid || undefined, name, email, company, phone, notes };
}
