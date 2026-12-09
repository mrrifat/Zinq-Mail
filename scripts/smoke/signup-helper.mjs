// Business sign-up now needs a verified current email. In the smoke setup the
// code goes through the fake Mailgun (fake-services.mjs), which writes the
// subject ("123456 is your Zinq Mail verification code") to /tmp/fake.log.
import fs from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function signupProof(base, email = `owner+${Date.now()}${Math.floor(Math.random() * 1e6)}@contact.test`) {
  const post = (path, body) =>
    fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(body) });
  const sent = await post("/api/cloud/signup/email-code", { email, name: "Smoke Owner" });
  if (sent.status !== 200) throw new Error(`email-code ${sent.status} ${await sent.text()}`);
  let code = "";
  for (let i = 0; i < 20 && !code; i++) {
    const log = fs.existsSync("/tmp/fake.log") ? fs.readFileSync("/tmp/fake.log", "utf8") : "";
    const line = log.split("\n").reverse().find((l) => l.includes(`to=${email}`) && /subject=\d{6} /.test(l));
    code = line?.match(/subject=(\d{6}) /)?.[1] || "";
    if (!code) await sleep(250);
  }
  if (!code) throw new Error("verification code not found in /tmp/fake.log");
  const v = await post("/api/cloud/signup/verify-email", { email, code });
  const data = await v.json();
  if (v.status !== 200 || !data.verifiedToken) throw new Error(`verify-email ${v.status} ${JSON.stringify(data)}`);
  return data.verifiedToken;
}
