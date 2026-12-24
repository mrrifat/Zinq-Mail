import assert from "node:assert/strict";
import test from "node:test";
import { allTimeZones, currentZoneName, searchTimeZones, timeZoneOption } from "../src/lib/time-zone-list";
import { applyDateDisplay, fromInputValue, fromShown, showDay, shownTimeZone, showTime, toInputValue, toShown } from "../src/lib/date-display";
import { snoozeChoices } from "../src/lib/mail/snooze-times";
import { userPreferencesSchema } from "../src/lib/settings/preferences";

const JAN = Date.UTC(2027, 0, 15);
const JUL = Date.UTC(2027, 6, 15);
const ids = (q: string, locale = "en") => searchTimeZones(allTimeZones(locale, JAN), q).map((z) => z.id);

test("every zone is offered once, under its current name", () => {
  const all = allTimeZones("en", JAN);
  assert.ok(all.length > 400);
  assert.equal(new Set(all.map((z) => z.id)).size, all.length);
  const names = all.map((z) => z.id);
  for (const id of ["UTC", "Asia/Dhaka", "Asia/Kolkata", "Europe/Kyiv", "America/Sao_Paulo"]) assert.ok(names.includes(id), id);
  for (const old of ["Asia/Calcutta", "Europe/Kiev", "Asia/Saigon"]) assert.ok(!names.includes(old), old);
  assert.deepEqual(all.map((z) => z.offsetMin), all.map((z) => z.offsetMin).sort((a, b) => a - b));
});

test("search finds a zone by city, country-style name and offset", () => {
  assert.ok(ids("dhaka").includes("Asia/Dhaka"));
  assert.ok(ids("bangladesh").includes("Asia/Dhaka"));
  assert.ok(ids("New York").includes("America/New_York"));
  assert.ok(ids("+5:30").includes("Asia/Kolkata"));
  assert.ok(ids("gmt+6").includes("Asia/Dhaka"));
  assert.ok(ids("bangladesh", "de").includes("Asia/Dhaka"));
  assert.deepEqual(ids("zzzz"), []);
});

test("offsets follow summer time", () => {
  assert.equal(timeZoneOption("Asia/Dhaka", "en", JAN).offset, "UTC+6");
  assert.equal(timeZoneOption("Europe/London", "en", JAN).offset, "UTC");
  assert.equal(timeZoneOption("Europe/London", "en", JUL).offset, "UTC+1");
  assert.equal(currentZoneName("Asia/Calcutta"), "Asia/Kolkata");
  assert.equal(currentZoneName("Mars/Base"), "");
});

test("dates follow the chosen zone and format, or the device when automatic", () => {
  const at = new Date("2026-12-24T20:30:00Z");
  applyDateDisplay({ timezone: "Asia/Tokyo", dateFormat: "DD/MM/YYYY" });
  assert.equal(showDay(at), "25/12/2026");
  assert.equal(showDay(at, { weekday: "short", day: "numeric", month: "short" }, "en-US"), "Fri 25/12/2026");
  assert.match(showTime(at, { hour: "2-digit", minute: "2-digit", hour12: false }, "en-GB"), /^05:30$/);
  assert.equal(toInputValue(at), "2026-12-25T05:30");
  assert.equal(fromInputValue("2026-12-25T05:30").toISOString(), at.toISOString());
  assert.equal(fromShown(toShown(at)).toISOString(), at.toISOString());
  assert.ok(Number.isNaN(fromInputValue("").getTime()));
  // "Tomorrow 8:00" is 8:00 in Tokyo.
  const tomorrow = snoozeChoices(at).find((c) => c.id === "tomorrow")!.at;
  assert.equal(tomorrow.toISOString(), "2026-12-25T23:00:00.000Z");

  applyDateDisplay({ timezone: "Etc/UTC", dateFormat: "ISO" });
  assert.equal(showDay(at), "2026-12-24");
  assert.equal(toInputValue(at), "2026-12-24T20:30");

  applyDateDisplay({ timezone: "UTC", dateFormat: "auto" });
  assert.equal(shownTimeZone(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.equal(showDay(at), at.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }));
  assert.equal(toShown(at).getTime(), at.getTime());
});

test("the date format saved while the setting did nothing means automatic", () => {
  assert.equal(userPreferencesSchema.parse({ dateFormat: "YYYY-MM-DD" }).dateFormat, "auto");
  assert.equal(userPreferencesSchema.parse({}).dateFormat, "auto");
  assert.equal(userPreferencesSchema.parse({ dateFormat: "ISO" }).dateFormat, "ISO");
});
