import { authenticate } from "mailauth";

export type AuthVerdict = "pass" | "fail" | "softfail" | "neutral" | "none";

export interface InboundAuthResult {
  spf: AuthVerdict;
  dkim: AuthVerdict;
  dmarc: AuthVerdict;
}

function normalizeVerdict(raw?: string): AuthVerdict {
  const v = (raw || "").toLowerCase();
  if (v === "pass") return "pass";
  if (v === "fail" || v === "permerror") return "fail";
  if (v === "softfail") return "softfail";
  if (v === "neutral" || v === "temperror") return "neutral";
  return "none";
}

export async function verifyInboundAuth(
  rawMessage: Buffer,
  options: { ip?: string; helo?: string; sender?: string }
): Promise<InboundAuthResult> {
  try {
    const res = await authenticate(rawMessage, {
      ip: options.ip || "127.0.0.1",
      helo: options.helo || "localhost",
      sender: options.sender || undefined,
    });

    const spf = normalizeVerdict(res.spf ? res.spf.status?.result : undefined);
    const dkimResults = res.dkim ? res.dkim.results || [] : [];
    const hasDkimPass = dkimResults.some(
      (r) => r.status?.result?.toLowerCase() === "pass"
    );
    const dkim: AuthVerdict = hasDkimPass
      ? "pass"
      : normalizeVerdict(dkimResults[0]?.status?.result);

    const dmarc = normalizeVerdict(
      res.dmarc ? res.dmarc.status?.result : undefined
    );

    return { spf, dkim, dmarc };
  } catch {
    return { spf: "none", dkim: "none", dmarc: "none" };
  }
}
