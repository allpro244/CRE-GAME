// THE GAME STATE'S TYPES, IN RUST (RUST_PORT_PLAN.md phase 2).
//
// Reads src/engine/types.ts with the TypeScript compiler and writes every type
// GameState reaches as a Rust type (engine-rs/src/state/types.rs):
//
//   object type          -> struct (fields named as in TypeScript; serde)
//   `x?: T`, `T | undefined` -> Option<T>, absent when None
//   `T | null`           -> Nullable<T> (null kept apart from absent)
//   number               -> JsNum (an f64 that reads and writes JSON's null as NaN, as JSON.stringify does)
//   string-literal union -> enum, one variant a literal
//   Record / index signature -> JsMap<T> (keys in the order JavaScript keeps them)
//   array, tuple         -> Vec<T>, tuple
//   typed array          -> TypedArray (as the state's JSON carries it: {__ta, b64})
//   anything else (a union of objects, unknown) -> serde_json::Value, counted
//
//   node tools/rs-types.mjs          write engine-rs/src/state/types.rs
//   node tools/rs-types.mjs --check  fail if the file is not what types.ts gives
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(join(ROOT, "package.json"))("typescript");
const OUT = join(ROOT, "engine-rs/src/state/types.rs");

const cfg = ts.getParsedCommandLineOfConfigFile(join(ROOT, "tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
const prog = ts.createProgram([join(ROOT, "src/engine/types.ts")], cfg.options);
const ch = prog.getTypeChecker();
const sf = prog.getSourceFile(join(ROOT, "src/engine/types.ts"));
const decl = sf.statements.find((d) => ts.isInterfaceDeclaration(d) && d.name.text === "GameState");
const ROOT_TYPE = ch.getTypeAtLocation(decl.name);

const KEYWORDS = new Set(("as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try gen").split(" "));
const field = (n) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? (KEYWORDS.has(n) ? `r#${n}` : n) : null);
const pascal = (s) => s.replace(/(^|[^A-Za-z0-9])([A-Za-z0-9])/g, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, "");

// WHERE THE GAME PUTS IN A FIELD MORE THAN ITS TYPE SAYS, on purpose: the
// Rust type it is read as, by "Interface.field". Each says why in types.ts.
const OVERRIDES = {
  // a lot cleared to dirt: class "land", written through a cast (casualty.ts, dev.ts)
  "BuiltOverride.class": "BuiltClassOrLand",
};
const OVERRIDE_ITEMS = [`#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum BuiltClassOrLand {
    #[serde(rename = "industrial")] Industrial,
    #[serde(rename = "land")] Land,
    #[serde(rename = "multifamily")] Multifamily,
    #[serde(rename = "office")] Office,
    #[serde(rename = "retail")] Retail,
}
impl BuiltClassOrLand {
    pub fn as_str(&self) -> &'static str {
        match self {
            BuiltClassOrLand::Industrial => "industrial",
            BuiltClassOrLand::Land => "land",
            BuiltClassOrLand::Multifamily => "multifamily",
            BuiltClassOrLand::Office => "office",
            BuiltClassOrLand::Retail => "retail",
        }
    }
    /// The member a JavaScript string names.
    pub fn from_js(v: &str) -> Option<Self> {
        match v {
            "industrial" => Some(BuiltClassOrLand::Industrial),
            "land" => Some(BuiltClassOrLand::Land),
            "multifamily" => Some(BuiltClassOrLand::Multifamily),
            "office" => Some(BuiltClassOrLand::Office),
            "retail" => Some(BuiltClassOrLand::Retail),
            _ => None,
        }
    }
}`];
const items = [];            // generated Rust items, in order
const named = new Map();     // type id -> Rust name
const usedNames = new Set(["JsNum", "JsMap", "Nullable", "TypedArray", "Value", "GameState"]);
const fallbacks = [];        // where a Value stands in
function nameFor(t, hint) {
  const sym = t.aliasSymbol ?? t.symbol;
  let base = sym && !["__type", "__object", "Object"].includes(sym.name) ? sym.name : pascal(hint);
  if (t === ROOT_TYPE) base = "GameState";
  else if (usedNames.has(base)) { let i = 2; while (usedNames.has(base + i)) i++; base = base + i; }
  usedNames.add(base);
  return base;
}

const isNullish = (x) => x.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void);
const TYPED = /^(Float64|Float32|Int32|Int16|Int8|Uint32|Uint16|Uint8|Uint8Clamped)Array$/;

