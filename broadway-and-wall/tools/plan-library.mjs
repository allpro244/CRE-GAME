// THE PLAN LIBRARY, READ ONLY (COMPETITORS_REBUILD_PLAN.md §14 step 3).
//
// For every building and lot on the tape, every living firm whose mandate
// admits it values each plan it may run (src/engine/plans.ts). This reports:
//
//   variety   how many firms price each listing, how many distinct best plans
//             they reach, and the spread of their numbers (top over bottom);
//   who       which plan wins for each kind of money, and its value against
//             the building's appraisal;
//   beside    for the firms in today's room (bidRound), the plan's value
//             against today's walk-away (maxPrice), firm by firm;
//   cost      milliseconds per firm-building valuation.
//
// Read only: it advances the towns with the engine as it is and asks.
//   node tools/plan-library.mjs               (SIZES=town,city CITIES=2 MONTHS=24)
//   OUT=tools/out/plan-library.md
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = (process.env.MONTHS ?? "24").split(",").map(Number);
const CITIES = Number(process.env.CITIES ?? 2);
const SIZES = (process.env.SIZES ?? "town,city").split(",");
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "plan-library.md");

const q = (a, p) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const pct = (x, d = 0) => Number.isFinite(x) ? (x * 100).toFixed(d) + "%" : "—";
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const inc = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
const push = (o, k, v) => { (o[k] ??= []).push(v); };

const A = {
  rooms: 0, roomsLand: 0, priced: [], pricedLand: [], distinct: [], distinctLand: [], spread: [], spreadLand: [],
  bestBy: {}, valueOverAppr: {}, planWins: {}, beside: {}, besideAll: [], roomDistinct: [], roomDiffers: 0, roomPairs: 0,
  ms: 0, calls: 0, examples: [],
};

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(7919 + ci, P), P, c.bbls);
  let m = 0;
  for (const until of MONTHS) {
    for (; m < until; m++) g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
    const live = E.livingRivals(g);
    const lis = (g.listings ?? []).filter((li) => li.ask > 0);
    console.error(`${size} #${ci} month ${g.month}: ${live.length} firms, ${lis.length} listings`);
    for (const li of lis) {
      const rec = E.resolveRec(P, g, li.bbl);
      if (!rec) continue;
      const land = rec.class === "land" || !(rec.bldgArea > 0);
      const appr = land ? E.landValue(rec, g.econ) : E.marketAppraisal(g, rec, li.bbl, undefined, P);
      const view = land ? null : E.dealView(g, rec, li.bbl, li.ask, li.cond, li.condIdx);
      if (!land && !view) continue;
      // every firm whose box admits it
      const best = [];
      for (const r of live) {
        const t0 = performance.now();
        const pv = E.planValues(g, P, r, rec, view);
        A.ms += performance.now() - t0; A.calls++;
        if (!pv.length) continue;
        const src = E.mindOf(g, r).capital;
        best.push({ r, src, p: pv[0] });
        push(A.bestBy, src, pv[0].plan);
        if (appr > 0) push(A.valueOverAppr, `${src} · ${land ? "land" : "building"}`, pv[0].value / appr);
        inc(A.planWins, `${land ? "land" : rec.class} · ${pv[0].plan}`);
      }
      const vals = best.map((b) => b.p.value);
      const nd = new Set(best.map((b) => b.p.plan)).size;
      if (land) { A.roomsLand++; A.pricedLand.push(best.length); if (best.length) { A.distinctLand.push(nd); A.spreadLand.push(Math.max(...vals) / Math.min(...vals)); } }
      else { A.rooms++; A.priced.push(best.length); if (best.length) { A.distinct.push(nd); A.spread.push(Math.max(...vals) / Math.min(...vals)); } }
      // today's room, beside its walk-away
      if (!land) {
        const round = E.bidRound(g, P, rec, { ...li, raw: true });
        const inRoom = round.bids.map((b) => {
          const mine = best.find((x) => x.r.id === b.r.id);
          return mine ? { src: mine.src, ratio: mine.p.value / b.max, plan: mine.p.plan } : null;
        }).filter(Boolean);
        for (const x of inRoom) { push(A.beside, x.src, x.ratio); A.besideAll.push(x.ratio); }
        if (inRoom.length > 1) {
          A.roomDistinct.push(new Set(inRoom.map((x) => x.plan)).size);
          for (let i = 0; i < inRoom.length; i++) for (let j = i + 1; j < inRoom.length; j++) { A.roomPairs++; if (inRoom[i].plan !== inRoom[j].plan) A.roomDiffers++; }
        }
      }
      if (A.examples.length < 6 && best.length >= 5) {
        const top = [...best].sort((a, b) => b.p.value - a.p.value);
        A.examples.push({
          where: `${size} #${ci} m${g.month} · ${rec.address ?? li.bbl} · ${land ? "lot" : rec.class} · ask $${(li.ask / 1e6).toFixed(2)}M · appraisal $${(appr / 1e6).toFixed(2)}M`,
          rows: [...top.slice(0, 4), ...top.slice(-2)].map((b) => `${b.r.name} (${E.capitalLabel(b.src)}): $${(b.p.value / 1e6).toFixed(2)}M — ${b.p.label}`),
        });
      }
    }
  }
}

