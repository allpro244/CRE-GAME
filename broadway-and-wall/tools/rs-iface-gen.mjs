#!/usr/bin/env node
// THE INTERFACE SWITCH'S WRAPPERS (RUST_PORT_PLAN.md, the interface switch): writes src/iface/gen/<module>.ts for
// each engine module the interface imports a Rust-answered function from. RUST ONLY (TS_RETIRE_PLAN.md step 5):
// a wrapper imports no TypeScript function; it is `via(name, spec)` (src/iface/runtime.ts), which asks the Rust
// engine (the native engine on the desktop, the typed WebAssembly build in tests and under `?iface=rs`) and, with no
// engine or no answer, gives the spec's safe empty value (`none`, made here from the return type) or, for an action,
// the state unchanged. Each file also re-exports its module's types (src/shared/types/engine/<module>.d.ts), so the
// app imports a module's calls and types from one place: `@/iface/gen/<module>`.
//
// Each wrapped function's spec (what its arguments are, what it returns) is read from its declared signature
// (src/shared/types/engine/<module>.d.ts) with the compiler's checker, not written by hand:
//   arguments: (HAND only: "part:k1,k2" sends those fields of an earlier state) the first GameState "state" (a second one crosses as "json"), ParcelTable "parcels", Adjacency "adj",
//              Econ "econ", ParcelRecord "rec" (also a parameter named rec that a ParcelRecord can be passed to: the
//              engine's `rec: { bldgArea; floors }` subsets), Holding "holding", Tenant "tenant", a string named bbl
//              "bbl" (Rust's arm takes the lot once); in HAND, "derived" (a cache of the state the arm rebuilds: not
//              sent) and "unsent" (an argument the arm does not take: a call passing one answers in TypeScript); any other type "json" (a function, Map, Set or class instance
//              stops the run).
//   return:    GameState "state" (a setter), an object with `s: GameState` "act", anything else "read".
// HAND below holds the exceptions, each with its reason; a function listed there with `skip` is not wrapped.
//
//   node tools/rs-iface-gen.mjs           (write src/iface/gen/)
//   node tools/rs-iface-gen.mjs --check   (CI: fail only on a wrapper whose Rust arm is gone; an arm with no wrapper
//                                          yet falls through to TypeScript and is counted, not failed, so a new arm
//                                          needs no regeneration: the merge trains regenerate gen/)
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP, SRC, interfaceCalls, rustArms } from "./lib/rs-iface-lists.mjs";

const GEN = join(SRC, "iface", "gen");
const CHECK = process.argv.includes("--check");

