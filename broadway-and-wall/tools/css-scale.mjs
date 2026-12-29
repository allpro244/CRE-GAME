// THE SPACING CHECK (ui-revamp/STYLE_GUIDE.md, "Spacing, lines and corners"). Reads every stylesheet and fails on a padding, margin
// or gap that is not a step of the scale, a line that is not 1 or 2 px, a corner that is not --radius, and a name that is
// never set. A place kept for something (over 56 px: the width of a rail, the height of the bar) is not a rhythm and passes.
//   node tools/css-scale.mjs
// A value that has to be off the scale carries `scale-ok: <why>` in a comment on its line.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");
const SCALE = new Set([0, 1, 2, 4, 8, 12, 16, 24, 32, 48]);
/** Not on the scale: the map's own drawing, which stays as it is (REVIEW.md rule 5). */
const LATER = ["map/badges.css"];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(src), bad = [];
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

/** A mark set in its middle: a negative margin of half its own width at a side, or of half its height above or below.
 *  (.pf-pin-right turns .pf-pin's round, and reads its width there.) */
const centred = (t, at, m, value) => {
  const rule = t.slice(t.lastIndexOf("}", at) + 1, t.indexOf("}", at)), half = Math.abs(Number(value));
  const is = (side) => { const d = new RegExp(`(?<![-\\w])${side}\\s*:\\s*([\\d.]+)px`).exec(rule); return !!d && Number(d[1]) === 2 * half; };
  if (/pf-pin-right i/.test(rule)) return half === 4.5;
  if (/^margin-(left|right|inline)/.test(m[1])) return is("width");
  if (/^margin-(top|bottom|block)/.test(m[1])) return is("height");
  return m[1] === "margin" && is("width") && is("height");
};
const all = files.filter((f) => /\.(css|tsx?)$/.test(f)).map((f) => [f, fs.readFileSync(f, "utf8")]);
// set in a sheet (`--name: x`), in a style object ("--name": x) or by a script (setProperty("--name", x)); not where it is only used
const set = new Set(all.flatMap(([f, t]) => [...(f.endsWith(".css") ? bare(t).matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)
  : t.matchAll(/["'`](--[\w-]+)["'`](?:\s+as string)?\]?\s*[:,]/g))].map((m) => m[1])));
for (const [f, text] of all) {
  if (!f.endsWith(".css")) continue;
  const name = path.relative(src, f).replaceAll("\\", "/"), lines = text.split("\n"), t = bare(text);
  const say = (at, what) => { const n = t.slice(0, at).split("\n").length; if (!lines[n - 1].includes("scale-ok:")) bad.push(`src/${name}:${n}  ${what}`); };
  for (const m of t.matchAll(/var\((--[\w-]+)\s*[,)]/g)) if (!set.has(m[1])) say(m.index, `${m[1]} is never set`);
  if (LATER.includes(name)) continue;
  for (const m of t.matchAll(/(?<![-\w])((?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap)\s*:\s*([^;{}]+)/g))
    for (const x of m[2].replace(/var\(--[\w-]+,\s*[^()]*\)/g, "").matchAll(/(?<![\w.#-])-?(\d*\.?\d+)px/g)) if (Number(x[1]) <= 56 && !SCALE.has(Number(x[1])) && !(x[0][0] === "-" && centred(t, m.index, m, x[1]))) say(m.index, `${m[1]}: ${m[2].trim()} (${x[1]}px)`);
  for (const m of t.matchAll(/(?<![-\w])border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*([^;{}]+)/g))
    if (/\d*\.?\d+px/.test(m[1])) say(m.index, `corner ${m[1].trim()}, use var(--radius) or 50%`);
  for (const m of t.matchAll(/(?<![-\w])(?:border(?:-(?:top|right|bottom|left))?(?:-width)?|outline)\s*:\s*(\d*\.?\d+)px([^;{}]*)/g))
    if (![0, 1, 2].includes(Number(m[1])) && !/transparent/.test(m[2])) say(m.index, `line ${m[1]}px, use 1 or 2`);
}
if (bad.length) { console.error(`css-scale: ${bad.length} off the scale (0 1 2 4 8 12 16 24 32 48)\n` + bad.slice(0, 40).join("\n")); process.exit(1); }
console.log("css-scale: ok");
