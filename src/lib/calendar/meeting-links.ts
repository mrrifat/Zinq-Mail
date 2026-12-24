/**
 * Google Meet and Zoom for booking pages. A person connects their own account
 * once; after that each booking gets a new meeting in it. Google is asked only
 * for the meetings Zinq makes, never for the calendar.
 *
 * Tokens are stored sealed with a key derived from ZINQ_JWT_SECRET, so
 * rotating that secret means everyone has to connect again.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { jwtVerify, SignJWT } from "jose";
import { getJwtSecret } from "../auth";

export const MEETING_APPS = ["meet", "zoom"] as const;
export type MeetingApp = (typeof MEETING_APPS)[number];
export const MEETING_APP_NAMES: Record<MeetingApp, string> = { meet: "Google Meet", zoom: "Zoom" };

export const isMeetingApp = (v: unknown): v is MeetingApp => (MEETING_APPS as readonly unknown[]).includes(v);

const GOOGLE_SCOPE = "https://www.googleapis.com/auth/meetings.space.created";
const STATE_AUDIENCE = "zinq-meeting-link";
const TIMEOUT_MS = 8000;

/** The name each app has in its registered return address. */
const PATH_NAME: Record<MeetingApp, string> = { meet: "google", zoom: "zoom" };
export const meetingAppFromPath = (name: string): MeetingApp | null => MEETING_APPS.find((a) => PATH_NAME[a] === name) || null;
export const meetingCallbackPath = (app: MeetingApp) => `/api/calendar/video/${PATH_NAME[app]}/callback`;
export const meetingCookie = (app: MeetingApp) => `zinq_video_${app}`;

const env = (name: string) => (process.env[name] || "").trim();

function settings(app: MeetingApp) {
  // Tests point this at a local stand-in for both services.
  const fake = env("ZINQ_VIDEO_API_BASE").replace(/\/+$/, "");
  return app === "meet"
    ? {
        id: env("GOOGLE_MEET_CLIENT_ID"),
        secret: env("GOOGLE_MEET_CLIENT_SECRET"),
        testers: env("GOOGLE_MEET_TESTERS"),
        authorize: fake ? `${fake}/google/authorize` : "https://accounts.google.com/o/oauth2/v2/auth",
        token: fake ? `${fake}/google/token` : "https://oauth2.googleapis.com/token",
        revoke: fake ? `${fake}/google/revoke` : "https://oauth2.googleapis.com/revoke",
        api: fake ? `${fake}/google` : "https://meet.googleapis.com",
      }
    : {
        id: env("ZOOM_CLIENT_ID"),
        secret: env("ZOOM_CLIENT_SECRET"),
        testers: env("ZOOM_TESTERS"),
        authorize: fake ? `${fake}/zoom/authorize` : "https://zoom.us/oauth/authorize",
        token: fake ? `${fake}/zoom/token` : "https://zoom.us/oauth/token",
        revoke: fake ? `${fake}/zoom/revoke` : "https://zoom.us/oauth/revoke",
        api: fake ? `${fake}/zoom` : "https://api.zoom.us",
      };
}

/**
 * Whether this person can connect the app. Until Google or Zoom has approved
 * Zinq, *_TESTERS lists the only addresses that see it; empty means everyone.
 */
export function isMeetingAppOffered(app: MeetingApp, email: string): boolean {
  const s = settings(app);
  if (!s.id || !s.secret) return false;
  const testers = s.testers.toLowerCase().split(/[\s,]+/).filter(Boolean);
  return !testers.length || testers.includes(email.trim().toLowerCase());
}

/* ---------- Stored connections ---------- */

const readyDbs = new WeakSet<object>();
function ensureTable(db: DatabaseSync) {
  if (readyDbs.has(db)) return;
  db.prepare(
    `CREATE TABLE IF NOT EXISTS meeting_connections (
      user_id TEXT NOT NULL,
      app TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      broken_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, app)
    )`
  ).run();
  readyDbs.add(db);
}

const sealKey = () => Buffer.from(crypto.hkdfSync("sha256", Buffer.from(getJwtSecret()), Buffer.alloc(0), "zinq-meeting-token-v1", 32));

