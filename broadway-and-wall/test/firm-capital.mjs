// A FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND (step 2b, PR2).
//
// The opening deals firms by kind of money (COMPETITORS_REBUILD_PLAN.md §9).
// Rival.capital and Rival.classes are a firm's label, and everything keyed on
// the kind of money (mind.rs source_of, found_mind; tables.rs OWN_POOLS,
// FIELD_DROP) reads them. No month is run.
//
//   pnpm engine && node test/firm-capital.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels } = loadCity(0, E.normalizeParcels);
const s = E.newGame(550991, parcels);
E.sync(s);
const firm = (x) => ({ id: "r0", name: "Test Co.", cash: 0, bbls: [], debt: 0, targetLtv: 0.5, bornM: 0, basis: 0, ...x });

console.log("\nA FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND\n");

// a live firm is its label
check(E.sourceOf(firm({ capital: "private_operator" })) === "private_operator", "labelled a private operator, it is one");
check(E.sourceOf(firm({ capital: "syndicator" })) === "syndicator", "labelled a syndicator, it is one");

// the mind follows the label: its row and its box
const r = firm({ capital: "reit_listed", classes: ["office"], targetLtv: undefined });
const m = E.foundMind(s, r);
check(m.capital === "reit_listed" && m.ltvMax === E.capitalRow("reit_listed").ltv[2], `its mind is the labelled kind's row (${m.capital}, ltv cap ${m.ltvMax})`);
check(JSON.stringify(m.box.classes) === '["office"]', `its box is the classes it was dealt (${JSON.stringify(m.box.classes)}), not its profile's`);
check(E.foundMind(s, firm({ capital: "core_open_end" })).box.classes === null, "with no classes dealt, its kind of money's plans decide (no profile's list)");

// founding: the firm's own place in a range, a hash, the same every time
const u = E.founding(s, "r0", "ltv");
check(u >= 0 && u < 1 && u === E.founding(s, "r0", "ltv") && u !== E.founding(s, "r1", "ltv"), `founding is a hash of seed, firm and question (${u.toFixed(4)})`);

// the readers keyed on the kind of money follow the label
const op = firm({ capital: "private_operator" });
check(!E.OWN_POOLS[E.sourceOf(op)], "a neighbourhood landlord labelled a private operator has no family pool");
check(String(E.OWN_POOLS[E.sourceOf(firm({ capital: "pension_sma" }))]) === "pension,endowment", "a pension account draws on the pensions' and endowments' money");
check(String(E.OWN_POOLS.reit_nontraded) === "local", "a non-traded REIT's own pool is the individual investors: broker-dealers sell its shares to retail, not to institutions");

// the field the setup chose drops kinds of money and leaves the others
const FUNDS = ["value_add_fund", "opportunity_fund"];
const street = (field) => E.newGame(550991, parcels, undefined, { field }).rivals.map((f) => f.capital);
const [std, pre] = [street("standard"), street("prefunds")];
const others = (xs) => [...new Set(xs.filter((c) => !FUNDS.includes(c)))].sort().join();
const drops = readFileSync(join(HERE, "../engine-rs/src/month/tables.rs"), "utf8").match(/FIELD_DROP.*?= &\[(.*?)\];/)?.[1] ?? "";
check(drops.includes('("standard", "")') && drops.includes(`("prefunds", "${FUNDS.join()}")`), `today's street leaves no kind of money out, and the one before the funds only those (${drops})`);
check(std.some((c) => FUNDS.includes(c)) && std.includes("syndicator"), `today's street keeps everyone (${std.filter((c) => FUNDS.includes(c)).length} value-add or opportunity funds among ${std.length} firms)`);
check(!pre.some((c) => FUNDS.includes(c)) && pre.includes("syndicator") && others(pre) === others(std),
  `before the opportunity funds: no value-add or opportunity money among ${pre.length} firms, and every other kind stays (${others(pre)})`);

console.log(bad ? `\n${bad} FAILED` : "\nfirm-capital: OK");
process.exit(bad ? 1 : 0);