/** Exceptions to what the signature says: "module:name" -> { skip?: reason, args?: [...], ret?: ... }. */
const HAND = {
  // the TypeScript call passes a Map, Set or function the Rust arm builds for itself from the state: they answer in
  // TypeScript until each wrapper drops that argument (the arms are proven by test/rs-action.mjs either way)
  // an optional cache the TypeScript call may pass and the Rust arm builds for itself from the held state (`kids`:
  // childrenIndex(s); `building`: the town's open city jobs): not sent, and a call that passes one answers in
  // TypeScript ("unsent", as the Build desk's #1488 had it: nothing is assumed about a cache handed in)
  "actions:siteDeeds": { args: ["state", "bbl", "unsent"] },
  "actions:siteLotArea": { args: ["state", "parcels", "bbl", "unsent"] },
  "buybox:isOpenSite": { args: ["state", "parcels", "bbl", "unsent"] },
  // occOf (a caller's own occupancy by use) is a function: Rust's arm does not take it ([bbl, condition, stabilised,
  // condIdx]), so a call that passes one answers in TypeScript
  "value:noiLines": { args: ["rec", "econ", "json", "json", "json", "unsent"] },
  // arms that keep econ's place in their arguments: leaseUpMonthsOf reads from position 1 ("econslot": the state's
  // own econ, sent as an empty place)
  "proforma:leaseUpMonthsOf": { args: ["econslot", "json", "json", "json", "json", "json"] },
  // READS THAT TAKE A FEW FIELDS OF THE ECONOMY (`econ: { indexRate: number }`): only those fields cross. Sent as
  // "json" the whole economy did: 5.6 MB a call at Great City, written out again on every render (it is the cache's
  // key), which held the page for seconds on Capital, Lenders and City. The fields are the ones the arm reads.
  "market:shortIndexOf": { args: ["part:shortIndex,indexRate"] },
  "types:sweepApy": { args: ["part:nat.policy"] },
  "lenders:depositApy": { args: ["part:nat.policy", "json"] },
  "lenders:lenderHealth": { args: ["json", "part:creditIdx,nat.creditNat"] },
  "debt:payOffDue": { args: ["json", "json", "part:indexRate,shortIndex"] },
  "debt:prepayPenalty": { args: ["json", "json", "part:indexRate,shortIndex"] },
  "dev:classBuildCostPsf": { args: ["part:costIdx", "json"] },
  "dev:takeoutRead": { args: ["part:indexRate", "json", "json"] },
  "value:grossTaxYr": { args: ["rec", "holding", "part:taxMult,m"] },
  // a lender's or a desk's own arms take it by name (most lender reads take the lender whole, as JSON)
  "workout:deskCondition": { args: ["lender"] },
  "debt:nameLimit": { args: ["lender"] },
  "debt:lenderRoom": { args: ["lender"] },
  "pricing:costFloor": { args: ["deskpx", "json", "json"] },
  // a firm crosses as its id (the arms find it in the held state's rivals)
  "rivals:assetGrade": { args: ["rival", "rec"] },
  "rivals:rivalCondition": { args: ["rival"] },
  "rivals:markRival": { args: ["state", "parcels", "rival"] },
  "firmCard:beliefRows": { args: ["state", "rival"] },
  "firmCard:cardLines": { args: ["state", "rival"] },
  // latestPlan's arm takes whether the town was given (its plans' addresses), then the firm
  // the arm takes the job's place in the state's cityJobs (queries.rs), not the job
  "jobTrouble:jobTrouble": { args: ["state", "index:cityJobs"] },
  "firmCard:latestPlan": { args: ["state", "flag", "rival"] },
  "rivals:positionOf": { args: ["state", "flag", "rival"] },
  "storyline:labelOf": { args: ["state", "rival"] },
  "firmMind:mindOf": { args: ["state", "rival"] },
  // rivalEquity's mark is markRival(s, parcels, r), which the arm takes again from the firm
  "standing:rivalEquity": { args: ["derived", "rival"] },
  // a state parameter typed by its parts, not GameState
  "value:siteAtWork": { args: ["state", "bbl"] },
  // the earlier state first, then the state; of the earlier state only the fields the read compares cross
  // (the whole state is ~35 MB of text on a Great City, and the page's WebAssembly never gives back what it grows
  // by to read one; actions/stories.rs earlier_part)
  "standing:periodRecap": { args: ["part:month,cash,nwHistory,delivered", "state"] },
  "storyline:beatsBetween": { args: ["part:rivals,cityJobs", "state"] },
  "cycleDigest:deliveriesThisMonth": { args: ["part:developments", "state"] },
  "cycleDigest:cityDeliveriesThisMonth": { args: ["part:cityJobs", "state"] },
  "cycleDigest:cycleDigest": { args: ["state", "part:econ.capRate,econ.cityVac,econ.indexRate"] },
  // newGoal's arm takes whether a state was given
  "goals:newGoal": { args: ["json", "json", "flag"] },
  // a listing as its bbl, a holder's name, a building's condition index, a row of the books by its place
  "acquire:lastMonthOf": { args: ["state", "listing"] },
  "owners:coldRefuseMsg": { args: ["field:name"] },
  "value:buildingScore": { args: ["rec", "field:condIdx", "state"] },
  // its arm reads the quote afresh from the firm's id (the screen's quote is takePrivateQuote on the same state)
  "takeprivate:takePrivateTerms": { args: ["state", "parcels", "field:firmId", "json", "json"] },
  "books:pnlView": { args: ["state", "index:pnl"] },
  // views.rs reads the fund and the month from the held state, and takes a balance snapshot or an exchange by its
  // place in the state's list: the wrappers sent the objects whole, which the arms read as a number (a wrong answer
  // from the native reads cache, test/native-reads.mjs)
  "books:balanceSnapshotView": { args: ["index:balanceHistory"] },
  "actions:exchangeTaxAtRisk": { args: ["index:exchanges"] },
  "fund:waterfall": { args: ["is:fund", "json"] },
  "fund:gpInterestInFund": { args: ["is:fund", "json"] },
  "fund:fundDeployment": { args: ["is:fund", "is:month"] },
  "fund:lpWouldEndPeriod": { args: ["is:fund", "is:month"] },
  "fund:fundAdvanceCap": { args: ["is:fund"] },
  // city.rs takes the budget lines by their name in econ.gov, and the government itself from the held state
  "citygov:revTotal": { args: ["key:econ.gov"] },
  "citygov:opSpend": { args: ["key:econ.gov"] },
  "citygov:cityDebt": { args: ["is:econ.gov", "json"] },
  "books:booksMonthAsYear": { args: ["index:booksMonthly"] },
  // the arm reads as the player: "you" accepts only the player's own street reader (another reader answers in TypeScript)
  "plans:ownReadOf": { args: ["state", "you", "rec", "bbl", "json", "json", "json", "unsent"] },
  // bestPlan's firm by id, its view and options not taken
  "plans:bestPlan": { args: ["state", "parcels", "rival", "rec", "unsent", "unsent"] },
  // answers JSON cannot carry: Infinity or NaN in the answer, a typed array, Maps
  // `worst` is a min over the year's signings, Infinity when there are none (every signing's ne is finite), which
  // JSON writes as null: the switch reads that null back as Infinity (runtime.ts Spec.inf)
  "leasing:autoLeaseYear": { inf: ["worst"] },
  // Maps: the arm writes the books as [id, deeds] pairs and the firms as their ids; the switch rebuilds both
  "ownership:ownerIndex": { post: "ownerIndex" },
  // capAtAsk is a function: the switch makes one that asks the arm again for each ask (its arm takes the ask after the deeds)
  "portfolio:portfolioQuote": { post: "portfolioQuote" },
  // blockKey's arm reads the record itself (its district and block), not a lot to resolve
  "space:blockKey": { args: ["json"] },
  // its parameter is `{ recovery?, net? }`, not Tenant; Rust's arm takes the tenant as its deed's bbl and its index
  // on the roll (queries.rs), which the switch finds by identity in the held state
  "value:recoveryOf": { args: ["tenant"] },
  // ownPaper (the roll its owner discloses): Rust's arm does not take it (queries.rs: [bbl, price]), so a call that
  // passes one answers in TypeScript
  "value:inPlace": { args: ["rec", "state", "bbl", "json", "unsent"] },
};

