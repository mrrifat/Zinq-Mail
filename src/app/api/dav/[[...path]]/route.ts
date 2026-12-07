import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import {
  authenticateDavBasicAuth,
  ensureDefaultCalendar,
} from "@/lib/dav/auth";
import { contactToVCard, parseVCard } from "@/lib/dav/vcard";
import { eventToIcs, parseIcsEvent } from "@/lib/dav/ical";

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function davUnauthorized() {
  return new NextResponse("Unauthorized", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Zinq Mail CalDAV/CardDAV"',
    },
  });
}

function davXmlResponse(xmlBody: string, status = 207) {
  return new NextResponse(
    `<?xml version="1.0" encoding="utf-8"?>\n${xmlBody}`,
    {
      status,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        DAV: "1, 2, calendar-access, addressbook",
      },
    }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "OPTIONS, GET, PUT, DELETE, PROPFIND, REPORT",
      DAV: "1, 2, calendar-access, addressbook",
    },
  });
}

async function handleDav(
  req: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  const user = await authenticateDavBasicAuth(
    req.headers.get("authorization"),
    getClientIp(req.headers)
  );
  if (!user) return davUnauthorized();

  const { path = [] } = await context.params;
  const subPath = path.join("/");
  const davMethod = (
    req.headers.get("x-dav-method") || req.method
  ).toUpperCase();
  const db = getDb();

  // Root / principal discovery
  if (!subPath || subPath === "principals" || subPath === "principals/me") {
    return davXmlResponse(`
      <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CARD="urn:ietf:params:xml:ns:carddav">
        <D:response>
          <D:href>/api/dav/</D:href>
          <D:propstat>
            <D:prop>
              <D:resourcetype><D:collection/></D:resourcetype>
              <D:current-user-principal><D:href>/api/dav/principals/me</D:href></D:current-user-principal>
              <C:calendar-home-set><D:href>/api/dav/calendars/</D:href></C:calendar-home-set>
              <CARD:addressbook-home-set><D:href>/api/dav/addressbooks/</D:href></CARD:addressbook-home-set>
            </D:prop>
            <D:status>HTTP/1.1 200 OK</D:status>
          </D:propstat>
        </D:response>
      </D:multistatus>
    `);
  }

  // CalDAV: calendars collection or single calendar
  if (subPath.startsWith("calendars")) {
    const cal = ensureDefaultCalendar(user.id);
    const parts = subPath.split("/").filter(Boolean); // ["calendars", calId?, eventFile?]

    if (parts.length === 1 && (davMethod === "PROPFIND" || davMethod === "GET")) {
      return davXmlResponse(`
        <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/">
          <D:response>
            <D:href>/api/dav/calendars/</D:href>
            <D:propstat>
              <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/api/dav/calendars/${cal.id}/</D:href>
            <D:propstat>
              <D:prop>
                <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
                <D:displayname>${xmlEscape(cal.name)}</D:displayname>
                <CS:getctag>${xmlEscape(cal.ctag)}</CS:getctag>
                <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
        </D:multistatus>
      `);
    }

    if (parts.length === 2 && (davMethod === "PROPFIND" || davMethod === "REPORT")) {
      const events = db
        .prepare("SELECT * FROM calendar_events WHERE calendar_id = ? AND user_id = ?")
        .all(cal.id, user.id) as Array<{
        id: string;
        uid: string;
        summary: string;
        description: string;
        location: string;
        start_at: string;
        end_at: string;
        etag: string;
        ics_raw: string;
      }>;

      const responses = events
        .map((ev) => {
          const ics = ev.ics_raw || eventToIcs(ev);
          return `
            <D:response>
              <D:href>/api/dav/calendars/${cal.id}/${encodeURIComponent(ev.uid)}.ics</D:href>
              <D:propstat>
                <D:prop>
                  <D:getetag>"${xmlEscape(ev.etag || ev.id)}"</D:getetag>
                  <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>
                  ${davMethod === "REPORT" ? `<C:calendar-data>${xmlEscape(ics)}</C:calendar-data>` : ""}
                </D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
          `;
        })
        .join("\n");

      return davXmlResponse(`
        <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
          ${responses}
        </D:multistatus>
      `);
    }

    if (parts.length >= 3) {
      const uid = decodeURIComponent(parts[2]).replace(/\.ics$/i, "");

      if (davMethod === "GET") {
        const ev = db
          .prepare(
            "SELECT * FROM calendar_events WHERE calendar_id = ? AND user_id = ? AND uid = ?"
          )
          .get(cal.id, user.id, uid) as
          | {
              id: string;
              uid: string;
              summary: string;
              description: string;
              location: string;
              start_at: string;
              end_at: string;
              etag: string;
              ics_raw: string;
            }
          | undefined;
        if (!ev) return new NextResponse("Not found", { status: 404 });
        return new NextResponse(ev.ics_raw || eventToIcs(ev), {
          status: 200,
          headers: {
            "Content-Type": "text/calendar; charset=utf-8",
            ETag: `"${ev.etag || ev.id}"`,
          },
        });
      }

      if (davMethod === "PUT") {
        const rawIcs = await req.text();
        const parsed = parseIcsEvent(rawIcs);
        const finalUid = parsed.uid || uid;
        const etag = crypto.randomBytes(8).toString("hex");
        const now = new Date().toISOString();

        const existing = db
          .prepare(
            "SELECT id FROM calendar_events WHERE calendar_id = ? AND user_id = ? AND uid = ?"
          )
          .get(cal.id, user.id, finalUid) as { id: string } | undefined;

        if (existing) {
          db.prepare(
            `UPDATE calendar_events
             SET summary = ?, description = ?, location = ?, start_at = ?, end_at = ?, ics_raw = ?, etag = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            parsed.summary,
            parsed.description,
            parsed.location,
            parsed.start_at,
            parsed.end_at,
            rawIcs,
            etag,
            now,
            existing.id
          );
          return new NextResponse(null, { status: 204, headers: { ETag: `"${etag}"` } });
        }

        db.prepare(
          `INSERT INTO calendar_events (
            id, calendar_id, user_id, uid, summary, description, location, start_at, end_at, ics_raw, etag, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          cal.id,
          user.id,
          finalUid,
          parsed.summary,
          parsed.description,
          parsed.location,
          parsed.start_at,
          parsed.end_at,
          rawIcs,
          etag,
          now,
          now
        );
        return new NextResponse(null, { status: 201, headers: { ETag: `"${etag}"` } });
      }

      if (davMethod === "DELETE") {
        db.prepare(
          "DELETE FROM calendar_events WHERE calendar_id = ? AND user_id = ? AND uid = ?"
        ).run(cal.id, user.id, uid);
        return new NextResponse(null, { status: 204 });
      }
    }
  }

  // CardDAV: addressbooks collection or contacts
  if (subPath.startsWith("addressbooks")) {
    const parts = subPath.split("/").filter(Boolean); // ["addressbooks", "default"?, contactFile?]

    if (parts.length === 1 && (davMethod === "PROPFIND" || davMethod === "GET")) {
      return davXmlResponse(`
        <D:multistatus xmlns:D="DAV:" xmlns:CARD="urn:ietf:params:xml:ns:carddav">
          <D:response>
            <D:href>/api/dav/addressbooks/</D:href>
            <D:propstat>
              <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/api/dav/addressbooks/default/</D:href>
            <D:propstat>
              <D:prop>
                <D:resourcetype><D:collection/><CARD:addressbook/></D:resourcetype>
                <D:displayname>Contacts</D:displayname>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
        </D:multistatus>
      `);
    }

    if (parts.length === 2 && (davMethod === "PROPFIND" || davMethod === "REPORT")) {
      const contacts = db
        .prepare("SELECT * FROM contacts WHERE user_id = ?")
        .all(user.id) as Array<{
        id: string;
        email: string;
        name: string;
        company: string;
        phone: string;
        notes: string;
        updated_at: string;
      }>;

      const responses = contacts
        .map((c) => {
          const vcf = contactToVCard(c);
          return `
            <D:response>
              <D:href>/api/dav/addressbooks/default/${encodeURIComponent(c.id)}.vcf</D:href>
              <D:propstat>
                <D:prop>
                  <D:getetag>"${xmlEscape(c.id)}"</D:getetag>
                  <D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>
                  ${davMethod === "REPORT" ? `<CARD:address-data>${xmlEscape(vcf)}</CARD:address-data>` : ""}
                </D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
          `;
        })
        .join("\n");

      return davXmlResponse(`
        <D:multistatus xmlns:D="DAV:" xmlns:CARD="urn:ietf:params:xml:ns:carddav">
          ${responses}
        </D:multistatus>
      `);
    }

    if (parts.length >= 3) {
      const contactId = decodeURIComponent(parts[2]).replace(/\.vcf$/i, "");

      if (davMethod === "GET") {
        const c = db
          .prepare("SELECT * FROM contacts WHERE user_id = ? AND id = ?")
          .get(user.id, contactId) as
          | {
              id: string;
              email: string;
              name: string;
              company: string;
              phone: string;
              notes: string;
            }
          | undefined;
        if (!c) return new NextResponse("Not found", { status: 404 });
        return new NextResponse(contactToVCard(c), {
          status: 200,
          headers: {
            "Content-Type": "text/vcard; charset=utf-8",
            ETag: `"${c.id}"`,
          },
        });
      }

      if (davMethod === "PUT") {
        const rawVcf = await req.text();
        const parsed = parseVCard(rawVcf);
        if (!parsed.email) {
          return new NextResponse("Missing EMAIL in vCard", { status: 400 });
        }
        const now = new Date().toISOString();
        const existing = db
          .prepare("SELECT id FROM contacts WHERE user_id = ? AND (id = ? OR email = ?)")
          .get(user.id, contactId, parsed.email) as { id: string } | undefined;

        if (existing) {
          db.prepare(
            `UPDATE contacts SET name = ?, email = ?, company = ?, phone = ?, notes = ?, updated_at = ? WHERE id = ?`
          ).run(
            parsed.name,
            parsed.email,
            parsed.company,
            parsed.phone,
            parsed.notes,
            now,
            existing.id
          );
          return new NextResponse(null, { status: 204, headers: { ETag: `"${existing.id}"` } });
        }

        const newId = parsed.uid || contactId || crypto.randomUUID();
        db.prepare(
          `INSERT INTO contacts (id, user_id, email, name, company, phone, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId,
          user.id,
          parsed.email,
          parsed.name,
          parsed.company,
          parsed.phone,
          parsed.notes,
          now,
          now
        );
        return new NextResponse(null, { status: 201, headers: { ETag: `"${newId}"` } });
      }

      if (davMethod === "DELETE") {
        db.prepare("DELETE FROM contacts WHERE user_id = ? AND id = ?").run(
          user.id,
          contactId
        );
        return new NextResponse(null, { status: 204 });
      }
    }
  }

  return new NextResponse("Not Found", { status: 404 });
}

export const GET = handleDav;
export const POST = handleDav;
export const PUT = handleDav;
export const DELETE = handleDav;