export function sealToken(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", sealKey(), iv);
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

export function openToken(sealed: string): string {
  const buf = Buffer.from(sealed, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", sealKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

interface Row {
  access_token: string;
  refresh_token: string;
  expires_at: string;
  broken_at: string;
}

function getRow(db: DatabaseSync, userId: string, app: MeetingApp): Row | undefined {
  ensureTable(db);
  return db
    .prepare("SELECT access_token, refresh_token, expires_at, broken_at FROM meeting_connections WHERE user_id = ? AND app = ?")
    .get(userId, app) as unknown as Row | undefined;
}

export type MeetingConnection = "off" | "on" | "broken";

export function meetingConnection(db: DatabaseSync, userId: string, app: MeetingApp): MeetingConnection {
  const row = getRow(db, userId, app);
  return !row ? "off" : row.broken_at ? "broken" : "on";
}

/** The apps to show in booking settings: the ones on offer, and any already connected. */
export function listMeetingApps(db: DatabaseSync, userId: string, email: string) {
  return MEETING_APPS.map((app) => ({
    app,
    name: MEETING_APP_NAMES[app],
    connectPath: `/api/calendar/video/${PATH_NAME[app]}`,
    status: meetingConnection(db, userId, app),
    offered: isMeetingAppOffered(app, email),
  })).filter((a) => a.offered || a.status !== "off");
}

/* ---------- Sign-in at Google or Zoom ---------- */

interface MeetingState {
  userId: string;
  app: MeetingApp;
  /** A company's own sign-in address to hand the answer back to; empty for our own host. */
  returnHost: string;
  redirectUri: string;
}

const sha256Url = (value: string) => crypto.createHash("sha256").update(value).digest("base64url");

/** The one return address registered with each service, whichever host the person is on. */
export function meetingRedirectUri(app: MeetingApp, requestOrigin: string): string {
  const base = process.env.ZINQ_WEBMAIL_URL || process.env.NEXT_PUBLIC_APP_URL || requestOrigin;
  return `${base.replace(/\/+$/, "")}${meetingCallbackPath(app)}`;
}

/** The sign-in page to open, plus the one-time secret to keep in this browser's cookie. */
export async function startMeetingSignIn(state: MeetingState): Promise<{ url: string; verifier: string }> {
  const s = settings(state.app);
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = sha256Url(verifier);
  const signed = await new SignJWT({ ...state, challenge })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(STATE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(getJwtSecret());
  const url = new URL(s.authorize);
  url.search = new URLSearchParams({
    client_id: s.id,
    response_type: "code",
    redirect_uri: state.redirectUri,
    state: signed,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Google gives a lasting connection only when asked this way. Zoom's permissions are set in its app.
    ...(state.app === "meet" ? { scope: GOOGLE_SCOPE, access_type: "offline", prompt: "consent" } : {}),
  }).toString();
  return { url: url.toString(), verifier };
}

export async function readMeetingState(raw: string): Promise<(MeetingState & { challenge: string }) | null> {
  try {
    const { payload } = await jwtVerify(raw, getJwtSecret(), { audience: STATE_AUDIENCE });
    return payload as unknown as MeetingState & { challenge: string };
  } catch {
    return null;
  }
}

/** True when the sign-in was started in this same browser. */
export const matchesMeetingVerifier = (challenge: string, verifier: string) => Boolean(verifier) && sha256Url(verifier) === challenge;

/** The service said no to the connection itself, so only connecting again helps. */
class ConnectionLost extends Error {}

const basicAuth = (app: MeetingApp) => {
  const s = settings(app);
  return `Basic ${Buffer.from(`${s.id}:${s.secret}`).toString("base64")}`;
};

async function requestTokens(app: MeetingApp, params: Record<string, string>) {
  const res = await fetch(settings(app).token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth(app) },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };
  if (!res.ok || !data.access_token) {
    const message = `${MEETING_APP_NAMES[app]} token request refused: ${data.error || res.status}`;
    throw data.error === "invalid_grant" ? new ConnectionLost(message) : new Error(message);
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || params.refresh_token || "",
    expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString(),
    scope: data.scope || "",
  };
}

/** Swaps the sign-in code for a lasting connection and saves it. */
export async function connectMeetingApp(db: DatabaseSync, userId: string, app: MeetingApp, code: string, verifier: string, redirectUri: string) {
  const t = await requestTokens(app, { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
  if (!t.refreshToken) throw new Error(`${MEETING_APP_NAMES[app]} gave no lasting connection`);
  if (app === "meet" && !t.scope.split(" ").includes(GOOGLE_SCOPE)) throw new Error("Google Meet permission was not given");
  ensureTable(db);
  db.prepare(
    `INSERT INTO meeting_connections (user_id, app, access_token, refresh_token, expires_at, broken_at, created_at) VALUES (?, ?, ?, ?, ?, '', ?)
     ON CONFLICT (user_id, app) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token,
       expires_at = excluded.expires_at, broken_at = '', created_at = excluded.created_at`
  ).run(userId, app, sealToken(t.accessToken), sealToken(t.refreshToken), t.expiresAt, new Date().toISOString());
}

/** Forgets the connection here and tells Google or Zoom to end it too. */
export async function disconnectMeetingApp(db: DatabaseSync, userId: string, app: MeetingApp) {
  const row = getRow(db, userId, app);
  if (!row) return;
  db.prepare("DELETE FROM meeting_connections WHERE user_id = ? AND app = ?").run(userId, app);
  try {
    // Google ends everything through the lasting token; Zoom takes the current one.
    const token = openToken(app === "meet" ? row.refresh_token : row.access_token);
    await fetch(settings(app).revoke, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...(app === "zoom" ? { Authorization: basicAuth(app) } : {}) },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    console.warn(`[Zinq Booking] could not end a ${MEETING_APP_NAMES[app]} connection at the provider; it is removed here`);
  }
}

const refreshing = new Map<string, Promise<string>>();

/** A token that works now. Zoom replaces the lasting token on every refresh, so only one refresh runs at a time. */
async function accessToken(db: DatabaseSync, userId: string, app: MeetingApp, renew = false): Promise<string> {
  const row = getRow(db, userId, app);
  if (!row || row.broken_at) throw new Error(`${MEETING_APP_NAMES[app]} is not connected`);
  if (!renew && new Date(row.expires_at).getTime() > Date.now() + 60_000) return openToken(row.access_token);
  const key = `${userId}:${app}`;
  const running = refreshing.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const t = await requestTokens(app, { grant_type: "refresh_token", refresh_token: openToken(row.refresh_token) });
      // Only over the token we used: a new connection made meanwhile stays.
      db.prepare("UPDATE meeting_connections SET access_token = ?, refresh_token = ?, expires_at = ? WHERE user_id = ? AND app = ? AND refresh_token = ?").run(
        sealToken(t.accessToken),
        sealToken(t.refreshToken),
        t.expiresAt,
        userId,
        app,
        row.refresh_token
      );
      return t.accessToken;
    } catch (e) {
      if (e instanceof ConnectionLost) {
        db.prepare("UPDATE meeting_connections SET broken_at = ? WHERE user_id = ? AND app = ? AND refresh_token = ?").run(
          new Date().toISOString(),
          userId,
          app,
          row.refresh_token
        );
      }
      throw e;
    }
  })().finally(() => refreshing.delete(key));
  refreshing.set(key, job);
  return job;
}

async function call(db: DatabaseSync, userId: string, app: MeetingApp, method: string, path: string, body?: unknown): Promise<Response> {
  const send = (token: string) =>
    fetch(`${settings(app).api}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  const res = await send(await accessToken(db, userId, app));
  return res.status === 401 ? send(await accessToken(db, userId, app, true)) : res;
}

/* ---------- Meetings ---------- */

export interface MadeMeeting {
  app: MeetingApp;
  id: string;
  link: string;
}

/** Makes the meeting for one booking, or null when it can't: the booking then uses a free video room instead. */
export async function createMeeting(
  db: DatabaseSync,
  userId: string,
  app: MeetingApp,
  info: { title: string; startAt: string; durationMin: number }
): Promise<MadeMeeting | null> {
  try {
    if (app === "meet") {
      // Open: the guest has a private link, so they shouldn't have to knock. Some companies don't allow that; then their own rule applies.
      let res = await call(db, userId, app, "POST", "/v2/spaces", { config: { accessType: "OPEN" } });
      if (res.status === 400 || res.status === 403) res = await call(db, userId, app, "POST", "/v2/spaces", {});
      const data = (await res.json().catch(() => ({}))) as { name?: string; meetingUri?: string };
      if (!res.ok || !data.name || !data.meetingUri?.startsWith("https://")) throw new Error(`Google Meet answered ${res.status}`);
      return { app, id: data.name, link: data.meetingUri };
    }
    const res = await call(db, userId, app, "POST", "/v2/users/me/meetings", {
      topic: info.title.slice(0, 200),
      type: 2,
      start_time: info.startAt.replace(/\.\d{3}Z$/, "Z"),
      duration: info.durationMin,
      timezone: "UTC",
    });
    const data = (await res.json().catch(() => ({}))) as { id?: number | string; join_url?: string };
    if (!res.ok || !data.id || !data.join_url?.startsWith("https://")) throw new Error(`Zoom answered ${res.status}`);
    return { app, id: String(data.id), link: data.join_url };
  } catch (e) {
    console.warn(`[Zinq Booking] no ${MEETING_APP_NAMES[app]} link made: ${e instanceof Error ? e.message : "unknown error"}`);
    return null;
  }
}

/** A moved booking keeps its link. Zoom also shows a time, so that follows; a Meet link has none. */
export async function moveMeeting(db: DatabaseSync, userId: string, m: { app: string; id: string }, startAt: string, durationMin: number) {
  if (m.app !== "zoom" || !m.id) return;
  try {
    const res = await call(db, userId, "zoom", "PATCH", `/v2/meetings/${encodeURIComponent(m.id)}`, {
      start_time: startAt.replace(/\.\d{3}Z$/, "Z"),
      duration: durationMin,
      timezone: "UTC",
    });
    if (!res.ok) throw new Error(`Zoom answered ${res.status}`);
  } catch (e) {
    console.warn(`[Zinq Booking] a Zoom meeting kept its old time: ${e instanceof Error ? e.message : "unknown error"}`);
  }
}

/** Removes a cancelled booking's Zoom meeting. Google has no way to delete a Meet link; it just goes unused. */
export async function deleteMeeting(db: DatabaseSync, userId: string, m: { app: string; id: string }) {
  if (m.app !== "zoom" || !m.id) return;
  try {
    const res = await call(db, userId, "zoom", "DELETE", `/v2/meetings/${encodeURIComponent(m.id)}`);
    if (!res.ok && res.status !== 404) throw new Error(`Zoom answered ${res.status}`);
  } catch (e) {
    console.warn(`[Zinq Booking] a Zoom meeting was not deleted: ${e instanceof Error ? e.message : "unknown error"}`);
  }
}
