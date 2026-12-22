#!/usr/bin/env node
/**
 * Find code without reading files. Rust, TypeScript, JavaScript, GDScript, shaders, Python and CSS in one answer.
 *
 *   node broadway-and-wall/tools/code.mjs reach_of            the source, who uses it, which tests touch it
 *   node broadway-and-wall/tools/code.mjs value.rs:mark       one definition when several share a name
 *   node broadway-and-wall/tools/code.mjs impact reach_of     callers of callers, and the tests that reach it
 *   node broadway-and-wall/tools/code.mjs find renew a lease  what the code says about a subject: a ranked list, then the best three in full
 *   node broadway-and-wall/tools/code.mjs map store.ts        a file's outline with line ranges
 *   node broadway-and-wall/tools/code.mjs changed             your work against main: each thing changed, who uses it, what to run
 *
 * There is no index to build, install or refresh: every run reads the working tree as it stands, edits included.
 * One name is looked up in both spellings (`reach_of` and `reachOf`), because the engine is Rust and its callers are
 * not. Text matching, not a compiler: a call through a variable or a built-up string is not seen.
 *
 * Raced against plain grep-and-read with headless agents, 17 questions, three runs each, twice (2026-12-22). Who-calls,
 * rename and impact questions took 43-52% fewer tokens and the callers and rename answers were as complete. Other questions came out
 * even: the difference was inside the noise. CodeGraph, an indexed tool, took more tokens than grep here.
 * `changed` was raced the same way on reviews of three past changes: 29% fewer tokens, the same concerns raised. A
 * search of the plans by passage saved nothing over grep and was left out.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const EXT = /\.(rs|tsx?|mjs|cjs|js|gd|gdshader|gdshaderinc|py|css)$/;
/** Machine-written or retired files: matches there are noise. */
const SKIP = /(^|\/)(archive|node_modules|dist|pkg)\/|\.min\.js$/;
/** Drawn by Godot now: the old map's renderer and the model-making scripts still hold every word about trees and windows. */
const OLDER = /\/(src\/map\/real|pipeline|blender|bevy)\//;
const TESTS = /(^|\/)(test|tests|tools|probe)\/|\.test\./;
const WIDE = 170;

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
  .split("\n").filter((f) => EXT.test(f) && !SKIP.test(f));
