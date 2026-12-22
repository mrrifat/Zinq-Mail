"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { editorDomToText, textToEditorHtml, tokensToImages, type EditorNode } from "@/lib/mail/visual-compose";
import { sanitizeRichHtml } from "@/lib/mail/rich-html";

export type FormatKind =
  | "bold" | "italic" | "underline" | "strike" | "list" | "numbered" | "quote" | "link"
  | "indent" | "outdent" | "alignLeft" | "alignCenter" | "alignRight" | "clear" | "undo" | "redo"
  | "line" | "table";

export interface VisualEditorHandle {
  /** A formatting command on the selection. */
  format(kind: FormatKind): void;
  /** Font, text size, text colour or highlight on the selection. */
  style(kind: "font" | "size" | "color" | "highlight", value: string): void;
  /** Puts a link with its own words where the cursor is. */
  insertLink(label: string, url: string): void;
  /** Types text (an emoji) where the cursor is. */
  insertText(text: string): void;
  /** Puts a picture where the cursor is. */
  insertImage(n: number, alt: string, src: string): void;
  focus(): void;
}

/**
 * See-as-you-type editor for the part of the email you write. It reads and
 * writes the same text the plain editor uses, so everything else (signatures,
 * quotes, drafts, sending) works unchanged.
 */
export const VisualEditor = forwardRef<
  VisualEditorHandle,
  {
    value: string;
    onChange: (text: string) => void;
    /** The same content as clean HTML, with its formatting. */
    onRichChange?: (text: string, html: string) => void;
    /** Text for a quick snippet (;word), or null when there is none. */
    expandSnippet?: (word: string) => string | null;
    /** Formatted text to start with (a reopened draft). */
    initialHtml?: string;
    images: Map<number, { contentType: string; contentBase64: string }>;
    placeholder: string;
    linkPrompt: string;
    onPasteFiles: (files: File[]) => void;
    onSubmitShortcut: () => void;
  }
