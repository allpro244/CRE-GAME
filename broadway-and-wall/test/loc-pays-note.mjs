// THE LINE PAYS THE NOTE — an overdrawn account with an open revolver is not
// a missed payment.
//
//   node test/loc-pays-note.mjs
//
// fundCashNeed drew exactly the payment into an account that was already
// overdrawn, left it overdrawn, and paid nothing. The facility then reported
// its cheque "short" — month one, month two — with millions undrawn on the
// line, until month-end coverCashShortfall filled the hole and the clock reset.
// The owner's report: "when you have plenty of LOC you get a notification,
// typically for 2 months only, that you haven't paid your note."
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import { qaEngine } from "./qa-engine.mjs";
const E = await qaEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

function pay(s,amount){
  E.checkpoint(s);
  const r=E.qaRead("linePayment","",amount);
  s.cash=r.cash;
  s.loc=r.loc;
  E.touched(s);
  return r.paid;
}
let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nTHE LINE PAYS THE NOTE\n");

const { parcels, bbls } = loadCity(0, E.normalizeParcels);

// --- 1. fundCashNeed: overdrawn cash + open line pays in full -------------
{
  const g = { cash: -400_000, loc: { balance: 0, drawnTotal: 0, interestPaid: 0 } };
  // Bypass the borrowing base: a stub state with a fixed limit is all this
  // arithmetic needs. locAvailable reads the real state, so use a real game.
  let s = E.firstListings(E.newGame(77201, parcels, 80_000_000), parcels, bbls);
  for (const L of (s.listings ?? []).slice(0, 12)) {
    const rec = E.resolveRec(parcels, s, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const r = E.executePurchase(s, parcels, L.bbl, L.ask, "cash", false, 1);
    if (!r.err) s = r.s;
  }
  s.cash = g.cash;
  s.loc = g.loc; E.touched(s);
  const room = E.locAvailable(s, parcels);
  check(room > 1_000_000, `line has room ($${(room / 1e6).toFixed(2)}M)`);
  const paid = pay(s,100_000);
  check(paid === 100_000, `overdrawn account pays the note from the line (paid $${paid})`);
  check(s.cash >= 0, `the draw also fills the hole (cash $${Math.round(s.cash)})`);

  // Line short of hole + note: the note still has first call on the draw.
  s.cash = -400_000;
  s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  // The limit reads net worth, which the balance itself moves, so walk the
  // balance up until about 150K of room is left.
  E.touched(s);
  let room2 = E.locAvailable(s, parcels);
  for (let i = 0; i < 40 && room2 > 200_000; i++) {
    s.loc.balance += Math.round((room2 - 150_000) * 0.5);
    E.touched(s);
    room2 = E.locAvailable(s, parcels);
  }
  const paid2 = pay(s,100_000);
  check(room2 >= 100_000 && paid2 === 100_000, `a thin line pays the note before the hole (room $${Math.round(room2)}, paid $${paid2})`);
}

// --- 2. A facility month on an overdrawn account: no arrears, one notice --
{
  let g = E.firstListings(E.newGame(77101, parcels, 80_000_000), parcels, bbls);
  // A POOL BIG ENOUGH TO BE A FACILITY (2026-10-09). This took the first
  // eight built listings on the opening tape, and one opening's tape carried
  // five worth $6.6M — a $4M borrowing base, under the $5M nobody documents a
  // facility below, so the desk correctly quoted nothing. Buy built listings
  // (largest first, month by month if the tape is thin) until the asks reach
  // $12M or eight deeds, whichever is first — and never fewer than three, the
  // smallest pool any desk papers (two towers on one tape reached $12M alone).
  let spent = 0, bought = 0;
  // ...and up to fourteen deeds, not eight (2026-10-15): an opening whose
  // largest eight built listings came to $6.7M — a $4.4M base, under the $5M
  // floor — left the desk correctly quoting nothing.
  const more = () => (spent < 12_000_000 || bought < 3) && bought < 14;
  for (let m = 0; m < 24 && more(); m++) {
    const built = (g.listings ?? []).filter((L) => { const rec = E.resolveRec(parcels, g, L.bbl); return rec && rec.class !== "land" && rec.bldgArea && !L.halfBuilt; })
      .sort((a, b) => b.ask - a.ask);
    for (const L of built) {
      if (!more()) break;
      const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
      if (r.err) continue;
      g = r.s; spent += L.ask; bought++;
    }
    if (more()) g = E.advanceMonth(g, parcels, bbls);
  }
  const pool = Object.keys(g.holdings);
  const qt = E.facilityQuotes(g, parcels, pool).find((x) => x.available);
  check(!!qt, "facility desk quotes the pool");
  if (!qt) process.exit(1);
  // HALF THE BASE (2026-11-28). The line now obeys its total-leverage covenant
  // — every mortgage, the facility and the line within 60% of gross assets
  // (credit.ts LOC_LTV) — and a facility drawn to its full base on this pool
  // sat near 70% of the deeds' value, so the line had no room at all and this
  // section tested nothing (a zero hole, zero draws). Drawn at half the base,
  // the facility leaves the line room to carry the notes, which is the subject.
  // Where half still fills the covenant (deeds bought at asks above the mark), the smallest cut that leaves room.
  const room = (o) => o.err || !o.s.facility ? -1 : E.locAvailable({ ...o.s, cash: 0 }, parcels);
  let opened = E.openFacility(g, parcels, pool, qt.productId, 0.5);
  for (const f of [0.4, 0.3, 0.2, 0.1]) {
    if (room(opened) > 400_000) break;
    const o = E.openFacility(g, parcels, pool, qt.productId, f);
    console.log(`  facility at ${f} of base: ${o.err ?? `room ${Math.round(room(o))}`}`);
    if (!o.err) opened = o;
  }
  check(!opened.err && !!opened.s.facility, "facility opens");
  g = opened.s;

  let arrears = 0, notices = 0, shortNews = 0;
  // The hole is sized to the line, not to a constant: the claim is "never in
  // arrears WHILE THE LINE HAS ROOM", and a flat $300K a month for four months
  // against a $1.37M line left $70K at the end — a 4% move in building values
  // emptied it in month four and the test was asserting about a dry line.
  // The room also falls by more than the hole each month (the limit reads net
  // worth, which the overdraft and the coupon both take), so an eighth of the
  // opening room a month keeps room in hand through month four.
  // The banks' books are their own from the first month on, and a line is no larger than its bank can lend, so it is read then.
  g = E.advanceMonth(g, parcels, bbls);
  // Read at a zero balance: the account opens flush, which reads as room the
  // overdraft below takes straight back.
  const hole = Math.min(300_000, Math.round(E.locAvailable({ ...g, cash: 0 }, parcels) / 8));
  check(hole>0,"real funding shortfall");
  let tested = 0;
  for (let m = 0; m < 4; m++) {
    // "while the line has room": a month the line opens without room for the
    // hole and the cheque is a line that ran out (the pool's marks fall with
    // the market, and the borrowing base with them), not a line that failed
    // to pay; the dry spell is over, and the test stops there
    const roomBefore = E.locAvailable({ ...g, cash: 0 }, parcels);
    if (roomBefore < hole * 1.5) break;
    tested++;
    g = { ...g, cash: -hole, loc: { ...g.loc } };
    g = E.advanceMonth(g, parcels, bbls);
    arrears = Math.max(arrears, g.facility?.arrearsMs ?? 0);
    const fresh = g.news.filter((x) => x.q === g.month);
    notices += fresh.filter((x) => /line of credit drew/.test(x.text)).length;
    shortNews += fresh.filter((x) => /payment came up .* short/.test(x.text)).length;
  }
  check(tested >= 2, `at least two dry months with room on the line (${tested})`);
  check(arrears === 0, `facility never in arrears while the line has room (max ${arrears}, ${tested} months)`);
  check(shortNews === 0, `no "payment came up short" news (${shortNews})`);
  check(notices === 1, `exactly one "line is paying your notes" notice over the dry months (${notices})`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall clear\n");
process.exit(bad ? 1 : 0);
