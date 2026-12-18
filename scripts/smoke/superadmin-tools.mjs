// Platform tools: delete organisation (owner and platform owner), user lookup
// and support actions, sending pause, free sign-up controls, announcements,
// revenue, system health, and what each staff role may do.
// Run after smoke.mjs (needs the owner@zinqmail.com platform owner).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { signupProof } from "./signup-helper.mjs";

const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 160)]);
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = r.headers.get("set-cookie");
  let data;
  const t = await r.text();
  try {
    data = JSON.parse(t);
  } catch {
    data = t.slice(0, 150);
  }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const login = async (email, password) => (await req("", "POST", "/api/auth/login", { email, password })).cookie;
const fakeLog = () => (fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "");
const job = (name, days) =>
  JSON.parse(execFileSync("npx", ["tsx", "scripts/smoke/run-job.ts", name, String(days)], { encoding: "utf8" }).trim().split("\n").pop());

const platformOwner = await login("owner@zinqmail.com", "Sm0ke-test-pass");
check("platform owner signs in", Boolean(platformOwner));

// A business organisation with an owner and a member.
const domain = `sa-${stamp}.test`;
const orgName = `Tools Co ${stamp}`;
const signup = await req("", "POST", "/api/cloud/signup", {
  verifiedToken: await signupProof(BASE),
  orgName,
  domainName: domain,
  ownerName: "Tess Owner",
  username: "tess",
  password: "Owner-pass-123",
  planId: "team",
});
check("org signup", signup.status === 201, signup.status);
const owner = signup.cookie;
const me = await req(owner, "GET", "/api/auth/me");
const orgId = me.data?.user?.org_id || me.data?.org?.id;
const domainId = me.data?.domains?.[0]?.id;
await req(owner, "POST", "/api/admin/users", { name: "Max Member", username: "max", domainId, password: "Pass-word-123", role: "member" });
let member = await login(`max@${domain}`, "Pass-word-123");
check("member signs in", Boolean(member));

// Owner deletes and then keeps the organisation.
let r = await req(member, "GET", "/api/admin/org-deletion");
check("member can't see Delete organisation", r.status === 403, r.status);
r = await req(owner, "POST", "/api/admin/org-deletion", { password: "Owner-pass-123", confirmName: "Wrong name" });
check("wrong organisation name refused", r.status === 400, r.status);
r = await req(owner, "POST", "/api/admin/org-deletion", { password: "nope", confirmName: orgName });
check("wrong password refused", r.status === 401, r.status);
r = await req(owner, "POST", "/api/admin/org-deletion", { password: "Owner-pass-123", confirmName: orgName.toLowerCase() });
check("owner schedules deletion", r.status === 200 && r.data?.purgeAfter, `${r.status} ${JSON.stringify(r.data)}`);
check("owners emailed about the deletion", fakeLog().includes(`subject=${orgName} will be deleted`));
r = await req(owner, "POST", "/api/messages", { to: ["client@example.org"], subject: "While deleting", textBody: "hi" });
check("sending is off while deletion is scheduled", r.status === 402 || r.status === 403, r.status);
r = await req(owner, "DELETE", "/api/admin/org-deletion");
check("owner cancels deletion", r.status === 200, r.status);
r = await req(owner, "POST", "/api/messages", { to: ["client@example.org"], subject: "After cancel", textBody: "hi" });
check("sending works again after cancelling", r.status === 200, `${r.status} ${JSON.stringify(r.data).slice(0, 80)}`);

