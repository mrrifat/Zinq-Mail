import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import { getDb } from "../src/lib/db";
import { sendEmail } from "../src/lib/mail/sender";

function parseArgs(argv: string[]) {
  const opts: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      opts[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return opts;
}

function testOpenRelay(host: string, port: number): Promise<{ ok: boolean; detail: string }> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let step = 0;
    let buffer = "";
    const timer = setTimeout(() => {
      socket.destroy();
      resolve({ ok: false, detail: `Timed out connecting to ${host}:${port}` });
    }, 5000);

    const finish = (ok: boolean, detail: string) => {
      clearTimeout(timer);
      socket.end();
      resolve({ ok, detail });
    };

    socket.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, detail: `Connection failed (${host}:${port}): ${err.message}` });
    });

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (!buffer.includes("\n")) return;
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || "";
      buffer = "";

      if (step === 0 && last.startsWith("220")) {
        step = 1;
        socket.write("EHLO relay-check.zinqmail.com\r\n");
      } else if (step === 1 && (last.startsWith("250 ") || last.startsWith("250-"))) {
        if (last.startsWith("250 ")) {
          step = 2;
          socket.write("MAIL FROM:<probe@external-probe.invalid>\r\n");
        }
      } else if (step === 2 && last.startsWith("250")) {
        step = 3;
        socket.write("RCPT TO:<relay-target@gmail.com>\r\n");
      } else if (step === 3) {
        if (/^5\d{2}/.test(last)) {
          finish(true, `Rejected unauthenticated relay as expected (${last})`);
        } else {
          finish(false, `OPEN RELAY DETECTED: server responded "${last}"`);
        }
      }
    });
  });
}

function checkTlsEndpoint(host: string, port: number): Promise<{ ok: boolean; detail: string }> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host, port, servername: host, rejectUnauthorized: false },
      () => {
        const proto = socket.getProtocol();
        const cipher = socket.getCipher();
        const cert = socket.getPeerCertificate();
        socket.end();
        resolve({
          ok: proto === "TLSv1.3" || proto === "TLSv1.2",
          detail: `${host}:${port} ${proto} (${cipher?.name || "unknown"}), subject=${cert?.subject?.CN || "n/a"}, validTo=${cert?.valid_to || "n/a"}`,
        });
      }
    );
    socket.setTimeout(5000, () => {
      socket.destroy();
      resolve({ ok: false, detail: `${host}:${port} TLS handshake timed out` });
    });
    socket.on("error", (err) => {
      resolve({ ok: false, detail: `${host}:${port} TLS error: ${err.message}` });
    });
  });
}

async function checkDns(domain: string) {
  const results: string[] = [];
  try {
    const mx = await dns.resolveMx(domain);
    results.push(`MX: ${mx.map((m) => `${m.exchange}(${m.priority})`).join(", ") || "none"}`);
  } catch (e) {
    results.push(`MX: missing (${e instanceof Error ? e.message : "err"})`);
  }
  try {
    const txt = (await dns.resolveTxt(domain)).map((r) => r.join(""));
    const spf = txt.find((t) => t.startsWith("v=spf1"));
    results.push(`SPF: ${spf || "missing"}`);
  } catch {
    results.push("SPF: missing");
  }
  try {
    const dmarc = (await dns.resolveTxt(`_dmarc.${domain}`)).map((r) => r.join(""));
    results.push(`DMARC: ${dmarc[0] || "missing"}`);
  } catch {
    results.push("DMARC: missing");
  }
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const smtpHost = opts.host || process.env.ZINQ_MAIL_HOST || "127.0.0.1";
  const smtpPort = Number(opts.port || process.env.SMTP_PORT || 2525);
  const domain = opts.domain || process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local";

  console.log("=== Zinq Mail Outside Checks ===");
  const relay = await testOpenRelay(smtpHost, smtpPort);
  console.log(`[Open-Relay] ${relay.ok ? "PASS" : "FAIL"}: ${relay.detail}`);

  if (smtpHost !== "127.0.0.1" && smtpHost !== "localhost") {
    const httpsCheck = await checkTlsEndpoint(smtpHost, 443);
    console.log(`[HTTPS TLS] ${httpsCheck.ok ? "PASS" : "WARN"}: ${httpsCheck.detail}`);
    const smtpsCheck = await checkTlsEndpoint(smtpHost, 465);
    console.log(`[SMTPS TLS] ${smtpsCheck.ok ? "PASS" : "WARN"}: ${smtpsCheck.detail}`);
    console.log(
      `[SSL Labs] Run full external scan: https://www.ssllabs.com/ssltest/analyze.html?d=${encodeURIComponent(smtpHost)}`
    );
  } else {
    console.log(
      "[SSL Labs] Skipped (local host). On production, pass --host mail.yourdomain.com."
    );
  }

  if (!domain.endsWith(".local")) {
    const dnsLines = await checkDns(domain);
    for (const line of dnsLines) console.log(`[DNS] ${line}`);
  } else {
    console.log(`[DNS] Skipped for local domain (${domain}). Pass --domain yourdomain.com.`);
  }

  if (opts["mail-tester"]) {
    const target = opts["mail-tester"];
    const db = getDb();
    const admin = db
      .prepare("SELECT id, email, name FROM users ORDER BY created_at ASC LIMIT 1")
      .get() as { id: string; email: string; name: string } | undefined;
    if (!admin) {
      console.error("[mail-tester] No local user found to send test email.");
      process.exit(1);
    }
    const res = await sendEmail({
      senderUserId: admin.id,
      fromEmail: admin.email,
      fromName: admin.name || "Zinq Mail",
      to: [target],
      subject: "Zinq Mail Deliverability & DKIM Verification",
      textBody: "Automated deliverability verification from Zinq Mail.",
      htmlBody: "<p>Automated deliverability verification from <strong>Zinq Mail</strong>.</p>",
    });
    console.log(`[mail-tester] Sent to ${target}:`, res.outcomes);
  } else {
    console.log(
      "[mail-tester] To run a live score check, get an address at https://www.mail-tester.com and pass --mail-tester <addr>"
    );
  }
}

main().catch((err) => {
  console.error("[check:mail] Error:", err);
  process.exit(1);
});
