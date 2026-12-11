// THE OLD-READERS RATCHET: HOW MUCH CODE STILL READS THE OLD FIRM TRAITS.
//
//   node tools/old-readers.mjs                 per-file counts, per-name counts, the total
//   node tools/old-readers.mjs --check         exit 1 if any file's count rose or a new file appeared (CI)
//   node tools/old-readers.mjs --update        write the counts as the baseline; refuses any increase
//   node tools/old-readers.mjs --update --moved   the same, but a file may rise when the total does
//                                              not (code moved between files, e.g. a merge of a
//                                              step that split rivals.ts); the PR says what moved
//   node tools/old-readers.mjs --list [what]   every site (file:line  name  code); `what` narrows
//                                              to a banned name (`.sheet`, `paramsOf`) or a path part
//   node tools/old-readers.mjs --allowed       every recorded false positive that matched, by rule
//
// Step 10 of the competitor rebuild (COMPETITORS_REBUILD_PLAN.md, design PR
// 10.00) removes the old firm: the trait sheet, the style, the profile, the
// rules and quirks, the thesis, the feud, the backer clock, the player's
// reads, and the kind tables that priced a seller by what kind it was. Step
// 10 is done when this tool counts 0 outside the recorded false positives.
// Until then every PR may only lower the count of a file, never raise it:
// `--check` (in the CI smoke, under a second) fails a PR that adds a reader,
// and the PR description pastes the before and after counts.
//
// What counts (BANNED below), in src/**/*.ts(x), test/ and tools/:
//   FIELDS    a property read of an old Rival field: `.sheet`, `.rules`,
//             `.quirks`, `.profile`, `.thesis`, `.feud`, `.backerUsedM`,
//             `.reads`, `.style` (also `["sheet"]`), and `Record<RivalStyle`.
//   NAMES     the old functions and tables, wherever the identifier appears
//             (definition, import, call or `E.name` in a test).
// Comments are not readers and are blanked first. Strings are kept (a
// template literal's `${r.style}` is code).
//
// What does not count: the false positives recorded in
// tools/old-readers.allow.json, each with its reason (the bank's and an
// owner's balance sheet, the leasing plan's sheet, the map's style tables,
// CSS `.style`, CapitalMore's sheet-LTV column, the FIRMS roster rows). A rule
// names the banned name, optionally the files, and a regex on the text just
// before (`before`, anchored by the rule) or just after (`after`) the hit on
// its line. `--allowed` shows what each rule swallowed, so a rule that hides a
// real reader can be seen; a rule that matches nothing is reported as stale.
//
// The classification is by the shape of the code, so it can be wrong at the
// margin (a regex literal holding `/*`, a JSX apostrophe before a `//`
// comment); `--list` shows every site so a reader can check one before acting.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = join(ROOT, "tools", "old-readers.baseline.json");
const ALLOW = join(ROOT, "tools", "old-readers.allow.json");
const SCAN = ["src", "test", "tools"];
const EXT = /\.(ts|tsx|mjs|cjs|js)$/;
/** Generated bundles (gitignored) and this tool, which has to name what it bans. */
// (test/.engine.mjs, and the bundles the render tests build for themselves: test/.leasing-page.mjs, test/.build-studio.mjs)
const SKIP = (rel) => /(^|\/)\.engine[^/]*\.mjs$/.test(rel) || /(^|\/)test\/\.[^/]+\.(mjs|tsx?)$/.test(rel) || rel === "tools/old-readers.mjs" || /(^|\/)node_modules\//.test(rel);

// ------------------------------------------------------------------ banned
/** Old Rival fields, read as `.name` (not `...name`) or `["name"]`. */
const FIELDS = ["sheet", "rules", "quirks", "profile", "thesis", "feud", "backerUsedM", "reads", "style"];
/** Old functions and tables (design section 1, step10-final.md). */
const NAMES = [
  // functions
  "sheetOf", "paramsOf", "paramsFrom", "styleParams", "sheetFromStyle", "drawSheet", "seatProfile",
  "nearestProfile", "profilesForStyle", "fitOf", "siteFit", "thesisFit", "thesisLabel", "reviewThesis",
  "misreadShare", "dealsPerYear", "holdClockM", "buildsUse",
  // tables
  "PROFILES", "PROFILE_OF", "STYLE_OF", "TRAITS", "TRAIT_OF", "RULE_LABEL", "PUBLIC_RULES", "QUIRK_LABEL",
  "HIDDEN_QUIRKS", "CLASS_FLOOR", "LEVERAGE_RANGE", "SELLERS", "sellerProfile", "RESERVE_KIND_LIFT",
  "reserveMidOf", "phaseShift", "closingBand", "OPEN_ROUNDS", "insultShareOfAsk", "KIND_CENTRE", "READY_TELL",
  "FISHES", "SYNDICATES", "RECALL", "AMORT_SHARE", "TICKET_PCT", "EQUITY_PREMIUM", "BASE_PREMIUM",
  "VALUATION_AGE_M", "CARE", "YIELD_OVER_COUPON", "NEVER_SELLS_TO_YOU", "INSTITUTIONAL_STYLES",
  "PRIVATE_LENDER_STYLES", "OUTLOOK_TILT", "BUILD_APPETITE", "OWN_MONEY_LTC", "CASH_BUILDER_LTC",
];
const F = FIELDS.join("|");
// one pass per file: group 1 a `.field`, group 2 a `["field"]`, group 3 Record<RivalStyle, group 4 a name
const BANNED = new RegExp(
  `(?<!\\.)\\.(${F})(?![\\w$])` +
  `|\\[\\s*["'](${F})["']\\s*\\]` +
  `|(Record<\\s*RivalStyle)(?![\\w$])` +
  `|(?<![\\w$])(${NAMES.join("|")})(?![\\w$])`,
  "g",
);
const nameOf = (m) => (m[1] ? "." + m[1] : m[2] ? "." + m[2] : m[3] ? "Record<RivalStyle" : m[4]);