const { kind, used } = interfaceCalls();
const arms = rustArms();
const wrapped = [...used.keys()].filter((k) => kind.get(k) === "fn" && arms.has(k.split(":")[1])).sort();
// an exception for a function the switch does not wrap is a misnamed one (module:name), not a harmless extra
{
  const stray = Object.keys(HAND).filter((k) => !wrapped.includes(k));
  if (stray.length) { console.error(`rs-iface-gen: HAND names functions the switch does not wrap: ${stray.join(", ")}`); process.exit(1); }
}
// one arm answers one name: two engine modules exporting a wrapped name would send both to it
{
  const by = new Map();
  for (const k of wrapped) { const n = k.split(":")[1]; by.set(n, [...(by.get(n) ?? []), k]); }
  const two = [...by.values()].filter((v) => v.length > 1);
  if (two.length) { console.error(`rs-iface-gen: one Rust arm, two engine functions: ${two.map((v) => v.join(" & ")).join("; ")} (name one in HAND)`); process.exit(1); }
}

if (CHECK) {
  const onDisk = !existsSync(GEN) ? [] : readdirSync(GEN, { recursive: true }).filter((p) => String(p).endsWith(".ts"));
  const have = onDisk.flatMap((p) => [...readFileSync(join(GEN, String(p)), "utf8").matchAll(/^export const (\w+):/gm)].map((m) => m[1]));
  const gone = have.filter((n) => !arms.has(n));
  const notYet = wrapped.filter((k) => !have.includes(k.split(":")[1]));
  if (gone.length) { console.error(`rs-iface-gen: wrappers whose Rust arm is gone: ${gone.join(", ")} (node tools/rs-iface-gen.mjs)`); process.exit(1); }
  console.log(`rs-iface-gen: ${have.length} wrappers, each with its Rust arm; ${notYet.length} arms not yet wrapped (they answer in TypeScript until gen/ is regenerated)`);
  process.exit(0);
}

const ts = (await import("typescript")).default;
const DECL = join(SRC, "shared", "types", "engine");
const fileOf = (mod) => join(DECL, mod + ".d.ts");
const mods = [...new Set(wrapped.map((k) => k.split(":")[0]))];
const program = ts.createProgram([...mods.map(fileOf), join(SRC, "data", "types.ts")], {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true, skipLibCheck: true, noEmit: true, resolveJsonModule: true, jsx: ts.JsxEmit.ReactJSX,
  baseUrl: APP, paths: { "@/*": ["./src/*"] }, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
});
const checker = program.getTypeChecker();
const dataTypes = program.getSourceFile(join(SRC, "data", "types.ts"));
const tableType = checker.getDeclaredTypeOfSymbol(checker.getExportsOfModule(checker.getSymbolAtLocation(dataTypes)).find((s) => s.getName() === "ParcelTable"));
const recType = checker.getDeclaredTypeOfSymbol(checker.getExportsOfModule(checker.getSymbolAtLocation(dataTypes)).find((s) => s.getName() === "ParcelRecord"));

