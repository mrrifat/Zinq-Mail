import fs from "node:fs";
import path from "node:path";

/** The server's certificate chain and key (SMTP_TLS_CERT + SMTP_TLS_KEY, or SMTP_TLS_DIR). Null when not set up. */
export function loadTlsOptions(): { key: Buffer; cert: Buffer } | null {
  const dir = process.env.SMTP_TLS_DIR;
  const certPath = process.env.SMTP_TLS_CERT || (dir ? path.join(dir, "fullchain.pem") : "");
  const keyPath = process.env.SMTP_TLS_KEY || (dir ? path.join(dir, "privkey.pem") : "");
  if (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    return { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
  }
  return null;
}
