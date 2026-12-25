// INVESTOR REPUTATION — the score, the street's ranking and the bands.
//   pnpm engine && node test/reputation.mjs
//
// A. The evidence machinery against the worked tables in
//    CAPITAL_RAISING_PLAN.md §3.4 (shrinkage, size weights, fading).
// B. The street in a real game: a new player starts at 0 near the bottom,
//    incumbents open on a derived prehistory, the ranking is strict.
// C. A player's record moving its band: clean deals build it slowly, an
//    upgrade waits out a second quarter, a loss takes it down at once, and the
//    band sets the syndication terms.
// D. Rivals on the same formula: a firm's record is what it realised — deal
//    investors' multiples, deeds lost, sales on its own schedule or in
//    trouble — never credit for merely being alive; and in a real game the
//    street's record fills from real sales.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();

let fails = 0;
const ok = (c, m) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${m}`); if (!c) fails++; };
const near = (a, b, t) => Math.abs(a - b) <= t;

const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(9501, parcels, 2_500_000), parcels, bbls);
E.sync(g);

// ── A ───────────────────────────────────────────────────────────────────────
console.log("\nA. the evidence machinery, against the plan's worked tables");
ok(E.outcomeEvidence(0.20, 0.13, 2.0) === 8, "exceptional: beat by 5+ points at 2.0x → +8");
ok(E.outcomeEvidence(0.16, 0.13, 1.5) === 6, "beat by 3 points → +6");
ok(E.outcomeEvidence(0.13, 0.13, 1.5) === 4, "met → +4");
ok(E.outcomeEvidence(0.10, 0.13, 1.3) === -8, "missed by 3, still made money → −8");
ok(E.outcomeEvidence(0.05, 0.13, 1.1) === -15, "missed by 8, money back → −15");
ok(E.outcomeEvidence(0.10, 0.13, 0.8) === -30 && E.outcomeEvidence(0, 0, 0.3) === -60, "losses by the multiple: 0.8x → −30, 0.3x → −60");
const deals = (k, ev, equity, m0 = 0) => Array.from({ length: k }, (_, i) => {
  const size = E.sizeWeight(equity);
  return { m: m0 + i, ev: ev > 0 ? ev * size : ev, size: ev > 0 ? size : 0, kind: "investor", label: "t" };
});
const sc = (ev, now = 20) => E.scoreOf(ev, now);
ok(near(sc(deals(5, 4, 2e6)).score, 11.1, 0.2), `5 clean small deals → +11 (got ${sc(deals(5, 4, 2e6)).score.toFixed(1)})`);
ok(near(sc(deals(10, 4, 2e6)).score, 28.6, 0.2), `10 clean small deals → +29 (got ${sc(deals(10, 4, 2e6)).score.toFixed(1)})`);
ok(near(sc(deals(4, 8, 25e6)).score, 52, 1), `4 big ($25M) exceptional deals → +52 (got ${sc(deals(4, 8, 25e6)).score.toFixed(1)})`);
ok(near(sc(deals(1, 8, 100e6)).score, 14, 1), `1 huge exceptional deal → +14, still luck (got ${sc(deals(1, 8, 100e6)).score.toFixed(1)})`);
{
  const rec = deals(12, 4, 2e6);
  const before = sc(rec).score;
  const after = sc([...rec, { m: 20, ev: -30, size: 0, kind: "investor", label: "loss" }]).score;
  ok(near(before - after, 30, 0.01), `a loss lands in full, unshrunk: ${before.toFixed(1)} → ${after.toFixed(1)}`);
  ok(near(sc(rec, 11 + 84).score, sc(rec, 20).score, 0.01), "a record holds its weight through seven quiet years");
  ok(sc(rec, 11 + 84 + 120).score === 0, "and is gone ten years after that");
}
ok(E.floorBand({ score: 30, n: 10, deals: 10, investorDeals: 0 }) === "Proven" && E.floorBand({ score: 45, n: 10, deals: 10, investorDeals: 0 }) === "Proven",
  "Institutional needs a realised investor vehicle; the floor holds the rest at Proven");
ok(E.floorBand({ score: -20, n: 0, deals: 0, investorDeals: 0 }) === "Questioned" && E.floorBand({ score: -50, n: 0, deals: 0, investorDeals: 0 }) === "Toxic", "Questioned and Toxic are absolute");
ok(E.rankBand(1, 30) === "Blue-chip" && E.rankBand(30, 30) === "Unknown", "rank bands: #1 is Blue-chip by rank, last is Unknown");
ok(E.termsLine(E.BAND_TERMS.Proven) === "9% pref · 20% to you above a 12% IRR · 30% above a 18% IRR", `terms read: ${E.termsLine(E.BAND_TERMS.Proven)}`);

// ── B ───────────────────────────────────────────────────────────────────────
console.log("\nB. the street, in a real game");
for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
{
  const st = E.rankStreet(g);
  const me = st.find((x) => x.id === "you");
  const ranks = new Set(st.map((x) => x.rank));
  const bands = {}; for (const f of st) bands[f.band] = (bands[f.band] ?? 0) + 1;
  console.log(`  ${st.length} firms · ${JSON.stringify(bands)} · you #${me.rank} at ${me.score}`);
  ok(ranks.size === st.length && Math.min(...ranks) === 1, "the ranking is strict: one #1, no shared places");
  // Near the bottom means behind every firm with a record. New names — the
  // town's builders the day they set up, the player — share a record of none.
  ok(me.score === 0 && st.filter((f) => f.score > 0).every((f) => f.rank < me.rank), `a new player starts at 0, behind every firm with a record (#${me.rank} of ${st.length}; ${st.filter((f) => f.score > 0).length} have one)`);
  ok(st[0].score > 5, `incumbents open on a record their capital implies (#1 ${st[0].name} at ${st[0].score})`);
  ok(g.reputation?.band === "Unknown", "and the player's band is Unknown");
}

