import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const orgAliases = db
    .prepare(
      `SELECT id, address, type, targets
       FROM aliases
       WHERE org_id = ?
       ORDER BY address ASC`
    )
    .all(user.org_id || "org-default") as Array<{
    id: string;
    address: string;
    type: string;
    targets: string;
  }>;

  const userEmailLower = user.email.toLowerCase();
  const personalAliases = orgAliases.filter((row) => {
    try {
      const list = JSON.parse(row.targets || "[]") as string[];
      return list.some((t) => t.toLowerCase() === userEmailLower);
    } catch {
      return false;
    }
  });

  const sharedAliases = db
    .prepare(
      `SELECT a.id, a.address, a.type
       FROM shared_inbox_members sim
       JOIN aliases a ON a.id = sim.alias_id
       WHERE sim.user_id = ?
       ORDER BY a.address ASC`
    )
    .all(user.id) as Array<{ id: string; address: string; type: string }>;

  const seen = new Set<string>([user.email.toLowerCase()]);
  const addresses: Array<{
    id: string;
    address: string;
    kind: "primary" | "alias" | "shared";
    label: string;
  }> = [
    {
      id: "primary",
      address: user.email,
      kind: "primary",
      label: "Primary mailbox",
    },
  ];

  for (const row of [...personalAliases, ...sharedAliases]) {
    const lower = row.address.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    addresses.push({
      id: row.id,
      address: row.address,
      kind: (row.type === "shared" || row.type === "shared_inbox"
        ? "shared"
        : "alias") as "alias" | "shared",
      label:
        row.type === "shared" || row.type === "shared_inbox"
          ? "Shared inbox"
          : "Alias",
    });
  }

  return NextResponse.json({ addresses });
}
