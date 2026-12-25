import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { searchAutocompleteContacts } from "@/lib/contacts";
import { listContactGroups } from "@/lib/contact-groups";
import { getErrorT } from "@/lib/i18n-errors";

export async function GET(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const autocomplete = searchParams.get("autocomplete") === "1";

  if (autocomplete) {
    const suggestions = searchAutocompleteContacts(
      user.id,
      user.org_id || "",
      q,
      10
    );
    // Groups come first: picking one fills in all its addresses.
    const groups = q
      ? listContactGroups(getDb(), user.id, q).map((g) => ({
          email: `group:${g.id}`,
          name: g.name,
          source: "group" as const,
          members: g.emails,
        }))
      : [];
    return NextResponse.json({ suggestions: [...groups, ...suggestions] });
  }

  const db = getDb();
  const contacts = q
    ? db
        .prepare(
          `SELECT * FROM contacts
           WHERE user_id = ? AND (LOWER(email) LIKE ? OR LOWER(name) LIKE ? OR LOWER(company) LIKE ?)
           ORDER BY is_favorite DESC, name ASC, email ASC`
        )
        .all(
          user.id,
          `%${q.toLowerCase()}%`,
          `%${q.toLowerCase()}%`,
          `%${q.toLowerCase()}%`
        )
    : db
        .prepare(
          `SELECT * FROM contacts
           WHERE user_id = ?
           ORDER BY is_favorite DESC, name ASC, email ASC`
        )
        .all(user.id);

  return NextResponse.json({ contacts });
}

const createContactSchema = z.object({
  email: z.string().email(),
  name: z.string().max(120).default(""),
  company: z.string().max(120).default(""),
  phone: z.string().max(40).default(""),
  notes: z.string().max(2000).default(""),
  is_favorite: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const tErr = await getErrorT();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: tErr("unauthorized") }, { status: 401 });
  }

  const body = await req.json();
  const parsed = createContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid contact" },
      { status: 400 }
    );
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const now = new Date().toISOString();

  const existing = db
    .prepare("SELECT id FROM contacts WHERE user_id = ? AND email = ?")
    .get(user.id, email) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE contacts
       SET name = ?, company = ?, phone = ?, notes = ?, is_favorite = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.name.trim(),
      parsed.data.company.trim(),
      parsed.data.phone.trim(),
      parsed.data.notes.trim(),
      parsed.data.is_favorite ? 1 : 0,
      now,
      existing.id,
      user.id
    );
    const updated = db
      .prepare("SELECT * FROM contacts WHERE id = ?")
      .get(existing.id);
    return NextResponse.json({ contact: updated });
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO contacts (id, user_id, email, name, company, phone, notes, is_favorite, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    email,
    parsed.data.name.trim(),
    parsed.data.company.trim(),
    parsed.data.phone.trim(),
    parsed.data.notes.trim(),
    parsed.data.is_favorite ? 1 : 0,
    now,
    now
  );

  const created = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
  return NextResponse.json({ contact: created }, { status: 201 });
}
