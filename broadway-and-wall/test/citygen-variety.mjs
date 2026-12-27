// HOW MUCH DO PARKS AND BOULEVARDS ACTUALLY VARY BETWEEN CITIES?
//
//   pnpm variety            forty generated islands
//   N=200 pnpm variety      a wider sweep
//
// Two cities that differ only in their street names are one city. This counts
// what a player can actually see is different from one town to the next, and
// it exists because both answers were once "nothing":
//
//   parks       40 of 40 islands had exactly THREE, and the largest was
//               71-79% of the total green in every single one — one park
//               programme wearing forty seeds.
//   boulevards  the count already varied 0-3, but every one of them was
//               declared at 22-30 m, so there was no such thing as a city
//               with a network of ordinary wide roads rather than a monument.
//
// A city now draws a park PROGRAMME (one great park / a set of squares /
// commons / a few greens / almost none) and a boulevard CHARACTER (grand or
// arterial), and this is the harness that says whether those still reach the
// ground. If any single row of these distributions goes back to 100%, the
// generator has stopped generating.
import { islandConfig } from "../src/citygen/island.mjs";
import { CITY_PLAN } from "../src/citygen/index.mjs";
import { isConvex, bboxOfRing } from "../src/citygen/geom.mjs";
const N = Number(process.env.N ?? 40);
const q=(a,p)=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(p*(b.length-1))];};
const rows=[];
for(let i=0;i<N;i++){
  const seed=(2166136261 ^ ((i+1)*2654435761))>>>0;
  let cfg; try { cfg = islandConfig(seed, { planV: CITY_PLAN }); } catch(e){ console.log("fail",seed,e.message); continue; }
  const parks=cfg.parks??[], dg=cfg.diagonals??[];
  const areas=parks.map(p=>p.w*p.h);
  const shapes=parks.map(p=>p.shape??"square");
  rows.push({seed,nPark:parks.length,areas,shapes,nDiag:dg.length,
    boul:cfg.plan?.boulevards, kind:cfg.plan?.boulevardKind, prog:cfg.plan?.parkProgramme, seams:dg.length-(cfg.plan?.boulevards??0), dw:dg.map(d=>d.h),
    flavours:parks.map(p=>p.flavour??"park"),
    coast:cfg.plan?.coastProgramme, grain:cfg.plan?.grainProgramme,
    rail:cfg.plan?.railProgramme, landmark:cfg.plan?.landmark, alleys:cfg.plan?.alleys ?? 0});
}
console.log(`\nPARKS AND BOULEVARDS ACROSS ${rows.length} GENERATED ISLANDS\n`);
const counts={}; for(const r of rows) counts[r.nPark]=(counts[r.nPark]??0)+1;
console.log("park COUNT distribution:", Object.entries(counts).map(([k,v])=>`${k} parks x${v}`).join("  "));
const bc={}; for(const r of rows) bc[r.boul??"?"]=(bc[r.boul??"?"]??0)+1;
console.log("boulevard COUNT distribution:", Object.entries(bc).map(([k,v])=>`${k} x${v}`).join("  "));
const all=rows.flatMap(r=>r.areas);
console.log(`\npark AREA (sq m): p10 ${Math.round(q(all,0.1))}  median ${Math.round(q(all,0.5))}  p90 ${Math.round(q(all,0.9))}  max ${Math.round(Math.max(...all))}`);
console.log("\nper-city park areas, biggest first (first 12 cities):");
for(const r of rows.slice(0,12)) console.log(`  ${String(r.seed).padStart(10)}  ${[...r.areas].sort((a,b)=>b-a).map(a=>Math.round(a/1000)+"k").join(" ")}`);
// the shape question: is the LARGEST park always about the same share of total?
const dw=rows.flatMap(r=>r.dw??[]);
console.log("\nBOULEVARD widths (h, the reservation):", dw.length?`p10 ${Math.round(q(dw,0.1))} median ${Math.round(q(dw,0.5))} p90 ${Math.round(q(dw,0.9))}`:"n/a");
const kc={}; for(const r of rows) kc[`${r.boul} ${r.kind}`]=(kc[`${r.boul} ${r.kind}`]??0)+1;
console.log("\nboulevard COUNT x CHARACTER:", Object.entries(kc).sort().map(([k,v])=>`${k} x${v}`).join("  "));
const pc={}; for(const r of rows) pc[r.prog]=(pc[r.prog]??0)+1;
console.log("park PROGRAMME:", Object.entries(pc).map(([k,v])=>`${k} x${v}`).join("  "));
const sc={}; for(const r of rows) for(const s of r.shapes??[]) sc[s]=(sc[s]??0)+1;
console.log("park SHAPES:", Object.entries(sc).sort().map(([k,v])=>`${k} x${v}`).join("  "));
const fc={}; for(const r of rows) for(const f of r.flavours??[]) fc[f]=(fc[f]??0)+1;
console.log("park FLAVOUR:", Object.entries(fc).sort().map(([k,v])=>`${k} x${v}`).join("  "));
const cc={}; for(const r of rows) cc[r.coast??"?"]=(cc[r.coast??"?"]??0)+1;
console.log("coast PROGRAMME:", Object.entries(cc).map(([k,v])=>`${k} x${v}`).join("  "));
const gc={}; for(const r of rows) gc[r.grain??"?"]=(gc[r.grain??"?"]??0)+1;
console.log("grain PROGRAMME:", Object.entries(gc).map(([k,v])=>`${k} x${v}`).join("  "));
const rc={}; for(const r of rows) rc[r.rail??"?"]=(rc[r.rail??"?"]??0)+1;
console.log("rail PROGRAMME:", Object.entries(rc).map(([k,v])=>`${k} x${v}`).join("  "));
const lc={}; for(const r of rows) lc[r.landmark??"?"]=(lc[r.landmark??"?"]??0)+1;
console.log("LANDMARK:", Object.entries(lc).map(([k,v])=>`${k} x${v}`).join("  "));
if (!(sc.round >= Math.max(3, Math.floor(rows.length * 0.08)))) {
  console.error(`\nFAIL  too few round parks (${sc.round ?? 0} across ${rows.length} islands — need at least ${Math.max(3, Math.floor(rows.length * 0.08))})`);
  process.exit(1);
}
console.log("\nis the park programme always the same shape?");
console.log("  city   nParks   largest/total   total area");
for(const r of rows.slice(0,12)){
  const t=r.areas.reduce((a,b)=>a+b,0);
  console.log(`  ${String(r.seed).slice(0,8).padStart(9)} ${String(r.nPark).padStart(6)} ${(Math.max(...r.areas)/t*100).toFixed(0).padStart(13)}% ${Math.round(t/1000).toString().padStart(11)}k`);
}

