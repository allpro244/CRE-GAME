// Test assertions recovered from b19bcea^:src/engine/invariants.ts. All game reads use Rust.
// THINGS THAT MUST NEVER BE TRUE.
//
// Every bug this game has shipped had the same shape: a number that was wrong
// but plausible. A NOI before property tax. A condition string that wasn't a
// Condition, quietly turning the whole valuation chain into NaN. An overhead
// charge that billed a small operator more than their building earned. None of
// them threw; they all just produced a number, and the number looked fine
// until a hundred playthroughs said otherwise.
//
// So this is the other kind of test. Not "does the balance feel right" — the
// audit harness answers that — but "is the state internally coherent at all".
// It is cheap enough to run on every month of a full campaign, and it is meant
// to be run that way: the point is to catch the month it first went wrong, not
// the century it finally showed up in.
//
// Nothing here is a judgement call. Every check below is either an accounting
// identity, a definitional bound, or a rule the engine states elsewhere in
// prose. If a check is arguable, it does not belong in this file.
// ONE FUNCTION, ONE MEANING. Every price in the game now appraises at the grade
// the building is actually IN — its year, moved by whoever has been running it —
// so an invariant that appraises at its BIRTH grade is measuring a different
// building from the one being sold, and flags a correctly-cheap worn asset as a
// mispriced one.
const fin = (v) => typeof v === "number" && Number.isFinite(v);
/**
 * Check one state. Returns every violation found, so a broken month reports
 * its whole story rather than the first symptom.
 */