/** The Rust type of `t`; `hint` names anything anonymous. */
function rust(t, hint, where) {
  if (t.flags & ts.TypeFlags.Union) {
    const parts = t.types.filter((x) => !isNullish(x));
    const hasNull = t.types.some((x) => x.flags & ts.TypeFlags.Null);
    let inner;
    if (parts.length === 0) inner = "Value";
    else if (parts.every((x) => x.flags & ts.TypeFlags.BooleanLiteral)) inner = "bool";
    else if (parts.length === 1) inner = rust(parts[0], hint, where);
    else if (parts.every((x) => x.flags & ts.TypeFlags.StringLiteral)) inner = literalEnum(t, parts, hint);
    else if (parts.every((x) => x.flags & (ts.TypeFlags.NumberLiteral | ts.TypeFlags.Number))) inner = "JsNum";
    else if (parts.every((x) => x.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.String))) inner = "String";
    else if (parts.every((x) => x.flags & (ts.TypeFlags.BooleanLiteral | ts.TypeFlags.Boolean))) inner = "bool";
    else { fallbacks.push(`${where}: ${ch.typeToString(t).slice(0, 80)}`); inner = "Value"; }
    return hasNull ? `Nullable<${inner}>` : inner;
  }
  if (t.flags & ts.TypeFlags.Intersection) {
    if (ch.getPropertiesOfType(t).length) return struct(t, hint, where);
    fallbacks.push(`${where}: ${ch.typeToString(t).slice(0, 80)}`); return "Value";
  }
  if (t.flags & (ts.TypeFlags.Number | ts.TypeFlags.NumberLiteral)) return "JsNum";
  if (t.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) return "String";
  if (t.flags & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLiteral)) return "bool";
  if (t.flags & ts.TypeFlags.Object) {
    if (ch.isArrayType(t)) return `Vec<${rust(ch.getTypeArguments(t)[0], hint + "Item", where + "[]")}>`;
    if (ch.isTupleType(t)) {
      const args = ch.getTypeArguments(t).map((a, i) => rust(a, hint + "T" + i, `${where}[${i}]`));
      return `(${args.join(", ")}${args.length === 1 ? "," : ""})`;
    }
    if (TYPED.test(t.symbol?.name ?? "")) return "TypedArray";
    return struct(t, hint, where);
  }
  fallbacks.push(`${where}: ${ch.typeToString(t).slice(0, 80)}`);
  return "Value";
}

function literalEnum(t, parts, hint) {
  const key = t.id;
  if (named.has(key)) return named.get(key);
  const name = nameFor(t, hint);
  named.set(key, name);
  const vs = parts.map((p) => p.value).sort();
  const lines = [`#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]`, `pub enum ${name} {`];
  const seen = new Set(), arms = [];
  for (const v of vs) {
    let id = pascal(String(v)) || "Empty";
    if (/^[0-9]/.test(id)) id = "V" + id;
    while (seen.has(id)) id += "_";
    seen.add(id);
    lines.push(`    #[serde(rename = ${JSON.stringify(v)})] ${id},`);
    arms.push(`            ${name}::${id} => ${JSON.stringify(String(v))},`);
  }
  lines.push("}");
  // the string the state holds, as JavaScript reads it
  const back = arms.map((a) => a.replace(/^ {12}(\S+) => (".*"),$/, "            $2 => Some($1),"));
  lines.push(`impl ${name} {`, `    pub fn as_str(&self) -> &'static str {`, `        match self {`, ...arms, `        }`, `    }`,
    `    /// The member a JavaScript string names.`, `    pub fn from_js(v: &str) -> Option<Self> {`, `        match v {`, ...back, `            _ => None,`, `        }`, `    }`, `}`);
  items.push(lines.join("\n"));
  return name;
}