// ------------------------------------------------------------------ files
function walk(dir, out) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, out); }
    else if (EXT.test(e.name)) out.push(p);
  }
  return out;
}
const relOf = (p) => relative(ROOT, p).split(sep).join("/");

/**
 * The source with every comment blanked to spaces (newlines kept, so line
 * numbers hold). Strings and template literals are tracked only so that a
 * `//` inside one does not start a comment; their text is kept.
 */
function stripComments(src) {
  const out = src.split("");
  const n = src.length;
  // a stack of contexts: "c" code (with the brace depth of a template's ${}), "t" a template
  const stack = [{ k: "c", depth: 0 }];
  let i = 0;
  while (i < n) {
    const top = stack[stack.length - 1];
    const c = src[i], d = src[i + 1];
    if (top.k === "t") {
      if (c === "\\") { i += 2; continue; }
      if (c === "`") { stack.pop(); i++; continue; }
      if (c === "$" && d === "{") { stack.push({ k: "c", depth: 0, inT: true }); i += 2; continue; }
      i++; continue;
    }
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") out[i++] = " ";
      continue;
    }
    if (c === "/" && d === "*") {
      out[i] = out[i + 1] = " "; i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] !== "\n") out[i] = " "; i++; }
      if (i < n) { out[i] = out[i + 1] = " "; i += 2; }
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < n && src[i] !== c && src[i] !== "\n") i += src[i] === "\\" ? 2 : 1;
      i++; continue;
    }
    if (c === "`") { stack.push({ k: "t" }); i++; continue; }
    if (c === "{") top.depth++;
    else if (c === "}") {
      if (top.depth === 0 && top.inT) { stack.pop(); i++; continue; }
      top.depth--;
    }
    i++;
  }
  return out.join("");
}

// ------------------------------------------------------------------ allow list
const allowDoc = existsSync(ALLOW) ? JSON.parse(readFileSync(ALLOW, "utf8")) : { allow: [] };
const RULES = (allowDoc.allow ?? []).map((r, i) => ({
  i, why: r.reason, names: new Set([].concat(r.name)), files: r.files ?? null,
  before: r.before ? new RegExp(`(?:${r.before})$`) : null,
  after: r.after ? new RegExp(`^(?:${r.after})`) : null,
  hits: 0,
}));
function allowedBy(rel, name, before, after) {
  for (const r of RULES) {
    if (!r.names.has(name)) continue;
    if (r.files && !r.files.some((f) => rel === f || rel.startsWith(f.endsWith("/") ? f : f + "/"))) continue;
    if (r.before && !r.before.test(before)) continue;
    if (r.after && !r.after.test(after)) continue;
    return r;
  }
  return null;
}

// ------------------------------------------------------------------ scan
const sites = [];
const allowedSites = [];
for (const top of SCAN) {
  for (const p of walk(join(ROOT, top), [])) {
    const rel = relOf(p);
    if (SKIP(rel)) continue;
    const raw = readFileSync(p, "utf8");
    const code = stripComments(raw);
    const starts = [0];
    for (let k = 0; k < code.length; k++) if (code[k] === "\n") starts.push(k + 1);
    const lineAt = (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo; };
    BANNED.lastIndex = 0;
    let m;
    while ((m = BANNED.exec(code))) {
      const name = nameOf(m);
      const ln = lineAt(m.index);
      const end = ln + 1 < starts.length ? starts[ln + 1] - 1 : code.length;
      const before = code.slice(starts[ln], m.index);
      const after = code.slice(m.index + m[0].length, end);
      const site = { file: rel, line: ln + 1, name, text: raw.slice(starts[ln], end).trim() };
      const rule = allowedBy(rel, name, before, after);
      if (rule) { rule.hits++; allowedSites.push({ ...site, rule: rule.i }); } else sites.push(site);
    }
  }
}

