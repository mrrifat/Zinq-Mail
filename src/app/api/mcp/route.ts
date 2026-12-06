import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { authenticateApiKey } from "@/lib/api/keys";
import { sendEmail } from "@/lib/mail/sender";
import { searchAutocompleteContacts } from "@/lib/contacts";
import { ensureDefaultCalendar } from "@/lib/dav/auth";

const MCP_TOOLS = [
  {
    name: "list_messages",
    description: "List recent emails from a mailbox folder (inbox, sent, drafts, snoozed).",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", default: "inbox" },
        limit: { type: "number", default: 10 },
      },
    },
  },
  {
    name: "send_email",
    description: "Send an email from the authenticated Zinq Mail account.",
    inputSchema: {
      type: "object",
      required: ["to", "subject", "textBody"],
      properties: {
        to: { type: "array", items: { type: "string" } },
        subject: { type: "string" },
        textBody: { type: "string" },
      },
    },
  },
  {
    name: "search_contacts",
    description: "Search the user's contacts and address book.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", default: "" },
      },
    },
  },
  {
    name: "create_calendar_event",
    description: "Create a calendar event synced via CalDAV.",
    inputSchema: {
      type: "object",
      required: ["summary", "startAt", "endAt"],
      properties: {
        summary: { type: "string" },
        startAt: { type: "string" },
        endAt: { type: "string" },
        location: { type: "string" },
      },
    },
  },
];

export async function POST(req: NextRequest) {
  const principal = authenticateApiKey(req);
  if (!principal) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Unauthorized: Bearer zq_live_... API key required" },
      },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0" || !body.method) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: body?.id ?? null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
      },
      { status: 400 }
    );
  }

  const { id = null, method, params = {} } = body as {
    id?: string | number | null;
    method: string;
    params?: Record<string, unknown>;
  };

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "zinq-mail-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const toolName = String(params.name || "");
    const args = (params.arguments || {}) as Record<string, unknown>;
    const db = getDb();

    if (toolName === "list_messages") {
      const folder = String(args.folder || "inbox");
      const limit = Math.min(50, Math.max(1, Number(args.limit || 10) || 10));
      const rows = db
        .prepare(
          "SELECT id, from_email, subject, snippet, created_at FROM messages WHERE user_id = ? AND folder = ? ORDER BY created_at DESC LIMIT ?"
        )
        .all(principal.userId, folder, limit);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] },
      });
    }

    if (toolName === "send_email") {
      const to = Array.isArray(args.to) ? args.to.map(String) : [];
      const subject = String(args.subject || "(No subject)");
      const textBody = String(args.textBody || "");
      const res = await sendEmail({
        senderUserId: principal.userId,
        fromEmail: principal.email,
        fromName: principal.name,
        to,
        subject,
        textBody,
        htmlBody: `<p>${textBody.replace(/\n/g, "<br/>")}</p>`,
      });
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(res) }] },
      });
    }

    if (toolName === "search_contacts") {
      const results = searchAutocompleteContacts(
        principal.userId,
        principal.orgId,
        String(args.query || ""),
        15
      );
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(results, null, 2) }] },
      });
    }

    if (toolName === "create_calendar_event") {
      const cal = ensureDefaultCalendar(principal.userId);
      const evId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO calendar_events (id, calendar_id, user_id, uid, summary, location, start_at, end_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        evId,
        cal.id,
        principal.userId,
        `${evId}@zinq.local`,
        String(args.summary || "Meeting"),
        String(args.location || ""),
        new Date(String(args.startAt)).toISOString(),
        new Date(String(args.endAt)).toISOString()
      );
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify({ eventId: evId }) }] },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` },
    });
  }

  return NextResponse.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}
