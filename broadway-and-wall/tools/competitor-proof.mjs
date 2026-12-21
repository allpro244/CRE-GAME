// DOES SELECTION WORK: a firm's record and what capital does with it, over a century
// (COMPETITORS_REBUILD_PLAN.md §15, design step9-final §11). Measured, not asserted.
//
// The spread of 10-year returns against a shuffled-label placebo, persistence
// block to block, capital- against equal-weighted street return, P(raise) and
// the hazard of failure by return quartile, survivors against exits by decade
// of birth, the first half's return against the second's
// (tools/firm-record-proxy.mjs); learning (each firm-class's forecast weight λ
// against its next year's accuracy over the street's); and the record's
// safety-net closes (firmrecord.rs "net").
//
// Read only: it advances the towns with the engine as it is and asks.
//   MONTHS=300,600,900,1200 node tools/competitor-proof.mjs   (SIZES=town CITIES=4)
//   MIND_FLAT=1   the placebo of minds: every mind founded at the median of its kind (test/journal.rs mind_flat)
//   VERDICT=path  the items' verdicts as JSON for tools/selection-signoff.mjs (the nightly century job)
//   OUT=tools/out/selection.md
//   WHERE=0  the old harness path: newGame without the map's size (test/city.mjs
//            appWhere). The default opens each town as the game does.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { qaEngine } from "../test/qa-engine.mjs";
import { observe } from "../test/journal.mjs";
import { loadCity, appWhere } from "../test/city.mjs";
import * as RP from "./firm-record-proxy.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await qaEngine();
const MONTHS = (process.env.MONTHS ?? "300,600,900,1200").split(",").map(Number);
const CITIES = Number(process.env.CITIES ?? 4);
const SIZES = (process.env.SIZES ?? "town").split(",");
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "selection.md");
const FLAT = process.env.MIND_FLAT === "1";
const A = E.qaRead("beliefAlpha");
E.rs.mind_flat(FLAT);
const SPREADS = [], SELS = [], LEARN = [], NETS = [];
const VERDICT = process.env.VERDICT ?? "";

/**
 * LEARNING (design §11 item 9): each January, every living firm's weight λ on
 * its own view in each class it is scored in, paired with the next year's
 * accuracy of its own view over the street's — the squared errors scored in
 * that year (the exponentially weighted sums less their decayed past, the
 * decay read off the weight N: N1 = d·N0 + (1 − d)/α) [M] — street less own.
 */
function learnRead(g, prev) {
  const now = new Map(), minds = E.qaRead("firmMinds");
  for (const r of g.rivals) for (const [k, lam] of Object.entries(minds[r.id]?.lambda ?? {})) {
    const e = r.fc?.e?.[k];
    if (!e || !(e[2] > 0)) continue;
    const key = `${r.id}|${k}`;
    now.set(key, { lam, e: [...e] });
    const p = prev.get(key);
    if (!p) continue;
    const d = Math.abs(p.e[2] - 1 / A) > 1e-9 ? (e[2] - 1 / A) / (p.e[2] - 1 / A) : 1;
    const nOwn = e[0] - d * p.e[0], nSt = e[1] - d * p.e[1];
    if (e[2] - d * p.e[2] > 0.5) LEARN.push({ lam: p.lam, gain: nSt - nOwn });
  }
  return now;
}

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels), P = c.parcels;
  const proxy = RP.recordProxy(() => E.qaRead("firmMinds"));
  let g = E.firstListings(E.newGame(7919 + ci, P, undefined, undefined, appWhere(c)), P, c.bbls);
  let m = 0, learnPrev = new Map();
  for (const until of MONTHS) {
    for (; m < until; m++) {
      proxy.before(g);
      const month = observe(E, `${size}/${ci}/${m}`, () => E.advanceMonth(g, P, c.bbls, c.adjacency));
      g = month.value;
      if (g.month !== m + 1) throw Error(`${size} #${ci} stopped at month ${g.month}`);
      proxy.after(g, month.legs);
      if (g.month % 12 === 0) learnPrev = learnRead(g, learnPrev);
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    }
    console.error(`${size} #${ci} month ${g.month}: ${g.rivals.filter((r) => r.failedM === undefined).length} firms`);
    SPREADS.push({ town: `${size} #${ci}`, m: g.month, r: RP.spreadAt(proxy, g.month, 7919 + ci) });
  }
  SELS.push(RP.selectionAt(proxy, `${size} #${ci}`));
  NETS.push({ town: `${size} #${ci}`, net: (g.rivals ?? []).filter((r) => r.record?.end?.why === "net").length, records: (g.rivals ?? []).filter((r) => r.record).length });
}

const L = [`# Does selection work (sizes ${SIZES.join(", ")} x ${CITIES} towns, months ${MONTHS.join(", ")}${process.env.WHERE === "0" ? ", old harness path WHERE=0" : ""})`, ""];
L.push(...RP.selectionReport(SPREADS, SELS, FLAT));
const sp = RP.spearman(LEARN.map((x) => x.lam), LEARN.map((x) => x.gain));
L.push("### 9. Learning: λ against the next year's accuracy over the street's (squared errors, street less own)", "",
  `${LEARN.length} firm-class-years: Spearman ${Number.isFinite(sp.rho) ? sp.rho.toFixed(2) : "—"}.`, "",
  "### 10. The record's safety-net closes (should be none)", "", "| town | records | safety-net closes |", "|---|---|---|",
  ...NETS.map((x) => `| ${x.town} | ${x.records} | ${x.net} |`), "");
if (VERDICT) {
  mkdirSync(dirname(VERDICT), { recursive: true });
  writeFileSync(VERDICT, JSON.stringify({ flat: FLAT, ...RP.selectionVerdict(SPREADS, SELS), learning: { n: LEARN.length, rho: sp.rho }, safetyNet: NETS.reduce((a, x) => a + x.net, 0) }, null, 1));
}
const md = L.join("\n") + "\n";
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md);
console.log(md);
