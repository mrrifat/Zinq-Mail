import type { DatabaseSync } from "node:sqlite";
import { createTranslator } from "next-intl";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import fr from "../../../messages/fr.json";
import de from "../../../messages/de.json";
import pt from "../../../messages/pt.json";
import zh from "../../../messages/zh.json";
import ar from "../../../messages/ar.json";
import it from "../../../messages/it.json";
import hi from "../../../messages/hi.json";
import ja from "../../../messages/ja.json";
import ko from "../../../messages/ko.json";
import ru from "../../../messages/ru.json";
import nl from "../../../messages/nl.json";
import tr from "../../../messages/tr.json";
import pl from "../../../messages/pl.json";
import vi from "../../../messages/vi.json";
import id from "../../../messages/id.json";
import { DEFAULT_LOCALE, isLocale, type Locale } from "../../i18n/locales";
import { getUserPreferences } from "../settings/preferences";

type EmailMessages = typeof en.emails;
type RawMessages = { emails?: Record<string, Record<string, string>> };

function mergeEmails(base: EmailMessages, over?: RawMessages["emails"]): EmailMessages {
  if (!over) return base;
  const out = { ...base } as Record<string, Record<string, string>>;
  for (const [group, entries] of Object.entries(base)) {
    const own = over[group] || {};
    // An email is in one language, never half and half: until every line of a
    // group is translated, it stays in English. Only the shared footer is mixed.
    const complete = Object.keys(entries).every((key) => own[key]);
    out[group] = complete || group === "common" ? { ...entries, ...own } : entries;
  }
  return out as EmailMessages;
}

const EMAIL_CATALOGS: Record<Locale, EmailMessages> = {
  en: en.emails,
  es: mergeEmails(en.emails, (es as RawMessages).emails),
  fr: mergeEmails(en.emails, (fr as RawMessages).emails),
  de: mergeEmails(en.emails, (de as RawMessages).emails),
  pt: mergeEmails(en.emails, (pt as RawMessages).emails),
  zh: mergeEmails(en.emails, (zh as RawMessages).emails),
  ar: mergeEmails(en.emails, (ar as RawMessages).emails),
  it: mergeEmails(en.emails, (it as RawMessages).emails),
  hi: mergeEmails(en.emails, (hi as RawMessages).emails),
  ja: mergeEmails(en.emails, (ja as RawMessages).emails),
  ko: mergeEmails(en.emails, (ko as RawMessages).emails),
  ru: mergeEmails(en.emails, (ru as RawMessages).emails),
  nl: mergeEmails(en.emails, (nl as RawMessages).emails),
  tr: mergeEmails(en.emails, (tr as RawMessages).emails),
  pl: mergeEmails(en.emails, (pl as RawMessages).emails),
  vi: mergeEmails(en.emails, (vi as RawMessages).emails),
  id: mergeEmails(en.emails, (id as RawMessages).emails),
};

export function resolveEmailLocale(locale?: string | null): Locale {
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

export function getEmailTranslator(locale?: string | null) {
  const resolved = resolveEmailLocale(locale);
  return createTranslator({
    locale: resolved,
    messages: { emails: EMAIL_CATALOGS[resolved] },
    namespace: "emails",
  });
}

export type EmailTranslator = ReturnType<typeof getEmailTranslator>;

export function getUserEmailLocale(db: DatabaseSync, userId?: string | null): Locale {
  if (!userId) return DEFAULT_LOCALE;
  try {
    return resolveEmailLocale(getUserPreferences(db, userId).language);
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function getEmailLocaleForAddress(db: DatabaseSync, email?: string | null): Locale {
  const norm = (email || "").trim().toLowerCase();
  if (!norm) return DEFAULT_LOCALE;
  try {
    const row = db
      .prepare("SELECT id FROM users WHERE lower(email) = ? LIMIT 1")
      .get(norm) as { id: string } | undefined;
    return row ? getUserEmailLocale(db, row.id) : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function getOrgEmailLocale(db: DatabaseSync, orgId?: string | null): Locale {
  if (!orgId) return DEFAULT_LOCALE;
  try {
    const row = db
      .prepare(
        "SELECT id FROM users WHERE org_id = ? AND role = 'owner' AND status = 'active' ORDER BY created_at LIMIT 1"
      )
      .get(orgId) as { id: string } | undefined;
    return row ? getUserEmailLocale(db, row.id) : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function formatEmailDate(
  ms: number | Date,
  locale?: string | null,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
): string {
  const resolved = resolveEmailLocale(locale);
  const intlLocale = resolved === "en" ? "en-GB" : resolved === "pt" ? "pt-BR" : resolved;
  return new Intl.DateTimeFormat(intlLocale, options).format(ms instanceof Date ? ms : new Date(ms));
}
