// A BUILDING'S DSCR IS LAST MONTH'S; THE LENDER TESTS TWELVE MONTHS (owner, 2026-12-28). The two figures on pages that print
// both, on a building where they are apart: income just gone (month red, test passes), income just come (month covers, test
// fails), and a building bought this month (its leases in place).
//
//   node test/dscr-now.mjs
import { runPage } from "./page-render.mjs";

await runPage("dscr-now", String.raw`
import React from "react";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { renderToString } from "react-dom/server";
import { show } from "game";
import { GlanceCard } from "@/ui/panels/GlanceCard";
import { DebtPage } from "@/ui/panels/DebtPage";
import { PortfolioPage } from "@/ui/panels/PortfolioPage";
import { PropertyFile } from "@/ui/panels/file/PropertyFile";
import { dscrNow, lenderTest } from "@/ui/dscrNow";
import { ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { dscr } from "@/iface/gen/debt";

const load = (n) => JSON.parse(gunzipSync(readFileSync("engine-rs/regress/" + n)).toString());
const parcels = load("town0.parcels-6a0d2a4c.json.gz"), adjacency = load("town0.adjacency.json.gz");
const base = load("conserve-550991-m012.state.json.gz");
let fails = 0;
const ok = (name, cond, saw = "") => { console.log((cond ? "PASS  " : "FAIL  ") + name + (cond ? "" : "  " + saw)); if (!cond) fails++; };
const draw = (el) => renderToString(el).replace(/<!-- -->/g, "");
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").replace(/ ,/g, ",");
const bbl = Object.values(base.holdings).find((h) => h.loan?.monthlyPmt > 0 && h.tenants.length && !base.developments[h.bbl]).bbl;

/** The same building with these months of NOI, in payments of its loan (min 0.90x, its test running). */
function pages(months) {
  const g = structuredClone(base), h = g.holdings[bbl];
  h.loan = { ...h.loan, minDSCR: 0.9, originM: g.month - 24, sweep: false, testM: undefined, holidayUntilM: undefined };
  h.noi12 = months.map((x) => Math.round(x * h.loan.monthlyPmt));
  show(g, parcels, adjacency, { selectedBBL: bbl });
  const rec = resolveRec(parcels, g, bbl);
  const card = draw(<GlanceCard game={g} parcels={parcels} rec={rec} bbl={bbl} value={ownedHoldingValue(g, parcels, h)} />);
  const debt = draw(<DebtPage />), row = debt.slice(debt.indexOf("debt-loans")).split("<tr>").find((r) => r.includes(rec.address)) ?? "";
  const file = draw(<PropertyFile bbl={bbl} />);
  const book = draw(<PortfolioPage />);
  return { now: dscrNow(rec, g, h), test: lenderTest(rec, g, h), engine: dscr(rec, g, h), card, file, row, book: book.split("<tr>").find((r) => r.includes(rec.address)) ?? book };
}

const gone = pages([...Array(9).fill(1.5), 0.5, 0.5, 0.5]);      // 12 months 1.25x, last month 0.50x
ok("last month's DSCR is last month's NOI over the payment", Math.abs(gone.now - 0.5) < 0.001, gone.now);
ok("the test is the engine's twelve months, unchanged", gone.test.at === gone.engine && Math.abs(gone.engine - 1.25) < 0.001 && !gone.test.close, gone.engine);
ok("the map card prints last month's in red, with no minimum beside it", /DSCR.{0,60}last month/.test(text(gone.card)) && /glance-v mono neg">0\.50/.test(gone.card) && !/min 0\.90/.test(gone.card), text(gone.card));
ok("the map card leaves out a test that is not close", !gone.card.includes("Lender"), text(gone.card));
ok("the building's page prints both, last month's in red", /DSCR, last month<\/span><b class="pf-bad">0\.50x/.test(gone.file) && /Lender's test, 12 mo 1\.25x Min 0\.90x, tested quarterly/.test(text(gone.file)), text(gone.file).match(/.{80}DSCR.{160}/g));
ok("the building's page says last month is under the minimum, and claims no cushion", gone.file.includes("Last month below min") && !gone.file.includes("NOI cushion"));
ok("the Debt page's row prints both, last month's in red", /neg">0\.50x/.test(gone.row) && /Test, 12 mo 1\.25x, min 0\.90x/.test(text(gone.row)), text(gone.row));
// (a line under the address is for a test that fails, since #2222: a month under the minimum is the red figure in its own column)
ok("the Portfolio prints last month's in red, and no line for a test that passes", /<td class="num neg">0\.50x/.test(gone.book) && !/Lender's test/.test(text(gone.book)), gone.book);

const come = pages([...Array(10).fill(0.6), 1.5, 1.5]);          // 12 months 0.75x, last month 1.50x
ok("the map card: last month covers, the test fails in red on its own line", /glance-v mono">1\.50/.test(come.card) && /Lender's test, 12 mo 0\.75x, min 0\.90x/.test(text(come.card)) && /class="n neg">0\.75x, min 0\.90x/.test(come.card), come.card);
ok("the Debt page's row: last month plain, the test red", /<span class="">1\.50x/.test(come.row) && /Test, 12 mo <span class="neg">0\.75x/.test(come.row), come.row);
ok("the Portfolio says the test that fails behind a good month", /Lender's test, 12 mo: 0\.75x, min 0\.90x/.test(text(come.book)) && /1\.50x/.test(come.book), text(come.book));

const bought = pages([]);
ok("a building bought this month: its leases in place", bought.now === bought.engine && /leases in place/.test(text(bought.card)), text(bought.card));
process.exit(fails ? 1 : 0);
`);
