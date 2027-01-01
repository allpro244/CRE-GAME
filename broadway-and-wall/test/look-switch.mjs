// SETTINGS, LOOK: "BEFORE" IS THE GAME AS IT WAS. The new look (ui/look.ts) is one sheet, ui/system/late.css, and one mark
// on <html>. So nothing in the sheet may reach a page without the mark, no other sheet may ask for the mark, and "before"
// must take it off.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const MARK = ':root[data-look="new"]', LATE = "ui/system/late.css";
const bad = [];

/** The selectors of a sheet with no mark in front, whatever stands between a selector and its rule. */
export function loose(text) {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, ""), out = [], stack = [];
  let from = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === ";" ) { from = i + 1; continue; }
    if (css[i] === "}") { stack.pop(); from = i + 1; continue; }
    if (css[i] !== "{") continue;
    const head = css.slice(from, i).trim(), outer = stack.at(-1);
    from = i + 1;
    stack.push(head);
    if (/^@(font-face|media)/.test(head) || (outer && /^@keyframes/.test(outer))) continue;
    if (/^@keyframes/.test(head)) { if (!/^@keyframes late-/.test(head)) out.push(head); continue; }
    let depth = 0, one = "";
    for (const c of head + ",") {
      if (c === "(" || c === "[") depth++;
      if (c === ")" || c === "]") depth--;
      if (c === "," && !depth) { if (!one.trim().startsWith(MARK) && !one.trim().startsWith(`:where(${MARK})`)) out.push(one.trim()); one = ""; } else one += c;
    }
  }
  return out;
}

// the check itself, on what it has to catch
for (const [css, n] of [[".app .btn { color: red; }", 1], [`${MARK} .a, .b { gap: 0; }`, 1], [`@media (width > 1px) { ${MARK} .a { gap: 0; } .c { gap: 0; } }`, 1],
  [`${MARK} .app :is(.a, .b) { gap: 0; }`, 0], ["@keyframes page { from { opacity: 0; } }", 1], ["@keyframes late-page { from { left: 0; } }", 0]])
  if (loose(css).length !== n) bad.push(`the check reads "${css}" wrong`);

loose(fs.readFileSync(path.join(src, LATE), "utf8")).forEach((s) => bad.push(`${LATE}: "${s}" also reaches the look before`));
for (const f of fs.readdirSync(src, { recursive: true }).map((x) => String(x).replaceAll("\\", "/")))
  if (f.endsWith(".css") && f !== LATE && fs.readFileSync(path.join(src, f), "utf8").includes("data-look")) bad.push(`${f} asks for the new look: its rules belong in ${LATE}`);
const sheets = [...fs.readFileSync(path.join(src, "main.tsx"), "utf8").matchAll(/^import "(\S+\.css)";/gm)].map((m) => m[1]);
if (!sheets.at(-1)?.endsWith("late.css")) bad.push(`main.tsx loads ${sheets.at(-1)} after the new look's sheet`);

// the switch: new unless told otherwise, "before" leaves no mark, and the choice is kept
const kept = new Map(), marks = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
globalThis.document = { documentElement: { setAttribute: (k, v) => marks.set(k, v), removeAttribute: (k) => marks.delete(k), getAttribute: (k) => marks.get(k) ?? null } };
const code = transformSync(fs.readFileSync(path.join(src, "ui/look.ts"), "utf8"), { loader: "ts", format: "esm" }).code.replace(/import .*react.*;/, "const useSyncExternalStore = (_, get) => get();");
const look = await import("data:text/javascript," + encodeURIComponent(code));
look.applyLook();
if (marks.get("data-look") !== "new" || !look.newLook()) bad.push("a first start is not in the new look");
look.setLookPref("before");
if (marks.size || look.newLook()) bad.push('"before" leaves a mark on the page');
look.applyLook();
if (marks.size) bad.push('"before" is forgotten at the next start');
look.setLookPref("new");
if (marks.get("data-look") !== "new") bad.push('"new" does not come back');

bad.forEach((b) => console.error("FAIL  " + b));
console.log(bad.length ? `look-switch: ${bad.length} FAILED` : 'look-switch: the new look is whole under its switch, and "Before" has none of it');
process.exit(bad.length ? 1 : 0);
