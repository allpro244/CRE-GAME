// which scripts need the TS engine: import test/.engine.mjs (directly or through a local module), or read/bundle src/engine
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
const APP = process.argv[2]; const list = readFileSync(process.argv[3], "utf8").trim().split("\n");
const deps = new Map(), direct = new Map();
for (const f of list) {
  const t = readFileSync(resolve(APP, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const d = new Set();
  for (const m of t.matchAll(/(?:from\s+|import\(\s*|require\(\s*)["'`](\.{1,2}\/[^"'`]+)["'`]/g)) d.add(relative(APP, resolve(dirname(resolve(APP, f)), m[1])));
  deps.set(f, d);
  const why = [];
  if (/\.engine\.mjs/.test(t)) why.push("bundle");
  if (/["']engine["']\s*[,)]/.test(t) || /src\/engine\b|["'`]engine\/|\.\.\/engine\b|\.entry\.ts/.test(t.replace(/src\/engine-rs/g, ""))) why.push("source");
  direct.set(f, why);
}
const memo = new Map(); for (const f of list) memo.set(f, (direct.get(f) ?? []).length > 0);
for (let ch = true; ch;) { ch = false; for (const f of list) if (!memo.get(f) && [...deps.get(f)].some((d) => memo.get(d))) { memo.set(f, true); ch = true; } }
const needs = (f) => memo.get(f);
const out = [];
for (const f of list) if (needs(f)) out.push([f, (direct.get(f).join("+") || "via " + [...deps.get(f)].filter((d) => memo.get(d)).join(","))]);
console.log(out.map((x) => x.join("\t")).join("\n"));
