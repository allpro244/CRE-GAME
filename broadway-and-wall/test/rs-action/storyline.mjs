// THE PLAYER'S ACTIONS IN RUST, the cast (storyline.ts headliners; engine-rs actions/storyline.rs): this module's entry
// in test/rs-action.mjs's ACTIONS, with its prep. labelOf (queries.mjs) and beatsBetween (stories.mjs) are replayed
// where they are answered.
import { bbls, E, parcels, pick, rand } from "./common.mjs";

const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));

/** Every role's signal and every arc and coming line: ties with the player, your defaulted paper in a firm's hands
 *  (filed on, or not), deeds and jobs on the player's block, a boom or a crunch, distress on the tape, upstarts, stress,
 *  uncalled money, called-home and heirs' sales, planned holds running out, balloons, a block half assembled. */
function prepCast(x) {
  const m = x.month;
  const rs = (x.rivals ?? []).filter((r) => r.failedM === undefined);
  const held = Object.keys(x.holdings ?? {});
  const blockOf = (b) => parcels[b] && bbls.filter((o) => o !== b && parcels[o].block === parcels[b].block && parcels[o].district === parcels[b].district);
  x.econ.creditIdx = pick([0.7, 0.95, 1, 1.2]);
  for (const l of x.listings ?? []) if (rand() < 0.2) l.distress = !l.distress;
  for (const r of rs) {
    const v = rand();
    if (rand() < 0.15) delete r.mind;
    else if (r.mind && rand() < 0.3) r.mind.box.plans = [...new Set([...r.mind.box.plans, pick(["buy_debt", "assemble"])])];
    if (rand() < 0.3) (x.street ??= {})[r.id] = { deals: ri(0, 3), beats: ri(0, 6), insults: ri(0, 2), lastM: m - 1 };
    if (v < 0.15) r.stressMs = pick([1, 3, 6, 8]);
    if (rand() < 0.3) r.bornM = Math.max(0, m - ri(0, 140));
    if (rand() < 0.3) r.uncalled = pick([0, 5e5, 4e6]);
    if (rand() < 0.15) r.homeBy = m + ri(-5, 20); else if (rand() < 0.1) r.sellByM = m + ri(0, 30);
    if (rand() < 0.4) for (const b of r.bbls) (r.heldSince ??= {})[b] = m - ri(0, 160);
    if (rand() < 0.3) r.debt = r.debt * (1 + 3 * rand());
    if (rand() < 0.3 && r.bbls.length) (r.extendedTo ??= {})[r.bbls[0]] = m + ri(-2, 14);
    for (const b of r.bbls) { const c = x.cityLoans?.[b]; if (c && c.obligorId === r.id && rand() < 0.3) c.maturityM = m + ri(-1, 14); }
    // a deed on the player's block, or two lots on one block
    if (held.length && rand() < 0.2) { const nb = blockOf(pick(held))?.find((o) => !x.holdings[o]); if (nb) r.bbls = [...r.bbls, nb]; }
    if (rand() < 0.2 && r.bbls.length) { const nb = blockOf(r.bbls[0])?.find((o) => !r.bbls.includes(o)); if (nb) r.bbls = [...r.bbls, nb]; }
  }
  // your defaulted paper in a firm's hands
  for (const b of held) if (rs.length && rand() < 0.3) {
    (x.firmHeldLoans ??= []).push({ bbl: b, firmId: pick(rs).id, paid: 1e6, bal: 2e6, m: m - 2 });
    if (rand() < 0.5) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 2, stage: pick(["foreclosure", "notice"]), cause: "arrears", cure: 1e5, decideM: m + 4, asks: 0, missedMs: 0, ...(rand() < 0.6 ? { saleM: m + ri(1, 20) } : {}) };
  }
  // the firms' jobs: due soon, orphaned, next to the player
  for (const j of x.cityJobs ?? []) {
    if (rs.length && rand() < 0.4) j.firmId = pick(rs).id;
    if (rand() < 0.4) j.deliverM = m + ri(-1, 20);
    if (rand() < 0.1) j.orphaned = true;
    if (held.length && rand() < 0.1) { const nb = blockOf(pick(held))?.[0]; if (nb) j.bbl = nb; }
  }
}

export default {
  headliners: {
    read: true, noWhy: true, copies: 4,
    ts: (s, [max]) => E.headliners(s, parcels, max),
    cases: () => [[], [5], [2]],
    prep: prepCast,
    // the roles and arcs a state's cast reached
    tag: (r) => `${r.length} firms` .replace(/^\d+/, (k) => (+k >= 6 ? "6" : +k ? "1-5" : "0")),
  },
};
