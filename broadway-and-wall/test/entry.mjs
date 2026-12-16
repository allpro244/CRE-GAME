// WHAT THE HARNESSES CAN SEE OF THE ENGINE — one list, one owner.
//
// This list lived inside test/run.mjs, which regenerates `.entry.ts` when it
// runs. `pnpm engine` ran esbuild against whatever `.entry.ts` happened to be
// on disk. So adding a module to the list did nothing until somebody happened
// to run `pnpm test`, and a harness calling the newly-exported function got
// `undefined is not a function` with a bundle that looked freshly built.
//
// A missing export is not a small thing here. It is why a leasing-policy fix
// was first proposed against `E.leasingOdds`, which does not exist in the
// bundle — and the general failure it causes is worse: a harness that cannot
// reach the engine's own function re-derives it, and a re-derivation drifts
// from the original in silence. CLAUDE.md has the case: a clamp probe went on
// reporting a stale expression's bind rate after the engine's had been fixed,
// because it had its own copy of the arithmetic.
export const MODULES = [
  // economy, industries and sfc: the city's firm books, industries and ledger (ONE_ECONOMY_PLAN.md steps 0-1).
  "economy", "industries", "sfc",
  // why: the cause ledger behind every "Why?" chain (ONE_ECONOMY_PLAN.md §6e).
  "why",
  // whyReads: the market-wide numbers' moves, written into the ledger once a month.
  "whyReads",
  // beliefs: what each firm believes of rent, vacancy and caps, from what it has seen (§6c-C).
  "beliefs",
  // tenantMarket: landlords price their own space, tenants shop (ONE_ECONOMY_PLAN.md step 4).
  "tenantMarket",
  // subjectRent: each building's own rent, read from its new leases (2026-12-12)
  "subjectRent",
  // nativeMonth: the month the desktop app's native engine plays (RUST_PORT_PLAN.md phase 6)
  "nativeMonth",
  "sim", "leasing", "actions", "credit", "value", "dev", "capplan", "debt", "demand",
  "invariants", "rivals", "sponsor", "mix", "acquire", "comps", "propmarket", "market",
  "zoning", "lotcode", "lotsplit", "lotsplitGeom", "products", "homeprice", "lenders", "proforma", "yourStudy", "workout", "portfolio", "portfoliosale", "auction", "notes",
  "privateCredit", "broker", "loanbook", "casualty", "amortize", "pricing", "ledger", "rivalDebt", "corporate", "firmLog",
  // firmMind: what each firm is (COMPETITORS_DATA_MODEL.md, the competitor rebuild).
  "firmMind", "plans",
  // firm: the player firm's epithets (tickFirm), for the Rust port's replay.
  "firm",
  // setup: the setup page's world (normalizeSetup, shortFirmName), for the Rust port of newGame.
  "setup",
  // mindMigrate: old minds re-papered against their record on load (step 10.03).
  "mindMigrate",
  // firmRecord: each firm's partners' flows and its flow-adjusted return (step 9); fundSize: the next fund's size from it (9.02).
  "firmRecord", "fundSize",
  // rsDrive: the month driven by the Rust engine (phase 4's switch-on; rs-drive.mjs, conserve's RS_TYPED, ?engine=rs).
  "rsDrive",
  // credibility: Bühlmann-Straub credibility constants from the town's own data (step 9 PR 9.06).
  "credibility",
  // letRecord: each firm's leasing record and the edge it earns (step 9 PR 9.07).
  "letRecord",
  // rivalLedger: each firm's per-deed equity ledger, closed into its realised rows (step 9 PR 9.14).
  "rivalLedger",
  // dealReview: a firm's post-acquisition look-back on its own deals (REVIEW_M, reviewDeed, lookbackAdj).
  "dealReview",
  // forecastRecord: each firm's own growth forecasts against the street's, scored a year on (step 9 PR 9.04; read only).
  "forecastRecord",
  // negotiation: one rulebook for every sale (step 5; the player's listing talks run on it from PR5).
  "negotiation",
  // holderFloor: what a private holder sells for (step 5 PR2; read only, nothing calls it yet).
  "holderFloor",
  // devTeam: a building firm's development team, slots and looks (step 7 PR 7.02; read only, nothing calls it yet).
  "devTeam",
  // life and holderLife: who a holder is and when its people die (step 8, 8.03; read only).
  "life", "holderLife",
  // holderEvents: what a holder's people's deaths do to it (step 8, 8.08 on).
  "holderEvents",
  // holderAlloc: an institution rebalancing its real-estate allocation (step 8, 8.24).
  "holderAlloc",
  // composition: who owns the town, from the sourced ownership tables (step 2b).
  "composition",
  // firmDeals: the firm side of every talk (step 5 PR12; firm-to-holder approaches from 12a).
  "firmDeals",
  // streetLoans: the private owners' mortgages, loan by loan (ONE_ECONOMY_PLAN.md step 5).
  "streetLoans",
  // streetRolls: the street's firms and their search; leaseOutlook reads who could take one of the player's empty legs.
  "streetRolls",
  // tenantBooks: every tenant's own accounts (sales, costs, rent, debt, cash) — what decides whether it pays.
  "tenantBooks",
  // absorption carries staleDiscount and leasingOdds — how an owner's ask falls
  // on space that will not let, which the harness bots have to read rather than
  // guess at. space carries the submarket roll-up.
  "absorption", "space", "bands",
  // turnover: GROSS_TURNOVER, the movers bands.ts tickBands reads (the Rust port's tables).
  "turnover",
  // blackswans: the rare city-dating events (fire, surge, capital wave).
  "blackswans",
  // swans: the level events (off for now: SWANS_OFF), read by the Rust port's tables.
  "swans",
  // types: the class and trade tables the Rust port's tables read (SECTOR_CLASSES).
  "types",
  // inputs: the nation's oil price and the input costs buildings and bids read.
  "inputs",
  // contractors: the named general contractors, their bids and the cost index they make.
  "contractors",
  // citygov: City Hall — budget, bonds, policies, the mayor.
  "citygov",
  // plates is floorplate inventory — stacks, vacant blocks, size draws.
  "plates",
  // regime is the pre-history: nationPhase and simulateHistory, so a harness
  // can replay the opening on the engine's own equations.
  "regime",
  // fund is the player vehicle — second cash account, raise, promote.
  "fund",
  // leasehold is the landlord sale-leaseback: sell the land, keep the building.
  "leasehold",
  // jv is a minority partner in one deed; fund.ts carries the waterfall.
  "jv",
  // vehicles is the one answer to "whose equity is inside this deed" — fund,
  // JV partner, later deal vehicles (CAPITAL_RAISING_PLAN.md §12.1a).
  "vehicles",
  // waterfall is the deal waterfall (pure); syndicate is deal-by-deal outside
  // equity on one job (CAPITAL_RAISING_PLAN.md §4).
  "waterfall", "syndicate",
  // reputation: the investor track-record score, the street's rank and bands.
  "reputation",
  // investors: the city's investor pool; raise: a deal-by-deal raise over time.
  "investors", "raise",
  // recap: buying a syndicate's investors out at the waterfall's value.
  "recap",
  // standing is the reading of the score: the street ranking, the year marks, the reviews.
  "standing",
  // buybox is the sponsor's standing acquisition criteria (what a first look must match).
  "buybox",
  // goals is the run's chosen ambition: progress and verdict, pure reads.
  "goals",
  // setup is the setup page's world: eras, credit position, field, the family book.
  "setup",
  // firmCapital — institutional standing readout (ATTR_CONTRACT Phases 5–6).
  "firmCapital",
  // firmCard — what the player sees of a firm (display only; actions/firmreads.rs replays it).
  "firmCard",
  // storyline — headliners, story stages and what's coming (display only).
  "storyline",
  // jobTrouble — what is wrong with a construction job, in words (display only; the Rust port's queries).
  "jobTrouble",
  // cycleDigest: the month's digest and its deliveries (the cycle screen), for the Rust port's replay.
  "cycleDigest",
  // books carries the balance-sheet stamp and month→year view helpers the
  // Books page uses for monthly income and last year's close.
  "books",
  // facility carries the portfolio loan: the quote, the pool score, the release
  // price and the tick. A harness that cannot reach it cannot test the one
  // instrument in the game that can take the whole book at once.
  "facility",
  // owners carries the register of named private holders: who owns what, what
  // they think of you, and when they leave the market.
  "owners",
  // holderIds splits an older save's register ids by tier (major M{i}, middle m{i}).
  "holderIds",
  // offmarket is the firms' acquisitions desks: the calls they make to holders who have not listed.
  "offmarket",
  // peers is the league table: real US cities, read relative to the US and laid on this game's nation.
  "peers",
  // ownership is the merged view over both registers — every deed in town, its
  // owner, and that owner's balance sheet and income statement.
  "ownership",
  // supply is the one project queue shared by map deliveries and the economy.
  "supply",
  // stories is the paper: features mined from the deed histories, read-only.
  "stories",
  // tax carries property-assessment appeals and board decisions.
  "tax",
  // history carries permanent sparse property chronicles.
  "history",
  // save exposes pure migration steps for round-trip coverage.
  "save",
  // attentionRoute — inbox key → desk routing (attention-route harness).
  "attentionRoute",
  // deliveryNotice — which openings interrupt the player (top 1% by area).
  "deliveryNotice",
  // jobTrouble — what is wrong with a job on the city's books (the parcel desk; test/rs-action/street.mjs).
  "jobTrouble",
  // holdSell — keeping a building against selling it (the sale card; test/rs-action/street.mjs).
  "holdSell",
  // takeprivate — buying a rival firm whole (test/take-private.mjs).
  "takeprivate",
  // households — the household register (stage 1 shadow; tools/households.mjs).
  "households",
  // engineSwitch: which engine runs the ported pieces, and the Rust engine itself (RUST_PORT_PLAN.md).
  "engineSwitch", "landRs",
];

export function writeEntry(path) {
  return MODULES.map((m) => `export * from "../src/engine/${m}";`).join("\n") + "\n";
}
