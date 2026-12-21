/**
 * Formatted text from the visual editor (and text pasted from Word, Google
 * Docs or web pages) is cleaned here before it is kept or sent: only simple
 * tags and a short list of styles stay, so mail apps show it the same and
 * nothing that runs code or loads outside files can come along. Browser only
 * (it uses the page's DOM); pass `doc` in tests.
 */

/** Marks where the person's own formatted text sits in a draft's HTML, so a reopened draft keeps it. */
export const OWN_START = "<!--zinq-own-->";
export const OWN_END = "<!--/zinq-own-->";

const KEEP = new Set([
  "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "A", "UL", "OL", "LI", "BLOCKQUOTE",
  "P", "DIV", "BR", "SPAN", "H1", "H2", "H3", "HR", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH",
  "SUB", "SUP", "CODE", "PRE",
]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "META", "LINK", "TITLE", "HEAD", "svg", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "TEMPLATE", "NOSCRIPT", "XML"]);

const STYLE_PROPS = new Set([
  "color", "background-color", "font-family", "font-size", "font-weight", "font-style",
  "text-decoration", "text-decoration-line", "text-align", "margin-left", "padding-left",
  "padding", "border", "border-collapse", "width", "vertical-align", "list-style-type",
]);

/** Sizes of the old <font size="1-7"> tag. */
const FONT_SIZES = ["", "10px", "13px", "16px", "18px", "24px", "32px", "48px"];

function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const part of style.split(";")) {
    const i = part.indexOf(":");
    if (i === -1) continue;
    const prop = part.slice(0, i).trim().toLowerCase();
    const value = part.slice(i + 1).trim();
    if (!STYLE_PROPS.has(prop) || !value || value.length > 120) continue;
    if (/url\s*\(|expression|javascript:|[<>]|\\/i.test(value)) continue;
    // Word's default black text and white highlight only fight dark mode in mail apps.
    if (prop === "background-color" && /^(white|#fff(fff)?|rgb\(255,\s*255,\s*255\)|transparent)$/i.test(value)) continue;
    out.push(`${prop}:${value}`);
  }
  return out.join(";");
}

function safeHref(href: string): string {
  const h = href.trim();
  return /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(h) ? h : "";
}

/**
 * Clean HTML of the formatted text. Pictures the editor placed (data-zinq-img)
 * become picture tokens; other pictures are left out.
 */
export function sanitizeRichHtml(html: string, doc: Document = document): string {
  const box = doc.createElement("div");
  box.innerHTML = html;
  const out = doc.createElement("div");
  copyChildren(box, out, doc);
  return out.innerHTML.replace(/(<br>\s*)+$/i, "");
}

function copyChildren(from: Node, to: Node, doc: Document): void {
  for (const child of Array.from(from.childNodes)) {
    if (child.nodeType === 3) {
      to.appendChild(doc.createTextNode(child.textContent || ""));
      continue;
    }
    if (child.nodeType !== 1) continue; // comments, Word's conditional blocks
    const el = child as Element;
    const name = el.nodeName.toUpperCase();
    if (DROP.has(name) || DROP.has(el.nodeName)) continue;
    if (name === "IMG") {
      const n = el.getAttribute("data-zinq-img");
      if (n && /^\d+$/.test(n)) {
        const alt = (el.getAttribute("alt") || "picture").replace(/[\]\n]/g, " ");
        to.appendChild(doc.createTextNode(`![${alt}](zinq-img:${n})`));
      }
      continue;
    }
    if (name === "FONT") {
      const span = doc.createElement("span");
      const styles: string[] = [];
      const color = el.getAttribute("color");
      const face = el.getAttribute("face");
      const size = Number(el.getAttribute("size"));
      if (color) styles.push(`color:${color}`);
      if (face) styles.push(`font-family:${face}`);
      if (size >= 1 && size <= 7) styles.push(`font-size:${FONT_SIZES[size]}`);
      const css = cleanStyle([styles.join(";"), el.getAttribute("style") || ""].join(";"));
      if (css) span.setAttribute("style", css);
      copyChildren(el, span, doc);
      to.appendChild(span);
      continue;
    }
    if (!KEEP.has(name)) {
      // Unknown wrappers (Word's o:p, Google's ids, sections): keep what is inside.
      copyChildren(el, to, doc);
      continue;
    }
    const copy = doc.createElement(name.toLowerCase());
    const css = cleanStyle(el.getAttribute("style") || "");
    if (css) copy.setAttribute("style", css);
    if (name === "A") {
      const href = safeHref(el.getAttribute("href") || "");
      if (!href) {
        copyChildren(el, to, doc);
        continue;
      }
      copy.setAttribute("href", href);
      copy.setAttribute("target", "_blank");
      copy.setAttribute("rel", "noopener noreferrer");
    }
    if (name === "TD" || name === "TH") {
      for (const attr of ["colspan", "rowspan"]) {
        const v = el.getAttribute(attr);
        if (v && /^\d{1,2}$/.test(v)) copy.setAttribute(attr, v);
      }
    }
    if (name === "TABLE") {
      copy.setAttribute("cellpadding", "6");
      copy.setAttribute("style", css.includes("border-collapse") ? css : cleanStyle(`border-collapse:collapse;${css}`));
    }
    copyChildren(el, copy, doc);
    to.appendChild(copy);
  }
}

/** The person's own formatted text inside a saved draft's HTML, or "" when it has none or holds pictures. */
export function extractOwnHtml(html: string | null | undefined): string {
  if (!html) return "";
  const a = html.indexOf(OWN_START);
  const b = html.indexOf(OWN_END);
  if (a === -1 || b < a) return "";
  const own = html.slice(a + OWN_START.length, b);
  return /<img\b/i.test(own) ? "" : own;
}
