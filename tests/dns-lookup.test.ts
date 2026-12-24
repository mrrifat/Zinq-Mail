import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDnsLookup, type DnsAsker } from "../src/lib/mail/dns-check";

const notFound = () => Object.assign(new Error("queryTxt ENOTFOUND"), { code: "ENOTFOUND" });
const timeout = () => Object.assign(new Error("queryTxt ETIMEOUT"), { code: "ETIMEOUT" });

/** A fake resolver that answers TXT questions from a table, or fails the way it is told to. */
function fake(answers: Record<string, string[][] | "notfound" | "timeout">): DnsAsker & { asked: number } {
  const r = {
    asked: 0,
    async resolveTxt(name: string) {
      r.asked += 1;
      const a = answers[name];
      if (!a || a === "notfound") throw notFound();
      if (a === "timeout") throw timeout();
      return a;
    },
  };
  return r as unknown as DnsAsker & { asked: number };
}

describe("DNS lookups for the setup checklist", () => {
  const dmarc = [["v=DMARC1; p=none"]];

  it("believes the domain's own nameservers first", async () => {
    const auth = fake({ "_dmarc.acme.test": dmarc });
    const pub = fake({});
    const lookup = createDnsLookup(auth, [pub]);
    assert.deepEqual(await lookup((r) => r.resolveTxt("_dmarc.acme.test")), dmarc);
    assert.equal(pub.asked, 0);
  });

  it("a public cache that still says 'not found' does not hide a new record", async () => {
    // Nameservers unreachable; one public resolver remembers the old "not found".
    const lookup = createDnsLookup(fake({ "_dmarc.acme.test": "timeout" }), [
      fake({ "_dmarc.acme.test": "notfound" }),
      fake({ "_dmarc.acme.test": dmarc }),
    ]);
    assert.deepEqual(await lookup((r) => r.resolveTxt("_dmarc.acme.test")), dmarc);
  });

  it("asks the public resolvers when there are no nameservers to ask", async () => {
    const lookup = createDnsLookup(null, [fake({ "x.acme.test": [["hi"]] })]);
    assert.deepEqual(await lookup((r) => r.resolveTxt("x.acme.test")), [["hi"]]);
  });

  it("reports 'not found' when nobody has the record, even if one server timed out", async () => {
    const lookup = createDnsLookup(fake({}), [fake({ "_dmarc.acme.test": "timeout" }), fake({})]);
    await assert.rejects(lookup((r) => r.resolveTxt("_dmarc.acme.test")), (e: { code?: string }) => e.code === "ENOTFOUND");
  });

  it("reports a timeout when every server timed out", async () => {
    const t = { "_dmarc.acme.test": "timeout" as const };
    const lookup = createDnsLookup(fake(t), [fake(t)]);
    await assert.rejects(lookup((r) => r.resolveTxt("_dmarc.acme.test")), (e: { code?: string }) => e.code === "ETIMEOUT");
  });
});
