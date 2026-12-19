// Tools exposed by the Zinq Mail MCP server (/api/mcp). Every tool needs a title and
// explicit readOnlyHint, destructiveHint and openWorldHint values: the Claude and
// ChatGPT directories check them, and tests/mcp-tools.test.ts enforces it.
export const MCP_TOOLS = [
  {
    name: "list_messages",
    title: "List Messages",
    description: "Lists the most recent emails in one folder of the signed-in user's Zinq Mail mailbox, newest first. Use it to see what arrived or was sent recently. Supports the inbox, sent, drafts and snoozed folders and returns up to 50 messages with sender, subject, preview and read status, not full bodies (use read_message for those).",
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
    description: "Reads one email from the signed-in user's mailbox by its ID and returns the sender, recipients, subject, date and plain-text body. Use it after list_messages or search_messages to open a specific message. Only messages owned by the user can be read; attachments are not returned.",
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
    description: "Searches the signed-in user's emails for text in the subject, sender name or address, or message preview, newest first. Use it to find a specific message or conversation. Trash is excluded, the full body is not searched, and up to 50 results are returned.",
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
    description: "Sends a plain-text email from the signed-in user's own Zinq Mail address to the given recipients. The email is delivered immediately to real people and cannot be unsent, so only use it when the user has asked to send and approved the recipients, subject and text. It does not support attachments, CC or BCC.",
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
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "search_contacts",
    title: "Search Contacts",
    description: "Finds people in the signed-in user's contacts and address book whose name, email address or company contains the query. Use it to look up an email address before sending. Returns up to 15 matches with names and email addresses.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", default: "", description: "Part of a name, email address or company to search for." },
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
    description: "Creates a new event in the signed-in user's default Zinq Mail calendar, which syncs to their devices via CalDAV. Use it when the user asks to add a meeting or reminder. Requires a title and ISO 8601 start and end times (end after start); it does not invite other people.",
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
