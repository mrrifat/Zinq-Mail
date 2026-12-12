import assert from "node:assert/strict";
import dns from "node:dns";
import test from "node:test";

import {
  cleanExternalSvg,
  isEnforcingDmarc,
  lookupBimiLogoUrl,
  organisationalDomain,
  parseBimiRecord,
} from "../src/lib/mail/bimi";
import { iconPixelSize, isIconSharpEnough } from "../src/lib/mail/icon-size";
import { dedupeThreadMessages } from "../src/lib/mail/thread-dedupe";

test("BIMI record: reads the https logo URL only", () => {
  assert.equal(
    parseBimiRecord("v=BIMI1; l=https://brand.example/logo.svg; a=https://brand.example/vmc.pem"),
    "https://brand.example/logo.svg"
  );
  assert.equal(parseBimiRecord("v=BIMI1; l=http://brand.example/logo.svg"), "");
  assert.equal(parseBimiRecord("v=BIMI1; l="), "");
  assert.equal(parseBimiRecord("v=spf1 l=https://x.example/a.svg"), "");
});

test("DMARC: only quarantine/reject at 100% counts as enforcing", () => {
  assert.equal(isEnforcingDmarc("v=DMARC1; p=reject"), true);
  assert.equal(isEnforcingDmarc("v=DMARC1; p=quarantine; pct=100"), true);
  assert.equal(isEnforcingDmarc("v=DMARC1; p=quarantine; pct=50"), false);
  assert.equal(isEnforcingDmarc("v=DMARC1; p=none"), false);
  assert.equal(isEnforcingDmarc("v=DMARC1; p=reject; sp=none", true), false);
  assert.equal(isEnforcingDmarc("v=DMARC1; p=reject", true), true);
  assert.equal(isEnforcingDmarc("p=reject"), false);
});

test("organisational domain uses the public suffix list", () => {
  assert.equal(organisationalDomain("mail.shop.co.uk"), "shop.co.uk");
  assert.equal(organisationalDomain("news.brand.com"), "brand.com");
});

test("external SVG: plain logos pass, anything active is refused", () => {
  const good =
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny-ps" viewBox="0 0 10 10"><title>Brand</title><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="10" height="10"/><use href="#g"/></svg>';
  assert.equal(cleanExternalSvg(good), good);
  const bad = [
    '<svg><script>alert(1)</script></svg>',
    '<svg onload="alert(1)"></svg>',
    '<svg><foreignObject><div/></foreignObject></svg>',
    '<svg><image href="https://tracker.example/p.png"/></svg>',
    '<svg><use xlink:href="https://evil.example/x.svg#a"/></svg>',
    '<svg><a href="javascript:alert(1)"><rect/></a></svg>',
    '<svg><style>@import url(https://evil.example/a.css);</style></svg>',
    '<svg><rect style="fill:url(https://evil.example/x)"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>',
    '<html><svg/></html>',
    "<svg>" + "a".repeat(40 * 1024) + "</svg>",
  ];
  for (const svg of bad) assert.equal(cleanExternalSvg(svg), null, svg.slice(0, 60));
});

test("BIMI lookup needs an enforcing DMARC policy, falls back to the parent domain", async () => {
  const zone: Record<string, string[]> = {
    "_dmarc.strict.example": ["v=DMARC1; p=reject"],
    "default._bimi.strict.example": ["v=BIMI1; l=https://strict.example/logo.svg"],
    "_dmarc.loose.example": ["v=DMARC1; p=none"],
    "default._bimi.loose.example": ["v=BIMI1; l=https://loose.example/logo.svg"],
    "_dmarc.parent.example": ["v=DMARC1; p=quarantine; sp=reject"],
    "default._bimi.parent.example": ["v=BIMI1; l=https://parent.example/logo.svg"],
  };
  const original = dns.promises.resolveTxt;
  (dns.promises as { resolveTxt: unknown }).resolveTxt = async (name: string) => {
    if (zone[name]) return zone[name].map((r) => [r]);
    throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  };
  try {
    assert.equal(await lookupBimiLogoUrl("strict.example"), "https://strict.example/logo.svg");
    assert.equal(await lookupBimiLogoUrl("loose.example"), "");
    assert.equal(await lookupBimiLogoUrl("news.parent.example"), "https://parent.example/logo.svg");
    assert.equal(await lookupBimiLogoUrl("nothing.example"), "");
  } finally {
    (dns.promises as { resolveTxt: unknown }).resolveTxt = original;
  }
});

test("icon size: tiny favicons are skipped, big icons kept", () => {
  const png = (w: number, h: number) => {
    const b = new Uint8Array(24);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const dv = new DataView(b.buffer);
    dv.setUint32(16, w);
    dv.setUint32(20, h);
    return b;
  };
  assert.deepEqual(iconPixelSize(png(180, 180)), { width: 180, height: 180 });
  assert.equal(isIconSharpEnough(png(180, 180)), true);
  assert.equal(isIconSharpEnough(png(32, 32)), false);
  // ICO with 16 and 32 px entries only
  const ico = new Uint8Array(6 + 32);
  ico.set([0, 0, 1, 0, 2, 0], 0);
  ico[6] = 16; ico[7] = 16; ico[22] = 32; ico[23] = 32;
  assert.equal(isIconSharpEnough(ico), false);
  ico[22] = 0; ico[23] = 0; // 0 means 256
  assert.equal(isIconSharpEnough(ico), true);
  assert.equal(isIconSharpEnough(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), false);
});

test("thread: the same email saved twice shows once", () => {
  const thread = [
    { id: "a", message_id_header: "<1@x>", created_at: "2026-12-07 04:36:00", from_email: "p@x", text_body: "Hi" },
    { id: "b", message_id_header: "<2@y>", created_at: "2026-12-07 13:39:00", from_email: "me@y", text_body: "Thanks" },
    { id: "c", message_id_header: "<2@Y>", created_at: "2026-12-07 13:39:01", from_email: "me@y", text_body: "Thanks" },
    { id: "d", message_id_header: "", created_at: "2026-12-07 14:00:10", from_email: "me@y", text_body: "Again" },
    { id: "e", message_id_header: "", created_at: "2026-12-07 14:00:40", from_email: "me@y", text_body: "Again" },
    { id: "f", message_id_header: "", created_at: "2026-12-07 15:00:00", from_email: "me@y", text_body: "Different" },
  ];
  assert.deepEqual(dedupeThreadMessages(thread).map((m) => m.id), ["a", "b", "d", "f"]);
  // The copy the person opened is the one kept.
  assert.deepEqual(dedupeThreadMessages(thread, "c").map((m) => m.id), ["a", "c", "d", "f"]);
});
