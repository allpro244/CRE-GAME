// THE CLOCK MUST STOP BEFORE A DECISION EXPIRES OR A CAPITAL EVENT ARRIVES.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};
const keys = (s) => new Set(E.attentionItems(s).map((x) => x.key));
// whole rows, as the engine keeps them; each case below sets only what it is about
const tenant = (x) => ({ sector: "tech", credit: 2, sf: 10_000, rentPsf: 40, net: false, startM: 0, endM: 120, ...x });
const loan = (x) => ({ product: "savings", principal: 1_000_000, balance: 1_000_000, ratePct: 6, spread: 2, originM: 0, ioUntilM: 0, amortYears: 25, maturityM: 120,
  monthlyPmt: 6_000, minDSCR: 1.2, maxLTV: 0.7, sweep: false, cleanQs: 0, ...x });
const deed = (x) => ({ boughtM: 0, costBasis: 1_000_000, condition: "standard", tenants: [], loan: null, cfHistory: [], ...x });
const talk = (x) => ({ sellerKind: "local", yourPrice: 1_500_000, round: 1, maxRounds: 4, openedM: 23, note: "", ...x });

console.log("\nATTENTION / AUTO-ADVANCE SAFETY\n");

const base = E.newGame(4242, parcels);
base.month = 24;

{
  const g = structuredClone(base);
  g.lois = [{ id: 1, bbl: "99", kind: "new", name: "Anchor Tenant", sector: "law", credit: 2, sf: 10_000, rentPsf: 40, termM: 60, tiPsf: 0, freeM: 0, net: false, expiresM: 26 }];
  g.asks = [{ id: 2, bbl: "99", name: "Shop Tenant", tenantStartM: 0, sf: 2_000, currentPsf: 40, askPsf: 30, addM: 0, arrivedM: 24, expiresM: 27 }];
  g.talks = {
    "100": talk({ bbl: "100", sellerName: "Estate", theirPrice: 2_000_000, final: false }),
    "101": talk({ bbl: "101", sellerName: "Fund", theirPrice: 3_000_000, agreed: true, agreedPrice: 2_900_000, closeByM: 25 }),
  };
  const k = keys(g);
  check(k.has("loi:1"), "tenant LOI stops the clock");
  // A relief letter is on the docket but is soft until its last month, when it would run out unanswered.
  const ask = E.attentionItems(g).find((x) => x.key === "tenant-ask:2");
  check(!!ask && ask.soft === true, "tenant relief request is on the docket and does not stop the clock");
  check(E.attentionItems({ ...g, month: 26 }).find((x) => x.key === "tenant-ask:2")?.soft === false, "in its last month it does");
  check([...k].some((x) => x.startsWith("talks:100:")), "seller counter stops the clock");
  check(k.has("contract:101"), "unfunded acquisition contract stops the clock");
}

{
  const g = structuredClone(base);
  g.holdings["200"] = deed({ bbl: "200", loan: loan({ maturityM: 36, sweep: true }) });
  const k = keys(g);
  // the key ends in what the market would do with the balance: rolls, jump, or here a gap nobody has priced
  check(k.has("balloon:200:far:gap"), "single-asset maturity gives twelve months' notice");
  check(k.has("sweep:200"), "single-asset covenant sweep stops the clock");
}

{
  const g = structuredClone(base);
  g.facility = {
    bbls: [],
    balance: 8_000_000,
    drawn: 9_000_000,
    ratePct: 7,
    lender: "Harbor National",
    productId: "facility",
    originM: 0,
    maturityM: 36,
    ioUntilM: 24,
    amortYears: 25,
    monthlyPmt: 60_000,
    minDSCR: 1.2,
    maxLTV: 0.7,
    recourse: true,
    breachedSince: 22,
    sweep: true,
  };
  const a = E.attentionItems(g);
  const k = new Set(a.map((x) => x.key));
  check(k.has("facility-balloon:far"), "portfolio facility maturity gives twelve months' notice");
  check(k.has("facility-sweep"), "portfolio facility breach stops the clock");
  check(a.some((x) => x.key === "facility-sweep" && x.label.includes("Harbor National")),
    "facility warning names the lender");
}