const NAMED = { GameState: "state", ParcelTable: "parcels", Adjacency: "adj", Econ: "econ", ParcelRecord: "rec", Holding: "holding", Tenant: "tenant" };
/** A type's alias or interface name, with null and undefined stripped from a union. */
function named(t) {
  const parts = t.isUnion() ? t.types.filter((u) => !(u.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null))) : [t];
  if (parts.length !== 1) return null;
  const p = parts[0];
  return (p.aliasSymbol ?? p.getSymbol())?.getName() ?? null;
}
/** Why a type cannot cross as JSON, or null. */
function notJson(t, seen = new Set()) {
  if (seen.has(t)) return null;
  seen.add(t);
  if (t.isUnion() || t.isIntersection()) { for (const u of t.types) { const w = notJson(u, seen); if (w) return w; } return null; }
  if (t.getCallSignatures().length) return "a function";
  const n = t.getSymbol()?.getName();
  if (["Map", "Set", "WeakMap", "WeakSet", "Date", "Promise"].includes(n)) return `a ${n}`;
  if (t.getSymbol()?.flags & ts.SymbolFlags.Class) return `a class instance (${n})`;
  return null;
}

/**
 * A SAFE EMPTY ANSWER for a read no engine answered: the return type's zero (0, "", false, [], an object of its
 * required fields' zeros, the first literal of a union of literals), null or undefined where the type allows it.
 * Null when there is none worth giving (a function, a Map, a value too deep or too large): the call then throws.
 */
function zeroOf(t, depth = 0, seen = new Set()) {
  const F = ts.TypeFlags;
  if (t.flags & (F.Any | F.Unknown | F.Void | F.Undefined)) return { v: undefined };
  if (t.flags & F.Null) return { v: null };
  if (t.isUnion()) {
    if (t.types.some((u) => u.flags & (F.Undefined | F.Void))) return { v: undefined };
    if (t.types.some((u) => u.flags & F.Null)) return { v: null };
    if (t.flags & F.Boolean || t.types.every((u) => u.flags & F.BooleanLiteral)) return { v: false };
    for (const u of t.types) { const z = zeroOf(u, depth, seen); if (z) return z; }
    return null;
  }
  if (t.flags & (F.Number | F.NumberLike)) return { v: t.isNumberLiteral?.() ? t.value : 0 };
  if (t.flags & F.StringLiteral) return { v: t.value };
  if (t.flags & (F.String | F.TemplateLiteral | F.StringMapping)) return { v: "" };
  if (t.flags & (F.Boolean | F.BooleanLiteral)) return { v: t.flags & F.BooleanLiteral ? t.intrinsicName === "true" : false };
  if (t.flags & F.BigIntLike) return null;
  if (checker.isArrayType(t)) return { v: [] };
  if (checker.isTupleType(t)) {
    const out = [];
    for (const e of checker.getTypeArguments(t)) { const z = zeroOf(e, depth + 1, seen); if (!z) return null; out.push(z.v ?? null); }
    return { v: out };
  }
  if (!(t.flags & F.Object) || t.getCallSignatures().length || notJson(t)) return null;
  // a whole game state is no empty answer (a save resumed into an empty state would be a game)
  if (named(t) === "GameState") return null;
  if (depth > 6 || seen.has(t)) return { v: null };
  seen.add(t);
  // an index signature alone (Record<string, X>): an empty record
  const out = {};
  for (const p of t.getProperties()) {
    if (p.flags & ts.SymbolFlags.Optional) continue;
    const pt = checker.getTypeOfSymbol(p);
    const z = zeroOf(pt, depth + 1, seen);
    if (!z) { seen.delete(t); return null; }
    if (z.v !== undefined) out[p.getName()] = z.v;
  }
  seen.delete(t);
  return { v: out };
}

