"use client";

import { useEffect, useState } from "react";
import { KeyRound, Webhook, Terminal, Plus, Trash2, Copy, Check, Send, ShieldCheck, ExternalLink } from "lucide-react";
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

interface OAuthAppItem {
  id: string;
  client_id: string;
  client_name: string;
  scope: string;
  last_used_at: string;
  created_at: string;
}

export function SectionDevelopers() {
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [oauthApps, setOauthApps] = useState<OAuthAppItem[]>([]);
  const [keyName, setKeyName] = useState("");
  const [newRawKey, setNewRawKey] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [connectNotice, setConnectNotice] = useState("");
  const [testMsg, setTestMsg] = useState("");

  async function load() {
    const [devRes, appsRes] = await Promise.all([
      fetch("/api/settings/developer"),
      fetch("/api/oauth/apps"),
    ]);
    if (devRes.ok) {
      const d = await devRes.json();
      setApiKeys(d.apiKeys || []);
      setWebhooks(d.webhooks || []);
    }
    if (appsRes.ok) {
      const a = await appsRes.json();
      setOauthApps(a.apps || []);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/settings/developer").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/oauth/apps").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([d, a]) => {
        if (!active) return;
        if (d) {
          setApiKeys(d.apiKeys || []);
          setWebhooks(d.webhooks || []);
        }
        if (a) {
          setOauthApps(a.apps || []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function revokeOAuthApp(id: string) {
    await fetch(`/api/oauth/apps?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await load();
  }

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
  const mcpUrl = `${origin}/api/mcp`;

  const cursorConfigB64 =
    typeof window !== "undefined"
      ? window.btoa(JSON.stringify({ url: mcpUrl }))
      : "";
  const cursorInstallUrl = `cursor://anysphere.cursor-deeplink/mcp/install?name=zinq-mail&config=${encodeURIComponent(cursorConfigB64)}`;
  const vscodeInstallUrl = `vscode:mcp/install?${encodeURIComponent(
    JSON.stringify({ name: "zinq-mail", type: "http", url: mcpUrl })
  )}`;

  function copyAndOpen(url: string, label: string) {
    navigator.clipboard.writeText(mcpUrl);
    setConnectNotice(`MCP URL copied — paste it into ${label} to sign in with OAuth.`);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function copyMcpOnly(label: string) {
    navigator.clipboard.writeText(mcpUrl);
    setConnectNotice(`MCP URL copied — add "${mcpUrl}" in ${label} and sign in with OAuth.`);
  }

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
        description="Connect AI assistants (Claude, ChatGPT, Cursor, VS Code, Antigravity) to read, search, and send emails, search contacts, and create calendar events."
      >
        <div className="py-3 space-y-3.5 text-xs">
          <div className="space-y-2">
            <div className="font-semibold text-[11px] uppercase tracking-wider opacity-60">
              One-click connect
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => copyAndOpen("https://claude.ai/settings/connectors", "Claude Connectors")}
                className="flex items-center gap-2.5 rounded-xl border border-black/10 dark:border-white/15 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-[#D97757]" fill="currentColor" aria-hidden="true">
                  <path d="M12 2l2.1 6.4L20.5 6l-4.2 5.4L22 14l-6.4 1.6L18 22l-5.4-4.2L10 23l-.6-6.6L3 18l4.2-5.4L2 10l6.4-1.6L6 2l5.4 4.2L12 2z" />
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold flex items-center gap-1">
                    Claude <ExternalLink className="w-3 h-3 opacity-50" />
                  </div>
                  <div className="text-[10px] opacity-60 truncate">Copy &amp; open</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => copyAndOpen("https://chatgpt.com/#settings/Connectors", "ChatGPT Connectors")}
                className="flex items-center gap-2.5 rounded-xl border border-black/10 dark:border-white/15 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M12 3a4.5 4.5 0 0 1 4.2 2.9 4.5 4.5 0 0 1 3.3 6.1 4.5 4.5 0 0 1-1.9 6.6 4.5 4.5 0 0 1-6.9 1.4A4.5 4.5 0 0 1 4.5 17a4.5 4.5 0 0 1 0-6.4A4.5 4.5 0 0 1 7.8 4.9 4.5 4.5 0 0 1 12 3z" />
                  <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold flex items-center gap-1">
                    ChatGPT <ExternalLink className="w-3 h-3 opacity-50" />
                  </div>
                  <div className="text-[10px] opacity-60 truncate">Copy &amp; open</div>
                </div>
              </button>

              <a
                href={cursorInstallUrl}
                className="flex items-center gap-2.5 rounded-xl border border-black/10 dark:border-white/15 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="currentColor" aria-hidden="true">
                  <path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3l6.8 3.8L12 12 5.2 8.1 12 4.3zm-7 5.5l6 3.4v6.5l-6-3.3V9.8zm8 9.9v-6.5l6-3.4v6.6l-6 3.3z" />
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Cursor</div>
                  <div className="text-[10px] opacity-60 truncate">1-click install</div>
                </div>
              </a>

              <a
                href={vscodeInstallUrl}
                className="flex items-center gap-2.5 rounded-xl border border-black/10 dark:border-white/15 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-sky-500" fill="currentColor" aria-hidden="true">
                  <path d="M17.5 2L8 10.5 3.8 7.3 2 8.5l4.3 3.5L2 15.5l1.8 1.2L8 13.5 17.5 22l4.5-2.2V4.2L17.5 2zm0 4.6v10.8L11 12l6.5-5.4z" />
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">VS Code</div>
                  <div className="text-[10px] opacity-60 truncate">1-click install</div>
                </div>
              </a>

              <button
                type="button"
                onClick={() => copyMcpOnly("Antigravity")}
                className="flex items-center gap-2.5 rounded-xl border border-black/10 dark:border-white/15 px-3 py-2.5 text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-indigo-500" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 3L4 20l8-4 8 4L12 3z" />
                </svg>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">Antigravity</div>
                  <div className="text-[10px] opacity-60 truncate">Copy MCP URL</div>
                </div>
              </button>
            </div>
            {connectNotice && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                {connectNotice}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 font-semibold pt-1">
            <Terminal className="w-3.5 h-3.5" />
            MCP Server URL (OAuth enabled):
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg bg-black/5 dark:bg-white/5 p-2.5 font-mono text-[11px] break-all">
              {mcpUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(mcpUrl);
                setCopiedMcp(true);
                setTimeout(() => setCopiedMcp(false), 2000);
              }}
              className="p-2 rounded-lg border border-black/10 dark:border-white/15 shrink-0"
              title="Copy MCP URL"
            >
              {copiedMcp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          <p className="text-[11px] opacity-75">
            Paste this URL into any MCP client — it will automatically prompt you to sign in with your Zinq Mail account via OAuth.
          </p>

          {oauthApps.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="font-semibold text-[11px] uppercase tracking-wider opacity-60">
                Connected OAuth Apps
              </div>
              <div className="divide-y divide-black/5 dark:divide-white/5">
                {oauthApps.map((app) => (
                  <div key={app.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span className="font-semibold truncate">{app.client_name}</span>
                      <span className="text-[11px] opacity-60 truncate">
                        {app.scope}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void revokeOAuthApp(app.id)}
                      className="text-red-600 hover:underline text-xs shrink-0"
                    >
                      Disconnect
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <details className="pt-1">
            <summary className="cursor-pointer text-[11px] font-medium opacity-75 hover:opacity-100">
              Or connect manually with an API key
            </summary>
            <pre className="mt-2 rounded-lg bg-black/5 dark:bg-white/5 p-2.5 font-mono text-[11px] overflow-x-auto">
{`{
  "mcpServers": {
    "zinq-mail": {
      "url": "${origin}/api/mcp",
      "headers": { "Authorization": "Bearer zq_live_YOUR_KEY" }
    }
  }
}`}
            </pre>
          </details>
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
