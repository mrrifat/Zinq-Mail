import { useState } from "react";
import { Check, Copy, Plus, ShieldCheck, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { domainRecords, extraSettings, kickoffInvite } from "@/data/sample-polish";
import { account } from "@/data/sample-mail";
import { aliases } from "@/data/sample-settings";
import { fieldClass, softButtonClass } from "@/components/workspace";
import { Switch } from "@/components/ui/switch";

const preview = () => toast("Preview only. Nothing was saved or sent.");
export function PreviewNotice() {
  return (
    <p className="rounded-xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
      Design preview · Sample data. Changes last for this visit; no mail server is connected.
    </p>
  );
}
export function DomainDetails() {
  const [address, setAddress] = useState("");
  const [addresses, setAddresses] = useState(aliases.map((a) => a.address));
  const [defaultAddress, setDefaultAddress] = useState(account.email);
  return (
    <div className="mt-6 space-y-6">
      <div>
        <h3 className="text-sm font-semibold">Sending identities</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Choose the address used for new messages in this preview.
        </p>
        {addresses.map((a) => (
          <label
            key={a}
            className="flex items-center gap-3 border-b border-line-subtle py-3 text-sm"
          >
            <input
              type="radio"
              name="identity"
              checked={defaultAddress === a}
              onChange={() => setDefaultAddress(a)}
              aria-label={`Send from ${a}`}
            />
            <span className="min-w-0 flex-1 break-all">{a}</span>
            {defaultAddress === a && (
              <span className="rounded-full bg-selected px-2 py-1 text-xs text-selected-foreground">
                Default
              </span>
            )}
          </label>
        ))}
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (address.trim()) {
              setAddresses((p) => [...p, address.trim()]);
              setAddress("");
            }
          }}
        >
          <input
            type="email"
            required
            aria-label="New alias address"
            placeholder="name@acme.studio"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className={`${fieldClass} flex-1`}
          />
          <button className={softButtonClass} type="submit">
            <Plus size={14} />
            Add alias
          </button>
        </form>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">DNS records</h3>
          <button
            className={softButtonClass}
            onClick={() => toast("Sample records only. Live DNS verification is not connected.")}
          >
            Check records
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Example configuration, not a live verification result.
        </p>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {["Type / host", "Expected value", "Sample status", ""].map((h) => (
                  <th key={h} className="px-3 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {domainRecords.map((r) => (
                <tr key={r.type} className="border-t border-line-subtle">
                  <td className="whitespace-nowrap px-3 py-3">
                    <p className="font-medium">{r.type}</p>
                    <p className="mt-1 text-muted-foreground">{r.host}</p>
                  </td>
                  <td className="min-w-40 break-all px-3 py-3">{r.value}</td>
                  <td className="px-3 py-3">
                    <span
                      className={r.status === "Ready" ? "text-success" : "text-muted-foreground"}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="px-2">
                    <button
                      title={`Copy ${r.type} record`}
                      aria-label={`Copy ${r.type} record`}
                      className="rounded-lg p-2 hover:bg-muted"
                      onClick={() => {
                        void navigator.clipboard.writeText(r.value).then(
                          () => toast("Copied sample record."),
                          () => toast("Copy unavailable in this browser."),
                        );
                      }}
                    >
                      <Copy size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
export function ExtraSettings({ name }: { name: string }) {
  const data = extraSettings[name as keyof typeof extraSettings];
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  if (!data) return null;
  return (
    <div className="mt-6">
      <p className="text-sm text-muted-foreground">{data.intro}</p>
      {data.items.map((item) => (
        <div
          key={item}
          className="flex items-center justify-between gap-4 border-b border-line-subtle py-4"
        >
          <p className="min-w-0 break-words text-sm">{item}</p>
          {name === "Compose and reply" ? (
            <Switch
              aria-label={item}
              checked={enabled[item] ?? true}
              onCheckedChange={(v) => setEnabled((p) => ({ ...p, [item]: v }))}
            />
          ) : (
            <button className={softButtonClass} onClick={preview}>
              {name === "Import and export" ? "Open" : "Manage"}
            </button>
          )}
        </div>
      ))}
      <button className={`${softButtonClass} mt-4`} onClick={preview}>
        <Plus size={14} />
        {name === "Labels and folders"
          ? "New label"
          : name === "Developers"
            ? "Create token"
            : name === "Email apps"
              ? "Create app password"
              : "Add new"}
      </button>
    </div>
  );
}
export function SignatureEditor() {
  const [signature, setSignature] = useState(
    `${account.name}\nOperations lead · Acme Studio\n${account.email}`,
  );
  return (
    <div className="mt-8">
      <h3 className="mb-3 text-sm font-semibold">Signature</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <textarea
          aria-label="Signature"
          rows={5}
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          className={`${fieldClass} h-auto py-3 leading-6`}
        />
        <div className="rounded-2xl border border-border p-4">
          <p className="mb-3 text-xs text-muted-foreground">Live preview</p>
          <p className="whitespace-pre-line text-sm leading-6">
            {signature || "Your signature will appear here."}
          </p>
        </div>
      </div>
    </div>
  );
}
export function MessageInspection({ email, verified }: { email: string; verified: boolean }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        <ShieldCheck size={17} />
        Message security
      </div>
      <p className="text-xs text-muted-foreground">
        Prepared example, not a real authentication check.
      </p>
      {["SPF", "DKIM", "DMARC"].map((check) => (
        <div key={check} className="flex justify-between gap-4 border-b border-line-subtle pb-2">
          <span>{check}</span>
          <span className={verified ? "text-success" : "text-destructive"}>
            {verified ? "Pass" : "Not verified"}
          </span>
        </div>
      ))}
      <p className="break-all text-xs text-muted-foreground">Return path: {email}</p>
      <p className="text-xs text-muted-foreground">Transport: TLS 1.3 (sample)</p>
    </div>
  );
}
export function InvitationPreview() {
  const [answer, setAnswer] = useState("");
  return (
    <section
      aria-label="Calendar invitation"
      className="mt-6 rounded-2xl border border-border p-4 md:ml-13"
    >
      <div className="flex gap-3">
        <CalendarDays size={20} className="mt-1 shrink-0 text-ink-secondary" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Calendar invitation · Preview</p>
          <h3 className="mt-1 text-base font-semibold">{kickoffInvite.title}</h3>
          <p className="mt-2 text-sm">{kickoffInvite.date}</p>
          <p className="text-sm text-ink-secondary">{kickoffInvite.time}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {kickoffInvite.location} · {kickoffInvite.guests}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {["Going", "Maybe", "Decline"].map((a) => (
          <button
            key={a}
            aria-pressed={answer === a}
            className={softButtonClass}
            onClick={() => setAnswer(a)}
          >
            {answer === a && <Check size={14} />} {a}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {answer
          ? `You chose ${answer.toLowerCase()}. No RSVP was sent or calendar event saved.`
          : "Choose a response to try the design. No RSVP will be sent."}
      </p>
    </section>
  );
}
