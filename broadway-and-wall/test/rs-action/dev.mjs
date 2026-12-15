// THE PLAYER'S ACTIONS IN RUST, development and planning (engine-rs actions/dev.rs): the house policy, a landmark
// contested, a variance filed, a building demolished, a capital job started, a site marketed build-to-suit. This
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, OTHER, held, parcels, rand } from "./common.mjs";

export default {
  // dev.ts setOpsPolicy: each service and plan, asks over, under and at the market (one rounding to -0, one past
  // the lowest post), applied to the book or not; a leased fee the policy must skip. It has no refusal.
  setOpsPolicy: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setOpsPolicy(s, ...a) }),
    cases: () => [[{ service: -1, plan: 0 }], [{ service: 0, plan: 1, stance: 0.5 }], [{ service: 1, plan: 1, stance: -1.3 }, false],
      [{ service: 0, plan: 0, stance: -0.04 }], [{ service: 1, plan: 0, stance: -20 }], [{ service: -1, plan: 1, stance: 2 }, true]],
    prep: (x) => { for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.4) h.groundLeased = true; },
  },
  // zoning.ts contestLandmark: each deed and one not held; calendared, designated, already contested, counsel
  // the player cannot pay for
  contestLandmark: {
    ts: (s, a) => E.contestLandmark(s, parcels, ...a),
    cases: (s) => [...held(s).map((b) => [b]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      x.landmarkCalendar = { ...(x.landmarkCalendar ?? {}) };
      for (const b of [...held(x), ...OTHER]) {
        const v = rand();
        if (v < 0.35) x.landmarkCalendar[b] = { calM: x.month - 2, voteM: x.month + 4 };
        else if (v < 0.55) x.landmarks = { ...(x.landmarks ?? {}), [b]: x.month - 30 };
        else if (v < 0.65) x.landmarkCalendar[b] = { calM: x.month - 2, voteM: x.month + 4, contest: { by: "player", m: x.month - 1, cost: 2e5 } };
      }
      if (rand() < 0.3) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // zoning.ts fileVariance: each deed at the default ask, the smallest, a large one; one not held; an application
  // pending (the old single slot too), a landmark, relief already won, fees the player cannot pay
  fileVariance: {
    ts: (s, a) => E.fileVariance(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b], [b, 0], [b, 9], [b, 60]]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      const hs = held(x);
      hs.forEach((b, i) => {
        const v = rand();
        if (v < 0.2) x.varianceApps = { ...(x.varianceApps ?? {}), [b]: { bbl: b, filedM: x.month - 2, decideM: x.month + 8, cost: 3e5, grant: 1.2, targetFar: 9 } };
        else if (v < 0.3) x.varianceApp = { bbl: b, filedM: x.month - 2, decideM: x.month + 8, cost: 3e5, grant: 1.2 };
        else if (v < 0.4) x.landmarks = { ...(x.landmarks ?? {}), [b]: x.month - 30 };
        else if (v < 0.6) x.variance = { ...(x.variance ?? {}), [b]: 1 + i };
      });
      if (rand() < 0.3) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // dev.ts demolish: each deed (most carry a loan and tenants: refused) and one not held; on PREP copies deeds
  // cleared of debt and tenants (the flats a share let, deposits held), a landmark, a calendar, a listing, a job,
  // a leased fee, the land sold, a JV, wrecking the player cannot pay for
  demolish: {
    ts: (s, a) => E.demolish(s, parcels, ...a),
    cases: (s) => [...held(s).map((b) => [b]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.6) { h.loan = null; delete h.mezz; h.tenants = rand() < 0.5 ? [] : h.tenants.slice(0, 1).map((t) => ({ ...t, sf: 500, deposit: 2e4 })); h.occ = rand() < 0.5 ? 0 : 0.15; }
        const v = rand();
        if (v < 0.06) x.landmarks = { ...(x.landmarks ?? {}), [h.bbl]: x.month - 30 };
        else if (v < 0.12) x.landmarkCalendar = { ...(x.landmarkCalendar ?? {}), [h.bbl]: { calM: x.month - 2, voteM: x.month + 4 } };
        else if (v < 0.18) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.22) h.groundLeased = true;
        else if (v < 0.26) h.groundRentOut = { holder: "Land Trust", rentYr: 5e4, stepPct: 2, startM: x.month - 3, endM: x.month + 1185, lastStepM: x.month - 3, price: 1e6 };
        else if (v < 0.3) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.34) h.leasingHold = true;
      }
      if (rand() < 0.2) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // dev.ts startProgram: each job on each deed like for like, a grade up and down, a grade two steps off, a job
  // that does not exist; worn and new parts, a job running, a leased fee, a JV, a fund deed, a job the player
  // cannot pay for
  startProgram: {
    ts: (s, a) => E.startProgram(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => ["roof", "facade", "systems", "lobby"].flatMap((id) => [[b, id], [b, id, 0.15], [b, id, 0.5], [b, id, 0.75], [b, id, 0.95]])), [held(s)[0] ?? "9999999999", "paint"], ["9999999999", "roof"]],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        const v = rand();
        if (v < 0.3) h.parts = { roof: 0.2 + rand() * 0.8, facade: 0.2 + rand() * 0.8, mech: 0.2 + rand() * 0.8, lobby: 1 };
        else if (v < 0.4) h.program = { id: "roof", untilM: x.month + 2 };
        else if (v < 0.45) h.groundLeased = true;
        else if (v < 0.5) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.6) delete h.condIdx;
      }
      if (rand() < 0.25) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // dev.ts proposeBuildToSuit: each deed (buildings: refused) at each use, sizes that fit and one that does not,
  // a term; on PREP copies deeds cleared to vacant sites, one already marketed on the same terms (the book kept),
  // signed terms, a listing, a job, an assemblage
  proposeBuildToSuit: {
    ts: (s, a) => E.proposeBuildToSuit(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b, "office", 4], [b, "retail", 2, 0.5], [b, "industrial", 1, 0.62, 30], [b, "multifamily", 5], [b, "office", 400], [b, "office", 4, 0.62, 20]]), ["9999999999", "office", 4]],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.6) x.built[h.bbl] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 };
        const v = rand();
        if (v < 0.3) h.btsOffer = { use: "office", floors: 4, coverage: 0.62, sinceM: x.month - 3, termY: 20, lookAcc: 2, lastWalk: { m: x.month - 1, name: "Acme", needPsf: 40, ceilingPsf: 38 } };
        else if (v < 0.36) x.btsProspects = { ...(x.btsProspects ?? {}), [h.bbl]: { name: "Acme", sector: "finance", credit: 0.8, use: "office", sf: 5e4, rentPsf: 60, termM: 240, tiPsf: 40, recovery: "nnn", signedM: x.month - 1 } };
        else if (v < 0.42) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.48) x.merged = { ...(x.merged ?? {}), [h.bbl]: "9999999999" };
      }
    },
  },
};
