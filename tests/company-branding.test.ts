import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";

import { companyColours, contrast, normalizeHex } from "../src/lib/company-colour";
import { setCompanyColourOn, type CompanyBranding } from "../src/lib/company-look";
import { APPEARANCE_BOOT } from "../src/lib/appearance-boot";
import { applyStarlightAppearance, resolveStarlightPalette, setPureBlack, syncCompanyBranding } from "../src/lib/themes";
import { customWebmailOrg } from "../src/lib/custom-webmail";
import { passkeysWorkOn } from "../src/lib/security/passkeys";
import { proxy } from "../src/proxy";
import { BRANDING_PLANS, canUseCompanyLook, companyBrandingFor, getOrgLook, saveOrgLook, upsertOrgBranding } from "../src/lib/branding";

// Opened only when a test asks for the database, so this is set in time.
process.env.ZINQ_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "zinq-branding-")), "zinq.db");

function fakeBrowser() {
  const store = new Map<string, string>();
  const attrs = new Map<string, string>();
  const vars = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  g.window = { matchMedia: () => ({ matches: false }) };
  g.document = {
    documentElement: {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      style: { setProperty: (k: string, v: string) => void vars.set(k, v) },
      classList: { toggle: () => true },
    },
  };
  return { attrs, vars, store };
}

const acme: CompanyBranding = { orgId: "org-a", name: "Acme", accent: "#1d4ed8", logoUrl: "", logoDarkUrl: "" };

test("colour codes are accepted in the usual forms and nothing else", () => {
  assert.equal(normalizeHex("#ABC"), "#aabbcc");
  assert.equal(normalizeHex(" 1D4ED8 "), "#1d4ed8");
  for (const bad of ["", "red", "#12345", "#1d4ed8;color:red", "url(x)"]) assert.equal(normalizeHex(bad), null, bad);
});

test("text stays readable for every kind of brand colour, light and dark", () => {
  const steps = ["00", "33", "66", "99", "cc", "ff"];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const hex = `#${r}${g}${b}`;
    const { light, dark } = companyColours(hex);
    for (const [mode, set, page] of [["light", light, "#ffffff"], ["dark", dark, "#1b1e25"]] as const) {
      assert.ok(contrast(set.bg, set.text) >= 4.5, `${hex} ${mode} button ${contrast(set.bg, set.text)}`);
      assert.ok(contrast(set.ink, set.soft) >= 4.5, `${hex} ${mode} selected row`);
      assert.ok(contrast(set.ink, page) >= 4.5, `${hex} ${mode} link`);
      assert.ok(contrast(set.bg, page) >= 1.4, `${hex} ${mode} button visible on the page ${contrast(set.bg, page)}`);
    }
  }
});

test("a brand colour that already works is used as it is", () => {
  assert.equal(companyColours("#1d4ed8").light.bg, "#1d4ed8");
});

test("everyone gets the company colour until they pick their own, and their own choice is kept", () => {
  const page = fakeBrowser();
  applyStarlightAppearance("forest", "light");
  syncCompanyBranding(acme);
  assert.equal(page.attrs.get("data-palette"), "company");
  assert.equal(page.vars.get("--co-light-bg"), "#1d4ed8");
  assert.equal(resolveStarlightPalette(), "forest", "own choice kept underneath");

  setCompanyColourOn(false);
  applyStarlightAppearance("rose", "dark");
  assert.equal(page.attrs.get("data-palette"), "rose");
  syncCompanyBranding({ ...acme, accent: "#047857" });
  assert.equal(page.attrs.get("data-palette"), "rose", "a new company colour doesn't override it");

  setCompanyColourOn(true);
  applyStarlightAppearance("rose", "dark");
  assert.equal(page.attrs.get("data-palette"), "company");
  syncCompanyBranding(null);
  assert.equal(page.attrs.get("data-palette"), "rose", "back to normal when branding is removed");
});

test("the first paint of signed-in pages has the company colour and pure black", () => {
  const page = fakeBrowser();
  applyStarlightAppearance("copper", "dark");
  syncCompanyBranding(acme);
  setPureBlack(true);
  page.attrs.clear();
  page.vars.clear();
  const run = () => runInNewContext(APPEARANCE_BOOT, { location: { pathname: "/settings" }, localStorage, window, document });
  run();
  assert.equal(page.attrs.get("data-palette"), "company");
  assert.equal(page.attrs.get("data-black"), "true");
  assert.equal(page.vars.get("--co-dark-ink"), companyColours(acme.accent).dark.ink);
  setPureBlack(false);
  setCompanyColourOn(false);
  run();
  assert.equal(page.attrs.get("data-palette"), "copper");
  assert.equal(page.attrs.get("data-black"), "false");
});

