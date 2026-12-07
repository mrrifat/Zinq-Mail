"use client";

import React, { useCallback, useEffect, useState } from "react";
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
    hint: "Ensure IMAP is enabled in Exchange Admin Center.",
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
    }
  }, []);

  const effectiveTargetUserId = targetUserId || users[0]?.id || "";
  const effectiveUploadUserId = uploadUserId || users[0]?.id || "";
  const effectiveCutoverDomainId = cutoverDomainId || domains[0]?.id || "";

  useEffect(() => {
    const t = setTimeout(() => void loadJobs(), 0);
    return () => clearTimeout(t);
  }, [loadJobs]);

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
    if (!password) {
      onNotify("Enter the source IMAP password or App Password first.");
      return;
    }
    setStarting(true);
    try {
      const res = await fetch("/api/admin/migrations", {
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
    await fetch("/api/admin/migrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "pause" }),
    });
    await loadJobs();
  }

  async function handleDeleteJob(id: string) {
    await fetch(`/api/admin/migrations?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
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
      const res = await fetch("/api/admin/migrations/upload", {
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
        className="rounded-[14px] bg-white dark:bg-[#161B21] border border-[#E3E6DE] dark:border-[#262E38] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <CloudDownload className="h-4 w-4 text-[#B4481C] dark:text-[var(--env-accent)]" />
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
              className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition cursor-pointer ${
                provider === p.id
                  ? "border-[#11151B] dark:border-[var(--env-accent)] bg-[#F7F8F4] dark:bg-zinc-800"
                  : "border-[#E3E6DE] dark:border-[#262E38] hover:bg-slate-50 dark:hover:bg-zinc-800/50"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-500 dark:text-zinc-400">{activePreset.hint}</p>

        <div className="grid sm:grid-cols-3 gap-3">
          <select
            value={effectiveTargetUserId}
            onChange={(e) => setTargetUserId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                To: {u.email}
              </option>
            ))}
          </select>
          <input
            required
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="IMAP Host (e.g. imap.gmail.com)"
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs font-mono"
          />
          <div className="flex gap-2">
            <input
              required
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="w-24 px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs font-mono"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={secure}
                onChange={(e) => setSecure(e.target.checked)}
              />
              SSL/TLS
            </label>
          </div>
          <input
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Source email / username"
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
          />
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Source password / App Password"
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
          />
          <button
            type="submit"
            disabled={starting || !effectiveTargetUserId}
            className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {starting ? "Starting..." : "Start IMAP Import"}
          </button>
        </div>
      </form>

      {/* 2. .mbox / .eml Import */}
      <form
        onSubmit={handleUpload}
        className="rounded-[14px] bg-white dark:bg-[#161B21] border border-[#E3E6DE] dark:border-[#262E38] p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <FileUp className="h-4 w-4 text-[#B4481C] dark:text-[var(--env-accent)]" />
          <h2 className="text-sm font-bold">Import .mbox or .eml Archive</h2>
        </div>
        <div className="grid sm:grid-cols-4 gap-3 items-center">
          <select
            value={effectiveUploadUserId}
            onChange={(e) => setUploadUserId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                To: {u.email}
              </option>
            ))}
          </select>
          <select
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
          >
            <option value="inbox">Folder: Inbox</option>
            <option value="sent">Folder: Sent</option>
            <option value="archive">Folder: Archive</option>
            <option value="drafts">Folder: Drafts</option>
          </select>
          <input
            type="file"
            accept=".mbox,.eml,message/rfc822"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="text-xs file:mr-2 file:px-2.5 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-zinc-800 file:text-xs file:font-semibold"
          />
          <button
            type="submit"
            disabled={uploading || !uploadFile}
            className="px-4 py-2 rounded-xl btn-zinq-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {uploading ? "Importing..." : "Import File"}
          </button>
        </div>
      </form>

      {/* 3. Migration Jobs Progress */}
      {jobs.length > 0 && (
        <div className="rounded-[14px] bg-white dark:bg-[#161B21] border border-[#E3E6DE] dark:border-[#262E38] overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Migration Jobs ({jobs.length})
            </h3>
            <button
              type="button"
              onClick={loadJobs}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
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
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {job.username}
                      </span>
                      <span className="text-slate-400"> → {job.target_email}</span>
                      <span className="ml-2 px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 font-mono text-[10px]">
                        {job.provider}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">
                        {job.imported_messages} imported · {job.skipped_messages} skipped ·{" "}
                        {job.failed_messages} failed
                      </span>
                      {job.status === "running" && (
                        <button
                          type="button"
                          onClick={() => handlePause(job.id)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-zinc-800"
                          title="Pause"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {(job.status === "paused" || job.status === "failed") && (
                        <button
                          type="button"
                          onClick={(e) => handleStartImap(e, job)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-zinc-800 text-emerald-600"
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
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-[#E8693A] transition-all"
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
      <div className="rounded-[14px] bg-white dark:bg-[#161B21] border border-[#E3E6DE] dark:border-[#262E38] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold">DNS Cutover Checklist</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Verify mailboxes, mail import, SPF/DKIM/DMARC, and MX readiness before switching.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={effectiveCutoverDomainId}
              onChange={(e) => setCutoverDomainId(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-[#E3E6DE] dark:border-[#262E38] bg-white dark:bg-[#0D1014] text-xs"
            >
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={checkCutover}
              disabled={checkingCutover || !effectiveCutoverDomainId}
              className="px-3.5 py-1.5 rounded-lg btn-zinq-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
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
                className="p-3 rounded-xl border border-slate-100 dark:border-zinc-800 flex items-start gap-3 text-xs"
              >
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
