/**
 * The time zones people can choose from, with readable names. Uses the list
 * built into the browser, so new zones appear without a change here.
 * No server-only imports: Settings and the sign-up pages use this.
 */
import { formatOffset } from "./mail/recipient-time";
import { isValidTimezone, tzOffsetMs } from "./calendar/timezones";

export interface TimeZoneOption {
  id: string;
  /** "Dhaka", "Indianapolis, Indiana" */
  city: string;
  /** "Bangladesh Standard Time", in the person's language. */
  name: string;
  /** "UTC+6", for the given moment (clocks change). */
  offset: string;
  offsetMin: number;
  /** Everything the search box looks at, lower case, without accents. */
  search: string;
}

/** Browsers still report some places under an old spelling. */
const RENAMED: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** The current spelling of a zone, or "" when it is not a real zone. */
export function currentZoneName(tz: string): string {
  if (/^(Etc\/)?(UTC|GMT|UCT|Zulu|Universal|Greenwich)$/i.test(tz)) return "UTC";
  const name = RENAMED[tz] || tz;
  if (isValidTimezone(name)) return name;
  return isValidTimezone(tz) ? tz : "";
}

/** The zone this device is set to. */
export function deviceTimeZone(): string {
  try {
    return currentZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || "") || "UTC";
  } catch {
    return "UTC";
  }
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function longName(id: string, locale: string): string {
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: id, timeZoneName: "longGeneric" }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value || "";
  } catch {
    return "";
  }
}

export function timeZoneOption(tz: string, locale = "en", at = Date.now()): TimeZoneOption {
  const id = currentZoneName(tz) || "UTC";
  const offsetMin = Math.round(tzOffsetMs(id, Math.floor(at / 1000) * 1000) / 60_000);
  const offset = offsetMin ? formatOffset(offsetMin) : "UTC";
  const parts = id.replace(/_/g, " ").split("/");
  const city = parts.length === 1 ? parts[0] : parts.slice(1).reverse().join(", ");
  const name = longName(id, locale);
  // English names too, so an English search works in any language.
  const english = locale === "en" ? "" : longName(id, "en");
  return { id, city, name, offset, offsetMin, search: plain([city, name, english, id, id.replace(/_/g, " "), offset, offset.replace("UTC", "GMT")].join(" ")) };
}

/** Every zone, west to east, then by city. */
export function allTimeZones(locale = "en", at = Date.now()): TimeZoneOption[] {
  let ids: string[] = [];
  try {
    ids = Intl.supportedValuesOf("timeZone");
  } catch {
    /* very old browser: the caller still offers UTC, the saved zone and the device's */
  }
  const unique = new Set(["UTC", ...ids.map(currentZoneName).filter(Boolean)]);
  return [...unique].map((id) => timeZoneOption(id, locale, at)).sort((a, b) => a.offsetMin - b.offsetMin || a.city.localeCompare(b.city, locale));
}

/** Every typed word must appear: "new york", "india", "+5:30". */
export function searchTimeZones(zones: TimeZoneOption[], query: string): TimeZoneOption[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return zones;
  return zones.filter((z) => words.every((w) => z.search.includes(w)));
}
