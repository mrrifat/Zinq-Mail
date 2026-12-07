// Make the Domain Connect signing key.
// Prints the line for /opt/zinq/app/.env and the TXT records for <host>.zinqmail.com.
// Usage: node scripts/domain-connect-key.mjs [_dck1]
import crypto from "node:crypto";

const host = process.argv[2] || "_dck1";
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const body = publicKey.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
const txt = [];
for (let i = 0; i * 200 < body.length; i++) {
  txt.push(`p=${i + 1},a=RS256,d=${body.slice(i * 200, (i + 1) * 200)}`);
}
console.log("# 1) Add to /opt/zinq/app/.env on the server (keep it secret):");
console.log(`DOMAIN_CONNECT_PRIVATE_KEY="${privateKey.trim().replace(/\n/g, "\\n")}"`);
console.log(`DOMAIN_CONNECT_KEY_HOST=${host}`);
console.log(`\n# 2) Add these TXT records at ${host}.zinqmail.com (one record each):`);
for (const t of txt) console.log(t);