/** A mapped type: Record<K, V>, Partial<Record<K, V>> and the like. */
const isMapped = (t) => !!(t.objectFlags & ts.ObjectFlags.Mapped) || ["Record", "Partial", "Required", "Readonly"].includes(t.aliasSymbol?.name);
let mapped = 0;
function struct(t, hint, where) {
  const key = t.id;
  if (named.has(key)) return named.get(key);
  const props = ch.getPropertiesOfType(t);
  const idx = ch.getIndexInfosOfType(t);
  if (idx.length && !props.length) {
    return `JsMap<${rust(idx[0].type, hint + "Entry", where + "{}")}>`;
  }
  if (idx.length) { fallbacks.push(`${where}: an object with both fields and an index signature`); return "Value"; }
  // A RECORD OVER A UNION OF KEYS (Record<BuiltClass, X>, Partial<...>) is a
  // map, not a struct: the engine walks its keys (Object.keys, for...in), and
  // a JavaScript object keeps them in the order they were set, which a
  // struct's fixed field order would lose. Every field one type: a JsMap.
  if (isMapped(t) && props.length) {
    const types = props.map((p) => ch.getNonNullableType(ch.getTypeOfSymbol(p)));
    if (types.every((x) => x === types[0])) { mapped++; return `JsMap<${rust(types[0], hint + "Entry", where + "{}")}>`; }
  }
  const name = nameFor(t, hint);
  named.set(key, name);
  const lines = [];
  const at = items.length;
  items.push(null);  // placeholder: nested types are pushed while this one is built
  lines.push(`#[derive(Clone, Debug, Serialize, Deserialize)]`, `#[allow(non_snake_case)]`, `pub struct ${name} {`);
  for (const p of props) {
    const js = p.name;
    const pt = ch.getTypeOfSymbol(p);
    const optional = (p.flags & ts.SymbolFlags.Optional) || (pt.flags & ts.TypeFlags.Union && pt.types.some((x) => x.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)));
    const ov = OVERRIDES[`${t.symbol?.name}.${js}`];
    let ty = ov ?? rust(pt, name + pascal(js), `${where}.${js}`);
    const id = field(js);
    const attrs = [];
    if (!id) attrs.push(`rename = ${JSON.stringify(js)}`);
    if (optional) {
      // `x?: T | null`: a stored null stays null (serde reads null into an Option as absent)
      // `x?: T` with no null: a stored null is refused (opt_strict), not quietly read as absent
      const keepNull = `, deserialize_with = "crate::state::${ty.startsWith("Nullable<") ? "opt_nullable" : "opt_strict"}"`;
      ty = `Option<${ty}>`; attrs.push(`default, skip_serializing_if = "Option::is_none"${keepNull}`);
    }
    const rid = id ?? "f_" + pascal(js);
    lines.push(`    ${attrs.length ? `#[serde(${attrs.join(", ")})] ` : ""}pub ${rid}: ${ty},`);
  }
  lines.push("}");
  items[at] = lines.join("\n");
  return name;
}