// ── C ───────────────────────────────────────────────────────────────────────
console.log("\nC. a record moving the band, and the band setting the terms");
{
  // Clean own-money deals, $6M of equity each, met their plans.
  const add = (k, irr, plan, mult, eq = 6e6) => {
    for (let i = 0; i < k; i++) g.exits.push({ bbl: `x${g.exits.length}`, address: `Test ${g.exits.length}`, boughtM: g.month - 36, soldM: g.month, price: 1, basis: 1, gain: 0, equityIn: eq, equityOut: eq * mult, irr, planIrr: plan });
  };
  add(6, 0.16, 0.15, 1.6);
  E.updateReputation(g);
  const r1 = E.reputationNow(g);
  console.log(`  after 6 met deals: score ${r1.score} · #${r1.rank} of ${r1.of} · today ${r1.bandNow} · held ${g.reputation.band} (pending ${g.reputation.pending ?? "—"})`);
  ok(r1.score > 10, `six clean deals build a score (${r1.score})`);
  const firstBand = g.reputation.band;
  ok(firstBand === "Unknown" || E.bandIdx(r1.bandNow) <= E.bandIdx("Unknown"), "an upgrade does not land on the first quarter it is earned");
  g.month += 3; E.updateReputation(g);
  console.log(`  a quarter later: held ${g.reputation.band}`);
  ok(E.bandIdx(g.reputation.band) >= E.bandIdx(r1.bandNow), `two quarters at the new band and it holds (${g.reputation.band})`);
  const terms = E.playerTerms(g);
  ok(terms.perOwn >= 3 && terms.hurdles[0] <= 0.10, `the band sets the terms: $${terms.perOwn} per $1 at a ${terms.hurdles[0] * 100}% pref`);
  // A heavy loss on a deal as big as the rest together.
  g.exits.push({ bbl: "loss", address: "Test loss", boughtM: g.month - 36, soldM: g.month, price: 1, basis: 1, gain: 0, equityIn: 36e6, equityOut: 36e6 * 0.5, irr: -0.2, planIrr: 0.15 });
  E.updateReputation(g);
  console.log(`  after a 0.5x loss: score ${E.reputationNow(g).score} · held ${g.reputation.band}`);
  ok(E.bandIdx(g.reputation.band) < E.bandIdx(terms.band), `a loss takes the band down at once (${terms.band} → ${g.reputation.band})`);
}

// ── C2 ──────────────────────────────────────────────────────────────────────
console.log("\nC2. one bad sale of your own does not end a career, a run of them does");
{
  const base = { ...g, exits: [], sponsor: { ...g.sponsor, events: [] }, month: 120 };
  delete base.reputation;
  const sale = (k, mult, equity, over = {}) => Array.from({ length: k }, (_, i) => ({ bbl: `c${mult}${i}`, address: `${mult}x ${i}`, boughtM: 80, soldM: 119 - i, price: 1, basis: 1, gain: 0, equityIn: equity, equityOut: equity * mult, irr: null, ...over }));
  const read = (exits, more = {}) => { const s = { ...base, ...more, exits }; delete s.reputation; E.touched?.(s); return E.reputationNow(s); };
  const floor = (r) => (r.score < -40 ? "Toxic" : r.score < -10 ? "Questioned" : "Unknown or better");
  const show = (n, r) => { console.log(`  ${n}: ${r.score} ${floor(r)} · ${r.evidence.map((e) => e.now).join(" ")}`); return r; };
  const one = show("one 0.66x sale, $250K in", read(sale(1, 0.66, 250e3))), big = show("one 0.66x sale, $2M in", read(sale(1, 0.66, 2e6)));
  ok(one.score < 0 && one.score > -10 && big.score < one.score && big.score > -10, "one bad sale costs points and leaves the name Unknown, a larger one more");
  const good = show("the same among six good ones", read([...sale(1, 0.66, 2e6), ...sale(6, 1.7, 2e6)]));
  ok(good.score > 0, "among good ones it is outweighed");
  const small = show("four 0.66x sales, $250K in each", read(sale(4, 0.66, 250e3)));
  ok(floor(small) === "Questioned", "four small ones: Questioned");
  const run = show("four 0.66x sales, $2M in each", read(sale(4, 0.66, 2e6)));
  ok(run.score < -40, "four in a row are a pattern: Toxic");
  ok(read([...sale(3, 0.66, 2e6), ...sale(1, 1.7, 2e6)]).score > read(sale(3, 0.66, 2e6)).score, "a good deal never makes a record worse");
  const lost = show("one building lost to its lender", read([], { sponsor: { ...base.sponsor, events: [{ m: 119, kind: "seized", address: "x" }] } }));
  ok(floor(lost) === "Questioned", "a building lost to its lender lands in full: Questioned");
  for (const r of [one, big, good, run, lost]) ok(near(r.evidence.reduce((n, e) => n + e.now, 0), r.score, 0.05 * r.evidence.length + 0.06), `the points add up to the score (${r.score})`);
  ok(one.evidence[0].offM === 119 + 120 && read(sale(1, 0.66, 250e3, { soldM: 0 })).evidence[0].now === 0, "and are off the record ten years on");
  ok(run.mend.fades.m > 120 && run.mend.fades.band === "Questioned" && run.mend.deal.by > 0, `what mends it: ${JSON.stringify(run.mend)}`);
  ok(one.mend === null, "nothing to mend at Unknown");
}

