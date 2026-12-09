import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { authenticateMcpBearer } from "@/lib/oauth/mcp-oauth";
import { publicOrigin } from "@/lib/site/gate";
import { sendEmail } from "@/lib/mail/sender";
import { searchAutocompleteContacts } from "@/lib/contacts";
import { ensureDefaultCalendar } from "@/lib/dav/auth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);

const MCP_TOOLS = [
  {
    name: "list_messages",
    title: "List Messages",
    description: "List recent emails from a mailbox folder (inbox, sent, drafts, snoozed).",
    inputSchema: {
      type: "object",
      properties: {
        folder: {
          type: "string",
          default: "inbox",
          description: "Mailbox folder to list (inbox, sent, drafts, snoozed).",
        },
        limit: {
          type: "number",
          default: 10,
          description: "Maximum number of messages to return (1-50).",
        },
      },
    },
    annotations: {
      title: "List Messages",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "read_message",
    title: "Read Message",
    description: "Read the full content of an email message by its ID.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Message ID from list_messages or search_messages." },
      },
    },
    annotations: {
      title: "Read Message",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "search_messages",
    title: "Search Messages",
    description: "Search emails by subject, sender, or snippet text.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", description: "Search query text." },
        limit: {
          type: "number",
          default: 10,
          description: "Maximum number of matching messages to return (1-50).",
        },
      },
    },
    annotations: {
      title: "Search Messages",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "send_email",
    title: "Send Email",
    description: "Send an email from the authenticated Zinq Mail account.",
    inputSchema: {
      type: "object",
      required: ["to", "subject", "textBody"],
      properties: {
        to: {
          type: "array",
          items: { type: "string" },
          description: "List of recipient email addresses.",
        },
        subject: { type: "string", description: "Email subject line." },
        textBody: { type: "string", description: "Plain-text email body." },
      },
    },
    annotations: {
      title: "Send Email",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "search_contacts",
    title: "Search Contacts",
    description: "Search the user's contacts and address book.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", default: "", description: "Name or email prefix to search." },
      },
    },
    annotations: {
      title: "Search Contacts",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "create_calendar_event",
    title: "Create Calendar Event",
    description: "Create a calendar event synced via CalDAV.",
    inputSchema: {
      type: "object",
      required: ["summary", "startAt", "endAt"],
      properties: {
        summary: { type: "string", description: "Event title or summary." },
        startAt: { type: "string", description: "Event start time in ISO 8601 format." },
        endAt: { type: "string", description: "Event end time in ISO 8601 format." },
        location: { type: "string", description: "Optional event location." },
      },
    },
    annotations: {
      title: "Create Calendar Event",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

function unauthorizedResponse(req: NextRequest) {
  const origin = publicOrigin(req);
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32001,
        message: "Unauthorized: OAuth Bearer token or API key required",
      },
    },
    {
      status: 401,
      headers: {
        ...CORS_HEADERS,
        "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      },
    }
  );
}

function jsonRpcResult(id: string | number | null, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id, result }, { headers: CORS_HEADERS });
}

function jsonRpcError(id: string | number | null, code: number, message: string, status = 200) {
  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code, message } },
    { status, headers: CORS_HEADERS }
  );
}

