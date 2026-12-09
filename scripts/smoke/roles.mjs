import { signupProof } from "./signup-helper.mjs";
// Roles (ROLES.md): owner/admin/member limits, last owner, billing owner-only,
// and a free user starting their own organization and adding a domain.
// The free part needs free signups open (see README); it is skipped otherwise.
// Usage: node roles.mjs http://localhost:3005
const BASE = process.argv[2] || "http://localhost:3005";
const stamp = Date.now().toString(36);
const out = [];
const check = (name, ok, info = "") => out.push([name, Boolean(ok), String(info).slice(0, 140)]);

async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const login = async (email, password) => (await req("", "POST", "/api/auth/login", { email, password })).cookie;

const domain = `roles-${stamp}.test`;
const signup = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Roles Co", domainName: domain, ownerName: "Olga Owner", username: "owner", password: "Owner-pass-123", planId: "team" });
check("org signup", signup.status === 201, signup.status);
const owner = signup.cookie;
const me = await req(owner, "GET", "/api/auth/me");
const domainId = me.data?.domains?.[0]?.id;
const ownerId = me.data?.user?.id;

const mk = (u, role) => req(owner, "POST", "/api/admin/users", { name: u, username: u, domainId, password: "Pass-word-123", role });
const adm = await mk("adam", "admin");
check("owner creates admin", adm.status < 300, adm.status);
const mem = await mk("mia", "member");
check("owner creates member", mem.status < 300, mem.status);
const users = (await req(owner, "GET", "/api/admin/users")).data?.users || [];
const adminId = users.find((u) => u.email === `adam@${domain}`)?.id;
const memberId = users.find((u) => u.email === `mia@${domain}`)?.id;

const admin = await login(`adam@${domain}`, "Pass-word-123");
let r = await req(admin, "PATCH", `/api/admin/users/${adminId}`, { role: "owner" });
check("admin can't make self owner", r.status === 403, r.status);
r = await req(admin, "PATCH", `/api/admin/users/${memberId}`, { role: "admin" });
check("admin can't make admins", r.status === 403, r.status);
r = await req(admin, "PATCH", `/api/admin/users/${ownerId}`, { status: "suspended" });
check("admin can't suspend owner", r.status === 403, r.status);
r = await req(admin, "DELETE", `/api/admin/users/${ownerId}`);
check("admin can't delete owner", r.status === 403, r.status);
r = await req(admin, "POST", "/api/admin/users", { name: "x", username: "x1", domainId, password: "Pass-word-123", role: "owner" });
check("admin can't create owner", r.status === 403, r.status);
r = await req(admin, "POST", "/api/admin/users/bulk", { domainId, csv: "name,username,password,role\nEve,eve1,Pass-word-123,owner" });
check("admin bulk import can't create owner", r.status < 300 && (r.data?.created || []).length === 0, JSON.stringify(r.data).slice(0, 100));
r = await req(admin, "PATCH", `/api/admin/users/${memberId}`, { status: "suspended" });
check("admin can suspend member", r.status < 300, r.status);
r = await req(admin, "POST", "/api/cloud/billing/checkout", { planId: "team", billing: "monthly" });
check("admin can't change plan", r.status === 403, r.status);
r = await req(admin, "GET", "/api/cloud/billing");
check("admin sees billing read-only", r.status === 200 && r.data?.isOwner === false, r.status + " " + r.data?.isOwner);

r = await req(owner, "PATCH", `/api/admin/users/${ownerId}`, { role: "member" });
check("owner can't demote self", r.status === 403, r.status);
r = await req(owner, "PATCH", `/api/admin/users/${adminId}`, { role: "owner" });
check("owner can make another owner", r.status < 300, r.status);
r = await req(owner, "GET", "/api/cloud/billing");
check("owner sees billing as owner", r.data?.isOwner === true, r.data?.isOwner);

const member = await login(`mia@${domain}`, "Pass-word-123");
check("suspended member can't log in", !member, member ? "logged in" : "refused");

// Free user → own organization
const open = await req("", "GET", "/api/free/signup");
if (open.data?.open !== true) {
  check("free part skipped (free signups closed)", true);
} else {
  const name = `fay${stamp}`;
  const f = await req("", "POST", "/api/free/signup", { name: "Fay Free", username: name, primaryDomain: "zinq.im", password: "Free-pass-1234" });
  check("free signup", f.status === 201, f.status);
  r = await req(f.cookie, "GET", "/api/admin/users");
  check("free user is not an admin", r.status === 403, r.status);
  r = await req(f.cookie, "POST", "/api/domains", { name: `fay-${stamp}.test` });
  check("free user can't add a domain before creating an org", r.status === 403, r.status);
  r = await req(f.cookie, "POST", "/api/cloud/create-org", { orgName: "Fay Studio", planId: "solo" });
  check("free user creates organization", r.status === 201 && r.data?.role === "owner", r.status + " " + JSON.stringify(r.data).slice(0, 80));
  r = await req(f.cookie, "POST", "/api/cloud/create-org", { orgName: "Again" });
  check("only once", r.status === 409, r.status);
  const fme = await req(f.cookie, "GET", "/api/auth/me");
  check("same mailbox, now owner", fme.data?.user?.email === `${name}@zinq.im` && fme.data?.user?.role === "owner", JSON.stringify(fme.data?.user).slice(0, 100));
  const addr = await req(f.cookie, "GET", "/api/settings/addresses");
  check("held name kept", JSON.stringify(addr.data?.heldAddresses) === `["${name}@zinqmail.app"]`, JSON.stringify(addr.data?.heldAddresses));
  r = await req(f.cookie, "POST", "/api/domains", { name: `fay-${stamp}.test` });
  check("new owner adds own domain", r.status < 300, r.status + " " + JSON.stringify(r.data).slice(0, 80));
  const relog = await login(`${name}@zinq.im`, "Free-pass-1234");
  check("same password still works", Boolean(relog));
}

let pass = 0;
for (const [n, ok, i] of out) { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  -> " + i}`); if (ok) pass++; }
console.log(`\n${pass}/${out.length} passed`);
process.exit(pass === out.length ? 0 : 1);
