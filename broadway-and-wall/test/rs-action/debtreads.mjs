// THE INTERFACE'S READS IN RUST, debt.ts: the sheets, the desks' appetite and standards, the player's loans' terms
// (engine-rs actions/debtreads.rs): this module's entries in test/rs-action.mjs's ACTIONS.
import { E, pick, rand } from "./common.mjs";

export default {
  // debt.ts reads the interface imports (engine-rs actions/debtreads.rs): every sheet, every desk, the player's loans
  ...(() => {
    const ids = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed", "ashford", "bowline", "cordage", "mezz", "land", "tideLand"];
    const sheets = () => ids.map((id) => E.productById(id));
    const lenders = (s) => [...new Set([...(s.lenders ?? []).map((l) => l.name), ...sheets().map((p) => p.lender), "Nobody Bank"])];
    const loans = (s) => Object.values(s.holdings ?? {}).flatMap((h) => [h.loan, h.mezz].filter(Boolean));
    const prep = (x) => { for (const l of x.lenders ?? []) if (rand() < 0.4) l.capital *= 0.1 + rand(); if (rand() < 0.4) x.lenderRel = Object.fromEntries((x.lenders ?? []).map((l) => [l.name, 100 * rand()])); if (rand() < 0.3) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }] }; for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.4) h.loan.bench = pick(["short", "long"]); };
    const r = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep, ...extra });
    return {
      advanceFactor: r((s, a) => E.advanceFactor(s, ...a), (s) => lenders(s).map((l) => [l])),
      capStrikeFor: r((s, a) => E.capStrikeFor(s, ...a), (s) => loans(s).map((l) => [l])),
      covenantTestMonth: r((s, a) => E.covenantTestMonth(...a), () => [0, 1, 2, 3, 5, 11, 12, 13, 14, 59].map((m) => [m])),
      creditDiscount: r((s, a) => E.creditDiscount(s, ...a), (s) => [[], ...(s.creditRec ? [[s.creditRec]] : [])]),
      holdMaxOf: r((s, a) => E.holdMaxOf(s, ...a), () => sheets().map((p) => [p])),
      lenderRelOf: r((s, a) => E.lenderRelOf(s, ...a), (s) => lenders(s).map((l) => [l])),
      loanLender: r((s, a) => E.loanLender(...a), (s) => [...loans(s), { product: "private" }, { product: "miniperm" }, { product: "nope" }, { product: "cordage", holder: "Some Fund" }].map((l) => [l])),
      loanMin: r((s, a) => E.loanMin(s, ...a), () => sheets().map((p) => [p])),
      ltvTested: r((s, a) => E.ltvTested(...a), (s) => [...loans(s), { product: "private" }, { product: "nope" }, { product: "land" }].map((l) => [l])),
      onIncome: r((s, a) => E.onIncome(...a), () => sheets().map((p) => [p])),
      productById: r((s, a) => E.productById(...a), () => [...ids, "private", "miniperm", "nope"].map((id) => [id])),
      productSpread: r((s, a) => E.productSpread(s, ...a), () => sheets().flatMap((p) => [[p], [p, { ltv: 0.6 }], [p, { klass: "retail" }], [p, { ltv: 0.75, klass: "multifamily" }]])),
      rateCapCost: r((s, a) => E.rateCapCost(...a), (s) => loans(s).map((l) => [l])),
      relAdvance: r((s, a) => E.relAdvance(s, ...a), () => sheets().map((p) => [p])),
      relDiscount: r((s, a) => E.relDiscount(s, ...a), () => sheets().map((p) => [p])),
      singleNameCap: r((s, a) => E.singleNameCap(...a), () => [["bank"], ["life"], ["conduit"], ["fund"], [undefined]]),
      standardsWord: r((s, a) => E.standardsWord(...a), () => [-1, -0.5, -0.3, -0.15, 0, 0.15, 0.3, 0.5, 0.8].map((v) => [v])),
      statedLtv: r((s, a) => E.statedLtv(s, ...a), () => sheets().flatMap((p) => [[p], [p, "office", "standard"], [p, "retail", "worn"], [p, "multifamily"]]), { refused: (x) => !(x.ltv > 0) }),
      underwritingStandards: r((s) => E.underwritingStandards(s), () => [[]]),
      windowOpen: r((s, a) => E.windowOpen(s, ...a), () => sheets().map((p) => [p])),
    };
  })(),
};
