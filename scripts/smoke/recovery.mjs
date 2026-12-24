// Free sign-up gets a 12-word recovery phrase; recovery emails are saved only
// after a code check; "Forgot your address?" mails the account list. Needs free sign-ups open and fake-services.mjs running.
import fs from "node:fs";

const BASE = process.argv[2] || "http://localhost:3005";
const out = [];
const check = (name, ok, info = "") => out.push([name, !!ok, info]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { origin: BASE, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const set = r.headers.get("set-cookie") || "";
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data, cookie: (set.match(/zinq_session=[^;]+/) || [""])[0] };
}
async function codeFor(email) {
  for (let i = 0; i < 20; i++) {
    const log = fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "";
    const line = log.split("\n").reverse().find((l) => l.includes(`to=${email}`) && /subject=\d{6} /.test(l));
    if (line) return line.match(/subject=(\d{6}) /)[1];
    await sleep(250);
  }
  return "";
}

const username = `rec${Date.now().toString(36)}`;
const password = "Free-pass-12345";
const s = await req("", "POST", "/api/free/signup", { name: "Rec Tester", username, primaryDomain: "zinqmail.app", password });
check("free sign-up works", s.status === 201, s.status + " " + JSON.stringify(s.data).slice(0, 120));
const phrase = s.data?.recoveryPhrase || "";
check("free sign-up returns a 12-word recovery phrase", phrase.split(" ").length === 12, phrase.split(" ").length);
const c = s.cookie;
const email = `${username}@zinqmail.app`;

const before = await req(c, "GET", "/api/settings/recovery-email");
check("no recovery email at first", before.status === 200 && before.data.recoveryEmail === "", JSON.stringify(before.data));

await req(c, "PUT", "/api/settings/preferences", { recoveryEmail: "sneaky@example.test" });
const afterPrefs = await req(c, "GET", "/api/settings/recovery-email");
check("preferences can't set the recovery email without a code", afterPrefs.data?.recoveryEmail === "", JSON.stringify(afterPrefs.data));

const self = await req(c, "POST", "/api/settings/recovery-email", { email });
check("own mailbox refused as recovery email", self.status === 400, self.status);

const backup = `backup${Date.now()}@example.test`;
const sent = await req(c, "POST", "/api/settings/recovery-email", { email: backup });
check("code sent to recovery email", sent.status === 200, sent.status);
const code = await codeFor(backup);
const wrong = await req(c, "PUT", "/api/settings/recovery-email", { email: backup, code: code === "000000" ? "111111" : "000000" });
check("wrong code refused", wrong.status === 400, wrong.status);
const ok = await req(c, "PUT", "/api/settings/recovery-email", { email: backup, code });
check("right code saves the recovery email", ok.status === 200 && ok.data.recoveryEmail === backup, ok.status);

const anon = await req("", "GET", "/api/settings/recovery-email");
check("signed out gets 401", anon.status === 401, anon.status);

// "Forgot your address?": the same answer for everyone, the email only to a real recovery address.
const lists = (to) => {
  const log = fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "";
  return log.split("\n").filter((l) => l.includes(`to=${to} `) && l.includes("subject=Your Zinq Mail addresses")).length;
};
const stranger = `nobody${Date.now()}@example.test`;
const forgot = (to) => req("", "POST", "/api/auth/forgot-password", { mode: "address", email: to });
const none = await forgot(stranger);
const hit = await forgot(backup.toUpperCase());
check("forgotten address: same answer with and without a match", hit.status === 200 && none.status === 200 && JSON.stringify(hit.data) === JSON.stringify(none.data), JSON.stringify([hit, none]));
check("forgotten address: the answer never names the account", !JSON.stringify(hit.data).includes(username));
for (let i = 0; i < 20 && !lists(backup); i++) await sleep(250);
check("forgotten address: list sent to the recovery email", lists(backup) === 1, lists(backup));
await forgot(backup);
await forgot(backup);
const fourth = await forgot(backup);
await sleep(2000);
check("forgotten address: at most 3 lists a day, same answer after that", fourth.status === 200 && JSON.stringify(fourth.data) === JSON.stringify(none.data) && lists(backup) === 3, lists(backup));
check("forgotten address: nothing sent to an unknown address", lists(stranger) === 0, lists(stranger));

const reset = await req("", "POST", "/api/auth/forgot-password", { mode: "phrase", email, phrase, newPassword: "New-pass-67890" });
check("recovery phrase resets the password", reset.status === 200, reset.status + " " + JSON.stringify(reset.data).slice(0, 100));
const login = await req("", "POST", "/api/auth/login", { email, password: "New-pass-67890" });
check("sign in with the new password", login.status === 200, login.status);

for (const [n, ok2, info] of out) console.log(`${ok2 ? "ok  " : "FAIL"} ${n}${ok2 ? "" : " - " + info}`);
const passed = out.filter((r) => r[1]).length;
console.log(`${passed}/${out.length} recovery checks ok`);
process.exit(passed === out.length ? 0 : 1);