>(function VisualEditor(
  { value, onChange, onRichChange, initialHtml, expandSnippet, images, placeholder, linkPrompt, onPasteFiles, onSubmitShortcut },
  ref
) {
  const elRef = useRef<HTMLDivElement>(null);
  const lastText = useRef<string | null>(null);
  // Menus and colour pickers take focus away; the selection is put back before a command.
  const savedRange = useRef<Range | null>(null);
  const usedInitialHtml = useRef(false);

  useEffect(() => {
    const onSelection = () => {
      const sel = document.getSelection();
      const el = elRef.current;
      if (!sel || sel.rangeCount === 0 || !el) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.commonAncestorContainer)) savedRange.current = range.cloneRange();
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  // Redraw only when the text changed from outside (template, signature, AI),
  // never while typing, so the cursor stays put.
  useEffect(() => {
    const el = elRef.current;
    if (!el || value === lastText.current) return;
    if (initialHtml && !usedInitialHtml.current) {
      usedInitialHtml.current = true;
      el.innerHTML = tokensToImages(sanitizeRichHtml(initialHtml), images);
      lastText.current = value;
      onRichChange?.(value, sanitizeRichHtml(el.innerHTML));
      return;
    }
    el.innerHTML = textToEditorHtml(value, images);
    lastText.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, images]);

  const emit = () => {
    const el = elRef.current;
    if (!el) return;
    const text = editorDomToText(el as unknown as EditorNode);
    lastText.current = text;
    onChange(text);
    onRichChange?.(text, sanitizeRichHtml(el.innerHTML));
  };

  const restore = () => {
    const el = elRef.current;
    if (!el) return;
    el.focus();
    const range = savedRange.current;
    const sel = document.getSelection();
    if (range && sel && el.contains(range.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const COMMANDS: Partial<Record<FormatKind, [string, string?]>> = {
    bold: ["bold"],
    italic: ["italic"],
    underline: ["underline"],
    strike: ["strikeThrough"],
    list: ["insertUnorderedList"],
    numbered: ["insertOrderedList"],
    quote: ["formatBlock", "blockquote"],
    indent: ["indent"],
    outdent: ["outdent"],
    alignLeft: ["justifyLeft"],
    alignCenter: ["justifyCenter"],
    alignRight: ["justifyRight"],
    undo: ["undo"],
    redo: ["redo"],
    line: ["insertHorizontalRule"],
  };

  useImperativeHandle(ref, () => ({
    format(kind) {
      restore();
      // Bold, italic, underline and strikethrough as tags, so mail apps that show only text still get *bold* and _italic_.
      const asTag = kind === "bold" || kind === "italic" || kind === "underline" || kind === "strike";
      document.execCommand("styleWithCSS", false, asTag ? "false" : "true");
      const cmd = COMMANDS[kind];
      if (cmd) document.execCommand(cmd[0], false, cmd[1]);
      else if (kind === "clear") {
        document.execCommand("removeFormat");
        document.execCommand("unlink");
        document.execCommand("formatBlock", false, "div");
      } else if (kind === "table") {
        const cell = '<td style="border:1px solid #D1D5DB;padding:6px;width:50%">&nbsp;</td>';
        const row = `<tr>${cell}${cell}</tr>`;
        document.execCommand(
          "insertHTML",
          false,
          `<table style="border-collapse:collapse;width:100%"><tbody>${row}${row}</tbody></table><div><br></div>`
        );
      } else if (kind === "link") {
        const url = window.prompt(linkPrompt, "https://");
        if (url && /^(https?:\/\/|mailto:)\S+$/i.test(url)) document.execCommand("createLink", false, url);
      }
      emit();
    },
    style(kind, value) {
      restore();
      document.execCommand("styleWithCSS", false, "true");
      if (kind === "font") document.execCommand("fontName", false, value);
      else if (kind === "size") document.execCommand("fontSize", false, value);
      else if (kind === "color") document.execCommand("foreColor", false, value);
      else document.execCommand("hiliteColor", false, value);
      emit();
    },
    insertLink(label, url) {
      restore();
      if (!/^https?:\/\/\S+$/i.test(url)) return;
      const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      document.execCommand("insertHTML", false, `<a href="${esc(url)}">${esc(label)}</a>&nbsp;`);
      emit();
    },
    insertText(text) {
      restore();
      document.execCommand("insertText", false, text);
      emit();
    },
    insertImage(n, alt, src) {
      elRef.current?.focus();
      const safeAlt = alt.replace(/[<>"&]/g, " ");
      document.execCommand(
        "insertHTML",
        false,
        `<img data-zinq-img="${n}" alt="${safeAlt}" src="${src}" style="max-width:100%;height:auto" /><br>`
      );
      emit();
    },
    focus() {
      elRef.current?.focus();
    },
  }));

  return (
    <div
      ref={elRef}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      spellCheck
      autoCapitalize="sentences"
      autoCorrect="on"
      aria-multiline="true"
      aria-label={placeholder}
      data-placeholder={placeholder}
      onInput={emit}
      onBlur={emit}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files || []);
        e.preventDefault();
        if (files.length) {
          onPasteFiles(files);
          return;
        }
        // Formatting from Word, Google Docs or a web page comes along, cleaned.
        const html = e.clipboardData.getData("text/html");
        if (html) document.execCommand("insertHTML", false, sanitizeRichHtml(html));
        else document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        emit();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          onSubmitShortcut();
          return;
        }
        if ((e.key === " " || e.key === "Enter") && expandSnippet) {
          const sel = document.getSelection();
          const node = sel?.anchorNode;
          if (!sel || !sel.isCollapsed || !node || node.nodeType !== 3) return;
          const before = (node.textContent || "").slice(0, sel.anchorOffset);
          const m = /(^|\s);([\w-]{1,30})$/.exec(before.replace(/\u00a0/g, " "));
          const text = m ? expandSnippet(m[2]) : null;
          if (!m || text === null) return;
          if (e.key === " ") e.preventDefault();
          const range = document.createRange();
          range.setStart(node, sel.anchorOffset - m[2].length - 1);
          range.setEnd(node, sel.anchorOffset);
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand("insertText", false, e.key === " " ? `${text} ` : text);
          emit();
        }
      }}
      className="zinq-visual-editor min-h-[8rem] w-full p-4 text-sm text-[var(--env-text)] leading-relaxed focus:outline-none overflow-y-auto [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--env-card-border)] [&_blockquote]:pl-3 [&_blockquote]:text-[var(--env-muted)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_hr]:my-2 [&_hr]:border-[var(--env-card-border)] [&_td]:border [&_td]:border-[var(--env-card-border)] [&_td]:p-1.5 [&_table]:w-full [&_table]:border-collapse [&_a]:underline [&_a]:text-[var(--env-accent-ink)]"
    />
  );
});
