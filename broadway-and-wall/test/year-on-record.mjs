// THE YEAR ON THE RECORD — driftYear is gone; each January every living firm
// gets one line on its year against the street's median (competitor rebuild
// step 9.13, rivals.ts yearOnRecord).
//   pnpm engine && node test/year-on-record.mjs   (YEARS, default 3)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {harnessEngine} from "./rs-engine.mjs";
const E = await harnessEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const YEARS = Number(process.env.YEARS ?? 3);

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

{
  const src = readFileSync(join(HERE, "..", "engine-rs", "src", "month", "rivalsmonth.rs"), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
  ok("January still calls year_on_record", /year_on_record\(s\);/.test(src));
  ok("driftYear is gone", !/\b(?:driftYear|drift_year)\s*\(/.test(src));
  ok("yrDistressBuys is gone", !/yrDistressBuys|yr_distress_buys/.test(src));
}

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(4242, parcels, 60_000_000), parcels, bbls);
const pct = (x) => { const v = Math.round(x * 100); return `${v >= 0 ? "+" : "−"}${Math.abs(v)}%`; };
let years = 0, lines = 0, shown = 0;
for (let m = 0; m < YEARS * 12; m++) {
  const before = new Map(g.rivals.map((r) => [r.id, (r.eqHist ?? []).length]));
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (g.month % 12 !== 0) continue;
  years++;
  const yr = g.month / 12;
  const ys = (g.firmLog ?? []).filter((x) => x.m === g.month && x.kind === "year");
  lines += ys.length;
  // who should have a line: living, with last year's and this year's year-end on the chart
  // January lines are written at tickRivals. Corporate retirements run
  // later in runner.rs. These firms still have the two dated equity points.
  const atClose = r=>r.failedM===undefined || (r.endReason==="retired" && r.failedM===g.month);
  const want = g.rivals.filter((r) => {
    const h = r.eqHist ?? [];
    return atClose(r) && h.at(-1)?.[0] === yr && h.at(-2)?.[0] === yr - 1 && h.at(-2)[1] > 0;
  });
  // tickRivals records before takeovers and corporate exits. Identify
  // late exits without silently excluding their year lines.
  for(const row of ys) if(!want.some(r=>r.id===row.firmId)){
    const r=g.rivals.find(x=>x.id===row.firmId);
    console.error("unexpected annual entry",g.month,row.firmId,r?.failedM,r?.endReason,r?.eqHist?.slice(-2));
  }
  const rets = [];
  for (const r of g.rivals) {
    const h = r.eqHist ?? [];
    if (atClose(r)) {
      if (h.at(-1)?.[0] === yr && h.at(-2)?.[0] === yr - 1 && h.at(-2)[1] > 0) rets.push(Math.max(-1, h.at(-1)[1] / h.at(-2)[1] - 1));
    } else if (r.endReason === "failed" && r.failedM > g.month - 12 && (h.find((p) => p[0] === yr - 1)?.[1] ?? 0) > 0) rets.push(-1);
  }
  rets.sort((a, b) => a - b);
  const med = rets[Math.floor(rets.length / 2)];
  ok(`January ${E.START_YEAR + yr}: one line per firm with a year on its chart`,
    ys.length === want.length && want.every((r) => ys.filter((x) => x.firmId === r.id).length === 1), `${ys.length} lines, ${want.length} firms`);
  const r0 = want.find(r=>r.failedM===undefined);
  for (const firm of want) {
    const line = ys.find((x) => x.firmId === firm.id)?.text ?? "";
    const h = firm.eqHist;
    ok("the line reads the chart against the street's median",
      line.startsWith(`${E.START_YEAR + yr - 1}: ${pct(Math.max(-1, h.at(-1)[1] / h.at(-2)[1] - 1))} on its equity against the street's ${pct(med)}`), line);
    if (shown++ < 3) console.log(`      ${firm.name}: ${line}`);
  }
  ok("the year's arrears run is reset for the next year", g.rivals.every((r) => r.failedM !== undefined || !(r.yrStressMax > 0)));
  const street = E.streetMoves(g, g.month - 1, 1000);
  ok("the street ticker carries no year lines", street.every((x) => x.kind !== "year"));
  const own = r0 ? E.movesOf(g, r0.id, 50) : [];
  ok("the firm's own page does", !r0 || own.some((x) => x.kind === "year" && x.m === g.month));
}
console.log(`${years} Januaries, ${lines} year lines`);
{
  const log = g.firmLog ?? [], by = {};
  for (const x of log) by[x.kind] = (by[x.kind] ?? 0) + 1;
  console.log(`street log: ${log.length} lines from month ${log[0]?.m} to ${g.month} — ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
if(!lines || !years) throw Error("no annual entries");
if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log("year-on-record: all pass");