const cache = new Map();
function load(f) {
  let x = cache.get(f);
  if (!x) {
    let text = "";
    try { text = readFileSync(resolve(ROOT, f), "utf8"); } catch { /* deleted but still tracked */ }
    x = { f, text, lines: null, defs: null };
    cache.set(f, x);
  }
  return x;
}
const linesOf = (x) => (x.lines ??= x.text.split("\n"));
const stemOf = (f) => { const b = basename(f).replace(/(\.d)?\.\w+$/, ""); return /^(mod|index|lib)$/.test(b) ? basename(dirname(f)) : b; };
const short = (f) => f.replace(/^broadway-and-wall\//, "");
const indent = (l) => /^\s*/.exec(l)[0].replace(/\t/g, "    ").length;
const isComment = (l, f) => (/\.(gd|py)$/.test(f) ? /^\s*#/ : /^\s*(\/\/|\/\*|\*)/).test(l);

// ---------------------------------------------------------------- definitions
const RS = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:(?:default|async|const|unsafe|extern\s+"C")\s+)*(fn|struct|enum|trait|type|const|static|macro_rules!)\s+(?:mut\s+)?(\w+)/;
const RS_CLOSURE = /^\s*let\s+(?:mut\s+)?(\w+)\s*(?::[^=]+)?=\s*(?:move\s+)?\|/;
const RS_FIELD = /^\s+pub(?:\([^)]*\))?\s+(\w+)\s*:/;
const TS = /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|class|interface|type|enum)\s+([\w$]+)/;
const TS_CONST = /^(\s*)(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?(=?)(.*)/;
const TS_METHOD = /^\s+(?:(?:public|private|protected|static|async|get|set|readonly|override)\s+)*([\w$]+)\s*(?:<[^>]*>)?\([^;]*\{\s*(?:\/\/.*)?$/;
const KEYWORD = new Set("if for while switch catch return function else do try with await typeof new throw case".split(" "));
const GD = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:static\s+)?(func|signal|class_name|class|enum)\s+(\w+)/;
const GD_VAR = /^(?:@\w+(?:\([^)]*\))?\s+)*(?:static\s+)?(var|const)\s+(\w+)/;
const GLSL = /^\s*(?:(?:global|instance|group_uniforms)\s+)?(uniform|varying|const)\s+(?:(?:flat|smooth|lowp|mediump|highp)\s+)*\w+\s+(\w+)/;
const GLSL_FN = /^(?:void|bool|u?int|float|[biu]?vec[234]|mat[234])\s+(\w+)\s*\(/;
const PY = /^\s*(?:async\s+)?(def|class)\s+(\w+)/;

function defOn(l, f) {
  let m;
  if (f.endsWith(".rs")) {
    if ((m = RS.exec(l))) return [m[1] === "macro_rules!" ? "macro" : m[1], m[2]];
    if ((m = RS_CLOSURE.exec(l))) return ["closure", m[1]];
    if ((m = RS_FIELD.exec(l))) return ["field", m[1]];
  } else if (f.endsWith(".gd")) {
    if ((m = GD.exec(l)) || (m = GD_VAR.exec(l))) return [m[1], m[2]];
  } else if (/\.gdshader(inc)?$/.test(f)) {
    if ((m = GLSL.exec(l))) return [m[1], m[2]];
    if ((m = GLSL_FN.exec(l))) return ["fn", m[1]];
    if ((m = /^\s*#define\s+(\w+)/.exec(l))) return ["define", m[1]];
  } else if (f.endsWith(".py")) {
    if ((m = PY.exec(l))) return [m[1], m[2]];
  } else if (!f.endsWith(".css")) {
    if ((m = TS.exec(l))) return [m[1], m[2]];
    if ((m = TS_CONST.exec(l))) {
      const fn = /^\s*(async\s*)?(\([^=]*$|\(.*\)\s*(:[^=]+)?=>|[\w$]+\s*=>|function\b|(React\.)?(memo|forwardRef|useCallback)\b)/.test(m[4]);
      if (fn || !m[1]) return [fn ? "function" : "const", m[2]];
      return null;
    }
    if ((m = TS_METHOD.exec(l)) && !KEYWORD.has(m[1])) return ["method", m[1]];
  }
  return null;
}

/** The last line of the definition starting at `i`, read from indentation: every file here closes a block level with its start. */
function endOf(lines, i, f) {
  const l = lines[i], at = indent(l);
  if (/\.(gd|py)$/.test(f)) {
    let last = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indent(lines[j]) <= at && !/^\s*[)\]}]/.test(lines[j])) break;
      last = j;
    }
    return last;
  }
  const bare = l.replace(/\/\/.*$/, "").trimEnd();
  if (/[;,]$/.test(bare) || (/\}$/.test(bare) && bare.includes("{"))) return i;
  for (let j = i + 1; j < lines.length; j++) {
    const t = lines[j].trim();
    if (!t || indent(lines[j]) > at) continue;
    if (/^[)\]}>]/.test(t)) { if (!/[{([]$/.test(t.replace(/\/\/.*$/, "").trimEnd())) return j; continue; }
    if (/^(where\b|\{|->|[|&?:.])/.test(t)) continue;
    if (indent(lines[j]) <= at) return Math.max(i, j - 1);
  }
  return lines.length - 1;
}

function defsOf(x) {
  if (x.defs) return x.defs;
  const lines = linesOf(x), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 4000 || isComment(lines[i], x.f)) continue;
    const d = defOn(lines[i], x.f);
    if (d) out.push({ f: x.f, x, kind: d[0], name: d[1], i, end: -1 });
  }
  for (const d of out) d.end = d.kind === "field" ? d.i : endOf(lines, d.i, x.f);
  return (x.defs = out);
}
const CALLABLE = new Set(["fn", "function", "function*", "func", "def", "method", "closure", "macro"]);
const HOLDER = new Set([...CALLABLE, "class", "struct", "enum", "interface", "trait", "type", "const", "static"]);

