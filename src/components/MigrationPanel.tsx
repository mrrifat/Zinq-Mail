"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ZinqSelect } from "./ZinqSelect";
import {
  CloudDownload,
  FileUp,
  CheckCircle2,
  AlertCircle,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface MemberOption {
  id: string;
  email: string;
  name: string;
}

interface DomainOption {
  id: string;
  name: string;
}

interface MigrationJobRow {
  id: string;
  user_id: string;
  target_email: string;
  provider: string;
  host: string;
  port: number;
  secure: number;
  username: string;
  status: "pending" | "running" | "paused" | "completed" | "failed";
  total_folders: number;
  completed_folders: number;
  total_messages: number;
  imported_messages: number;
  skipped_messages: number;
  failed_messages: number;
  last_error: string;
  created_at: string;
}

interface CutoverItem {
  id: string;
  title: string;
  done: boolean;
  detail: string;
}

const PRESETS = [
  {
    id: "google" as const,
    label: "Google Workspace",
    host: "imap.gmail.com",
    port: 993,
    hint: "Enable IMAP in Gmail and use a 16-character App Password.",
  },
  {
    id: "m365" as const,
    label: "Microsoft 365",
    host: "outlook.office365.com",
    port: 993,
    hint: "Enter the old address, then sign in with Microsoft. Zinq gets read-only access and never sees the password.",
  },
  {
    id: "zoho" as const,
    label: "Zoho Mail",
    host: "imap.zoho.com",
    port: 993,
    hint: "Enable IMAP in Zoho Mail Settings and use an App Password if 2FA is enabled.",
  },
  {
    id: "cpanel" as const,
    label: "cPanel / IMAP",
    host: "",
    port: 993,
    hint: "Enter your existing IMAP hostname (e.g. mail.yourdomain.com).",
  },
];

/** What to say when Microsoft sends the admin back to /admin?import=<result>. */
const MICROSOFT_RESULTS: Record<string, string> = {
  started: "Signed in with Microsoft. The import has started.",
  denied:
    "Microsoft did not get approval. If it asked for an admin, have your Microsoft 365 admin sign in here once and approve Zinq Mail.",
  refused: "Microsoft did not accept the sign-in. Please try again.",
  expired: "The Microsoft sign-in took too long or was opened in another browser. Please try again.",
  invalid: "Choose a mailbox and enter the full old email address, then try again.",
  not_ready: "Microsoft 365 import is not set up on this server yet.",
};

export function MigrationPanel({
  users,
  domains,
  onNotify,
}: {
  users: MemberOption[];
  domains: DomainOption[];
  onNotify: (msg: string) => void;
}) {
  const [jobs, setJobs] = useState<MigrationJobRow[]>([]);
  const [provider, setProvider] = useState<"google" | "m365" | "zoho" | "cpanel">("google");
  const [host, setHost] = useState("imap.gmail.com");
  const [port, setPort] = useState(993);
  const [secure, setSecure] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [targetUserId, setTargetUserId] = useState(users[0]?.id || "");
  const [starting, setStarting] = useState(false);
  const [signInAsAdmin, setSignInAsAdmin] = useState(false);
  const [microsoftReady, setMicrosoftReady] = useState(true);
  const [microsoftResult] = useState(() =>
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("import") || ""
  );

  // .mbox/.eml upload
  const [uploadUserId, setUploadUserId] = useState(users[0]?.id || "");
  const [uploadFolder, setUploadFolder] = useState("inbox");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Cutover checklist
  const [cutoverDomainId, setCutoverDomainId] = useState(domains[0]?.id || "");
  const [cutoverData, setCutoverData] = useState<{
    currentProvider: string | null;
    checklist: CutoverItem[];
  } | null>(null);
  const [checkingCutover, setCheckingCutover] = useState(false);

  const loadJobs = useCallback(async () => {
    const res = await fetch("/api/admin/migrations");
    if (res.ok) {
      const data = await res.json();
      setJobs(data.jobs || []);
      setMicrosoftReady(Boolean(data.microsoftReady));
    }
  }, []);

  const effectiveTargetUserId = targetUserId || users[0]?.id || "";
  const effectiveUploadUserId = uploadUserId || users[0]?.id || "";
  const effectiveCutoverDomainId = cutoverDomainId || domains[0]?.id || "";

  useEffect(() => {
    const t = setTimeout(() => void loadJobs(), 0);
    return () => clearTimeout(t);
  }, [loadJobs]);

  // Keep the message on screen but not in the address, so a reload doesn't repeat it.
  useEffect(() => {
    if (microsoftResult) window.history.replaceState(null, "", window.location.pathname);
  }, [microsoftResult]);

  useEffect(() => {
    const hasRunning = jobs.some((j) => j.status === "running" || j.status === "pending");
    if (!hasRunning) return;
    const t = setInterval(() => void loadJobs(), 2500);
    return () => clearInterval(t);
  }, [jobs, loadJobs]);

  function selectPreset(id: "google" | "m365" | "zoho" | "cpanel") {
    const p = PRESETS.find((x) => x.id === id)!;
    setProvider(id);
    if (p.host) setHost(p.host);
    setPort(p.port);
    setSecure(true);
  }

  async function handleStartImap(e: React.FormEvent, resumeJob?: MigrationJobRow) {
    e.preventDefault();
    if ((resumeJob?.provider ?? provider) === "m365") {
      setStarting(true);
      const query = resumeJob
        ? new URLSearchParams({ resume: resumeJob.id })
        : new URLSearchParams({
            userId: effectiveTargetUserId,
            mailbox: username.trim(),
            ...(signInAsAdmin ? { shared: "1" } : {}),
          });
      window.location.assign(`/api/admin/migrations/microsoft/start?${query}`);
      return;
    }
    if (!password) {
      onNotify("Enter the source IMAP password or App Password first.");
      return;
    }
    setStarting(true);
    try {
      const res = await sendRequest("/api/admin/migrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          resumeJob
            ? {
                resumeJobId: resumeJob.id,
                userId: resumeJob.user_id,
                provider: resumeJob.provider,
                host: resumeJob.host,
                port: resumeJob.port,
                secure: Boolean(resumeJob.secure),
                username: resumeJob.username,
                password,
              }
            : {
                userId: effectiveTargetUserId,
                provider,
                host,
                port,
                secure,
                username,
                password,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Failed to start migration");
        return;
      }
      onNotify(resumeJob ? "Resumed IMAP migration" : "Started IMAP migration");
      await loadJobs();
    } finally {
      setStarting(false);
    }
  }

  async function handlePause(id: string) {
    const res = await sendRequest("/api/admin/migrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "pause" }),
    });
    if (await requestFailed(res, "Could not pause the import. Please try again.")) return;
    await loadJobs();
  }

  async function handleDeleteJob(id: string) {
    const res = await sendRequest(`/api/admin/migrations?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (await requestFailed(res, "Could not delete the import. Please try again.")) return;
    await loadJobs();
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile || !effectiveUploadUserId) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("userId", effectiveUploadUserId);
      fd.append("folder", uploadFolder);
      const res = await sendRequest("/api/admin/migrations/upload", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || "Import failed");
        return;
      }
      onNotify(
        `Imported ${data.stats.imported} message(s), skipped ${data.stats.skipped} duplicate(s).`
      );
      setUploadFile(null);
      await loadJobs();
    } finally {
      setUploading(false);
    }
  }

  async function checkCutover() {
    if (!effectiveCutoverDomainId) return;
    setCheckingCutover(true);
    try {
      const res = await fetch(`/api/domains/${effectiveCutoverDomainId}/cutover`);
      if (res.ok) {
        const data = await res.json();
        setCutoverData(data);
      }
    } finally {
      setCheckingCutover(false);
    }
  }

  const activePreset = PRESETS.find((p) => p.id === provider)!;

  return (
    <div className="space-y-6">
      {/* 1. Resumable IMAP Migration Wizard */}
      <form
        onSubmit={(e) => handleStartImap(e)}
        className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <CloudDownload className="h-4 w-4 text-[var(--env-accent-ink)] dark:text-[var(--env-accent)]" />
          <h2 className="text-sm font-bold">
            Resumable IMAP Migration (Google, Microsoft 365, Zoho, cPanel)
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p.id)}
              className={`px-3 py-2 rounded-2xl border text-xs font-semibold text-left transition cursor-pointer ${
                provider === p.id
                  ? "border-[#11151B] dark:border-[var(--env-accent)] bg-[var(--sl-muted)]"
                  : "border-[var(--env-card-border)] hover:bg-[var(--env-row-hover)]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-[var(--env-muted)]">
          {provider === "m365" && !microsoftReady ? MICROSOFT_RESULTS.not_ready : activePreset.hint}
        </p>
        {MICROSOFT_RESULTS[microsoftResult] && (
          <p role="status" className="text-xs font-semibold text-[var(--env-text)]">
            {MICROSOFT_RESULTS[microsoftResult]}
          </p>
        )}

        <div className="grid sm:grid-cols-3 gap-3">
          <ZinqSelect
            aria-label="Target mailbox"
            size="xs"
            value={effectiveTargetUserId}
            onChange={setTargetUserId}
            options={users.map((u) => ({
              value: u.id,
              label: `To: ${u.email}`,
            }))}
          />
          {provider !== "m365" && (
            <>
              <input
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="IMAP Host (e.g. imap.gmail.com)"
                className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono"
              />
              <div className="flex gap-2">
                <input
                  required
                  type="number"
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                  className="w-24 px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs font-mono"
                />
                <label className="flex items-center gap-1.5 text-xs text-[var(--env-muted)]">
                  <input
                    type="checkbox"
                    checked={secure}
                    onChange={(e) => setSecure(e.target.checked)}
                  />
                  SSL/TLS
                </label>
              </div>
            </>
          )}
          <input
            required
            type={provider === "m365" ? "email" : "text"}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={provider === "m365" ? "Old email address" : "Source email / username"}
            className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
          />
          {provider === "m365" && (
            <label className="flex items-center gap-1.5 text-xs text-[var(--env-muted)]">
              <input
                type="checkbox"
                checked={signInAsAdmin}
                onChange={(e) => setSignInAsAdmin(e.target.checked)}
              />
              I&apos;ll sign in as an admin with full access to this mailbox
            </label>
          )}
          {provider !== "m365" && (
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Source password / App Password"
              className="px-3 py-2 rounded-2xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] text-xs"
            />
          )}
          <button
            type="submit"
            disabled={starting || !effectiveTargetUserId || (provider === "m365" && !microsoftReady)}
            className="px-4 py-2 rounded-2xl sl-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {starting ? "Starting..." : provider === "m365" ? "Sign in with Microsoft" : "Start IMAP Import"}
          </button>
        </div>
      </form>

      {/* 2. .mbox / .eml Import */}
      <form
        onSubmit={handleUpload}
        className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <FileUp className="h-4 w-4 text-[var(--env-accent-ink)] dark:text-[var(--env-accent)]" />
          <h2 className="text-sm font-bold">Import .mbox or .eml Archive</h2>
        </div>
        <div className="grid sm:grid-cols-4 gap-3 items-center">
          <ZinqSelect
            aria-label="Target mailbox for archive"
            size="xs"
            value={effectiveUploadUserId}
            onChange={setUploadUserId}
            options={users.map((u) => ({
              value: u.id,
              label: `To: ${u.email}`,
            }))}
          />
          <ZinqSelect
            aria-label="Target folder"
            size="xs"
            value={uploadFolder}
            onChange={setUploadFolder}
            options={[
              { value: "inbox", label: "Folder: Inbox" },
              { value: "sent", label: "Folder: Sent" },
              { value: "archive", label: "Folder: Archive" },
              { value: "drafts", label: "Folder: Drafts" },
            ]}
          />
          <input
            type="file"
            accept=".mbox,.eml,message/rfc822"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="text-xs file:mr-2 file:px-2.5 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-zinc-800 file:text-xs file:font-semibold"
          />
          <button
            type="submit"
            disabled={uploading || !uploadFile}
            className="px-4 py-2 rounded-2xl sl-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {uploading ? "Importing..." : "Import File"}
          </button>
        </div>
      </form>

      {/* 3. Migration Jobs Progress */}
      {jobs.length > 0 && (
        <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--env-card-border)] flex items-center justify-between">
            <h3 className="text-[12px] font-medium text-[var(--env-muted)]">
              Migration Jobs ({jobs.length})
            </h3>
            <button
              type="button"
              onClick={loadJobs}
              className="text-xs text-[var(--env-muted)] hover:text-[var(--env-text)] dark:hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>
          <div className="divide-y divide-[var(--env-card-border)]">
            {jobs.map((job) => {
              const pct =
                job.total_messages > 0
                  ? Math.min(
                      100,
                      Math.round(
                        ((job.imported_messages + job.skipped_messages) /
                          job.total_messages) *
                          100
                      )
                    )
                  : job.status === "completed"
                    ? 100
                    : 0;
              return (
                <div key={job.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[var(--env-text)] dark:text-white">
                        {job.username}
                      </span>
                      <span className="text-[var(--env-muted)]"> → {job.target_email}</span>
                      <span className="ml-2 px-2 py-0.5 rounded bg-[var(--env-row-hover)] font-mono text-[10px]">
                        {job.provider}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[var(--env-muted)]">
                        {job.imported_messages} imported · {job.skipped_messages} skipped ·{" "}
                        {job.failed_messages} failed
                      </span>
                      {job.status === "running" && (
                        <button
                          type="button"
                          onClick={() => handlePause(job.id)}
                          className="p-1 rounded hover:bg-[var(--env-row-hover)]"
                          title="Pause"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {(job.status === "paused" || job.status === "failed") && (
                        <button
                          type="button"
                          onClick={(e) => handleStartImap(e, job)}
                          className="p-1 rounded hover:bg-[var(--env-row-hover)] text-emerald-600"
                          title="Resume / Retry"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteJob(job.id)}
                        className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-500/10 text-red-500"
                        title="Remove"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--env-row-hover)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--env-accent)] transition-[width]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {job.last_error && (
                    <div className="text-[11px] text-red-500">{job.last_error}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. DNS Cutover Checklist */}
      <div className="rounded-2xl bg-[var(--env-card-bg)] border border-[var(--env-card-border)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold">DNS Cutover Checklist</h2>
            <p className="text-xs text-[var(--env-muted)]">
              Verify mailboxes, mail import, SPF/DKIM/DMARC, and MX readiness before switching.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ZinqSelect
              aria-label="Cutover domain"
              size="xs"
              align="right"
              className="min-w-[160px]"
              value={effectiveCutoverDomainId}
              onChange={setCutoverDomainId}
              options={domains.map((d) => ({
                value: d.id,
                label: d.name,
              }))}
            />
            <button
              type="button"
              onClick={checkCutover}
              disabled={checkingCutover || !effectiveCutoverDomainId}
              className="px-3.5 py-1.5 rounded-full sl-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {checkingCutover ? "Checking..." : "Check Readiness"}
            </button>
          </div>
        </div>

        {cutoverData && (
          <div className="space-y-2">
            {cutoverData.checklist.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-2xl border border-[var(--env-card-border)] flex items-start gap-3 text-xs"
              >
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-[var(--env-text)] dark:text-white">
                    {item.title}
                  </div>
                  <div className="text-[var(--env-muted)]">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