// ── D ───────────────────────────────────────────────────────────────────────
console.log("\nD. rivals on the same formula as the player");
{
  const mk = (over = {}) => ({ id: "t", name: "Test Co", capital: "developer_owner", cash: 0, debt: 0, bbls: [], targetLtv: 0.6, bornM: 24, aum: 10e6, ...over });
  const h = { ...g, month: 120 };
  const alive = mk();
  ok(E.scoreOf(E.rivalEvidence(h, alive), h.month).score === 0, "a firm founded in the game with nothing sold has no record — tenure is not a record");
  const seller = mk();
  for (let i = 0; i < 4; i++) { h.month = 60 + 12 * i; E.noteRealised(h, seller, undefined, 5e6, 0); }
  h.month = 120;
  const s1 = E.scoreOf(E.rivalEvidence(h, seller), h.month);
  ok(seller.realised.length === 4 && seller.realised.every((x) => x.mult === undefined && !x.forced && x.eq === 2e6), "an own-money sale is a row at the equity it carried (price at target leverage)");
  ok(s1.score > 0 && s1.deals === 4, `four sales on its own schedule build a record (${s1.score.toFixed(1)})`);
  const troubled = mk({ stressMs: 3 });
  h.month = 110; E.noteRealised(h, troubled, undefined, 5e6, 0); h.month = 120;
  ok(troubled.realised[0].forced && E.rivalEvidence(h, { ...troubled, stressMs: 0 })[0].ev < 0, "a sale made in trouble counts against the firm (−8, the missed-plan row)");
  const syn = mk();
  E.noteRealised(h, syn, { lp: 9e6, gp: 1e6, m: 60 }, 30e6, 13.5e6);
  ok(syn.realised[0].lp && syn.realised[0].mult === 1.5 && syn.realised[0].eq === 10e6, "a syndicated deed records its deal investors' multiple (1.5x)");
  const burnt = mk();
  E.noteRealised(h, burnt, { lp: 9e6, gp: 1e6, m: 60 }, 0, 0, true);
  const sb = E.scoreOf(E.rivalEvidence(h, burnt), h.month);
  ok(burnt.realised[0].mult === 0 && sb.score <= -40, `a syndicated deed lost to its lender is a 0x loss on the record (${sb.score.toFixed(1)})`);
  // The opening roster keeps its derived prehistory; it fades unless the firm keeps realising.
  const vet = mk({ bornM: 0, eqHist: [[0, 40e6]] });
  ok(E.scoreOf(E.rivalEvidence({ ...h, month: 0 }, vet), 0).score > 5, "an incumbent opens on its derived prehistory");
  ok(E.scoreOf(E.rivalEvidence({ ...h, month: 240 }, vet), 240).score === 0, "and twenty quiet years later it has faded to nothing");
}
{
  let q = g;
  for (let m = q.month; m < 60; m++) q = E.advanceMonth(q, parcels, bbls, adjacency);
  const live = q.rivals.filter((r) => r.failedM === undefined && r.retiredM === undefined);
  const rows = live.flatMap((r) => r.realised ?? []);
  const lost = rows.filter((x) => x.mult === 0).length, lp = rows.filter((x) => x.lp).length, forced = rows.filter((x) => x.forced).length;
  const st = E.rankStreet(q);
  const bands = {}; for (const f of st) bands[f.band] = (bands[f.band] ?? 0) + 1;
  console.log(`  year 5: ${rows.length} deeds realised by ${live.length} living firms (${lp} syndicated, ${lost} lost, ${forced} sold in trouble) · ${JSON.stringify(bands)} · #1 ${st[0].name} at ${st[0].score}`);
  ok(rows.length > 0, "the street's record fills from real sales");
  ok(rows.every((x) => x.eq > 0 && q.month - x.m <= 360), "every row is sized and inside the thirty-year window");
}

console.log(fails ? "\nFAIL" : "\nPASS — the record, the rank and the terms agree");
process.exit(fails ? 1 : 0);