// --audit <state.json>: walks a state's JSON against the same types and lists
// every value the typed state would refuse or lose, by kind (map keys and
// indices as *), instead of stopping at the first as serde does.
const AUDIT = process.argv.indexOf("--audit");
if (AUDIT > 0) {
  const state = JSON.parse(readFileSync(process.argv[AUDIT + 1], "utf8"));
  const kinds = new Map();
  // `path` names the value; `kp` is its kind: map keys and indices as *
  let kp = "$";
  const note = (path, what) => {
    const k = kp + "  " + what.replace(/: .*/, "");
    const e = kinds.get(k); if (e) e.n++; else kinds.set(k, { n: 1, ex: `${path}: ${what}` });
  };
  const at = (k, f) => { const was = kp; kp = was + k; try { f(); } finally { kp = was; } };
  const show = (v) => { const s = JSON.stringify(v); return s && s.length > 70 ? s.slice(0, 70) + "…" : s; };
  const walk = (t, v, path) => {
    if (t.flags & ts.TypeFlags.Union) {
      const parts = t.types;
      if (v === null) { if (!parts.some((x) => x.flags & ts.TypeFlags.Null)) note(path, parts.some((x) => x.flags & (ts.TypeFlags.Number | ts.TypeFlags.NumberLiteral)) ? "null for a number (NaN or an infinity, which JSON writes as null)" : "null where the type has no null"); return; }
      const non = parts.filter((x) => !isNullish(x));
      if (non.every((x) => x.flags & ts.TypeFlags.StringLiteral)) { if (!non.some((x) => x.value === v)) note(path, `not one of the literals: ${show(v)}`); return; }
      if (non.length === 1) return walk(non[0], v, path);
      // a union of several: accept the first part it fits without a note
      for (const p of non) { const before = kinds.size; const saved = new Map([...kinds].map(([k, e]) => [k, { ...e }])); walk(p, v, path); if (kinds.size === before && [...kinds].every(([k, e]) => saved.get(k)?.n === e.n)) return; kinds.clear(); for (const [k, e] of saved) kinds.set(k, e); }
      note(path, `fits no part of ${ch.typeToString(t).slice(0, 50)}: ${show(v)}`);
      return;
    }
    if (v === null) { note(path, t.flags & (ts.TypeFlags.Number | ts.TypeFlags.NumberLiteral) ? "null for a number (NaN or an infinity, which JSON writes as null)" : "null where the type has no null"); return; }
    if (t.flags & (ts.TypeFlags.Number | ts.TypeFlags.NumberLiteral)) { if (typeof v !== "number") note(path, `not a number: ${show(v)}`); return; }
    if (t.flags & ts.TypeFlags.StringLiteral) { if (v !== t.value) note(path, `not the literal ${t.value}: ${show(v)}`); return; }
    if (t.flags & ts.TypeFlags.String) { if (typeof v !== "string") note(path, `not a string: ${show(v)}`); return; }
    if (t.flags & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLiteral)) { if (typeof v !== "boolean") note(path, `not a boolean: ${show(v)}`); return; }
    if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
    if (t.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) {
      if (t.flags & ts.TypeFlags.Object && ch.isArrayType(t)) { if (!Array.isArray(v)) { note(path, `not an array: ${show(v)}`); return; } const it = ch.getTypeArguments(t)[0]; at("[*]", () => v.forEach((x, i) => walk(it, x, `${path}[${i}]`))); return; }
      if (t.flags & ts.TypeFlags.Object && ch.isTupleType(t)) { if (!Array.isArray(v)) { note(path, `not a tuple: ${show(v)}`); return; } ch.getTypeArguments(t).forEach((a, i) => at(`[${i}]`, () => walk(a, v[i], `${path}[${i}]`))); return; }
      if (TYPED.test(t.symbol?.name ?? "")) return;
      if (typeof v !== "object" || Array.isArray(v)) { note(path, `not an object: ${show(v)}`); return; }
      const props = ch.getPropertiesOfType(t);
      const idx = ch.getIndexInfosOfType(t);
      if (isMapped(t) && props.length && !idx.length) {
        const types = props.map((p) => ch.getNonNullableType(ch.getTypeOfSymbol(p)));
        if (types.every((x) => x === types[0])) {
          const names = new Set(props.map((p) => p.name));
          at(".*", () => { for (const k of Object.keys(v)) { if (!names.has(k)) note(`${path}.${k}`, `a key the record does not have: ${k}`); else if (v[k] !== undefined) walk(types[0], v[k], `${path}.${k}`); } });
          return;
        }
      }
      if (idx.length && !props.length) { at(".*", () => { for (const k of Object.keys(v)) walk(idx[0].type, v[k], `${path}.${k}`); }); return; }
      const names = new Set(props.map((p) => p.name));
      for (const k of Object.keys(v)) if (!names.has(k)) at("." + k, () => note(path + "." + k, `not in types.ts: ${show(v[k])}`));
      for (const p of props) {
        const pt = ch.getTypeOfSymbol(p);
        if (OVERRIDES[`${t.symbol?.name}.${p.name}`] === "BuiltClassOrLand" && v[p.name] === "land") continue;
        const optional = (p.flags & ts.SymbolFlags.Optional) || (pt.flags & ts.TypeFlags.Union && pt.types.some((x) => x.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)));
        at("." + p.name, () => {
          if (!(p.name in v)) { if (!optional) note(`${path}.${p.name}`, "missing, and not optional in types.ts"); return; }
          walk(pt, v[p.name], `${path}.${p.name}`);
        });
      }
      return;
    }
  };
  walk(ROOT_TYPE, state, "$");
  // a number JSON wrote as null is carried (JsNum reads it as NaN): listed, not a fault
  const all = [...kinds].sort((a, b) => b[1].n - a[1].n);
  const rows = all.filter(([k]) => !k.includes("null for a number"));
  const nums = all.filter(([k]) => k.includes("null for a number"));
  console.log(`rs-types --audit: ${rows.reduce((a, [, e]) => a + e.n, 0)} value(s) of ${rows.length} kind(s) the typed state would refuse or lose`);
  for (const [k, e] of rows) console.log(`${String(e.n).padStart(7)}  ${k}\n         e.g. ${e.ex}`);
  if (nums.length) console.log(`carried as NaN (JSON wrote NaN or an infinity as null): ${nums.map(([k, e]) => `${k.split("  ")[0]} (${e.n})`).join(", ")}`);
  process.exit(rows.length ? 1 : 0);
}