function toolError(id: string | number | null, message: string) {
  return jsonRpcResult(id, {
    content: [{ type: "text", text: message }],
    isError: true,
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const principal = authenticateMcpBearer(req);
  if (!principal) {
    return unauthorizedResponse(req);
  }
  return new NextResponse(null, {
    status: 405,
    headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS" },
  });
}

export async function DELETE(req: NextRequest) {
  const principal = authenticateMcpBearer(req);
  if (!principal) {
    return unauthorizedResponse(req);
  }
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const principal = authenticateMcpBearer(req);
  if (!principal) {
    return unauthorizedResponse(req);
  }

  const body = await req.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0" || !body.method) {
    return jsonRpcError(body?.id ?? null, -32600, "Invalid JSON-RPC 2.0 request", 400);
  }

  const { id, method, params = {} } = body as {
    id?: string | number | null;
    method: string;
    params?: Record<string, unknown>;
  };

  // JSON-RPC notifications (no id) return 202 Accepted per MCP Streamable HTTP spec
  if (id === undefined || method.startsWith("notifications/")) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "initialize") {
    const requestedVersion =
      typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
      ? requestedVersion
      : "2025-03-26";
    return jsonRpcResult(id, {
      protocolVersion,
      serverInfo: { name: "zinq-mail-mcp", version: "1.1.0" },
      capabilities: { tools: {} },
    });
  }

  if (method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const toolName = String(params.name || "");
    const args = (params.arguments || {}) as Record<string, unknown>;
    const db = getDb();
    const hasScope = (scope: string) => principal.scopes.includes(scope);

    try {
      if (toolName === "list_messages") {
        if (!hasScope("mail:read")) {
          return jsonRpcError(id, -32003, "Missing required scope: mail:read");
        }
        const folder = String(args.folder || "inbox");
        const limit = Math.min(50, Math.max(1, Number(args.limit || 10) || 10));
        const rows = db
          .prepare(
            "SELECT id, from_email, from_name, subject, snippet, is_read, created_at FROM messages WHERE user_id = ? AND folder = ? ORDER BY created_at DESC LIMIT ?"
          )
          .all(principal.userId, folder, limit);
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        });
      }

      if (toolName === "read_message") {
        if (!hasScope("mail:read")) {
          return jsonRpcError(id, -32003, "Missing required scope: mail:read");
        }
        const msgId = String(args.id || "").trim();
        if (!msgId) {
          return toolError(id, "Message ID is required.");
        }
        const row = db
          .prepare(
            `SELECT id, thread_id, folder, from_email, from_name, to_emails, cc_emails, subject, text_body, created_at
             FROM messages WHERE id = ? AND user_id = ?`
          )
          .get(msgId, principal.userId) as Record<string, unknown> | undefined;
        if (!row) {
          return toolError(id, "Message not found.");
        }
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(row, null, 2) }],
        });
      }

      if (toolName === "search_messages") {
        if (!hasScope("mail:read")) {
          return jsonRpcError(id, -32003, "Missing required scope: mail:read");
        }
        const q = String(args.query || "").trim().toLowerCase();
        if (!q) {
          return toolError(id, "Search query is required.");
        }
        const limit = Math.min(50, Math.max(1, Number(args.limit || 10) || 10));
        const pattern = `%${q}%`;
        const rows = db
          .prepare(
            `SELECT id, folder, from_email, from_name, subject, snippet, created_at
             FROM messages
             WHERE user_id = ? AND folder != 'trash' AND (
               LOWER(subject) LIKE ? OR LOWER(from_email) LIKE ? OR LOWER(from_name) LIKE ? OR LOWER(snippet) LIKE ?
             )
             ORDER BY created_at DESC
             LIMIT ?`
          )
          .all(principal.userId, pattern, pattern, pattern, pattern, limit);
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
        });
      }

      if (toolName === "send_email") {
        if (!hasScope("mail:send")) {
          return jsonRpcError(id, -32003, "Missing required scope: mail:send");
        }
        const to = Array.isArray(args.to) ? args.to.map((v) => String(v).trim()).filter(Boolean) : [];
        if (to.length === 0) {
          return toolError(id, "At least one recipient email address is required in 'to'.");
        }
        const subject = String(args.subject || "(No subject)");
        const textBody = String(args.textBody || "");
        const res = await sendEmail({
          senderUserId: principal.userId,
          fromEmail: principal.email,
          fromName: principal.name,
          to,
          subject,
          textBody,
          htmlBody: `<p>${escapeHtml(textBody).replace(/\n/g, "<br/>")}</p>`,
        });
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(res) }],
        });
      }

      if (toolName === "search_contacts") {
        if (!hasScope("contacts:read")) {
          return jsonRpcError(id, -32003, "Missing required scope: contacts:read");
        }
        const results = searchAutocompleteContacts(
          principal.userId,
          principal.orgId,
          String(args.query || ""),
          15
        );
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
        });
      }

      if (toolName === "create_calendar_event") {
        if (!hasScope("calendar:write")) {
          return jsonRpcError(id, -32003, "Missing required scope: calendar:write");
        }
        const summary = String(args.summary || "").trim();
        if (!summary) {
          return toolError(id, "Event summary is required.");
        }
        const startDate = new Date(String(args.startAt || ""));
        const endDate = new Date(String(args.endAt || ""));
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
          return toolError(id, "Invalid startAt or endAt date; expected ISO 8601 format.");
        }
        if (endDate <= startDate) {
          return toolError(id, "Event endAt must be after startAt.");
        }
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
          summary,
          String(args.location || ""),
          startDate.toISOString(),
          endDate.toISOString()
        );
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify({ eventId: evId }) }],
        });
      }

      return jsonRpcError(id, -32601, `Unknown tool: ${toolName}`);
    } catch (err) {
      console.error("[MCP] tools/call error:", toolName, err);
      return toolError(id, `Failed to execute tool "${toolName}".`);
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}
