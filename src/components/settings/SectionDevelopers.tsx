"use client";

import { useEffect, useState } from "react";
import {
  KeyRound,
  Webhook,
  Plus,
  Trash2,
  Copy,
  Check,
  Send,
  ShieldCheck,
  ArrowUpRight,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { ActionButton, SectionHeader, SettingCard } from "./SettingsUi";
import {
  AntigravityIcon,
  ClaudeIcon,
  CursorIcon,
  OpenAiIcon,
  VsCodeIcon,
} from "./McpClientIcons";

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
    setConnectNotice(`MCP URL copied — add "${mcpUrl}" in ${label} to sign in with OAuth.`);
  }

  function copyAntigravityConfig() {
    const cfg = JSON.stringify(
      { mcpServers: { "zinq-mail": { serverUrl: mcpUrl } } },
      null,
      2
    );
    navigator.clipboard.writeText(cfg);
    setConnectNotice(
      "Antigravity mcp_config.json snippet copied — paste into Settings → Manage MCP Servers (View raw config)."
    );
  }

  const tileBaseClass =
    "group flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left shadow-2xs transition-all hover:bg-[var(--env-row-hover)] hover:border-[var(--env-accent)]/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--env-accent)]";

  return (
    <div className="space-y-5">
      <SectionHeader
        title="API, MCP & Webhooks"
        description="Connect external apps, AI assistants over MCP, and automation pipelines to your Zinq Mail account."
      />

      <SettingCard
        title="Public REST API Keys"
        description="Authenticate requests to /api/v1/messages, /api/v1/contacts, and /api/mcp using Authorization: Bearer <key>."
      >
        <div className="py-3 first:pt-0 space-y-3">
          <form onSubmit={createKey} className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Key name (e.g. Zapier or CI script)"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="flex-1 min-w-[200px] h-9 rounded-lg border px-3 text-[13px] text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
            />
            <ActionButton
              type="submit"
              variant="primary"
              disabled={!keyName.trim()}
            >
              <Plus className="w-3.5 h-3.5" />
              Generate API key
            </ActionButton>
          </form>

          {newRawKey && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                Copy your new API key now — it won&apos;t be shown again:
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 font-mono text-[12px] text-[#11151B] dark:text-[#EEF1EA] break-all">
                  {newRawKey}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(newRawKey);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/10 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="py-3 last:pb-0">
          {apiKeys.length === 0 ? (
            <p className="text-xs text-[var(--env-muted)]">
              No API keys yet. Create one above to authenticate REST API requests.
            </p>
          ) : (
            <div className="divide-y divide-[var(--env-card-border)]">
              {apiKeys.map((k) => (
                <div key={k.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--env-muted)] shrink-0" />
                    <span className="font-medium text-[#11151B] dark:text-[#EEF1EA] truncate">
                      {k.name}
                    </span>
                    <code className="rounded px-1.5 py-0.5 font-mono text-[11px] bg-black/[0.04] dark:bg-white/[0.06] text-[var(--env-muted)]">
                      {k.key_prefix}...
                    </code>
                  </div>
                  <ActionButton
                    variant="danger"
                    size="sm"
                    onClick={() => void revokeKey(k.id)}
                    className="shrink-0"
                  >
                    Revoke
                  </ActionButton>
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingCard>

      <SettingCard
        title="Model Context Protocol (MCP) Server"
        description="Connect AI assistants to read, search, and send emails, search contacts, and create calendar events."
      >
        <div className="py-3 first:pt-0 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#11151B] dark:text-[#EEF1EA]">
              Connect an AI client
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              OAuth 2.1 + PKCE
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => copyAndOpen("https://claude.ai/settings/connectors", "Claude Connectors")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={`${tileBaseClass} cursor-pointer`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D97757]/12 text-[#D97757]">
                <ClaudeIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  Claude
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  Copy URL &amp; open Connectors
                </div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </button>

            <button
              type="button"
              onClick={() => copyAndOpen("https://chatgpt.com/#settings/Connectors", "ChatGPT Connectors")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={`${tileBaseClass} cursor-pointer`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-[#10A37F]">
                <OpenAiIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  ChatGPT
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  Copy URL &amp; open Connectors
                </div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </button>

            <a
              href={cursorInstallUrl}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={tileBaseClass}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/[0.06] dark:bg-white/[0.08] text-[#11151B] dark:text-[#EEF1EA]">
                <CursorIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  Cursor
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  One-click deep link install
                </div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </a>

            <a
              href={vscodeInstallUrl}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={tileBaseClass}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#007ACC]/12 text-[#007ACC]">
                <VsCodeIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  VS Code
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  One-click deep link install
                </div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </a>

            <button
              type="button"
              onClick={copyAntigravityConfig}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={`${tileBaseClass} cursor-pointer`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10">
                <AntigravityIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  Antigravity
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  Copy mcp_config.json
                </div>
              </div>
              <Copy className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </button>

            <button
              type="button"
              onClick={() => copyMcpOnly("your MCP client")}
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className={`${tileBaseClass} cursor-pointer`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/[0.06] dark:bg-white/[0.08] text-[var(--env-muted)]">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#11151B] dark:text-[#EEF1EA]">
                  Other MCP client
                </div>
                <div className="text-[11px] text-[var(--env-muted)] truncate">
                  Copy URL for OAuth discovery
                </div>
              </div>
              <Copy className="w-3.5 h-3.5 text-[var(--env-muted)] opacity-60 group-hover:opacity-100 shrink-0 transition-opacity" />
            </button>
          </div>

          {connectNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{connectNotice}</span>
            </div>
          )}
        </div>

        <div className="py-3.5 space-y-2">
          <div className="text-xs font-medium text-[#11151B] dark:text-[#EEF1EA]">
            MCP Endpoint URL
          </div>
          <div
            style={{
              backgroundColor: "var(--env-canvas-bg)",
              borderColor: "var(--env-card-border)",
            }}
            className="flex items-center gap-2 rounded-xl border pl-3 pr-1.5 py-1.5"
          >
            <code className="flex-1 font-mono text-[12px] text-[#11151B] dark:text-[#EEF1EA] truncate select-all">
              {mcpUrl}
            </code>
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(mcpUrl);
                setCopiedMcp(true);
                setTimeout(() => setCopiedMcp(false), 2000);
              }}
              className="shrink-0"
              title="Copy MCP URL"
            >
              {copiedMcp ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[var(--env-muted)]" />
                  <span>Copy</span>
                </>
              )}
            </ActionButton>
          </div>
          <p className="text-xs text-[var(--env-muted)]">
            Paste this URL into any OAuth-enabled MCP client to sign in with your Zinq Mail account.
          </p>
        </div>

        {oauthApps.length > 0 && (
          <div className="py-3.5 space-y-2">
            <div className="text-xs font-medium text-[#11151B] dark:text-[#EEF1EA]">
              Connected OAuth Apps
            </div>
            <div className="divide-y divide-[var(--env-card-border)]">
              {oauthApps.map((app) => (
                <div key={app.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="font-medium text-[#11151B] dark:text-[#EEF1EA] truncate">
                      {app.client_name}
                    </span>
                    <span className="text-[11px] text-[var(--env-muted)] truncate">
                      {app.scope}
                    </span>
                  </div>
                  <ActionButton
                    variant="danger"
                    size="sm"
                    onClick={() => void revokeOAuthApp(app.id)}
                    className="shrink-0"
                  >
                    Disconnect
                  </ActionButton>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="py-3 last:pb-0">
          <details className="group">
            <summary className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-medium text-[var(--env-muted)] hover:text-[#11151B] dark:hover:text-[#EEF1EA] list-none select-none">
              <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
              Manual configuration with an API key
            </summary>
            <pre
              style={{
                backgroundColor: "var(--env-canvas-bg)",
                borderColor: "var(--env-card-border)",
              }}
              className="mt-2.5 rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed text-[#11151B] dark:text-[#EEF1EA] overflow-x-auto"
            >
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
        <div className="py-3 first:pt-0 space-y-3">
          <form onSubmit={createWebhook} className="flex flex-wrap gap-2">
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
              className="flex-1 min-w-[220px] h-9 rounded-lg border px-3 text-[13px] text-[#11151B] dark:text-[#EEF1EA] placeholder:text-[var(--env-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--env-accent)]"
            />
            <ActionButton type="submit" variant="primary">
              <Webhook className="w-3.5 h-3.5" />
              Add webhook
            </ActionButton>
            {webhooks.length > 0 && (
              <ActionButton
                variant="secondary"
                onClick={() => void testWebhooks()}
              >
                <Send className="w-3.5 h-3.5" />
                Test
              </ActionButton>
            )}
          </form>

          {newSecret && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-mono text-emerald-800 dark:text-emerald-200 break-all">
              Signing secret: {newSecret}
            </div>
          )}
          {testMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{testMsg}</p>}
        </div>

        <div className="py-3 last:pb-0">
          {webhooks.length === 0 ? (
            <p className="text-xs text-[var(--env-muted)]">
              No webhooks configured yet. Add an HTTPS endpoint above to receive delivery events.
            </p>
          ) : (
            <div className="divide-y divide-[var(--env-card-border)]">
              {webhooks.map((wh) => (
                <div key={wh.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-[#11151B] dark:text-[#EEF1EA] truncate">
                      {wh.url}
                    </div>
                    <div className="text-[11px] text-[var(--env-muted)] mt-0.5">
                      Last status: {wh.last_status || "Never triggered"}
                    </div>
                  </div>
                  <ActionButton
                    variant="danger"
                    size="sm"
                    onClick={() => void deleteWebhook(wh.id)}
                    aria-label={`Delete webhook ${wh.url}`}
                    className="shrink-0 px-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </ActionButton>
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingCard>
    </div>
  );
}