const specs = new Map(); // module -> [[name, spec]]
const problems = [];
for (const key of wrapped) {
  const [mod, name] = key.split(":");
  const hand = HAND[key] ?? {};
  if (hand.skip) continue;
  const sf = program.getSourceFile(fileOf(mod));
  const sym = checker.getExportsOfModule(checker.getSymbolAtLocation(sf)).find((s) => s.getName() === name);
  if (!sym) { problems.push(`${key}: not found`); continue; }
  const sigs = checker.getTypeOfSymbolAtLocation(sym, sf).getCallSignatures();
  if (sigs.length !== 1) { problems.push(`${key}: ${sigs.length} signatures (name it in HAND)`); continue; }
  const sig = sigs[0];
  let states = 0;
  // each parameter by name and type; a rest tuple (`...a: Parameters<typeof refinanceUncapped>`, the capped
  // wrappers) is its elements, by their labels: read as one parameter, the whole state crossed as the first argument
  const params = sig.getParameters().flatMap((p) => {
    const t = checker.getTypeOfSymbolAtLocation(p, sf);
    if (!p.valueDeclaration?.dotDotDotToken) return [{ name: p.getName(), t }];
    if (!checker.isTupleType(t)) { problems.push(`${key}: rest parameter ${p.getName()} is not a tuple (name it in HAND)`); return []; }
    const labels = t.target.labeledElementDeclarations ?? [];
    return checker.getTypeArguments(t).map((e, i) => ({ name: labels[i]?.name?.getText() ?? `${p.getName()}${i}`, t: e }));
  });
  // two states (an earlier and a later one): which is the game's own the signature cannot say, so HAND must (the
  // first was taken as the state, and deliveriesThisMonth(prev, next) held last month's state at every call)
  if (!hand.args && params.filter(({ t }) => named(t) === "GameState").length > 1) problems.push(`${key}: two GameState parameters (name which is the state in HAND)`);
  const args = hand.args ?? params.map(({ name: pn, t }) => {
    let k = NAMED[named(t)];
    if (k === "state" && states++) k = "json";
    if (!k && /^rec/i.test(pn) && checker.isTypeAssignableTo(recType, t)) k = "rec";
    // the town by another name (`parcels: Record<string, ParcelRecord>`: value.ts resolveRec)
    if (!k && pn === "parcels" && checker.isTypeAssignableTo(tableType, t)) k = "parcels";
    if (!k && pn === "bbl" && t.flags & ts.TypeFlags.String) k = "bbl";
    if (k) return k;
    const w = notJson(t);
    if (w) problems.push(`${key}: parameter ${pn} is ${w}`);
    return "json";
  });
  let ret = hand.ret;
  if (!ret) {
    const r = sig.getReturnType();
    const sProp = r.getProperty?.("s");
    ret = named(r) === "GameState" ? "state" : sProp && named(checker.getTypeOfSymbolAtLocation(sProp, sf)) === "GameState" ? "act" : "read";
  }
  // a read that answers undefined and never null: Rust's JSON says null for it, which the switch turns back
  let undef = hand.undef;
  if (undef === undefined && ret === "read") {
    const r = sig.getReturnType();
    const parts = r.isUnion() ? r.types : [r];
    undef = parts.some((u) => u.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) && !parts.some((u) => u.flags & ts.TypeFlags.Null) || undefined;
  }
  // the safe empty answer of a read (an action's is the state it was handed)
  let none;
  if (ret === "read" && !undef && !hand.post) {
    const z = zeroOf(sig.getReturnType());
    if (z && z.v !== undefined && JSON.stringify(z.v).length <= 4000) none = z.v;
  }
  if (!specs.has(mod)) specs.set(mod, []);
  specs.get(mod).push([name, { ret, args, ...(undef ? { undef } : {}), ...(hand.inf ? { inf: hand.inf } : {}), ...(hand.post ? { post: hand.post } : {}), ...(none !== undefined ? { none } : {}) }]);
}
if (problems.length) { console.error("rs-iface-gen: cannot place\n  " + problems.join("\n  ")); process.exit(1); }

const files = new Map();
for (const [mod, fns] of [...specs].sort()) {
  const up = "../".repeat(mod.split("/").length);
  files.set(`${mod}.ts`, [
    "// GENERATED by tools/rs-iface-gen.mjs from the declared signatures and engine-rs/src/actions: do not edit.",
    `// \`${mod}\`'s types, and the calls the Rust engine answers (src/iface/runtime.ts via): no TypeScript runs here.`,
    `export type * from "@/shared/types/engine/${mod}";`,
    `import type * as T from "@/shared/types/engine/${mod}";`,
    `import { via } from "${up}runtime";`,
    "",
    ...fns.map(([name, spec]) => `export const ${name}: typeof T.${name} = via("${name}", ${JSON.stringify(spec)});`),
    "",
  ].join("\n"));
}

{
  rmSync(GEN, { recursive: true, force: true });
  for (const [p, t] of files) { mkdirSync(join(GEN, p, ".."), { recursive: true }); writeFileSync(join(GEN, p), t); }
  console.log(`rs-iface-gen: wrote ${wrapped.length} functions in ${files.size} modules to src/iface/gen`);
}
