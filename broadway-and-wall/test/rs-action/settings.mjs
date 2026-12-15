// THE PLAYER'S ACTIONS IN RUST, the player's settings on its buildings and sale book (engine-rs actions/settings.rs):
// this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, adjacency, appWhere, b64, bbls, city, E, EARLIER, H, held, OTHER, parcels, pick, rand, rec, replacer, reseed, reviver, someBbls, USES, usesOf } from "./common.mjs";

/**
 * Each action: how TypeScript calls it (`ts(s, args)` returns its result object), the argument lists to try on
 * a state (`cases(s)`), and a PREP for odd fuzz copies.
 */
/** The player's first few buildings (the settings' cases). */
const ownSome = (s) => Object.keys(s.holdings ?? {}).slice(0, 2);
/**
 * States for the settings: buildings on the market (marketed or quiet, with a firm's offer or another's or none),
 * fees offered for ground lease, a fee leased out (its terms the lessee's), terms already set, letters on the desk.
 */
function settingsState(x) {
  const own = Object.keys(x.holdings ?? {});
  own.forEach((b, i) => {
    const h = x.holdings[b];
    if (i === 0 || rand() < 0.35) {
      h.sale = { ask: 4e6, listedM: x.month - 2, mode: rand() < 0.5 ? "marketed" : "quiet" };
      if (i === 0 || rand() < 0.6) h.sale.offer = { price: 3e6, expiresM: x.month + 1, ...(rand() < 0.6 ? { firmId: (x.rivals?.[0]?.id ?? "r0") } : {}) };
      if (rand() < 0.3) h.sale.passed = { r9: 1e6 };
    }
    if (i === 1 || rand() < 0.25) h.groundOffer = { years: 99, sinceM: x.month - 1 };
    if (i === 2 && rand() < 0.5) h.groundLeased = true;
    if (rand() < 0.2) { h.stanceBy = { office: 1 }; h.minLeaseSf = 2000; h.flatsFreeW = 2; h.flatsRenew = "ask"; h.flatsPricing = "office"; h.autoReplace = true; }
  });
  if (own.length && (x.lois ?? []).length) for (const l of x.lois.slice(0, 3)) l.bbl = own[0];
}

export default {
  // THE PLAYER'S SETTINGS (actions/settings.rs): each returns the state; one that does not apply (a lot not held,
  // a fee leased out, nothing on offer) changes nothing, which is its refusal (`unchanged`)
  setStance: { ts: (s, a) => ({ s: E.setStance(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, 2.5], [b, -20], [b, 1, "office"]]), ["9999999999", 1]] },
  setOps: { ts: (s, a) => ({ s: E.setOps(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, { service: -1, plan: 1 }], [b, { autoReplace: true }], [b, { autoReplace: false }]]), ["9999999999", { service: 1 }]] },
  setFlatsPricing: { ts: (s, a) => ({ s: E.setFlatsPricing(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, "office"], [b, "set"]]), ["9999999999", "office"]] },
  setFlatsTerms: { ts: (s, a) => ({ s: E.setFlatsTerms(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, { freeW: null }], [b, { freeW: 4.6, renew: "ask" }], [b, { freeW: 20, renew: "turn" }], [b, { freeW: -2 }]]), ["9999999999", { freeW: 3 }]] },
  setMinLeaseSf: { ts: (s, a) => ({ s: E.setMinLeaseSf(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, 0], [b, 4999.6], [b, -10]]), ["9999999999", 2500]] },
  setMinLeaseSfAll: { ts: (s, a) => ({ s: E.setMinLeaseSfAll(s, ...a) }), unchanged: true, prep: settingsState,
    cases: () => [[0], [3000], [7500.4], [-1]] },
  setLeasingHold: { ts: (s, a) => ({ s: E.setLeasingHold(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).flatMap((b) => [[b, true], [b, false]]), ["9999999999", true]] },
  delist: { ts: (s, a) => ({ s: E.delist(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).map((b) => [b]), ["9999999999"]] },
  declineSaleOffer: { ts: (s, a) => ({ s: E.declineSaleOffer(s, ...a) }), unchanged: true, prep: settingsState,
    cases: (s) => [...ownSome(s).map((b) => [b]), ["9999999999"]] },
  pullGroundOffer: { ts: (s, a) => E.pullGroundOffer(s, ...a), prep: settingsState,
    cases: (s) => [...ownSome(s).map((b) => [b]), ["9999999999"]] },
};
