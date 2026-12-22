// Moves hard-coded English text out of a component and into messages/en.json.
//
//   node scripts/i18n/extract.mjs <namespace> <ComponentName> <file.tsx> [--dry|--check]
//
// Inside the named component it replaces visible JSX text, the placeholder /
// title / aria-label / alt attributes, and plain strings shown directly in JSX
// ({open ? "Hide" : "Show"}) with t("key") calls, adds
// `const t = useTranslations("<namespace>")` at the top of the component, and
// writes the English text to messages/en.json. Run `npm run i18n:translate`
// afterwards (CI does it on every push) to fill in the other languages.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const [ns, componentName, file, flag] = process.argv.slice(2);
if (!ns || !componentName || !file) {
  console.error("usage: node scripts/i18n/extract.mjs <namespace> <ComponentName> <file.tsx> [--dry]");
  process.exit(1);
}
const dry = flag === "--dry" || flag === "--check";
const check = flag === "--check";
const root = process.cwd();
const enPath = path.join(root, "messages", "en.json");
const en = fs.existsSync(enPath) ? JSON.parse(fs.readFileSync(enPath, "utf8")) : {};
const bucket = (en[ns] ??= {});
const byText = new Map(Object.entries(bucket).map(([k, v]) => [v, k]));

const src = fs.readFileSync(file, "utf8");
const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const ATTRS = new Set(["placeholder", "title", "aria-label", "alt", "label", "aria-description", "description", "hint", "confirmLabel"]);
const SKIP_TAGS = new Set(["code", "kbd", "pre", "style", "script"]);

function keyFor(text) {
  text = text.replace(/'(?=[{}])|(?<=[{}])'/g, "’");
  if (byText.has(text)) return byText.get(text);
  const words = text
    .replace(/&[a-z]+;/g, " ")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5);
  let base = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("") || "text";
  if (/^[0-9]/.test(base)) base = "n" + base;
  let key = base;
  for (let i = 2; key in bucket; i++) key = base + i;
  bucket[key] = text;
  byText.set(text, key);
  return key;
}

