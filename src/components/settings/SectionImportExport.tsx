"use client";

import Link from "next/link";
import { ArrowRight, Download, Upload } from "lucide-react";
import { SectionHeader, SettingCard, SettingRow, buttonClass } from "./SettingsUi";

export function SectionImportExport({ userRole }: { userRole: string }) {
  const isAdmin = userRole === "owner" || userRole === "admin";

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Import & export"
        description="Bring mail over from Gmail, Microsoft 365 or another provider, or download a copy of your mailbox."
      />

      <SettingCard
        title="Import mail"
        description="Copy folders and messages from your old provider. Mail you already have here isn't copied twice."
      >
        <SettingRow
          label="From Gmail, Microsoft 365 or another provider"
          description={
            isAdmin
              ? "Runs on our servers, so you can close this tab while it works."
              : "Your organisation's admin runs imports for the team."
          }
        >
          {isAdmin ? (
            <Link href="/admin" className={buttonClass("secondary")}>
              Open import in Admin
              <ArrowRight strokeWidth={1.75} />
            </Link>
          ) : (
            <span className="text-[13px] text-[var(--env-muted)]">Ask your admin</span>
          )}
        </SettingRow>
        <SettingRow
          label="From a file (.mbox or .eml)"
          description="Upload a mailbox you exported from another app."
        >
          {isAdmin ? (
            <Link href="/admin" className={buttonClass("secondary")}>
              <Upload strokeWidth={1.75} />
              Upload in Admin
            </Link>
          ) : (
            <span className="text-[13px] text-[var(--env-muted)]">Ask your admin</span>
          )}
        </SettingRow>
      </SettingCard>

      <SettingCard
        title="Export mail"
        description="Download every message you haven't deleted, as one .mbox file most mail apps can open."
      >
        <SettingRow
          label="Download my mailbox"
          description="Includes Inbox, Sent, Drafts, Archive and Spam."
        >
          <a href="/api/settings/export" className={buttonClass("primary")}>
            <Download strokeWidth={1.75} />
            Download .mbox
          </a>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
