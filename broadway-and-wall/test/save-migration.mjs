// SAVE MIGRATIONS ARE PURE, IDEMPOTENT AND TESTABLE WITHOUT INDEXEDDB.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels } = loadCity(0, E.normalizeParcels);

const g = E.newGame(55119, parcels);
const rival = g.rivals.find((r) => r.bbls.length);
const bbl = rival?.bbls[0] ?? Object.keys(parcels)[0];
g.varianceApp = { bbl, filedM: 1, decideM: 12, cost: 10_000, grant: 2, odds: 0.5 };
if (rival) {
  rival.heldSince ??= {};
  rival.heldSince[`ext|${bbl}`] = 36;
}

// an old save carries the retired learned vacancy norm and the rent equation's memory
g.econ.natVac = { office: 0.11, retail: 0.08, multifamily: 0.05, industrial: 0.07 };
g.econ.rentPress = { office: 0, retail: 0, multifamily: 0, industrial: 0 };
// …and the leasing desks removed 2026-12-08 (one signer: auto-lease or you)
Object.assign(g, {
  agent: true, renewalMgmt: true, deskMaxSf: 20_000, signOwnAll: false,
  leasingPlan: { sheet: { office: { targetNePct: 0.92, patienceM: 12 } }, authority: 1e15, reliefRule: { grantIfVacOver: 0.1, minCredit: 0, maxCutPct: 0.2, otherwise: "decline" } },
  deskDigest: { startM: 0 }, deskDigestPrev: { startM: 0 }, deskMonth: { m: 0, signed: 1 }, principalSigned: [],
  agentFloor: 0.9,
});
const anyDeed = Object.keys(g.holdings)[0];
if (anyDeed) g.holdings[anyDeed].principalSigns = true;

console.log("\nSAVE MIGRATION\n");
let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};
const migrated = E.migrateSaveState(structuredClone(g));
check(!migrated.varianceApp && migrated.varianceApps?.[bbl]?.grant === 2,
  "legacy singular variance becomes per-property application");
if (rival) {
  const mr = migrated.rivals.find((r) => r.id === rival.id);
  check(mr.extendedTo?.[bbl] === 36 && mr.heldSince?.[`ext|${bbl}`] === undefined,
    "legacy extension record moves out of heldSince");
}
check(migrated.econ.natVac === undefined && migrated.econ.rentPress === undefined,
  "old saves drop the retired vacancy norm (natVac) and rentPress");
{
  const gone = ["agent", "renewalMgmt", "deskMaxSf", "signOwnAll", "leasingPlan", "deskDigest", "deskDigestPrev", "deskMonth", "principalSigned", "agentFloor"]
    .filter((k) => k in migrated);
  check(!gone.length && Object.values(migrated.holdings).every((h) => !("principalSigns" in h)),
    `old saves drop the leasing agent, renewal management, the plan desk and the authority limits${gone.length ? ` (left: ${gone.join(", ")})` : ""}`);
}
const twice = E.migrateSaveState(structuredClone(migrated));
check(JSON.stringify(twice) === JSON.stringify(migrated), "migration is idempotent");

console.log("");
process.exit(bad ? 1 : 0);
