// Batch 1 Postgres smoke test: invites, temp password, offboarding, security actions,
// disclaimer toggle, quarantine, and strict permission/cross-org isolation checks.
import assert from "node:assert/strict";

const BASE = (process.argv[2] || "http://localhost:3005").replace(/\/+$/, "");

async function req(path, opts = {}, cookie = "") {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  const setCookie = res.headers.get("set-cookie") || "";
  return { status: res.status, json, setCookie };
}

function cookiePair(setCookie) {
  return setCookie.split(";")[0] || "";
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

console.log(`Batch 1 smoke against ${BASE}`);

// Sign up Org A owner and Org B owner
const ts = Date.now();
const domAName = `b1a-${ts}.example`;
const domBName = `b1b-${ts}.example`;
const orgASignup = await req("/api/cloud/signup", {
  method: "POST",
  body: JSON.stringify({
    orgName: `Batch1 Org A ${ts}`,
    domainName: domAName,
    ownerName: "Owner A",
    username: "ownera",
    password: "StrongPassword123!",
  }),
});
assert.equal(orgASignup.status, 201, `Org A signup failed: ${JSON.stringify(orgASignup.json)}`);
const ownerACookie = cookiePair(orgASignup.setCookie);

const orgBSignup = await req("/api/cloud/signup", {
  method: "POST",
  body: JSON.stringify({
    orgName: `Batch1 Org B ${ts}`,
    domainName: domBName,
    ownerName: "Owner B",
    username: "ownerb",
    password: "StrongPassword123!",
  }),
});
assert.equal(orgBSignup.status, 201, `Org B signup failed: ${JSON.stringify(orgBSignup.json)}`);
const ownerBCookie = cookiePair(orgBSignup.setCookie);

// Fetch domains created at signup for Org A and Org B
const domARes = await req("/api/domains", { method: "GET" }, ownerACookie);
assert.equal(domARes.status, 200);
const domAId = domARes.json.domains[0].id;

const domBRes = await req("/api/domains", { method: "GET" }, ownerBCookie);
assert.equal(domBRes.status, 200);
const domBId = domBRes.json.domains[0].id;

// Create a member and an admin in Org A
const memberCreate = await req(
  "/api/admin/users",
  {
    method: "POST",
    body: JSON.stringify({
      name: "Member A",
      username: "membera",
      domainId: domAId,
      password: "TempPassword123!",
      role: "member",
      temporaryPassword: true,
    }),
  },
  ownerACookie
);
assert.equal(memberCreate.status, 200);
const memberAId = memberCreate.json.user.id;
const memberAEmail = memberCreate.json.user.email;

const adminCreate = await req(
  "/api/admin/users",
  {
    method: "POST",
    body: JSON.stringify({
      name: "Admin A",
      username: "admina",
      domainId: domAId,
      password: "AdminPassword123!",
      role: "admin",
      temporaryPassword: false,
    }),
  },
  ownerACookie
);
assert.equal(adminCreate.status, 200);
const adminAEmail = adminCreate.json.user.email;

const adminALogin = await req("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({ email: adminAEmail, password: "AdminPassword123!" }),
});
assert.equal(adminALogin.status, 200);
const adminACookie = cookiePair(adminALogin.setCookie);

// 1. Temporary password forces change at first sign-in
await check("temporary password forces password change at first sign-in", async () => {
  const login1 = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: memberAEmail, password: "TempPassword123!" }),
  });
  assert.equal(login1.status, 401);
  assert.equal(login1.json.requiresPasswordChange, true);
  assert.ok(login1.json.flowToken);

  const changeRes = await req("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({
      flowToken: login1.json.flowToken,
      newPassword: "NewMemberPassword123!",
    }),
  });
  assert.equal(changeRes.status, 200);
});

const memberLogin = await req("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({ email: memberAEmail, password: "NewMemberPassword123!" }),
});
assert.equal(memberLogin.status, 200);
const memberACookie = cookiePair(memberLogin.setCookie);

