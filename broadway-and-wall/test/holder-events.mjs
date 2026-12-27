// WHAT A HOLDER'S PEOPLE'S DEATHS DO (month/holderevents.rs).
//
// A town run for a few years: every death on the register falls in its month
// and is applied once; a couple's first death steps half the basis up, a last
// death opens an estate on its statutory clock, the estate distributes in
// kind on its date (heirs keep, buy each other out, or sell), a general
// partner's death owes its estate a §73 payout. The deeds the events put on
// the market carry their reasons, and every dated need is paid or carried.
//
//   node test/holder-events.mjs [months]
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MONTHS = Number(process.argv[2] ?? 48);

const loaded = loadCity(0, E.normalizeParcels);
const P = loaded.parcels;
let g = E.firstListings(E.newGame(7919, P), P, loaded.bbls);
const reasons = {};
const seenListing = new Set();
let t0 = performance.now();
// every exit a family or estate makes must be a life event's: the month its
// holderExit stamp appears, its holderLife record changed too (holderExit
// carries the books a death or a buyout sends to market whole)
const exitsBy = { event: 0, dice: [] };
let indebted = null;   // the town a month in, its register's mortgages on the record
const taxLines = [];   // the executors' news lines, read as a player reads them
for (let m = 0; m < MONTHS; m++) {
  const exit0 = { ...(g.holderExit ?? {}) };
  const life0 = JSON.stringify(g.holderLife ?? {});
  const lifeOf0 = JSON.parse(life0);
  g = E.advanceMonth(g, P, loaded.bbls);
  indebted ??= g;
  for (const n of g.news) if (n.q === g.month && n.text.includes("estate's tax at")) taxLines.push(n.text);
  for (const [id, em] of Object.entries(g.holderExit ?? {})) {
    if (exit0[id] === em) continue;
    const h = E.register(g, P).find((x) => x.id === id);
    if (!h || (h.kind !== "local" && h.kind !== "estate")) continue;
    if (JSON.stringify(g.holderLife?.[id] ?? null) !== JSON.stringify(lifeOf0[id] ?? null)) exitsBy.event++;
    else exitsBy.dice.push(id + "@" + em);
  }
  for (const l of g.listings) {
    if (seenListing.has(l.bbl + ":" + l.listedM)) continue;
    seenListing.add(l.bbl + ":" + l.listedM);
    if (["buyout", "windup", "trust", "estate"].includes(l.reason)) reasons[l.reason] = (reasons[l.reason] ?? 0) + 1;
  }
}
const ms = (performance.now() - t0) / MONTHS;
const HL = g.holderLife ?? {};
const ids = Object.keys(HL);
let deaths = 0, stepped = 0, estates = 0, done = 0, gens = 0, reviews = 0, needs = 0, dissolved = 0;
for (const id of ids) {
  const x = HL[id];
  deaths += (x.applied ?? []).filter((a) => a.startsWith("d")).length;
  stepped += Object.keys(x.stepped ?? {}).length;
  if (x.estate) { estates++; if (x.estate.doneM !== undefined) done++; }
  if (x.gen > 0) gens++;
  if (x.reviewM !== undefined) reviews++;
  needs += (x.needs ?? []).length;
  if (x.dissolvedM !== undefined) dissolved++;
}
console.log(`  ${MONTHS} months at ${ms.toFixed(0)} ms/month: ${ids.length} holders with events, ${deaths} deaths applied, ${stepped} deeds stepped up, ${estates} estates (${done} distributed), ${gens} new generations, ${reviews} review events, ${dissolved} partnerships dissolved, ${needs} sums still owed`);
console.log(`  event listings by reason: ${JSON.stringify(reasons)}`);
// (city 0's register has two deaths in its first two years: the run checks need 24 months)
if (MONTHS >= 24) {
  check(deaths > 0, "deaths on the register are applied");
  check(stepped > 0, "a death steps deeds' basis up");
  check(estates > 0, "a last death opens an estate");
}
// every estate's clock is the statute's
let clockBad = 0;
for (const id of ids) {
  const e = HL[id].estate;
  if (!e) continue;
  if (e.lettersM !== e.diedM + 3 || e.taxDueM !== e.diedM + 9 || e.distM !== Math.max(e.lettersM + 7, e.taxDueM)) clockBad++;
  if (e.doneM !== undefined && e.doneM < e.distM) clockBad++;
}
check(clockBad === 0, "estates run letters +3, the §6075 return +9, distribution after SCPA 1802's seven months");
// a stepped basis is what the floor reads
{
  let ok = 0, tried = 0;
  E.reading(g, () => { for (const id of ids) for (const bbl of Object.keys(HL[id].stepped ?? {})) {
    const h = E.holderOf(g, P, bbl);
    if (!h || h.id !== id) continue;
    const rec = E.resolveRec(P, g, bbl);
    if (!rec) continue;
    tried++;
    const b = E.holderBasis(g, rec, bbl, h, E.deedValueNow(g, rec, bbl));
    const sale = E.lastSale(g, bbl);
    if (sale && sale.m > HL[id].stepped[bbl].m) { ok++; continue; }
    if (b.B === HL[id].stepped[bbl].B) ok++;
    if (tried > 200) break;
  } });
  check((MONTHS < 24 || tried > 0) && ok === tried, `holderBasis reads the stepped basis (${ok}/${tried})`);
}
// the dice no longer exit families and estates: every exit came with a life event
check(exitsBy.dice.length === 0, `no family or estate exits by the dice (${exitsBy.event} whole-book exits, each on a life event${exitsBy.dice.length ? "; without one: " + exitsBy.dice.join(", ") : ""})`);
// ------------------------------------------------------------- each law, at its month (the opening's town, jumped)
{
  const g0 = E.firstListings(E.newGame(7919, P), P, loaded.bbls);
  const reg = E.register(g0, P);
  const held = new Set();
  E.reading(g0, () => { for (const bbl of loaded.bbls) { const h = E.holderOf(g0, P, bbl); if (h) held.add(h.id); } });
  const at = (m) => { const x = structuredClone(g0); x.month = m; return x; };
  const first = (form, pick) => E.reading(g0, () => {
    let best = null;
    for (const h of reg) {
      if (!held.has(h.id)) continue;
      const L = E.livesOf(g0, h);
      if (L.form !== form) continue;
      const m = pick(L);
      if (m !== undefined && m > 0 && (!best || m < best.m)) best = { h, L, m };
    }
    return best;
  });
  // a general partner's death: §62(4) dissolution, a §73 payout due, sales or a windup to fund it. A partnership with
  // room under its leverage pays the estate out of a new mortgage, so this one is mortgaged past it and holds no cash
  {
    const gp = E.reading(indebted, () => {
      let best = null;
      for (const h of reg) {
        const L = E.livesOf(indebted, h);
        if (L.form !== "general_partnership") continue;
        const m = Math.min(...L.principals.map((p) => p.diedM)), book = E.holdingsOf(indebted, P, h.id);
        if (m > indebted.month && book.length && (!best || m < best.m)) best = { h, m, book, value: book.map((b) => E.deedValueNow(indebted, E.resolveRec(P, indebted, b), b)) };
      }
      return best;
    });
    check(!!gp, "the register has a general partnership with a book");
    const x = structuredClone(indebted), id = gp.h.id;
    x.month = gp.m;
    gp.book.forEach((bbl, i) => { x.streetLoans[bbl] = { ...(x.streetLoans[bbl] ?? Object.values(x.streetLoans)[0]), bbl, holderId: id, holder: gp.h.name, balance: Math.round(0.8 * gp.value[i]) }; });
    (x.holderCash ??= {})[id] = 0;
    const ev = E.tickHolderLives(x, P).filter((e) => gp.book.includes(e.bbl));
    const st = x.holderLife?.[id];
    const needs = (st?.needs ?? []).filter((n) => n.what === "buyout");
    const owed = needs.reduce((a, n) => a + n.usd, 0);
    check(st?.dissolvedM === gp.m, `${gp.h.name}: a partner's death dissolves the partnership in month ${gp.m}; the estate is owed $${Math.round(owed / 1e3)}k, due m${needs[0]?.dueM ?? "-"}; ${ev.length} of ${gp.book.length} deeds listed ${JSON.stringify([...new Set(ev.map((e) => e.reason))])}`);
    check(owed > 0 && needs.every((n) => n.ratePct >= 9), "  the payout is owed, at the 9% legal rate (CPLR 5004) or more");
    check(ev.length > 0 && (ev.every((e) => e.reason === "buyout") || (ev.length === gp.book.length && ev.every((e) => e.reason === "windup"))), "  it is paid by a buyout's least-cost sales, or by the whole book wound up");
  }
  // a day-one trust ends at the life beneficiary's death: the B share does not step up
  const tr = first("trust", (L) => L.principals.find((p) => p.role === "spouse")?.diedM);
  check(!!tr, "the register has a day-one trust with a book");
  if (tr) {
    const x = at(tr.m);
    E.tickHolderLives(x, P);
    const st = x.holderLife?.[tr.h.id];
    check(st?.estate?.reason === "trust" && !!st.trust && st.trust.bShare >= 0 && st.trust.bShare <= 1,
      `${tr.h.name}: the trust ends in month ${tr.m}; bypass share ${(st?.trust?.bShare ?? NaN).toFixed(2)}, the rest steps up`);
  }
  // a family's last death: an estate, then the distribution in kind on its date
  const fam = first("family", (L) => (L.principals.length === 1 ? L.principals[0].diedM : undefined));
  check(!!fam, "the register has a family of one with a book");
  if (fam) {
    const x = at(fam.m);
    E.tickHolderLives(x, P);
    const e = x.holderLife?.[fam.h.id]?.estate;
    check(!!e && e.diedM === fam.m, `${fam.h.name}: the last death opens an estate (distribution m${e?.distM})`);
    if (e) {
      x.month = e.distM;
      const ev = E.tickHolderLives(x, P);
      const st = x.holderLife[fam.h.id];
      const L2 = E.livesOf(x, fam.h);
      check(st.estate.doneM === e.distM && st.gen === 1 && L2.gen === 1,
        `  distributed on its date to the next generation: ${L2.principals.length} heir(s) hold it, ${ev.length} deed(s) to market ${JSON.stringify([...new Set(ev.map((v) => v.reason))])}${st.firmId ? `, seated as firm ${st.firmId}` : ""}`);
    }
  }
}

// THE NEWS PRINTS THE TAX AS MONEY (playtest 2026-12-17: "the estate's tax at 0M").
console.log(`  estate-tax news: ${taxLines.length ? taxLines[0] : "(none in this run)"}`);
check((MONTHS < 24 || taxLines.length > 0) && taxLines.every((t) => /tax at \$\d/.test(t)), `every estate-tax news line prints a dollar figure (${taxLines.length} lines)`);

console.log(bad ? `\nFAIL — ${bad}` : "\nPASS");
process.exit(bad ? 1 : 0);