test("branding is kept per organisation and follows the plan", () => {
  const before = process.env.ZINQ_EDITION;
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT, plan_id TEXT, billing_status TEXT DEFAULT 'active', trial_ends_at TEXT)");
  const add = db.prepare("INSERT INTO organisations (id, name, plan_id) VALUES (?, ?, ?)");
  add.run("org-solo", "Solo Co", "solo");
  add.run("org-team", "Team Co", "team");
  add.run("org-biz", "Biz Co", "business");
  add.run("org-zinq-free", "Zinq Free", "free");
  try {
    process.env.ZINQ_EDITION = "cloud";
    assert.equal(canUseCompanyLook(db, "org-solo"), false);
    assert.equal(canUseCompanyLook(db, "org-team"), false);
    for (const plan of ["business", "scale", "enterprise"]) assert.ok(BRANDING_PLANS.has(plan), plan);
    assert.equal(canUseCompanyLook(db, "org-biz"), true);
    assert.equal(companyBrandingFor(db, "org-biz"), null, "nothing set yet");

    saveOrgLook(db, "org-biz", { accent: "#1d4ed8" });
    saveOrgLook(db, "org-solo", { accent: "#1d4ed8" });
    saveOrgLook(db, "org-zinq-free", { accent: "#1d4ed8" });
    upsertOrgBranding(db, "org-biz", { logoDataUrl: "data:image/png;base64,AAAA" });
    saveOrgLook(db, "org-biz", { logoDarkDataUrl: "data:image/png;base64,BBBB" });
    assert.deepEqual(companyBrandingFor(db, "org-biz"), {
      orgId: "org-biz",
      name: "Biz Co",
      accent: "#1d4ed8",
      logoUrl: "data:image/png;base64,AAAA",
      logoDarkUrl: "data:image/png;base64,BBBB",
    });
    assert.equal(companyBrandingFor(db, "org-solo"), null);
    assert.equal(companyBrandingFor(db, "org-zinq-free"), null);

    process.env.ZINQ_EDITION = "community";
    assert.equal(companyBrandingFor(db, "org-solo")?.accent, "#1d4ed8", "self-hosted always has it");
    assert.equal(getOrgLook(db, "org-nobody").accent, "");
  } finally {
    if (before === undefined) delete process.env.ZINQ_EDITION;
    else process.env.ZINQ_EDITION = before;
  }
});

test("a company's own sign-in address needs a verified domain, the right plan and Zinq Cloud", async () => {
  const saved = { ...process.env };
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT, plan_id TEXT, billing_status TEXT DEFAULT 'active', trial_ends_at TEXT); CREATE TABLE domains (name TEXT, org_id TEXT, verified INTEGER)");
  db.exec("INSERT INTO organisations (id, name, plan_id) VALUES ('biz','Biz','business'),('team','Team','team'),('ours','Zinq','enterprise')");
  db.exec("INSERT INTO domains VALUES ('biz.test','biz',1),('new.test','biz',0),('team.test','team',1),('zinqmail.com','ours',1)");
  try {
    process.env.ZINQ_EDITION = "cloud";
    const site = new URL((await import("../src/lib/marketing/site")).SITE_URL).hostname;
    db.prepare("INSERT INTO domains VALUES (?, 'ours', 1)").run(site);
    assert.equal(customWebmailOrg(db, "MAIL.biz.test:443"), "biz");
    for (const host of ["biz.test", "www.biz.test", "mail.x.biz.test", "mail.new.test", "mail.team.test", "mail.nobody.test", `mail.${site}`, "", null]) {
      assert.equal(customWebmailOrg(db, host), null, String(host));
    }

    process.env.ZINQ_WEBMAIL_URL = "https://app.zinqmail.com";
    const open = (host: string, path = "/") => proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }));
    assert.equal((await open("mail.biz.test")).headers.get("location"), null, "stays on the company's address");
    assert.equal((await open("mail.biz.test")).headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match((await open("autoconfig.biz.test")).headers.get("location") || "", /^https:\/\/app\.zinqmail\.com/);

    process.env.ZINQ_WEBAUTHN_RP_ID = "zinqmail.com";
    assert.equal(passkeysWorkOn("app.zinqmail.com"), true);
    assert.equal(passkeysWorkOn("mail.biz.test"), false);
    assert.equal(passkeysWorkOn("evilzinqmail.com"), false);

    process.env.ZINQ_EDITION = "community";
    assert.equal(customWebmailOrg(db, "mail.biz.test"), null);
  } finally {
    process.env = saved;
  }
});

test("the certificate check answers Caddy, not visitors", async () => {
  const { GET } = await import("../src/app/api/tls/allowed/route");
  const { getDb } = await import("../src/lib/db");
  getDb().prepare("INSERT INTO domains (id, org_id, name, dkim_public_key, dkim_private_key) VALUES ('d-tls', 'org-default', 'tls-check.test', 'p', 'k')").run();
  const ask = async (headers: Record<string, string>, name = "autoconfig.tls-check.test") =>
    (await GET(new NextRequest(`http://web:3000/api/tls/allowed?domain=${name}`, { headers }))).status;
  // Next.js puts X-Forwarded-For on every request, Caddy's own question included.
  assert.equal(await ask({ host: "web:3000", "x-forwarded-for": "172.18.0.5" }), 200);
  assert.equal(await ask({ host: "web:3000" }, "autoconfig.stranger.test"), 404);
  assert.equal(await ask({ host: "app.zinqmail.com" }), 404);
  assert.equal(await ask({ host: "web:3000", "x-real-ip": "203.0.113.9" }), 404);
});