const L = [];
L.push(`# The plan library, read only (${SIZES.join(", ")} x ${CITIES}, months ${MONTHS.join(", ")})`);
L.push("");
L.push(`Buildings on the tape: ${A.rooms}; lots: ${A.roomsLand}. Valuations: ${A.calls}, ${(A.ms / Math.max(1, A.calls)).toFixed(2)} ms each.`);
L.push("");
L.push("## Variety: every firm whose mandate admits the listing");
L.push("| | firms pricing it (p25 / median / p75) | distinct best plans (median / p75 / max) | top value over bottom (median / p75) |");
L.push("|---|---|---|---|");
L.push(`| buildings | ${q(A.priced, 0.25)} / ${q(A.priced, 0.5)} / ${q(A.priced, 0.75)} | ${q(A.distinct, 0.5)} / ${q(A.distinct, 0.75)} / ${Math.max(0, ...A.distinct)} | ${f2(q(A.spread, 0.5))} / ${f2(q(A.spread, 0.75))} |`);
L.push(`| lots | ${q(A.pricedLand, 0.25)} / ${q(A.pricedLand, 0.5)} / ${q(A.pricedLand, 0.75)} | ${q(A.distinctLand, 0.5)} / ${q(A.distinctLand, 0.75)} / ${Math.max(0, ...A.distinctLand)} | ${f2(q(A.spreadLand, 0.5))} / ${f2(q(A.spreadLand, 0.75))} |`);
L.push("");
L.push("## Today's room: the same firms, their plan beside today's walk-away");
L.push(`In rooms of two or more: distinct best plans, median ${q(A.roomDistinct, 0.5)}, p75 ${q(A.roomDistinct, 0.75)}; two bidders reach different plans in ${pct(A.roomDiffers / Math.max(1, A.roomPairs))} of pairs (${A.roomPairs} pairs).`);
L.push("");
L.push("| kind of money | n | plan value / today's walk-away (p10 / median / p90) |");
L.push("|---|---|---|");
for (const [k, v] of Object.entries(A.beside).sort((a, b) => b[1].length - a[1].length)) L.push(`| ${E.capitalLabel(k)} | ${v.length} | ${f2(q(v, 0.1))} / ${f2(q(v, 0.5))} / ${f2(q(v, 0.9))} |`);
L.push(`| all | ${A.besideAll.length} | ${f2(q(A.besideAll, 0.1))} / ${f2(q(A.besideAll, 0.5))} / ${f2(q(A.besideAll, 0.9))} |`);
L.push("");
L.push("## Which plan each kind of money reaches, and its value over the appraisal");
L.push("| kind of money | best plans | value / appraisal, buildings (p10 / median / p90) | lots (median) |");
L.push("|---|---|---|---|");
for (const [k, plans] of Object.entries(A.bestBy).sort((a, b) => b[1].length - a[1].length)) {
  const cnt = {}; for (const p of plans) inc(cnt, p);
  const words = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(", ");
  const vb = A.valueOverAppr[`${k} · building`] ?? [], vl = A.valueOverAppr[`${k} · land`] ?? [];
  L.push(`| ${E.capitalLabel(k)} | ${words} | ${f2(q(vb, 0.1))} / ${f2(q(vb, 0.5))} / ${f2(q(vb, 0.9))} | ${f2(q(vl, 0.5))} |`);
}
L.push("");
L.push("## Winning plan by class (count of firm-listing pairs)");
for (const [k, n] of Object.entries(A.planWins).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${n}`);
L.push("");
L.push("## Examples (top four and bottom two firms on one listing)");
for (const ex of A.examples) { L.push(`**${ex.where}**`); for (const r of ex.rows) L.push(`- ${r}`); L.push(""); }
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, L.join("\n"));
console.log(L.join("\n"));
