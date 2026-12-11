"use client";

import { AlertOctagon, AlertTriangle, BadgeCheck, Lock, ShieldAlert } from "lucide-react";
import type { MessageDetail } from "@/lib/types";

/**
 * Warning banner for suspicious mail (failed SPF/DKIM/DMARC, lookalike
 * domains, misleading sender names) and the S/MIME status of the message.
 */
export function MessageSecurityNotice({ msg }: { msg: Pick<MessageDetail, "risk" | "smime" | "from_email"> & { pgp?: MessageDetail["pgp"] } }) {
  const risk = msg.risk;
  const smime = msg.smime;
  const showRisk = risk && risk.level !== "none" && risk.reasons.length > 0;
  const showSmime = smime && smime.status !== "none";
  const pgp = msg.pgp;
  if (!showRisk && !showSmime && !pgp) return null;

  return (
    <div className="mb-4 space-y-2">
      {showRisk && (
        <div
          role="alert"
          className={
            risk.level === "danger"
              ? "flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-[13px] text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
              : "flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
          }
        >
          {risk.level === "danger" ? (
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          )}
          <div>
            <p className="font-semibold">
              {risk.level === "danger" ? "Be careful with this email" : "Check this email before you act on it"}
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {risk.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="mt-1.5 opacity-80">
              Don&apos;t click links, open attachments or send passwords or payments unless you&apos;re sure who sent it.
            </p>
          </div>
        </div>
      )}

      {pgp && pgp.status !== "encrypted_no_key" && (
        <div className="flex items-center gap-2 text-[12.5px] text-emerald-700 dark:text-emerald-400">
          <Lock className="h-4 w-4" aria-hidden />
          <span>
            {pgp.status === "decrypted_signed"
              ? "Sent encrypted with PGP and signed by the sender's key."
              : "Sent encrypted with PGP."}
          </span>
        </div>
      )}
      {pgp && pgp.status === "encrypted_no_key" && (
        <div className="flex items-center gap-2 text-[12.5px] text-[var(--env-muted)]">
          <Lock className="h-4 w-4" aria-hidden />
          <span>
            This email is encrypted with PGP and Zinq doesn&apos;t hold the key to open it. Open it in a mail app that has
            your private key, or turn on PGP in Settings &gt; Security so future encrypted mail opens here.
          </span>
        </div>
      )}
      {showSmime && smime.status === "signed_trusted" && (
        <div className="flex items-center gap-2 text-[12.5px] text-emerald-700 dark:text-emerald-400">
          <BadgeCheck className="h-4 w-4" aria-hidden />
          <span>
            Digitally signed (S/MIME) by {smime.signerName || smime.signerEmail || "the sender"}
            {smime.signerEmail && smime.signerName ? ` <${smime.signerEmail}>` : ""}
            {smime.issuer ? `, certificate from ${smime.issuer}` : ""}.
            {smime.signerEmail && smime.signerEmail.toLowerCase() !== msg.from_email.toLowerCase()
              ? " The certificate's address is different from the sender's address."
              : ""}
          </span>
        </div>
      )}
      {showSmime && smime.status === "signed_untrusted" && (
        <div className="flex items-center gap-2 text-[12.5px] text-amber-700 dark:text-amber-400">
          <ShieldAlert className="h-4 w-4" aria-hidden />
          <span>
            Signed (S/MIME) by {smime.signerEmail || smime.signerName || "the sender"}, but with a certificate we
            couldn&apos;t trace to a known authority. The message wasn&apos;t changed after signing.
          </span>
        </div>
      )}
      {showSmime && smime.status === "invalid" && (
        <div className="flex items-center gap-2 text-[12.5px] text-red-700 dark:text-red-400">
          <AlertOctagon className="h-4 w-4" aria-hidden />
          <span>The S/MIME signature on this email is not valid. It may have been changed after it was sent.</span>
        </div>
      )}
      {showSmime && smime.status === "encrypted" && (
        <div className="flex items-center gap-2 text-[12.5px] text-[var(--env-muted)]">
          <Lock className="h-4 w-4" aria-hidden />
          <span>
            This email is encrypted with S/MIME. Open it in a mail app that has your certificate installed, such as
            Outlook, Apple Mail or Thunderbird, connected with IMAP.
          </span>
        </div>
      )}
    </div>
  );
}
