import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";

function hasTlsConfigured() {
  const cert =
    process.env.SMTP_TLS_CERT ||
    (process.env.SMTP_TLS_DIR
      ? path.join(process.env.SMTP_TLS_DIR, "fullchain.pem")
      : "");
  const key =
    process.env.SMTP_TLS_KEY ||
    (process.env.SMTP_TLS_DIR
      ? path.join(process.env.SMTP_TLS_DIR, "privkey.pem")
      : "");
  return Boolean(cert && key && fs.existsSync(cert) && fs.existsSync(key));
}

function checkPort({ name, port, expectedPrefix, secure = false }) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`${name} (port ${port}) timed out`));
    }, 4000);

    const onData = (chunk) => {
      const line = chunk.toString("utf8");
      if (line.includes(expectedPrefix)) {
        clearTimeout(timer);
        socket.end();
        resolve(`${name}:${port} OK`);
      }
    };

    const socket = secure
      ? tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false })
      : net.connect({ host: "127.0.0.1", port });

    socket.on("data", onData);
    socket.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`${name} (port ${port}) failed: ${err.message}`));
    });
  });
}

async function main() {
  const smtpPort = Number(process.env.SMTP_PORT || 2525);
  const submissionPort = Number(
    process.env.SMTP_SUBMISSION_PORT || (smtpPort === 25 ? 587 : 2587)
  );
  const imapPort = Number(
    process.env.IMAP_PORT || (smtpPort === 25 ? 143 : 2143)
  );

  const checks = [
    { name: "SMTP", port: smtpPort, expectedPrefix: "220" },
    { name: "Submission", port: submissionPort, expectedPrefix: "220" },
    { name: "IMAP", port: imapPort, expectedPrefix: "* OK" },
  ];

  if (hasTlsConfigured()) {
    const smtpsPort = Number(
      process.env.SMTPS_PORT || (smtpPort === 25 ? 465 : 2465)
    );
    const imapsPort = Number(
      process.env.IMAPS_PORT || (smtpPort === 25 ? 993 : 2993)
    );
    checks.push({
      name: "SMTPS",
      port: smtpsPort,
      expectedPrefix: "220",
      secure: true,
    });
    checks.push({
      name: "IMAPS",
      port: imapsPort,
      expectedPrefix: "* OK",
      secure: true,
    });
  }

  const results = await Promise.all(checks.map(checkPort));
  console.log(`[Zinq Mail Health] ${results.join(", ")}`);
}

main().catch((err) => {
  console.error(`[Zinq Mail Health] UNHEALTHY: ${err.message}`);
  process.exit(1);
});
