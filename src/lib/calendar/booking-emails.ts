/**
 * The emails a booking sends: to the person who owns the page and to the
 * guest, when a time is booked, moved or cancelled by the guest. Best effort:
 * a booking stands even if an email can't be sent.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { companyBrandingFor, companyEmailLogoUrl } from "../branding";
import { sendSystemEmail, webmailUrl } from "../mail/system-email";
import { getEmailLocaleForAddress, getEmailTranslator, getUserEmailLocale } from "../mail/email-i18n";
import { bookingIcs } from "./booking-links";
import { getBookingPage, takeDueBookingReminders, type BookingAnswer } from "./booking";
import { bookingPlanFor } from "./booking-plans";

export interface BookingMailInfo {
  userId: string;
  ownerName: string;
  ownerEmail: string;
  timezone: string;
  title: string;
  durationMin: number;
  hideBranding: boolean;
  guestName: string;
  guestEmail: string;
  note: string;
  answers: BookingAnswer[];
  location: string;
  startAt: string;
  endAt: string;
  /** The guest's change-or-cancel link; "" when there is none. */
  token: string;
  /** "Google Meet" or "Zoom" when its link could not be made and a free video room is used instead. */
  missedApp?: string;
}

function ownerOrgId(db: DatabaseSync, userId: string): string {
  const row = db.prepare("SELECT org_id FROM users WHERE id = ?").get(userId) as { org_id?: string } | undefined;
  return row?.org_id || "";
}

