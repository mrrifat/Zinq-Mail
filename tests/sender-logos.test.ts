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