// District silhouettes — Exchange reads taller than Millside on the same town.
import { makeCity, PROCEDURAL } from "../src/citygen/index.mjs";
const med = (arr) => { const s=[...arr].sort((a,b)=>a-b); return s.length?s[Math.floor(s.length/2)]:0; };
const mean = (arr) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
const p90 = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length * 0.9)] ?? 0;
let districtFails = 0;
// Storeys are whole numbers, so two low districts can share a median (3 and 3 on seed 481923, where the averages are 3.8
// and 2.7): the tallest district is a storey taller on average, and so are its taller buildings.
for (const seed of [20261, 481923, 550991]) {
  const p = makeCity(PROCEDURAL, seed, { size: "city", density: "development" }).parcels;
  const byD = {};
  for (const r of Object.values(p)) {
    if ((r.floors ?? 0) <= 0) continue;
    (byD[r.district] ??= []).push(r.floors);
  }
  const ranked = Object.entries(byD).filter(([, fs]) => fs.length >= 8).sort((a, b) => mean(b[1]) - mean(a[1]));
  const tall = ranked[0]?.[1] ?? [];
  const low = ranked[ranked.length - 1]?.[1] ?? [];
  const ok = tall.length >= 20 && low.length >= 8 && mean(tall) >= mean(low) + 1 && p90(tall) > p90(low);
  if (!ok) districtFails++;
  console.log(`\nDISTRICT MASSING seed ${seed}: tallest averages ${mean(tall).toFixed(1)} (n=${tall.length})  shortest ${mean(low).toFixed(1)} (n=${low.length})  ${ok ? "OK" : "FAIL"}`);
}
if (districtFails) { console.log(`\nFAIL  ${districtFails} seed(s) — exchange should read taller than millside`); process.exit(1); }

// (no inland water: since street plan 12 a generated town has no creeks or canals, the owner's call, CITYGEN_NEXT_PLAN.md)

