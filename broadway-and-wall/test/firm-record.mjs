// THE FIRM RECORD'S LP IDENTITY (competitor rebuild step 9, PR 9.01; design
// step9-final §1.5). The record (rivalbook.rs) must carry exactly the outside
// equity that crosses each firm's account, step by step through each month:
//
//   flows      Σ record.cf the step wrote (less the in-kind `ik` pairs) equals
//              what the firm's investors paid in or took out, within $1 per
//              firm per step. That is measured away from the record: the cash
//              the fund-raising alone puts in the account; the journal's lines
//              for deal calls, deal shares and distributions; and a capital
//              call by what it takes off the uncalled commitments and the
//              distributions on the firm's books. Left out: the openings (a
//              firm born in the step opens its record at that NAV) and the
//              terminal payments, checked against end.v below;
//   ends       a cash wind-up or a take-private closes at what was paid out;
//              a take-over closes the target at the price the raider paid;
//   safety net no record closed by the safety net ("net"): every ending has
//              its own close.
//
//   node test/firm-record.mjs
//   SEEDS=... MONTHS=...      defaults: seed 11, 60 months (the design's seven
//                             seeds are SEEDS=11,22,7777,4242,550991,12007,909)
//   PROGRESS=1                a line a year
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "11").split(",").map(Number);
const MONTHS = +(process.env.MONTHS ?? 60);

let fails = 0, checks = 0, maxDiff = 0, flowsSeen = 0;
const ends = {}, seen = { raise: 0, call: 0, dist: 0, deal: 0 };
const told = {};
const fail = (msg, what = "other") => { fails++; if ((told[what] = (told[what] ?? 0) + 1) <= 5) console.log("FAIL " + msg); };
const t0 = Date.now();

/** What a firm's investors paid in over one step (out is negative), and what it paid them as it closed. */
function investors(x) {
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const legs = (f, ...cats) => x.legs.filter((l) => l.f === f && cats.includes(l.cat)).map((l) => l.d);
  const dists = legs("cash", "dist"), deal = sum(legs("cash", "call", "jvShare"));
  // A wind-up's payment is the last a firm makes; a builder's shell pays out the cash it held as the step opened.
  const shell = x.end?.why === "woundUp" && x.step !== "tickRivals";
  const paid = shell ? x.cash0 : x.end?.why === "woundUp" && x.end.v > 0 ? -(dists.at(-1) ?? 0) : 0;
  // (a call with its own line in the journal is in `deal` already)
  // A call comes off the commitments, then off the distributions (workout.rs call_capital). A merger, a take-over, a
  // dead firm's estate, a closed shell and an opening move those books with no call, and so does a released commitment.
  const noCall = shell || x.born || x.dead || x.step === "tickCorporate" || x.end?.why === "takeover";
  const committed = x.released ? 0 : sum(legs("uncalled", "commit", "release", "call")) - x.dUncalled;
  const books = noCall ? 0 : committed - sum(dists) - x.dDistributed;
  // what of the journal's calls did not come off the commitments came off the distributions, and is in `books` too
  const twice = Math.max(0, Math.min(books, sum(legs("cash", "call")) + sum(legs("uncalled", "call"))));
  const call = books - twice;
  if (x.raise) seen.raise++;
  if (call || legs("uncalled", "call").length) seen.call++;
  if (dists.length) seen.dist++;
  if (deal) seen.deal++;
  return { flow: x.raise + call + deal + sum(dists) + (shell ? 0 : paid), paid };
}

// A take-over closes the target at the price the raider paid its owners.
{
  // (whether any firm is worth more to a raider than its ask is that raider's view, so the street's firms take turns)
  let target = null, before;
  search: for (const seed of [12007, 11, 73303]) {
    const street = E.newGame(seed, parcels);
    for (const x of street.rivals.filter((r) => !r.builderProf && r.bbls.length)) {
      const c = structuredClone(street), raider = c.rivals.find((r) => r.id === x.id);
      raider.capital = "opportunity_fund"; raider.mind = E.foundMind(c, raider);
      raider.heldSince = {}; raider.cash = 400_000_000; raider.stressMs = 0;
      for (let y = 0; y < 40; y++) {
        c.month = 6 + 12 * y;
        before = new Map(c.rivals.map((r) => [r.id, r.distributed ?? 0]));
        E.tickRivalTakeovers(c, parcels);
        target = c.rivals.find((r) => r.takenOverBy === raider.id) ?? null;
        if (target) break search;
      }
    }
  }
  const paid = target && target.distributed - before.get(target.id), end = target?.record?.end;
  if (!(paid > 0)) fail("no firm was taken over: the price was not checked");
  else if (end?.why !== "takeover" || Math.abs(end.v - paid) > 1) fail(`${target.name}: taken over at ${end?.v} (${end?.why}), its owners paid ${paid}`);
}

