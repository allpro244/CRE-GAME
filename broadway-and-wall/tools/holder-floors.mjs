// THE HOLDERS' FLOORS, READ ONLY (the competitor rebuild, step 5 PR2;
// src/engine/holderFloor.ts).
//
// What each private holder on the tape would sell for on its own facts — its
// keep on its kind of money's rate, its basis, the tax a sale would owe, the
// exchange the tape offers, an estate's bill — beside what the engine takes
// today: the tape's 92% of the ask (propmarket.ts listingReserve, which no
// holder listing stamps) and the annual review's keep × (1 + BUY_CLOSING).
//
//   by kind   F over 0.92 × ask, F over the ask, F over the value the deed
//             conveys, and the share whose floor is over its own ask;
//   route     which floor binds: the tax, an exchange, exempt, an estate;
//   lock-in   the deferred tax as a share of the tax a sale would owe;
//   estates   settlements whose cash does not cover the bill, and the carry;
//   keep      the new keep (firm-model rate) over the old (HOLDER_STYLE);
//   lenders   the recovery floor under a defaulted deed's ask;
//   cost      milliseconds per floor.
//
// Read only: it advances the towns with the engine as it is and asks.
//   node tools/holder-floors.mjs        (SIZES=town,city CITIES=2 MONTHS=12,36)
//   OUT=tools/out/holder-floors.md
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = (process.env.MONTHS ?? "12,36").split(",").map(Number);
const CITIES = Number(process.env.CITIES ?? 2);
const SIZES = (process.env.SIZES ?? "town,city").split(",");
const SAMPLE = Number(process.env.SAMPLE ?? 25);   // one held deed in SAMPLE is read beside the listings
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "holder-floors.md");

const q = (a, p) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(0) + "%" : "—");
const push = (o, k, v) => { (o[k] ??= []).push(v); };
const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

const A = { list: {}, held: {}, route: {}, lock: {}, keep: {}, estates: [], lenders: [], over: {}, n: {}, ms: 0, calls: 0, bad: 0 };

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(7919 + ci, P), P, c.bbls);
  let m = 0;
  for (const until of MONTHS) {
    for (; m < until; m++) g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
    const books = new Map();
    const bookOf = (h) => { if (!books.has(h.id)) books.set(h.id, E.holdingsOf(g, P, h.id)); return books.get(h.id); };
    const read = (rec, bbl, h) => {
      const hv = E.holderView(g, rec, bbl, h?.id);
      if (!hv) return null;
      const t0 = performance.now();
      const f = E.holderFloor(g, P, h, rec, bbl, hv.view, hv.value, h.kind === "estate" ? bookOf(h) : undefined);
      A.ms += performance.now() - t0; A.calls++;
      if (!f) return null;
      if (![f.F, f.K, f.Ftax].every(Number.isFinite) || f.F < 0) { A.bad++; return null; }
      const old = E.valueTo(g.econ, hv.view, E.holderBidder(h)).V;
      return { f, value: hv.value, old };
    };
    let nl = 0;
    for (const li of g.listings ?? []) {
      const rec = E.resolveRec(P, g, li.bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || !(li.ask > 0)) continue;
      const h = E.holderOf(g, P, li.bbl);
      // a defaulted deed: the lender's recovery floor beside the ask
      if (li.distress) {
        const hv = E.holderView(g, rec, li.bbl);
        const lf = hv ? E.lenderFloor(g, rec, li.bbl, hv.value) : undefined;
        if (lf !== undefined) A.lenders.push({ ratio: lf / li.ask, tape: E.listingReserve(li) / li.ask });
      }
      if (!h || h.kind === "lender") continue;
      const r = read(rec, li.bbl, h);
      if (!r) continue;
      nl++;
      const key = `${h.kind} · ${r.f.status} · ${li.reason ?? (li.distress ? "distress" : "review")}`;
      push(A.list, key, { F92: r.f.F / (0.92 * li.ask), Fask: r.f.F / li.ask, Fval: r.f.F / r.value });
      inc(A.n, key);
      if (r.f.F > li.ask) inc(A.over, key);
      inc(A.route, `${h.kind} · ${r.f.route}`);
      if (r.f.taxAtK > 0) push(A.lock, h.kind, r.f.Tdef / r.f.taxAtK);
      push(A.keep, r.f.capital, r.f.K / Math.max(1, r.old));
      if (r.f.estate) A.estates.push(r.f.estate);
    }
    // a sample of the held stock beside the listings: the review population
    let nh = 0;
    for (let i = 0; i < c.bbls.length; i += SAMPLE) {
      const bbl = c.bbls[i];
      if ((g.listings ?? []).some((l) => l.bbl === bbl)) continue;
      const rec = E.resolveRec(P, g, bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const h = E.holderOf(g, P, bbl);
      if (!h || h.kind === "lender") continue;
      const r = read(rec, bbl, h);
      if (!r) continue;
      nh++;
      push(A.held, `${h.kind} · ${r.f.status}`, { Fval: r.f.F / r.value, Kold: r.f.K / Math.max(1, r.old), review: r.f.F / (r.old * (1 + E.BUY_CLOSING) / (1 - r.f.c)) });
      if (r.f.taxAtK > 0) push(A.lock, h.kind, r.f.Tdef / r.f.taxAtK);
      push(A.keep, r.f.capital, r.f.K / Math.max(1, r.old));
    }
    console.error(`${size} #${ci} month ${g.month}: ${nl} holder listings, ${nh} held deeds read`);
  }
}