// Staff roles: support can look, not change.
await req(platformOwner, "POST", "/api/superadmin/staff", { email: `max@${domain}`, staffRole: "support" });
member = await login(`max@${domain}`, "Pass-word-123");
const memberId = (await req(member, "GET", "/api/auth/me")).data?.user?.id;
for (const [path, want] of [
  ["/api/superadmin/users?q=tess", 200],
  ["/api/superadmin/revenue", 200],
  ["/api/superadmin/sending-health", 200],
  ["/api/superadmin/free-controls", 200],
  ["/api/superadmin/system-health", 200],
  ["/api/superadmin/announcements", 200],
]) {
  r = await req(member, "GET", path);
  check(`support reads ${path}`, r.status === want, r.status);
}
for (const [path, body] of [
  ["/api/superadmin/users/actions", { action: "suspend", userId: memberId, reason: "testing roles" }],
  ["/api/superadmin/sending-health", { orgId, paused: true, reason: "testing roles", confirm: true }],
  ["/api/superadmin/free-controls", { op: "reserve", name: `x${stamp}` }],
  ["/api/superadmin/announcements", { message: "Hello there", level: "info", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600e3).toISOString() }],
  ["/api/superadmin/org-deletion", { orgId, confirmName: orgName, reason: "testing roles" }],
]) {
  r = await req(member, "POST", path, body);
  check(`support can't change ${path}`, r.status === 403, r.status);
}
r = await req(owner, "GET", "/api/superadmin/users?q=tess");
check("a customer gets nothing from staff routes", r.status === 403 || r.status === 404, r.status);

// User lookup and support actions (platform owner).
r = await req(platformOwner, "GET", `/api/superadmin/users?q=${encodeURIComponent(`tess@${domain}`)}`);
const tess = r.data?.results?.find((h) => h.email === `tess@${domain}`);
check("lookup finds the owner", Boolean(tess), JSON.stringify(r.data).slice(0, 100));
r = await req(platformOwner, "GET", `/api/superadmin/users?id=${tess?.id}`);
check("details show organisation and last sign-in", r.data?.user?.org?.name === orgName && r.data?.user?.lastSignIn, JSON.stringify(r.data?.user).slice(0, 120));
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "suspend", userId: tess?.id, reason: "" });
check("an action needs a reason", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "reset_2fa", userId: tess?.id, reason: "lost phone" });
check("2FA reset needs how identity was checked", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "reset_2fa", userId: tess?.id, reason: "lost phone", verification: "code to recovery email" });
check("2FA reset with a check", r.status === 200, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "suspend", userId: tess?.id, reason: "support test" });
check("suspend", r.status === 200, r.status);
r = await req("", "POST", "/api/auth/login", { email: `tess@${domain}`, password: "Owner-pass-123" });
check("suspended person can't sign in", r.status === 403, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "unsuspend", userId: tess?.id, reason: "support test done" });
check("unsuspend", r.status === 200, r.status);
const tessAgain = await login(`tess@${domain}`, "Owner-pass-123");
check("signs in again", Boolean(tessAgain));
r = await req(platformOwner, "POST", "/api/superadmin/users/actions", { action: "clear_rate_limits", userId: tess?.id, reason: "locked out" });
check("clear sign-in limits", r.status === 200, r.status);
r = await req(tessAgain, "GET", "/api/settings/security-log");
const support = (r.data?.events || []).filter((e) => e.type === "support.action");
check("the person sees support changes in their log", support.length >= 3, support.length);
check("their log doesn't show the staff member's IP", support.every((e) => !e.ip), JSON.stringify(support[0]));