let g;
for (const seed of SEEDS) {
  g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  for (let k = 0; k < MONTHS; k++) {
    if (g.gameOver) { g.gameOver = null; g.cash = 6e6; }
    const moved = E.watchedMonth(g), m = g.month;
    const firm = new Map(g.rivals.map((r) => [r.id, r]));
    for (const x of moved) {
      const r = firm.get(x.id), { flow, paid } = investors(x), d = Math.abs(x.flow - flow);
      if (flow) flowsSeen++;
      maxDiff = Math.max(maxDiff, d);
      if (d > 1) fail(`seed ${seed} m${m} ${x.step} ${r.name}: record flows ${x.flow}, investors ${flow}`, "flows");
      if (!x.end) continue;
      ends[x.end.why] = (ends[x.end.why] ?? 0) + 1;
      if (x.end.why === "net") fail(`seed ${seed} m${m} ${r.name}: closed by the safety net (${r.endReason})`);
      if (x.end.why === "woundUp" && Math.abs(x.end.v - paid) > 1) fail(`seed ${seed} m${m} ${r.name}: wound up at ${x.end.v}, paid out ${paid}`);
      if (x.end.why === "takeover" && Math.abs(x.end.v - x.dDistributed) > 1) fail(`seed ${seed} m${m} ${r.name}: taken over at ${x.end.v}, its owners paid ${x.dDistributed}`);
    }
    for (const r of g.rivals) {
      const rec = r.record;
      if (!rec) {
        if (r.failedM === undefined) fail(`seed ${seed} m${m} ${r.name}: a living firm with no record`, "no record");
        continue;
      }
      checks++;
      if (!(rec.idx >= 0) || rec.cf.length % 2 || rec.yr.length % 3) fail(`seed ${seed} m${m} ${r.name}: malformed record`);
      if (r.failedM !== undefined && !rec.end) fail(`seed ${seed} m${m} ${r.name}: dead with an open record`);
    }
    if (process.env.PROGRESS && m % 12 === 0) console.log(`  seed ${seed} m${m}: ${checks} firm-months, ${flowsSeen} with flows, ends ${JSON.stringify(ends)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  console.log(`seed ${seed}: ${g.rivals.length} firms, ${g.rivals.filter((r) => r.record?.end).length} ended (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

// A capital call puts in the account what it writes on the record, to the dollar.
{
  let called = 0;
  for (const r of E.livingRivals(g).filter((x) => x.uncalled > 0 && x.record).slice(0, 12)) {
    const c = structuredClone(g), x = c.rivals.find((y) => y.id === r.id), cash = x.cash;
    const got = E.callCapital(c, x, 2e6);
    if (!(got > 0)) continue;
    const [m, cf] = x.record.cf.slice(-2);
    if (x.cash - cash !== got || m !== c.month || cf !== -got) fail(`${r.name}: a call of ${got} put ${x.cash - cash} in the account and ${-cf} on the record`);
    if (++called === 4) break;
  }
  if (!called) fail("no firm could call its investors: the call was not checked");
}

// A take-private closes the record at the cash the firm held, with its own share of any building held with partners: that
// building is sold to you first, and the partners' share leaves on the record as the sale's flow, and its credit
// line is repaid and the tax on its gain paid.
{
  g.cash = 5e9;
  const q = E.reading(g, () => E.livingRivals(g).filter((r) => r.bbls.length).map((r) => E.takePrivateQuote(g, parcels, r.id)))
    .filter((x) => x?.available && x.propertyEquity > 0 && x.ask > 0).sort((a, b) => a.ask - b.ask)[0];
  const res = q && E.offerTakePrivate(g, parcels, q.firmId, q.ask, "cash");
  const r = res?.s.rivals.find((x) => x.id === q.firmId), was = q && g.rivals.find((x) => x.id === q.firmId);
  const sales = (r?.realised ?? []).slice(was?.realised?.length ?? 0).reduce((a, x) => a + (x.deedCf?.out ?? 0), 0);
  const partners = (r?.record?.cf ?? []).slice(was?.record?.cf.length ?? 0).reduce((a, v, i) => a + (i % 2 ? v : 0), 0);
  const line = was?.lineBal ?? 0;   // its credit line, repaid out of the sale
  const tax = (r?.taxPaid ?? 0) - (was?.taxPaid ?? 0);   // on its gain, paid out of the sale
  const held = was && was.cash + sales - partners - line - tax;
  if (r?.record?.end?.why !== "takenPrivate") fail(`no firm was taken private (${res?.err ?? res?.msg ?? "none on offer"})`);
  else if (Math.abs(r.record.end.v - held) > 1) fail(`${r.name}: taken private at ${r.record.end.v}, held ${held}`);
}

console.log(`${checks} firm-months checked, ${flowsSeen} with outside flows (${Object.entries(seen).map(([k, n]) => `${n} ${k}`).join(", ")}); max |record - investors| $${maxDiff.toFixed(2)}; ends ${JSON.stringify(ends)}`);
for (const [what, n] of Object.entries(seen)) if (!n) fail(`no ${what} seen: that flow was not checked`);
if (fails) { console.log(`${fails} failure(s): ${Object.entries(told).map(([k, n]) => `${k} ${n}`).join(", ")}`); process.exit(1); }
console.log("PASS firm record: LP identity, terminal values, no safety-net close");