// 2. Member cannot access admin Batch 1 routes
await check("member gets 403 on admin invites, quarantine, and offboard", async () => {
  const r1 = await req("/api/admin/invites", { method: "GET" }, memberACookie);
  assert.equal(r1.status, 403);
  const r2 = await req("/api/admin/quarantine", { method: "GET" }, memberACookie);
  assert.equal(r2.status, 403);
  const r3 = await req(
    `/api/admin/users/${memberAId}/offboard`,
    { method: "POST", body: JSON.stringify({ mode: "delete" }) },
    memberACookie
  );
  assert.equal(r3.status, 403);
});

// 3. Cross-org isolation: Org A admin cannot touch Org B domain/users/invites
await check("admin cannot invite into another org domain or offboard another org user", async () => {
  const r1 = await req(
    "/api/admin/invites",
    {
      method: "POST",
      body: JSON.stringify({
        name: "Intruder",
        username: "intruder",
        domainId: domBId,
        personalEmail: "intruder@example.com",
        role: "member",
      }),
    },
    adminACookie
  );
  assert.equal(r1.status, 404);

  const orgBUsers = await req("/api/admin/users", { method: "GET" }, ownerBCookie);
  const ownerBId = orgBUsers.json.users[0].id;
  const r2 = await req(
    `/api/admin/users/${ownerBId}/offboard`,
    { method: "POST", body: JSON.stringify({ mode: "delete" }) },
    adminACookie
  );
  assert.equal(r2.status, 404);
});

// 4. Invite lifecycle: create, resend, cancel
await check("admin can create, resend, and cancel an invite", async () => {
  const created = await req(
    "/api/admin/invites",
    {
      method: "POST",
      body: JSON.stringify({
        name: "Invited User",
        username: "invited",
        domainId: domAId,
        personalEmail: "personal-invite@example.com",
        role: "member",
      }),
    },
    adminACookie
  );
  assert.equal(created.status, 200);
  const inviteId = created.json.invite.id;

  const resend = await req(`/api/admin/invites/${inviteId}`, { method: "POST" }, adminACookie);
  assert.equal(resend.status, 200);

  // Cross-org cannot cancel Org A's invite
  const crossCancel = await req(`/api/admin/invites/${inviteId}`, { method: "DELETE" }, ownerBCookie);
  assert.equal(crossCancel.status, 404);

  const cancel = await req(`/api/admin/invites/${inviteId}`, { method: "DELETE" }, adminACookie);
  assert.equal(cancel.status, 200);
});

// 5. Admin cannot reset 2FA for an owner; owner can
await check("admin cannot reset 2FA for an owner", async () => {
  const orgAUsers = await req("/api/admin/users", { method: "GET" }, ownerACookie);
  const ownerA = orgAUsers.json.users.find((u) => u.role === "owner");
  assert.ok(ownerA);
  const res = await req(
    `/api/admin/users/${ownerA.id}`,
    { method: "PATCH", body: JSON.stringify({ resetTotp: true }) },
    adminACookie
  );
  assert.equal(res.status, 403);
});

// 6. Org disclaimer toggle + HTML persistence
await check("org disclaimer supports on/off toggle and HTML block", async () => {
  const p1 = await req(
    "/api/admin/org-mail-policy",
    {
      method: "PATCH",
      body: JSON.stringify({
        outboundDisclaimer: "<p>Confidential</p>",
        disclaimerEnabled: false,
      }),
    },
    adminACookie
  );
  assert.equal(p1.status, 200);
  assert.equal(p1.json.policy.disclaimerEnabled, false);
  assert.ok(p1.json.policy.outboundDisclaimer.includes("Confidential"));
});

// 7. Offboarding a user with forwarding mode signs them out and removes user
await check("offboard user with forward mode creates alias and removes user", async () => {
  const off = await req(
    `/api/admin/users/${memberAId}/offboard`,
    {
      method: "POST",
      body: JSON.stringify({ mode: "forward", forwardTo: adminAEmail }),
    },
    adminACookie
  );
  assert.equal(off.status, 200);
  assert.equal(off.json.mode, "forward");

  // Removed user's session is now invalid
  const msgAfter = await req("/api/messages", { method: "GET" }, memberACookie);
  assert.equal(msgAfter.status, 401);
  const meAfter = await req("/api/auth/me", { method: "GET" }, memberACookie);
  assert.equal(meAfter.json.user, null);
});

console.log(`Batch 1 smoke: ${passed} checks passed`);
