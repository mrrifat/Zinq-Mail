"use client";

import { tzOffsetMs } from "@/lib/calendar/timezones";
import { fromInputValue, fromShown, showDay, showDayTime, shownTimeZone, showTime, toShown } from "@/lib/date-display";
import { useTranslations } from "next-intl";
import React, { useEffect, useRef, useState } from "react";
import { ZinqSelect } from "./ZinqSelect";
import {
  X,
  Minimize2,
  Maximize2,
  Send,
  Paperclip,
  Trash2,
  Bold,
  Italic,
  List,
  Save,
  Link2,
  Quote,
  Clock,
  ChevronDown,
  FileText,
  Plus,
  PenLine,
  Globe,
  Link as LinkIcon,
  Image as ImageIcon,
  Lock,
  Underline,
  Strikethrough,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  AlignLeft,
  AlignCenter,
  AlignRight,
  RemoveFormatting,
  Undo2,
  Redo2,
  Smile,
  Palette,
  Highlighter,
  Minus,
  Table as TableIcon,
  Archive,
  CalendarPlus,
} from "lucide-react";
import { clockAtOffset, formatOffset, isNightAt, nextHourAtOffset } from "@/lib/mail/recipient-time";
import { formatFileSize } from "@/lib/mail/files-view";
import {
  applyInlineImagesHtml,
  composeForwardHtml,
  composeTextToHtml,
  hideSignature,
  initialComposeBody,
  inlineImagesAsText,
  inlineImagesToDraftFiles,
  splitDraftFiles,
  inlineImageToken,
  pickSignature,
  quoteStart,
  swapSignature,
} from "@/lib/mail/quote";
import { signatureHtml, type SignatureDesign } from "@/lib/mail/signature-design";
import { AiWriterPanel, splitComposeBody, useAiWriterStatus } from "./AiWriterPanel";
import { EmailAutocompleteInput } from "./EmailAutocompleteInput";
import { parseRecipients } from "@/lib/mail/recipients";
import { VisualEditor, type FormatKind, type VisualEditorHandle } from "./VisualEditor";
import { OWN_END, OWN_START, extractOwnHtml } from "@/lib/mail/rich-html";
import type { EmailTemplateItem } from "@/lib/types";

export interface ComposeInitialData {
  to?: string;
  cc?: string;
  bcc?: string;
  fromEmail?: string;
  subject?: string;
  textBody?: string;
  /** A reopened draft's HTML, so its formatting comes back. */
  htmlBody?: string;
  /** Quoted earlier email of a reply or forward; the signature goes above it. */
  quotedText?: string;
  /** Reply or forward: the original email as HTML, sent while the quoted text is left as it is. */
  forwardHtml?: string;
  /** Forward only: the original email's files, added to the new email. */
  forwardAttachments?: Array<{ filename: string; contentType: string; size: number; url: string }>;
  inReplyTo?: string;
  threadId?: string;
  draftId?: string;
  /** An undone send that was password-protected: ask for the password again. */
  protect?: boolean;
  /** Files to start with (a reopened draft, or a send that was undone). */
  attachments?: Array<{ filename: string; contentType: string; size: number; contentBase64: string }>;
}

export interface UndoPendingPayload {
  scheduledId: string;
  undoSeconds: number;
  to: string[];
  subject: string;
}

interface AddressOption {
  id: string;
  address: string;
  kind: "primary" | "alias" | "shared";
  label: string;
  signature?: string;
}

interface SharedTemplateOption {
  id: string;
  alias_id: string;
  title: string;
  body: string;
}

interface ComposeModalProps {
  fromName?: string;
  fromEmail: string;
  signature: string;
  signatures?: Array<{ id: string; content: string; design?: SignatureDesign }>;
  defaultNewSignatureId?: string;
  defaultReplySignatureId?: string;
  signatureOnReply?: boolean;
  /** Set by the company: shown, but not removable or swappable here. */
  signatureLocked?: boolean;
  alwaysShowCcBcc?: boolean;
  askNoSubject?: boolean;
  askMissingAttachment?: boolean;
  /** See-as-you-type editor (Settings > Compose: Rich text). */
  visualEditor?: boolean;
  perAddressSignatures?: Record<string, string>;
  defaultFromAddress?: string;
  undoSendSeconds?: number;
  initial?: ComposeInitialData;
  onClose: () => void;
  /** The bin button: close, and remove the saved draft (undefined when nothing was saved). */
  onDiscard: (savedDraft: Promise<string | undefined>) => void;
  onSent: (summary: string) => void;
  onUndoPending?: (payload: UndoPendingPayload) => void;
  /** Send & archive: moves the conversation being answered to Archive. */
  onArchiveThread?: (threadId: string) => void;
}

