// THE SLOP CHECK (ui-revamp/STYLE_GUIDE.md). Reads the words the player sees, in the panels (TypeScript) and in the
// engine (Rust), and fails on dashes, emoji and glyphs, banned phrases, and acronyms the glossary doesn't define.
// Comments, tests and generated files are not read.
//
//   node tools/ui-slop.mjs            fail on anything not in tools/ui-slop-known.json
//   node tools/ui-slop.mjs --list     print every finding (add a path part to filter)
//   node tools/ui-slop.mjs --record   rewrite the known list; it may only get shorter (--grow to override)
//
// A line that must break a rule (a name the engine matches on, say) carries `slop-ok: <why>` in a comment.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KNOWN = path.join(app, "tools/ui-slop-known.json");
const args = process.argv.slice(2);

const walk = (dir, ext) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  if (d.isDirectory()) return /^(gen|tests?|target|node_modules)$/.test(d.name) ? [] : walk(p, ext);
  return ext.test(d.name) && !/\.d\.ts$|\.test\.|(^|_)tests?\.rs$/.test(d.name) ? [p] : [];
});

// Words with a real-estate meaning are left out on purpose: "robust" never has one, "leverage" does.
const BANNED = /\b(robust|seamless(ly)?|delve|testament to|tapestry|game.?changer|elevate your|unlock(s|ing)? (the|your)|dive in|at a glance|worth noting|keep in mind|simply put|in other words|think of (it|this) as|rule of thumb|not just|isn't just|the real question|here's the thing|welcome to|don't worry|good luck|congratulations|you got this|flats|sticker price|personally liable|fit-?out|retrade the|war chest|cheque|licence|storeys?|favour|colour|neighbour(s|hood|ing)?|stabilis(ed|e|ing|ation)|amortis\w+|capitalis\w+)\b/i;
const GLYPH = /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff\u{1f000}-\u{1faff}]/u;
const GLYPH_OK = /[\u2715\u2716\u00d7]/gu; // a close button's cross
const ACRONYM = /\b[A-Z][A-Z&]{1,4}s?\b/g;
// Everyday, or a code the player is never asked to read as a term.
const PLAIN = new Set("US USA NY NYC LLC LP LLP INC CO OK AM PM TV HD CEO CFO COO ID PC FPS CPU GPU VSYNC MB GB II III IV VI VII VIII IX XI XII ESC NE NW SE SW ST AV JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC HVAC GDP CPI AI R&D B&W UI KB PNG JSON HTML IT TB AA AAA BBB BB CCC CC MSAA FSR SSAO HQ FAIL SNAP EITC JS".split(" "));

const glossary = fs.readFileSync(path.join(app, "src/ui/Glossary.tsx"), "utf8");
const defined = (a) => PLAIN.has(a) || PLAIN.has(a.replace(/s$/, "")) || new RegExp(`\\b${a.replace(/s$/, "").replace("&", "&")}\\b`).test(glossary);

/** What is wrong with one piece of text, as short codes. `prose` is false for a lone token that may be a key. */
function faults(t, prose) {
  const out = [];
  if (/[\u2013\u2014]/.test(t)) out.push(["dash", t]);
  if (GLYPH.test(t.replace(GLYPH_OK, ""))) out.push(["glyph", t]);
  if (prose) {
    const b = BANNED.exec(t);
    if (b) out.push([`phrase "${b[0].toLowerCase()}"`, t]);
    for (const a of new Set(t.match(ACRONYM) ?? [])) if (!defined(a)) out.push([`acronym ${a}`, t]);
  }
  return out;
}

const found = [];
const add = (file, line, src, list) => {
  if (/slop-ok/.test(src[line - 1] ?? "")) return;
  for (const [code, t] of list) found.push({ file: path.relative(app, file), line, code, text: t.replace(/\s+/g, " ").trim().slice(0, 90) });
};

