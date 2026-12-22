"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Check, Copy, ExternalLink, Plug, ShieldCheck } from "lucide-react";
import {
  AntigravityIcon,
  ClaudeCodeIcon,
  ClaudeIcon,
  CursorIcon,
  GeminiIcon,
  GooseIcon,
  LmStudioIcon,
  OpenAiIcon,
  VsCodeIcon,
} from "./McpClientIcons";

export interface ConnectedAiApp {
  id: string;
  client_name: string;
  last_used_at: string;
  created_at: string;
}

type Kind = "oneclick" | "steps" | "command" | "config";

interface Client {
  id: string;
  name: string;
  kind: Kind;
  icon: React.ReactNode;
}

const CLIENTS: Client[] = [
  { id: "claude", name: "Claude", kind: "steps", icon: <ClaudeIcon className="h-4 w-4" /> },
  { id: "chatgpt", name: "ChatGPT", kind: "steps", icon: <OpenAiIcon className="h-4 w-4" /> },
  { id: "cursor", name: "Cursor", kind: "oneclick", icon: <CursorIcon className="h-4 w-4" /> },
  { id: "vscode", name: "VS Code", kind: "oneclick", icon: <VsCodeIcon className="h-4 w-4" /> },
  { id: "lmstudio", name: "LM Studio", kind: "oneclick", icon: <LmStudioIcon className="h-4 w-4" /> },
  { id: "goose", name: "Goose", kind: "oneclick", icon: <GooseIcon className="h-4 w-4" /> },
  { id: "claude-code", name: "Claude Code", kind: "command", icon: <ClaudeCodeIcon className="h-4 w-4" /> },
  { id: "codex", name: "Codex", kind: "command", icon: <OpenAiIcon className="h-4 w-4" /> },
  { id: "gemini", name: "Gemini CLI", kind: "command", icon: <GeminiIcon className="h-4 w-4" /> },
  { id: "antigravity", name: "Antigravity", kind: "config", icon: <AntigravityIcon className="h-4 w-4" /> },
  { id: "other", name: "Other app", kind: "config", icon: <Plug className="h-4 w-4" /> },
];

const KIND_LABEL: Record<Kind, string> = {
  oneclick: "One click",
  steps: "Copy and paste",
  command: "One command",
  config: "Copy settings",
};

function b64(s: string): string {
  if (typeof window === "undefined") return "";
  return window.btoa(s);
}

/** Install links and commands for each AI app, built from the MCP address. */
export function mcpInstallTargets(mcpUrl: string) {
  const name = "zinq-mail";
  return {
    cursor: `cursor://anysphere.cursor-deeplink/mcp/install?name=${name}&config=${encodeURIComponent(b64(JSON.stringify({ url: mcpUrl })))}`,
    vscode: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url: mcpUrl }))}`,
    lmstudio: `lmstudio://add_mcp?name=${name}&config=${encodeURIComponent(b64(JSON.stringify({ url: mcpUrl })))}`,
    goose: `goose://extension?url=${encodeURIComponent(mcpUrl)}&type=streamable_http&timeout=300&id=${name}&name=${encodeURIComponent("Zinq Mail")}&description=${encodeURIComponent("Read, search and send your Zinq Mail")}`,
    claudeCode: `claude mcp add --transport http ${name} ${mcpUrl}`,
    codex: `codex mcp add ${name} --url ${mcpUrl}`,
    gemini: `gemini mcp add --transport http ${name} ${mcpUrl}`,
    antigravity: JSON.stringify({ mcpServers: { [name]: { serverUrl: mcpUrl } } }, null, 2),
    other: JSON.stringify({ mcpServers: { [name]: { url: mcpUrl } } }, null, 2),
  };
}

function formatDay(value: string): string {
  if (!value) return "";
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const secondaryStyle = { backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" };
const secondaryCls =
  "min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium hover:bg-[var(--env-row-hover)] cursor-pointer";
const primaryCls =
  "min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-md bg-[#C94A1E] px-3.5 text-[13px] font-semibold text-white hover:bg-[#B13D16] cursor-pointer";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }}
      style={secondaryStyle}
      className={secondaryCls}
    >
      {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      {done ? "Copied" : label}
    </button>
  );
}

