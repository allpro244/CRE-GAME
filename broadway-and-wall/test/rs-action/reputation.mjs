// THE PLAYER'S ACTIONS IN RUST, the investors' read of the player (engine-rs actions/reputation.rs): this module's
// entries in test/rs-action.mjs's ACTIONS. All reads; the prep writes a record with every kind of evidence on it
// (own and investor exits, a forced sale, held marks, a recap and a buyout sold over its appraisal, a wound-up fund,
// a broken guarantee, an allocation conflict, report flags, credit events) and a band and a street place to read.
import { E, pick, rand } from "./common.mjs";

const BANDS = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
function prepRecord(x) {
  const m = x.month, addr = (i) => `${100 + i} Probe Street`;
  const n = 1 + Math.floor(rand() * 6);
  x.exits = x.exits ?? [];
  x.synClosed = x.synClosed ?? [];
  for (let i = 0; i < n; i++) {
    const bbl = `9${String(i).padStart(9, "0")}`, soldM = m - Math.floor(rand() * 200), boughtM = soldM - 12 - Math.floor(rand() * 60);
    const eqIn = 2e5 + 8e6 * rand(), mult = 0.3 + 2 * rand();
    x.exits.push({ bbl, address: addr(i), boughtM, soldM, price: eqIn * 3 * mult, basis: eqIn * 3, gain: eqIn * (mult - 1), equityIn: eqIn, equityOut: eqIn * mult,
      irr: rand() < 0.2 ? null : 0.3 * rand() - 0.1, ...(rand() < 0.3 ? { forced: true } : {}), ...(rand() < 0.5 ? { planIrr: 0.15 * rand() } : {}) });
    if (rand() < 0.5) {
      const lpIn = rand() < 0.15 ? 0 : eqIn * 0.8;
      x.synClosed.push({ bbl, address: addr(i), investor: "ff", formedM: boughtM, closedM: soldM + Math.floor(rand() * 3), lpIn, lpOut: lpIn * mult, lpIrr: rand() < 0.2 ? null : 0.3 * rand() - 0.1,
        gpIn: eqIn * 0.2, gpOut: eqIn * 0.2 * mult, ...(rand() < 0.5 ? { pitchIrr: 0.2 * rand() } : {}), ...(rand() < 0.2 ? { misconduct: true } : {}) });
    }
  }
  if (rand() < 0.5) {
    const lpIn = 1e6 + 5e6 * rand();
    x.synClosed.push({ bbl: "9100000000", address: "1 Recap Row", investor: "ff", formedM: m - 40, closedM: m - Math.floor(rand() * 30), lpIn, lpOut: lpIn * (0.5 + rand()), lpIrr: 0.2 * rand() - 0.05, gpIn: lpIn * rand() * 0.3, gpOut: 0, recap: true, ...(rand() < 0.5 ? { pitchIrr: 0.15 } : {}) });
    x.recaps = [...(x.recaps ?? []), { bbl: "9000000000", m: m - 30, value: 1e6 + 1e7 * rand() }];
  }
  x.reputation = { ...(x.reputation ?? { score: 0, rank: 0, of: 0, m }), band: pick(BANDS),
    held: Array.from({ length: Math.floor(rand() * 4) }, (_, i) => ({ bbl: `92000000${i}0`, eqIn: rand() < 0.1 ? 0 : 5e5 + 5e6 * rand(), mult: Math.round((0.4 + 1.6 * rand()) * 1000) / 1000, years: Math.round(6 * rand() * 10) / 10 })) };
  if (rand() < 0.5) x.reputation.sizeRank = 1 + Math.floor(rand() * Math.max(1, x.reputation.of || 20));
  if (rand() < 0.5) x.fundHistory = [{ raisedM: m - 120, closedM: m - Math.floor(rand() * 40), size: 3e7, called: rand() < 0.2 ? 0 : 2e7, distributed: 4e7 * rand(), gpCommit: 3e7 * 0.2 * rand() }];
  if (rand() < 0.4) x.fundConflicts = [{ m: m - 5, bbl: "9300000000", address: "7 Conflict Lane", fundShare: 0.4 * rand(), entitled: 0.6, equity: 2e6 }];
  if (rand() < 0.4) x.syndications = { ...(x.syndications ?? {}), "9400000000": { bbl: "9400000000", investor: "ff", formedM: m - 10, lpShare: 0.8, lpCommit: 4e6, lpCalled: 4e6, lpDist: 0, gpIn: 1e6, gpDist: 0,
    hurdles: [0.1], promotes: [0], lpBal: [4e6], gpBal: 1e6, lpCap: 4e6, gpCap: 1e6, pending: 0, tagged: 0, settled: 0, lpFlows: [], flags: ["over budget", "late"].slice(0, 1 + Math.floor(rand() * 2)) } };
  if (rand() < 0.5) x.sponsor = { events: [...(x.sponsor?.events ?? []), ...["forced", "deficiency", "seized", "dpo"].filter(() => rand() < 0.5).map((kind, i) => ({ m: m - Math.floor(rand() * 150), kind, address: rand() < 0.3 ? addr(i) : `${i} Credit Court`, amount: 1e6 }))] };
  // a firm that grew: the record its growth implies ("derived")
  if (rand() < 0.4 && x.nwHistory?.length) x.nwHistory = [...x.nwHistory, x.nwHistory[x.nwHistory.length - 1] * (2 + 30 * rand())];
  // a quarterly ranking read from this record, so the street's bands and sizes are the engine's own
  if (rand() < 0.5) E.updateReputation(x);
}

const q = (ts, cases = () => [[]], extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepRecord, copies: 3, ...extra });
const someTerms = () => [...BANDS.map((b) => E.BAND_TERMS[b]), { hurdles: [], promotes: [] },
  { hurdles: [0.0001 * rand(), 0.123456], promotes: [0, 0.2, 0.3] }, { hurdles: [0.08, 0.1, 0.12, 0.2], promotes: [0.1, 0, 0.25] }];
export default {
  bandIdx: q((s, [b]) => E.bandIdx(b), () => [...BANDS, "Nobody", undefined].map((b) => [b])),
  nextBandNeeds: q((s) => E.nextBandNeeds(s), undefined, { tag: (r) => r ? `${r.next}, ${r.rows.length} rows` : "top" }),
  playerTerms: q((s) => E.playerTerms(s), undefined, { tag: (r) => r.band }),
  rankStreet: q((s) => E.rankStreet(s)),
  reputationNow: q((s) => E.reputationNow(s), undefined, { tag: (r) => [...new Set(r.evidence.map((e) => e.kind))].sort().join(",") || "none" }),
  scaleMult: q((s) => E.scaleMult(s)),
  termsLine: q((s, [t]) => E.termsLine(t), () => someTerms().map((t) => [t])),
};
