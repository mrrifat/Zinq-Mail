import { isZkEnabled, ZK_FEATURE_OFF } from "@/lib/crypto/zk";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { authenticateMcpBearer } from "@/lib/oauth/mcp-oauth";
import { MCP_TOOLS } from "@/lib/oauth/mcp-tools";
import { publicOrigin } from "@/lib/site/gate";
import { withCompanySignature } from "@/lib/mail/company-signature";
import { sendEmail } from "@/lib/mail/sender";
import { searchAutocompleteContacts } from "@/lib/contacts";
import { ensureDefaultCalendar } from "@/lib/dav/auth";
import { buildNewEvent, saveCalendar } from "@/lib/calendar/store";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);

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
      serverInfo: {
        name: "zinq-mail-mcp",
        title: "Zinq Mail",
        version: "1.1.0",
        icons: [
          { src: "https://zinqmail.com/mcp-icon.png", mimeType: "image/png", sizes: ["256x256"] },
        ],
      },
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
        if (isZkEnabled(db, principal.userId)) {
          return toolError(id, ZK_FEATURE_OFF);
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
        const signed = withCompanySignature(
          db,
          { id: principal.userId, name: principal.name, org_id: principal.orgId },
          {
            fromEmail: principal.email,
            textBody,
            htmlBody: `<p>${escapeHtml(textBody).replace(/\n/g, "<br/>")}</p>`,
            isReply: false,
          }
        );
        const res = await sendEmail({
          senderUserId: principal.userId,
          fromEmail: principal.email,
          fromName: principal.name,
          to,
          subject,
          ...signed,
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
        const file = buildNewEvent(
          {
            summary: summary.slice(0, 200),
            description: "",
            location: String(args.location || "").slice(0, 300),
            startAt: startDate.toISOString(),
            endAt: endDate.toISOString(),
            allDay: false,
          },
          principal
        );
        const saved = saveCalendar(db, { calendarId: cal.id, userId: principal.userId }, file);
        if (!saved) return toolError(id, "Those times aren't valid.");
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify({ eventId: saved.id }) }],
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