{
  const g = structuredClone(base);
  g.workouts = {
    "300": {
      bbl: "300", lender: "Receiver Trust", stage: "foreclosure", cause: "arrears",
      startM: 21, decideM: 27, saleM: 30, cure: 500_000, asks: 0, missedMs: 3,
    },
  };
  const a = E.attentionItems(g);
  check(a.some((x) => x.key.startsWith("workout:300:foreclosure")),
    "open foreclosure remains visible to auto-advance");
}

{
  const g = structuredClone(base);
  g.holdings["400"] = deed({
    bbl: "400",
    planCutM: g.month,
    tenants: [tenant({
      name: "Longstanding Tenant", sector: "finance",
      sf: 20_000, net: true, endM: 30,
      nonRenewM: g.month, nonRenewWhy: "their headcount no longer fits",
    })],
  });
  g.developments = {
    "500": {
      bbl: "500", use: "office", mix: { office: 1 }, sf: 50_000, floors: 5, costTotal: 20_000_000, hardCost: 14_000_000, contract: "gmp",
      contingency: 700_000, contingencyUsed: 700_000, commitment: 12_000_000, drawn: 6_000_000, loanBalance: 6_000_000, interestReserve: 500_000, reserveUsed: 100_000,
      equityBudget: 8_000_000, equitySpent: 8_000_000, ratePct: 8, startM: 12, deliverM: 36, baseMonths: 24, events: 1,
      lastCapitalCallM: g.month, lastCapitalCall: 750_000,
    },
  };
  g.locOverMs = 1; g.loc = { ...g.loc, balance: 900_000 };   // (a line paid off in full is over nothing)
  g.cash = -25_000;
  g.insolventMs = 4;
  const a = E.attentionItems(g);
  const k = new Set(a.map((x) => x.key));
  check([...k].some((x) => x.startsWith("nonrenew:400:")),
    "tenant non-renewal notice stops the clock six months ahead");
  check(k.has(`capital-plan:400:${g.month}`),
    "unfunded property capital plan stops the clock");
  check(k.has(`capital-call:500:${g.month}`),
    "construction capital call stops the clock");
  check(k.has("line-over"), "over-advanced credit line stops the clock");
  check(a.some((x) => x.key.startsWith("nonrenew:") && x.label.includes("headcount")),
    "non-renewal stop preserves the economic reason");
  check(a.some((x) => x.key.startsWith("capital-call:") && x.label.includes("$750K")),
    "capital-call stop states the cash amount");
  // creditors seize from the sixth month in a row below zero (insolvency.rs insolvency_month), so two are left
  check(a.some((x) => x.key === "cash" && x.label.includes("below zero") && x.label.includes("within 2 months, or creditors take your buildings")),
    "negative-cash stop explains the lender-seizure timeline");
  check(new Set(a.map((x) => x.key)).size === a.length,
    "simultaneous risks have unique attention keys");
}

{
  const g = E.newGame(55012, parcels);
  const bbl = Object.keys(parcels).find((b) => parcels[b].class !== "land" && parcels[b].bldgArea > 0)
    ?? Object.keys(parcels)[0];
  g.holdings[bbl] = deed({
    bbl,
    tenants: [tenant({ name: "Northwind LLC", endM: g.month + 4, use: "office" })],
    loan: loan({ balance: 800_000, monthlyPmt: 6_000, maturityM: g.month + 60 }),
  });
  g.cash = 10_000;
  g.milestones = { firstDeal: g.month };
  const a = E.attentionItems(g);
  const k = new Set(a.map((x) => x.key));
  check([...k].some((x) => x.startsWith("lease-roll:")),
    "near-term lease roll without an LOI stops the clock");
  check(k.has("cash-runway"), "thin cash vs debt service warns before insolvency");
  check(![...k].some((x) => x.startsWith("mile:")),
    "milestones do not stop Skip — they stay on the news tape");
}

console.log("");
process.exit(bad ? 1 : 0);