// THE PANELS
const SKIP_CALLS = /^(console\.\w+|require|querySelector(All)?|.*\.(querySelector(All)?|test|match|replace|includes|startsWith|endsWith|split|join|indexOf|getItem|setItem))$/;
const SKIP_ATTR = /^(className|style|d|viewBox|key|id|href|src|type|name|role|htmlFor|points|transform|fill|stroke)$/;
for (const f of ["src/ui", "src/shared", "src/state", "src/godot"].flatMap((d) => walk(path.join(app, d), /\.tsx?$/))) {
  const text = fs.readFileSync(f, "utf8"), src = text.split("\n");
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (n) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const visit = (n) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && SKIP_CALLS.test(n.expression.getText())) { if (ts.isPropertyAccessExpression(n.expression)) visit(n.expression.expression); return; }
    if (ts.isNewExpression(n) && /Error$/.test(n.expression.getText())) return;
    if (ts.isJsxAttribute(n) && SKIP_ATTR.test(n.name.getText())) return;
    if (ts.isJsxText(n)) { if (n.text.trim()) add(f, at(n), src, faults(n.text, true)); }
    else if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))
      add(f, at(n), src, faults(n.text, /[a-z]/.test(n.text) && /\s/.test(n.text)));
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

// THE ENGINE. Strings only; comments are cut, and everything from a file's test module on.
for (const f of walk(path.join(app, "engine-rs/src"), /\.rs$/)) {
  const text = fs.readFileSync(f, "utf8").split(/\n#\[cfg\(test\)\]\s*\n(?:pub )?mod /)[0], src = text.split("\n");
  const re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])'|r(#*)"[\s\S]*?"\1|"((?:\\[\s\S]|[^"\\])*)"/g;
  let m, line = 1, pos = 0;
  while ((m = re.exec(text))) {
    if (m[2] === undefined) continue;
    while (pos < m.index) if (text[pos++] === "\n") line++;
    if (/\b(panic|assert\w*|expect|unreachable|eprintln|debug_assert\w*)!?\($|\bexpect\($/.test(text.slice(Math.max(0, m.index - 24), m.index).trimEnd())) continue;
    const t = m[2].replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\{[^{}]*\}/g, "0");
    add(f, line, src, faults(t, /[a-z]/.test(t) && /\s/.test(t)));
  }
}

const count = {};
for (const x of found) { const k = `${x.file} ${x.code}`; count[k] = (count[k] ?? 0) + 1; }
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const known = fs.existsSync(KNOWN) ? JSON.parse(fs.readFileSync(KNOWN, "utf8")) : {};

if (args.includes("--list")) {
  const part = args.find((a) => !a.startsWith("--")) ?? "";
  for (const x of found) if (x.file.includes(part)) console.log(`${x.file}:${x.line}  ${x.code}  ${x.text}`);
  console.log(`${found.length} in all`);
  process.exit(0);
}
const worse = Object.keys(count).filter((k) => count[k] > (known[k] ?? 0));
if (args.includes("--record")) {
  if (worse.length && fs.existsSync(KNOWN) && !args.includes("--grow")) { console.error(`Not recorded, these are new:\n${worse.join("\n")}`); process.exit(1); }
  fs.writeFileSync(KNOWN, JSON.stringify(Object.fromEntries(Object.entries(count).sort()), null, 1) + "\n");
  console.log(`recorded ${total(count)}`);
  process.exit(0);
}
if (worse.length) {
  console.error("New wording that breaks ui-revamp/STYLE_GUIDE.md:");
  for (const k of worse) for (const x of found.filter((x) => `${x.file} ${x.code}` === k)) console.error(`  ${x.file}:${x.line}  ${x.code}  ${x.text}`);
  console.error("Fix the words. An acronym needs an entry in src/ui/Glossary.tsx. `slop-ok: <why>` on the line if it must stay.");
  process.exit(1);
}
console.log(`ui-slop: ok, ${total(count)} known left${total(count) < total(known) ? `, down from ${total(known)}: run --record` : ""}`);
