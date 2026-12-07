"use client";

import { useEffect, useState } from "react";
import { KeyRound, Webhook, Terminal, Plus, Trash2, Copy, Check, Send } from "lucide-react";
import { SectionHeader, SettingCard } from "./SettingsUi";

interface ApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string;
  created_at: string;
}

interface WebhookItem {
  id: string;
  url: string;
  events_json: string;
  last_status: number;
  last_triggered_at: string;
}

export function SectionDevelopers() {
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [keyName, setKeyName] = useState("");
  const [newRawKey, setNewRawKey] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [testMsg, setTestMsg] = useState("");

  async function load() {
    const res = await fetch("/api/settings/developer");
    if (res.ok) {
      const d = await res.json();
      setApiKeys(d.apiKeys || []);
      setWebhooks(d.webhooks || []);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/settings/developer")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (active && d) {
          setApiKeys(d.apiKeys || []);
          setWebhooks(d.webhooks || []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    if (!keyName.trim()) return;
    const res = await fetch("/api/settings/developer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "api_key", name: keyName.trim() }),
    });
    if (res.ok) {
      const d = await res.json();
      setNewRawKey(d.rawKey || "");
      setKeyName("");
      await load();
    }
  }

  async function revokeKey(id: string) {
    await fetch(`/api/settings/developer?kind=api_key&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  async function createWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!webhookUrl.trim()) return;
    const res = await fetch("/api/settings/developer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "webhook",
        url: webhookUrl.trim(),
        events: ["message.received", "message.sent"],
      }),
    });
    if (res.ok) {
      const d = await res.json();
      setNewSecret(d.secret || "");
      setWebhookUrl("");
      await load();
    }
  }

  async function deleteWebhook(id: string) {
    await fetch(`/api/settings/developer?kind=webhook&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  async function testWebhooks() {
    setTestMsg("");
    const res = await fetch("/api/settings/developer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "test_webhook" }),
    });
    if (res.ok) {
      const d = await res.json();
      setTestMsg(`Delivered test event to ${d.delivered} endpoint(s).`);
      await load();
    }
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  return (
    <div className="space-y-5">
      <SectionHeader
        title="API, MCP & Webhooks"
        description="Connect external apps, AI agents (MCP), and automation pipelines to your Zinq Mail account."
      />

      <SettingCard
        title="Public REST API Keys"
        description="Authenticate requests to /api/v1/messages, /api/v1/contacts, and /api/mcp using Authorization: Bearer <key>."
      >
        <form onSubmit={createKey} className="py-3 flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Key name (e.g. Zapier or Cursor MCP)"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="flex-1 min-w-[200px] rounded-lg border px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={!keyName.trim()}
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Generate API key
          </button>
        </form>

        {newRawKey && (
          <div className="mb-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs space-y-1.5">
            <div className="font-semibold text-emerald-800 dark:text-emerald-200">
              Copy your new API key now — it won&apos;t be shown again:
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono break-all">{newRawKey}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(newRawKey);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="p-1.5 rounded border border-emerald-300 dark:border-emerald-700"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-black/5 dark:divide-white/5">
          {apiKeys.map((k) => (
            <div key={k.id} className="py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 opacity-60" />
                <span className="font-semibold">{k.name}</span>
                <code className="font-mono opacity-70">{k.key_prefix}...</code>
              </div>
              <button
                type="button"
                onClick={() => void revokeKey(k.id)}
                className="text-red-600 hover:underline text-xs"
              >
                Revoke
              </button>
            </div>
          ))}
        </div>
      </SettingCard>

      <SettingCard
        title="Model Context Protocol (MCP) Server"
        description="Connect AI assistants (Claude, Cursor, Antigravity) to list messages, send email, search contacts, and create calendar events."
      >
        <div className="py-3 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Terminal className="w-3.5 h-3.5" />
            Streamable HTTP JSON-RPC Endpoint:
          </div>
          <code className="block rounded-lg bg-black/5 dark:bg-white/5 p-2.5 font-mono text-[11px] break-all">
            {origin}/api/mcp
          </code>
          <pre className="rounded-lg bg-black/5 dark:bg-white/5 p-2.5 font-mono text-[11px] overflow-x-auto">
{`{
  "mcpServers": {
    "zinq-mail": {
      "url": "${origin}/api/mcp",
      "headers": { "Authorization": "Bearer zq_live_YOUR_KEY" }
    }
  }
}`}
          </pre>
        </div>
      </SettingCard>

      <SettingCard
        title="Webhooks"
        description="Receive HMAC-SHA256 signed POST notifications when emails are received or sent."
      >
        <form onSubmit={createWebhook} className="py-3 flex flex-wrap gap-2">
          <input
            type="url"
            required
            placeholder="https://your-app.example.com/webhooks/zinq"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="flex-1 min-w-[220px] rounded-lg border px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            style={{
              backgroundColor: "var(--env-accent)",
              color: "var(--env-on-accent)",
            }}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
          >
            <Webhook className="w-3.5 h-3.5" />
            Add webhook
          </button>
          {webhooks.length > 0 && (
            <button
              type="button"
              onClick={() => void testWebhooks()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 dark:border-white/15 px-3 py-1.5 text-xs font-medium"
            >
              <Send className="w-3.5 h-3.5" />
              Test
            </button>
          )}
        </form>

        {newSecret && (
          <div className="mb-2 text-xs font-mono text-copper-700 dark:text-copper-400 break-all">
            Signing secret: {newSecret}
          </div>
        )}
        {testMsg && <p className="text-xs text-emerald-600 mb-2">{testMsg}</p>}

        <div className="divide-y divide-black/5 dark:divide-white/5">
          {webhooks.map((wh) => (
            <div key={wh.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-mono truncate">{wh.url}</div>
                <div className="text-[11px] opacity-60">
                  Last status: {wh.last_status || "Never triggered"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void deleteWebhook(wh.id)}
                className="p-1.5 rounded text-red-600 hover:bg-red-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </SettingCard>
    </div>
  );
}
