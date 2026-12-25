import { APPEARANCE_BOOT } from "../src/lib/appearance-boot";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { applyMotion, motionDisabled, normalizeMotion, readMotion } from "../src/lib/motion";
import assert from "node:assert/strict";

import { applyStarlightAppearance, applyZinqTheme, isThemeDark, resolveActiveTheme, STARLIGHT_PALETTES } from "../src/lib/themes";

// Minimal browser stand-ins: the theme helpers only touch localStorage, matchMedia and <html>.
function fakeBrowser(systemDark = false) {
  const store = new Map<string, string>();
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  g.window = { matchMedia: () => ({ matches: systemDark }), dispatchEvent: () => true };
  g.document = {
    documentElement: {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      classList: {
        toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
      },
    },
  };
  return { isDark: () => classes.has("dark"), palette: () => attrs.get("data-palette"), motion: () => attrs.get("data-motion") };
}

test("every colour theme shows light when Light is chosen and dark when Dark is chosen", () => {
  for (const palette of STARLIGHT_PALETTES.map((p) => p.id)) {
    const page = fakeBrowser();
    const lightId = applyStarlightAppearance(palette, "light");
    assert.equal(page.isDark(), false, `${palette} light`);
    // Pages re-apply the saved theme id on load; that must not flip the mode.
    applyZinqTheme(resolveActiveTheme());
    assert.equal(page.isDark(), false, `${palette} light after reload`);
    assert.equal(isThemeDark(lightId), false, `${palette} light id`);
    assert.equal(page.palette(), palette);

    const darkId = applyStarlightAppearance(palette, "dark");
    assert.equal(page.isDark(), true, `${palette} dark`);
    applyZinqTheme(resolveActiveTheme());
    assert.equal(page.isDark(), true, `${palette} dark after reload`);
    assert.equal(isThemeDark(darkId), true, `${palette} dark id`);
  }
});

test("System follows the device for every colour theme", () => {
  for (const palette of STARLIGHT_PALETTES.map((p) => p.id)) {
    const dark = fakeBrowser(true);
    applyStarlightAppearance(palette, "system");
    applyZinqTheme(resolveActiveTheme());
    assert.equal(dark.isDark(), true, `${palette} on a dark device`);

    const light = fakeBrowser(false);
    applyStarlightAppearance(palette, "system");
    applyZinqTheme(resolveActiveTheme());
    assert.equal(light.isDark(), false, `${palette} on a light device`);
  }
});

test("a Violet, Rose or Forest theme saved before the Light/Dark choice existed opens light", () => {
  for (const id of ["nebula", "sunset", "forest"] as const) {
    const page = fakeBrowser();
    applyZinqTheme(id);
    assert.equal(page.isDark(), false, id);
  }
});

test("a dark or light theme picked from the older theme list stays that way after a reload", () => {
  const page = fakeBrowser();
  applyStarlightAppearance("copper", "light");
  applyZinqTheme("zinq-dark");
  assert.equal(page.isDark(), true);
  applyZinqTheme(resolveActiveTheme());
  assert.equal(page.isDark(), true, "still dark after reload");
  applyZinqTheme("obsidian");
  applyZinqTheme(resolveActiveTheme());
  assert.equal(page.isDark(), false, "light blue theme stays light");
  assert.equal(page.palette(), "ocean");
});

test("previewing a theme without saving never changes the saved choice", () => {
  const page = fakeBrowser();
  applyStarlightAppearance("violet", "dark");
  applyZinqTheme("zinq-light", { persist: false });
  assert.equal(page.isDark(), false);
  applyZinqTheme(resolveActiveTheme());
  assert.equal(page.isDark(), true);
  assert.equal(page.palette(), "violet");
});


test("motion follows the device by default", () => {
  assert.equal(normalizeMotion(undefined), "system");
  assert.equal(normalizeMotion("invalid"), "system");
  assert.equal(motionDisabled("system", true), true);
  assert.equal(motionDisabled("system", false), false);
});
test("Off always disables decorative motion", () => {
  assert.equal(motionDisabled("off", false), true);
  assert.equal(motionDisabled("off", true), true);
});
test("Subtle is an explicit override of the device preference", () => {
  assert.equal(motionDisabled("subtle", false), false);
  assert.equal(motionDisabled("subtle", true), false);
});
test("a preview does not save motion and Discard restores the saved choice", () => {
  const page = fakeBrowser();
  applyMotion("off");
  assert.equal(readMotion(), "off");
  applyMotion("subtle", false);
  assert.equal(page.motion(), "subtle");
  assert.equal(readMotion(), "off");
  applyMotion(readMotion(), false);
  assert.equal(page.motion(), "off");
});

test("signed-in pages boot with the inbox appearance, including single-id palettes", () => {
  for (const path of ["/", "/booking", "/login", "/settings", "/admin", "/superadmin", "/calendar", "/tasks", "/contacts", "/dmarc"]) {
    for (const palette of STARLIGHT_PALETTES.map((p) => p.id)) {
      for (const mode of ["light", "dark", "system"] as const) {
        const page = fakeBrowser(true);
        applyStarlightAppearance(palette, mode);
        applyZinqTheme("zinq-light", { persist: false });
        runInNewContext(APPEARANCE_BOOT, { location: { pathname: path }, localStorage, window, document });
        assert.equal(page.isDark(), mode !== "light", `${path} ${palette} ${mode}`);
        assert.equal(page.palette(), palette);
      }
    }
  }
});
test("appearance boot leaves public marketing pages alone", () => {
  const page = fakeBrowser();
  applyStarlightAppearance("violet", "dark");
  applyZinqTheme("zinq-light", { persist: false });
  runInNewContext(APPEARANCE_BOOT, { location: { pathname: "/pricing" }, localStorage, window, document });
  assert.equal(page.isDark(), false);
});

test("a device that saved Sand opens in Cream, which took its place", () => {
  const page = fakeBrowser();
  localStorage.setItem("zinq_palette", "sand");
  localStorage.setItem("zinq_theme_id", "sand");
  localStorage.setItem("zinq_appearance_mode", "dark");
  applyZinqTheme(resolveActiveTheme());
  assert.equal(page.palette(), "cream");
  assert.equal(page.isDark(), true);
});