/** Comment lines standing directly above a definition (attributes skipped). */
function docOf(d) {
  const lines = linesOf(d.x);
  let j = d.i - 1;
  while (j >= 0 && /^\s*(#\[|@)/.test(lines[j])) j--;
  const end = j;
  while (j >= 0 && isComment(lines[j], d.f)) j--;
  return lines.slice(j + 1, end + 1).map((l) => l.replace(/^\s*(\/\*\*?|\*\/|\*|\/\/[/!]?|##?)\s?/, "").replace(/\*\/\s*$/, "").trim()).filter(Boolean);
}

// ---------------------------------------------------------------- references
const snake = (n) => n.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const camel = (n) => n.replace(/_+([a-z0-9])/g, (_, c) => c.toUpperCase());
function spellings(n) {
  if (/^[A-Z0-9_]+$/.test(n) || /^[A-Z]/.test(n)) return [n];
  return [...new Set([n, snake(n), camel(n)])];
}
const wordRe = (names, flags = "") => new RegExp(`(?<![\\w$])(?:${names.map((n) => n.replace(/\$/g, "\\$")).join("|")})(?![\\w$])`, flags);

function around(line, re) {
  const t = line.trim();
  if (t.length <= WIDE) return t;
  const at = Math.max(0, (re.exec(t)?.index ?? 0) - 60);
  return (at ? "…" : "") + t.slice(at, at + WIDE) + "…";
}

/** The function a line sits in, and inside a long `match` the arm, so a line in a dispatcher still says what it is for. */
function holder(x, i) {
  let best = null;
  for (const d of defsOf(x)) {
    if (d.i > i) break;
    if (HOLDER.has(d.kind) && d.end >= i && d.kind !== "closure") best = d;
  }
  let arm = "";
  if (best && best.end - best.i > 150) {
    const lines = linesOf(x);
    for (let j = i; j > best.i; j--) {
      const m = /^\s*"([\w:. -]+)"(?:\s*\|\s*"[^"]+")*\s*=>/.exec(lines[j]) ?? /^\s*case\s+"([^"]+)"/.exec(lines[j]);
      if (m && indent(lines[j]) <= indent(lines[i])) { arm = m[1]; break; }
    }
  }
  return { d: best, arm };
}

/** Whether a file's own words tie a shared name to one definition: null when they do not say. */
function pointsAt(x, line, name, d) {
  if (x.f === d.f) return true;
  const stem = stemOf(d.f), rust = x.f.endsWith(".rs");
  if (rust !== d.f.endsWith(".rs")) return null;
  if (rust) {
    const q = new RegExp(`(\\w+)::${name}\\b`).exec(line);
    if (q) return q[1] === stem || new RegExp(`\\b${stem}\\s+as\\s+${q[1]}\\b`).test(x.text) || (/^(self|Self|super|crate)$/.test(q[1]) ? null : false);
    const u = new RegExp(`use\\s+[\\w:]*?(\\w+)::(?:\\{[^}]*\\b${name}\\b[^}]*\\}|${name}\\b)`).exec(x.text);
    if (u) return u[1] === stem;
  } else {
    const u = new RegExp(`import\\s[^;]*?\\b${name}\\b[^;]*?from\\s*["']([^"']+)["']`).exec(x.text);
    if (u) return stemOf(u[1]) === stem || stemOf(u[1] + ".ts") === stem;
  }
  return defsOf(x).some((o) => o.name === name && CALLABLE.has(o.kind)) ? false : null;
}

/** The files that can see a definition: its own when it is not `pub` or `export`ed. */
function sees(d) {
  const l = linesOf(d.x)[d.i];
  const own = d.f.endsWith(".rs") ? d.kind !== "field" && !/\bpub\b/.test(l) : /\.(tsx?|mjs)$/.test(d.f) && !d.f.endsWith(".d.ts") ? d.kind !== "method" && !/\bexport\b/.test(l) && !new RegExp(`export\\s*(default\\s+${d.name.replace(/\$/g, "\\$")}\\b|\\{[^}]*\\b${d.name.replace(/\$/g, "\\$")}\\b)`).test(d.x.text) : false;
  return own ? [d.f] : files;
}

/** Every line that uses `name`. With `d`, lines that plainly mean another definition of the same name are left out. */
function refs(name, d, among = files) {
  const names = spellings(name), re = wordRe(names), out = [];
  let notes = 0;
  for (const f of among) {
    const x = load(f);
    if (!names.some((n) => x.text.includes(n))) continue;
    const lines = linesOf(x);
    let block = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!re.test(l)) continue;
      block = isComment(l, f);
      if (block || !re.test(l.replace(f.endsWith(".gd") || f.endsWith(".py") ? /\s#.*$/ : /\s\/\/.*$/, ""))) { notes++; continue; }
      if (/^\s*(pub\s+)?(use|import)\b/.test(l) || /^\s*\}?\s*from\s+["']/.test(l) || /^[\w\s,]+,?$/.test(l) && /^import\s*\{/m.test(x.text.slice(0, 6000)) && i < 120) continue;
      const own = defOn(l, f);
      if (own && names.includes(own[1])) continue;
      if (d) {
        const hit = re.exec(l)[0];
        if (pointsAt(x, l, hit, d) === false) continue;
      }
      out.push({ x, i, l });
    }
  }
  return { out, notes };
}
const writes = (l, names) => new RegExp(`(?<![\\w$])(?:${names.join("|")})(?:\\[[^\\]]*\\])?\\s*(?:[-+*/%|&^]|\\|\\||&&|\\?\\?)?=(?![=>])`).test(l);

// ---------------------------------------------------------------- commands
function pick(q) {
  const m = /^(.+?\.\w+|\w+):{1,2}([\w$]+)$/.exec(q);
  const name = m ? m[2] : q, names = spellings(name);
  let defs = [];
  for (const f of files) {
    if (m && !(f.endsWith(m[1]) || stemOf(f) === m[1])) continue;
    const x = load(f);
    if (names.some((n) => x.text.includes(n))) defs.push(...defsOf(x).filter((d) => names.includes(d.name)));
  }
  const weight = (d) => (d.name === name ? 0 : 1) + (TESTS.test(d.f) ? 4 : 0) + (d.f.endsWith(".d.ts") ? 3 : 0) + (CALLABLE.has(d.kind) && d.kind !== "closure" ? 0 : d.kind === "field" || d.kind === "closure" ? 2 : 1);
  defs.sort((a, b) => weight(a) - weight(b));
  return { name, names, defs };
}
/** A field says whose it is: `GameState.cash`. */
const titled = (d) => { if (d.kind !== "field") return d.name; const o = defsOf(d.x).findLast((h) => h.kind === "struct" && h.i < d.i && h.end >= d.i); return o ? `${o.name}.${d.name}` : d.name; };
const spot = (d) => `${d.f}:${d.i + 1}${d.end > d.i ? `-${d.end + 1}` : ""}`;

/** What a function reads: the constants it names, with their values, and the functions it calls, with their places. */
let known;
function leansOn(d) {
  if (!CALLABLE.has(d.kind)) return [];
  if (!known) {
    known = new Map();
    for (const f of files) {
      if (TESTS.test(f) || f.endsWith(".d.ts") || f.endsWith(".css")) continue;
      for (const o of defsOf(load(f))) if (/^(const|static|define)$/.test(o.kind) || (CALLABLE.has(o.kind) && o.kind !== "closure")) known.set(o.name, [...(known.get(o.name) ?? []), o]);
    }
  }
  const family = (f) => (f.endsWith(".rs") ? "rs" : /\.(gd|gdshader|gdshaderinc)$/.test(f) ? "gd" : f.endsWith(".py") ? "py" : "ts");
  const text = linesOf(d.x).slice(d.i, d.end + 1).filter((l) => !isComment(l, d.f)).join("\n"), values = [], calls = [], small = [], seen = new Set([d.name]);
  for (const m of text.matchAll(/(?<![\w$.])(?:(\w+)::)?([A-Za-z_][\w$]*)(\()?/g)) {
    const n = m[2];
    if (seen.has(n) || n.length < 3) continue;
    const got = (known.get(n) ?? []).filter((o) => family(o.f) === family(d.f));
    const o = got.find((g) => g.f === d.f) ?? got.find((g) => pointsAt(d.x, m[0], n, g)) ?? (got.length === 1 ? got[0] : null);
    if (!o || (o.f === d.f && o.i >= d.i && o.i <= d.end)) continue;
    const call = CALLABLE.has(o.kind);
    if (call && !m[3]) continue;
    if (!call && !/^[A-Z][A-Z0-9_]+$/.test(n)) continue;
    seen.add(n);
    if (call && o.end - o.i <= 5 && small.length < 30 && o.f.endsWith(".rs") === d.f.endsWith(".rs") && !/^(jsnum|fmath|jsmap|jsvalue)$/.test(stemOf(o.f))) small.push(`  ${o.f.split("/").at(-1)}:${o.i + 1}`, ...linesOf(o.x).slice(o.i, o.end + 1).map((l) => `    ${l.trim().slice(0, 260)}`));
    else if (call) calls.push(`${n} ${stemOf(o.f)}:${o.i + 1}`);
    else values.push(`  ${n} = ${linesOf(o.x)[o.i].replace(/^[^=]*=\s*/, "").trim().slice(0, 90)}  (${basename(o.f)}:${o.i + 1})`);
  }
  return [...(small.length ? ["Small functions it calls:", ...small] : []), ...(values.length ? ["Constants it uses:", ...values.slice(0, 14)] : []), ...(calls.length ? [`Also calls: ${calls.slice(0, 24).join(", ")}${calls.length > 24 ? ` … ${calls.length - 24} more` : ""}`] : [])];
}

/** A definition as an agent needs it: its explanation, its source up to `room` characters, what it reads and calls. */
function source(main, room) {
  const lines = linesOf(main.x), doc = told(main), out = [`${main.kind} ${titled(main)}  ${spot(main)}`];
  out.push(...doc.slice(0, 16).map((l) => `  // ${l.slice(0, 220)}`), ...(doc.length > 16 ? [`  // … ${doc.length - 16} more comment lines`] : []));
  let used = 0, k = main.i;
  for (; k <= main.end && used < room; k++) {
    const l = lines[k].length > 400 ? lines[k].slice(0, 400) + "…" : lines[k];
    out.push(`${k + 1}\t${l}`); used += l.length + 6;
  }
  if (k <= main.end) out.push(`… rest of it: sed -n ${k + 1},${main.end + 1}p ${main.f}`);
  return [...out, ...leansOn(main)];
}

function show(q, room, alone = true) {
  const { name, names, defs } = pick(q), out = [];
  const main = defs[0];
  if (!main) {
    const { out: r } = refs(name);
    if (!r.some((u) => !TESTS.test(u.x.f))) { out.push(`Nothing is named ${name}. Closest:`, ...near(name)); return out.join("\n"); }
  } else {
    out.push(...source(main, room));
    const others = defs.slice(1);
    for (const o of others.filter((o) => CALLABLE.has(o.kind) && o.kind !== "closure" && !o.f.endsWith(".d.ts") && !TESTS.test(o.f) && o.end - o.i < 12).slice(0, 2)) {
      out.push(`\nA second one, ${o.kind} ${o.name}  ${spot(o)}`, ...linesOf(o.x).slice(o.i, o.end + 1).map((l, j) => `${o.i + j + 1}\t${l.slice(0, 300)}`));
    }
    if (others.length) {
      out.push(`\nAlso named this (ask for file.ext:${name}):`);
      out.push(...others.slice(0, 8).map((d) => `  ${d.kind} ${titled(d)}  ${spot(d)}`), ...(others.length > 8 ? [`  … ${others.length - 8} more`] : []));
    }
  }
  const twins = defs.filter((d) => CALLABLE.has(d.kind) && d.kind !== "closure" && !d.f.endsWith(".d.ts"));
  const { out: r, notes } = refs(name, twins.length > 1 || q !== name ? main : null);
  const body = main && r.filter((u) => !(u.x === main.x && u.i > main.i && u.i <= main.end));
  const uses = body ?? r, re = wordRe(names);
  const inTest = (u) => TESTS.test(u.x.f) || holder(u.x, u.i).d?.name.startsWith("test_");
  const game = uses.filter((u) => !inTest(u)), tests = uses.filter(inTest);
  out.push(`\nUsed on ${game.length} line${game.length === 1 ? "" : "s"} of game code${notes ? ` (and ${notes} comments)` : ""}:`);
  const by = new Map();
  for (const u of game) { if (!by.has(u.x.f)) by.set(u.x.f, []); by.get(u.x.f).push(u); }
  let shown = 0;
  const brief = game.length > 40 || !alone, close = alone && game.length <= 12;
  const most = close ? 7000 : alone ? 4000 : 1200;
  for (const [f, us] of [...by].sort((a, b) => b[1].length - a[1].length)) {
    if (shown > most) { out.push(`  … and in: ${[...by.keys()].filter((g) => !out.includes(g)).slice(0, 40).map((g) => `${basename(g)} ${by.get(g).length}`).join(", ")}`); break; }
    out.push(f);
    if (brief) {
      const hs = new Map();
      for (const u of us) { const h = holder(u.x, u.i); const n = (h.d?.name ?? "top level") + (h.arm ? ` › "${h.arm}"` : ""); hs.set(n, [...(hs.get(n) ?? []), u.i + 1 + (writes(u.l, names) ? "w" : "")]); }
      const s = "  " + [...hs].slice(0, 12).map(([n, ls]) => `${n} (${ls.slice(0, 6).join(" ")}${ls.length > 6 ? " …" : ""})`).join(", ") + (hs.size > 12 ? `, … ${hs.size - 12} more functions` : "");
      out.push(s); shown += s.length + f.length;
    } else for (const u of us) {
      const h = holder(u.x, u.i);
      const s = `  ${u.i + 1} in ${h.d?.name ?? "top level"}${h.arm ? ` › "${h.arm}"` : ""}${writes(u.l, names) ? " [writes]" : ""}: ${around(u.l, re)}`;
      out.push(s); shown += s.length;
      if (close) {
        const ls = linesOf(u.x), from = Math.max(h.d ? h.d.i + 1 : 0, u.i - 3), to = Math.min(h.d ? h.d.end : ls.length - 1, u.i + 2);
        const why = h.d && !h.arm ? told(h.d).join(" ").slice(0, 160) : "";
        if (why) { out.push(`      ${h.d.name}: ${why}`); shown += why.length; }
        for (let j = from; j <= to; j++) if (j !== u.i && ls[j].trim()) { const t = `      ${j + 1}\t${ls[j].trim().slice(0, 150)}`; out.push(t); shown += t.length; }
      }
    }
  }
  if (brief) out.push("  (w = that line writes it)");
  if (tests.length) {
    const t = new Map();
    for (const u of tests) t.set(u.x.f, [...(t.get(u.x.f) ?? []), tests.length <= 12 ? `${u.i + 1} in ${holder(u.x, u.i).d?.name ?? "top level"}` : u.i + 1]);
    out.push(`Tests and tools: ${[...t].slice(0, 12).map(([f, ls]) => `${short(f)}:${ls.slice(0, 4).join(", ")}${ls.length > 4 ? ` +${ls.length - 4}` : ""}`).join("  ")}${t.size > 12 ? `  … ${t.size - 12} more` : ""}`);
  }
  return out.join("\n");
}

function impact(q) {
  const { defs, name } = pick(q);
  if (!defs.length) return show(q, 0);
  const out = [`If ${defs[0].name} (${spot(defs[0])}) changes:`], seen = new Set([`${defs[0].f}:${defs[0].i}`]), tests = new Set();
  const COMMON = 60;
  let level = [defs[0]];
  for (let deep = 1; deep <= 3 && level.length; deep++) {
    const next = [], skipped = [];
    for (const d of level) {
      if (!HOLDER.has(d.kind) && deep > 1) continue;
      const twins = pick(d.name).defs.filter((o) => CALLABLE.has(o.kind) && !o.f.endsWith(".d.ts"));
      const { out: r } = refs(d.name, twins.length > 1 || d.name !== name || q !== name ? d : null);
      if (deep > 1 && r.length > COMMON) { skipped.push(`${d.name} (${r.length} uses)`); continue; }
      for (const u of r) {
        if (TESTS.test(u.x.f)) { tests.add(u.x.f); continue; }
        const h = holder(u.x, u.i);
        if (!h.d) continue;
        const k = `${h.d.f}:${h.d.i}`;
        if (seen.has(k)) continue;
        seen.add(k); next.push(h.d);
      }
    }
    if (next.length) {
      const by = new Map();
      for (const d of next) by.set(d.f, [...(by.get(d.f) ?? []), `${d.name}:${d.i + 1}`]);
      out.push(`\n${["Uses it directly", "One step out", "Two steps out"][deep - 1]} (${next.length}):`);
      out.push(...[...by].slice(0, 25).map(([f, ns]) => `  ${short(f)}  ${ns.slice(0, 10).join(" ")}${ns.length > 10 ? ` … ${ns.length - 10} more` : ""}`), ...(by.size > 25 ? [`  … ${by.size - 25} more files`] : []));
    }
    if (skipped.length) out.push(`  (not followed, used everywhere: ${skipped.slice(0, 6).join(", ")})`);
    level = next;
  }
  if (tests.size) out.push(`\nTests and tools that reach it: ${[...tests].slice(0, 20).map(short).join("  ")}${tests.size > 20 ? ` … ${tests.size - 20} more` : ""}`);
  return out.join("\n");
}

/** The declarations still carry the long explanations; the Rust under them often says only which function it was. */
let declared;
function told(d) {
  const own = docOf(d);
  if (!d.f.endsWith(".rs") || !CALLABLE.has(d.kind)) return own;
  if (!declared) {
    declared = new Map();
    for (const f of files) if (f.endsWith(".d.ts")) for (const o of defsOf(load(f))) if (CALLABLE.has(o.kind) && !declared.has(snake(o.name))) declared.set(snake(o.name), o);
  }
  const o = declared.get(d.name);
  return o ? [...own, ...docOf(o)] : own;
}

// ---------------------------------------------------------------- search by subject
const STOP = new Set("a an the is are was be been of to in on for how does do did what where which who when why it its this that and or by with from at as i we you set new get use used code function decide decides chosen work works".split(" "));
/** The game's own words for ordinary ones. */
const SAME = { apartment: ["flat"], refinance: ["refi"], refi: ["refinance"], competitor: ["rival", "firm"], rival: ["firm"], roof: ["rooftop"], save: ["serialize"], month: ["tick"], bought: ["purchase", "paid", "buy"], purchase: ["bought", "paid", "buy"], loan: ["debt"], renter: ["household", "tenant"], investor: ["partner"], light: ["lamp", "lit"], night: ["dusk"], choose: ["pick"], spacing: ["plan"] };
const stem = (w) => w.replace(/(?:isals?|ised?|ising)$/, "is").replace(/(?:ations?|ings?|ed|als?|ers?|ies|es|s|e|y)$/, (m, at) => (at >= 3 ? "" : m));
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]{2,}/g) ?? [];

function find(q) {
  const terms = [...new Set(words(q).filter((w) => !STOP.has(w)))].map((w) => new Set([w, ...(SAME[w] ?? SAME[w.replace(/s$/, "")] ?? [])].map(stem)));
  if (!terms.length) return "Say what the code is about: find renew a lease";
  const docs = [], df = terms.map(() => 0), hit = (ws, t) => { let n = 0; for (const w of ws) if (t.has(stem(w))) n++; return n; };
  const quick = terms.map((t) => new RegExp([...t].join("|"), "i"));
  for (const f of files) {
    const x = load(f);
    if (f.endsWith(".css") || !quick.some((r) => r.test(x.text) || r.test(f))) continue;
    const path = words(short(f).replace(/^(src|engine-rs\/src|prototypes\/street-block)\//, "")), lines = linesOf(x);
    for (const d of defsOf(x)) {
      if (d.kind === "field" || d.kind === "closure" || (d.end === d.i && !CALLABLE.has(d.kind) && !/^(uniform|const|static|var)$/.test(d.kind))) continue;
      const doc = told(d), body = lines.slice(d.i, Math.min(d.end + 1, d.i + 400)).join("\n");
      const all = `${d.name} ${doc.join(" ")} ${body}`;
      if (!quick.some((r) => r.test(all))) continue;
      const nameW = words(d.name), docW = words(doc.join(" ")), bodyW = words(body);
      const long = 1 + Math.max(0, docW.length - 40) / 120;
      const said = terms.map((t) => 5 * Math.min(1, hit(nameW, t)) + 3 * Math.min(2, hit(docW, t)) / long + 1.5 * Math.min(1, hit(path, t)));
      const tf = terms.map((t, k) => said[k] + Math.min(1.5, hit(bodyW, t) / (1 + bodyW.length / 200)));
      if (!tf.some((n) => n > 0.4)) continue;
      tf.forEach((n, k) => { if (n > 0) df[k]++; });
      docs.push({ d, doc, tf, said });
    }
  }
  const N = docs.length || 1;
  for (const o of docs) {
    let s = 0, got = 0;
    o.tf.forEach((n, k) => { got += o.said[k] > 0.8 ? 1 : n > 0.4 ? 0.4 : 0; s += Math.log(1 + N / (1 + df[k])) * (n / (n + 3)); });
    o.s = s * (0.4 + 0.6 * (got / terms.length)) * (TESTS.test(o.d.f) ? 0.45 : OLDER.test(o.d.f) ? 0.55 : o.d.f.endsWith(".d.ts") ? 0.4 : 1) * (CALLABLE.has(o.d.kind) ? 1 : 0.8);
  }
  docs.sort((a, b) => b.s - a.s);
  const rust = new Set(docs.filter((o) => o.d.f.endsWith(".rs")).map((o) => o.d.name));
  const area = (f) => (TESTS.test(f) ? "Tests and tools" : /engine-rs\//.test(f) ? "Engine" : /\.(gd|gdshader|gdshaderinc|py)$|\/mason\//.test(f) ? "Godot and meshes" : /src\/ui\//.test(f) ? "Panels" : "App, map and city generator");
  const out = [], per = new Map(), group = new Map(), best = docs[0]?.s ?? 0;
  const flat = (d) => d.end === d.i && !CALLABLE.has(d.kind), values = docs.filter((o) => flat(o.d) && !TESTS.test(o.d.f) && !(o.d.f.endsWith(".d.ts") && rust.has(o.d.name)) && o.s > best * 0.3)
    .filter((o, i, all) => all.findIndex((v) => snake(v.d.name) === snake(o.d.name)) === i).slice(0, 8);
  const whole = docs.filter((o) => !flat(o.d) && !(o.d.f.endsWith(".d.ts") && rust.has(snake(o.d.name))));
  for (const o of whole) {
    if (o.s < best * 0.35) break;
    const a = area(o.d.f), g = group.get(a) ?? [], n = per.get(o.d.f) ?? 0;
    if (n >= 3 || g.length >= 6) continue;
    per.set(o.d.f, n + 1); group.set(a, [...g, o]);
  }
  for (const [a, os] of group) out.push(`${a}:`, ...os.map((o) => `  ${o.d.name}  ${short(spot(o.d))}${o.doc.length ? `  ${o.doc.join(" ").slice(0, 110)}` : ""}`));
  const plans = load("docs/INDEX.md").text.split("\n").filter((l) => l.startsWith("- ")).map((l) => [terms.filter((t) => hit(words(l), t)).length / terms.length, l]).filter((p) => p[0] >= 0.6).sort((a, b) => b[0] - a[0]).slice(0, 2);
  if (plans.length) out.push("Plans in docs/INDEX.md:", ...plans.map((p) => `  ${p[1].slice(2, 230)}`));
  if (values.length) out.push("Values:", ...values.map(({ d }) => `  ${linesOf(d.x)[d.i].trim().slice(0, 130)}  ${short(spot(d))}`));
  let left = 9000;
  for (const { d } of whole.filter((o) => !TESTS.test(o.d.f) && o.s > best * 0.5).filter((o, i, all) => all.findIndex((v) => v.d.name === o.d.name) === i).slice(0, 3)) {
    if (left < 800) break;
    const s = source(d, Math.min(4000, left)).join("\n");
    out.push("", s); left -= s.length;
  }
  return out.length ? out.join("\n") : "Nothing found. Try other words, or grep.";
}

function near(name) {
  const want = new Set(words(name.replace(/_/g, " ")).map(stem)), got = [];
  for (const f of files) for (const d of defsOf(load(f))) {
    if (d.kind === "field" || d.kind === "closure" || TESTS.test(f) || f.endsWith(".d.ts")) continue;
    const ws = words(d.name.replace(/_/g, " ")).map(stem), n = ws.filter((w) => want.has(w)).length;
    if (n) got.push([n / (want.size + ws.length - n), d]);
  }
  return got.sort((a, b) => b[0] - a[0]).slice(0, 8).map(([, d]) => `  ${d.name}  ${spot(d)}`);
}

// ---------------------------------------------------------------- your work against main
function changed(base) {
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
  let from = base;
  try { from ??= git("merge-base", "HEAD", "origin/main").trim(); } catch { return "No origin/main here: git fetch origin main, or name a commit: changed <commit>"; }
  const diff = git("diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", from), hunks = new Map(), gone = new Map();
  let f = null, old = null;
  for (const l of diff.split("\n")) {
    if (l.startsWith("--- ")) old = l.slice(4).replace(/^a\//, "");
    else if (l.startsWith("+++ ")) { f = l.slice(4).replace(/^b\//, ""); if (f === "/dev/null") f = old; hunks.set(f, old === "/dev/null" ? null : []); gone.set(f, []); }
    else if (l.startsWith("@@")) { const m = /\+(\d+)(?:,(\d+))?/.exec(l); hunks.get(f)?.push([+m[1], m[2] === undefined ? 1 : +m[2]]); }
    else if (l.startsWith("-") && f) gone.get(f)?.push(l.slice(1));
  }
  for (const n of git("ls-files", "-o", "--exclude-standard").split("\n").filter(Boolean)) hunks.set(n, null);
  if (!hunks.size) return "Nothing differs from main.";
  const out = [], tests = new Map(), other = [], made = [];
  let room = 9000;
  for (const [file, hs] of hunks) {
    if (!EXT.test(file) || SKIP.test(file) || file.endsWith(".css")) { other.push(short(file)); continue; }
    if (!hs) { made.push(short(file)); continue; }
    if (room <= 0) { other.push(short(file)); continue; }
    const x = load(file), defs = defsOf(x), hit = new Map();
    let loose = 0;
    for (const [at, n] of hs) for (let i = at - 1; i < at - 1 + Math.max(1, n); i++) {
      const flat = defs.find((d) => d.i === i && d.end === i), d = flat ?? holder(x, i).d;
      if (d) hit.set(d, [...(hit.get(d) ?? []), i]); else if (linesOf(x)[i]?.trim() && !isComment(linesOf(x)[i], file)) loose++;
    }
    const lost = [...new Set(gone.get(file).map((l) => defOn(l, file)?.[1]).filter((n) => n && !defs.some((d) => d.name === n)))];
    const body = [];
    for (const [d, is] of hit) {
      if (TESTS.test(file)) { body.push(`  ${d.name}:${d.i + 1}`); continue; }
      const open = linesOf(x).findIndex((l, i) => i >= d.i && /[{:;=]\s*(\/\/.*)?$/.test(l));
      const face = is.some((i) => i >= d.i && i <= Math.max(d.i, open)), us = d.name.length < 3 ? [] : refs(d.name, d, sees(d)).out.filter((u) => !(u.x === x && u.i >= d.i && u.i <= d.end));
      const by = new Map();
      for (const u of us) {
        if (TESTS.test(u.x.f)) { tests.set(u.x.f, (tests.get(u.x.f) ?? 0) + 1); continue; }
        by.set(u.x.f, new Set([...(by.get(u.x.f) ?? []), `${holder(u.x, u.i).d?.name ?? "top level"}:${u.i + 1}`]));
      }
      const uses = [...by].slice(0, 10).map(([g, hs2]) => `${basename(g)} ${[...hs2].slice(0, 5).join(" ")}${hs2.size > 5 ? ` +${hs2.size - 5}` : ""}`);
      body.push(`  ${d.kind} ${titled(d)}:${d.i + 1}${face ? "  [its first line changed]" : ""}, ${is.length} line${is.length === 1 ? "" : "s"}. Used by: ${uses.length ? uses.join("; ") + (by.size > 10 ? `; and ${by.size - 10} more files` : "") : "nothing in the game code"}`);
    }
    for (const n of lost.filter((n) => n.length > 2).slice(0, 12)) {
      const still = refs(n).out;
      body.push(`  removed ${n}${still.length ? `, STILL NAMED at ${still.slice(0, 8).map((u) => `${short(u.x.f)}:${u.i + 1}`).join(" ")}` : ", named nowhere else"}`);
    }
    if (loose) body.push(`  ${loose} line${loose === 1 ? "" : "s"} outside any function`);
    const s = [`${file}  (lines ${hs.slice(0, 12).map(([a, n]) => (n > 1 ? `${a}-${a + n - 1}` : a)).join(" ")}${hs.length > 12 ? " …" : ""})`, ...body].join("\n");
    out.push(s); room -= s.length;
  }
  if (made.length) out.push(`New: ${made.join("  ")}`);
  if (other.length) out.push(`Also changed: ${other.slice(0, 30).join("  ")}${other.length > 30 ? ` … ${other.length - 30} more` : ""}`);
  if (tests.size) out.push(`Tests and tools that use what changed: ${[...tests].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([g]) => short(g)).join("  ")}${tests.size > 14 ? ` … ${tests.size - 14} more` : ""}`);
  const names = [...hunks.keys()], any = (r) => names.some((n) => r.test(n)), run = [];
  if (any(/\.(tsx?|mjs)$/)) run.push("tsc -b");
  if (any(/engine-rs\//)) run.push("cargo test, then one pnpm conserve before merging");
  if (any(/src\/ui\//)) run.push("package:onefile and test/page-loads.mjs, and look at the panel");
  if (any(/\.(gd|gdshader)$/)) run.push("the Godot scene (verify skill)");
  if (run.length) out.push(`Run: ${run.join("; ")}`);
  return out.join("\n");
}

function map(q) {
  const fs = files.filter((f) => f === q || f.endsWith(`/${q}`));
  if (!fs.length) return `No code file ends in ${q}.`;
  if (fs.length > 1) return `Which one?\n${fs.map((f) => `  ${f}`).join("\n")}`;
  const x = load(fs[0]), top = defsOf(x).filter((d) => d.kind !== "field" && d.kind !== "closure" && (d.end > d.i || CALLABLE.has(d.kind)));
  const kept = top.filter((d) => indent(linesOf(x)[d.i]) <= (/class|impl|trait/.test(x.text) ? 4 : 0));
  const rows = kept.map((d) => { const doc = docOf(d)[0]; return `${d.i + 1}-${d.end + 1} ${" ".repeat(indent(linesOf(x)[d.i]) ? 2 : 0)}${d.name}${doc && kept.length <= 90 ? `  ${doc.slice(0, 90)}` : ""}`; });
  return `${x.f}, ${linesOf(x).length} lines\n${rows.slice(0, 260).join("\n")}${rows.length > 260 ? `\n… ${rows.length - 260} more` : ""}`;
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === "--help" || cmd === "-h") console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*\*\n/, "").replace(/^ \* ?/gm, ""));
else if (cmd === "find" && rest.length) console.log(find(rest.join(" ")));
else if (cmd === "map" && rest.length) console.log(rest.map(map).join("\n\n"));
else if (cmd === "changed") console.log(changed(rest[0]));
else if (cmd === "impact" && rest.length) console.log(rest.map(impact).join("\n\n"));
else { const names = [cmd, ...rest]; console.log(names.map((n) => show(n, Math.max(2500, 12000 / names.length), names.length === 1)).join("\n\n————\n\n")); }
