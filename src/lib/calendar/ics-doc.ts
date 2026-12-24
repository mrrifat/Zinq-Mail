/** Reads and writes calendar files (.ics) without losing the parts we don't use ourselves. */

export interface IcsProp {
  name: string;
  /** Parameters as written, like ";TZID=Europe/Paris" ("" when there are none). */
  params: string;
  value: string;
}

export interface IcsBlock {
  name: string;
  props: IcsProp[];
  blocks: IcsBlock[];
}

export function parseIcs(text: string): IcsBlock | null {
  const root: IcsBlock = { name: "", props: [], blocks: [] };
  const stack = [root];
  for (const line of text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    if (!line.trim()) continue;
    // The value starts at the first colon outside quotes: CN="Smith: Sales" is a parameter.
    let quoted = false;
    let colon = -1;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ":" && !quoted) {
        colon = i;
        break;
      }
    }
    if (colon < 0) colon = line.indexOf(":");
    if (colon <= 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const semi = head.indexOf(";");
    const name = (semi < 0 ? head : head.slice(0, semi)).trim().toUpperCase();
    const top = stack[stack.length - 1];
    if (name === "BEGIN") {
      const block: IcsBlock = { name: value.trim().toUpperCase(), props: [], blocks: [] };
      top.blocks.push(block);
      stack.push(block);
    } else if (name === "END") {
      if (stack.length > 1) stack.pop();
    } else if (stack.length > 1) {
      top.props.push({ name, params: semi < 0 ? "" : head.slice(semi), value });
    }
  }
  const cal = root.blocks.find((b) => b.name === "VCALENDAR");
  if (cal) return cal;
  // A bare event without the calendar around it.
  return root.blocks.some((b) => b.name === "VEVENT") ? { name: "VCALENDAR", props: [], blocks: root.blocks } : null;
}

/** Lines longer than 75 bytes are folded, never in the middle of a letter. */
function fold(line: string): string {
  if (line.length <= 75 && /^[\x20-\x7e]*$/.test(line)) return line;
  const enc = new TextEncoder();
  let out = "";
  let bytes = 0;
  for (const ch of line) {
    const size = enc.encode(ch).length;
    if (bytes + size > 74) {
      out += "\r\n ";
      bytes = 1;
    }
    out += ch;
    bytes += size;
  }
  return out;
}

export function writeIcs(block: IcsBlock): string {
  const lines: string[] = [];
  const walk = (b: IcsBlock) => {
    lines.push(`BEGIN:${b.name}`);
    for (const p of b.props) lines.push(fold(`${p.name}${p.params}:${p.value}`));
    b.blocks.forEach(walk);
    lines.push(`END:${b.name}`);
  };
  walk(block);
  return lines.join("\r\n") + "\r\n";
}

export const copyBlock = (b: IcsBlock): IcsBlock => ({
  name: b.name,
  props: b.props.map((p) => ({ ...p })),
  blocks: b.blocks.map(copyBlock),
});

export const getProp = (b: IcsBlock, name: string) => b.props.find((p) => p.name === name);

/** Replaces every line of that name with one line, or removes them when value is null. */
export function setProp(b: IcsBlock, name: string, value: string | null, params = "") {
  const at = b.props.findIndex((p) => p.name === name);
  b.props = b.props.filter((p) => p.name !== name);
  if (value !== null) b.props.splice(at < 0 ? b.props.length : at, 0, { name, params, value });
}

export function getParam(p: IcsProp | undefined, key: string): string {
  if (!p) return "";
  const m = new RegExp(`;${key}=("[^"]*"|[^;]*)`, "i").exec(p.params);
  return m ? m[1].replace(/^"|"$/g, "").trim() : "";
}

export const escapeText = (v: string) =>
  v.replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");

export const unescapeText = (v: string) => v.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));

/** A name that is safe inside a quoted parameter. */
export const quoteParam = (v: string) => `"${v.replace(/["\r\n\x00-\x1f]/g, " ").trim()}"`;