const perFile = {};
const perName = {};
for (const x of sites) { perFile[x.file] = (perFile[x.file] ?? 0) + 1; perName[x.name] = (perName[x.name] ?? 0) + 1; }
const total = sites.length;
const sortedFiles = Object.entries(perFile).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

const args = process.argv.slice(2);
const stale = RULES.filter((r) => r.hits === 0);
const warnStale = () => { for (const r of stale) console.log(`  stale allow rule #${r.i} (${[...r.names].join(", ")}): matched nothing — delete it from tools/old-readers.allow.json`); };

if (args[0] === "--list") {
  const what = args[1];
  const rows = sites.filter((x) => !what || x.name === what || x.name === "." + what || x.file.includes(what));
  for (const x of rows) console.log(`${x.file}:${x.line}  ${x.name}  ${x.text.slice(0, 140)}`);
  console.log(`\n${rows.length} old reader${rows.length === 1 ? "" : "s"}${what ? ` matching ${what}` : ""}`);
  process.exit(0);
}
if (args[0] === "--allowed") {
  for (const r of RULES) {
    console.log(`\n#${r.i} ${[...r.names].join(", ")}  (${r.hits})  ${r.why}`);
    for (const x of allowedSites.filter((y) => y.rule === r.i)) console.log(`    ${x.file}:${x.line}  ${x.text.slice(0, 120)}`);
  }
  console.log(`\n${allowedSites.length} recorded false positives`);
  process.exit(0);
}

const baseline = existsSync(BASE) ? JSON.parse(readFileSync(BASE, "utf8")) : null;
function rises() {
  if (!baseline) return [];
  const out = [];
  for (const [f, n] of Object.entries(perFile)) {
    const was = baseline.files?.[f];
    if (was === undefined) out.push(`  FAIL  ${f}: ${n} old reader${n === 1 ? "" : "s"} in a file the baseline does not list (new file) — see --list ${f}`);
    else if (n > was) out.push(`  FAIL  ${f}: ${n} > baseline ${was} — this change added ${n - was}; see --list ${f}`);
  }
  return out;
}

if (args[0] === "--update") {
  const up = rises();
  const moved = args.includes("--moved") && baseline && total <= baseline.total;
  if (up.length) {
    console.log(up.join("\n"));
    if (!moved) {
      console.log(`\nold readers: refusing to write a baseline with more readers in a file than the last one. Remove the new reads instead${baseline && total <= baseline.total ? " (or, if they only moved and the total did not rise, --update --moved)" : ""}.`);
      process.exit(1);
    }
    console.log(`\nold readers: readers moved between files; the total did not rise (${baseline.total} → ${total}).`);
  }
  const files = Object.fromEntries(sortedFiles);
  writeFileSync(BASE, JSON.stringify({ total, files }, null, 1) + "\n");
  console.log(`old-readers baseline written: ${total} in ${sortedFiles.length} files${baseline ? ` (was ${baseline.total})` : ""}`);
  warnStale();
  process.exit(0);
}
if (args[0] === "--check") {
  if (!baseline) { console.log("no tools/old-readers.baseline.json — run with --update first"); process.exit(1); }
  const up = rises();
  if (up.length) console.log(up.join("\n"));
  const down = Object.entries(baseline.files ?? {}).filter(([f, was]) => (perFile[f] ?? 0) < was);
  for (const [f, was] of down) console.log(`  down  ${f}: ${was} → ${perFile[f] ?? 0}`);
  if (down.length && !up.length) console.log("  lower the baseline: node tools/old-readers.mjs --update");
  warnStale();
  console.log(up.length ? "\nold readers: a file reads the old firm traits more than it did" : `old readers: ok — ${total} (baseline ${baseline.total}) in ${sortedFiles.length} files, ${allowedSites.length} recorded false positives`);
  process.exit(up.length ? 1 : 0);
}

console.log("# Old readers — code that still reads the old firm traits (step 10 ratchet)\n");
console.log("| file | readers |\n|---|---|");
for (const [f, n] of sortedFiles) console.log(`| ${f} | ${n} |`);
console.log("\n| name | readers |\n|---|---|");
for (const [k, n] of Object.entries(perName).sort((a, b) => b[1] - a[1])) console.log(`| \`${k}\` | ${n} |`);
console.log(`\n**${total}** old readers in ${sortedFiles.length} files; ${allowedSites.length} recorded false positives (--allowed).`);
if (baseline) console.log(`Baseline: ${baseline.total}.`);
warnStale();