const ENTITIES = { apos: "'", quot: '"', amp: "&", nbsp: " ", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", mdash: "—", ndash: "–", middot: "·", rarr: "→", larr: "←", times: "×", copy: "©" };
function decode(text) {
  return text
    .replace(/&([a-z]+);/g, (m, n) => ENTITIES[n] ?? m)
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

// A value that can sit inside a sentence: name, a.b.c, a?.b, a.b(), a[0].
function simpleValue(expr) {
  if (!expr) return false;
  if (ts.isIdentifier(expr)) return true;
  if (ts.isPropertyAccessExpression(expr)) return simpleValue(expr.expression);
  if (ts.isElementAccessExpression(expr)) return simpleValue(expr.expression);
  if (ts.isCallExpression(expr)) return simpleValue(expr.expression) && expr.arguments.length <= 1 && expr.arguments.every((a) => ts.isIdentifier(a) || ts.isPropertyAccessExpression(a) || ts.isLiteralExpression(a));
  if (ts.isNonNullExpression(expr)) return simpleValue(expr.expression);
  return false;
}
function argName(expr, used) {
  let e = expr;
  while (ts.isCallExpression(e) || ts.isNonNullExpression(e) || ts.isElementAccessExpression(e)) e = e.expression;
  let base = ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : "value";
  base = base.replace(/[^A-Za-z0-9]/g, "") || "value";
  let name = base;
  for (let i = 2; used.has(name); i++) name = base + i;
  used.add(name);
  return name;
}

function worthy(text) {
  if (!/[A-Za-z]{2}/.test(text)) return false; // symbols, numbers, single letters
  if (/^[\w.+-]+@[\w.-]+$/.test(text)) return false; // email address
  if (/^(https?:|\/|#|\.|[a-z]+[-_][a-z-_]+$)/.test(text)) return false; // urls, paths, css-ish ids
  if (/^[A-Z0-9_]+$/.test(text) && text.length <= 5) return false; // IMAP, SMTP, CC
  if (/^[YMD/.-]+$/.test(text)) return false; // date formats
  if (/[<>]/.test(text)) return false;
  return true;
}

function findComponent(node) {
  let found;
  (function walk(n) {
    if (found) return;
    if (ts.isFunctionDeclaration(n) && n.name?.text === componentName) found = n;
    else if (ts.isVariableDeclaration(n) && n.name.getText(sf) === componentName && n.initializer &&
      (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) found = n.initializer;
    else ts.forEachChild(n, walk);
  })(node);
  return found;
}

const comp = findComponent(sf);
if (!comp || !comp.body || !ts.isBlock(comp.body)) {
  console.error(`component ${componentName} not found in ${file}`);
  process.exit(1);
}

const edits = [];
// Use "tr" when the component already has its own variable called t.
// Reuse the component's existing translator; otherwise use "tr" when it
// already has its own variable called t.
const existing = comp.body.getText(sf).match(new RegExp(`const (\\w+) = useTranslations\\(${JSON.stringify(ns).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`))?.[1];
const T = existing || (/\b(?:const|let|var)\s+t\b|\(\s*t\s*[,):]/.test(comp.body.getText(sf)) ? "tr" : "t");
const call = (key) => `${T}(${JSON.stringify(key)})`;

function insideSkipTag(n) {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isJsxElement(p) && SKIP_TAGS.has(p.openingElement.tagName.getText(sf))) return true;
  }
  return false;
}

// A string literal counts when the only things between it and a JSX child
// slot (or a translatable attribute) are ?:, &&, || and parentheses.
function shownInJsx(lit) {
  let n = lit;
  for (let p = lit.parent; p; n = p, p = p.parent) {
    if (ts.isParenthesizedExpression(p)) continue;
    if (ts.isConditionalExpression(p) && (p.whenTrue === n || p.whenFalse === n)) continue;
    if (ts.isBinaryExpression(p) && p.right === n &&
      (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        p.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) continue;
    if (ts.isJsxExpression(p)) {
      const holder = p.parent;
      if (ts.isJsxElement(holder) || ts.isJsxFragment(holder)) return true;
      if (ts.isJsxAttribute(holder)) return ATTRS.has(holder.name.getText(sf));
      return false;
    }
    return false;
  }
  return false;
}

// Text that reaches the person through code instead of JSX: pop-ups and status
// messages (showToast("..."), setError(data.error || "..."), window.confirm)
// and the label / title / text of options, menu items and notifications.
const MESSAGE_CALL = /^(showToast|onToast|onSent|onSaved|onCleaned|confirm|alert|moveRowsTo|patchMessage|runBulkAction|set\w*(Error|Msg|Message|Status|Note|Notice|Banner|Toast))$/;
const MESSAGE_PROPS = new Set(["label", "title", "text", "body", "hint", "description", "detail", "doneText", "todoText"]);

function calleeName(call) {
  const e = call.expression;
  return ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "";
}
// Values inside JSON.stringify go to the server, not to the screen.
function sentToServer(n) {
  for (let p = n.parent; p && p !== comp.body; p = p.parent) {
    if (ts.isCallExpression(p) && p.expression.getText(sf) === "JSON.stringify") return true;
  }
  return false;
}
function shownByCode(lit) {
  let n = lit;
  for (let p = lit.parent; p; n = p, p = p.parent) {
    if (ts.isParenthesizedExpression(p)) continue;
    if (ts.isConditionalExpression(p) && (p.whenTrue === n || p.whenFalse === n)) continue;
    if (ts.isBinaryExpression(p) && p.right === n &&
      (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        p.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) continue;
    // Menu entries written as ["key", "Label", ...] or [Icon, "Label", ...].
    if (ts.isArrayLiteralExpression(p)) {
      const first = p.elements[0];
      return p.elements[1] === n && !sentToServer(p) && (ts.isIdentifier(first) || (ts.isStringLiteral(first) && /^[a-z]/.test(first.text)));
    }
    if (ts.isPropertyAssignment(p)) return MESSAGE_PROPS.has(p.name.getText(sf)) && !sentToServer(p);
    if (ts.isCallExpression(p)) return p.arguments.includes(n) && MESSAGE_CALL.test(calleeName(p));
    return false;
  }
  return false;
}
// Status codes like "saving" are not text: messages start with a capital.
const sentence = (text) => /^[^a-z]*[A-Z]/.test(text) && worthy(text);

const merged = new Set();
const byHand = [];

// Text next to simple values in the same element becomes one sentence:
// "It goes through {company}'s tracker" -> t("key", { company: x.company }).
function mergeRuns(children) {
  let run = [];
  const flush = () => {
    const texts = run.filter((c) => ts.isJsxText(c));
    const values = run.filter((c) => !ts.isJsxText(c));
    if (values.length && texts.some((c) => worthy(decode(c.getFullText(sf)).replace(/\s+/g, " ").trim()))) {
      // trim runs to start and end on text
      while (run.length && !ts.isJsxText(run[0])) run.shift();
      while (run.length && !ts.isJsxText(run[run.length - 1])) run.pop();
      if (run.some((c) => !ts.isJsxText(c))) {
        const used = new Set();
        const args = [];
        let msg = "";
        for (const c of run) {
          if (ts.isJsxText(c)) msg += decode(c.getFullText(sf)).replace(/\s+/g, " ");
          else {
            const name = argName(c.expression, used);
            args.push(`${name}: ${c.expression.getText(sf)}`);
            msg += `{${name}}`;
          }
        }
        const first = run[0].getFullText(sf);
        const last = run[run.length - 1].getFullText(sf);
        const lead = /^\s*\n/.test(first) ? "" : /^\s/.test(first) ? '{" "}' : "";
        const trail = /\n\s*$/.test(last) ? "" : /\s$/.test(last) ? '{" "}' : "";
        const key = keyFor(msg.trim());
        edits.push([run[0].getFullStart(), run[run.length - 1].getEnd(), `${lead}{${T}(${JSON.stringify(key)}, { ${args.join(", ")} })}${trail}`]);
        run.forEach((c) => merged.add(c));
      }
    }
    run = [];
  };
  for (const c of children) {
    if (ts.isJsxText(c) || (ts.isJsxExpression(c) && simpleValue(c.expression))) run.push(c);
    else flush();
  }
  flush();
}

function visit(n) {
  if ((ts.isJsxElement(n) || ts.isJsxFragment(n)) && !insideSkipTag(n)) mergeRuns(n.children);
  if (merged.has(n)) return;
  if (ts.isJsxText(n) && !insideSkipTag(n)) {
    const raw = n.getFullText(sf);
    const text = decode(raw).replace(/\s+/g, " ").trim();
    if (text && worthy(text)) {
      const lead = /^\s*\n/.test(raw) ? "" : /^\s/.test(raw) ? '{" "}' : "";
      const trail = /\n\s*$/.test(raw) ? "" : /\s$/.test(raw) ? '{" "}' : "";
      edits.push([n.getFullStart(), n.getEnd(), `${lead}{${call(keyFor(text))}}${trail}`]);
    }
  } else if (ts.isJsxAttribute(n) && ATTRS.has(n.name.getText(sf)) && n.initializer && ts.isStringLiteral(n.initializer)) {
    const text = decode(n.initializer.text).trim();
    if (worthy(text)) edits.push([n.initializer.getStart(sf), n.initializer.getEnd(), `{${call(keyFor(text))}}`]);
    return;
  } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && shownInJsx(n) && !insideSkipTag(n)) {
    const text = n.text.trim();
    if (worthy(text) && text === n.text) edits.push([n.getStart(sf), n.getEnd(), call(keyFor(text))]);
  } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && shownByCode(n)) {
    if (sentence(n.text)) edits.push([n.getStart(sf), n.getEnd(), call(keyFor(n.text))]);
  } else if (ts.isTemplateExpression(n) && (shownByCode(n) || (shownInJsx(n) && !insideSkipTag(n)))) {
    const words = n.head.text + n.templateSpans.map((s) => s.literal.text).join(" ");
    if (/[A-Za-z]{2}/.test(words)) {
      if (n.templateSpans.every((s) => simpleValue(s.expression))) {
        const used = new Set();
        const args = [];
        let msg = n.head.text;
        for (const s of n.templateSpans) {
          const name = argName(s.expression, used);
          const value = s.expression.getText(sf);
          args.push(name === value ? name : `${name}: ${value}`);
          msg += `{${name}}${s.literal.text}`;
        }
        edits.push([n.getStart(sf), n.getEnd(), `${T}(${JSON.stringify(keyFor(msg))}, { ${args.join(", ")} })`]);
        return;
      }
      byHand.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: ${n.getText(sf)}`);
    }
  }
  ts.forEachChild(n, visit);
}
ts.forEachChild(comp.body, visit);

// Sentences built from conditions or plurals need a proper ICU message.
for (const line of byHand) console.error(`write this one by hand with t(): ${line}`);
if (check && byHand.length && !edits.length) process.exit(1);

if (!edits.length) {
  console.log("nothing to extract");
  process.exit(0);
}

let out = src;
edits.sort((a, b) => b[0] - a[0]);
for (const [s, e, rep] of edits) out = out.slice(0, s) + rep + out.slice(e);

// Hook at the top of the component body, import at the top of the file.
const bodyStart = comp.body.getStart(sf) + 1;
const shift = edits.filter(([s]) => s < bodyStart).reduce((d, [s, e, rep]) => d + rep.length - (e - s), 0);
const at = bodyStart + shift;
if (!existing) out = out.slice(0, at) + `\n  const ${T} = useTranslations(${JSON.stringify(ns)});` + out.slice(at);
if (!/from "next-intl"/.test(out)) {
  const m = out.match(/^(["']use client["'];?\s*\n)/);
  const pos = m ? m[0].length : 0;
  out = out.slice(0, pos) + `import { useTranslations } from "next-intl";\n` + out.slice(pos);
}

if (check) {
  console.error(`${file}: ${edits.length} hard-coded strings in ${componentName}. Run: npm run i18n:extract ${ns} ${componentName} ${file}`);
  process.exit(1);
}
console.log(`${file}: ${edits.length} strings, ${Object.keys(bucket).length} keys in "${ns}"`);
if (!dry) {
  fs.writeFileSync(file, out);
  fs.mkdirSync(path.dirname(enPath), { recursive: true });
  fs.writeFileSync(enPath, JSON.stringify(en, null, 2) + "\n");
}