rust(ROOT_TYPE, "GameState", "GameState");
// THE PARCEL TABLE (src/data/types.ts ParcelRecord): the city's lots, which
// the month's steps read through resolveRec (value.ts) next to the state.
{
  const psf = prog.getSourceFile(join(ROOT, "src/data/types.ts"));
  const pd = psf.statements.find((d) => ts.isInterfaceDeclaration(d) && d.name.text === "ParcelRecord");
  rust(ch.getTypeAtLocation(pd.name), "ParcelRecord", "ParcelRecord");
}
const header = `// GENERATED by tools/rs-types.mjs from src/engine/types.ts: do not edit.
// The game state's types (RUST_PORT_PLAN.md phase 2). ${named.size} types;
// ${mapped} records over a union of keys read as maps (their key order kept);
// ${fallbacks.length} places a serde_json::Value stands in:
${fallbacks.map((f) => `//   ${f}`).join("\n")}
#![allow(clippy::all, dead_code, non_camel_case_types)]
use serde::{Deserialize, Serialize};
use serde_json::Value;
use super::{JsMap, JsNum, Nullable, TypedArray};
`;
const text = header + "\n" + [...OVERRIDE_ITEMS, ...items.filter(Boolean)].join("\n\n") + "\n";
if (process.argv.includes("--check")) {
  let was = "";
  try { was = readFileSync(OUT, "utf8"); } catch { /* none yet */ }
  if (was !== text) { console.error("rs-types: engine-rs/src/state/types.rs is not what types.ts gives: run node tools/rs-types.mjs"); process.exit(1); }
  console.log(`rs-types: engine-rs/src/state/types.rs matches types.ts (${named.size} types, ${fallbacks.length} Value)`);
} else {
  writeFileSync(OUT, text);
  console.log(`rs-types: ${named.size} types -> engine-rs/src/state/types.rs (${text.split("\n").length} lines); ${fallbacks.length} Value:`);
  for (const f of fallbacks) console.log("  " + f);
}
