// A stand-in for Google (Meet) and Zoom: sign-in, tokens, meetings. Used by
// meeting-links.mjs and tests/meeting-links.test.ts.
import http from "node:http";

export async function startFakeVideo(port = 0) {
  const state = {
    /** What was asked, newest last. @type {any[]} */
    calls: [],
    /** Working tokens per app. */
    access: { google: "", zoom: "" },
    refresh: { google: "", zoom: "" },
    /** Turn on to make a service fail. */
    refuseRefresh: false,
    failMeetings: false,
    refuseOpen: false,
    noScope: false,
    delayMs: 0,
    /** Runs before a new meeting is answered. @type {null | (() => unknown)} */
    onCreate: null,
    n: 0,
  };
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on("data", (c) => parts.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(parts).toString();
      const url = new URL(req.url, "http://x");
      const [, app, ...rest] = url.pathname.split("/");
      const path = `/${rest.join("/")}`;
      const send = (status, data) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(data === undefined ? "" : JSON.stringify(data));
      };
      if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
      if (path === "/authorize") {
        const to = new URL(url.searchParams.get("redirect_uri"));
        to.searchParams.set("code", `code-${app}`);
        to.searchParams.set("state", url.searchParams.get("state"));
        state.calls.push({ app, method: "GET", path, query: Object.fromEntries(url.searchParams) });
        res.writeHead(302, { location: to.toString() });
        return res.end();
      }
      const isForm = path === "/token" || path === "/revoke";
      const body = isForm ? Object.fromEntries(new URLSearchParams(raw)) : raw ? JSON.parse(raw) : null;
      state.calls.push({ app, method: req.method, path, body, auth: req.headers.authorization || "" });
      if (path === "/token") {
        if (body.grant_type === "refresh_token" && (state.refuseRefresh || body.refresh_token !== state.refresh[app])) return send(400, { error: "invalid_grant" });
        if (body.grant_type === "authorization_code" && (body.code !== `code-${app}` || !body.code_verifier)) return send(400, { error: "invalid_grant" });
        state.n++;
        state.access[app] = `access-${app}-${state.n}`;
        // Zoom replaces the lasting token every time; Google sends it only at sign-in.
        const fresh = app === "zoom" || body.grant_type === "authorization_code";
        if (fresh) state.refresh[app] = `refresh-${app}-${state.n}`;
        return send(200, {
          access_token: state.access[app],
          expires_in: 3600,
          ...(fresh ? { refresh_token: state.refresh[app] } : {}),
          scope: app === "google" ? (state.noScope ? "openid" : "https://www.googleapis.com/auth/meetings.space.created") : "meeting:write:meeting",
        });
      }
      if (path === "/revoke") return send(200, {});
      if (req.headers.authorization !== `Bearer ${state.access[app]}`) return send(401, { error: "expired" });
      if (state.failMeetings) return send(500, {});
      if (app === "google" && path === "/v2/spaces") {
        if (state.refuseOpen && body?.config) return send(403, {});
        if (state.onCreate) await state.onCreate();
        const code = `abc-defg-${String(++state.n).padStart(3, "0")}`;
        return send(200, { name: `spaces/${code}`, meetingUri: `https://meet.google.com/${code}` });
      }
      if (app === "zoom" && path === "/v2/users/me/meetings") {
        if (state.onCreate) await state.onCreate();
        const id = 90000000000 + ++state.n;
        return send(201, { id, join_url: `https://us05web.zoom.us/j/${id}?pwd=secret${state.n}` });
      }
      if (app === "zoom" && path.startsWith("/v2/meetings/")) return send(204);
      send(404, {});
    });
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
