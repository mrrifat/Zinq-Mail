import { signupProof } from "./signup-helper.mjs";
const BASE = process.argv[2] || "http://localhost:3005";
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); let data; const t = await r.text(); try { data = JSON.parse(t); } catch { data = t.slice(0, 150); }
  return { status: r.status, data, cookie: set && /zinq_session=/.test(set) ? set.split(";")[0] : cookie };
}
const out = [];
// Company A (rokon)
let a = (await req("", "POST", "/api/auth/login", { email: "rokon@zinqmail.com", password: "Sm0ke-test-pass" })).cookie;
const aDomains = (await req(a, "GET", "/api/domains")).data.domains;
const aDomain = aDomains.find((d) => d.name === "zinqmail.com");
const aMsgs = (await req(a, "GET", "/api/messages?folder=inbox")).data.messages;
const aMe = (await req(a, "GET", "/api/auth/me")).data.user;
// Company B
const s = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "Other Co " + Date.now(), domainName: `other${Date.now()}.com`, ownerName: "Bob Other", username: "bob", password: "Bob-pass-1234", planId: "team" });
out.push(["company B signup", s.status < 300, s.status + " " + JSON.stringify(s.data).slice(0, 120)]);
let b = s.cookie;
if (!b) { const l = await req("", "POST", "/api/auth/login", { email: `bob@${JSON.stringify(s.data).match(/other\d+\.com/)?.[0]}`, password: "Bob-pass-1234" }); b = l.cookie; }
const bDomains = (await req(b, "GET", "/api/domains")).data?.domains || [];
out.push(["B cannot list A's domains", !bDomains.some((d) => d.name === "zinqmail.com"), bDomains.map((d) => d.name).join(",")]);
const v = await req(b, "POST", `/api/domains/${aDomain.id}/verify`);
out.push(["B cannot verify A's domain", v.status === 404 || v.status === 403, v.status]);
const dc = await req(b, "GET", `/api/domains/${aDomain.id}/domain-connect`);
out.push(["B cannot get A's one-click setup link", dc.status === 404 || dc.status === 403, dc.status]);
const dcOwn = await req(a, "GET", `/api/domains/${aDomain.id}/domain-connect`);
out.push(["A gets a one-click setup plan", dcOwn.status === 200 && typeof dcOwn.data?.mode === "string", dcOwn.status + " " + dcOwn.data?.mode]);
const del = await req(b, "DELETE", `/api/domains/${aDomain.id}`);
out.push(["B cannot delete A's domain", del.status === 404 || del.status === 403, del.status]);
const rp = await req(b, "POST", `/api/admin/users/${aMe.id}/reset-password`, { newPassword: "Hacked-pass-123" });
out.push(["B cannot reset A's password", rp.status === 404 || rp.status === 403, rp.status]);
const m = await req(b, "GET", `/api/messages/${aMsgs[0].id}`);
out.push(["B cannot read A's message", m.status === 404 || m.status === 403, m.status]);
const users = (await req(b, "GET", "/api/admin/users")).data;
out.push(["B cannot list A's users", !JSON.stringify(users).includes("rokon@zinqmail.com"), JSON.stringify(users).slice(0, 80)]);
const al = (await req(b, "GET", "/api/admin/aliases")).data;
out.push(["B cannot list A's aliases", !JSON.stringify(al).includes("zinqmail.com"), JSON.stringify(al).slice(0, 80)]);
const so = await req(b, "GET", "/api/superadmin/orgs");
out.push(["B is not superadmin", so.status === 401 || so.status === 403, so.status]);
const stillA = await req("", "POST", "/api/auth/login", { email: "rokon@zinqmail.com", password: "Sm0ke-test-pass" });
out.push(["A's password unchanged", stillA.status === 200, stillA.status]);
// Domain delete works for own domain and is blocked when mailboxes exist
const blocked = await req(a, "DELETE", `/api/domains/${aDomain.id}`);
out.push(["can't delete domain with mailboxes", blocked.status === 409, blocked.status + " " + JSON.stringify(blocked.data).slice(0, 80)]);
const nd = await req(a, "POST", "/api/domains", { name: `spare${Date.now()}.com` });
const ndel = await req(a, "DELETE", `/api/domains/${nd.data.domain.id}`);
out.push(["delete empty domain", ndel.status === 200, ndel.status]);
// Shared org labels stay scoped by org
const olA = await req(a, "POST", "/api/org-labels", { name: `Shared-${Date.now()}`, color: "#2563EB" });
out.push(["A creates shared org label", olA.status === 200 && Boolean(olA.data?.orgLabel?.id), olA.status]);
const olBList = await req(b, "GET", "/api/org-labels");
out.push(["B cannot list A's shared org labels", !(olBList.data?.orgLabels || []).some((l) => l.id === olA.data?.orgLabel?.id), JSON.stringify(olBList.data).slice(0, 80)]);
const olBDel = await req(b, "DELETE", `/api/org-labels/${olA.data?.orgLabel?.id}`);
out.push(["B cannot delete A's shared org label", olBDel.status === 404 || olBDel.status === 403, olBDel.status]);
if (olA.data?.orgLabel?.id) {
  await req(a, "DELETE", `/api/org-labels/${olA.data.orgLabel.id}`);
}
for (const [n, ok, d] of out) console.log(ok ? "ok  " : "FAIL", n, "-", d);
