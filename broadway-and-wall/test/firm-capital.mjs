// A FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND (step 2b, PR2).
//
// The opening will deal firms by kind of money (COMPETITORS_REBUILD_PLAN.md
// §9). A profile alone cannot say which: a neighbourhood landlord reads as a
// family office and a value-add profile as a value-add fund, so a private
// operator or a syndicator needs its own label. Rival.capital and
// Rival.classes are that label, and everything keyed on the kind of money
// (firmMind.ts sourceOf, foundMind; rivals.ts OWN_POOLS; setup.ts FIELDS)
// must read them first. Nothing sets them yet, so
// the game is unchanged, and the last checks hold that for every firm today's
// engine can make. Pure: no month is run.
//
//   pnpm engine && node test/firm-capital.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const s = { seed: 550991, month: 0 };
const firm = (x) => ({ id: "r0", name: "Test Co.", cash: 0, bbls: [], debt: 0, targetLtv: 0.5, bornM: 0, basis: 0, ...x });

console.log("\nA FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND\n");

// an OLD SAVE's record reads off its profile, then its style (mindMigrate.ts
// legacySource, the frozen reading the strip uses; step 10.26)
check(E.legacySource({ profile: "neighbourhood" }) === "family_office", "an old neighbourhood landlord reads as a family office");
check(E.legacySource({ style: "pe", profile: "valueAdd" }) === "value_add_fund", "an old value-add profile reads as a value-add fund");
check(E.legacySource({ style: "core", name: "Garrison Mutual Life" }) === "pension_sma", "an old core insurer reads as a separate account");
// a live firm is its label
check(E.sourceOf(firm({ capital: "private_operator" })) === "private_operator", "labelled a private operator, it is one");
check(E.sourceOf(firm({ capital: "syndicator" })) === "syndicator", "labelled a syndicator, it is one");

// the mind follows the label: its row and its box
const r = firm({ capital: "reit_listed", classes: ["office"], targetLtv: undefined });
const m = E.foundMind(s, r);
check(m.capital === "reit_listed" && m.ltvMax === E.capitalRow("reit_listed").ltv[2], `its mind is the labelled kind's row (${m.capital}, ltv cap ${m.ltvMax})`);
check(JSON.stringify(m.box.classes) === '["office"]', `its box is the classes it was dealt (${JSON.stringify(m.box.classes)}), not its profile's`);
m.box.classes.push("retail");
check(r.classes.length === 1, "the mind holds its own copy of the classes");
check(E.foundMind(s, firm({ capital: "core_open_end" })).box.classes === null, "with no classes dealt, its kind of money's plans decide (no profile's list)");

// founding: the firm's own place in a range, a hash, the same every time
const u = E.founding(s, "r0", "ltv");
check(u >= 0 && u < 1 && u === E.founding(s, "r0", "ltv") && u !== E.founding(s, "r1", "ltv"), `founding is a hash of seed, firm and question (${u.toFixed(4)})`);

// the readers keyed on the kind of money follow the label
const op = firm({ capital: "private_operator" });
check(!E.OWN_POOLS[E.sourceOf(op)], "a neighbourhood landlord labelled a private operator has no family pool");
check(String(E.OWN_POOLS[E.sourceOf(firm({ capital: "pension_sma" }))]) === "pension,endowment", "a pension account draws on the pensions' and endowments' money");
check(String(E.OWN_POOLS.reit_nontraded) === "local", "a non-traded REIT's own pool is the individual investors: broker-dealers sell its shares to retail, not to institutions");

// the field the setup chose drops kinds of money, not styles
const roster = [
  { name: "A", capital: "value_add_fund" },
  { name: "B", capital: "opportunity_fund" },
  { name: "C", capital: "syndicator" },
  { name: "D", capital: "value_add_fund" },
  { name: "E", capital: "family_office" },
];
const kept = E.fieldRoster("prefunds", roster).map((f) => f.name).join("");
check(kept === "CE", `before the opportunity funds: kept ${kept} (a syndicator stays, any value-add or opportunity money goes)`);
check(E.fieldRoster("standard", roster).length === roster.length, "today's street keeps everyone");

console.log(bad ? `\n${bad} FAILED` : "\nfirm-capital: OK");
process.exit(bad ? 1 : 0);
