import { composeTextToHtml } from "./quote";

/**
 * The visual editor keeps the message as the same text the plain editor uses
 * (**bold**, _italic_, [text](link), "• " lists, "> " quotes, picture tokens),
 * so signatures, quotes, templates, drafts and sending work the same. These
 * helpers turn that text into editable HTML and the edited HTML back.
 */

const TOKEN = /!\[([^\]\n]*)\]\(zinq-img:(\d+)\)/g;

/** Editable HTML for the typed part of a message; pictures show as real images. */
export function textToEditorHtml(
  text: string,
  images: Map<number, { contentType: string; contentBase64: string }>
): string {
  return tokensToImages(composeTextToHtml(text), images);
}

/** Picture tokens in editor HTML shown as the real pictures. */
export function tokensToImages(
  html: string,
  images: Map<number, { contentType: string; contentBase64: string }>
): string {
  return html.replace(TOKEN, (_w, alt: string, n: string) => {
    const img = images.get(Number(n));
    const src = img ? `data:${img.contentType};base64,${img.contentBase64}` : "";
    return `<img data-zinq-img="${n}" alt="${alt.replace(/"/g, "&quot;")}" src="${src}" style="max-width:100%;height:auto" />`;
  });
}

/** The small part of the DOM the converter reads (so it can be tested without a browser). */
export interface EditorNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<EditorNode>;
  getAttribute?: (name: string) => string | null;
}

const BLOCKS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "TABLE", "TBODY", "THEAD", "TR", "HR", "PRE"]);

/** Turns what the visual editor holds back into the message text. */
export function editorDomToText(root: EditorNode): string {
  const lines: string[] = [""];
  const push = (s: string) => {
    lines[lines.length - 1] += s;
  };
  const newline = () => lines.push("");
  const ensureLineStart = () => {
    if (lines[lines.length - 1] !== "") newline();
  };

  const inline = (node: EditorNode): string => {
    // Text of an inline element, with its own formatting marks.
    let out = "";
    for (const child of Array.from(node.childNodes)) out += render(child, true);
    return out;
  };

  function render(node: EditorNode, asInline: boolean): string {
    if (node.nodeType === 3) return (node.textContent || "").replace(/\u00a0/g, " ");
    if (node.nodeType !== 1) return "";
    const name = node.nodeName.toUpperCase();
    if (name === "BR") return "\n";
    if (name === "TD" || name === "TH") return `${inline(node)}\t`;
    if (name === "IMG") {
      const n = node.getAttribute?.("data-zinq-img");
      const alt = node.getAttribute?.("alt") || "picture";
      return n ? `![${alt}](zinq-img:${n})` : "";
    }
    if (name === "B" || name === "STRONG") {
      const inner = inline(node);
      return inner.trim() ? `**${inner}**` : inner;
    }
    if (name === "SPAN" && /font-weight\s*:\s*(bold|[6-9]00)/i.test(node.getAttribute?.("style") || "")) {
      const inner = inline(node);
      return inner.trim() ? `**${inner}**` : inner;
    }
    if (name === "I" || name === "EM") {
      const inner = inline(node);
      return inner.trim() ? `_${inner}_` : inner;
    }
    if (name === "A") {
      const href = node.getAttribute?.("href") || "";
      const label = inline(node);
      if (!/^https?:\/\//i.test(href)) return label;
      return label === href || !label.trim() ? href : `[${label}](${href})`;
    }
    if (asInline && !BLOCKS.has(name)) return inline(node);
    return "\u0000BLOCK\u0000";
  }

  function walk(node: EditorNode, prefix: string): void {
    for (const child of Array.from(node.childNodes)) {
      const name = child.nodeType === 1 ? child.nodeName.toUpperCase() : "";
      if (name === "UL" || name === "OL" || name === "TABLE" || name === "TBODY" || name === "THEAD") {
        walk(child, prefix);
        continue;
      }
      if (name === "HR") {
        ensureLineStart();
        push(`${prefix}———`);
        newline();
        continue;
      }
      if (name === "LI") {
        ensureLineStart();
        const parent = node.nodeType === 1 ? node.nodeName.toUpperCase() : "";
        const items = Array.from(node.childNodes).filter((c) => c.nodeType === 1 && c.nodeName.toUpperCase() === "LI");
        push(parent === "OL" ? `${prefix}${items.indexOf(child) + 1}. ` : `${prefix}• `);
        walkInline(child, prefix);
        newline();
        continue;
      }
      if (name === "BLOCKQUOTE") {
        ensureLineStart();
        walk(child, `${prefix}> `);
        ensureLineStart();
        continue;
      }
      if (BLOCKS.has(name)) {
        ensureLineStart();
        if (prefix) push(prefix);
        walkInline(child, prefix);
        if (name === "TR") lines[lines.length - 1] = lines[lines.length - 1].replace(/\t+$/, "").replace(/\t/g, " | ");
        newline();
        continue;
      }
      if (lines[lines.length - 1] === "" && prefix) push(prefix);
      walkInline(wrap(child), prefix);
    }
  }

  function walkInline(node: EditorNode, prefix: string): void {
    for (const child of Array.from(node.childNodes)) {
      const name = child.nodeType === 1 ? child.nodeName.toUpperCase() : "";
      if (BLOCKS.has(name)) {
        walk(wrap(child), prefix);
        continue;
      }
      const s = render(child, true);
      const parts = s.split("\n");
      parts.forEach((p, i) => {
        if (i > 0) {
          newline();
          if (prefix) push(prefix);
        }
        push(p);
      });
    }
  }

  function wrap(child: EditorNode): EditorNode {
    return { nodeType: 1, nodeName: "SPAN", textContent: null, childNodes: [child] };
  }

  walk(root, "");
  // A trailing empty line from the last block is not part of the text.
  while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}