function whenText(locale: string, tz: string, iso: string): string {
  const intl = locale === "en" ? "en-GB" : locale === "pt" ? "pt-BR" : locale;
  return new Intl.DateTimeFormat(intl, {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}

function parties(db: DatabaseSync, b: BookingMailInfo) {
  const ownerLocale = getUserEmailLocale(db, b.userId);
  const guestLocale = getEmailLocaleForAddress(db, b.guestEmail);
  const orgId = ownerOrgId(db, b.userId);

  const branding = companyBrandingFor(db, orgId);
  const brandName = branding?.name || b.ownerName;
  const plan = bookingPlanFor(db, b.userId);
  const plain = b.hideBranding && plan.hideZinqBranding;
  const tGuest = getEmailTranslator(guestLocale);
  return {
    ownerLocale,
    guestLocale,
    tOwner: getEmailTranslator(ownerLocale),
    tGuest,
    plain,
    guestStyle: {
      brand: { name: brandName, logoUrl: companyEmailLogoUrl(db, orgId, webmailUrl()) },
      hideZinq: plain,
      accent: plan.brandColour ? branding?.accent || "" : "",
      fromName: plain ? b.ownerName.replace(/[\r\n"<>]/g, " ").slice(0, 80) : tGuest("booking.fromVia", { owner: b.ownerName }),
      replyTo: b.ownerEmail,
    },
    manageUrl: b.token ? `${webmailUrl()}/meeting/${b.token}` : "",
  };
}

type Facts = Array<[string, string]>;

/** The meeting as a calendar file, which every calendar app can add. */
function icsFile(b: BookingMailInfo) {
  const details = [b.location, `${b.ownerName} <${b.ownerEmail}>`].filter(Boolean).join("\n");
  // One id per booking (from its private link, hashed), and a newer version number each time it moves.
  const uid = b.token ? `booking-${crypto.createHash("sha256").update(b.token).digest("hex").slice(0, 24)}@zinq.local` : undefined;
  const ics = bookingIcs(`${b.title} with ${b.ownerName}`, b.startAt, b.endAt, details, {
    uid,
    sequence: Math.floor(Date.now() / 1000),
    location: b.location,
  });
  return [{ filename: "meeting.ics", contentType: "text/calendar; charset=utf-8", content: Buffer.from(ics) }];
}

function detailFacts(b: BookingMailInfo, t: ReturnType<typeof getEmailTranslator>): Facts {
  return [
    ...(b.location ? ([[t("booking.where"), b.location]] as Facts) : []),
    ...b.answers.map((a) => [a.label, a.value] as [string, string]),
  ];
}

export function sendBookedEmails(db: DatabaseSync, b: BookingMailInfo) {
  const p = parties(db, b);
  const { tOwner, tGuest } = p;
  void sendSystemEmail({
    locale: p.ownerLocale,
    to: b.ownerEmail,
    subject: tOwner("booking.newSubject", { title: b.title, guestName: b.guestName }),
    paragraphs: [tOwner("booking.newBody", { guestName: b.guestName, title: b.title }), ...(b.missedApp ? [tOwner("booking.newMissedApp", { app: b.missedApp })] : []), tOwner("booking.newNextBookings")],
    facts: [
      [tOwner("booking.when"), whenText(p.ownerLocale, b.timezone, b.startAt)],
      [tOwner("booking.length"), tOwner("booking.lengthMinutes", { minutes: b.durationMin })],
      [tOwner("booking.bookedBy"), `${b.guestName} (${b.guestEmail})`],
      ...detailFacts(b, tOwner),
      ...(b.note ? ([[tOwner("booking.theirNote"), b.note]] as Facts) : []),
    ],
    action: { label: tOwner("booking.seeBookings"), url: `${webmailUrl()}/booking` },
    // Replying reaches the person who booked.
    replyTo: b.guestEmail,
  }).catch(() => false);
  void sendSystemEmail({
    ...p.guestStyle,
    locale: p.guestLocale,
    to: b.guestEmail,
    subject: tGuest("booking.guestSubject", { title: b.title, owner: b.ownerName }),
    paragraphs: [
      tGuest("booking.guestBody", { guestName: b.guestName, owner: b.ownerName }),
      p.manageUrl ? tGuest("booking.guestNextManage", { owner: b.ownerName }) : tGuest("booking.guestNext", { owner: b.ownerName }),
    ],
    facts: [
      [tGuest("booking.what"), b.title],
      [tGuest("booking.when"), whenText(p.guestLocale, b.timezone, b.startAt)],
      [tGuest("booking.length"), tGuest("booking.lengthMinutes", { minutes: b.durationMin })],
      [tGuest("booking.with"), `${b.ownerName} (${b.ownerEmail})`],
      ...detailFacts(b, tGuest),
    ],
    action: { label: tGuest("booking.manageAction"), url: p.manageUrl },
    attachments: icsFile(b),
    footnote: p.plain ? tGuest("booking.guestFootnotePlain") : tGuest("booking.guestFootnote"),
  }).catch(() => false);
}

export function sendMovedEmails(db: DatabaseSync, b: BookingMailInfo, wasStartAt: string) {
  const p = parties(db, b);
  const { tOwner, tGuest } = p;
  void sendSystemEmail({
    locale: p.ownerLocale,
    to: b.ownerEmail,
    subject: tOwner("booking.movedSubject", { title: b.title, guestName: b.guestName }),
    paragraphs: [tOwner("booking.movedBody", { guestName: b.guestName })],
    facts: [
      [tOwner("booking.when"), whenText(p.ownerLocale, b.timezone, b.startAt)],
      [tOwner("booking.was"), whenText(p.ownerLocale, b.timezone, wasStartAt)],
      [tOwner("booking.bookedBy"), `${b.guestName} (${b.guestEmail})`],
      ...detailFacts(b, tOwner),
    ],
    action: { label: tOwner("booking.seeBookings"), url: `${webmailUrl()}/booking` },
    replyTo: b.guestEmail,
  }).catch(() => false);
  void sendSystemEmail({
    ...p.guestStyle,
    locale: p.guestLocale,
    to: b.guestEmail,
    subject: tGuest("booking.guestMovedSubject", { title: b.title, owner: b.ownerName }),
    paragraphs: [tGuest("booking.guestMovedBody", { guestName: b.guestName, owner: b.ownerName }), tGuest("booking.guestNextManage", { owner: b.ownerName })],
    facts: [
      [tGuest("booking.what"), b.title],
      [tGuest("booking.when"), whenText(p.guestLocale, b.timezone, b.startAt)],
      [tGuest("booking.was"), whenText(p.guestLocale, b.timezone, wasStartAt)],
      [tGuest("booking.with"), `${b.ownerName} (${b.ownerEmail})`],
      ...detailFacts(b, tGuest),
    ],
    action: { label: tGuest("booking.manageAction"), url: p.manageUrl },
    attachments: icsFile(b),
    footnote: p.plain ? tGuest("booking.guestFootnotePlain") : tGuest("booking.guestFootnote"),
  }).catch(() => false);
}

export function sendGuestCancelledEmails(db: DatabaseSync, b: BookingMailInfo) {
  const p = parties(db, b);
  const { tOwner, tGuest } = p;
  void sendSystemEmail({
    locale: p.ownerLocale,
    to: b.ownerEmail,
    subject: tOwner("booking.guestCancelledOwnerSubject", { title: b.title, guestName: b.guestName }),
    paragraphs: [tOwner("booking.guestCancelledOwnerBody", { guestName: b.guestName })],
    facts: [
      [tOwner("booking.when"), whenText(p.ownerLocale, b.timezone, b.startAt)],
      [tOwner("booking.bookedBy"), `${b.guestName} (${b.guestEmail})`],
    ],
    replyTo: b.guestEmail,
  }).catch(() => false);
  void sendSystemEmail({
    ...p.guestStyle,
    locale: p.guestLocale,
    to: b.guestEmail,
    subject: tGuest("booking.guestCancelledSubject", { title: b.title, owner: b.ownerName }),
    paragraphs: [tGuest("booking.guestCancelledBody", { guestName: b.guestName, owner: b.ownerName })],
    facts: [
      [tGuest("booking.what"), b.title],
      [tGuest("booking.when"), whenText(p.guestLocale, b.timezone, b.startAt)],
    ],
    footnote: p.plain ? tGuest("booking.guestFootnotePlain") : tGuest("booking.guestFootnote"),
  }).catch(() => false);
}

/** Sends the guest reminders that are due. The worker runs this every minute. */
export function processDueBookingReminders(db: DatabaseSync, now = new Date()): number {
  const due = takeDueBookingReminders(db, now);
  for (const r of due) {
    const owner = db.prepare("SELECT name, email FROM users WHERE id = ?").get(r.userId) as { name: string; email: string } | undefined;
    if (!owner) continue;
    const page = getBookingPage(db, r.userId);
    const b: BookingMailInfo = {
      userId: r.userId,
      ownerName: owner.name || owner.email,
      ownerEmail: owner.email,
      timezone: page?.timezone || "UTC",
      title: r.title,
      durationMin: r.durationMin,
      hideBranding: Boolean(page?.hideBranding),
      guestName: r.name,
      guestEmail: r.email,
      note: r.note,
      answers: r.answers,
      location: r.location,
      startAt: r.startAt,
      endAt: r.endAt,
      token: r.token,
    };
    const p = parties(db, b);
    const t = p.tGuest;
    const soon = r.hours <= 1;
    void sendSystemEmail({
      ...p.guestStyle,
      locale: p.guestLocale,
      to: b.guestEmail,
      subject: t(soon ? "booking.reminderSubjectHour" : "booking.reminderSubjectDay", { title: b.title, owner: b.ownerName }),
      paragraphs: [
        t(soon ? "booking.reminderBodyHour" : "booking.reminderBodyDays", { guestName: b.guestName, owner: b.ownerName }),
        t("booking.guestNextManage", { owner: b.ownerName }),
      ],
      facts: [
        [t("booking.what"), b.title],
        [t("booking.when"), whenText(p.guestLocale, b.timezone, b.startAt)],
        [t("booking.length"), t("booking.lengthMinutes", { minutes: b.durationMin })],
        [t("booking.with"), `${b.ownerName} (${b.ownerEmail})`],
        ...(b.location ? ([[t("booking.where"), b.location]] as Facts) : []),
      ],
      action: { label: t("booking.manageAction"), url: p.manageUrl },
      footnote: p.plain ? t("booking.guestFootnotePlain") : t("booking.guestFootnote"),
    }).catch(() => false);
  }
  return due.length;
}

/** The page owner cancelled: the guest is told, with a link to pick a new time while the page is on. */
export function sendOwnerCancelledEmail(db: DatabaseSync, b: BookingMailInfo, rebookUrl: string) {
  const p = parties(db, b);
  const t = p.tGuest;
  const title = b.title || t("booking.defaultMeeting");
  void sendSystemEmail({
    ...p.guestStyle,
    locale: p.guestLocale,
    to: b.guestEmail,
    subject: t("booking.cancelledSubject", { title, owner: b.ownerName }),
    paragraphs: [
      t("booking.cancelledBody", { guestName: b.guestName || t("booking.there"), owner: b.ownerName }),
      rebookUrl ? t("booking.cancelledReschedule") : t("booking.cancelledReplyOnly"),
    ],
    facts: [
      [t("booking.what"), title],
      [t("booking.when"), whenText(p.guestLocale, b.timezone, b.startAt)],
    ],
    ...(rebookUrl ? { action: { label: t("booking.pickNewTime"), url: rebookUrl } } : {}),
    footnote: p.plain ? t("booking.guestFootnotePlain") : t("booking.cancelledFootnote"),
  }).catch(() => false);
}
