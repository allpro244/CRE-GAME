// WHY THE STREET DOES NOT RE-LEVER (LENDER_APPRAISAL_PLAN.md step 7). At each
// sample month, every building a firm owns is put through the cash-out test
// its balloon runs (rivals.ts tickMaturities, the renewal branch: "A FIRM THAT
// LEVERS RE-LEVERS AT RENEWAL"), as if the balloon fell today, and the first
// condition that stops the cash-out is counted:
//   noLoan    no row on the deed: nothing falls due, so the test never runs
//   noHead    min(aim × value, desk proceeds) − what is owed ≤ 0
//   noRoom    the firm's whole book is at its leverage aim (aim × AUM − debt ≤ 0)
//   negLev    NOI / value (plus the firm's underwritten growth, step 7) under the coupon
//   noGain    the spread over the term does not pay the table (streetLoanCost)
//   noDesk    no desk has room for the firm (deskWithRoom)
//   pass      it would take cash out
// Also: the share of the firms' buildings that carry a loan at all, and the
// months to the next balloon on those that do.
//   SEED=4242 AT=60,120,240 node tools/playtest/cashout-why.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "60,120,240").split(",").map(Number);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor((s.length - 1) / 2)].toFixed(3) : null; };
const last = Math.max(...AT);
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const why = {}, toBalloon = [], spreadA = [], growthA = [], yieldA = [], ltvNow = [], aimA = [], bookLev = [];
  let n = 0;
  for (const r of g.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    const aum = r.aum ?? 0;
    if (aum > 0) { bookLev.push((r.debt ?? 0) / aum); aimA.push(E.ltvAim(g, r)); }
    for (const b of r.bbls ?? []) {
      const rec = E.resolveRec(parcels, g, b);
      if (!rec || !(rec.bldgArea > 0) || rec.class === "land") continue;
      n++;
      const row = E.rowOn(g, r, b);
      const tag = (k) => { why[k] = (why[k] ?? 0) + 1; };
      if (!row || !(row.balance > 0)) { tag("noLoan"); continue; }
      toBalloon.push(row.maturityM - g.month);
      const { v, noi } = E.markAsset(g, r, rec, true);
      if (!(v > 0)) { tag("noValue"); continue; }
      ltvNow.push(row.balance / v);
      const refi = E.streetRefiProceeds(g, v, noi, E.ltvCeiling(g, r));
      const aim = E.ltvAim(g, r);
      const head = Math.round(Math.min(aim * v, refi.principal) - row.balance);
      const bookRoom = Math.round(aim * aum - (r.debt ?? 0));
      const take = Math.min(head, bookRoom);
      // total return over the coupon where the engine has it (plans.ts
      // heldGrowth, lender plan step 7); the going-in yield alone before it
      const g7 = E.heldGrowth && !process.env.YIELD_ONLY ? E.heldGrowth(g, r, rec, noi / v) : 0;
      const spread = noi / v + g7 - row.ratePct / 100;
      spreadA.push(spread); growthA.push(g7); yieldA.push(noi / v);
      // the renewed note's term is the desk's; the row's own original term stands in
      const termY = Math.max(1, (row.maturityM - (row.originM ?? g.month)) / 12);
      if (head <= 0) tag("noHead");
      else if (bookRoom <= 0) tag("noRoom");
      else if (!(spread > 0)) tag("negLev");
      else if (!(spread * take * termY > E.streetLoanCost(row, take, process.env.OLD_FEE ? row.balance + take : take))) tag("noGain");
      else if (!E.deskWithRoom(g, r.id, take)) tag("noDesk");
      else tag("pass");
    }
  }
  const share = Object.fromEntries(Object.entries(why).map(([k, c]) => [k, +(c / n).toFixed(3)]));
  console.log(JSON.stringify({ seed: SEED, m, n, share, monthsToBalloon: med(toBalloon), ltvOnBook: med(ltvNow), spread: med(spreadA), growth: med(growthA), yield: med(yieldA), firmLev: med(bookLev), firmAim: med(aimA), rate: +g.econ.indexRate.toFixed(2) }));
}
