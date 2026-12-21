"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { editorDomToText, textToEditorHtml, type EditorNode } from "@/lib/mail/visual-compose";

export interface VisualEditorHandle {
  /** Bold, italic, list, quote or link on the selection. */
  format(kind: "bold" | "italic" | "list" | "quote" | "link"): void;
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
    images: Map<number, { contentType: string; contentBase64: string }>;
    placeholder: string;
    linkPrompt: string;
    onPasteFiles: (files: File[]) => void;
    onSubmitShortcut: () => void;
  }
>(function VisualEditor({ value, onChange, images, placeholder, linkPrompt, onPasteFiles, onSubmitShortcut }, ref) {
  const elRef = useRef<HTMLDivElement>(null);
  const lastText = useRef<string | null>(null);

  // Redraw only when the text changed from outside (template, signature, AI),
  // never while typing, so the cursor stays put.
  useEffect(() => {
    const el = elRef.current;
    if (!el || value === lastText.current) return;
    el.innerHTML = textToEditorHtml(value, images);
    lastText.current = value;
  }, [value, images]);

  const emit = () => {
    const el = elRef.current;
    if (!el) return;
    const text = editorDomToText(el as unknown as EditorNode);
    lastText.current = text;
    onChange(text);
  };

  useImperativeHandle(ref, () => ({
    format(kind) {
      elRef.current?.focus();
      if (kind === "bold") document.execCommand("bold");
      else if (kind === "italic") document.execCommand("italic");
      else if (kind === "list") document.execCommand("insertUnorderedList");
      else if (kind === "quote") document.execCommand("formatBlock", false, "blockquote");
      else if (kind === "link") {
        const url = window.prompt(linkPrompt, "https://");
        if (url && /^https?:\/\/\S+$/i.test(url)) document.execCommand("createLink", false, url);
      }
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
        // Paste as plain text so outside styling doesn't come along.
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        emit();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          onSubmitShortcut();
        }
      }}
      className="zinq-visual-editor min-h-[8rem] w-full p-4 text-sm text-[var(--env-text)] leading-relaxed focus:outline-none overflow-y-auto [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--env-card-border)] [&_blockquote]:pl-3 [&_blockquote]:text-[var(--env-muted)] [&_ul]:list-disc [&_ul]:pl-5 [&_a]:underline [&_a]:text-[var(--env-accent-ink)]"
    />
  );
});
