// OLD MINDS RE-PAPERED AGAINST THEIR RECORD (step 10.03, mindMigrate.ts).
//   pnpm engine && node test/save-firm-minds.mjs [years]   (default 3)
// Fixtures are synthesised from a current-build game (newGame plus N months),
// then mutated into what older saves carried: v1 minds, no minds, legacy
// profile/style pairs, and v1 minds a hard fact contradicts.
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) fails++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
const clone = (x) => JSON.parse(JSON.stringify(x));

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const years = Number(process.argv[2] ?? 3);
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
for (let m = 0; m < years * 12 && !g.gameOver; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);

const firms = () => (g.rivals ?? []).filter((r) => !r.builderProf && r.failedM === undefined);
ok("a new game's minds are v2", firms().every((r) => !r.mind || r.mind.v === 2), `${firms().length} firms`);

// 1. Every mind made v1 again: a hard-fact check only. Report the re-paper rate.
const s1 = clone(g);
for (const r of s1.rivals) if (r.mind) r.mind.v = 1;
const before = Object.fromEntries(s1.rivals.map((r) => [r.id, r.mind?.capital]));
const out1 = E.migrateFirmMinds(s1);
const n1 = s1.rivals.filter((r) => !r.builderProf && r.mind).length;
console.log(`      re-paper rate on a ${years}-year save: ${out1.length}/${n1}`, out1.map((x) => `${x.id} ${x.from}->${x.to} (${x.why})`).join("; "));
ok("every checked mind is stamped v2", s1.rivals.every((r) => r.builderProf || !r.mind || r.mind.v === 2));
ok("a firm no fact contradicts keeps its money", s1.rivals.every((r) => out1.some((x) => x.id === r.id) || r.mind?.capital === before[r.id]));

// 2. Idempotent, and no RNG: the second run changes nothing.
const once = JSON.stringify(s1);
const out2 = E.migrateFirmMinds(s1);
ok("migrate(migrate(x)) = migrate(x)", out2.length === 0 && JSON.stringify(s1) === once);

// 3. Synthesised contradictions.
const s3 = clone(g);
const pick = (cap) => s3.rivals.find((r) => !r.builderProf && r.mind?.capital === cap);
const core = pick("core_open_end") ?? pick("pension_sma");
const income = s3.rivals.find((r) => !r.builderProf && r.mind && E.capitalRow(r.mind.capital).build === "none" && r !== core);
const lander = s3.rivals.find((r) => !r.builderProf && r.mind && E.capitalRow(r.mind.capital).land === "never" && r !== core && r !== income);
for (const r of s3.rivals) if (r.mind) r.mind.v = 1;
if (core) { core.targetLtv = 0.52; core.mind.ltvTarget = 0.35; }           // over-band leverage alone
if (income) { income.deliveredM = { [income.bbls[0] ?? "x"]: 1 }; }         // it has built
if (lander) { lander.aum = 1e7; lander.markLand = 8e6; delete lander.deliveredM; delete lander.lastBuildM; }
const noMind = s3.rivals.find((r) => !r.builderProf && r.mind && r !== core && r !== income && r !== lander);
if (noMind) { delete noMind.mind; delete noMind.capital; noMind.style = "core"; noMind.profile = "core"; }
const capBefore = core?.mind.capital;
const out3 = E.migrateFirmMinds(s3);
if (core) ok("over-band leverage alone never re-papers (core stays core)", core.mind.capital === capBefore && !out3.some((x) => x.id === core.id), `${core.name} ${core.mind.capital}`);
if (income) ok("a firm that built is re-papered to money that builds", E.capitalRow(income.mind.capital).build !== "none", `${income.name}: ${income.mind.capital}`);
if (income) ok("the re-paper writes a career line", (income.career ?? []).some((c) => /^re-papered as /.test(c.text)), income.career?.at(-1)?.text);
if (lander) ok("a land-heavy book is re-papered to money that may hold land", E.capitalRow(lander.mind.capital).land !== "never", `${lander.name}: ${lander.mind.capital}`);
if (noMind) ok("a mindless firm with no contradicting fact is left to ensureMinds", !noMind.mind);
ok("legacy read: style core + an insurer's name is a separate account", E.legacySource({ style: "core", name: "Union Mutual Life" }) === "pension_sma");

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