const L = [];
L.push(`# Holders' floors, read only (step 5 PR2)`, "");
L.push(`Sizes ${SIZES.join(", ")} · ${CITIES} cities each · months ${MONTHS.join(", ")} · one held deed in ${SAMPLE}. Engine: ${process.env.ENGINE ?? "test/.engine.mjs"}.`, "");
L.push(`## Listings: the floor beside today's 92% of the ask`, "");
L.push(`| kind · status · reason | n | F / (0.92 ask) p25 | p50 | p75 | F / ask p50 | F over its ask | F / value p50 |`);
L.push(`|---|---|---|---|---|---|---|---|`);
for (const k of Object.keys(A.list).sort()) {
  const a = A.list[k];
  L.push(`| ${k} | ${a.length} | ${f2(q(a.map((x) => x.F92), 0.25))} | ${f2(q(a.map((x) => x.F92), 0.5))} | ${f2(q(a.map((x) => x.F92), 0.75))} | ${f2(q(a.map((x) => x.Fask), 0.5))} | ${pct((A.over[k] ?? 0) / a.length)} | ${f2(q(a.map((x) => x.Fval), 0.5))} |`);
}
L.push("", `## Held stock (sample): the floor beside the review's rule`, "");
L.push(`The review lists when the best bid less the cost of selling beats keep × (1 + BUY_CLOSING), keep on HOLDER_STYLE; "F / review" is the new floor over the price that rule implies.`, "");
L.push(`| kind · status | n | F / value p25 | p50 | p75 | F / review p50 | new keep / old keep p50 |`);
L.push(`|---|---|---|---|---|---|---|`);
for (const k of Object.keys(A.held).sort()) {
  const a = A.held[k];
  L.push(`| ${k} | ${a.length} | ${f2(q(a.map((x) => x.Fval), 0.25))} | ${f2(q(a.map((x) => x.Fval), 0.5))} | ${f2(q(a.map((x) => x.Fval), 0.75))} | ${f2(q(a.map((x) => x.review), 0.5))} | ${f2(q(a.map((x) => x.Kold), 0.5))} |`);
}
L.push("", `## Which floor binds (listings)`, "", `| kind · route | n |`, `|---|---|`);
for (const k of Object.keys(A.route).sort()) L.push(`| ${k} | ${A.route[k]} |`);
L.push("", `## Lock-in: deferred tax over the tax a sale at K would owe`, "", `| kind | n | p25 | p50 | p75 |`, `|---|---|---|---|---|`);
for (const k of Object.keys(A.lock).sort()) { const a = A.lock[k]; L.push(`| ${k} | ${a.length} | ${f2(q(a, 0.25))} | ${f2(q(a, 0.5))} | ${f2(q(a, 0.75))} |`); }
L.push("", `## Keep on the firm model over keep on HOLDER_STYLE`, "", `| capital | n | p25 | p50 | p75 |`, `|---|---|---|---|---|`);
for (const k of Object.keys(A.keep).sort()) { const a = A.keep[k]; L.push(`| ${k} | ${a.length} | ${f2(q(a, 0.25))} | ${f2(q(a, 0.5))} | ${f2(q(a, 0.75))} |`); }
L.push("", `## Estates in settlement`, "");
if (A.estates.length) {
  const sh = A.estates.filter((e) => e.shortfall > 0);
  L.push(`${A.estates.length} estate listings; ${sh.length} (${pct(sh.length / A.estates.length)}) with a bill their cash does not cover (§6161 extension). Carry over keep, p50: ${f2(q(sh.map((e) => e.carry / Math.max(1, e.taxable)), 0.5))} of the taxable estate; months to sell p50 ${f2(q(A.estates.map((e) => e.monthsToSell), 0.5))}.`);
} else L.push(`No estate in settlement on these tapes.`);
L.push("", `## Lenders: recovery floor under a defaulted deed's ask`, "");
L.push(A.lenders.length ? `${A.lenders.length} distress listings with a loan that the building does not cover: recovery floor / ask p25 ${f2(q(A.lenders.map((x) => x.ratio), 0.25))}, p50 ${f2(q(A.lenders.map((x) => x.ratio), 0.5))}, p75 ${f2(q(A.lenders.map((x) => x.ratio), 0.75))} (the tape's reserve: ${f2(q(A.lenders.map((x) => x.tape), 0.5))}).` : `No distress listing whose loan the building does not cover.`);
L.push("", `## Cost`, "", `${A.calls} floors, ${(A.ms / Math.max(1, A.calls)).toFixed(2)} ms each (an estate's reads its whole book). ${A.bad} non-finite or negative floors.`);
const text = L.join("\n") + "\n";
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text);
console.log(text);
if (A.bad) process.exit(1);
