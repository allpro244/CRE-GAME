// THE REGISTER'S IDS, ONE HOLDER EACH (month/owners.rs holder_id_of).
//
// Major holder i is M{i} and middle holder i is m{i}: a record or an account
// kept under one id belongs to one holder. A town is played on, then every
// record that names a holder must name one the register has, in its deed's
// own hand where the deed says who holds it. A state on another id scheme is
// refused whole (creation/first.rs migrate_holder_ids), never read on ours.
//
//   node test/holder-ids.mjs [months]
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MONTHS = Number(process.argv[2] ?? 30);

const L = loadCity(0, E.normalizeParcels);
const P = L.parcels;
let g = E.firstListings(E.newGame(7919, P), P, L.bbls);
const opened = new Map();   // what each listing asked the month it opened
const note = () => { for (const l of g.listings) if (l.listedM === g.month) opened.set(`${l.bbl}|${l.listedM}`, l.ask); };
note();
for (let m = 0; m < MONTHS; m++) { g = E.advanceMonth(g, P, L.bbls); note(); }

const reg = E.register(g, P);
const tiers = {};
for (const h of reg) tiers[h.tier] = (tiers[h.tier] ?? 0) + 1;
check(new Set(reg.map((h) => h.id)).size === reg.length, `register ids are unique (${reg.length}: ${JSON.stringify(tiers)})`);
check(reg.every((h) => h.id[0] === { major: "M", middle: "m", small: "s" }[h.tier]), "each tier has its own letter");

// ---- every record about a holder names one on the register
const ids = new Set(reg.map((h) => h.id));
const known = (name, list) => {
  const wrong = list.filter((id) => !ids.has(id));
  check(list.length > 0 && !wrong.length, `${name}: ${list.length - wrong.length}/${list.length} name a holder on the register${wrong.length ? ` (wrong: ${wrong.slice(0, 5)})` : ""}`);
};
const holdersIn = (o) => Object.values(o ?? {}).map((x) => x.holderId);
const tagged = (list) => list.filter((id) => id?.startsWith("h:")).map((id) => id.slice(2));
known("streetDeedHolder", Object.values(g.streetDeedHolder ?? {}));
known("streetLoans", holdersIn(g.streetLoans));
known("holderPrem", holdersIn(g.holderPrem));
known("deedWorks", holdersIn(g.deedWorks));
known("listings", g.listings.map((l) => l.holder).filter(Boolean));
const talks = Object.values(g.negs ?? {}).filter((n) => n.seller.k === "holder");
known("negotiations", talks.filter((n) => n.seller.id !== "owner").map((n) => n.seller.id));
// a listing that names no holder is sold by "the owner" (month/reviewtape.rs); one that names its holder never is.
// A deed can end one listing and open the next in one month: a talk opens at its own listing's ask, which says whose it is
const unnamed = talks.filter((n) => n.seller.id === "owner");
const blank = unnamed.filter((n) => g.listings.some((l) => l.bbl === n.bbl && l.holder && (l.listedM < n.t0 || l.listedM === n.t0 && opened.get(`${l.bbl}|${l.listedM}`) === n.A0)));
check(!blank.length, `no talk on a listing that names its holder is with an unnamed owner (${unnamed.length} unnamed, ${blank.length} wrong)`);
known("cause ledger", tagged((g.why?.ev ?? []).map((e) => e.aid)));
for (const k of ["holderCash", "holderLife", "holderAlloc", "holderExit"]) known(k, Object.keys(g[k] ?? {}));
// (what you have said to an owner and what is on its way to one: none in a game nobody plays, so none are asked for)
for (const k of ["holderRel", "holderPend"]) {
  const stray = Object.keys(g[k] ?? {}).filter((id) => !ids.has(id));
  check(!stray.length, `${k}: ${Object.keys(g[k] ?? {}).length} names, all on the register${stray.length ? ` (wrong: ${stray.slice(0, 5)})` : ""}`);
}
E.reading(g, () => {
  const said = Object.entries(g.streetLoans ?? {}).filter(([b]) => !g.holdings[b] && !E.ownerOf(g, b));
  const wrong = said.filter(([b, x]) => E.holderOf(g, P, b)?.id !== x.holderId);
  check(said.length > 0 && !wrong.length, `each note is owed by the holder of its deed (${said.length - wrong.length}/${said.length})`);
});

// ---- one scheme of ids
const same = structuredClone(g);
E.migrateHolderIds(same);
check(JSON.stringify(same) === JSON.stringify(g), "a state on the current scheme is left as it is");
const old = structuredClone(g);
delete old.holderIds;
let refused = false;
try { E.migrateHolderIds(old); } catch (e) { refused = /holder ids/.test(String(e)); }
check(refused, "a state on another scheme is refused, not read on ours");

console.log(bad ? `\nholder-ids: ${bad} FAIL` : "\nholder-ids: all OK");
process.exit(bad ? 1 : 0);
