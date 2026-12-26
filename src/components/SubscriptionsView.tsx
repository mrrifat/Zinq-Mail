"use client";

import { composeUrlForMailto } from "@/lib/mail/mailto";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Ban, BellOff, Check, Inbox, Newspaper, Search } from "lucide-react";
import { SenderAvatar } from "./SenderAvatar";
import { sendRequest } from "@/lib/client-request";
import { ZinqSelect } from "@/components/ZinqSelect";

interface Subscription {
  sender: string;
  name: string;
  total: number;
  unread: number;
  inInbox: number;
  lastAt: string;
  latestMessageId: string;
  perMonth: number;
  unsubscribed: boolean;
  blocked: boolean;
}

/**
 * Subscriptions: every newsletter, shop and service that sends list mail, how
 * much each sends, and one-click Unsubscribe, Block and "Clear from inbox".
 */
export function SubscriptionsView({
  onShowMail,
  onToast,
  onChanged,
  formatDate,
}: {
  onShowMail: (sender: string) => void;
  onToast: (text: string) => void;
  onChanged: () => void;
  formatDate: (iso: string) => string;
}) {
  const t = useTranslations("webmail");
  const [items, setItems] = useState<Subscription[] | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"most" | "recent">("most");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/subscriptions")
      .then((r) => (r.ok ? r.json() : { subscriptions: [] }))
      .then((d) => {
        if (!cancelled) setItems(d.subscriptions || []);
      })
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (items || []).filter(
      (s) => !q || s.sender.includes(q) || s.name.toLowerCase().includes(q)
    );
    return sort === "recent" ? [...list].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1)) : list;
  }, [items, query, sort]);

  function update(sender: string, patch: Partial<Subscription>) {
    setItems((prev) => (prev || []).map((s) => (s.sender === sender ? { ...s, ...patch } : s)));
  }

  async function unsubscribe(s: Subscription) {
    setBusy(`${s.sender}:unsub`);
    try {
      const res = await sendRequest(`/api/messages/${s.latestMessageId}/unsubscribe`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(data.error || t("couldNotUnsubscribe"));
        return;
      }
      if (data.method === "link" && data.url) window.open(data.url, "_blank", "noopener,noreferrer");
      else if (data.method === "mailto" && data.mailto) window.open(composeUrlForMailto(data.mailto), "_blank", "noopener,noreferrer");
      update(s.sender, { unsubscribed: true });
      onToast(data.method === "one_click_post" ? t("unsubscribedFromName", { name: s.name || s.sender }) : t("unsubscribePageOpened"));
    } finally {
      setBusy("");
    }
  }

  async function block(s: Subscription) {
    setBusy(`${s.sender}:block`);
    try {
      const res = await sendRequest("/api/settings/sender-lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listType: "blocked", entry: s.sender }),
      });
      if (!res.ok) {
        onToast(t("couldNotBlockThisSender"));
        return;
      }
      update(s.sender, { blocked: true });
      onToast(t("blockedSenderTheirMailWill", { sender: s.sender }));
    } finally {
      setBusy("");
    }
  }

  async function clearInbox(s: Subscription) {
    setBusy(`${s.sender}:clear`);
    try {
      const res = await sendRequest("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sender: s.sender, action: "archive_all" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(t("couldNotClearThisSender"));
        return;
      }
      update(s.sender, { inInbox: 0 });
      onToast(t("archivedCountFromName", { count: data.moved || 0, name: s.name || s.sender }));
      onChanged();
    } finally {
      setBusy("");
    }
  }

  const btn =
    "h-7 px-2.5 rounded-md text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default";

  return (
    <div className="flex flex-col min-h-0">
      <div className="px-3 pt-1 pb-2 flex items-center gap-2">
        <label className="flex-1 min-w-0 flex items-center gap-2 h-9 px-3 rounded-lg border border-[var(--env-card-border)] bg-[var(--env-card-bg)] focus-within:ring-2 focus-within:ring-[var(--env-accent)]">
          <Search className="h-3.5 w-3.5 text-[var(--env-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("findASender")}
            aria-label={t("findASender")}
            className="flex-1 min-w-0 bg-transparent text-[13px] outline-none"
          />
        </label>
        <ZinqSelect
          aria-label={t("sort")}
          size="field"
          align="right"
          className="shrink-0"
          value={sort}
          onChange={(v) => setSort(v as "most" | "recent")}
          options={[
            { value: "most", label: t("mostMail") },
            { value: "recent", label: t("mostRecent") },
          ]}
        />
      </div>

      {items === null ? (
        <p className="px-4 py-3 text-[12px] text-[var(--env-muted)]" aria-live="polite">{t("loadingSubscriptions")}</p>
      ) : shown.length === 0 ? (
        <div className="min-h-[260px] flex flex-col items-center justify-center px-6 text-center">
          <Newspaper className="h-7 w-7 opacity-40 mb-2" />
          <p className="text-sm font-semibold">{query ? t("noMatchingSenders") : t("noSubscriptionsFound")}</p>
          <p className="text-xs text-[var(--env-muted)] mt-1">{t("newslettersAndMailingListsYou")}</p>
        </div>
      ) : (
        <ul className="px-2 pb-3 space-y-px">
          {shown.map((s) => (
            <li key={s.sender} className="px-2.5 py-2.5 rounded-lg hover:bg-[var(--env-row-hover)]">
              <div className="flex items-center gap-3">
                <SenderAvatar name={s.name} email={s.sender} className="h-8 w-8 shrink-0" />
                <button
                  type="button"
                  onClick={() => onShowMail(s.sender)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                  title={t("showMailFromName", { name: s.sender })}
                >
                  <p className="text-[13px] font-medium truncate">{s.name || s.sender}</p>
                  <p className="text-[12px] text-[var(--env-muted)] truncate">
                    {[
                      t("emailCount", { count: s.total }),
                      s.perMonth >= 1 ? t("aboutCountAMonth", { count: Math.round(s.perMonth) }) : "",
                      t("lastDate", { date: formatDate(s.lastAt) }),
                      s.unread > 0 ? t("countUnread", { count: s.unread }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </button>
              </div>
              <div className="mt-2 pl-11 flex flex-wrap gap-1.5">
                {s.unsubscribed ? (
                  <span className={`${btn} text-[var(--env-muted)] cursor-default`}>
                    <Check className="h-3.5 w-3.5" />{" "}{t("unsubscribed")}</span>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void unsubscribe(s)}
                    className={`${btn} border border-[var(--env-card-border)] hover:bg-[var(--env-card-bg)]`}
                  >
                    <BellOff className="h-3.5 w-3.5" />{" "}{t("unsubscribe")}</button>
                )}
                {s.inInbox > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void clearInbox(s)}
                    className={`${btn} border border-[var(--env-card-border)] hover:bg-[var(--env-card-bg)]`}
                    title={t("moveAllTheirInboxMail")}
                  >
                    <Inbox className="h-3.5 w-3.5" />{" "}{t("clearIninboxFromInbox", { inInbox: s.inInbox })}</button>
                )}
                {s.blocked ? (
                  <span className={`${btn} text-[var(--env-muted)] cursor-default`}>
                    <Ban className="h-3.5 w-3.5" />{" "}{t("blocked")}</span>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void block(s)}
                    className={`${btn} text-[var(--env-muted)] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10`}
                    title={t("futureMailFromThisSender")}
                  >
                    <Ban className="h-3.5 w-3.5" />{" "}{t("block")}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
