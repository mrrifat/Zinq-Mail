import { NextResponse } from "next/server";
import { getDatabaseDriver, getDb } from "@/lib/db";

export async function GET() {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    return NextResponse.json({
      status: "ok",
      db: "connected",
      driver: getDatabaseDriver(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        detail: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 500 }
    );
  }
}