export function checkInvariants(E, s, parcels, prev) {
    E.checkpoint(s);
    const { START_YEAR, PROPERTY_HISTORY_CAP, resolveRec, ownedHoldingValue, ownedHoldingNoiYr, netWorth, useRentableSf, conveyedValue, leasableUses, minLettableSf, useVacantSf, notReadySf, unitStatusByUse, isCommercial, mixOf, saleTaxQuote } = E;
    const SECTORS = E.qaRead("sectors");
    const MAX_FLOORS_BY_USE = { retail: E.RETAIL_FLOORS_MAX, industrial: E.INDUSTRIAL_FLOORS_MAX };
    function blockIdentity(rec, h) {
        const blocks = E.blocksOf(rec, h);
        const uses = leasableUses(rec);
        return uses.filter(u => u !== "multifamily").map(use => {
            const tenantSf = h.tenants.filter(t => (t.use ?? uses[0]) === use).reduce((a, t) => a + t.sf, 0);
            const blockSf = blocks.filter(b => b.use === use).reduce((a, b) => a + b.sf, 0);
            const useSf = useRentableSf(rec, use);
            return { use, tenantSf, blockSf, useSf, ok: Math.abs(tenantSf + blockSf - useSf) < 1 };
        });
    }
    const v = [];
    const bad = (code, where, detail) => v.push({ code, where, detail });
    // ---------------------------------------------------------------- the firm
    if (!fin(s.cash))
        bad("nan", "firm", `cash is ${s.cash}`);
    if (!fin(s.month) || s.month < 0)
        bad("month", "firm", `month is ${s.month}`);
    if (!fin(s.taxesPaid) || s.taxesPaid < 0)
        bad("tax", "firm", `lifetime tax ${s.taxesPaid}`);
    if (s.loc) {
        if (!fin(s.loc.balance) || s.loc.balance < 0)
            bad("loc", "firm", `line balance ${s.loc.balance}`);
        if (s.loc.balance > s.loc.drawnTotal + 1)
            bad("loc", "firm", `line balance ${Math.round(s.loc.balance)} exceeds everything ever drawn ${Math.round(s.loc.drawnTotal)}`);
    }
    const nw = netWorth(s, parcels);
    if (!fin(nw))
        bad("nan", "firm", "net worth is not a number");
    // ----------------------------------------------------------------- planning
    // A landmark cannot also be under construction — nobody builds on one.
    for (const bbl of Object.keys(s.landmarks ?? {})) {
        if (s.developments[bbl])
            bad("landmark", `landmark ${bbl}`, "landmarked and under construction at once");
    }
    // --------------------------------------------------------------- the trades
    for (const k of SECTORS) {
        const mom = s.econ.industryMom?.[k];
        if (mom !== undefined && (!fin(mom) || Math.abs(mom) > 0.06)) {
            bad("industry", "econ", `${k} momentum ${mom}`);
        }
        const ph = s.econ.industryPhase?.[k];
        if (ph !== undefined && ph !== "boom" && ph !== "steady" && ph !== "bust") {
            bad("industry", "econ", `${k} is in phase "${ph}"`);
        }
    }
    // ------------------------------------------------------------ what got built
    // SHOPS DO NOT STACK. This applies to buildings created during play only —
    // the shipped cities carry some three-storey retail as history, and that is
    // theirs to have. Anything the game itself puts up has to obey the rule, and
    // it did not: the city's growth loop was starting fifty-storey shops and the
    // planner would approve a sixty-one-storey one.
    for (const [bbl, b] of Object.entries(s.built ?? {})) {
        const cap = MAX_FLOORS_BY_USE[b.class];
        if (cap !== undefined && b.floors > cap) {
            bad("massing", `built ${bbl}`, `${b.floors}-storey ${b.class} — the cap is ${cap}`);
        }
    }
    for (const j of s.cityJobs ?? []) {
        const cap = MAX_FLOORS_BY_USE[j.use];
        if (cap !== undefined && j.floors > cap) {
            bad("massing", `job ${j.bbl}`, `${j.floors}-storey ${j.use} under construction — the cap is ${cap}`);
        }
    }
    for (const d of Object.values(s.developments ?? {})) {
        const cap = MAX_FLOORS_BY_USE[d.use];
        if (cap !== undefined && d.floors > cap) {
            bad("massing", `development ${d.bbl}`, `${d.floors}-storey ${d.use} — the cap is ${cap}`);
        }
        if (d.bts) {
            const at = `BTS ${d.bbl}`;
            const available = d.sf * (d.mix[d.bts.use] ?? 0);
            if (!fin(d.bts.sf) || d.bts.sf <= 0 || d.bts.sf > available + 1) {
                bad("dev", at, `${d.bts.sf} sf committed against ${available} sf programmed`);
            }
            if (d.bts.credit < 1 || d.bts.credit > 2)
                bad("dev", at, `unbankable credit ${d.bts.credit}`);
            if (!fin(d.bts.rentPsf) || d.bts.rentPsf <= 0)
                bad("dev", at, `rent ${d.bts.rentPsf}`);
        }
    }
    // ------------------------------------------------------- the supply queue
    // One physical project, one economic delivery. Cohorts are a derived view;
    // if they disagree, vacancy and the map are about to receive different
    // buildings again.
    if (s.econ.deliveryQueue) {
        const seen = new Set();
        for (const p of s.econ.deliveryQueue) {
            const at = `supply ${p.id}`;
            if (!fin(p.deliverM) || !fin(p.startM) || p.deliverM < p.startM) {
                bad("supply", at, `bad dates ${p.startM}->${p.deliverM}`);
            }
            const sf = Object.values(p.sfByUse).reduce((a, v) => a + (v ?? 0), 0);
            if (!fin(sf) || sf <= 0)
                bad("supply", at, `non-positive programme ${sf}`);
            if (p.bbl && p.source !== "legacy") {
                if (seen.has(p.bbl))
                    bad("supply", at, `duplicate live project on ${p.bbl}`);
                seen.add(p.bbl);
                const d = s.developments[p.bbl];
                const j = (s.cityJobs ?? []).find((x) => x.bbl === p.bbl);
                const physical = !!d || !!j;
                if (!physical)
                    bad("supply", at, "economic delivery has no physical project");
                if (d && d.deliverM !== p.deliverM) {
                    bad("supply", at, `player deliverM ${d.deliverM} ≠ queue ${p.deliverM}`);
                }
                if (j && !j.orphaned && j.deliverM !== p.deliverM) {
                    bad("supply", at, `city deliverM ${j.deliverM} ≠ queue ${p.deliverM}`);
                }
                if (j?.orphaned && p.status === "active") {
                    bad("supply", at, "orphaned city job still active on the queue");
                }
            }
        }
        for (const d of Object.values(s.developments ?? {})) {
            if (!d.piped)
                continue;
            if (!seen.has(d.bbl))
                bad("supply", `dev ${d.bbl}`, "piped development missing from deliveryQueue");
        }
        for (const j of s.cityJobs ?? []) {
            if (j.orphaned || !j.bbl)
                continue;
            if (!seen.has(j.bbl))
                bad("supply", `job ${j.bbl}`, "live city job missing from deliveryQueue");
        }
        for (const k of ["office", "retail", "multifamily", "industrial"]) {
            const queued = s.econ.deliveryQueue
                .filter((p) => p.status === "active")
                .reduce((a, p) => a + Math.max(0, Math.round(p.sfByUse[k] ?? 0)), 0);
            const scheduled = (s.econ.cohorts?.[k] ?? []).reduce((a, c) => a + c.sf, 0);
            if (queued !== scheduled) {
                bad("supply", `${k} queue`, `${queued} sf in projects but ${scheduled} sf on schedule`);
            }
        }
    }
    // ------------------------------------------------------------- assemblage
    // A merged deed's land has moved somewhere. If the parent is gone, or the
    // child is itself a parent, the land has either vanished or been counted in
    // two places — and land that is counted twice is net worth that is wrong.
    for (const [child, parent] of Object.entries(s.merged ?? {})) {
        const at = `assemblage ${child}`;
        if (child === parent)
            bad("merge", at, "a lot merged into itself");
        // Two shapes: your site keeps its lots as deeds; a firm's or the street's
        // site (or one you bought from either) has absorbed them. Either way the
        // lot is nobody else's.
        if (s.holdings[child] && !s.holdings[parent])
            bad("merge", at, "a merged deed you hold under a parent you do not");
        if ((s.rivals ?? []).some((r) => r.bbls.includes(child)))
            bad("merge", at, "a firm still lists a lot folded into a site");
        if (s.merged[parent])
            bad("merge", at, `merged into ${parent}, which is itself merged into something else`);
        // A lot folded into a site has no land of its own (value.ts resolveRec:
        // lotArea 0), so a mortgage on it is a lien on nothing: it was paid off
        // when the lot was sold into the site (streetLoans.ts tickStreetLoans).
        // One left on the child was foreclosed in a playthrough and listed at $0
        // (deepplay seed 7919, month 31).
        for (const [book, ln] of [["firms'", s.cityLoans?.[child]], ["private owners'", s.streetLoans?.[child]]]) {
            if (ln)
                bad("merge", at, `carries a ${ln.lender ?? "desk"} loan (${book} book) of ${Math.round(ln.balance ?? 0)} on a lot with no land of its own`);
        }
    }
    for (const [bbl, gl] of Object.entries(s.groundLeases ?? {})) {
        const at = `ground lease ${bbl}`;
        if (!s.holdings[bbl])
            bad("ground", at, "a ground lease on land you do not own");
        if (s.cityGroundLeases?.[bbl])
            bad("ground", at, "same parcel also keyed as an off-book leased fee");
        if (!fin(gl.rentYr) || gl.rentYr < 0)
            bad("ground", at, `ground rent ${gl.rentYr}`);
        if (gl.endM <= gl.startM)
            bad("ground", at, "a lease that ends before it starts");
    }
    for (const [bbl, gl] of Object.entries(s.cityGroundLeases ?? {})) {
        const at = `city ground lease ${bbl}`;
        if (s.holdings[bbl])
            bad("ground", at, "off-book lease on a parcel you still own — should be on groundLeases");
        if (!fin(gl.rentYr) || gl.rentYr < 0)
            bad("ground", at, `ground rent ${gl.rentYr}`);
        if (gl.endM <= gl.startM)
            bad("ground", at, "a lease that ends before it starts");
    }
    for (const [bbl, events] of Object.entries(s.propertyLog ?? {})) {
        if (!parcels[bbl])
            bad("history", `property ${bbl}`, "history attached to a parcel that does not exist");
        if (events.length > PROPERTY_HISTORY_CAP)
            bad("history", `property ${bbl}`, `${events.length} events exceed cap`);
        for (const e of events) {
            // A groundbreak can predate the game: the opening pipeline
            // (seedOpeningPipeline) stamps a frame that was already standing at
            // its real start month, and "Aug 1999" is the honest date for it. No
            // other event kind is written into the past, and no build runs five
            // years, so that is the whole allowance.
            const floor = e.kind === "build-start" ? -60 : 0;
            if (!fin(e.m) || e.m < floor || e.m > s.month)
                bad("history", `property ${bbl}`, `event month ${e.m}`);
        }
    }
    // ------------------------------------------------------------- the economy
    const e = s.econ;
    for (const [k, x] of Object.entries({ indexRate: e.indexRate, landIdx: e.landIdx, costIdx: e.costIdx, cycleDev: e.cycleDev, creditIdx: e.creditIdx })) {
        if (!fin(x))
            bad("nan", "econ", `${k} is ${x}`);
    }
    if (fin(e.indexRate) && (e.indexRate < 0 || e.indexRate > 40))
        bad("rate", "econ", `index rate ${e.indexRate}%`);
    if (fin(e.cycleDev) && Math.abs(e.cycleDev) > 1.0001)
        bad("cycle", "econ", `cycleDev ${e.cycleDev} outside [-1,1]`);
    for (const [cls, r] of Object.entries(e.rentIdx ?? {})) {
        if (!fin(r) || r <= 0)
            bad("rent", "econ", `${cls} rent index ${r}`);
    }
    for (const [cls, c] of Object.entries(e.capRate ?? {})) {
        if (!fin(c) || c <= 0.5 || c > 40)
            bad("cap", "econ", `${cls} cap rate ${c}%`);
    }
    // ------------------------------------------------------------- the holdings
    for (const [bbl, h] of Object.entries(s.holdings)) {
        const at = `holding ${bbl}`;
        const rec = resolveRec(parcels, s, bbl);
        if (!rec) {
            bad("orphan", at, "owned parcel is not in the parcel table");
            continue;
        }
        if (h.bbl !== bbl)
            bad("key", at, `holding keyed ${bbl} but says it is ${h.bbl}`);
        if (!fin(h.costBasis) || h.costBasis < 0)
            bad("basis", at, `cost basis ${h.costBasis}`);
        if (h.boughtM > s.month)
            bad("time", at, `bought in month ${h.boughtM}, it is month ${s.month}`);
        if (h.deprTaken !== undefined && (!fin(h.deprTaken) || h.deprTaken < -1))
            bad("depr", at, `accumulated depreciation ${h.deprTaken}`);
        if (h.taxAppeal) {
            if (h.taxAppeal.decideM < h.taxAppeal.filedM)
                bad("tax", at, "appeal decides before filing");
            if (!fin(h.taxAppeal.odds) || h.taxAppeal.odds < 0 || h.taxAppeal.odds > 1)
                bad("tax", at, `appeal odds ${h.taxAppeal.odds}`);
            if (!fin(h.taxAppeal.target) || h.taxAppeal.target <= 0)
                bad("tax", at, `appeal target ${h.taxAppeal.target}`);
        }
        const val = ownedHoldingValue(s, parcels, h);
        if (!fin(val) || val < 0)
            bad("value", at, `holding value ${val}`);
        const noi = ownedHoldingNoiYr(s, parcels, h);
        if (!fin(noi))
            bad("nan", at, "NOI is not a number");
        // A leased fee is not a landlord holding — LOIs, exclusives and a rent roll
        // of yours are category errors, not soft bugs.
        if (h.groundLeased) {
            if (h.tenants.length)
                bad("ground", at, "fee owner has a rent roll on a ground-leased fee");
            if (h.broker)
                bad("ground", at, "leasing exclusive on a ground-leased fee");
            if (s.lois.some((l) => l.bbl === bbl))
                bad("ground", at, "live LOI on a ground-leased fee");
            if ((s.asks ?? []).some((a) => a.bbl === bbl))
                bad("ground", at, "tenant relief ask on a ground-leased fee");
        }
        // the rent roll cannot be bigger than the building
        const leased = h.tenants.reduce((a, t) => a + t.sf, 0);
        if (!fin(leased) || leased < 0)
            bad("roll", at, `leased area ${leased}`);
        if (rec.bldgArea > 0 && leased > rec.bldgArea + 1) {
            bad("overleased", at, `${Math.round(leased).toLocaleString()} sf leased in a ${rec.bldgArea.toLocaleString()} sf building`);
        }
        if (rec.class === "land" && leased > 0)
            bad("roll", at, "a vacant site has tenants on it");
        // THE MIX. Shares must be a real partition of the building, and no tenant
        // may occupy a use the building does not have — you cannot lease office
        // space in a building that is entirely flats.
        const m = mixOf(rec);
        const shares = Object.values(m);
        if (rec.class !== "land") {
            const tot = shares.reduce((x, y) => x + y, 0);
            if (!fin(tot) || Math.abs(tot - 1) > 0.005)
                bad("mix", at, `use shares sum to ${tot.toFixed(3)}, not 1`);
            for (const [u, sh] of Object.entries(m)) {
                if (!fin(sh) || sh <= 0 || sh > 1.0001)
                    bad("mix", at, `${u} share is ${sh}`);
            }
            // each component holds only what fits in it
            for (const u of Object.keys(m)) {
                // RENTABLE feet: a roll larger than the demiseable area is the fault
                // this used to miss, because it measured against the gross figure.
                const cap = useRentableSf(rec, u);
                const inUse = h.tenants.filter((tn) => (tn.use ?? rec.class) === u).reduce((n, tn) => n + tn.sf, 0);
                if (inUse > cap + 1) {
                    bad("overleased", at, `${Math.round(inUse).toLocaleString()} sf let in the ${u} part, which is ${Math.round(cap).toLocaleString()} rentable sf`);
                }
            }
            for (const tn of h.tenants) {
                if (tn.use && !(tn.use in m))
                    bad("mix", at, `${tn.name} occupies ${tn.use} space in a building with none`);
                if (tn.use === "multifamily")
                    bad("mix", at, `${tn.name} is a named tenant in the residential part`);
            }
        }
        for (const t of h.tenants) {
            if (!fin(t.sf) || t.sf <= 0)
                bad("tenant", at, `${t.name} occupies ${t.sf} sf`);
            if (!fin(t.rentPsf) || t.rentPsf < 0)
                bad("tenant", at, `${t.name} pays ${t.rentPsf}/sf`);
            if (t.endM < t.startM)
                bad("tenant", at, `${t.name}'s lease ends before it begins`);
        }
        // space being turned is space that exists
        const turning = (h.makeReady ?? []).reduce((a, m) => a + m.sf, 0);
        if (rec.bldgArea > 0 && leased + turning > rec.bldgArea * 1.02) {
            bad("overleased", at, `${Math.round(leased + turning).toLocaleString()} sf leased-or-turning in a ${rec.bldgArea.toLocaleString()} sf building`);
        }
        if (h.occ !== undefined && (!fin(h.occ) || h.occ < 0 || h.occ > 1))
            bad("occ", at, `occupancy ${h.occ}`);
        // NEW BONES READ AS NEW. A ground-up delivery inside the last year carries
        // the top of the condition scale (dev.ts deliver); a conversion keeps its
        // old bones and is exempt. Every delivery used to read 0.58 — the static
        // land record's year is zero — while the word beside it said "good".
        {
            const b = s.built?.[bbl];
            const dm = h.deliveredM;
            const groundUp = dm !== undefined && b && b.bldgArea > 0
                && b.yearBuilt >= START_YEAR + Math.floor(dm / 12) && s.month - dm <= 12;
            if (groundUp && (h.condIdx ?? 0) < 0.85)
                bad("delivered", at, `delivered ${s.month - dm} months ago and reads condIdx ${(h.condIdx ?? 0).toFixed(2)} (${h.condition})`);
        }
        // the loan
        const l = h.loan;
        if (l) {
            if (!fin(l.balance) || l.balance < 0)
                bad("loan", at, `balance ${l.balance}`);
            if (!fin(l.principal) || l.principal <= 0)
                bad("loan", at, `original principal ${l.principal}`);
            // The payments that were missed are owed on top of what was lent, and are all that may be (playerloans.rs
            // miss_payment writes them on the balance and on pastDue together).
            const behind = l.pastDue ?? 0;
            if (!fin(behind) || behind < 0 || behind > l.balance + 1)
                bad("loan", at, `past due ${l.pastDue} on a balance of ${Math.round(l.balance)}`);
            if (l.balance - behind > l.principal + 1)
                bad("loan", at, `balance ${Math.round(l.balance)}, ${Math.round(behind)} of it past due, exceeds original principal ${Math.round(l.principal)}`);
            if (!fin(l.ratePct) || l.ratePct < 0 || l.ratePct > 60)
                bad("loan", at, `coupon ${l.ratePct}%`);
            if (!fin(l.monthlyPmt) || l.monthlyPmt < 0)
                bad("loan", at, `payment ${l.monthlyPmt}`);
            if (l.maturityM <= l.originM)
                bad("loan", at, "matures on or before it was written");
            // A matured note is a takeout or a file, never furniture: the ladder
            // in tickLoan renews it or opens a workout the month it matures, and a
            // serviced balloon file extends or forecloses inside a year (workout.ts
            // holdoverDecision). Three campaigns carried 61 building-months of paper
            // past maturity with nothing happening before that decision existed.
            if (l.maturityM < s.month - 1 && !s.workouts?.[bbl])
                bad("balloon", at, `matured in month ${l.maturityM}, it is month ${s.month}, and no file is open`);
            if (l.maturityM < s.month - 14 && s.workouts?.[bbl]?.stage !== "foreclosure")
                bad("balloon", at, `${s.month - l.maturityM} months past maturity without an extension or a filing`);
            if (l.originM > s.month)
                bad("loan", at, `originated in month ${l.originM}, it is month ${s.month}`);
            // an interest-only loan pays interest; an amortising one pays more
            const interest = (l.balance * l.ratePct) / 100 / 12;
            if (l.balance > 1000 && l.monthlyPmt + 1 < interest * 0.999) {
                bad("loan", at, `payment ${Math.round(l.monthlyPmt)} does not cover interest ${Math.round(interest)}`);
            }
        }
        // you cannot be selling a building you are also building
        if (h.sale && s.developments[bbl])
            bad("state", at, "listed for sale while under construction");
    }
    // ---------------------------------------------------------- the development
    for (const [bbl, d] of Object.entries(s.developments ?? {})) {
        const at = `development ${bbl}`;
        if (!fin(d.costTotal) || d.costTotal <= 0)
            bad("dev", at, `budget ${d.costTotal}`);
        if (!fin(d.drawn) || d.drawn < 0)
            bad("dev", at, `drawn ${d.drawn}`);
        if (d.drawn > d.commitment + 1)
            bad("dev", at, `drawn ${Math.round(d.drawn)} exceeds the commitment ${Math.round(d.commitment)}`);
        if (d.loanBalance < d.drawn - 1)
            bad("dev", at, `loan balance ${Math.round(d.loanBalance)} is below what has been drawn ${Math.round(d.drawn)}`);
        if (d.reserveUsed > d.interestReserve + 1)
            bad("dev", at, `interest reserve overdrawn by ${Math.round(d.reserveUsed - d.interestReserve)}`);
        if (d.contingencyUsed > d.contingency + 1)
            bad("dev", at, `contingency overdrawn by ${Math.round(d.contingencyUsed - d.contingency)}`);
        if (d.equitySpent > d.equityBudget * 3)
            bad("dev", at, `equity spent ${Math.round(d.equitySpent)} against a budget of ${Math.round(d.equityBudget)}`);
        if (d.deliverM <= d.startM)
            bad("dev", at, "delivers on or before it starts");
        if (!fin(d.sf) || d.sf <= 0)
            bad("dev", at, `programme is ${d.sf} sf`);
        if (s.holdings[bbl] && s.holdings[bbl].sale)
            bad("state", at, "under construction and on the market at once");
    }
    // -------------------------------------------------------------- the market
    const seen = new Set();
    for (const li of s.listings) {
        if (!parcels[li.bbl])
            bad("listing", `listing ${li.bbl}`, "not a real parcel");
        if (!fin(li.ask) || li.ask <= 0)
            bad("listing", `listing ${li.bbl}`, `ask ${li.ask}`);
        if (s.holdings[li.bbl])
            bad("listing", `listing ${li.bbl}`, "the market is selling you a building you already own");
        if (seen.has(li.bbl))
            bad("listing", `listing ${li.bbl}`, "listed twice at once");
        seen.add(li.bbl);
        // NOBODY GIVES A BUILDING AWAY. The deepest honest discount in this game is
        // a motivated seller or a receiver at about thirty per cent under; anything
        // beneath that is an arithmetic fault somewhere upstream, and it used to be
        // one — static records priced as dirt, and a compounding stale-listing
        // markdown with no floor under it. A little slack below the 70% floor for
        // a market that moved inside the month.
        {
            // MEASURED AGAINST WHAT THE DEED CONVEYS, not against the class model.
            //
            // This read `assetValue`, which prices at MODEL occupancy. Asks are now
            // struck on the roll the deed actually hands over (see conveyedValue),
            // so a building whose roll came in far under its model — a one-space shop
            // whose coin landed empty — legitimately asks 60% under the model price
            // and is not being given away at all. It is being priced. Left pointing
            // at the model, this fired on five ordinary listings the moment the ask
            // started telling the truth.
            //
            // The intent is unchanged and so is the bite: refreshListings floors an
            // ask at 0.70x this same quantity, so 0.60x still catches everything the
            // check was written for — static records priced as dirt, and a stale
            // markdown compounding with no floor under it — because those drive the
            // ask through the floor of whatever it is measured against.
            const lr = resolveRec(parcels, s, li.bbl);
            const v = lr ? conveyedValue(s, lr, li.bbl, !!li.distress) : 0;
            // A lender, or an owner that has to sell and has run out of time, asks what the best buyer in town would pay
            // (listings.rs come_down), and a town whose builders have no money left pays a third of what a site is worth to
            // them. So its ask is held to that buyer and not to the appraisal: asking less than somebody would pay is the
            // fault this looks for. An owner with time to sell and one that has caught up on its loan answer to the
            // appraisal.
            const loan = s.streetLoans?.[li.bbl];
            const time = loan && (li.reason === "maturity" ? loan.maturityM - s.month > (E.qaRead?.("selling.execSellM") ?? 0) : !li.reason && loan.balloonM == null && !(loan.arrearsMs > 0));
            let least = v;
            if (v > 0 && li.ask < v * 0.60 && li.distress && !time && E.qaRead) {
                // its ask was struck during the month, and a buyer's money comes and goes: under what one would pay both as the
                // month began and as it closed (a look with no month before it says nothing).
                // One listed this month is priced on whoever has the money that day, and its broker prices it again next month
                const built = lr.class !== "land" && lr.bldgArea > 0;
                least = 0;
                if (prev && li.listedM < s.month) least = Math.min(v, ...[prev, s].map((at) => {
                    E.hold(at);
                    const { bids } = E.qaRead(built ? "selling.bidRound" : "selling.landBidRound", li.bbl, { ...li, ask: v, reserve: 1, reason: "maturity" });
                    return Math.max(0, ...bids.map((b) => Math.min(b.max, b.afford ?? b.max)));
                }));
                // And under what its broker heard on the day, with the month played again up to it: a builder with $100,000 as
                // the month began and $250,000 as it closed had its team on another site that day, and the best of the rest
                // could pay $50,000 (seed 4000, month 50). An owner in talks is not priced again, so its day is not this one.
                if (li.ask < least * 0.60 && prev && li.listedM < s.month && !s.talks?.[li.bbl] && !prev.talks?.[li.bbl])
                    least = Math.min(least, E.midMonth(prev, "refreshListings", () => E.qaRead("selling.forcedAsk", li.bbl, v)));
            }
            if (v > 0 && li.ask < least * 0.60) {
                bad("listing", `listing ${li.bbl}`, `asking ${(li.ask / 1e6).toFixed(2)}M against a ${(v / 1e6).toFixed(2)}M appraisal — ${((1 - li.ask / v) * 100).toFixed(0)}% under`);
            }
        }
    }
    for (const bbl of Object.keys(s.civicLand ?? {})) {
        const at = `civic ${bbl}`;
        if (!parcels[bbl])
            bad("civic", at, "the city took a lot that is not a parcel");
        if (s.holdings[bbl])
            bad("civic", at, "the city took a lot you still own");
        if (s.listings.some((l) => l.bbl === bbl))
            bad("civic", at, "civic land is on the tape");
        if ((s.rivals ?? []).some((r) => !r.failedM && r.bbls.includes(bbl))) {
            bad("civic", at, "a living firm still holds civic land");
        }
    }
    // The same rule for an owner who was never selling: their number is a premium
    // to appraisal, and a fraction of it means something upstream mispriced them.
    for (const [bbl, a] of Object.entries(s.approaches)) {
        if (a.refused || !a.ask)
            continue;
        const ar = resolveRec(parcels, s, bbl);
        const v = ar ? conveyedValue(s, ar, bbl) : 0;
        if (v > 0 && a.ask < v * 0.60) {
            bad("listing", `approach ${bbl}`, `owner asking ${(a.ask / 1e6).toFixed(2)}M against a ${(v / 1e6).toFixed(2)}M appraisal`);
        }
    }
    // FLOORPLATE IDENTITY. Per commercial component, vacant blocks plus sitting
    // tenants must equal the component's floor area, to the foot. This replaces
    // the equal-suite demise checks: the building is plates, not a pre-cut.
    for (const h of Object.values(s.holdings)) {
        const recB = resolveRec(parcels, s, h.bbl);
        if (!recB || !isCommercial(recB))
            continue;
        for (const row of blockIdentity(recB, h)) {
            if (!row.ok) {
                bad("blocks", `${h.bbl} ${row.use}`, `tenants ${Math.round(row.tenantSf)} + blocks ${Math.round(row.blockSf)} `
                    + `!= rentable ${Math.round(row.useSf)}`);
            }
        }
    }
    // NOBODY LEASES A CLOSET — BUT A SMALL BUILDING IS NOT A CLOSET.
    //
    // The 2,000 sf commercial floor was enforced in four separate places in
    // leasing.ts and leaked through three of them, and no invariant ever looked
    // — so 30.5% of an inherited rent roll could sit under the floor and nothing
    // said a word. A rule worth having in four places is worth checking once.
    //
    // Once, and against the right number. This asserted the CITY-WIDE norm on
    // every tenancy, including tenancies in buildings smaller than the norm —
    // and the same rule was ALSO checked forty lines below at 2,000 rather than
    // 1,900, which is the same quantity with two answers. A 692 sf office
    // building let to one firm is not a closet, it is the whole building; see
    // minLettableSf, which is what leasing.ts now enforces.
    for (const h of Object.values(s.holdings)) {
        const rec = resolveRec(parcels, s, h.bbl);
        if (!rec)
            continue;
        for (const t of h.tenants) {
            const use = t.use ?? leasableUses(rec)[0] ?? "office";
            const floor = minLettableSf(rec, use) - 1; // a little slack for rounding
            if (t.sf > 0 && t.sf < floor) {
                bad("tenancy", `${h.bbl} ${t.name}`, `${Math.round(t.sf)} sf tenancy, under the ${floor} sf floor for ${use}`);
            }
        }
    }
    // A LETTER YOU CANNOT SIGN MUST NOT BE ON THE DESK.
    //
    // This is the invariant for a real bug a playtester hit: a second letter for
    // space the first letter had already taken stayed on the desk, and accepting
    // it ran the demising clamp, found less than a suite left, and returned
    // having signed nothing. The letter disappeared and no lease appeared —
    // software quietly eating an input. Letters are now withdrawn at the source
    // the month their space goes, and this is what stops that regressing.
    for (const l of s.lois) {
        if (l.kind !== "new" && l.kind !== "expansion")
            continue;
        const rec = resolveRec(parcels, s, l.bbl);
        const h = s.holdings[l.bbl];
        if (!rec || !h)
            continue;
        const use = l.use ?? leasableUses(rec)[0] ?? "office";
        // WHAT "CANNOT SIGN" MEANS DEPENDS ON WHAT THE LETTER DOES. A new lease cuts
        // a suite and needs the demise floor. An expansion adds to a demise that
        // already exists and cuts nothing, so what it needs is the space it was
        // written for — which is how a MUST-TAKE letter can exist at all: a remnant
        // under the floor that no new tenant can ever lease, offered to the sitting
        // neighbour. Same test signLoi applies, so the two cannot disagree.
        const floor = l.kind === "expansion"
            ? Math.min(l.sf, minLettableSf(rec, use))
            : minLettableSf(rec, use);
        const vac = useVacantSf(rec, h, use, s.month);
        if (vac < floor) {
            bad("loi", `${l.bbl} ${l.name}`, `letter for ${Math.round(l.sf)} sf of ${use} is live, but only `
                + `${Math.round(vac)} sf is lettable — under the ${floor} sf floor, so accepting it would sign nothing`);
        }
    }
    // SECURITY DEPOSITS. One to two months of rent, never more, never negative,
    // and never sitting on a lease that has already ended.
    for (const h of Object.values(s.holdings)) {
        const rec0 = resolveRec(parcels, s, h.bbl);
        for (const t of h.tenants) {
            const d = t.deposit ?? 0;
            if (d < 0 || !fin(d))
                bad("deposit", `${h.bbl} ${t.name}`, `deposit ${d}`);
            // A renewal signed ahead posts its deposit at signing, on the rent it starts at, while the old rent still runs.
            const monthly = Math.max(t.rentPsf * t.sf, t.renewal ? t.renewal.rentPsf * t.renewal.sf : 0) / 12;
            if (monthly > 0 && d > monthly * 3.2) {
                bad("deposit", `${h.bbl} ${t.name}`, `deposit is ${(d / monthly).toFixed(1)} months of rent`);
            }
            // The demise floor is checked ONCE, above, against the building's own
            // smallest tenancy. A second copy lived here at 2,000 against the other
            // one's 1,900 — one rule, two numbers, and whichever fired first was the
            // rule. See the block that begins NOBODY LEASES A CLOSET.
        }
        // A building you have stopped letting must not be signing anybody.
        if (h.leasingHold && s.lois.some((l) => l.bbl === h.bbl)) {
            bad("leasing", `hold ${h.bbl}`, "letting is stopped and there is a live letter of intent on it");
        }
        // A LEG CANNOT BE TURNING SPACE IT DOES NOT HAVE.
        //
        // `unitStatusByUse` is what the property panel renders per use, and its
        // not-ready count used to be the WHOLE building's make-ready apportioned
        // across the commercial legs by floor area. Measured, that was wrong on
        // 25.3% of rows sampled while anything was turning, in both directions: a
        // 4,036 sf shop front showed 1,455 sf "turning" with not one foot of retail
        // turning, and a 2,317 sf office leg with 2,316 sf genuinely down showed
        // zero. Since the panel computes vacancy as total - leased - notReady, that
        // is a suite the player has just let still reading as unavailable.
        //
        // This is a definitional bound rather than a judgement: the space a row
        // says is being turned has to be space that is being turned IN THAT LEG.
        if (rec0 && rec0.bldgArea) {
            for (const row of unitStatusByUse(rec0, h, s.month)) {
                if (row.use === "multifamily")
                    continue; // occupancy, not suites
                // COMPARED IN SUITES, WHICH IS THE UNIT THE ROW IS RENDERED IN, and
                // with no slack above. The first version of this check allowed a whole
                // suite of tolerance and therefore could not fail: the very case it was
                // written for — 1,455 sf shown against 0 real — rounds to one suite
                // against zero, and one suite of slack swallows it exactly. It ran
                // clean against the broken code, which is the only outcome worse than
                // no check at all. CLAUDE.md: check that a metric can move before
                // trusting that it did.
                //
                // Only an OVERSTATEMENT is a violation. The row legitimately shows
                // fewer turning suites than the raw footage implies, because it is
                // capped by the suites that are actually vacant.
                const realSf = notReadySf(h, s.month, row.use);
                const justified = Math.round(realSf / row.sfPer);
                if (row.notReady > justified) {
                    bad("notready", `${h.bbl} ${row.use}`, `row shows ${row.notReady} suite(s) turning but only `
                        + `${Math.round(realSf).toLocaleString()} sf of ${row.use} is in make-ready `
                        + `(${justified} suite(s) at ${Math.round(row.sfPer).toLocaleString()} sf)`);
                }
            }
        }
    }
    const loiIds = new Set();
    for (const loi of s.lois) {
        const at = `LOI ${loi.id}`;
        if (loiIds.has(loi.id))
            bad("loi", at, "duplicate LOI id");
        loiIds.add(loi.id);
        if (!s.holdings[loi.bbl])
            bad("loi", at, "a tenant is negotiating for a building you do not own");
        if (!fin(loi.sf) || loi.sf <= 0)
            bad("loi", at, `${loi.sf} sf`);
        if (!fin(loi.rentPsf) || loi.rentPsf < 0)
            bad("loi", at, `$${loi.rentPsf}/sf`);
        if (loi.id >= s.nextLoiId)
            bad("loi", at, `id ${loi.id} is at or past the next id ${s.nextLoiId}`);
    }
    // ----------------------------------------------------------- the city itself
    for (const [bbl, b] of Object.entries(s.built ?? {})) {
        const at = `built ${bbl}`;
        if (!parcels[bbl]) {
            bad("built", at, "not a real parcel");
            continue;
        }
        // A CLEARED LOT IS A `built` RECORD, AND IT IS SUPPOSED TO BE EMPTY.
        //
        // A demolition writes `{ class: "land", bldgArea: 0, floors: 0,
        // yearBuilt: 0 }` — see dev.ts, "the lot is dirt again" — because that is
        // how every reader downstream learns the generator's building is gone.
        // These three lines called each of those fields a fault, so ONE teardown
        // printed three violations and every long run reported hundreds. A sweep
        // whose findings are all false is a sweep nobody can read.
        if (b.class === "land") {
            if (b.bldgArea !== 0)
                bad("built", at, `cleared lot carrying ${b.bldgArea} sf`);
            continue;
        }
        if (!fin(b.bldgArea) || b.bldgArea <= 0)
            bad("built", at, `${b.bldgArea} sf`);
        if (!fin(b.floors) || b.floors < 1)
            bad("built", at, `${b.floors} floors`);
        if (b.yearBuilt < 1800 || b.yearBuilt > 2200)
            bad("built", at, `built in ${b.yearBuilt}`);
        if (b.mix) {
            const tot = Object.values(b.mix).reduce((x, y) => x + y, 0);
            if (!fin(tot) || Math.abs(tot - 1) > 0.005)
                bad("mix", at, `delivered mix sums to ${tot}`);
            if (!(b.class in b.mix))
                bad("mix", at, `filed as ${b.class}, which is not in its own mix`);
        }
    }
    for (const [id, d] of Object.entries(s.blockD ?? {})) {
        if (!fin(d))
            bad("nan", `block ${id}`, `demand drift is ${d}`);
        else if (Math.abs(d) > 40)
            bad("demand", `block ${id}`, `demand drift ${d.toFixed(1)} beyond the cap`);
    }
    for (const [id, d] of Object.entries(s.blockE ?? {})) {
        if (!fin(d))
            bad("nan", `block ${id}`, `demand drift is ${d}`);
        else if (Math.abs(d) > 36)
            bad("demand", `block ${id}`, `emergent drift ${d.toFixed(1)} beyond the cap`);
    }
    for (const [id, d] of Object.entries(s.blockJ ?? {})) {
        if (!fin(d))
            bad("nan", `block ${id}`, `employment advantage is ${d}`);
        else if (Math.abs(d) > 17)
            bad("demand", `block ${id}`, `employment advantage ${d.toFixed(1)} beyond the cap`);
    }
    // The surface REDISTRIBUTES. If the whole city is drifting one way the
    // centring has broken, and every price in the game is riding on it.
    const em = Object.values(s.blockE ?? {});
    if (em.length > 20) {
        const mean = em.reduce((a, b) => a + b, 0) / em.length;
        if (Math.abs(mean) > 12)
            bad("demand", "the surface", `mean emergent drift is ${mean.toFixed(1)} — demand is no longer zero-sum`);
    }
    // ------------------------------------------------------------ negotiations
    // A price agreed puts you under contract, and the contract is a state that
    // can go wrong in ways a negotiation cannot: a stale closing date, a deed
    // reserved on a building somebody else already took, a contract with no
    // price on it.
    for (const [key, t] of Object.entries(s.talks ?? {})) {
        const at = `talks ${t.bbl}`;
        if (key !== t.bbl)
            bad("talks", at, `filed under ${key} but the deal is on ${t.bbl}`);
        // Earnest money is real cash and it left the account. A contract carrying
        // no deposit is a contract nobody paid for.
        if (t.agreed && !((t.deposit ?? 0) > 0))
            bad("talks", at, "under contract with no deposit posted");
        if (!parcels[t.bbl])
            bad("talks", at, "negotiating over a parcel that does not exist");
        if (s.holdings[t.bbl])
            bad("talks", at, "negotiating over a building you already own");
        if (!fin(t.yourPrice) || t.yourPrice <= 0)
            bad("talks", at, `your price ${t.yourPrice}`);
        if (!fin(t.theirPrice) || t.theirPrice <= 0)
            bad("talks", at, `their price ${t.theirPrice}`);
        if (t.openedM > s.month)
            bad("talks", at, `opened in month ${t.openedM}, it is month ${s.month}`);
        if (t.round < 1)
            bad("talks", at, `round ${t.round}`);
        if (t.agreed) {
            if (!fin(t.agreedPrice ?? NaN) || (t.agreedPrice ?? 0) <= 0)
                bad("talks", at, `under contract at ${t.agreedPrice}`);
            if (t.closeByM === undefined)
                bad("talks", at, "under contract with no closing date");
            else if (t.closeByM <= s.month)
                bad("talks", at, `closing date ${t.closeByM} has passed and the contract is still live`);
            // An off-market contract came from an approach, not the tape.
            if (!t.offMarket && !s.listings.some((l) => l.bbl === t.bbl))
                bad("talks", at, "under contract on something that is no longer for sale");
        }
    }
    // -------------------------------------------------------------- the street
    const claimed = new Map();
    for (const r of s.rivals ?? []) {
        const at = `rival ${r.name}`;
        if (!fin(r.cash))
            bad("nan", at, `cash is ${r.cash}`);
        if (!fin(r.debt) || r.debt < 0)
            bad("rival", at, `debt ${r.debt}`);
        // The street keeps books now — a cost basis, tax paid, distributions — so
        // those have to stay coherent too. A negative basis means a sale relieved
        // more basis than was ever put in, which would be a firm printing losses.
        if (r.basis !== undefined && (!fin(r.basis) || r.basis < 0))
            bad("rival", at, `cost basis ${r.basis}`);
        if (r.taxPaid !== undefined && (!fin(r.taxPaid) || r.taxPaid < 0))
            bad("rival", at, `lifetime tax ${r.taxPaid}`);
        if (r.distributed !== undefined && (!fin(r.distributed) || r.distributed < 0))
            bad("rival", at, `distributions ${r.distributed}`);
        // a failed firm may still hold assets — a receiver sells the book down
        // over years — but it cannot have failed in the future
        if (r.failedM !== undefined && r.failedM > s.month)
            bad("rival", at, `failed in month ${r.failedM}, it is month ${s.month}`);
        for (const bbl of r.bbls) {
            if (!parcels[bbl]) {
                bad("rival", at, `owns ${bbl}, which is not a parcel`);
                continue;
            }
            if (s.holdings[bbl])
                bad("rival", at, `owns ${bbl}, and so do you`);
            const other = claimed.get(bbl);
            if (other)
                bad("rival", at, `owns ${bbl}, and so does ${other}`);
            claimed.set(bbl, r.name);
        }
    }
    // --------------------------------------------------- the development ledger
    // The funding identity that broke silently for months: the day-one cheque is
    // money ON DEPOSIT, not budget consumed, and the S-curve must not be able to
    // spend it twice. A prefunded pot that goes negative, or exceeds the cheque
    // that created it, means the waterfall is drawing from somewhere it should
    // not — which is exactly how a job came to take 2.75x its day-one equity.
    for (const d of Object.values(s.developments ?? {})) {
        const at = `development ${d.bbl}`;
        if (!fin(d.equityBudget) || d.equityBudget < 0)
            bad("dev", at, `equity budget ${d.equityBudget}`);
        if (!fin(d.equitySpent) || d.equitySpent < 0)
            bad("dev", at, `equity spent ${d.equitySpent}`);
        const pre = d.equityPrefunded ?? 0;
        if (!fin(pre) || pre < 0)
            bad("dev", at, `prefunded equity ${pre}`);
        if (pre > d.equityBudget + 1)
            bad("dev", at, `prefunded ${Math.round(pre)} exceeds the whole equity budget ${Math.round(d.equityBudget)}`);
        if (!fin(d.drawn) || d.drawn < 0)
            bad("dev", at, `drawn ${d.drawn}`);
        if (d.drawn > d.commitment + 1)
            bad("dev", at, `drawn ${Math.round(d.drawn)} past a ${Math.round(d.commitment)} commitment`);
        if (!fin(d.loanBalance) || d.loanBalance < 0)
            bad("dev", at, `loan balance ${d.loanBalance}`);
    }
    // ---------------------------------------------------------------- the banks
    // A lender is a firm with a balance sheet, so it gets the same treatment as
    // any other balance sheet in here: no NaN, no negative book, no failing in
    // the future, and a capital ratio that is a number.
    for (const l of s.lenders ?? []) {
        const at = `lender ${l.name}`;
        if (!fin(l.book) || l.book < 0)
            bad("lender", at, `book ${l.book}`);
        if (!fin(l.capital))
            bad("nan", at, `capital is ${l.capital}`);
        if (!fin(l.delinquent) || l.delinquent < 0 || l.delinquent > 1)
            bad("lender", at, `delinquency ${l.delinquent}`);
        if (!fin(l.appetite) || l.appetite < 0)
            bad("lender", at, `appetite ${l.appetite}`);
        if (!fin(l.yours) || l.yours < 0)
            bad("lender", at, `your balance ${l.yours}`);
        if (!fin(l.chargeOffsTotal) || l.chargeOffsTotal < 0)
            bad("lender", at, `lifetime charge-offs ${l.chargeOffsTotal}`);
        if (l.failedM !== undefined && l.failedM > s.month)
            bad("lender", at, `failed in month ${l.failedM}, it is month ${s.month}`);
        // A failed desk that is somehow quoting again is the one bug that would
        // quietly undo the whole point of giving them books.
        if (l.failedM !== undefined && l.appetite > 0)
            bad("lender", at, `in receivership and still quoting at ${l.appetite}`);
    }
    // ------------------------------------------------------------- the workouts
    // A file has to be about a building you own, with a loan on it, opened in
    // the past, and pointing at a decision date that has not already passed
    // unstuck. An orphaned workout is how you end up foreclosing on air.
    for (const w of Object.values(s.workouts ?? {})) {
        const at = `workout ${w.bbl}`;
        const h = s.holdings[w.bbl];
        if (!h) {
            bad("workout", at, "a file on a building you do not own");
            continue;
        }
        if (!h.loan)
            bad("workout", at, "a file on a building with no loan on it");
        if (w.startM > s.month)
            bad("workout", at, `opened in month ${w.startM}, it is month ${s.month}`);
        if (!fin(w.cure) || w.cure < 0)
            bad("workout", at, `cure amount ${w.cure}`);
        if (w.asks < 0 || w.asks > 4)
            bad("workout", at, `${w.asks} forbearance requests`);
        if (!["notice", "forbearance", "foreclosure"].includes(w.stage))
            bad("workout", at, `stage ${w.stage}`);
        // The clock has to run. A decide date more than a decade out means
        // something extended it and never came back.
        if (w.decideM > s.month + 180)
            bad("workout", at, `decision date is month ${w.decideM}, ${w.decideM - s.month} months away`);
    }
    // --------------------------------------------------- a deed taken by force
    //
    // WHAT A LEVY HANDS BACK, AND WHAT IT DOES NOT.
    //
    // The general creditors take a building of yours and sell it,
    // and the money used to arrive as if a buyer had walked in off the street:
    // the whole gross, no commission, no stamps, no legal, no tax on the gain,
    // and the lien netted but nothing else. Measured on a free-and-clear
    // $15.50M building with the insolvency clock at twelve months, the account
    // went from -$5.00M to +$8.03M in one tick — 84.1% of appraisal in cash for
    // a deed that had just been carried off. It was the cheapest exit in the
    // game and it was the one nobody chose, which is the wrong way round.
    //
    // So: in a month a deed leaves the book by levy, the account cannot have
    // risen by more than that deed could possibly have released — its price
    // less the friction of any sale and less the lien that is paid before the
    // borrower is — plus the rent that arrives in the month the bailiff does
    // and anything the month borrowed. A foreclosure is deliberately not in
    // scope: it has a file behind it and it settles on the steps in
    // engine/auction.ts, on a docket this check has no way to read.
    if (prev) {
        const levied = s.exits.filter((e) => e.forced && e.soldM === s.month && !prev.workouts?.[e.bbl] && prev.holdings[e.bbl]);
        if (levied.length) {
            let released = 0;
            for (const e of levied) {
                const h = prev.holdings[e.bbl];
                released += Math.max(0, saleTaxQuote(h, e.price, s).net - (h.loan?.balance ?? 0));
            }
            // Rent still arrives in the month the bailiff does — gross, because an
            // over-estimate of the month's income is the safe direction here.
            let income = 0;
            for (const h of Object.values(prev.holdings)) {
                income += Math.max(0, ownedHoldingNoiYr(prev, parcels, h)) / 12;
            }
            const owedNow = Object.values(s.holdings).reduce((a, h) => a + (h.loan?.balance ?? 0), 0)
                + Object.values(s.developments ?? {}).reduce((a, d) => a + d.loanBalance, 0);
            const owedWas = Object.values(prev.holdings).reduce((a, h) => a + (h.loan?.balance ?? 0), 0)
                + Object.values(prev.developments ?? {}).reduce((a, d) => a + d.loanBalance, 0);
            const borrowed = Math.max(0, owedNow - owedWas)
                + Math.max(0, (s.loc?.drawnTotal ?? 0) - (prev.loc?.drawnTotal ?? 0));
            // THE SPONSOR'S OTHER PURSE PAYS IN TOO. A live fund's scheduled
            // distribution sends the promote and the co-invest's share (and any GP
            // advance repaid) from `fund.cash` to the sponsor in the same month the
            // bailiff calls, and a liquidating trust pays its note. Neither is the
            // levied deed's money and neither was in the ceiling: measured on the
            // critic's month-210 save, a $4.13M quarterly distribution to the GP
            // read as "levied and the account rose 5.23M against 4.34M" — the
            // seizure itself released exactly its $4.12M of net equity.
            const mb = s.booksMonthly?.at(-1);
            const thisMonth = mb && mb.m === s.month ? mb : undefined;
            const fromVehicle = prev.fund && s.fund
                ? Math.max(0, (prev.fund.cash - s.fund.cash) - (thisMonth?.lpDistributed ?? 0) + (thisMonth?.lpCalled ?? 0))
                : 0;
            const fromTrust = Math.max(0, (prev.trustNote?.balance ?? 0) - (s.trustNote?.balance ?? 0));
            const rose = s.cash - prev.cash;
            const ceiling = released + income + borrowed + fromVehicle + fromTrust;
            const slack = Math.max(50_000, 0.004 * levied.reduce((a, e) => a + e.price, 0));
            if (rose > ceiling + slack) {
                bad("duress", `month ${s.month}`, `${levied.map((e) => e.address).join(", ")} was levied and the account rose `
                    + `${(rose / 1e6).toFixed(2)}M against ${(ceiling / 1e6).toFixed(2)}M of equity, rent and borrowings`);
            }
        }
    }
    // ------------------------------------------------------------------- vehicle
    // THE RIGHT PURSE (CAPITAL_RAISING_PLAN.md §0.5). `conserve` reconciles the
    // TOTAL of the sponsor's cash and the vehicle's, so a dollar that lands in
    // the wrong one of the two — the LPs' sale proceeds in the sponsor's account,
    // the sponsor paying the LPs' leasing — balances perfectly and is invisible
    // there. Two identities close that:
    //   - the vehicle's cash is the sum of its own ledger (`flows`): nothing
    //     writes to it without saying why;
    //   - what was booked to a live fund deed equals what the vehicle settled
    //     for it (`deedTagged` == `deedSettled`), GP advances included.
    // Both skip a fund written before the ledger existed (no `flows`).
    // And a deed flagged `fundOwned` must sit in a LIVE fund: the ownership
    // layer (vehicles.ts) reads the flag only through a live fund, and a few
    // callers with no state to hand (debt.ts leaseUpRoom) read it bare. They
    // agree only while this holds.
    // A SYNDICATE'S BOOKS (syndicate.ts). What was booked to the deed is what
    // was settled plus what is still open; the investors' cash-flow record is
    // their distributions less their calls; they are never called past their
    // commitment; the deal sits on a deed nobody else co-owns; and once the
    // month has closed, a deal whose deed has gone has been wound up.
    for (const w of Object.values(s.syndications ?? {})) {
        const open = w.tagged - w.settled - w.pending;
        if (!fin(open) || Math.abs(open) > 1)
            bad("vehicle", w.bbl, `syndicate booked ${Math.round(w.tagged)} but settled ${Math.round(w.settled)} with ${Math.round(w.pending)} open`);
        let flows = 0;
        for (let i = 1; i < w.lpFlows.length; i += 2)
            flows += w.lpFlows[i];
        if (Math.abs(flows - (w.lpDist - w.lpCalled)) > 1)
            bad("vehicle", w.bbl, `syndicate investors' record ${Math.round(flows)} against ${Math.round(w.lpDist - w.lpCalled)} paid less called`);
        if (w.lpCalled > w.lpCommit + 1)
            bad("vehicle", w.bbl, `syndicate called ${Math.round(w.lpCalled)} on a ${Math.round(w.lpCommit)} commitment`);
        const h = s.holdings[w.bbl];
        if (h?.fundOwned || h?.fundShare || h?.jv)
            bad("vehicle", w.bbl, "syndicated deed also in the fund or a JV");
        if (!h && w.goneM !== undefined && s.month > w.goneM)
            bad("vehicle", w.bbl, "syndicate outlived its deed past its last settlement");
    }
    for (const h of Object.values(s.holdings)) {
        if (h.fundOwned && !(s.fund && !s.fund.settled)) {
            bad("vehicle", h.bbl, `flagged as a fund deed with no live fund (${s.fund ? "settled" : "none"})`);
        }
        // A deed the fund co-owns: a live fund, a share strictly inside (0, 1),
        // and no second vehicle — the wind-down settles the share (sim.ts).
        if (h.fundShare !== undefined) {
            if (!(s.fund && !s.fund.settled))
                bad("vehicle", h.bbl, `co-owned with a fund that is ${s.fund ? "settled" : "gone"}`);
            if (!(h.fundShare > 0 && h.fundShare < 1))
                bad("vehicle", h.bbl, `fund share ${h.fundShare} outside (0, 1)`);
            if (h.fundOwned || h.jv)
                bad("vehicle", h.bbl, "co-owned with the fund and also a fund deed or a JV");
        }
    }
    {
        const f = s.fund;
        if (f && f.flows) {
            const sum = Object.values(f.flows).reduce((a, v) => a + (v ?? 0), 0);
            const gap = f.cash - sum;
            if (!fin(gap) || Math.abs(gap) > 1_000) {
                bad("vehicle", "fund", `cash ${Math.round(f.cash)} against its own ledger ${Math.round(sum)} — ${Math.round(gap)} moved without a kind`);
            }
            // A VEHICLE CANNOT OVERDRAW. Every bill it pays takes its cash, then a
            // call, then a GP advance (types.ts vehiclePay / vehicleReimburse); a
            // negative balance is a payment nobody funded — an interest-free loan
            // from nowhere (F19).
            if (!f.settled && f.cash < -1) {
                bad("vehicle", "fund", `cash ${Math.round(f.cash)} below zero — an overdraft nobody funded (uncalled ${Math.round(f.uncalled)}, advance ${Math.round(f.gpAdvance ?? 0)})`);
            }
            if (!f.settled && f.deedTagged !== undefined) {
                const purse = (f.deedTagged ?? 0) - (f.deedSettled ?? 0);
                const tol = Math.max(1_000, 1e-6 * Math.abs(f.deedTagged ?? 0));
                if (!fin(purse) || Math.abs(purse) > tol) {
                    bad("vehicle", "fund", `booked to fund deeds ${Math.round(f.deedTagged ?? 0)} but the vehicle settled ${Math.round(f.deedSettled ?? 0)} — ${Math.round(purse)} in the wrong purse`);
                }
            }
        }
    }
    // ------------------------------------------------------------------- paper
    // A note is money and it can turn into a deed, which means every one of these
    // is a way to invent a building or a dollar out of nothing.
    for (const n of s.notes ?? []) {
        const at = `note ${n.id} on ${n.bbl}`;
        if (!fin(n.face) || n.face <= 0)
            bad("note", at, `face ${n.face}`);
        if (!fin(n.basis) || n.basis <= 0)
            bad("note", at, `basis ${n.basis}`);
        if (n.basis > n.face * 1.05)
            bad("note", at, `paid ${Math.round(n.basis)} for ${Math.round(n.face)} of face`);
        if (n.boughtM > s.month)
            bad("note", at, `bought in month ${n.boughtM}, it is month ${s.month}`);
        if (n.mods > 1)
            bad("note", at, `restructured ${n.mods} times; the limit is one`);
        if (n.filedM !== undefined && n.saleM === undefined)
            bad("note", at, "filed with no sale date");
        if (n.saleM !== undefined && n.saleM > s.month + 24)
            bad("note", at, `sale set ${n.saleM - s.month} months out`);
        if (s.holdings[n.bbl])
            bad("note", at, "you hold a mortgage on a building you already own");
        if (n.perf === "performing" && n.filedM !== undefined)
            bad("note", at, "foreclosing on a performing loan");
    }
    {
        const seen = new Set();
        for (const n of s.notes ?? []) {
            if (seen.has(n.bbl))
                bad("note", `note ${n.id}`, `two notes secured by ${n.bbl}`);
            seen.add(n.bbl);
        }
    }
    for (const o of s.noteOffers ?? []) {
        if (!fin(o.askPct) || o.askPct <= 0 || o.askPct > 1.05)
            bad("note", `offer ${o.id}`, `ask ${o.askPct} of face`);
        if (o.expiresM <= o.offeredM)
            bad("note", `offer ${o.id}`, "expires before it was offered");
    }
    if ((s.noteOffers?.length ?? 0) > 3)
        bad("note", "offer sheet", `${s.noteOffers.length} live offers; the cap is 3`);
    // ------------------------------------------------------- the portfolio trade
    // One process, many deeds, and every deed in it has to be one you still own.
    // A stale bbl here would allocate part of a sale price to a building
    // somebody else has — which is how you sell the same asset twice.
    if (s.portfolioSale) {
        const ps = s.portfolioSale;
        const at = "portfolio sale";
        if (!fin(ps.ask) || ps.ask <= 0)
            bad("portfolio", at, `ask ${ps.ask}`);
        if (ps.listedM > s.month)
            bad("portfolio", at, `listed in month ${ps.listedM}, it is month ${s.month}`);
        if (ps.bbls.length < 2)
            bad("portfolio", at, `${ps.bbls.length} building(s) in a portfolio`);
        if (new Set(ps.bbls).size !== ps.bbls.length)
            bad("portfolio", at, "the same deed appears twice");
        for (const b of ps.bbls) {
            if (!s.holdings[b])
                bad("portfolio", at, `includes ${b}, which you do not own`);
            if (s.holdings[b]?.sale)
                bad("portfolio", at, `${b} is in the bundle AND listed on its own`);
        }
        for (const bid of ps.bids ?? []) {
            if (!fin(bid.price) || bid.price <= 0)
                bad("portfolio", at, `${bid.name} bid ${bid.price}`);
        }
    }
    return v;
}
