// Reproduce a campaign with its SEED, BW_SEED, BW_SIZE and HZ. On failure stderr
// includes the ordered inputs, including rejected actions and reload checkpoints.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

const seed = Number(process.env.SEED ?? 22), months = Number(process.env.HZ ?? 24);
assert(Number.isSafeInteger(months) && months > 0 && Number.isInteger(seed) && seed > 0 && seed <= 0xffffffff);
process.env.BW_SIZE ??= "hamlet";
process.env.BW_SEED ??= String(seed);
const E = await harnessEngine();
const { parcels: P, bbls: B, adjacency: A, seed: city } = loadCity(0, E.normalizeParcels);
E.loadTown(P, A);
let g = E.firstListings(E.newGame(seed, P, 20_000_000, { inherit: 4 }), P, B);
let rng = seed, rivals = 0, replayed = 0, checks = 0;
const pick = xs => xs[((rng = (Math.imul(1664525, rng) + 1013904223) >>> 0) % xs.length)];
const history = [], accepted = {}, rejected = {};
const run = { seed, city, size: process.env.BW_SIZE, months };
const money = (x, label) => assert(Number.isFinite(x), label);
// Same identity as conserve, measured after each input as well as each tick.
// Closing deposits and line draws can change cash without being earnings.
function unexplained(s) {
  let net = s.cash + (s.fund?.cash ?? 0) - (s.loc?.balance ?? 0);
  for (const h of Object.values(s.holdings))
    for (const t of h.tenants) net -= t.deposit ?? 0;
  for (const year of s.books ?? []) {
    for (const k of ["noi","sold","interest","borrowed","lpCalled","fees"]) net -= year[k] ?? 0;
    for (const k of ["debtSvc","leasing","capex","dev","taxes","bought","ga","lpDistributed"]) net += year[k] ?? 0;
  }
  return net;
}
let worst = 0;
function audit(previous) {
  if (previous) {
    const delta = unexplained(g) - unexplained(previous);
    worst = Math.max(worst, Math.abs(delta));
    assert(Math.abs(delta) <= 1000, "unexplained cash " + delta + " after " + history.at(-1));
  }
  checks++;
  money(g.cash, "cash");
  assert(g.econ.cpi > 0 && Number.isFinite(g.econ.cpi), "price level");
  const deeds = new Set(Object.keys(g.holdings));
  for (const r of g.rivals) {
    money(r.cash, r.id);
    assert(Number.isFinite(r.debt) && r.debt >= -0.01, "debt " + r.id);
    for (const b of r.bbls) {
      assert(!deeds.has(b), "duplicate deed " + b + " at " + r.id);
      deeds.add(b);
    }
  }
  for (const [b,h] of Object.entries(g.holdings)) {
    assert.equal(h.bbl, b);
    assert(h.occ == null || (h.occ >= 0 && h.occ <= 1), "occupancy " + b);
    if (h.loan) assert(Number.isFinite(h.loan.balance) && h.loan.balance >= 0, "mortgage " + b);
    if (g.developments[b]) assert.equal(h.tenants.length, 0, "occupied construction " + b);
  }
  const pool = g.facility?.bbls ?? [];
  assert.equal(new Set(pool).size, pool.length);
  for (const b of pool) assert(g.holdings[b], "missing collateral " + b);
}
function act(name, ...args) {
  history.push([g.month, name, ...args]);
  const previous = g;
  const r = E[name](g, P, ...args);
  const counts = r.err ? rejected : accepted;
  counts[name] = (counts[name] ?? 0) + 1;
  g = r.s;
  audit(previous);
  return r;
}
function refuse(name, ...args) {
  const before = g;
  assert(act(name, ...args).err, name + " unexpectedly accepted " + args);
  assert.equal(g.cash, before.cash);
  assert.deepEqual(g.holdings, before.holdings);
  assert.deepEqual(g.facility, before.facility);
}
function closingChecks() {
  const l = g.listings[0], pool = Object.keys(g.holdings);
  assert(l && pool.length >= 2, "opening needs a listing and two deeds");
  for (const price of [-1e6, 0]) refuse("executePurchase", l.bbl, price, "cash", false, 1);
  for (const product of ["missing-desk", "mezz"]) {
    assert.equal(E.buyQuote(g,P,l.bbl,l.ask,product,1).principal, 0);
    refuse("executePurchase", l.bbl, l.ask, product, false, 1);
    refuse("refinance", pool[0], product, 1);
  }
  for (const repeated of [Array(12).fill(pool[0]), [...pool,pool[0]]]) {
    assert(!E.facilityQuotes(g,P,repeated).some(q => q.available));
    refuse("openFacility", repeated, "harbor", 1);
  }
  refuse("openFacility", [...pool,l.bbl], "harbor", 1);
  const q = E.facilityQuotes(g,P,pool).find(q => q.available);
  if (q) {
    const before = g;
    assert(!act("openFacility", pool, q.productId, 1).err);
    assert.deepEqual(g.facility.bbls, pool);
    // repaid early, it also takes the prepayment penalty the loan's page shows
    const { balance } = g.facility, due = balance + E.facilityMetrics(g, P).penalty;
    if (g.cash >= due) {
      const funded = g;
      history.push([g.month, "repayFacility", balance, false]);
      const paid = E.repayFacility(g, balance, P, false);
      assert(!paid.err && !paid.s.facility);
      g = paid.s;
      assert(Math.abs(funded.cash - g.cash - due) < 0.01, `repaid for ${funded.cash - g.cash}, due ${due}`);
      audit(funded);
    }
    g = before; // independent positive control
  }
}
function decide() {
  const b = pick(Object.keys(g.holdings)), h = g.holdings[b];
  const l = pick(g.listings);
  if (h?.sale?.offer) return act("acceptSaleOffer", b);
  const talk = pick(Object.values(g.talks ?? {}));
  if (talk?.agreed) return act("closeDeal", talk.bbl, pick(["cash","harbor"]), 1);
  switch (pick(["bid","buy","finance","sell","lease","work","repay","exit","lease","bid","renew"])) {
    case "bid": if (l) return act("negotiate", l.bbl, Math.round(l.ask * pick([0.8,1,1.02])), false); break;
    case "buy": if (l && !g.talks?.[l.bbl]) {
      const product = pick(["cash","harbor","harborFloat"]);
      const quote = E.buyQuote(g,P,l.bbl,l.ask,product,1), before = g;
      if (!act("executePurchase", l.bbl, l.ask, product, false, 1).err) {
        assert(g.holdings[l.bbl] && !g.listings.some(x => x.bbl === l.bbl));
        if (quote.equity >= 0 && before.cash > quote.equity)
          assert(Math.abs(before.cash - g.cash - quote.equity) <= 1, "settlement " + l.bbl);
        refuse("executePurchase", l.bbl, l.ask, product, false, 1);
      }
      return;
    } break;
    case "finance": if (h) return act("refinance", b, pick(["harbor","cordage"]), 0.8); break;
    case "sell": if (h) return act("listForSale", b, Math.max(1,Math.round(h.costBasis * 1.05))); break;
    case "lease": if (g.lois.length) return act("respondLOI", pick(g.lois).id, pick(["accept","counter","decline"]), true); break;
    case "renew": if (h?.tenants.length) return act("blendExtend", b, 0); break;
    case "work": if (h) {
      if (E.resolveRec(P,g,b).class === "land") return act("startDevelopment", b, "industrial", 2, 0.6, "gmp");
      return act(pick(["startRenovation","demolish","buyOutTenants"]), b);
    } break;
    case "exit": if (talk) return act("walkAway", talk.bbl); break;
    case "repay": if (h?.loan) return act("paydownLoan", b, 10000); break;
  }
  if (h) refuse("paydownLoan", b, -1);
  else if (l) act("negotiate", l.bbl, l.ask, false);
}
const digest = () => createHash("sha256").update(E.heldText()).digest("hex");
try {
  audit();
  // a small town can open with nothing for sale: an owner no longer lists what no buyer would pay for (#2024)
  for (let i = 0; i < 6 && !g.listings.length; i++) { history.push([g.month,"advance"]); const before = g; g = E.advanceMonth(g,P,B,A); audit(before); }
  closingChecks();
  for (let i = 0; i < months && !g.gameOver; i++) {
    for (let j = 0; j < 4 && !g.gameOver; j++) decide();
    if (g.gameOver) break;
    history.push([g.month,"advance"]);
    const before = g;
    const checkpoint = i % 24 === 0 ? E.checkpoint(g) : null;
    g = E.advanceMonth(g,P,B,A);
    assert.equal(g.month, before.month + 1);
    if (checkpoint && g.cutOrder?.length === before.cutOrder?.length) {
      const first = digest();
      const copy = E.restoreCheckpoint(checkpoint);
      g = E.advanceMonth(copy,P,B,A);
      assert.equal(digest(), first, "reloaded month diverged");
      replayed++;
    }
    audit(before);
    rivals += g.rivals.length;
    if (g.month % 24 === 0) console.log("month", g.month, "cash", g.cash, "rivals", g.rivals.length);
  }
  console.log(JSON.stringify({...run, reached:g.month, gameOver:!!g.gameOver, checks, replayed, rivals, worst, accepted, rejected, digest:digest()}));
} catch (error) {
  console.error(JSON.stringify({...run, history}));
  throw error;
}
