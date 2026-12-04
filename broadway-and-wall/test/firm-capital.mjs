// A FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND (step 2b, PR2).
//
// The opening will deal firms by kind of money (COMPETITORS_REBUILD_PLAN.md
// §9). A profile alone cannot say which: a neighbourhood landlord reads as a
// family office and a value-add profile as a value-add fund, so a private
// operator or a syndicator needs its own label. Rival.capital and
// Rival.classes are that label, and everything keyed on the kind of money
// (firmMind.ts sourceOf, foundMind; rivals.ts OWN_POOLS; setup.ts FIELDS;
// corporate.ts successions) must read them first. Nothing sets them yet, so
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
const firm = (x) => ({ id: "r0", name: "Test Co.", style: "family", cash: 0, bbls: [], debt: 0, targetLtv: 0.5, bornM: 0, basis: 0, ...x });

console.log("\nA FIRM DEALT AS A KIND OF MONEY IS READ AS THAT KIND\n");

// today's roster: read off the profile, as before
check(E.sourceOf(firm({ profile: "neighbourhood" })) === "family_office", "a neighbourhood landlord with no label reads as a family office (today's reading)");
check(E.sourceOf(firm({ style: "pe", profile: "valueAdd" })) === "value_add_fund", "a value-add profile with no label reads as a value-add fund");
// the label wins
check(E.sourceOf(firm({ profile: "neighbourhood", capital: "private_operator" })) === "private_operator", "labelled a private operator, it is one");
check(E.sourceOf(firm({ style: "pe", profile: "valueAdd", capital: "syndicator" })) === "syndicator", "labelled a syndicator, it is one");

// the mind follows the label: its row and its box
const r = firm({ style: "reit", profile: "core", capital: "reit_listed", classes: ["office"], targetLtv: undefined });
const m = E.foundMind(s, r);
check(m.capital === "reit_listed" && m.ltvMax === E.capitalRow("reit_listed").ltv[2], `its mind is the labelled kind's row (${m.capital}, ltv cap ${m.ltvMax})`);
check(JSON.stringify(m.box.classes) === '["office"]', `its box is the classes it was dealt (${JSON.stringify(m.box.classes)}), not its profile's`);
m.box.classes.push("retail");
check(r.classes.length === 1, "the mind holds its own copy of the classes");
check(E.foundMind(s, firm({ profile: "officeReit" })).box.classes?.[0] === "office", "with no classes dealt, the profile's still apply");

// founding: the firm's own place in a range, a hash, the same every time
const u = E.founding(s, "r0", "ltv");
check(u >= 0 && u < 1 && u === E.founding(s, "r0", "ltv") && u !== E.founding(s, "r1", "ltv"), `founding is a hash of seed, firm and question (${u.toFixed(4)})`);

// the readers keyed on the kind of money follow the label
const op = firm({ profile: "neighbourhood", capital: "private_operator" });
check(!E.OWN_POOLS[E.sourceOf(op)] && !E.familyFirm(op), "a neighbourhood landlord labelled a private operator has no family pool and no family succession");
check(String(E.OWN_POOLS[E.sourceOf(firm({ style: "core", profile: "core", capital: "pension_sma" }))]) === "pension,endowment", "a pension account draws on the pensions' and endowments' money");
check(String(E.OWN_POOLS.reit_nontraded) === "local", "a non-traded REIT's own pool is the individual investors: broker-dealers sell its shares to retail, not to institutions");

// the field the setup chose drops kinds of money, not styles
const roster = [
  { name: "A", style: "pe" },                                              // value-add fund today
  { name: "B", style: "vulture" },                                         // opportunity fund today
  { name: "C", style: "pe", profile: "valueAdd", capital: "syndicator" },  // a syndicator cast as pe
  { name: "D", style: "core", capital: "value_add_fund" },
  { name: "E", style: "family" },
];
const kept = E.fieldRoster("prefunds", roster).map((f) => f.name).join("");
check(kept === "CE", `before the opportunity funds: kept ${kept} (a syndicator stays, any value-add or opportunity money goes)`);
check(E.fieldRoster("standard", roster).length === roster.length, "today's street keeps everyone");

// TODAY'S FIRMS READ THE SAME UNDER THE NEW KEY, so PR2 changes no game.
// Every style and profile pair the engine can make today: a seated profile
// keeps its own style (rivals.ts seatProfile); heirs and founders override it
// (owners.ts: an estate kept is a dynasty, a buyout a value-add shop held as
// opportunistic; rivals.ts: a spinout keeps its founders' style); builders and
// old saves carry a style and no profile. A family succession (corporate.ts)
// waits 25 years, past any short run, so it is held here instead.
const STYLES = ["core", "opportunistic", "developer", "family", "merchant", "pe", "reit", "vulture", "owneruser", "foreign", "slumlord"];
const pairs = [
  ...E.PROFILES.map((p) => ({ style: p.style, profile: p.id })),
  { style: "family", profile: "dynasty" }, { style: "opportunistic", profile: "valueAdd" },
  ...["developer", "opportunistic", "pe"].map((style) => ({ style, profile: "spinout" })),
  ...STYLES.map((style) => ({ style })),
].flatMap((x) => [firm({ ...x, name: "Test Co." }), firm({ ...x, name: "Garrison Mutual Life" })]);
// The old readings, as they stood before this step (keyed on style); the new
// ones are the engine's own (rivals.ts OWN_POOLS, corporate.ts familyFirm).
const OLD_POOLS = { core: ["pension", "endowment"], reit: ["pension", "endowment"], family: ["family"] };
const oldFamily = (f) => f.style === "family" || f.profile === "dynasty" || f.profile === "preservationist";
const poolsMoved = pairs.filter((f) => String(OLD_POOLS[f.style] ?? []) !== String(E.OWN_POOLS[E.sourceOf(f)] ?? []));
const familyMoved = pairs.filter((f) => oldFamily(f) !== E.familyFirm(f));
const names = (fs) => fs.map((f) => `${f.style}/${f.profile ?? "-"}`).join(", ");
check(!poolsMoved.length, `own pools: all ${pairs.length} firms read the same by kind of money as by style${poolsMoved.length ? ` (moved: ${names(poolsMoved)})` : ""}`);
check(!familyMoved.length, `family succession: all ${pairs.length} firms read the same${familyMoved.length ? ` (moved: ${names(familyMoved)})` : ""}`);

console.log(bad ? `\n${bad} FAILED` : "\nfirm-capital: OK");
process.exit(bad ? 1 : 0);