const failMono = (label, dist) => {
  const keys = Object.keys(dist);
  if (keys.length < 2) {
    console.error(`\nFAIL  ${label} collapsed to ${keys.join(",") || "nothing"}`);
    process.exit(1);
  }
  const share = Math.max(...Object.values(dist)) / Object.values(dist).reduce((a, b) => a + b, 0);
  if (share > 0.78) {
    console.error(`\nFAIL  ${label} is ${(share * 100).toFixed(0)}% one value — the generator stopped generating`);
    process.exit(1);
  }
};
failMono("coast programme", cc);
failMono("grain programme", gc);
failMono("rail programme", rc);
failMono("landmark", lc);
const flavoured = rows.filter((r) => (r.flavours ?? []).some((f) => f !== "park")).length;
if (flavoured < Math.floor(rows.length * 0.7)) {
  console.error(`\nFAIL  only ${flavoured}/${rows.length} towns have a cemetery/battery/market`);
  process.exit(1);
}
if ((fc.cemetery ?? 0) < Math.max(2, Math.floor(rows.length * 0.15))) {
  console.error(`\nFAIL  too few cemeteries (${fc.cemetery ?? 0})`);
  process.exit(1);
}
if ((fc.battery ?? 0) < 2 || (fc.market ?? 0) < 2) {
  console.error(`\nFAIL  battery ${fc.battery ?? 0} market ${fc.market ?? 0} — public ground collapsed`);
  process.exit(1);
}

// THE PLAT ITSELF (street plan 4). Plan 3 halved blocks by area: median lot
// aspect 1.4, a third of lots near-square, 40-60% of lots filed as corners.
// A frontage plat cuts rows of street-facing lots, so a lot is deeper than it
// is wide and a corner is a few lots a block. If either number drifts back,
// the plat has gone back to halving.
{
  const alleyTowns = rows.filter((r) => r.alleys > 0).length;
  console.log(`\nALLEYS: ${alleyTowns}/${rows.length} towns have at least one alley district`);
  const nPlat = Math.min(8, rows.length);
  const asp = [], corners = [], fronts = [];
  for (const r of rows.slice(0, nPlat)) {
    const c = makeCity(PROCEDURAL, r.seed, {});
    const f = c.parcelFeatures.features;
    const lat0 = f[0].geometry.coordinates[0][0][1], M = 111320, kx = M * Math.cos((lat0 * Math.PI) / 180);
    for (const ft of f) {
      const pts = ft.geometry.coordinates[0].map(([x, y]) => [x * kx, y * M]);
      let best = Infinity, ar = 1;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]), cs = Math.cos(a), sn = Math.sin(a);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const [x, y] of pts) { const u = x * cs + y * sn, v = -x * sn + y * cs; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
        const b = (x1 - x0) * (y1 - y0);
        if (b < best) { best = b; ar = Math.max(x1 - x0, y1 - y0) / Math.max(1e-6, Math.min(x1 - x0, y1 - y0)); }
      }
      asp.push(ar);
    }
    const ps = Object.values(c.parcels);
    corners.push(ps.filter((p) => p.corner).length / ps.length);
    for (const p of ps) if (p.lotFront) fronts.push(p.lotFront);
  }
  const aspMed = q(asp, 0.5), sq = asp.filter((a) => a < 1.3).length / asp.length, cMed = q(corners, 0.5);
  console.log(`LOT SHAPE (${nPlat} towns): aspect p50 ${aspMed.toFixed(2)} p90 ${q(asp, 0.9).toFixed(2)}  near-square ${(sq * 100).toFixed(0)}%  corner share median ${(cMed * 100).toFixed(0)}%  frontage p50 ${q(fronts, 0.5)} ft`);
  if (aspMed < 1.7) { console.error(`\nFAIL  median lot aspect ${aspMed.toFixed(2)} — the plat is halving blocks again`); process.exit(1); }
  if (cMed > 0.42) { console.error(`\nFAIL  ${(cMed * 100).toFixed(0)}% of lots are corners — a corner is every lot again`); process.exit(1); }
  if (!fronts.length) { console.error("\nFAIL  no lot carries a frontage"); process.exit(1); }
  if (alleyTowns === 0 || alleyTowns === rows.length) { console.error(`\nFAIL  alleys on ${alleyTowns}/${rows.length} towns — not a choice any more`); process.exit(1); }
}

console.log("\nvariety pass (parks + flavours + coast + grain + rail + landmark + plat)");
