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
} from "lucide-react";
import { ActionButton, SectionHeader, SettingCard } from "./SettingsUi";
import { McpConnect } from "./McpConnect";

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
                Copy your new API key now (it won&apos;t be shown again):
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

      <McpConnect mcpUrl={mcpUrl} apps={oauthApps} onDisconnect={(id) => void revokeOAuthApp(id)} />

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