// Sending pause.
r = await req(platformOwner, "GET", "/api/superadmin/sending-health");
check("sending health lists organisations", r.status === 200 && Array.isArray(r.data?.orgs), r.status);
r = await req(platformOwner, "POST", "/api/superadmin/sending-health", { orgId, paused: true, reason: "too many bounces" });
check("pause needs a confirm", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/sending-health", { orgId, paused: true, reason: "too many bounces", confirm: true });
check("pause sending", r.status === 200, r.status);
r = await req(tessAgain, "POST", "/api/messages", { to: ["client@example.org"], subject: "While paused", textBody: "hi" });
check("paused organisation can't send", r.status === 402 || r.status === 403, r.status);
check("owner emailed about the pause", fakeLog().includes(`subject=Sending is paused for ${orgName}`));
r = await req(platformOwner, "POST", "/api/superadmin/sending-health", { orgId, paused: false, reason: "fixed their list", confirm: true });
check("resume sending", r.status === 200, r.status);

// Free sign-up controls.
r = await req(platformOwner, "POST", "/api/superadmin/free-controls", { op: "block", kind: "domain", value: `blocked-${stamp}.test`, reason: "spam wave" });
check("block an email domain", r.status === 200, r.status);
const blockId = r.data?.block?.id;
r = await req(tessAgain, "POST", "/api/settings/recovery-email", { email: `me@blocked-${stamp}.test` });
check("blocked domain refused as recovery email", r.status === 400, r.status);
r = await req(tessAgain, "POST", "/api/settings/recovery-email", { email: "me@mailinator.com" });
check("throwaway address refused", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/free-controls", { op: "block", kind: "ip", value: "not an ip", reason: "x" });
check("bad IP refused", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/free-controls", { op: "reserve", name: `brand${stamp}` });
check("reserve a name", r.status === 200, r.status);
r = await req(platformOwner, "GET", "/api/superadmin/free-controls");
check("reserved list has it (and the defaults)", r.data?.reserved?.includes(`brand${stamp}`) && r.data?.reserved?.includes("admin"), r.data?.reserved?.length);
await req(platformOwner, "POST", "/api/superadmin/free-controls", { op: "unreserve", name: `brand${stamp}` });
r = await req(platformOwner, "POST", "/api/superadmin/free-controls", { op: "unblock", id: blockId });
check("remove block", r.status === 200, r.status);

// Announcements.
r = await req(platformOwner, "POST", "/api/superadmin/announcements", {
  message: `Maintenance ${stamp}`,
  level: "maintenance",
  startsAt: new Date(Date.now() - 60e3).toISOString(),
  endsAt: new Date(Date.now() + 3600e3).toISOString(),
});
check("publish a notice", r.status === 200, r.status);
const annId = r.data?.announcement?.id;
r = await req(tessAgain, "GET", "/api/announcements");
check("webmail sees the notice", r.data?.announcements?.some((a) => a.id === annId), JSON.stringify(r.data).slice(0, 100));
await req(platformOwner, "DELETE", `/api/superadmin/announcements?id=${annId}`);
r = await req(tessAgain, "GET", "/api/announcements");
check("ended notice is gone", !r.data?.announcements?.some((a) => a.id === annId));

// Revenue and system health.
r = await req(platformOwner, "GET", "/api/superadmin/revenue");
check("revenue summary", r.status === 200 && typeof r.data?.mrrUsd === "number" && r.data?.signups?.length === 30, r.status);
r = await req(platformOwner, "GET", "/api/superadmin/system-health");
check("system health checks", r.status === 200 && r.data?.checks?.some((c) => c.key === "worker"), JSON.stringify(r.data).slice(0, 120));

// Platform owner deletes the organisation; the purge runs after 30 days.
r = await req(platformOwner, "POST", "/api/superadmin/org-deletion", { orgId, confirmName: "nope", reason: "abuse report" });
check("staff delete needs the exact name", r.status === 400, r.status);
r = await req(platformOwner, "POST", "/api/superadmin/org-deletion", { orgId, confirmName: orgName, reason: "abuse report 123" });
check("platform owner schedules deletion", r.status === 200, r.status);
r = await req(tessAgain, "DELETE", "/api/admin/org-deletion");
check("owner can't cancel a deletion support started", r.status === 403, r.status);
const early = job("org-purge", 1);
check("nothing purged before 30 days", early.purged === 0, JSON.stringify(early));
const late = job("org-purge", 31);
check("purged after 30 days", late.purged >= 1, JSON.stringify(late));
r = await req(platformOwner, "GET", "/api/superadmin/orgs");
check("organisation is gone", !r.data?.orgs?.some((o) => o.id === orgId));
r = await req("", "POST", "/api/auth/login", { email: `tess@${domain}`, password: "Owner-pass-123" });
check("its people can't sign in", r.status === 401, r.status);

r = await req(platformOwner, "GET", "/api/superadmin/audit");
const actions = new Set((r.data?.entries || r.data?.audit || []).map((e) => e.action));
for (const a of ["support.reset_2fa", "support.suspend", "sending.paused", "free.block_added", "announcement.created", "org.delete_scheduled"]) {
  check(`audit log has ${a}`, actions.has(a));
}

const pass = out.filter((x) => x[1]).length;
for (const [n, ok, info] of out) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : `  (${info})`}`);
console.log(`\n${pass}/${out.length} passed`);
process.exit(pass === out.length ? 0 : 1);
