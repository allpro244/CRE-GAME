// HOW WE PROVE THE COMPETITORS ARE SMART AND HARD TO BEAT
// (COMPETITORS_REBUILD_PLAN.md §15). Measured, not asserted.
//
// Sections, each added by the step that makes it measurable:
//   variety    (step 4) in each sale's room: how many firms bid, how many
//              kinds of money, how many distinct plans, the spread of their
//              limits, and how often the two best bidders priced different plans;
//   headroom   (step 4) each bid against its bidder's limit, by kind of sale
//              (sealed rounds tight; negotiated sales with room, step 5);
//   negotiation, exploits, discipline, selection — steps 5, 6 and 9.
//
// Read only: it advances the towns with the engine as it is and asks.
//   node tools/competitor-proof.mjs            (SIZES=town,city CITIES=2 MONTHS=24,60)
//   OUT=tools/out/competitor-proof.md
//   WHERE=0  the old harness path: newGame without the map's size (test/city.mjs
//            appWhere). The default opens each town as the game does.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = (process.env.MONTHS ?? "24,60").split(",").map(Number);
const CITIES = Number(process.env.CITIES ?? 2);
const SIZES = (process.env.SIZES ?? "town,city").split(",");
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "competitor-proof.md");

const q = (a, p) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const trip = (a, d = f2) => `${d(q(a, 0.1))} / ${d(q(a, 0.5))} / ${d(q(a, 0.9))}`;
const push = (o, k, v) => { (o[k] ??= []).push(v); };
const inc = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };

// the plan a bid was priced on, read off its label (plans.ts label: one phrase per plan)
const PLAN_OF = [[/^hold/, "hold"], [/^let the empty/, "lease_up_hold"], [/^lease up and sell/, "lease_up_sell"], [/^reposition/, "reposition"],
  [/^convert/, "convert"], [/^tear down/, "redevelop"], [/^move its own/, "occupy"], [/^bank the land/, "land_bank"]];
const planKind = (label) => label ? (PLAN_OF.find(([re]) => re.test(label))?.[1] ?? "other") : "?";

const V = { rooms: { building: [], land: [] }, kinds: { building: [], land: [] }, plans: { building: [], land: [] }, spread: { building: [], land: [] },
  topDiffers: { building: [0, 0], land: [0, 0] }, kindsIn: {}, head: {}, mixByClass: {} };

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(7919 + ci, P, undefined, undefined, appWhere(c)), P, c.bbls);
  let m = 0;
  for (const until of MONTHS) {
    for (; m < until; m++) { g = E.advanceQuarter(g, P, c.bbls, c.adjacency); if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; }
    const lis = (g.listings ?? []).filter((li) => li.ask > 0 && !li.halfBuilt);
    console.error(`${size} #${ci} month ${g.month}: ${E.livingRivals(g).length} firms, ${lis.length} listings`);
    for (const li of lis) {
      const rec = E.resolveRec(P, g, li.bbl);
      if (!rec) continue;
      const land = rec.class === "land" || !(rec.bldgArea > 0);
      const kind = land ? "land" : "building";
      const round = land ? E.landBidRound(g, P, rec, li, true) : E.bidRound(g, P, rec, { ...li, raw: true });
      const bids = round.bids.filter((b) => b.max > 0);
      V.rooms[kind].push(bids.length);
      if (!bids.length) continue;
      const srcs = bids.map((b) => E.mindOf(g, b.r).capital);
      V.kinds[kind].push(new Set(srcs).size);
      const plans = bids.map((b) => planKind(b.plan));
      V.plans[kind].push(new Set(plans).size);
      const maxes = bids.map((b) => b.max);
      if (bids.length >= 3) V.spread[kind].push(q(maxes, 0.9) / Math.max(1, q(maxes, 0.1)));
      const byMax = [...bids].sort((a, b) => b.max - a.max);
      if (byMax.length >= 2) { V.topDiffers[kind][1]++; if (planKind(byMax[0].plan) !== planKind(byMax[1].plan)) V.topDiffers[kind][0]++; }
      for (const s of new Set(srcs)) inc(V.kindsIn, `${kind === "land" ? "land" : rec.class} · ${s}`);
      inc(V.mixByClass, kind === "land" ? "land" : rec.class);
      for (const b of bids) push(V.head, `${kind} · ${li.distress ? "distress" : "voluntary"} · ${li.open ? "open outcry" : "sealed"}`, b.bid / b.max);
    }
  }
}

const L = [];
L.push(`# Competitor proof (sizes ${SIZES.join(", ")} x ${CITIES} towns, months ${MONTHS.join(", ")}${process.env.WHERE === "0" ? ", old harness path WHERE=0" : ""})`, "");
L.push("## Variety: each sale's room", "", "| | bidders (p10 / median / p90) | kinds of money | distinct plans | limit spread, p90/p10 of the room (rooms of 3+) | two best limits on different plans |", "|---|---|---|---|---|---|");
for (const k of ["building", "land"]) {
  const td = V.topDiffers[k];
  L.push(`| ${k}s (${V.rooms[k].length} rooms) | ${trip(V.rooms[k], (x) => String(x ?? "—"))} | ${trip(V.kinds[k], (x) => String(x ?? "—"))} | ${trip(V.plans[k], (x) => String(x ?? "—"))} | ${trip(V.spread[k])} | ${td[1] ? Math.round(100 * td[0] / td[1]) + "%" : "—"} of ${td[1]} |`);
}
L.push("", "### Which kinds of money are in the rooms (share of a class's rooms each kind bids in)", "", "| class · kind of money | share of rooms |", "|---|---|");
for (const [k, n] of Object.entries(V.kindsIn).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${Math.round(100 * n / V.mixByClass[k.split(" · ")[0]])}% |`);
L.push("", "## Headroom: each bid over its bidder's limit, by kind of sale", "", "| sale | bids | bid / limit (p10 / median / p90) |", "|---|---|---|");
for (const [k, a] of Object.entries(V.head).sort()) L.push(`| ${k} | ${a.length} | ${trip(a)} |`);
const md = L.join("\n") + "\n";
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md);
console.log(md);
