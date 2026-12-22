import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { DatabaseSync } from "node:sqlite";

import { companyColours, contrast, normalizeHex } from "../src/lib/company-colour";
import { setCompanyColourOn, type CompanyBranding } from "../src/lib/company-look";
import { APPEARANCE_BOOT } from "../src/lib/appearance-boot";
import { applyStarlightAppearance, resolveStarlightPalette, setPureBlack, syncCompanyBranding } from "../src/lib/themes";
import { BRANDING_PLANS, canUseCompanyLook, companyBrandingFor, getOrgLook, saveOrgLook, upsertOrgBranding } from "../src/lib/branding";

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
  db.exec("CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT, plan_id TEXT)");
  const add = db.prepare("INSERT INTO organisations VALUES (?, ?, ?)");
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
