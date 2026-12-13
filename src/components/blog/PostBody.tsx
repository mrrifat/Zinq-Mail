import Link from "next/link";
import React from "react";
import type { BlogBlock } from "@/lib/blog";

/** Renders [text](href) links and **bold** inside a line of post text. */
export function InlineText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) {
      const href = m[2];
      const cls = "font-medium text-copper-700 underline decoration-copper-200 underline-offset-2 hover:decoration-copper-700";
      parts.push(
        href.startsWith("/") ? (
          <Link key={i++} href={href} className={cls}>{m[1]}</Link>
        ) : (
          <a key={i++} href={href} className={cls} rel="noopener">{m[1]}</a>
        ),
      );
    } else {
      parts.push(<strong key={i++} className="font-semibold text-[#11151B]">{m[3]}</strong>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function PostBody({ blocks }: { blocks: BlogBlock[] }) {
  return (
    <div className="space-y-5 text-[17px] leading-relaxed text-[#3A424D]">
      {blocks.map((b, idx) => {
        switch (b.type) {
          case "p":
            return <p key={idx}><InlineText text={b.text} /></p>;
          case "h2":
            return (
              <h2 key={idx} id={b.id} className="scroll-mt-24 pt-6 font-display text-2xl font-semibold tracking-tight text-[#11151B]">
                {b.text}
              </h2>
            );
          case "h3":
            return <h3 key={idx} className="pt-2 text-lg font-semibold text-[#11151B]">{b.text}</h3>;
          case "ul":
          case "ol": {
            const Tag = b.type;
            return (
              <Tag key={idx} className={`space-y-2 pl-6 ${b.type === "ul" ? "list-disc" : "list-decimal"} marker:text-copper-500`}>
                {b.items.map((it) => <li key={it}><InlineText text={it} /></li>)}
              </Tag>
            );
          }
          case "callout":
            return (
              <div key={idx} className="rounded-2xl border border-copper-100 bg-copper-50/60 p-5 text-[15px]">
                {b.title && <p className="mb-1 font-semibold text-[#11151B]">{b.title}</p>}
                <p><InlineText text={b.text} /></p>
              </div>
            );
          case "quote":
            return (
              <pre key={idx} className="overflow-x-auto rounded-2xl bg-[#11151B] px-4 py-3 font-mono text-sm text-[#F7F8F4]">
                {b.text}
              </pre>
            );
          case "table":
            return (
              <div key={idx} className="overflow-x-auto rounded-3xl border border-[#E3E6DE] bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7F8F4] text-xs uppercase text-[#5A6370]">
                    <tr>{b.headers.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E6DE]">
                    {b.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci} className={`px-4 py-3 ${ci === 0 ? "font-medium text-[#11151B]" : ""}`}>
                            <InlineText text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
