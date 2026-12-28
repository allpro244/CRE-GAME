// NO WINDOW IS DRAWN OUTSIDE `.app`: the theme's rules stop there, so in dark mode one could not be read (owner, 28 December 2026).
// Whatever goes over the page goes through ui/kit/overPage.ts. A portal into document.body may only hold a glossary hover.
//   node test/over-page.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
/** The class names drawn by each portal into document.body in this text. */
export function strays(text) {
  const out = [];
  for (let i = text.indexOf("createPortal("); i >= 0; i = text.indexOf("createPortal(", i + 1)) {
    let depth = 0, end = i + "createPortal".length;
    for (; end < text.length; end++) { if (text[end] === "(") depth++; else if (text[end] === ")" && --depth === 0) break; }
    const call = text.slice(i, end + 1);
    if (/,\s*document\.body\s*,?\s*\)$/.test(call)) out.push(/className="([^"]*)"/.exec(call)?.[1] ?? "?");
  }
  return out;
}
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error(`FAIL  ${m}`); } };
ok(strays(`createPortal(\n <div className="modal-backdrop"><button onClick={() => f(1)}>x</button></div>, document.body);`)[0] === "modal-backdrop", "it does not see a window in document.body");
ok(!strays(`createPortal(<i className="modal" />, document.querySelector(".app") ?? document.body);`).length, "it takes one in .app for one outside");
for (const f of files("src")) for (const c of strays(readFileSync(f, "utf8"))) ok(c === "gloss-card", `${f}: "${c}" is drawn into document.body. Use ui/kit/overPage.ts`);
if (fails) process.exit(1);
console.log("over-page: ok");
