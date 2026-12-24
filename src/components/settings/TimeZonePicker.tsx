"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronDown } from "lucide-react";
import { isAutomaticZone } from "@/lib/date-display";
import { allTimeZones, currentZoneName, deviceTimeZone, searchTimeZones, timeZoneOption } from "@/lib/time-zone-list";
import { fieldClass } from "./SettingsUi";

const AUTOMATIC = "";

/** Searchable list of every time zone. The first row follows the device, wherever it is. */
export function TimeZonePicker({ id, value, onChange }: { id: string; value: string; onChange: (tz: string) => void }) {
  const t = useTranslations("settings");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const current = isAutomaticZone(value) ? AUTOMATIC : currentZoneName(value) || AUTOMATIC;
  const chosen = useMemo(() => timeZoneOption(current || deviceTimeZone(), locale), [current, locale]);
  const zones = useMemo(() => {
    if (!open) return [];
    const all = allTimeZones(locale);
    if (current && !all.some((z) => z.id === current)) all.unshift(timeZoneOption(current, locale));
    const device = timeZoneOption(deviceTimeZone(), locale);
    const label = t("sameAsThisDevice");
    return [{ ...device, id: AUTOMATIC, city: label, name: device.city, search: `${label.toLowerCase()} ${device.search}` }, ...all];
  }, [open, locale, current, t]);
  const shown = useMemo(() => searchTimeZones(zones, query), [zones, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function openList() {
    setQuery("");
    setActive(0);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function choose(tz: string) {
    // Plain "UTC" in the settings means automatic, so a chosen UTC is saved as "Etc/UTC".
    onChange(tz === AUTOMATIC ? "UTC" : tz === "UTC" ? "Etc/UTC" : tz);
    close();
  }

  function move(to: number) {
    if (!shown.length) return;
    const next = (to + shown.length) % shown.length;
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") move(active + 1);
    else if (e.key === "ArrowUp") move(active - 1);
    else if (e.key === "Enter") {
      if (shown[active]) choose(shown[active].id);
    } else if (e.key === "Escape") close();
    else if (e.key === "Tab") return setOpen(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div ref={rootRef} className="relative w-full sm:w-72">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        className={`${fieldClass} flex w-full cursor-pointer items-center justify-between gap-2 text-left`}
      >
        <span className="truncate">
          {current ? chosen.city : t("sameAsThisDevice")}
          <span className="text-[var(--env-muted)]">{current ? (chosen.id === "UTC" ? "" : ` (${chosen.offset})`) : ` (${chosen.city})`}</span>
        </span>
        <ChevronDown
          strokeWidth={1.75}
          className={`size-3.5 shrink-0 text-[var(--env-muted)] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-full rounded-xl border border-[var(--env-card-border)] bg-[var(--env-card-bg)] p-1.5 sl-shadow-float">
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            aria-label={t("searchTimeZones")}
            placeholder={t("searchTimeZones")}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              listRef.current?.scrollTo({ top: 0 });
            }}
            onKeyDown={onKeyDown}
            className={`${fieldClass} w-full`}
          />
          <div ref={listRef} id={listId} role="listbox" aria-label={t("timeZone")} className="mt-1.5 max-h-64 overflow-y-auto">
            {shown.map((z, i) => (
              <button
                key={z.id}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={z.id === current}
                onMouseMove={() => {
                  if (i !== active) setActive(i);
                }}
                onClick={() => choose(z.id)}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${i === active ? "bg-[var(--env-row-hover)]" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] text-[var(--env-text)] ${z.id === current ? "font-medium" : ""}`}>{z.city}</span>
                  <span className="block truncate text-xs text-[var(--env-muted)]">{z.name}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-[var(--env-muted)]">{z.offset}</span>
                {z.id === current && <Check strokeWidth={2} className="size-3.5 shrink-0 text-[var(--env-text)]" />}
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="px-2.5 py-3 text-[13px] text-[var(--env-muted)]">{t("noTimeZoneFound")}</p>}
        </div>
      )}
    </div>
  );
}