interface AttachmentDraft {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

function parseEmailList(raw: string): string[] {
  return parseRecipients(raw).valid;
}

function nextSchedulePresets(): Array<{ label: string; iso: string }> {
  const now = toShown(new Date());
  const tomorrow8 = new Date(now);
  tomorrow8.setDate(now.getDate() + 1);
  tomorrow8.setHours(8, 0, 0, 0);

  const tomorrow13 = new Date(now);
  tomorrow13.setDate(now.getDate() + 1);
  tomorrow13.setHours(13, 0, 0, 0);

  const monday8 = new Date(now);
  const daysUntilMonday = (8 - now.getDay()) % 7 || 7;
  monday8.setDate(now.getDate() + daysUntilMonday);
  monday8.setHours(8, 0, 0, 0);

  return [
    { label: "Tomorrow 8:00 AM", iso: fromShown(tomorrow8).toISOString() },
    { label: "Tomorrow 1:00 PM", iso: fromShown(tomorrow13).toISOString() },
    { label: "Monday 8:00 AM", iso: fromShown(monday8).toISOString() },
  ];
}

export function ComposeModal({
  fromName,
  fromEmail,
  signature,
  signatures = [],
  defaultNewSignatureId = "",
  defaultReplySignatureId = "",
  signatureOnReply = true,
  signatureLocked = false,
  alwaysShowCcBcc = false,
  askNoSubject = true,
  askMissingAttachment = true,
  visualEditor = false,
  perAddressSignatures = {},
  defaultFromAddress,
  undoSendSeconds = 5,
  initial,
  onClose,
  onDiscard,
  onSent,
  onArchiveThread,
  onUndoPending,
}: ComposeModalProps) {
  const t = useTranslations("compose");
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // On phones the editor fills the space above the keyboard. iPhone Safari
  // slides the keyboard over fixed windows, so the visible area is measured.
  const [phoneView, setPhoneView] = useState<{ top: number; height: number; keyboard: boolean } | null>(null);
  // While typing the message on a phone with the keyboard up, the address rows fold
  // into one line so the message gets the room.
  const [bodyFocused, setBodyFocused] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const phone = window.matchMedia("(max-width: 767px)");
    const measure = () => {
      if (!phone.matches) return setPhoneView(null);
      if (vv.scale > 1.01) return; // pinch-zoomed: leave the window as it is
      setPhoneView({ top: vv.offsetTop, height: vv.height, keyboard: vv.height < window.innerHeight - 120 });
    };
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    phone.addEventListener("change", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
      phone.removeEventListener("change", measure);
    };
  }, []);
  const [showFormatting, setShowFormatting] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const archiveAfterRef = useRef(false);
  const [formatMenu, setFormatMenu] = useState<"" | "emoji" | "color" | "highlight">("");
  // The visual editor's formatted HTML of what was typed, with the text it belongs to.
  const richRef = useRef<{ text: string; html: string } | null>(null);
  const [draftOwnHtml] = useState(() => extractOwnHtml(initial?.htmlBody));
  const [showAiWriter, setShowAiWriter] = useState(false);
  // Kept here, not in the panel, so closing or minimizing never loses them.
  const [aiNote, setAiNote] = useState("");
  const [aiUndo, setAiUndo] = useState<{ body: string; subject: string } | null>(null);
  const [aiStatus, setAiStatus] = useAiWriterStatus();
  const [showCcBcc, setShowCcBcc] = useState(
    alwaysShowCcBcc || Boolean(initial?.cc || initial?.bcc)
  );
  // A question to answer before sending (no subject, forgotten attachment).
  const [sendCheck, setSendCheck] = useState<{ message: string; sendAt?: string } | null>(null);

  const initialFrom =
    initial?.fromEmail || defaultFromAddress || fromEmail;
  const [selectedFrom, setSelectedFrom] = useState(initialFrom);
  const [addresses, setAddresses] = useState<AddressOption[]>([
    { id: "primary", address: fromEmail, kind: "primary", label: t("primary") },
  ]);

  const isReplyLike = initial?.quotedText !== undefined;
  const resolveSignature = (addr: string, list: AddressOption[] = addresses) => {
    // The reply setting switches every signature off for replies and forwards.
    if (isReplyLike && !signatureOnReply) return "";
    const override = perAddressSignatures[addr];
    if (override !== undefined && override.trim() !== "") return override;
    const sharedSig = list.find(
      (a) => a.address.toLowerCase() === addr.toLowerCase() && a.kind === "shared"
    )?.signature;
    if (sharedSig && sharedSig.trim() !== "") return sharedSig;
    return pickSignature(
      { signatures, defaultNewSignatureId, defaultReplySignatureId, signatureOnReply, legacySignature: signature },
      isReplyLike
    );
  };

  const initialSig = resolveSignature(initialFrom);

  const [to, setTo] = useState(initial?.to || "");
  const [cc, setCc] = useState(initial?.cc || "");
  const [bcc, setBcc] = useState(initial?.bcc || "");
  const [subject, setSubject] = useState(initial?.subject || "");
  const [body, setBody] = useState(
    initial?.textBody ?? initialComposeBody(initialSig, initial?.quotedText)
  );
  const lastAppliedSigRef = useRef<string>(initialSig);

  // A reopened draft's in-text pictures come back as zinq-inline-N files.
  const [draftSplit] = useState(() => splitDraftFiles(initial?.attachments || []));
  const [attachments, setAttachments] = useState<AttachmentDraft[]>(draftSplit.files);
  // The draft this compose window saves into; set by the first save.
  const draftIdRef = useRef<string | undefined>(initial?.draftId);
  // Files carried over from a forwarded email; they don't make the draft "changed".
  const [forwardedFiles, setForwardedFiles] = useState<AttachmentDraft[]>([]);
  const [loadingForwardFiles, setLoadingForwardFiles] = useState(
    Boolean(initial?.forwardAttachments?.length && !initial?.draftId)
  );
  useEffect(() => {
    const files = initial?.forwardAttachments;
    if (!files?.length || initial?.draftId) return;
    let cancelled = false;
    (async () => {
      const loaded: AttachmentDraft[] = [];
      const skipped: string[] = [];
      for (const f of files) {
        if (f.size > 10 * 1024 * 1024) {
          skipped.push(f.filename);
          continue;
        }
        try {
          const res = await fetch(f.url);
          if (!res.ok) throw new Error();
          const bytes = new Uint8Array(await res.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          loaded.push({ filename: f.filename, contentType: f.contentType, size: bytes.byteLength, contentBase64: btoa(binary) });
        } catch {
          skipped.push(f.filename);
        }
      }
      if (cancelled) return;
      setForwardedFiles(loaded);
      setAttachments((prev) => [...loaded, ...prev]);
      setLoadingForwardFiles(false);
      if (skipped.length) setError(t("couldNotAddToForward", { files: skipped.join(", ") }));
    })();
    return () => {
      cancelled = true;
    };
    // Runs once, when the forward opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Files over the attachment limit upload as download links (big files).
  const [bigUploads, setBigUploads] = useState<
    Array<{ key: string; filename: string; size: number; progress: number; id?: string; cancelled?: boolean }>
  >([]);
  const bigUploadsRef = useRef(bigUploads);
  useEffect(() => {
    bigUploadsRef.current = bigUploads;
  });
  const [pgpWillEncrypt, setPgpWillEncrypt] = useState(false);

  // Easy PGP: show a lock when every recipient has a key and the sender has
  // automatic encryption on (the server makes the final decision at send).
  useEffect(() => {
    const emails = `${to},${cc},${bcc}`
      .split(/[,;\s]+/)
      .map((e) => e.replace(/^.*</, "").replace(/>.*$/, "").trim().toLowerCase())
      .filter((e) => e.includes("@"));
    const timer = setTimeout(() => {
      if (!emails.length) {
        setPgpWillEncrypt(false);
        return;
      }
      fetch(`/api/pgp?lookup=${encodeURIComponent(emails.join(","))}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const all =
            d && d.on && d.autoEncrypt && emails.every((e) => d.recipients?.[e] === true);
          setPgpWillEncrypt(Boolean(all));
        })
        .catch(() => setPgpWillEncrypt(false));
    }, 600);
    return () => clearTimeout(timer);
  }, [to, cc, bcc]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<VisualEditorHandle>(null);

  // Schedule menu
  const [showScheduleMenu, setShowScheduleMenu] = useState(false);
  const [customSendAt, setCustomSendAt] = useState("");
  const [followUpDays, setFollowUpDays] = useState<number>(0);
  // Password protection for people outside Zinq.
  const [protectOn, setProtectOn] = useState(Boolean(initial?.protect));
  const [protectPassword, setProtectPassword] = useState("");
  const [protectHint, setProtectHint] = useState("");
  const [protectDays, setProtectDays] = useState<1 | 7 | 30>(7);
  const [followUpAllowed, setFollowUpAllowed] = useState(false);

  // Templates menu
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [templates, setTemplates] = useState<EmailTemplateItem[]>([]);
  const [sharedTemplates, setSharedTemplates] = useState<SharedTemplateOption[]>([]);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  const selectedSharedAddress = addresses.find(
    (a) => a.address.toLowerCase() === selectedFrom.toLowerCase() && a.kind === "shared"
  );

  useEffect(() => {
    fetch("/api/settings/addresses")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.addresses?.length) {
          setAddresses(d.addresses);
          // An imported draft can carry a sender that isn't an address here.
          const canSendAs = (addr: string) =>
            d.addresses.some((a: AddressOption) => a.address.toLowerCase() === addr.toLowerCase());
          if (initial?.draftId && !canSendAs(initialFrom)) {
            setSelectedFrom(defaultFromAddress && canSendAs(defaultFromAddress) ? defaultFromAddress : fromEmail);
          }
          const resolved = resolveSignature(initialFrom, d.addresses);
          if (!initial?.textBody && resolved && resolved !== lastAppliedSigRef.current) {
            const prev = lastAppliedSigRef.current;
            setBody((current) => swapSignature(current, prev, resolved));
            lastAppliedSigRef.current = resolved;
          }
        }
      })
      .catch(() => {});

    fetch("/api/reminders")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.followUpAllowed === "boolean") {
          setFollowUpAllowed(d.followUpAllowed);
        }
      })
      .catch(() => {});

    fetch("/api/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.templates) setTemplates(d.templates);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const sharedId = selectedSharedAddress?.id;
    if (!sharedId) return;
    let cancelled = false;
    fetch(`/api/shared-inboxes/${sharedId}/templates`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.templates) setSharedTemplates(d.templates);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedSharedAddress?.id]);

  function handleFromChange(nextFrom: string) {
    setSelectedFrom(nextFrom);
    const prevSig = lastAppliedSigRef.current;
    const nextSig = resolveSignature(nextFrom);
    if (prevSig !== nextSig) {
      setBody((current) => swapSignature(current, prevSig, nextSig));
      lastAppliedSigRef.current = nextSig;
    }
  }

  /** Quick snippets: a template named like ";addr" is typed out when you write ;addr and a space. */
  function snippetFor(word: string): string | null {
    const key = `;${word}`.toLowerCase();
    const tpl = templates.find((x) => x.name.trim().toLowerCase() === key);
    return tpl ? tpl.body : null;
  }

  function applyTemplate(tpl: EmailTemplateItem) {
    if (!subject.trim() && tpl.subject) {
      setSubject(tpl.subject);
    }
    setBody(`${tpl.body}${keptTail()}`);
    setShowTemplatesMenu(false);
  }

  /** Signature and quoted email that stay when a template replaces what was typed. */
  function keptTail(): string {
    const q = quoteStart(body);
    return initialComposeBody(resolveSignature(selectedFrom), q === -1 ? "" : `\n\n${body.slice(q)}`);
  }

  async function handleSaveAsTemplate() {
    if (!newTemplateName.trim()) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newTemplateName.trim(),
          subject: subject.trim(),
          body,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.template) setTemplates((prev) => [...prev, d.template]);
        setNewTemplateName("");
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    await addFiles(files);
  }

  // Pictures inside the message: kept here, written into the text as tokens.
  const [inlineImages, setInlineImages] = useState<Map<number, { contentType: string; contentBase64: string }>>(
    () => draftSplit.images
  );
  const nextImageRef = useRef(Math.max(0, ...draftSplit.images.keys()) + 1);
  const pictureInputRef = useRef<HTMLInputElement>(null);
  async function insertPictures(files: File[]) {
    const others: File[] = [];
    const tokens: string[] = [];
    const names: string[] = [];
    const added: Array<[number, { contentType: string; contentBase64: string }]> = [];
    for (const file of files) {
      if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type) || file.size > 3 * 1024 * 1024) {
        others.push(file);
        continue;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const n = nextImageRef.current++;
      added.push([n, { contentType: file.type, contentBase64: btoa(bin) }]);
      tokens.push(inlineImageToken(file.name || "picture", n));
      names.push(file.name || "picture");
    }
    if (added.length && visualEditor && editorRef.current) {
      setInlineImages((prev) => new Map([...prev, ...added]));
      added.forEach(([n, img], i) =>
        editorRef.current?.insertImage(n, names[i], `data:${img.contentType};base64,${img.contentBase64}`)
      );
    } else if (added.length) {
      setInlineImages((prev) => new Map([...prev, ...added]));
      const el = textareaRef.current;
      const at = el ? el.selectionStart : body.length;
      const insert = `\n${tokens.join("\n")}\n`;
      setBody((prev) => prev.slice(0, at) + insert + prev.slice(at));
    }
    if (others.length) await addFiles(others);
  }

  // Files dropped on the window or pasted into the message are attached too.
  const [dragOver, setDragOver] = useState(false);
  async function addFiles(files: File[]) {
    const loaded: AttachmentDraft[] = [];

    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        void uploadBigFile(file);
        continue;
      }
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      loaded.push({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64: btoa(binary),
      });
    }
    setAttachments((prev) => [...prev, ...loaded]);
  }

  // Uploads a big file in parts and adds its download link to the message.
  async function uploadBigFile(file: File) {
    const key = `${file.name}-${file.size}-${Date.now()}`;
    setBigUploads((prev) => [...prev, { key, filename: file.name, size: file.size, progress: 0 }]);
    const update = (patch: Partial<(typeof bigUploads)[number]>) =>
      setBigUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...patch } : u)));
    const cancelled = () => !bigUploadsRef.current.some((u) => u.key === key && !u.cancelled);
    const fail = (msg: string) => {
      setBigUploads((prev) => prev.filter((u) => u.key !== key));
      setError(msg);
    };
    try {
      const start = await fetch("/api/big-files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, size: file.size, contentType: file.type }),
      });
      const started = await start.json().catch(() => ({}));
      if (!start.ok) return fail(started.error || `Could not upload "${file.name}"`);
      update({ id: started.id });
      for (let part = 0; part < started.parts; part++) {
        if (cancelled()) {
          void fetch(`/api/big-files/${started.id}`, { method: "DELETE" });
          return;
        }
        const chunk = file.slice(part * started.partBytes, (part + 1) * started.partBytes);
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          const res = await fetch(`/api/big-files/${started.id}?part=${part}`, {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: chunk,
          }).catch(() => null);
          ok = Boolean(res && res.ok);
        }
        if (!ok) {
          void fetch(`/api/big-files/${started.id}`, { method: "DELETE" });
          return fail(`Upload of "${file.name}" stopped. Check your connection and try again.`);
        }
        update({ progress: Math.round(((part + 1) / started.parts) * 100) });
      }
      const done = await fetch(`/api/big-files/${started.id}`, { method: "POST" });
      const link = await done.json().catch(() => ({}));
      if (!done.ok || !link.url) return fail(link.error || `Could not finish "${file.name}"`);
      setBigUploads((prev) => prev.filter((u) => u.key !== key));
      const until = showDay(new Date(link.expiresAt), { month: "short", day: "numeric" });
      const line = `${link.filename} (${formatFileSize(link.size)}): ${link.url}\nDownload link, works until ${until}.`;
      setBody((prev) => {
        const { own, tail } = splitComposeBody(prev);
        return `${own.replace(/\s+$/, "")}${own.trim() ? "\n\n" : ""}${line}${tail}`;
      });
    } catch {
      fail(`Could not upload "${file.name}"`);
    }
  }

  // The first recipient's local time, from the mail they sent before.
  const firstRecipient = parseEmailList(to)[0]?.toLowerCase() || "";
  const [recipientOffset, setRecipientOffset] = useState<{ email: string; offset: number | null } | null>(null);
  useEffect(() => {
    if (!firstRecipient) return;
    const t = setTimeout(() => {
      fetch(`/api/contacts/timezone?email=${encodeURIComponent(firstRecipient)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setRecipientOffset({ email: firstRecipient, offset: d.offsetMinutes ?? null }))
        .catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [firstRecipient]);
  const theirOffset =
    recipientOffset && recipientOffset.email === firstRecipient && recipientOffset.offset !== null
      ? recipientOffset.offset
      : null;
  // Only worth showing when they live in another time zone.
  const showTheirTime = theirOffset !== null && theirOffset !== Math.round(tzOffsetMs(shownTimeZone(), Math.floor(new Date().getTime() / 1000) * 1000) / 60_000);
  const theirMorning = showTheirTime ? nextHourAtOffset(theirOffset, 9) : null;

  // A designed signature shows as it will look, under the message, not as its plain text.
  let sigPreviewHtml = "";
  let hiddenSig: ReturnType<typeof hideSignature> = null;
  for (const s of signatures) {
    const html = s.design && s.design.style !== "plain" ? signatureHtml(s.design) : "";
    const found = html ? hideSignature(body, s.content.trim()) : null;
    if (found) {
      sigPreviewHtml = html;
      hiddenSig = found;
      break;
    }
  }
  const shownBody = hiddenSig ? hiddenSig.shown : body;
  const setShownBody = (next: string) => setBody(hiddenSig ? hiddenSig.restore(next) : next);

  // Which saved signature is in the message now ("" for none or one typed by hand).
  const activeSignatureId =
    signatures.find((sig) => sig.content.trim() && body.includes(`\n\n--\n${sig.content.trim()}`))?.id || "";

  function chooseSignature(id: string) {
    const next = signatures.find((sig) => sig.id === id)?.content.trim() || "";
    const prev = lastAppliedSigRef.current;
    setBody((current) => swapSignature(current, prev, next));
    lastAppliedSigRef.current = next;
  }

  /** Puts a link to the person's booking page where the cursor is. */
  async function insertBookingLink() {
    const d = await fetch("/api/calendar/booking", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const slug = d?.page?.enabled && d.page.slug ? String(d.page.slug) : "";
    if (!slug) {
      if (window.confirm(t("noBookingPage"))) window.open("/booking", "_blank", "noopener");
      return;
    }
    const url = `${window.location.origin}/book/${slug}`;
    const label = t("bookATimeWithMe");
    if (visualEditor) editorRef.current?.insertLink(label, url);
    else insertAtCursor(`[${label}](${url})`);
  }

  function insertAtCursor(text: string) {
    const el = textareaRef.current;
    const at = el ? el.selectionStart : shownBody.length;
    setShownBody(shownBody.slice(0, at) + text + shownBody.slice(at));
  }

  function applyWrap(prefix: string, suffix = prefix) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = shownBody.slice(start, end) || "text";
    const next =
      shownBody.slice(0, start) + prefix + selected + suffix + shownBody.slice(end);
    setShownBody(next);
  }

  // The visual editor edits what you write; the quoted earlier email stays as it is below.
  const visualQuoteAt = quoteStart(shownBody);
  const visualOwnText = (visualQuoteAt === -1 ? shownBody : shownBody.slice(0, visualQuoteAt)).replace(/\n+$/, "");
  const visualQuoted = visualQuoteAt === -1 ? "" : shownBody.slice(visualQuoteAt);

  // Replies already know who they go to, so the cursor starts above the quote.
  useEffect(() => {
    if (!initial?.to) return;
    if (editorRef.current) return editorRef.current.focus();
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    if (!initial.draftId) area.setSelectionRange(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing with the X or Escape keeps the work: anything typed is saved to Drafts.
  const [initialBody] = useState(body);
  const isDirty =
    to.trim() !== (initial?.to || "").trim() ||
    cc.trim() !== (initial?.cc || "").trim() ||
    bcc.trim() !== (initial?.bcc || "").trim() ||
    subject.trim() !== (initial?.subject || "").trim() ||
    body.trim() !== initialBody.trim() ||
    attachments.length !== forwardedFiles.length ||
    attachments.some((a, i) => a !== forwardedFiles[i]);

  // Autosave: a few seconds after typing stops, the work is kept in Drafts,
  // so a closed tab or crash loses nothing. Files are sent only when changed.
  const autosaveRef = useRef<Promise<void> | null>(null);
  const draftFiles = () => [...attachments, ...inlineImagesToDraftFiles(body, inlineImages)];
  const savedFilesKeyRef = useRef(draftFiles().map((a) => `${a.filename}:${a.size}`).join("|"));
  const sendingRef = useRef(false);
  useEffect(() => {
    if (!isDirty || sending) return;
    const timer = window.setTimeout(() => {
      if (sendingRef.current || autosaveRef.current) return;
      const files = draftFiles();
      const filesKey = files.map((a) => `${a.filename}:${a.size}`).join("|");
      const filesChanged = filesKey !== savedFilesKeyRef.current;
      const run = fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromEmail: selectedFrom,
          to: parseEmailList(to),
          cc: parseEmailList(cc),
          bcc: parseEmailList(bcc),
          subject: subject.trim() || "(No subject)",
          textBody: body,
          htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">${buildHtmlBody(false)}</div>`,
          inReplyTo: initial?.inReplyTo,
          threadId: initial?.threadId,
          draftId: draftIdRef.current,
          isDraft: true,
          ...(filesChanged ? { attachments: files } : {}),
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = await res.json().catch(() => ({}));
          if (data?.draftId) draftIdRef.current = data.draftId;
          if (filesChanged) savedFilesKeyRef.current = filesKey;
          setSavedAt(new Date());
        })
        .catch(() => undefined)
        .finally(() => {
          autosaveRef.current = null;
        });
      autosaveRef.current = run;
    }, 5000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, cc, bcc, subject, body, attachments, inlineImages, selectedFrom, sending]);

  function closeAndSave() {
    if (sending) return;
    if (isDirty) void handleSubmit(true);
    else onClose();
  }

  /** An autosave still on its way finishes first, so it can't bring the draft back. */
  function discard() {
    if (sending) return;
    sendingRef.current = true;
    onDiscard((autosaveRef.current ?? Promise.resolve()).then(() => draftIdRef.current));
  }
  const closeAndSaveRef = useRef(closeAndSave);
  useEffect(() => {
    closeAndSaveRef.current = closeAndSave;
  });
  useEffect(() => {
    const onCloseRequest = () => closeAndSaveRef.current();
    window.addEventListener("zinq:compose-close", onCloseRequest);
    return () => window.removeEventListener("zinq:compose-close", onCloseRequest);
  }, []);

  /** The email as HTML: formatted text, signature, quoted email. Autosave leaves pictures as tokens. */
  function buildHtmlBody(withImages: boolean): string {
    // A designed signature goes out as its HTML when its text is still in the body untouched.
    const sigText = lastAppliedSigRef.current;
    const designedSig = signatures.find((s) => s.design && s.design.style !== "plain" && s.content.trim() === sigText);
    const designedHtml = signatureHtml(designedSig?.design);
    const designed = designedHtml ? { text: sigText, html: designedHtml } : undefined;
    // Formatting from the visual editor is used when its text is still what is in the message.
    const rich =
      visualEditor && richRef.current && richRef.current.text === visualOwnText && body.startsWith(visualOwnText)
        ? richRef.current.html
        : "";
    const ownLen = rich ? visualOwnText.length : 0;
    const rest = body.slice(ownLen);
    const restHtml =
      (initial?.forwardHtml && initial.quotedText
        ? composeForwardHtml(rest, { quotedText: initial.quotedText, html: initial.forwardHtml }, designed)
        : null) ?? composeTextToHtml(rest, designed);
    const html = rich ? `${OWN_START}${rich}${OWN_END}${restHtml}` : restHtml;
    return withImages ? applyInlineImagesHtml(html, inlineImages) : html;
  }

  /** A plain send or schedule. Forgets an earlier "Send & archive" that didn't go out. */
  function sendNow(sendAt?: string) {
    archiveAfterRef.current = false;
    void handleSubmit(false, sendAt);
  }

  async function handleSubmit(isDraft = false, sendAt?: string, skipChecks = false) {
    setError("");
    setSendCheck(null);
    if (!isDraft && bigUploadsRef.current.some((u) => !u.cancelled)) {
      setError(t("waitForUpload"));
      return;
    }
    if (!isDraft && loadingForwardFiles) {
      setError(t("stillAddingFiles"));
      return;
    }
    const toList = parseEmailList(to);
    if (!isDraft && protectOn && protectPassword.length < 8) {
      setError(t("protectNeedsPassword"));
      return;
    }
    const notAddresses = [to, cc, bcc].flatMap((v) => parseRecipients(v).invalid);
    if (!isDraft && notAddresses.length > 0) {
      setError(t("checkRecipients", { list: notAddresses.join(", ") }));
      return;
    }
    if (!isDraft && toList.length === 0) {
      setError(t("enterRecipient"));
      return;
    }
    if (!isDraft && !skipChecks) {
      const typed = splitComposeBody(body).own;
      const problems = [
        askNoSubject && !subject.trim() ? "it has no subject" : "",
        askMissingAttachment && attachments.length === 0 && /\battach(ed|ment|ments|ing)?\b/i.test(typed)
          ? "you mention an attachment but nothing is attached"
          : "",
      ].filter(Boolean);
      if (problems.length) {
        setSendCheck({ message: `Before this goes: ${problems.join(", and ")}.`, sendAt });
        return;
      }
    }

    setSending(true);
    sendingRef.current = true;
    setShowScheduleMenu(false);
    if (autosaveRef.current) await autosaveRef.current;
    try {
      const htmlBody = buildHtmlBody(true);

      const useUndo = !isDraft && !sendAt && undoSendSeconds > 0 && Boolean(onUndoPending);

      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromEmail: selectedFrom,
          to: toList,
          cc: parseEmailList(cc),
          bcc: parseEmailList(bcc),
          subject: subject.trim() || "(No subject)",
          textBody: isDraft ? body : inlineImagesAsText(body),
          htmlBody: `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6">${htmlBody}</div>`,
          inReplyTo: initial?.inReplyTo,
          threadId: initial?.threadId,
          draftId: draftIdRef.current,
          isDraft,
          sendAt,
          undoSeconds: useUndo ? undoSendSeconds : 0,
          ...(followUpDays > 0 && !isDraft ? { followUpDays } : {}),
          ...(protectOn && !isDraft
            ? { protect: { password: protectPassword, hint: protectHint.trim() || undefined, days: protectDays } }
            : {}),
          attachments: isDraft ? draftFiles() : attachments,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("couldNotSend"));
        return;
      }
      if (!isDraft && archiveAfterRef.current && initial?.threadId) onArchiveThread?.(initial.threadId);

      if (isDraft) {
        onSent(t("draftSaved"));
      } else if (data.status === "scheduled") {
        onSent(
          t("scheduledForTime", { time: showDayTime(new Date(data.sendAt)) })
        );
      } else if (data.status === "undo_pending" && onUndoPending) {
        onUndoPending({
          scheduledId: data.scheduledId,
          undoSeconds: data.undoSeconds,
          to: toList,
          subject: subject.trim() || "(No subject)",
        });
      } else {
        const failed = (data.outcomes || []).filter(
          (o: { status: string }) => o.status === "failed"
        );
        if (failed.length > 0) {
          onSent(
            t("savedToSentButFailed", { count: failed.length, reason: failed[0].detail || t("deliveryError") })
          );
        } else {
          onSent(t("emailSentTo", { people: toList.join(", ") }));
        }
      }
    } catch {
      setError(t("networkErrorSending"));
    } finally {
      archiveAfterRef.current = false;
      setSending(false);
      sendingRef.current = false;
    }
  }

  return (
    <div
      style={{
        backgroundColor: "var(--env-card-bg)",
        borderColor: "var(--env-card-border)",
        ...(phoneView && !minimized
          ? {
              top: phoneView.top,
              height: phoneView.height,
              // Covers the strip between the window and the keyboard, so the inbox never shows through.
              boxShadow: "0 0 0 100vh var(--env-card-bg)",
            }
          : {}),
      }}
      className={`zinq-popover origin-bottom-right fixed z-50 border sl-shadow-float flex flex-col overflow-hidden text-[#111827] dark:text-[#EEF1EA] ${
        expanded
          ? "inset-0 md:inset-6 md:rounded-xl"
          : minimized
            ? "bottom-0 right-6 w-80 rounded-t-xl"
            : "max-md:inset-0 max-md:border-0 md:bottom-0 md:right-8 md:w-[600px] md:h-[560px] md:max-h-[calc(100dvh-1rem)] md:rounded-t-xl"
      } ${dragOver ? "ring-2 ring-[var(--env-accent)]" : ""}`}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {/* Header */}
      <div
        onClick={() => minimized && setMinimized(false)}
        style={{
          backgroundColor: "var(--env-card-bg)",
          borderColor: "var(--env-card-border)",
        }}
        className="px-4 py-3 border-b flex items-center justify-between cursor-pointer select-none"
      >
        <span className="min-w-0">
          <span className="text-sm font-semibold truncate block">
            {subject.trim() || t("newMessage")}
          </span>
        </span>
        <div className="flex items-center gap-1 text-[var(--env-muted)]">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMinimized(!minimized);
              setExpanded(false);
            }}
            className="p-1.5 rounded-md hover:bg-[var(--env-row-hover)] hover:text-[var(--env-fg)] transition cursor-pointer"
            title={t("minimize")}
            aria-label={t("minimize")}
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
              setMinimized(false);
            }}
            className="p-1.5 rounded-md hover:bg-[var(--env-row-hover)] hover:text-[var(--env-fg)] transition cursor-pointer"
            title={t("expand")}
            aria-label={t("expand")}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeAndSave();
            }}
            className="p-1.5 rounded-md hover:bg-[var(--env-row-hover)] hover:text-[var(--env-fg)] transition cursor-pointer"
            title={t("closeAndSaveDraft")}
            aria-label={t("close")}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {phoneView?.keyboard && bodyFocused && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setBodyFocused(false)}
              style={{ borderColor: "var(--env-card-border)" }}
              className="shrink-0 px-4 py-2 border-b text-left text-xs text-[var(--env-muted)] truncate cursor-pointer"
            >
              {t("to")}: {to.replace(/,\s*$/, "") || "…"}
              {subject.trim() ? ` · ${subject.trim()}` : ""}
            </button>
          )}
          {/* Fields */}
          <div
            style={{ borderColor: "var(--env-card-border)" }}
            className={`divide-y divide-[var(--env-card-border)] text-sm border-b ${
              phoneView?.keyboard && bodyFocused ? "hidden" : ""
            }`}
          >
            <div className="px-4 py-2 flex items-center gap-2 text-xs text-[var(--env-muted)]">
              <span className="w-11 shrink-0 font-medium">{t("from")}</span>
              {addresses.length > 1 ? (
                <ZinqSelect
                  aria-label={t("sendFromAddress")}
                  size="xs"
                  className="min-w-[220px]"
                  value={selectedFrom}
                  onChange={handleFromChange}
                  options={addresses.map((a) => ({
                    value: a.address,
                    label: `${a.address} (${a.label})`,
                  }))}
                />
              ) : (
                <span className="text-[13px] text-[var(--env-text)]">
                  {fromName ? `${fromName} <${selectedFrom}>` : selectedFrom}
                </span>
              )}
            </div>

            <div className="px-4 py-2 flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">{t("to")}</span>
              <EmailAutocompleteInput
                ariaLabel="To recipients"
                focusOnMount={!initial?.to}
                value={to}
                onChange={setTo}
                placeholder="recipient@example.com"
                className="w-full bg-transparent text-sm text-[var(--env-text)] dark:text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCcBcc(!showCcBcc)}
                className="text-xs font-medium text-[var(--env-muted)] hover:text-[var(--env-accent-ink)] shrink-0 cursor-pointer transition"
              >{t("ccBcc")}</button>
            </div>

            {showCcBcc && (
              <>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">{t("cc")}</span>
                  <EmailAutocompleteInput
                    ariaLabel="Cc recipients"
                    value={cc}
                    onChange={setCc}
                    placeholder="cc@example.com"
                    className="w-full bg-transparent text-sm text-[var(--env-text)] dark:text-white focus:outline-none"
                  />
                </div>
                <div className="px-4 py-2 flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--env-muted)] w-11 shrink-0">{t("bcc")}</span>
                  <EmailAutocompleteInput
                    ariaLabel="Bcc recipients"
                    value={bcc}
                    onChange={setBcc}
                    placeholder="bcc@example.com"
                    className="w-full bg-transparent text-sm text-[var(--env-text)] dark:text-white focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="px-4 py-2.5 flex items-center gap-2">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t("subject")}
                aria-label={t("subject")}
                className="flex-1 bg-transparent text-[14px] font-semibold text-[var(--env-text)] dark:text-white focus:outline-none"
              />
              {pgpWillEncrypt && (
                <span
                  title={t("everyRecipientHasAPgp")}
                  className="inline-flex items-center gap-1 shrink-0 text-[12px] font-medium text-emerald-700 dark:text-emerald-400"
                >
                  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>{t("encrypted")}</span>
              )}
            </div>
          </div>

          {error && (
            <div role="alert" className="mx-4 mt-2 px-3 py-1.5 rounded-lg bg-red-500/10 text-xs text-red-800 dark:text-red-300">
              {error}
            </div>
          )}

          {sendCheck && (
            <div
              role="alert"
              className="mx-4 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <span>{sendCheck.message}</span>
              <span className="flex items-center gap-3">
                <button type="button" onClick={() => setSendCheck(null)} className="font-medium underline cursor-pointer">{t("goBack")}</button>
                <button
                  type="button"
                  onClick={() => void handleSubmit(false, sendCheck.sendAt, true)}
                  className="font-semibold underline cursor-pointer"
                >{t("sendAnyway")}</button>
              </span>
            </div>
          )}

          {/* Body */}
          {visualEditor ? (
            <div
              className="flex-1 min-h-0 w-full overflow-y-auto"
              onFocus={() => setBodyFocused(true)}
              onBlur={() => setBodyFocused(false)}
            >
              <VisualEditor
                ref={editorRef}
                value={visualOwnText}
                onChange={(text) => setShownBody(text.replace(/\n+$/, "") + (visualQuoted ? `\n\n${visualQuoted}` : ""))}
                onRichChange={(text, html) => {
                  richRef.current = { text: text.replace(/\n+$/, ""), html };
                }}
                initialHtml={draftOwnHtml || undefined}
                expandSnippet={snippetFor}
                images={inlineImages}
                placeholder={t("writeYourMessage")}
                linkPrompt={t("insertLink")}
                onPasteFiles={(files) => void insertPictures(files)}
                onSubmitShortcut={() => sendNow()}
              />
              {sigPreviewHtml && (
                <SignaturePreview html={sigPreviewHtml} onRemove={signatureLocked ? undefined : () => setBody(shownBody)} label={t("removeSignature")} />
              )}
              {visualQuoted && (
                <div
                  contentEditable={false}
                  className="mx-4 mb-4 text-[13px] text-[var(--env-muted)] [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--env-card-border)] [&_blockquote]:pl-3"
                  dangerouslySetInnerHTML={{ __html: composeTextToHtml(visualQuoted) }}
                />
              )}
            </div>
          ) : (
          <textarea
            ref={textareaRef}
            onFocus={() => setBodyFocused(true)}
            onBlur={() => setBodyFocused(false)}
            spellCheck
            autoCapitalize="sentences"
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files || []);
              if (!files.length) return;
              e.preventDefault();
              void insertPictures(files);
            }}
            value={shownBody}
            onChange={(e) => setShownBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                sendNow();
                return;
              }
              if (e.key === " " || e.key === "Enter") {
                const el = e.currentTarget;
                const before = shownBody.slice(0, el.selectionStart);
                const m = /(^|\s);([\w-]{1,30})$/.exec(before);
                const text = m ? snippetFor(m[2]) : null;
                if (m && text !== null) {
                  e.preventDefault();
                  const start = before.length - m[2].length - 1;
                  const added = text + (e.key === " " ? " " : "\n");
                  setShownBody(shownBody.slice(0, start) + added + shownBody.slice(el.selectionStart));
                  const caret = start + added.length;
                  requestAnimationFrame(() => el.setSelectionRange(caret, caret));
                }
              }
            }}
            placeholder={t("writeYourMessage")}
            aria-label={t("writeYourMessage")}
            className="flex-1 w-full p-4 bg-transparent text-sm text-[var(--env-text)] resize-none focus:outline-none leading-relaxed"
          />
          )}
          {!visualEditor && sigPreviewHtml && (
            <SignaturePreview html={sigPreviewHtml} onRemove={signatureLocked ? undefined : () => setBody(shownBody)} label={t("removeSignature")} />
          )}

          {bigUploads.length > 0 && (
            <div className="px-4 py-2 flex flex-wrap gap-2 border-t border-slate-100 dark:border-zinc-800">
              {bigUploads.map((u) => (
                <span
                  key={u.key}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-200"
                  title={t("tooBigToAttachSo")}
                >
                  <LinkIcon className="h-3 w-3 text-slate-400" />
                  <span className="max-w-[140px] truncate">{u.filename}</span>
                  <span className="tabular-nums text-slate-500 dark:text-zinc-400">
                    {formatFileSize(u.size)} · {u.progress}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBigUploads((prev) => prev.filter((x) => x.key !== u.key))
                    }
                    className="text-slate-400 hover:text-red-500"
                    title={t("cancelUpload")}
                    aria-label={t("cancelUploadOfFilename", { filename: u.filename })}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Attachments */}
          {attachments.length > 0 && (
            <div className="px-4 py-2 flex flex-wrap gap-2 border-t border-[var(--env-card-border)]">
              {attachments.map((att, idx) => (
                <span
                  key={`${att.filename}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--env-row-hover)] text-xs text-[var(--env-text)]"
                >
                  <Paperclip className="h-3 w-3 text-[var(--env-muted)]" />
                  <span className="max-w-[140px] truncate">{att.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[var(--env-muted)] hover:text-red-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Password protection for people outside Zinq */}
          {protectOn && (
            <div
              style={{ borderColor: "var(--env-card-border)" }}
              className="px-4 py-2 border-t space-y-2 bg-[var(--env-card-bg)] text-[12px]"
            >
              <div className="font-medium inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" /> {t("protectTitle")}
              </div>
              {initial?.protect && !protectPassword && (
                <div className="text-[#B45309]">{t("protectRestored")}</div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={protectPassword}
                  onChange={(e) => setProtectPassword(e.target.value)}
                  placeholder={t("protectPassword")}
                  aria-label={t("protectPassword")}
                  className="h-8 flex-1 min-w-[10rem] rounded-md border border-[var(--env-card-border)] bg-transparent px-2 zinq-input-focus"
                />
                <input
                  type="text"
                  value={protectHint}
                  maxLength={120}
                  onChange={(e) => setProtectHint(e.target.value)}
                  placeholder={t("protectHint")}
                  aria-label={t("protectHint")}
                  className="h-8 flex-1 min-w-[8rem] rounded-md border border-[var(--env-card-border)] bg-transparent px-2 zinq-input-focus"
                />
                <label className="inline-flex items-center gap-1 text-[var(--env-muted)]">
                  {t("protectDays")}
                  <select
                    value={protectDays}
                    onChange={(e) => setProtectDays(Number(e.target.value) as 1 | 7 | 30)}
                    className="h-8 rounded-md border border-[var(--env-card-border)] bg-transparent px-1 text-current"
                  >
                    <option value={1}>{t("days1")}</option>
                    <option value={7}>{t("days7")}</option>
                    <option value={30}>{t("days30")}</option>
                  </select>
                </label>
              </div>
              <div className="text-[var(--env-muted)]">{t("protectNote")}</div>
            </div>
          )}

          {/* Formatting row (hidden by default, toggled by Aa) */}
          {showFormatting && (
            <div
              style={{ borderColor: "var(--env-card-border)" }}
              className="px-4 py-1.5 border-t flex items-center gap-1 overflow-x-auto bg-[var(--env-card-bg)]"
            >
              <button
                type="button"
                onClick={() => (visualEditor ? editorRef.current?.format("bold") : applyWrap("**"))}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("bold")}
                aria-label={t("bold")}
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (visualEditor ? editorRef.current?.format("italic") : applyWrap("_"))}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("italic")}
                aria-label={t("italic")}
              >
                <Italic className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (visualEditor ? editorRef.current?.format("list") : applyWrap("\n• ", ""))}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("bulletList")}
                aria-label={t("bulletList")}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (visualEditor ? editorRef.current?.format("quote") : applyWrap("\n> ", ""))}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("quote")}
                aria-label={t("quote")}
              >
                <Quote className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (visualEditor ? editorRef.current?.format("link") : applyWrap("[", "](https://)"))}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("insertLink")}
                aria-label={t("insertLink")}
              >
                <Link2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => pictureInputRef.current?.click()}
                className="p-1.5 rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("insertPicture")}
                aria-label={t("insertPicture")}
              >
                <ImageIcon className="h-3.5 w-3.5" />
              </button>
              {visualEditor && (
                <>
                  {(
                    [
                      ["underline", Underline, "underline"],
                      ["strike", Strikethrough, "strikethrough"],
                      ["numbered", ListOrdered, "numberedList"],
                      ["outdent", IndentDecrease, "outdent"],
                      ["indent", IndentIncrease, "indent"],
                      ["alignLeft", AlignLeft, "alignLeft"],
                      ["alignCenter", AlignCenter, "alignCenter"],
                      ["alignRight", AlignRight, "alignRight"],
                      ["line", Minus, "insertLine"],
                      ["table", TableIcon, "insertTable"],
                      ["clear", RemoveFormatting, "clearFormatting"],
                      ["undo", Undo2, "undo"],
                      ["redo", Redo2, "redo"],
                    ] as Array<[FormatKind, typeof Bold, string]>
                  ).map(([kind, Icon, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => editorRef.current?.format(kind)}
                      className="shrink-0 p-1.5 rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                      title={t(label)}
                      aria-label={t(label)}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  ))}
                  <select
                    aria-label={t("font")}
                    title={t("font")}
                    value=""
                    onChange={(e) => e.target.value && editorRef.current?.style("font", e.target.value)}
                    className="shrink-0 h-7 rounded-lg border border-[var(--env-card-border)] bg-transparent px-1 text-[12px] text-[var(--env-muted)] cursor-pointer"
                  >
                    <option value="">{t("font")}</option>
                    <option value="Arial, Helvetica, sans-serif">{t("sans")}</option>
                    <option value="Georgia, 'Times New Roman', serif">{t("serif")}</option>
                    <option value="Verdana, Geneva, sans-serif">{t("wide")}</option>
                    <option value="'Courier New', Courier, monospace">{t("mono")}</option>
                  </select>
                  <select
                    aria-label={t("textSize")}
                    title={t("textSize")}
                    value=""
                    onChange={(e) => e.target.value && editorRef.current?.style("size", e.target.value)}
                    className="shrink-0 h-7 rounded-lg border border-[var(--env-card-border)] bg-transparent px-1 text-[12px] text-[var(--env-muted)] cursor-pointer"
                  >
                    <option value="">{t("textSize")}</option>
                    <option value="2">{t("sizeSmall")}</option>
                    <option value="3">{t("sizeNormal")}</option>
                    <option value="5">{t("sizeLarge")}</option>
                    <option value="6">{t("sizeHuge")}</option>
                  </select>
                  {(
                    [
                      ["color", Palette, "textColor"],
                      ["highlight", Highlighter, "highlight"],
                    ] as const
                  ).map(([menu, Icon, label]) => (
                    <button
                      key={menu}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setFormatMenu((m) => (m === menu ? "" : menu))}
                      aria-expanded={formatMenu === menu}
                      className="shrink-0 p-1.5 rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                      title={t(label)}
                      aria-label={t(label)}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  ))}
                </>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void insertBookingLink()}
                className="shrink-0 p-1.5 rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("insertBookingLink")}
                aria-label={t("insertBookingLink")}
              >
                <CalendarPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              {signatures.length > 0 && !signatureLocked && (
                <select
                  aria-label={t("signature")}
                  title={t("signature")}
                  value={activeSignatureId}
                  onChange={(e) => chooseSignature(e.target.value)}
                  className="shrink-0 h-7 max-w-[9rem] rounded-lg border border-[var(--env-card-border)] bg-transparent px-1 text-[12px] text-[var(--env-muted)] cursor-pointer"
                >
                  <option value="">{t("noSignature")}</option>
                  {signatures.map((sig) => (
                    <option key={sig.id} value={sig.id}>
                      {sig.content.trim().split("\n")[0].slice(0, 40) || t("signature")}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setFormatMenu((m) => (m === "emoji" ? "" : "emoji"))}
                aria-expanded={formatMenu === "emoji"}
                className="shrink-0 p-1.5 rounded-full text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("emoji")}
                aria-label={t("emoji")}
              >
                <Smile className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <input
                ref={pictureInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  void insertPictures(files);
                }}
              />
            </div>
          )}

          {showFormatting && formatMenu && (
            <div
              style={{ borderColor: "var(--env-card-border)" }}
              className="px-4 py-2 border-t flex flex-wrap gap-1 bg-[var(--env-card-bg)]"
            >
              {formatMenu === "emoji"
                ? EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (visualEditor) editorRef.current?.insertText(em);
                        else insertAtCursor(em);
                      }}
                      className="size-8 rounded-md text-lg leading-none hover:bg-[var(--env-row-hover)] cursor-pointer"
                    >
                      {em}
                    </button>
                  ))
                : (formatMenu === "color" ? TEXT_COLORS : HIGHLIGHTS).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        editorRef.current?.style(formatMenu === "color" ? "color" : "highlight", c);
                        setFormatMenu("");
                      }}
                      style={{ backgroundColor: c }}
                      className="size-7 rounded-full border border-[var(--env-card-border)] cursor-pointer"
                      title={c}
                      aria-label={c}
                    />
                  ))}
            </div>
          )}

          {showAiWriter && aiStatus?.available && (
            <AiWriterPanel
              status={aiStatus}
              onStatusChange={setAiStatus}
              body={body}
              subject={subject}
              isReply={Boolean(initial?.inReplyTo)}
              onApply={(next) => {
                setBody(next.body);
                if (next.subject !== undefined) setSubject(next.subject);
              }}
              onClose={() => setShowAiWriter(false)}
              note={aiNote}
              onNoteChange={setAiNote}
              undo={aiUndo}
              onUndoChange={setAiUndo}
            />
          )}

          {/* Footer Toolbar */}
          <div
            style={{ borderColor: "var(--env-card-border)" }}
            className="relative px-3 py-2 md:px-4 md:py-2.5 border-t flex items-center justify-between gap-1 md:gap-2 bg-[var(--env-card-bg)]"
          >
            <div className="flex items-center gap-0.5 md:gap-1.5 flex-wrap">
              {/* Split Send + Schedule Send button */}
              <div className="relative inline-flex rounded-md">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => sendNow()}
                  title={t("sendCtrlEnter")}
                  className="h-9 px-3.5 rounded-l-md btn-zinq-primary text-[13px] font-medium flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? t("sending") : t("send")}
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShowScheduleMenu((v) => !v);
                    setShowTemplatesMenu(false);
                  }}
                  title={t("sendOptions")}
                  aria-label={t("sendOptions")}
                  className="h-9 px-2 rounded-r-md btn-zinq-primary border-l border-black/15 transition cursor-pointer"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>

                {showScheduleMenu && (
                  <div
                    style={{
                      backgroundColor: "var(--env-card-bg)",
                      borderColor: "var(--env-card-border)",
                    }}
                    className="absolute left-0 bottom-full mb-2 w-64 rounded-lg border sl-shadow-float p-2 z-50 space-y-1"
                  >
                    {initial?.threadId && onArchiveThread && (
                      <button
                        type="button"
                        onClick={() => {
                          archiveAfterRef.current = true;
                          void handleSubmit(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-md text-[13px] hover:bg-[var(--env-row-hover)] cursor-pointer flex items-center gap-1.5"
                      >
                        <Archive className="h-3.5 w-3.5 text-[var(--env-muted)]" strokeWidth={1.75} />
                        {t("sendAndArchive")}
                      </button>
                    )}
                    <div className="px-2 py-1 text-[12px] font-medium text-[var(--env-muted)] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />{t("scheduleSend")}</div>
                    {showTheirTime && (
                      <div className="px-2 pb-1 text-[11.5px] text-[var(--env-muted)]">{t("timeForRecipient", { time: clockAtOffset(new Date(), theirOffset!), name: firstRecipient })}</div>
                    )}
                    {showTheirTime && theirMorning && (
                      <button
                        type="button"
                        onClick={() => sendNow(theirMorning.toISOString())}
                        className="w-full text-left px-2.5 py-1.5 rounded-md text-[13px] hover:bg-[var(--env-row-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <Globe className="h-3.5 w-3.5 text-[var(--env-muted)]" />{t("theirMorning900Am")}</span>
                        <span className="block text-[11.5px] text-[var(--env-muted)] pl-5">
                          {t("yourTimeWithOffset", { time: `${toShown(theirMorning).toLocaleDateString(undefined, { weekday: "short" })} ${showTime(theirMorning)}`, offset: formatOffset(theirOffset!) })}
                        </span>
                      </button>
                    )}
                    {nextSchedulePresets().map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => sendNow(preset.iso)}
                        className="w-full text-left px-2.5 py-1.5 rounded-md text-[13px] hover:bg-[var(--env-row-hover)] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <div className="pt-1.5 mt-1.5 border-t border-[var(--env-card-border)] space-y-1.5 px-1">
                      <input
                        type="datetime-local"
                        value={customSendAt}
                        onChange={(e) => setCustomSendAt(e.target.value)}
                        className="w-full px-2 py-1 rounded-md border border-[var(--env-card-border)] bg-transparent text-xs"
                      />
                      <button
                        type="button"
                        disabled={!customSendAt}
                        onClick={() => {
                          const dt = fromInputValue(customSendAt);
                          if (!Number.isNaN(dt.getTime())) {
                            sendNow(dt.toISOString());
                          }
                        }}
                        className="w-full py-1.5 rounded-md btn-zinq-primary text-xs font-medium cursor-pointer"
                      >{t("scheduleCustomTime")}</button>
                    </div>
                    {followUpAllowed && (
                      <div className="pt-1.5 mt-1.5 border-t border-[var(--env-card-border)] px-1 space-y-1">
                        <div className="px-1 text-[12px] font-medium text-[var(--env-muted)]">{t("followUpReminder")}</div>
                        <ZinqSelect
                          aria-label={t("remindIfNoReply")}
                          size="xs"
                          align="right"
                          className="w-full"
                          value={String(followUpDays)}
                          onChange={(v) => setFollowUpDays(Number(v))}
                          options={[
                            { value: "0", label: t("noFollowUp") },
                            { value: "2", label: t("nudgeIn2Days") },
                            { value: "3", label: t("nudgeIn3Days") },
                            { value: "5", label: t("nudgeIn5Days") },
                            { value: "7", label: t("nudgeIn7Days") },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {savedAt && (
                <span className="text-[11.5px] text-[var(--env-muted)] tabular-nums" aria-live="polite">
                  {t("draftSavedAt", { time: showTime(savedAt) })}
                </span>
              )}
              {showTheirTime && isNightAt(theirOffset!) && !showScheduleMenu && (
                <button
                  type="button"
                  onClick={() => setShowScheduleMenu(true)}
                  className="h-8 px-2 rounded-md text-[12px] text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] inline-flex items-center gap-1 cursor-pointer"
                  title={t("scheduleItForTheirMorning")}
                >
                  <Globe className="h-3.5 w-3.5" />
                  {t("timeForThem", { time: clockAtOffset(new Date(), theirOffset!) })}</button>
              )}

              <button
                type="button"
                onClick={() => setShowFormatting((v) => !v)}
                className={`h-8 px-2 rounded-md text-[13px] font-medium transition cursor-pointer ${
                  showFormatting
                    ? "bg-[var(--env-row-hover)] text-current"
                    : "text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)]"
                }`}
                title={t("formattingOptions")}
                aria-label={t("formattingOptions")}
                aria-pressed={showFormatting}
              >{t("aa")}</button>

              <button
                type="button"
                onClick={() => setProtectOn((v) => !v)}
                className={`h-8 px-2 rounded-md transition cursor-pointer ${
                  protectOn
                    ? "bg-[var(--env-row-hover)] text-current"
                    : "text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)]"
                }`}
                title={t("protect")}
                aria-label={t("protect")}
                aria-pressed={protectOn}
              >
                <Lock className="h-3.5 w-3.5" />
              </button>

              {aiStatus?.available && (
                <button
                  type="button"
                  onClick={() => setShowAiWriter((v) => !v)}
                  className={`h-8 px-2 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium transition cursor-pointer ${
                    showAiWriter
                      ? "bg-[var(--env-row-hover)] text-current"
                      : "text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)]"
                  }`}
                  title={initial?.inReplyTo ? t("helpMeReply") : t("helpMeWrite")}
                  aria-label={initial?.inReplyTo ? t("helpMeReply") : t("helpMeWrite")}
                  aria-pressed={showAiWriter}
                >
                  <PenLine className="h-4 w-4" />
                  <span className="hidden sm:inline">{t("writeWithAi")}</span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileSelect}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("attachFiles")}
                aria-label={t("attachFiles")}
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={sending}
                onClick={() => handleSubmit(true)}
                className="max-md:hidden h-8 w-8 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                title={t("saveAsDraft")}
                aria-label={t("saveAsDraft")}
              >
                <Save className="h-4 w-4" />
              </button>

              {/* Templates button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowTemplatesMenu((v) => !v);
                    setShowScheduleMenu(false);
                  }}
                  className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-current hover:bg-[var(--env-row-hover)] cursor-pointer"
                  title={t("emailTemplates")}
                  aria-label={t("emailTemplates")}
                >
                  <FileText className="h-4 w-4" />
                </button>
                {showTemplatesMenu && (
                  <div
                    style={{
                      backgroundColor: "var(--env-card-bg)",
                      borderColor: "var(--env-card-border)",
                    }}
                    className="absolute left-0 bottom-full mb-2 w-72 rounded-lg border sl-shadow-float p-2 z-50 space-y-1.5"
                  >
                    {selectedSharedAddress && (
                      <>
                        <div className="px-2 py-1 text-[12px] font-medium text-[var(--env-accent-ink)]">{t("sharedResponsesAddress", { address: selectedSharedAddress.address })}</div>
                        <div className="max-h-32 overflow-y-auto space-y-0.5">
                          {sharedTemplates.length === 0 ? (
                            <p className="px-2 py-1.5 text-xs text-[var(--env-muted)]">{t("noSharedResponsesYet")}</p>
                          ) : (
                            sharedTemplates.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => {
                                  setBody(`${tpl.body}${keptTail()}`);
                                  setShowTemplatesMenu(false);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-md text-[13px] hover:bg-[var(--env-row-hover)] truncate"
                              >
                                {tpl.title}
                              </button>
                            ))
                          )}
                        </div>
                        <div className="border-t border-[var(--env-card-border)] my-1" />
                      </>
                    )}
                    <div className="px-2 py-1 text-[12px] font-medium text-[var(--env-muted)]">{t("insertTemplate")}</div>
                    <div className="max-h-40 overflow-y-auto space-y-0.5">
                      {templates.length === 0 ? (
                        <p className="px-2 py-2 text-xs text-[var(--env-muted)]">{t("noTemplatesSavedYet")}</p>
                      ) : (
                        templates.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => applyTemplate(tpl)}
                            className="w-full text-left px-2.5 py-1.5 rounded-md text-[13px] hover:bg-[var(--env-row-hover)] truncate"
                          >
                            {tpl.name}
                          </button>
                        ))
                      )}
                    </div>
                    <div className="pt-1.5 border-t border-[var(--env-card-border)] flex items-center gap-1.5 px-1">
                      <input
                        type="text"
                        value={newTemplateName}
                        onChange={(e) => setNewTemplateName(e.target.value)}
                        placeholder={t("saveDraftAsTemplate")}
                        className="flex-1 min-w-0 px-2 py-1 rounded-md border border-[var(--env-card-border)] bg-transparent text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingTemplate || !newTemplateName.trim()}
                        onClick={() => void handleSaveAsTemplate()}
                        className="p-1.5 rounded-md btn-zinq-primary"
                        title={t("saveTemplate")}
                        aria-label={t("saveTemplate")}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={discard}
              disabled={sending}
              className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--env-muted)] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 transition cursor-pointer"
              title={t("discard")}
              aria-label={t("discard")}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The designed signature as the recipient will see it. Rendered in a sandbox: no scripts run. */
function SignaturePreview({ html, onRemove, label }: { html: string; onRemove?: () => void; label: string }) {
  const [height, setHeight] = useState(80);
  return (
    <div className="relative mx-4 mb-3 shrink-0 rounded-xl border border-[var(--env-card-border)] bg-white px-3 pt-2">
      <iframe
        title={label}
        sandbox="allow-same-origin"
        srcDoc={`<!doctype html><html><body style="margin:0;padding:0 0 8px;background:#fff">${html}</body></html>`}
        onLoad={(e) => {
          const doc = e.currentTarget.contentDocument;
          if (doc) setHeight(Math.min(400, Math.max(40, doc.documentElement.scrollHeight)));
        }}
        style={{ height }}
        className="block w-full border-0"
      />
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={label}
          title={label}
          className="absolute right-1.5 top-1.5 rounded-full p-1 text-[var(--env-muted)] hover:bg-[var(--env-row-hover)] hover:text-[var(--env-text)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}

const EMOJIS = ["😀", "😊", "😂", "🙂", "😉", "😍", "🤔", "😅", "😢", "😮", "🙏", "👍", "👎", "👏", "🙌", "💪", "👋", "🎉", "❤️", "🔥", "✅", "❌", "⭐", "💡", "📎", "📅", "⏰", "🚀", "☕", "🌟", "🤝", "📧"];
const TEXT_COLORS = ["#111827", "#6B7280", "#B91C1C", "#C2410C", "#B45309", "#15803D", "#1D4ED8", "#7E22CE"];
const HIGHLIGHTS = ["#FEF08A", "#BBF7D0", "#BFDBFE", "#FBCFE8", "#FED7AA", "#E5E7EB"];
