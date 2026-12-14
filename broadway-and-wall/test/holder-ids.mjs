// THE REGISTER'S IDS, ONE HOLDER EACH (owners.ts holderIdOf; holderIds.ts).
//
// Major holder i is M{i} and middle holder i is m{i}; they were both m{i}.
// A game is played on the new ids, then folded back into the old scheme the
// way the old engine kept it (every M{i} written under m{i}: the deeds'
// records renamed, the two accounts summed, one family record kept), and
// migrated. Every record about a deed must come back to its own holder, the
// money must come back to the dollar in sum, and the game must play on.
//
//   pnpm engine && node test/holder-ids.mjs [months]
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MONTHS = Number(process.argv[2] ?? 30);

const L = loadCity(0, E.normalizeParcels);
const P = L.parcels;
let g = E.firstListings(E.newGame(7919, P), P, L.bbls);
for (let m = 0; m < MONTHS; m++) g = E.advanceMonth(g, P, L.bbls);

const reg = E.register(g, P);
const tiers = {};
for (const h of reg) tiers[h.tier] = (tiers[h.tier] ?? 0) + 1;
check(new Set(reg.map((h) => h.id)).size === reg.length, `register ids are unique (${reg.length}: ${JSON.stringify(tiers)})`);
check(reg.every((h) => h.id[0] === { major: "M", middle: "m", small: "s" }[h.tier]), "each tier has its own letter");

// ---- fold the game back into the old scheme
const old = (id) => (/^M\d+$/.test(id) ? "m" + id.slice(1) : id);
const o = structuredClone(g);
delete o.holderIds;
for (const k of Object.keys(o.streetDeedHolder ?? {})) o.streetDeedHolder[k] = old(o.streetDeedHolder[k]);
for (const x of Object.values(o.streetLoans ?? {})) x.holderId = old(x.holderId);
for (const x of Object.values(o.holderPrem ?? {})) x.holderId = old(x.holderId);
for (const x of Object.values(o.deedWorks ?? {})) x.holderId = old(x.holderId);
for (const l of o.listings) if (l.holder) l.holder = old(l.holder);
for (const n of Object.values(o.negs ?? {})) if (n.seller.k === "holder") n.seller.id = old(n.seller.id);
for (const e of o.why?.ev ?? []) if (e.aid?.startsWith("h:")) e.aid = "h:" + old(e.aid.slice(2));
for (const l of o.lenders ?? []) for (const x of l.lossLog ?? []) if (x.id?.startsWith("h:")) x.id = "h:" + old(x.id.slice(2));
for (const p of o.holderPend ?? []) p.id = old(p.id);
const merged = new Set();
const fold = (rec, pre = "", sum) => {
  if (!rec) return;
  for (const k of Object.keys(rec)) {
    if (!k.startsWith(pre) || !/^M\d+$/.test(k.slice(pre.length))) continue;
    const ok = pre + old(k.slice(pre.length));
    if (rec[ok] !== undefined) { merged.add(ok); if (sum) rec[ok] = sum(rec[ok], rec[k]); }   // one record kept: the middle's, as the later write
    else rec[ok] = rec[k];
    delete rec[k];
  }
};
fold(o.holderCash, "", (a, b) => a + b);
fold(o.holderCfads, "", (a, b) => ({ cfads: a.cfads + b.cfads, cap: a.cap + b.cap }));
fold(o.holderLife); fold(o.holderExit); fold(o.holderAlloc); fold(o.holderRel); fold(o.buyerRecord, "holder:");

// ---- migrate it
const m = structuredClone(o);
E.migrateHolderIds(m, P);
check(m.holderIds === 2, "the migrated state is on the current scheme");
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const same = (name, f) => {
  const a = f(g), b = f(m);
  let n = 0, wrong = 0;
  for (const k of Object.keys(a)) { n++; if (!eq(a[k], b[k])) wrong++; }
  check(wrong === 0 && Object.keys(b).length === n, `${name}: ${n - wrong}/${n} back with their own holder`);
};
const map = (o, f) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, f(v)]));
same("streetDeedHolder", (s) => s.streetDeedHolder ?? {});
same("streetLoans", (s) => map(s.streetLoans, (x) => x.holderId));
same("holderPrem", (s) => map(s.holderPrem, (x) => x.holderId));
same("deedWorks", (s) => map(s.deedWorks, (x) => x.holderId));
same("listings", (s) => Object.fromEntries(s.listings.map((l, i) => [i, l.holder ?? null])));
same("negotiations", (s) => map(s.negs, (n) => n.seller));
same("cause ledger", (s) => Object.fromEntries((s.why?.ev ?? []).map((e, i) => [i, e.aid ?? null])));
same("holderPend", (s) => Object.fromEntries((s.holderPend ?? []).map((p, i) => [i, p.id])));
// a record kept whole under a key only one of the pair used must come back to its holder
for (const k of ["holderLife", "holderExit", "holderAlloc", "holderRel"]) {
  const keys = Object.keys(g[k] ?? {}).filter((id) => !merged.has(old(id)));
  const wrong = keys.filter((id) => !eq(g[k][id], m[k]?.[id]));
  check(!wrong.length, `${k}: ${keys.length - wrong.length}/${keys.length} unshared records back with their holder${wrong.length ? ` (wrong: ${wrong.slice(0, 5)})` : ""}`);
}
const sum = (r) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
check(sum(m.holderCash) === sum(g.holderCash), `holder cash to the dollar: ${sum(m.holderCash)} = ${sum(g.holderCash)}`);
check(Object.keys(m.holderCash ?? {}).every((id) => reg.some((h) => h.id === id) || id.startsWith("x")), "every account is a holder on the register");
console.log(`  (${merged.size} keys were shared by two holders and folded)`);
// idempotent
const m2 = structuredClone(m);
E.migrateHolderIds(m2, P);
check(eq(m2, m), "a second migration changes nothing");
// the old save plays on: the month migrates it itself
let p = o;
for (let k = 0; k < 3; k++) p = E.advanceMonth(p, P, L.bbls);
check(p.holderIds === 2 && !p.gameOver, "an old save plays three months");

console.log(bad ? `\nholder-ids: ${bad} FAIL` : "\nholder-ids: all OK");
process.exit(bad ? 1 : 0);