function CodeBlock({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2">
      <pre
        style={{ backgroundColor: "var(--env-canvas-bg)", borderColor: "var(--env-card-border)" }}
        className="min-w-0 flex-1 overflow-x-auto rounded-md border px-3 py-2 font-mono text-[12px] leading-relaxed text-[var(--env-text)]"
      >
        {text}
      </pre>
      <CopyButton text={text} />
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5 text-[13px] text-[var(--env-text)]">
      <span className="w-4 shrink-0 text-[var(--env-muted)] tabular-nums">{n}.</span>
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}

export function McpConnect({
  mcpUrl,
  apps,
  onDisconnect,
}: {
  mcpUrl: string;
  apps: ConnectedAiApp[];
  onDisconnect: (id: string) => void;
}) {
  const tr = useTranslations("settings");
  const [selected, setSelected] = useState("claude");
  const [copied, setCopied] = useState("");
  const t = mcpInstallTargets(mcpUrl);
  const client = CLIENTS.find((c) => c.id === selected) || CLIENTS[0];

  function copy(text: string, key: string) {
    void navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? "" : c)), 1800);
  }

  const oneClickLinks: Record<string, string> = { cursor: t.cursor, vscode: t.vscode, lmstudio: t.lmstudio, goose: t.goose };
  const commands: Record<string, string> = { "claude-code": t.claudeCode, codex: t.codex, gemini: t.gemini };

  return (
    <section className="pt-6 space-y-4" id="ai-assistants">
      <div>
        <h3 className="text-sm font-semibold text-[var(--env-text)]">{tr("aiAssistants")}</h3>
        <p className="mt-0.5 max-w-[560px] text-xs text-[var(--env-muted)]">{tr("letClaudeChatgptAndOther")}</p>
      </div>

      {apps.length > 0 && (
        <div className="divide-y divide-[var(--env-card-border)] border-y border-[var(--env-card-border)]">
          {apps.map((app) => (
            <div key={app.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#1E7F4A] dark:text-[#4CC38A]" aria-hidden />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[var(--env-text)]">{app.client_name}</div>
                  <div className="text-xs tabular-nums text-[var(--env-muted)]">{tr("connectedFormatday", { formatDay: formatDay(app.created_at) })}{app.last_used_at ? tr("lastUsedFormatday", { formatDay: formatDay(app.last_used_at) }) : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDisconnect(app.id)}
                className="min-h-[34px] rounded-md px-3 text-[13px] font-medium text-[#C0262D] hover:bg-red-500/10 cursor-pointer dark:text-red-300"
              >{tr("disconnect")}</button>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="mb-2 text-xs font-medium text-[var(--env-text)]">{tr("addZinqMailTo")}</div>
        <div role="listbox" aria-label={tr("aiApp")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {CLIENTS.map((c) => {
            const active = c.id === selected;
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => setSelected(c.id)}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left cursor-pointer transition-colors ${
                  active
                    ? "border-[var(--env-text)] bg-[var(--env-row-hover)]"
                    : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-[var(--env-text)]">
                  {c.icon}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-[var(--env-text)]">{c.name}</span>
                  <span className="block truncate text-xs text-[var(--env-muted)]">{KIND_LABEL[c.kind]}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-lg border border-[var(--env-card-border)] p-4 space-y-3" aria-live="polite">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--env-text)]">
          {client.icon}
          {client.kind === "oneclick" ? tr("addToNameInOne", { name: client.name }) : tr("addToName", { name: client.name })}
        </div>

        {client.kind === "oneclick" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <a href={oneClickLinks[client.id]} className={primaryCls}>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />{tr("openInName", { name: client.name })}</a>
              <CopyButton text={mcpUrl} label={tr("copyAddress")} />
            </div>
            <p className="text-xs text-[var(--env-muted)]">{tr("nameOpensAndAsksYou", { name: client.name, name2: client.name })}</p>
          </>
        )}

        {client.id === "claude" && (
          <ol className="space-y-2.5">
            <Step n={1}>
              <span className="block">{tr("copyYourZinqMailAddress")}</span>
              <button
                type="button"
                onClick={() => {
                  copy(mcpUrl, "claude");
                  window.open("https://claude.ai/settings/connectors", "_blank", "noopener,noreferrer");
                }}
                className={`${primaryCls} mt-2 flex w-fit`}
              >
                {copied === "claude" ? <Check className="h-3.5 w-3.5" aria-hidden /> : <ExternalLink className="h-3.5 w-3.5" aria-hidden />}
                {copied === "claude" ? tr("copiedClaudeIsOpening") : tr("copyAndOpenClaude")}
              </button>
            </Step>
            <Step n={2}>{tr("chooseAddCustomConnectorName")}</Step>
            <Step n={3}>{tr("clickAddThenConnectAnd")}</Step>
            <li className="list-none pl-6 text-xs text-[var(--env-muted)]">{tr("worksInClaudeOnThe")}</li>
          </ol>
        )}

        {client.id === "chatgpt" && (
          <ol className="space-y-2.5">
            <Step n={1}>
              <span className="block">{tr("copyYourZinqMailAddress2")}</span>
              <button
                type="button"
                onClick={() => {
                  copy(mcpUrl, "chatgpt");
                  window.open("https://chatgpt.com/#settings/Connectors", "_blank", "noopener,noreferrer");
                }}
                className={`${primaryCls} mt-2 flex w-fit`}
              >
                {copied === "chatgpt" ? <Check className="h-3.5 w-3.5" aria-hidden /> : <ExternalLink className="h-3.5 w-3.5" aria-hidden />}
                {copied === "chatgpt" ? tr("copiedChatgptIsOpening") : tr("copyAndOpenChatgpt")}
              </button>
            </Step>
            <Step n={2}>{tr("underAppsAndConnectorsCreate")}</Step>
            <Step n={3}>{tr("chooseOauthSignInSave")}</Step>
            <li className="list-none pl-6 text-xs text-[var(--env-muted)]">{tr("ifYouDonTSee")}</li>
          </ol>
        )}

        {client.kind === "command" && (
          <>
            <p className="text-xs text-[var(--env-muted)]">{tr("runThisInYourTerminal", { name: client.name })}</p>
            <CodeBlock text={commands[client.id]} />
          </>
        )}

        {client.id === "antigravity" && (
          <>
            <p className="text-xs text-[var(--env-muted)]">{tr("inAntigravityOpenManageMcp")}</p>
            <CodeBlock text={t.antigravity} />
          </>
        )}

        {client.id === "other" && (
          <>
            <p className="text-xs text-[var(--env-muted)]">{tr("mostAiAppsThatSupport")}</p>
            <CodeBlock text={mcpUrl} />
            <details className="group">
              <summary className="cursor-pointer list-none text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-text)]">{tr("appNeedsASettingsFile")}</summary>
              <div className="mt-2 space-y-2">
                <CodeBlock text={t.other} />
                <p className="text-xs text-[var(--env-muted)]">{tr("forAppsThatCanT")}{" "}<code className="font-mono">Authorization: Bearer YOUR_KEY</code>.
                </p>
              </div>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
