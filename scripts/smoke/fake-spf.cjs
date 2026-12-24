// Load into the mail server with NODE_OPTIONS="--require ./scripts/smoke/fake-spf.cjs":
// mail from *.spf-ok.test on this machine then passes the sender check, without real DNS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const dns = require("node:dns");
const real = dns.promises.resolve.bind(dns.promises);
const fake = async (name, type) => {
  if (!/(^|\.)spf-ok\.test$/.test(name)) return real(name, type);
  if (type === "TXT" && !name.startsWith("_")) return [["v=spf1 ip4:127.0.0.1 ip6:::1 -all"]];
  throw Object.assign(new Error(`ENODATA ${name}`), { code: "ENODATA" });
};
dns.promises.resolve = fake;
