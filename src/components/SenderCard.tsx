"use client";

import { useTranslations } from "next-intl";
import { showNumericDay } from "@/lib/date-display";
import { useEffect, useRef, useState } from "react";
import { BellRing, Copy, Mail, Search, UserPlus, Check } from "lucide-react";
import { SenderAvatar } from "./SenderAvatar";
import { requestFailed, sendRequest } from "@/lib/client-request";

interface Lookup {
  contact: { id: string; name: string; company: string; phone: string } | null;
  messageCount: number;
  lastAt: string | null;
  blocked: boolean;
}

/**
 * The sender's name in the reading pane. Hovering (or focusing / tapping) it
 * opens a small card: who they are, how much mail they've sent you, and quick
 * actions (write to them, find their mail, copy the address, save the contact).
 */
export function SenderCard({
  name,
  email,
  verified,
  onCompose,
  onSearch,
  onDoorbell,
  inDoorbell = false,
  className = "",
}: {
  name: string;
  email: string;
  verified: boolean;
  onCompose: (email: string, name: string) => void;
  onSearch: (email: string) => void;
  /** Add or remove the sender from Doorbell (who may notify). */
  onDoorbell?: (email: string) => void;
  inDoorbell?: boolean;
  className?: string;
}) {
  const t = useTranslations("webmail");
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<Lookup | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedFor = useRef("");

  useEffect(() => {
    if (!open || !email || loadedFor.current === email) return;
    loadedFor.current = email;
    fetch(`/api/contacts/lookup?email=${encodeURIComponent(email)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setInfo(d))
      .catch(() => {});
  }, [open, email]);

  useEffect(
    () => () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    []
  );

  function show(delay: number) {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (openTimer.current) clearTimeout(openTimer.current);
    openTimer.current = setTimeout(() => setOpen(true), delay);
  }
  function hide() {
    if (openTimer.current) clearTimeout(openTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 200);
  }

  async function saveContact() {
    const res = await sendRequest("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name: name || "" }),
    });
    if (await requestFailed(res, t("contactNotSaved"))) return;
    setSaved(true);
  }

  const displayName = info?.contact?.name || name || email;
  const actionClass =
    "w-full h-8 px-2.5 rounded-md text-left flex items-center gap-2 hover:bg-[var(--env-row-hover)] cursor-pointer text-[13px]";

  return (
    <span
      className={`relative inline-block min-w-0 max-w-full ${className}`}
      onMouseEnter={() => show(450)}
      onMouseLeave={hide}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onFocus={() => show(0)}
        onBlur={hide}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="text-[14px] font-semibold truncate max-w-full text-left hover:underline underline-offset-2 cursor-pointer"
      >
        {name || email}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t("aboutDisplayname", { displayName })}
          onMouseEnter={() => show(0)}
          onMouseLeave={hide}
          onFocus={() => show(0)}
          onBlur={hide}
          style={{ backgroundColor: "var(--env-card-bg)", borderColor: "var(--env-card-border)" }}
          className="zinq-popover absolute left-0 top-full z-50 mt-1.5 w-72 rounded-lg border p-3 shadow-[0_8px_24px_rgba(17,24,39,0.12)] text-[var(--env-text)] font-normal"
        >
          <div className="flex items-start gap-3">
            <SenderAvatar name={name} email={email} verified={verified} className="h-10 w-10 shrink-0 text-[13px]" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold">{displayName}</div>
              <div className="truncate text-[12.5px] text-[var(--env-muted)]">{email}</div>
              {info?.contact?.company && (
                <div className="truncate text-[12.5px] text-[var(--env-muted)]">{info.contact.company}</div>
              )}
            </div>
          </div>
          <div className="mt-2 text-[12px] text-[var(--env-muted)]">
            {!info
              ? t("loading2")
              : info.messageCount === 0
                ? t("noOtherEmailsFromThis")
                : info.lastAt
                  ? t("emailsFromAddressLastOn", { count: info.messageCount, date: showNumericDay(new Date(info.lastAt)) })
                  : t("emailsFromAddress", { count: info.messageCount })}
            {info?.blocked && <span className="block text-red-600 dark:text-red-400">{t("thisSenderIsBlocked")}</span>}
            {!verified && (
              <span className="block">{t("thisSenderSAddressCould")}</span>
            )}
          </div>
          <div className="mt-2 border-t border-[var(--env-card-border)] pt-1.5 space-y-0.5">
            <button
              type="button"
              className={actionClass}
              onClick={() => {
                setOpen(false);
                onCompose(email, name);
              }}
            >
              <Mail className="h-4 w-4 text-[var(--env-muted)]" />
              <span>{t("newMessage")}</span>
            </button>
            <button
              type="button"
              className={actionClass}
              onClick={() => {
                setOpen(false);
                onSearch(email);
              }}
            >
              <Search className="h-4 w-4 text-[var(--env-muted)]" />
              <span>{t("emailsFromThisSender")}</span>
            </button>
            <button
              type="button"
              className={actionClass}
              onClick={() => {
                void navigator.clipboard?.writeText(email);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="h-4 w-4 text-[var(--env-muted)]" /> : <Copy className="h-4 w-4 text-[var(--env-muted)]" />}
              <span>{copied ? t("copied") : t("copyAddress")}</span>
            </button>
            {onDoorbell && (
              <button
                type="button"
                className={actionClass}
                onClick={() => onDoorbell(email)}
                title={t("doorbellSendersCanNotifyYou")}
              >
                <BellRing className="h-4 w-4 text-[var(--env-muted)]" />
                <span>{inDoorbell ? t("removeFromDoorbell") : t("addToDoorbell")}</span>
              </button>
            )}
            {info && !info.contact && (
              <button type="button" className={actionClass} onClick={() => void saveContact()} disabled={saved}>
                {saved ? <Check className="h-4 w-4 text-[var(--env-muted)]" /> : <UserPlus className="h-4 w-4 text-[var(--env-muted)]" />}
                <span>{saved ? t("savedToContacts") : t("addToContacts")}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
