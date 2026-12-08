// The simulation state. Everything the game knows that isn't static parcel
// data lives here, and it must stay JSON-serializable — saves are snapshots.
import type { AssetClass } from "@/data/types";
import type { Lender } from "./lenders";

/** Who writes construction paper in this town — the volume desk (lenders.ts re-exports it). */
export const CONSTRUCTION_LENDER = "Alden Savings & Trust";

/**
 * THE CYCLE THE PLAYER READS ON THE HUD.
 *
 * `depression` is not a synonym for recovery. Recovery is the healing phase
 * after a recession; depression is what the machine used to mis-label as
 * recovery when slack was still a year of empty space and rents were still
 * falling — see CENTURY_REPORT.md §VIII.
 */
export type MarketPhase = "recovery" | "expansion" | "peak" | "recession" | "depression";

/** The commercial classes: what is let, financed and traded as income property. A house is not one. */
export type BuiltClass = Exclude<AssetClass, "land" | "house">;

export type SupplySource =
  | "city"
  | "teardown"
  | "reuse"
  | "rival"
  | "player"
  | "ground-lease"
  | "homes"
  | "legacy";

/** One physical project in the city's authoritative delivery queue. */
export interface SupplyProject {
  id: string;
  bbl?: string;
  source: SupplySource;
  startM: number;
  deliverM: number;
  sfByUse: Partial<Record<BuiltClass, number>>;
  status: "active" | "stalled" | "cancelled";
  /** Counted in this month's starts (econ.brokeMonth) and not yet read out (supply.ts cancelSupplyProject). */
  broke?: true;
  /** Known to the market but not yet in the ground: counted as a start in its startM (supply.ts breakDueStarts). */
  awaiting?: true;
}
export const BUILT_CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

/**
 * FOUR GRADES, NOT THREE, because three had a floor and a floor is a free lunch.
 *
 * `worn` was the terminal state of neglect — the decay ladder in leasing.ts
 * returned null there — so a building that reached it could never get worse.
 * Measured on New Alden: 571 of 1,042 built parcels, 55% of the stock, START
 * worn, because initialCondition calls anything built before 1965 worn and the
 * campaign opens in 2000. Worn also carries a +70bp cap spread, so it is the
 * highest-YIELDING stock in the city. Buy the best yield on the tape and never
 * spend a dollar was, quite literally, the strategy of buying the assets the
 * engine had promised never to punish.
 *
 * `obsolete` is what actually happens to a building nobody puts money into: the
 * plant is finished, the market has stopped calling, and what is left is worth
 * the dirt. Nothing STARTS obsolete — initialCondition never returns it and
 * initialCondIdx floors above it. You have to earn it.
 */
export type Condition = "obsolete" | "worn" | "standard" | "good";

/** Shares of a building's floor area by use. Sums to 1. See engine/mix.ts. */
export type UseMix = Partial<Record<BuiltClass, number>>;
/** What you can choose to build: a single use, or a mixed-use stack. */
export type DevUse = BuiltClass | "mixed";

export type Sector =
  | "finance" | "law" | "tech" | "media" | "insurance"
  | "logistics" | "apparel" | "food" | "medical" | "design";

export type Credit = 0 | 1 | 2; // C, B, A
export const CREDIT_LABEL = ["C", "B", "A"];

/** One trade's accounts, real terms, opening month's sales = 1. */
/** The money loop's month, as the engine reads it (Econ.eco; economy.ts `economyToEngine`). */
export interface EcoDrive {
  m: number;
  /** The register: earners in work, the labour force, the jobless rate, people, households, the age mix, renter households (island and region). */
  jobs: number; lf: number; unemp: number; persons: number; households: number;
  ages: { kids: number; work: number; old: number };
  renters: number;
  /** Households arrived for work and left out of work this month (weighted); renter households that bought, as a share a year. */
  arrived: number; left: number; buyRate?: number;
  /**
   * HOUSEHOLDS STAGE 2: the renter households that want an island flat at the
   * going rents (the flats' demand, market.ts); the island renters' move-out
   * rate a year and the share of ending island leases that end in a move (the
   * player's flats and the street's renewals); the last twelve months' home
   * buyers, their pay a year and weight (the builders' sales, homeprice.ts).
   */
  islandWant?: number; flatMoveOut?: number; flatLeaseMove?: number;
  buyers?: { m: number; inc: number; w: number }[];
  /** The firms' heads (labour demand); 0 before the books open. */
  heads: number;
  /** Floor the firms' heads take, by class (sf): on the floor, not at home, not in a building of their own. */
  floorSf?: Partial<Record<"office" | "retail" | "industrial", number>>;
  /** The floor each class's industries' employment needs (sf; employment, not heads: what their sales pay for), and each industry's employment on a rented floor. */
  workSf?: Partial<Record<"office" | "retail" | "industrial", number>>;
  floorHeads?: number[];
  /** Each industry's employment now and a month ago, and the heads the island's named firms are formed toward (its share at the opening). */
  emp?: number[]; empPrev?: number[]; target?: number[];
  /** Each trade's employment and real sales against the opening: its industries', by the heads it had in each. */
  trade?: Partial<Record<Sector, { sales: number; emp: number; margin: number }>>;
  /**
   * THE CITY ITSELF, not its commuting region (citygov.ts reads it): the
   * people and children in the island's flats (the register's island
   * renters) and the jobs of the firms on the map (the named firms' heads).
   */
  island?: { persons: number; kids: number; households: number; jobs: number };
  /**
   * What the town's firms posted this month (economy.ts `postPayAndPrices`): their pay, heads-weighted
   * (the town's wage index, read a month on), each industry's, their prices against the nation's at the
   * household basket's local weights, and the share of that basket bought in town.
   */
  wage?: number; payIdx?: number[]; priceRel?: number; localShare?: number;
  /** Named links won and lost this month (economy.ts `tickLinks`): each firm id's move in its fortune, log — its tenant books take it next month. */
  linkDz?: Record<string, number>;
}

export interface FirmBook {
  sales: number; emp: number; cash: number; debt: number;
  /** last year's sales, smoothed — what the cost base was built for */
  salesRef?: number;
  /** the fixed ladder's average coupon */
  fixed: number;
  /** share of the trade's jobs in firms failing this month */
  fail: number;
  /** EBITDA over interest, and EBITDA over sales */
  cover: number; margin: number;
}

export interface Tenant {
  /**
   * Its taste for the suite it signed (a standard Gumbel draw, streetRolls.ts
   * `value`), kept for the life of the match: what made it choose this
   * suite over the others it was shown does not vanish at the renewal.
   */
  tasteU?: number;
  name: string;
  /**
   * THE FIRM BEHIND THE LEASE (streetRolls.ts). A firm keeps its id, name and
   * books when it moves between buildings — the street's, or the player's.
   */
  fid?: number;
  /**
   * The industry a firm was formed in (index into industries.ts INDUSTRY_IDS):
   * the street forms firms for the work its industries add (streetRolls.ts),
   * and the city's books put it there (economy.ts). Unset: drawn from its trade.
   */
  ind?: number;
  /** Space the firm's people needed at signing, per unit of `staffSign` — its heads times its industry's feet a worker (tenantMarket.ts `tenantHeads`). */
  hcRef?: number;
  /** Feet a worker it signed for against its industry's norm, from the real rent at its last lease event (streetRolls.ts SPACE_RENT_ELAST). Unset: 1. */
  spw?: number;
  /** Its heads when its class's demand was last written down (streetRolls.ts, why.ts). */
  hdNote?: number;
  /** Headcount (`staff`) when it last signed — the space it took was sized for these people. */
  staffSign?: number;
  /** Its trade's payroll index last month — headcount moves with the trade. */
  empRef?: number;
  /** Its industry's employment when it last staffed (economy.ts `staff`; streetRolls.ts), in heads. */
  empInd?: number;
  /** A shop's walking catchment's share of the town's people when it last staffed (streetRolls.ts CATCHMENT). */
  catch?: number;
  /** The quality the tenant shopped for, 1-100 (TENANT_TIERS_PLAN.md). */
  quality?: number;
  // Which part of the building they are in. A shop under a block of flats is
  // a retail lease in a retail market, not a "mixed-use" lease.
  use?: BuiltClass;
  sector: Sector;
  credit: Credit;
  sf: number;
  rentPsf: number;     // $/sf/yr
  /**
   * ANNUAL CONTRACTUAL BUMP, percent. Applied on each lease anniversary.
   * Optional on old saves — the engine treats a missing field as 2.5%, which
   * is what every lease used to get in silence.
   */
  bumpPct?: number;
  net: boolean;        // legacy flag; `recovery` is the real answer
  recovery?: "nnn" | "base" | "gross";
  baseStopPsf?: number;   // base-year expense stop, $/sf — frozen at signing
  /** What the tenant expects to pay toward the building's bills on top of its rent, $/sf a year over the term (leasing.ts tenantExpensePsfYr): its occupancy cost is rent plus this. */
  expPsf?: number;
  startM: number;
  endM: number;        // lease expiration
  freeUntilM?: number; // free-rent concession
  /**
   * When this suite was last fitted out — the start of the lease, or the last
   * renewal that carried a refresh allowance. How tired the space is decides
   * how much of an allowance the tenant can ask for at the next renewal.
   * Absent reads as `startM`.
   */
  fitM?: number;
  defaulted?: boolean;
  /**
   * SECURITY. One to two months of rent, taken at signing and held against the
   * space coming back damaged or the tenant walking. It arrives as cash and it
   * is NOT income — it is a liability that sits on your balance sheet until
   * the lease ends, and net worth is quoted net of it. A landlord with a
   * hundred tenants is holding a real number here, and it flatters the bank
   * balance of anybody who forgets that.
   *
   * Forfeited on a default, returned on an ordinary expiry, and handed to the
   * buyer when the building trades.
   */
  deposit?: number;
  /**
   * HEADCOUNT, INDEXED TO THE DAY THEY SIGNED, and it drifts with their trade.
   *
   * A tenant was a row: the same square feet at the same desk until the lease
   * ran out. Measured over 163 distinct tenancies and 15,448 tenant-months
   * across four fifty-year runs, not one tenant ever changed size, and not one
   * ever changed credit — so a ten-industry cycle reached the rent roll twice,
   * both times to decide whether somebody went bust.
   *
   * Above about 1.30 of their space they have outgrown the suite and either
   * take the floor next door or start touring; below 0.78 they are paying for
   * space they do not use and hand it back at the renewal.
   */
  staff?: number;
  /** The tenant's own hidden books (tenantBooks.ts). */
  fin?: import("./tenantBooks").TenantFin;
  /** When they last asked for more room, so nobody asks twice in two years. */
  askedM?: number;
  /** When they last asked for rent relief — nobody re-opens a lease twice in four years. */
  reliefAskedM?: number;
  /** Month the tenant gave notice that it will not renew. */
  nonRenewM?: number;
  /** The principal economic reason given with that notice. */
  nonRenewWhy?: string;
  /**
   * COMMITTED ELSEWHERE — a competitor's build-to-suit signed this tenant
   * (COMPETITORS_PLAN.md #8). At renewal time it gives notice with this reason.
   */
  leavingFor?: string;
  /**
   * THE MONTH YOU TURNED THEM DOWN (relief or a surrender declined). Shown on
   * the rent roll as "strained" for two years. It moves nothing by itself:
   * what a decline does is keep the rent on the firm's books (tenantBooks.ts
   * tickTenantFin), which is what raises its odds of failing against a grant.
   * (A 0.72 renewal "memory" that never entered the renewal odds was retired
   * 2026-11-30: leasing.ts renewalIntent says why.)
   */
  strainedM?: number;
  /**
   * Floors this tenancy occupies, 1-indexed from grade, inclusive.
   * Absent on old saves — plates.assignTenantFloors stamps them deterministically
   * (largest tenant, lowest floor, stable by index; no RNG).
   */
  floorLo?: number;
  floorHi?: number;
}

/**
 * A TENANT ASKING, MID-LEASE. The one thing a rent roll never used to do was
 * SPEAK — tenants signed, paid, and left. This is the anchor whose trade has
 * turned, three years left on the paper, asking for a blend-and-extend from
 * the weak side of the table: a cut today for term tomorrow. It sits on the
 * desk like a letter (never a pop-up — with thirty tenants that would be a
 * fire alarm every quarter), it expires like one, and both answers are real:
 * take the haircut and keep the covenant, or hold the paper and carry the
 * default risk you just chose.
 */
export interface TenantAsk {
  id: number;
  bbl: string;
  /** tenant identity — name + original start month, because roll indexes shift */
  name: string;
  tenantStartM: number;
  sf: number;
  currentPsf: number;
  askPsf: number;
  /** months of term they will add for the cut */
  addM: number;
  arrivedM: number;
  expiresM: number;
  /** what kind of letter this is. Absent = "relief" (a rent cut for term, the original ask). */
  kind?: "relief" | "giveback";
  /** giveback only: the space they want to surrender, in sf */
  giveSf?: number;
}

export interface LOI {
  id: number;
  bbl: string;
  /** The firm from the town's looking pool, if the party came from it (streetRolls.ts). */
  fid?: number;
  use?: BuiltClass;    // the component of the building they want
  /**
   * `expansion` is the sitting tenant asking for the space next door. It is a
   * major leasing decision and it deliberately arrives in the channel that
   * already exists: take the certain covenant coterminously, or hold the suite
   * back for a full-term tenant at a better number and risk the incumbent
   * outgrowing you and leaving at the roll.
   */
  kind: "new" | "renewal" | "expansion";
  name: string;
  /** The quality the tenant is shopping for, 1-100, on the same scale as `overallScore` (TENANT_TIERS_PLAN.md). Absent on letters written before it. */
  quality?: number;
  sector: Sector;
  credit: Credit;
  sf: number;
  rentPsf: number;
  termM: number;
  tiPsf: number;       // tenant-improvement allowance, $/sf at signing
  freeM: number;       // free-rent months (not quarters)
  /**
   * ANNUAL RENT BUMP on the paper, percent. Negotiable with rent / TI / free
   * months. Missing on old letters — treated as the market standard 2.5%.
   */
  bumpPct?: number;
  net: boolean;
  recovery?: "nnn" | "base" | "gross";
  expiresM: number;
  // WHEN IT LANDED, which is not the same question as when it dies. A letter
  // you have had on the desk since spring is not somebody at the door — it is
  // your own unfinished business — and the broker who decides whose afternoon
  // is free does not count it as one.
  arrivedM?: number;
  countered?: boolean;
  // The negotiation: you counter with rent, TI, free rent and the bump; they
  // take it, walk, or counter back ONCE — and that one is final.
  stage?: "open" | "countered";
  counterRentPsf?: number;
  counterTiPsf?: number;
  counterFreeM?: number;
  counterBumpPct?: number;
  tenantIdx?: number;  // renewals: index into holding.tenants
  // What YOU asked for, kept so the card can show the conversation rather than
  // silently overwriting the opening terms with the answer.
  askedRentPsf?: number;
  askedTiPsf?: number;
  askedFreeM?: number;
  askedBumpPct?: number;
  openRentPsf?: number;   // their original number, before any of this
  /**
   * THE MOST THIS TENANT WILL PAY, net effective $/sf a year on this letter's
   * own scale (`netEffectivePsf`): its opening terms plus the surplus it kept
   * back (its reservation from its own options, streetRolls.ts offerForPlayer,
   * less what it opened at). Drawn once, with the firm, when the letter is
   * written; every answer to a counter is a comparison against it, so asking
   * the same thing twice gets the same answer. Absent on old letters: read as
   * the opener (it offered its most).
   */
  resNE?: number;
  /**
   * THE TENANT'S CLOCK (2026-12-01): its months in hand when it wrote
   * (streetRolls.ts holdBack — a sitting tenant's months to its lease end, a
   * firm looking a search's months less those it has looked), and the
   * building it would take instead (its runner-up, absent when it had none).
   * A counter is answered at once by a firm with no time or nowhere else to
   * look; otherwise it tours first (respondLOI).
   */
  patienceM?: number;
  altBbl?: string;
  /** A counter it is weighing: your terms, and the month it answers them (tickLeasing). */
  pending?: { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number };
  awaitM?: number;
  /** The firm's taste for this suite, from the tour that brought it (streetRolls.ts Option.u): carried onto the lease it signs (Tenant.tasteU). */
  tasteU?: number;
  openTiPsf?: number;
  openFreeM?: number;
  openBumpPct?: number;
  /**
   * WHICH TOUR THIS PARTY IS ON.
   *
   * A vacant suite in a tight market is being shown to two or three people at
   * once, and you can only have one of them. Letters sharing a tourId are
   * chasing the SAME square feet: signing one sends the others elsewhere, and
   * going back to one with a counter makes the others impatient. Undefined on
   * renewals (the incumbent is not competing with anybody) and on anything
   * written before this existed.
   */
  tourId?: number;
  /**
   * THE DESK SENT THIS BACK. Agent / renewal management left it on your desk
   * because it missed the auto-sign mandate but cleared the pass line. The
   * interrupt modal shows these even while the agent holds the book.
   */
  referred?: boolean;
  /** Vacant block this letter is written on. Absent on old letters. */
  blockId?: number;
  /** Feet cut off the matched block to fit this letter. Zero if it takes the block whole. */
  demiseSf?: number;
  /** Demising capex at signing — DEMISE_PSF × demiseSf × costIdx. Booked as capex. */
  demiseCost?: number;
  /**
   * THE TERM THEY CAME IN ASKING FOR, once the term itself is negotiable.
   * `termM` doubled as both "what they want" and "what is on the paper", which
   * is fine until the landlord counters the length: after that the opener is
   * the only record of the tenant's own preference, and the preference is what
   * decides whether they wear the change. Absent on a letter nobody has
   * countered — read it as `openTermM ?? termM` everywhere.
   */
  openTermM?: number;
  /** The term the landlord last asked for, for the final-conversation grid. */
  askedTermM?: number;
  /**
   * Why the plan desk left this letter for the principal (Phase 3).
   * Phase 4 renders these on the docket. Absent on letters the desk signed,
   * declined, or never saw.
   */
  docketReason?: string;
}

/**
 * HOW THE TENANT ANSWERED.
 *
 * A counter used to resolve into a three-second toast and a card that vanished
 * off the grid, so the single most consequential leasing decision in the game
 * gave no account of itself. The reply is a record now: what you asked, what
 * they did about it, and what it cost or saved — and it sits on the deals
 * screen until you have read a few more of them.
 */
export interface LeaseReply {
  m: number;
  bbl: string;
  address: string;
  name: string;
  outcome: "took" | "walked" | "countered";
  askedRentPsf: number;
  theirRentPsf: number;   // what they had offered, or came back with
  askedTiPsf: number;
  theirTiPsf: number;
  askedFreeM?: number;
  theirFreeM?: number;
  askedBumpPct?: number;
  theirBumpPct?: number;
  sf: number;
  marketPsf: number;
}

/**
 * THE PORTFOLIO FACILITY — one loan against a pool of deeds. See
 * engine/facility.ts, which is where all of its behaviour lives; this is the
 * record it keeps.
 *
 * It is deliberately shaped like `Loan`, field for field where the fields
 * mean the same thing, because it IS a loan and a borrower reading the two
 * should not have to translate. What it adds is the pool (`bbls`), the
 * cross-default clock (`breachedSince`, `accelM`) and the fact that it is
 * signed personally.
 */
export interface Facility {
  /** Every deed the lender has a lien on. Sell one and the release price falls due. */
  bbls: string[];
  balance: number;
  /** What was drawn at closing, kept so the page can show how far it has amortised. */
  drawn: number;
  ratePct: number;
  /** Floating paper resets monthly to its index plus `spread` (the single-loan rule); absent: fixed. */
  floating?: boolean;
  spread?: number;
  bench?: "short" | "long";
  lender: string;
  productId: string;
  originM: number;
  maturityM: number;
  ioUntilM: number;
  amortYears: number;
  monthlyPmt: number;
  /** The covenants, tested on the POOL rather than on any one building. */
  minDSCR: number;
  maxLTV: number;
  recourse: boolean;
  /** Set the month a pool-wide covenant test first failed; cleared when cured. */
  breachedSince?: number;
  /** The lender is trapping the cash flow of every building in the pool. */
  sweep?: boolean;
  /** Consecutive months the contractual coupon was not fully funded. */
  arrearsMs?: number;
  /** The month they accelerated. A receiver sells the whole pool three months later. */
  accelM?: number;
  /**
   * WHY they accelerated: unpaid debt service, or a called maturity left
   * unpaid. A covenant miss on a current pool is not on the list — it traps
   * the cash flow, it does not end the loan (see `tickFacility`). Saves from
   * before this field have no reason recorded; `tickFacility` withdraws those
   * accelerations if the pool was current and unmatured.
   */
  accelWhy?: "arrears" | "maturity";
  /**
   * THE MONTH THE POOL'S MATURITY WAS CALLED, opening the same cure window a
   * single mortgage has always had. A crossed facility used to accelerate in
   * the tick it matured — no notice, no desk, no extension — which made it the
   * one loss path in the game with nothing behind it.
   */
  noticedM?: number;
}

/** A borrower's credit record (debt.ts recordSpread; competitor rebuild step 9.08b). */
export interface CreditRecord {
  /** loans closed */
  loans: number;
  /** loans that defaulted: ninety days past due, or resolved at a loss (debt.ts DEFAULT_DPD_M) */
  defaults: number;
}

export interface Loan {
  /** Counted on the borrower's credit record as a default and not yet cured (debt.ts noteLoanDefault; step 9.08b). */
  dflt?: true;
  /** The appraisal the desk lent against at closing — "LTV then" on the bank statement. */
  origValue?: number;
  product: string;
  floating?: boolean;
  /** Floating paper: which index it resets on. "short" since Oct 2026; "long" for paper written off the loan index (mini-perm, private credit); absent on older saves until migrated. */
  bench?: "short" | "long";
  points?: number;
  recourse?: boolean;         // a personal guarantee: a deficiency follows you
  prepay?: "open" | "stepdown" | "yieldmaint";
  prepayUntilM?: number;
  kicker?: number;            // participating paper: the lender's cut of the gain
  /** Extensions documented on this note at or past maturity. Nobody extends twice — see workout.ts holdoverDecision. */
  extensions?: number;
  principal: number;
  balance: number;
  ratePct: number;       // current coupon (floating reprices each quarter)
  spread: number;        // over the index, for floating
  ioUntilM: number;      // interest-only through this quarter
  amortYears: number;
  maturityM: number;     // the balloon
  monthlyPmt: number;
  capPremium?: number;   // paid at closing on floating paper
  minDSCR: number;       // covenants, tested quarterly
  maxLTV: number;
  sweep: boolean;        // breach: cash flow trapped to principal until cured
  cleanQs: number;       // consecutive passing quarter-end tests while swept (two lift the sweep)
  /**
   * THE LAST QUARTER-END COVERAGE TEST FAILED, AND THE RESULT STANDS until the
   * next one (debt.ts tickLoan, covenantTestMonth). Absent means passed or not
   * yet tested — an old save starts clean and is tested at its next quarter end.
   */
  dscrFail?: boolean;
  /**
   * MONTHS IN BREACH, CONSECUTIVELY.
   *
   * A swept loan used to be able to sit broken forever — the counter reset
   * every month it was still broken, so nothing downstream of a covenant
   * breach ever happened. Two years of this and the lender stops waiting and
   * opens a file, which is the covenant cause the workout desk declares and
   * previously had no way to reach.
   */
  breachMs?: number;
  /** Principal the automatic equity cure has paid into this note from cash, lifetime (debt.ts tickLoan) — the Debt page names it. */
  curedPaid?: number;
  /**
   * MONTHS THE PAYMENT DID NOT ACTUALLY GET MADE.
   *
   * `arrears` was declared as a workout cause in this file and could never
   * happen: nothing anywhere detected a missed payment, because debt service
   * is taken centrally and the player's cash simply goes negative. So the
   * workout desk's own copy about arrears was dead text, and the only route to
   * a foreclosure file was a blown balloon.
   *
   * A lender does not see your other buildings. What they see is a payment
   * that did not arrive — which is this building failing to cover its own debt
   * service while the borrower has no cash to make up the difference.
   */
  arrearsMs?: number;
  originM: number;
  holidayUntilM?: number;  // covenants do not bite until this month
  /**
   * THE UNDRAWN LEASE-UP RESERVE on a construction takeout, $. The lender
   * holds it and advances it as the costs it was budgeted for arrive — each
   * lease's fit-out and commission at signing, and the month's shortfall while
   * the building cannot carry its own coupon (debt.ts drawLeaseUpReserve). It
   * lives on the loan because it is the loan's commitment: a refinance, a sale
   * or a payoff ends it, and it closes when the last shell floor is let and
   * the building covers its debt.
   */
  leaseUpRoom?: number;
  /** An acquisition-and-development note (platdesign.ts): split across a plat's lots, each lot sale pays off its share. */
  ad?: boolean;
  /**
   * WHO IS ACTUALLY HOLDING IT.
   *
   * The product says who wrote the loan. This says who owns it today, and they
   * are not always the same institution: a desk under capital pressure sells
   * paper, and the buyer of a discounted loan is not in the business of being
   * patient. Absent means the originator still has it. See engine/notes.ts.
   */
  holder?: string;
  /** The competitor that holds this loan, when one bought it in default (`holder` is its name). */
  holderFirmId?: string;
  cap?: { strike: number; expiresM: number }; // purchased rate cap: index capped at strike
}

export interface Holding {
  /**
   * THE LENDER'S APPRAISAL (debt.ts lenderValue): re-struck once a year, and
   * smoothed the way appraisals are — Geltner (1993). Covenant LTV tests read
   * it, not the month's mark. Unset: the mark (old saves, unlevered deeds).
   */
  apprV?: number; apprM?: number;
  /** THE YEAR'S APPRAISAL (value.ts annualAppraisals): struck each January and held all year; `yrApprY` the year (month / 12) it was struck. */
  yrApprV?: number; yrApprY?: number;
  /** Accrued expected tours by use (leasing.ts): a party comes through each time it passes 1. */
  /** Months a firm toured this building because its broker put it first (leasing.ts), the last two years. */
  tourLog?: number[];
  /** this building is part of a package you have taken to market as one ticket */
  inPackage?: boolean;
  /**
   * Bought with vehicle cash — NOI and sale proceeds route to `s.fund.cash`,
   * not GP liquidity. See fund.ts / PRINCIPAL_CALLS.md #4.
   */
  fundOwned?: boolean;
  /**
   * CO-OWNED WITH THE FUND (coinvest, 2026-12): the vehicle holds this share
   * of the deed's equity, strictly between 0 and 1, pari passu with the
   * sponsor — same price, same debt. The sponsor's account runs the building
   * and every owner-side cheque booked to it settles this share with the
   * vehicle through the deed ledger (`settleVehicleDeedFlow`), so a month's
   * cash, a capital call, a refinance and a sale all split by share. Never
   * set together with `fundOwned` (a whole fund deed), a JV partner or a
   * syndication. Read through vehicles.ts (`vehicleOf` kind "co").
   */
  fundShare?: number;
  bbl: string;
  boughtM: number;
  costBasis: number;
  deprTaken?: number;  // accumulated depreciation — reduces basis on sale
  /** Last January's depreciation on this deed — the P&L accrues a twelfth of it each month. */
  deprYr?: number;
  assessed?: number;   // property-tax assessed value; steps up on reassessment
  /** A property-tax challenge pending before the assessor. */
  taxAppeal?: {
    filedM: number;
    decideM: number;
    assessedAtFile: number;
    target: number;
    fee: number;
    odds: number;
  };
  /** Month the last challenge was decided; another requires a later cycle. */
  lastTaxAppealM?: number;
  loan: Loan | null;
  /**
   * JUNIOR PAPER BEHIND YOUR SENIOR. Cordage mezz only — never a second first
   * lien. Absent unless you closed a Phase C stack. See debt.placeMezz and
   * PRIVATE_CREDIT.md.
   */
  mezz?: Loan | null;
  /** Month you last closed a private bridge on this deed — cooldown for re-quotes. */
  lastPrivateBridgeM?: number;
  /**
   * The label. It is a READING of condIdx below, recomputed every month — see
   * condGrade in value.ts. Kept as a string because every consumer in the
   * engine (rent multiplier, cap spread, lender minimums, leasing odds, bundle
   * discount) reads a grade, and a grade is what a broker actually says.
   */
  condition: Condition;
  /**
   * THE BRICKS, 0.20 to 0.97. Falls every month; a capital plan and a capital
   * programme push it back up. This is the player's half of the model the
   * street has always had — see tickAssetManagement in rivals.ts, whose own
   * comment claims the firms that skip the plan are "marked down for it exactly
   * the way the player is". They were not. Now they are.
   */
  condIdx?: number;
  /** Last month the capital plan went unfunded — firm cash could not cover the bill. */
  planCutM?: number;
  /** The first month of the current unfunded stretch — the capital-plan stop fires once per stretch, not monthly. */
  planCutSinceM?: number;
  /**
   * HOW YOU HAVE DECIDED TO RUN IT — the two standing decisions, taken once
   * and lived with for years, which is how an operator actually sets a policy.
   *
   * `service` is what you spend on the people: cleaning, security, the front
   * desk, how fast anybody answers when a tenant rings. It moves the
   * controllable half of the operating bill by about a tenth either way —
   * measured at 1.2% of NOI down and 2.1% of NOI up, which is a rounding
   * error — and it decides who renews.
   *
   * `plan` is what you put back into the bones. Defer is free and the building
   * goes off; Fund holds the line; Reposition turns it round over a decade at
   * nearly twice the money.
   *
   * Both default to the middle, so a player who never opens the panel is
   * running exactly the building this game shipped with. See OPS_SERVICE and
   * OPS_PLAN below, and GameState.opsPolicy for the house default applied on
   * the day a deed closes.
   */
  service?: -1 | 0 | 1;
  plan?: 0 | 1 | 2;
  /**
   * HOW THE BUILDING IS RUN, AS THE TENANTS EXPERIENCE IT — a 31-month
   * exponential average of the service level rather than the switch itself.
   *
   * This is the whole reason cutting service is a trap and not a lever. The
   * saving lands on the first of next month; the consequence takes three years
   * to arrive, and by then it takes another three to undo. An operator who
   * under-spends looks fine for three years and then loses an anchor.
   */
  svcIdx?: number;
  lastCapM?: number;   // when this asset last had money spent on its bones
  renovatingUntilM?: number;
  tenants: Tenant[];   // commercial rent roll
  /** Cached vacant blocks from plates.blocksOf. Derived; restamped on read. */
  blocks?: import("./plates").SpaceBlock[];
  /** The last tenant that filed and went dark here — read by the docket the month it happens. */
  wentDark?: { q: number; name: string; sf: number; share: number };
  makeReady?: { sf: number; readyM: number; use?: BuiltClass; blockId?: number }[]; // vacated space being turned; unleasable until ready
  // A listing exclusive. The house works the phones and is paid 6% of the
  // base rent over the term of every lease signed while they hold the file,
  // in place of the 4%/2% you pay doing it yourself — see exclusiveFeeRate.
  // They do not negotiate or sign. It lapses when the building fills.
  broker?: boolean;
  // Somebody else's building stands on this dirt. It earns ground rent instead
  // of costing carry, and it is not yours to build on until the term is up.
  groundLeased?: boolean;
  /** A minority partner in this one deed — see jv.ts. `share` of the equity is theirs. */
  jv?: { partner: string; share: number; sinceM: number; price: number };
  /**
   * YOU SOLD THE LAND AND KEPT THE BUILDING. A ground rent the owner pays out,
   * senior to everything, stepping every year and reset to market every
   * `resetEveryM` months, never down; see leasehold.ts. `rentYr` is the rent
   * in force; `price` is what the fee sold for; `holder` the buyer. A lease
   * written before resets existed reads GROUND_FMV_RESET_M from `startM`.
   */
  groundRentOut?: {
    holder: string; rentYr: number; stepPct: number; startM: number; endM: number; lastStepM: number; price: number;
    resetEveryM?: number; lastResetM?: number;
  };
  // The lot is on OFFER for a ground lease — a listing, not a deal. Ground
  // lessees are scarce, so a counterparty arrives stochastically through
  // tickGroundLeases, at odds set by the corner's live demand and the same
  // development climate that governs the city's own starts. Optional, with
  // fallbacks everywhere it is read, so old saves load untouched.
  /** Unsolicited callers owed on this deed, accumulated from the monthly rate while one may ring (a call at 1). */
  unsolAcc?: number;
  /** Assemblers that have already made their holdout offer on this deed; one you turned down builds around you. */
  holdoutRung?: string[];
  groundOffer?: {
    years: number; sinceM: number; review?: GroundReview;
    /** Lessees owed a look, accumulated from the monthly arrival rate (one takes at 1). */
    takeAcc?: number;
  };
  /**
   * Shopping the site for a build-to-suit occupier — a listing, not a signed
   * commitment. Anchors arrive through tickBuildToSuit the way ground lessees
   * arrive through tickGroundLeases; the programme on the offer is the shell
   * you are selling them. See proposeBuildToSuit / BtsCommitment.
   */
  btsOffer?: {
    use: BuiltClass; floors: number; coverage: number; sinceM: number;
    /** The primary term you are offering, in years (BTS_TERM_MIN_Y..BTS_TERM_MAX_Y). Absent = 20. */
    termY?: number;
    /** The last occupier that looked and passed: the rent the shell needed against what they would pay. */
    lastWalk?: { m: number; name: string; needPsf: number; ceilingPsf: number };
    /** Occupiers of this size owed a look, accumulated from the arrival rate (an anchor comes at 1). */
    lookAcc?: number;
  };
  // Designated. No demolition, no bigger building, a rent premium forever.
  landmarked?: boolean;
  // PRE-BUILT SPACE. Suites fitted out speculatively, before anyone has signed
  // for them: the fastest-leasing product in the market, because a tenant who
  // can move in next month does not need six months of drawings and a fit-out
  // allowance. It costs the fit-out up front on space that may sit.
  specSuites?: { sf: number; readyM: number; use: BuiltClass; blockId?: number };
  /**
   * FIRST-GENERATION FEET, by use: space in a building you delivered that no
   * tenant has fitted out yet. Stamped at delivery, used up as new leases and
   * expansions sign. A shell costs a first-generation allowance to let — see
   * FIRST_GEN_TI_MULT in leasing.ts. Absent means every vacant foot is
   * second-generation, which is true of nearly every standing building.
   */
  shellSf?: Partial<Record<BuiltClass, number>>;
  occ?: number;        // multifamily aggregate occupancy
  /**
   * THE FLATS' IN-PLACE RENT, $/sf/yr on rentable feet. Apartment income
   * read the SPOT market every month, so a 9% move in the index was a 27%
   * move in NOI the same month on the same tenants — measured on 2856 Old
   * State St, 99% let. A block of flats is a hundred twelve-month leases;
   * its rent roll reaches the market as they turn, about a twelfth a month.
   * This is that roll, walking toward the market. Undefined reads as at
   * market (a vessel written today, an old save).
   */
  resRentPsf?: number;
  /** A tax abatement the building was delivered under (citygov.ts: 421-a / ICAP): the share forgiven, until when. */
  taxAbate?: { pct: number; untilM: number };
  stance?: number; // the ask against the market, in units of 8% (value.ts ASK_STEP): +1 the old Push, −1 the old Fill, any number between or beyond
  /** A mixed-use building's ask by use, same unit, over the building's `stance` where set (owner, 2026-12-01: "you should be able to set different rents for each asset class"). */
  stanceBy?: Partial<Record<BuiltClass, number>>;
  /**
   * AUTO-LEASE: every letter at this building — new tenants, renewals,
   * expansions, and tenants' relief or give-back requests — is answered for
   * you by the stance above and the firm's concession limit, and none of it reaches
   * your desk. Fill signs what comes; Market signs near your ask and counters
   * the rest to it; Push holds out over your ask. Same terms, same commission
   * and the same tenant reactions as clicking the buttons yourself (see
   * autoLeaseDesk).
   */
  autoLease?: boolean;
  /**
   * AUTO-LEASE FIT-OUT CAP, $/sf per year of term, in OPENING-YEAR dollars
   * (read × econ.costIdx, so it tracks construction cost the way the asks do).
   * Undefined: no cap beyond the firm's concession limit (GameState.
   * autoConcessions), which applies on top of it. A per-building override
   * from before the firm-wide limit existed; the panel shows it only when set.
   */
  autoTiCapPsfYr?: number;
  /**
   * HOW LONG THIS SPACE HAS BEEN SITTING, in months, reset by any signature.
   *
   * The price of empty space falls until it clears. That is the oldest fact in
   * leasing and the model did not have it: `stance` is a switch the PLAYER
   * throws and nothing moved the ask on its own, so a building whose owner did
   * nothing asked the same rent forever and never let another foot.
   *
   * Measured over 25 years with an owner who accepted nothing: an 8,195 sf
   * office went 81% let to 0% and then drew FIVE prospects in twenty-five
   * years; a retail building went 73% to 0% and the receiver took it. Every
   * multiplier was individually defensible — condition 0.48 once it had gone
   * obsolete, the dark-building factor 0.85, location cubed, and no broker or
   * turnkey suites to offset any of it — and their product was a share of the
   * city's requirement indistinguishable from zero. Apartments were fine at a
   * stable 62%, because flats let themselves.
   *
   * So this is not a passivity penalty being softened. It is the missing half
   * of the price mechanism, and it costs what it costs in life: the space lets,
   * and it lets cheap, for the whole of a ten-year term.
   */
  darkMs?: number;
  /**
   * THE LANDLORD'S BOOK ON EACH KIND OF COMMERCIAL SPACE (tenantMarket.ts
   * LandlordAsk) — the same book every street owner keeps, reviewed by the same
   * month-dark trade (streetRolls.ts, the landlords' pass). The player's asking
   * rent and package are read from it (absorption.ts currentAskPsfYr).
   */
  ask?: Partial<Record<"office" | "retail" | "industrial", { a: number; c: number; t: number; m: number }>>;
  /** Month each kind of space went on the market (its average age, as street rolls keep it). */
  askVac?: Partial<Record<"office" | "retail" | "industrial", number>>;
  /** Feet of each kind on offer last month, for the age bookkeeping. */
  askVsf?: Partial<Record<"office" | "retail" | "industrial", number>>;
  /**
   * "I SIGN HERE." Letters on this building come to the principal whoever
   * holds the pen on the rest of the book — the trophy tower, the building
   * in lease-up. The firm-wide pen is all or nothing; this is how a
   * principal keeps the leases that matter and hands over the forty shops.
   */
  principalSigns?: boolean;
  /**
   * STOP LETTING IT.
   *
   * You cannot knock a building down with people in it, and you cannot empty
   * it by accident — an owner heading for a demolition or a gut stops signing
   * anybody new and stops renewing anybody rolling, and then waits out the
   * roll. It is a real and painful decision: the building bleeds income for
   * years before it is worth anything as a site.
   */
  leasingHold?: boolean;
  /**
   * THE SMALLEST DEAL YOU WILL SIGN HERE, in square feet. A landlord with a
   * hundred-thousand-foot building can refuse to cut it into 2,000-foot
   * suites — "full floors only" — and live with the smaller pool of tenants
   * that leaves. New prospects asking for less are turned away at the door;
   * renewals and expansions of sitting tenants are not touched. When what is
   * left vacant is under the minimum, a tenant taking ALL of it still gets in,
   * so the rule can never strand the last of the building.
   */
  minLeaseSf?: number;
  /** When a marketed campaign on this deed was last pulled. The market remembers. */
  lastCampaignM?: number;
  deliveredM?: number; // ground-up completion: new space leases with momentum
  // On the market. `countered` records that you have already been back to this
  // buyer once — a counter is a real move with a real cost, not a slider you
  // can grind, and one round per offer is what the etiquette actually allows
  // before you are wasting their afternoon.
  /**
   * ON THE MARKET — and how.
   *
   * `quiet` is what this used to be and all it used to be: put a number on the
   * building and wait for somebody to ring. It is cheap, it is slow, and one
   * bidder at a time means you never find out what the best buyer in the city
   * would actually have paid.
   *
   * `marketed` is a process. You appoint a broker, publish a whisper price,
   * run a campaign for a few months, and set a date for offers. On that date
   * you get a BID LIST — names and numbers, all at once — and you can take the
   * best of it or go back to the top of it for best and final, which usually
   * lifts the number and sometimes loses you a bidder. It costs a point more
   * in fees and it is the only way to find the top of the market.
   */
  sale?: {
    ask: number; listedM: number; unsolicited?: boolean;
    /** Leased fee only: callers owed, accumulated from the monthly arrival rate (an offer comes at 1). */
    arriveAcc?: number;
    mode?: "quiet" | "marketed";
    callM?: number;                    // when offers are due
    bids?: Bid[];                      // the list, once they are in
    round?: number;                    // 0 first round, 1 best and final
    /**
     * `contract`: you took this buyer's bid and they did not retrade — the
     * deal is papered and `expiresM` is the closing date. It closes itself
     * that month (applySaleInstructions) unless closing would leave the
     * account short, in which case it is `held` for your signature. You can
     * still close early, or elect a 1031, from the card.
     */
    /** `firmId`: the street firm behind `from` — every buyer is one. `pkg`: one deed of a package close; the package books the buyer. */
    /**
     * `max`: the bidder's own walk-away on this offer — the lower of what the
     * building is worth to it (propmarket.ts maxPrice) and what it can fund
     * (affordable). Set when the offer came out of the bid round; a counter
     * is read against it. `cover`: the next-best bid in the room that month.
     */
    /**
     * `countered`: a counter the buyer took — the number is agreed and the
     * room does not re-open it. `atM`/`open`/`counterM` as on a Bid: the
     * firm's line, and your one counter a month (step 5 PR9).
     */
    offer?: { price: number; expiresM: number; countered?: boolean; from?: string; firmId?: string; retrade?: string; held?: boolean; contract?: boolean; pkg?: boolean; max?: number; cover?: { from: string; price: number }; atM?: number; open?: number; counterM?: number; /** the other firms bidding when it was made (the broker's count; firmAnswer's room) */ rivals?: number; /** its final offer: the firm's deadline has come (negotiation.ts buyerAnswer) */ final?: boolean; /** an assembler's walk-away: what completing its block is worth to it (actions.ts holdoutAssembler) */ asm?: number };
    /** The month each firm first bid on a quiet listing: the start of its line (step 5 PR9). */
    firmT0?: Record<string, number>;
    /**
     * FIRMS WHOSE NUMBER YOU ALREADY SAW AND LET GO, and that number: a buyer
     * whose offer you declined or let lapse does not ring back with the same
     * figure, only with a better one.
     */
    passed?: Record<string, number>;
    /**
     * STANDING INSTRUCTIONS TO THE BROKER. A seller does not take every call
     * personally — they tell the broker "anything at or over this, take it;
     * anything under that, don't bother me", and the broker acts inside the
     * month without stopping the clock. Both optional. The broker never runs a
     * 1031 (an exchange is a tax election only the owner makes), and an accept
     * that would leave the account short after tax and payoff is `held` for the
     * owner's signature instead. See applySaleInstructions in actions.ts.
     */
    instructions?: SaleInstructions;
  };
  /**
   * THE SCHEME ON THE DESK. Survives leaving the lot to read the books.
   * Cleared when the job starts. See DevelopSection / setDevDraft.
   */
  devDraft?: DevDraft;
  program?: { id: string; untilM: number };  // capital program underway
  programsDone?: Record<string, number>;     // id -> completed quarter
  cfHistory: number[];
  /**
   * THE LAST TWELVE MONTHS OF THIS DEED'S NOI, AS BOOKED, newest last — the
   * trailing-twelve-month figure a coverage covenant is tested on (debt.ts
   * covenantNoiYr). Pushed in sim.ts from the same dollars `logBooks("noi")`
   * books. Optional: an old save has none and its first test reads today's
   * run-rate, as it did before; under a year of history is annualised.
   */
  noi12?: number[];
  /**
   * THE ASSET'S OWN TRACK RECORD — occupancy, in-place rent and NOI, stamped
   * every quarter for as long as you hold it.
   *
   * A building's history was invisible: the panel showed today's occupancy and
   * today's NOI, and the only way to know whether either was going the right
   * way was to remember. That is the one thing an operator actually has that a
   * buyer does not — you have watched it, and the trend is the reason you hold
   * or sell.
   *
   * Stored as a flat tuple rather than an object because saves are snapshots
   * and this is the only per-month array in the game that never stops growing:
   * [month, occ×1000, rent psf ×100, NOI/yr]. Quarterly, not monthly, because
   * quarterly is how the business reports and it keeps a century's hold to 400
   * rows instead of 1,200 — the whole state is deep-cloned every tick.
   */
  hist?: number[][];
}

// Ground-up development on an owned vacant lot (Groundwork, simplified):
// pick use and FAR up to zoning, 60% construction loan, the building rises
// over 4-6 quarters, then leases up from empty.
export type Contract = "gmp" | "costplus";

/**
 * IN-PROGRESS DEVELOPMENT SCHEME. Programme, design and financing each take
 * real thought, and the player should leave to check the books or the economy
 * without losing the dials. Not a commitment — cleared when ground breaks.
 */
export type DevDraftTab = "programme" | "design" | "financing";
/** What the listing broker may do without calling you. See Holding.sale.instructions. */
export interface SaleInstructions {
  acceptAtOrAbove?: number;
  declineBelow?: number;
}

/**
 * WHAT A NEW BUILDING LOOKS LIKE — the player's own choice on the Build desk's
 * Design tab. Looks only: it is carried from the draft to the job to the
 * finished building for the map to draw, and nothing in the economy reads it
 * (what a building costs and how it ages is the build-quality dial, `spec`).
 * Every field is optional; absent means "let the street decide", the same
 * period-and-place choice the generator makes for every other building.
 */
export interface BuildingDesign {
  /** facade elevation: a family key with its variant, e.g. "brick#2" */
  facade?: string;
  /** index into the renderer's trim paints (stone, green, black, terracotta, grey) */
  trim?: number;
  roof?: "flat" | "gable" | "hip" | "mansard";
  /**
   * the ground storey: a double-height glass lobby, a rusticated stone base,
   * columns (pilotis) with the lobby set back, an arcade, or the facade run
   * to the pavement. Shops at grade are the Programme's call (groundRetail),
   * so a trading ground floor keeps its shopfronts or goes behind an arcade.
   */
  base?: "lobby" | "stone" | "columns" | "arcade" | "plain";
  /** how a tall building finishes */
  crown?: "none" | "setback" | "spire" | "mast" | "cake";
  /** a landmark form for a tower (a key of src/map/real/signature.ts SIGNATURE_FORMS); it replaces the massing and the crown */
  signature?: string;
  /**
   * LEGACY, READ BY NOTHING: a facade kit, its colour, street edge, top and
   * window rhythm, from a 3D renderer the game no longer has. Kept optional so
   * old saves still load; nothing writes them, and the Build desk drops them
   * when a facade is picked.
   */
  kit?: string;
  kitColour?: number;
  ground?: "shops" | "entrance" | "plain";
  top?: "cornice" | "plain";
  bays?: number;
  /**
   * THE BUILDING'S FORM (citygen/forms.mjs, FORMS_PLAN.md): a courtyard, a
   * setback, a tower on a base... Unlike the rest of this record it is not
   * looks only: the desk solves the form on the lot, and the floor area it
   * keeps and the facade it adds (both against the plain block, measured on
   * the same tiers the map draws) go to the pro forma. Absent = the plain block.
   */
  form?: string;
  formRetained?: number;
  formSkin?: number;
}

export interface DevDraft {
  tab: DevDraftTab;
  design?: BuildingDesign;
  use: DevUse;
  cov: number;
  floors: number;
  contract: Contract;
  ltcWant: number;
  bank: string;
  spec: number;
  split: { retail: number; office: number; multifamily: number };
  reuseTarget?: "multifamily" | "mixed";
  /**
   * SHOPS AT GRADE ON AN OFFICE OR APARTMENT BUILDING. "auto" is the
   * street's call (footfall and the retail market — see withStreetRetail);
   * "on" programmes the ground floor as shops whatever the street says,
   * and the market decides whether they let; "off" is a lobby and a bigger
   * ground floor for the main use.
   */
  groundRetail?: "auto" | "on" | "off";
  /** How the construction loan converts at delivery (MDGA phase 5). Absent = the lender's default. */
  takeout?: "float" | "cap" | "fixed";
  /** A product type (products.ts) for a retail or industrial scheme; absent = a street building. */
  product?: string;
  /** Your own market study for the scheme (yourStudy.ts): rent, vacancy, months to let, exit cap. Read by the studio's pro forma only. */
  study?: import("./yourStudy").YourStudy;
}

export interface BtsCommitment {
  name: string;
  sector: Sector;
  credit: Credit;
  use: BuiltClass;
  sf: number;
  rentPsf: number;
  termM: number;
  tiPsf: number;
  recovery: "nnn" | "base" | "gross";
  signedM: number;
  /** Annual contractual bump on the lease, percent. Absent = the house default. */
  bumpPct?: number;
  /** The shell they signed for — the listing's programme. Absent on old saves. */
  floors?: number;
  coverage?: number;
  /**
   * The outside date: a build-to-suit lease lets the tenant walk if
   * construction has not started by this month. Absent on old saves (no date).
   */
  startByM?: number;
}

export interface Development {
  bbl: string;
  /** A product type (products.ts), and the tenants it was let to before ground broke. */
  product?: string;
  anchors?: BtsCommitment[];
  /** The anchor's trade-area demand, measured when the scheme was priced. */
  draw?: number;
  /**
   * THE SITE'S MARK THE DAY GROUND BROKE (value.ts ownedHoldingValueFromRec):
   * the land under a ground-up job carries at this until the building stands,
   * so breaking ground neither marks the dirt up to what was paid for it nor
   * down — it holds still, as the cost-carry intends, from where it was.
   */
  landMark?: number;
  /**
   * HOW THE CONSTRUCTION LOAN COMES OUT THE OTHER END (MDGA phase 5). The
   * takeout rolls into a floating mini-perm; bought at the groundbreak, a
   * `cap` carries into it (index capped at `strike` until `expiresM`) and a
   * `fixed` forward lock converts it at `ratePct`. Absent = naked float.
   */
  takeout?: { kind: "cap"; strike: number; expiresM: number } | { kind: "fixed"; ratePct: number };
  /** what it is being built to, 0..1 with 0.5 as market standard */
  spec?: number;
  /** The tax abatement in force when ground broke (citygov.ts) — eligibility is fixed at commencement, as 421-a's was. */
  taxAbate?: { pct: number; years: number };
  /** the look the developer chose (see BuildingDesign); looks only */
  design?: BuildingDesign;
  use: DevUse;
  mix: UseMix;
  sf: number;
  floors: number;
  /** Share of the lot the floorplate covers. Carried from the plan to delivery
   *  and on to the built record, because the MAP draws the building from it —
   *  see BuiltOverride.cov. */
  coverage?: number;
  /** How you chose to demise it, sf per space per use. Carried to delivery. */
  suites?: Partial<Record<BuiltClass, number>>;
  /** The general contractor that won the job (contractors.ts), and its bid's markup over direct cost. */
  gc?: number; gcBid?: number;
  costTotal: number;      // the budget as it stands today, escalation included
  hardCost: number;       // the part exposed to escalation under cost-plus
  contract: Contract;
  contingency: number;    // held back against change orders; unspent is yours
  contingencyUsed: number;

  // The loan does not land in your account on day one. Equity goes in first,
  // then the bank funds draws against work in place, and the interest on what
  // has been drawn is paid out of a reserve inside the loan until it runs dry.
  /**
   * WHAT THE DIRT COST, frozen at groundbreak.
   *
   * The plan underwrites yield on cost against land plus construction, and
   * once the job is running the holding's costBasis is the only record of the
   * land half — which stops being true the moment the building delivers and
   * the construction cost is added to it. Carrying it on the job means the
   * all-in figure on a half-built building is the same all-in figure the deal
   * was approved on, plus whatever the budget has drifted since.
   */
  landBasis?: number;
  /** Which desk wrote the facility. Older saves carry none — the regional, the historical default. */
  lender?: string;
  /**
   * THE DAY THE MONEY STOPPED.
   *
   * A construction loan is not cash — it is a promise to advance, month by
   * month, against work in place. When the regulator closes the desk that
   * made the promise, the promise dies with it: a receiver's job is to
   * liquidate a book, not to fund a half-built building. The borrower is left
   * with a hole in the ground, a balance that still accrues, and a
   * construction contract they are personally on the hook for.
   *
   * This is the channel that made 1990 what it was. The seizure of a bank was
   * never mainly about the depositors — they were insured. It was about every
   * job in that bank's pipeline stopping in the same week.
   *
   * Set when the desk is seized; cleared when a replacement facility closes.
   */
  repudiatedM?: number;
  /**
   * When a replacement facility could realistically close. Drawn once at
   * repudiation: a new bank has to re-underwrite a job it did not originate,
   * and the receiver has to consent to the intercreditor. Three to nine
   * months is what that paperwork takes, and the job burns the developer's
   * own cash for every one of them.
   */
  replaceM?: number;
  commitment: number;     // the lender's total commitment
  drawn: number;          // funded to date
  loanBalance: number;    // drawn + capitalised interest
  interestReserve: number;
  reserveUsed: number;
  // THE LEASE-UP RESERVE, held back rather than poured into the slab. It is
  // financed with the rest of the job but it is not spent building anything —
  // it is the fit-out, the commissions and the carry that fill the building
  // after it opens, and it is released as cash on the day it does.
  leaseUpReserve?: number;
  equityBudget: number;   // your share of the budget
  equitySpent: number;
  /** Construction spend paid so far, against the S-curve (dev.ts tick): budget × progress less this. */
  buildSpent?: number;
  /** Most recent borrower capital call caused by a construction funding gap. */
  lastCapitalCall?: number;
  lastCapitalCallM?: number;
  /**
   * THE DAY-ONE CHEQUE, STILL SITTING IN THE JOB.
   *
   * startDevelopment takes equityAtClose out of your account and marked it as
   * equity SPENT — which retired budget without paying for a single hour of
   * work. The S-curve then went on to spend the whole build cost on top of it,
   * so uses exceeded sources by exactly (equityAtClose − leaseUpReserve) and
   * that difference fell through as an unannounced capital call in the last
   * months before delivery. Measured at 1.33x to 1.51x the equity the panel
   * promised, and 2.43x to 2.75x the day-one figure.
   *
   * The cheque is money ON DEPOSIT against the budget. This is how much of it
   * the job has not yet drawn down.
   */
  equityPrefunded?: number;
  /**
   * WHETHER THIS JOB'S SQUARE FEET ARE ALREADY IN THE MARKET'S PIPELINE.
   * True from the desk for a new start (startDevelopment pushes its cohort the
   * month ground breaks) and for a takeover (the original sponsor's start
   * already queued it). Absent only on saves from before player construction
   * entered econ.cohorts — tickDevelopments registers those once and sets it.
   */
  piped?: boolean;
  ratePct: number;

  startM: number;
  deliverM: number;
  baseMonths: number;     // schedule at groundbreak, before slips
  // Tenants who signed while it was going up. Everything is built on spec now,
  // so this is earned during construction rather than bought before it — the
  // building that lets well on the way up opens covering its mini-perm, and
  // the one that lets nothing opens empty.
  signed?: { sf: number; use: string; discount: number; name: string }[];
  /** Pre-let interest earned, sf: the frame's fair share of the class's lettings, accumulated until a tenant's worth signs. */
  preletAcc?: number;
  /** Named tenant committed before groundbreak; absent means ordinary spec. */
  bts?: BtsCommitment;
  mode?: "ground" | "reuse";
  reuseFrom?: UseMix;
  reuseOldSf?: number;
  events: number;         // how many things have gone wrong
}

// A delivered development overrides the static parcel record.
export interface BuiltOverride {
  class: BuiltClass;
  /** the look the developer chose (see BuildingDesign); absent on city-built stock */
  design?: BuildingDesign;
  mix?: UseMix;
  bldgArea: number;
  floors: number;
  /** what the developer built it to (0..1, 0.5 = market); resolveRec reads it */
  buildSpec?: number;
  yearBuilt: number;
  /** sf per leasable space, per use — the programming decision you made. */
  suites?: Partial<Record<BuiltClass, number>>;
  /**
   * SITE COVERAGE — the share of the lot the building actually stands on.
   *
   * Carried so the MAP can draw the building the player designed. Without it the
   * renderer insets every lot by a constant 0.78 and draws the same footprint
   * whatever coverage was chosen, so the only way coverage reaches the picture
   * is through the floor count — backwards. Two buildings of identical square
   * footage, one wide and one tall, were drawn with a 2:1 difference in volume.
   */
  cov?: number;
  /** A product type (products.ts), when the building is one. */
  product?: string;
  /** The anchor's trade-area demand, measured at delivery (dev.ts tradeAreaDemand). */
  draw?: number;
  /** The anchors' names: the draw holds while one of them is in occupation. */
  anchors?: string[];
  /** A detached house (homes.ts): drawn as a house, not a block. */
  house?: boolean;
}

export interface Listing {
  bbl: string;
  ask: number;
  listedM: number;
  expiresM: number;
  /** A house broker's first look: until this month, nobody else in town can take it. */
  earlyUntilM?: number;
  /** which shop rang you — a brokerRel key, while the window is open */
  via?: string;
  /**
   * A FIRM UNDER PRESSURE RANG YOU DIRECTLY (its name), before the tape —
   * the private window is `earlyUntilM`, the price set by how desperate it is.
   */
  quietFrom?: string;
  /**
   * A motivated seller's ask as a share of the deed's value, struck at the
   * month's close (refreshListings) on the appraisal the buyer reads, not on
   * the market's half-updated state when the firm made the call.
   */
  askFactor?: number;
  distress?: boolean;  // motivated seller — priced under appraisal, goes fast
  /** Why ordinary product reached the tape; makes turnover legible. "maturity": a firm selling ahead of a balloon it cannot refinance or pay (rivals.ts maturityWindow). */
  reason?: "fund-life" | "merchant" | "estate" | "voluntary" | "receiver" | "non-core" | "deleverage" | "maturity"
    /** step 8 (holderEvents.ts): heirs or partners selling to fund a buyout, a partnership wound up, a trust ended */
    | "buyout" | "windup" | "trust"
    /** step 8: an owner's annual review cleared its reserve (8.05); a principal retiring (8.19); a divorce's equitable distribution (8.21) */
    | "review" | "retire" | "divorce"
    /** step 8 8.24: an institution brings its real-estate allocation back to its policy target (holderAlloc.ts) */
    | "rebalance";
  // A SITE WITH A FRAME ON IT. The sponsor could not finish, the receiver is
  // clearing it, and whoever buys inherits the steel that is already up and
  // the bill for the rest. Buying one starts a development at that progress
  // rather than at a hole in the ground.
  halfBuilt?: { use: string; sf: number; floors: number; progress: number; costToComplete: number };
  /** The month the player last put a number to this seller (actions.ts buyListing): one offer a month, as the round. */
  offeredM?: number;
  /**
   * The seller called best and final on the player's outbid offer in month
   * `m` (actions.ts buyListing): one more number that month, which must beat
   * `first`, the offer it called on. `lost`: the player's final, which a
   * firm's walk-away beat — the least that firm pays at the month's round
   * (actions.ts tickListingAbsorption). `firmId` / `px`: that firm, and the
   * price the competition forced on it (its sealed bid, your final or the
   * next firm's walk-away, whichever is highest, never past its own
   * walk-away) — the number it signed at, which binds it to the round.
   */
  final?: { m: number; first: number; lost?: number; firmId?: string; px?: number };
  /**
   * ρ, THE SELLER'S READ OF MARKET VALUE, struck when it lists (negotiation.ts
   * sellerTarget: its asks do not fall below it). Optional: nothing writes it
   * until step 5 wires listings onto the protocol.
   */
  read?: number;
  /**
   * THE RENT ROLL, DISCLOSED BEFORE YOU BID — which is what due diligence IS.
   *
   * This building's actual leases used to be conjured at the CLOSING. The tape
   * quoted market occupancy, you bought against that, and the deed handed you
   * whatever roll the dice wrote — which is why a building's value appeared to
   * collapse the moment it became yours. Both numbers were honest and they
   * were not the same number, and the player was shown the wrong one at the
   * only moment a decision was being taken.
   *
   * No seller in this business refuses to show a rent roll. It is the first
   * thing in the offering memorandum, and a buyer who is not given one walks.
   * So the roll is written when the building comes to market, it travels with
   * the listing, and the deed hands over exactly what the panel showed.
   *
   * `occ` carries the residential leg, which has no per-lease roll.
   */
  roll?: Tenant[];
  occ?: number;
  /**
   * The condition the roll was written against, and the condition the deed
   * conveys. Without this the panel priced the disclosed roll at "good" while
   * the closing graded the building and knocked a distressed one down a
   * notch — so occupancy matched across the closing and NOI did not, on 17 of
   * 40 measured purchases, by as much as 62%. One quantity, one answer.
   */
  cond?: Condition;
  /** The condition index the deed conveys — `cond` is a reading of it. */
  condIdx?: number;
  /** The flats' in-place rent the deed conveys — see Holding.resRentPsf. */
  resRentPsf?: number;
  /**
   * WHOSE BUILDING THIS IS, while it is on the market.
   *
   * The distress paths used to strip the deed out of a firm's book before
   * pushing the listing, so the most interesting sellers in the game — the
   * ones under pressure, and the dead ones being wound up — arrived at the
   * table as "a special servicer clearing a book". The news would say Kestrel
   * Capital was selling and then you negotiated with nobody.
   */
  sellerId?: string;
  /** Set when a receiver is clearing a failed firm's book, so it still reads. */
  receiverFor?: string;
  /** Outstanding loan the desk is clearing — the ask is anchored here, not appraisal. */
  loanBasis?: number;
  /** A bank-owned listing: what the deed was marked at when the desk took it, so the page can say how far under it the ask is. */
  mark?: number;
  /** A bank-owned listing: what the desk booked the building at when it charged off the rest (its ask that day), the loss it charged, and its share of the note — the sale is trued up against them (lenders.ts settleReoSale). */
  reoBook?: number; reoLoss?: number; reoShare?: number;
  /**
   * THE SELLER'S RESERVATION: the least it takes, from its own situation —
   * a named firm's terms (propmarket.ts sellerTerms: the loan it must clear,
   * the tax a sale crystallises, what the building is worth to it to keep), a
   * private holder's floor, a lender's recovery on its claim, 0 for a seller
   * under duress. Every creator stamps it (step 5 P1; propmarket.ts
   * listingReserve has no fallback); optional only for old saves, which
   * save.ts migrateListingReserves stamps on load. Never shown; a bid under
   * it does not close.
   */
  reserve?: number;
  /**
   * A PRIVATE HOLDER'S LISTING (step 5): the register id whose floor
   * (holderFloor.ts) `reserve` is. The tape re-reads it every month, as the
   * holder's keep moves with the market.
   */
  holder?: string;
  /**
   * THE SELLER'S OWN CLOCK (step 5 12e; firmDeals.ts sellerDeadline): set when
   * an estate's tax due date or a closed-end fund's end came before the
   * listing's term and cut `expiresM` to it. Absent: the listing's term.
   */
  clock?: "estate" | "fund";
  /** The cause-ledger event that put it on the market (why.ts). */
  whyId?: number;
}

/**
 * A BOOK ON THE MARKET AS ONE TICKET.
 *
 * The biggest transactions in this business are not buildings, they are
 * portfolios: a fund winding down, a bank clearing a borrower's whole
 * relationship, a principal exiting twenty years of assembly without letting
 * the market watch him do it lot by lot. They price differently from the sum of
 * their parts, because the list of counterparties who can close one is short.
 */
export interface PortfolioListing {
  id: string;
  bbls: string[];
  /** the least the seller takes for the whole book (a named firm's own floor: the loans it must clear); absent, 92% of the ask (a lender's 88%) */
  reserve?: number;
  /** the number being asked for the whole book, today */
  ask: number;
  /** what the buildings appraise at individually — the ask is read against this */
  gross: number;
  listedM: number;
  expiresM: number;
  /** how many times the price has been cut. A receiver's cuts accelerate. */
  cuts: number;
  /** the player is the seller */
  player?: boolean;
  /** a rival is the seller */
  sellerId?: string;
  /** a bank is the seller, and it took this book into receivership */
  sellerLender?: string;
  reo?: boolean;
  reoBorrower?: string;
  /** The desk's book on each deed it took into the package (its REO listing's reoBook/reoLoss/reoShare), so the package sale, or a break-up listing, trues the charge-off up (lenders.ts settleReoSale). */
  reoBooks?: Record<string, { reoBook: number; reoLoss?: number; reoShare?: number }>;
  reason: string;
  /**
   * Talks on a street / REO book. A lender that just took the package wants
   * it off the books — take-it-or-leave-it at the posted ask is the wrong
   * market. One counter, then they name a last number.
   */
  talks?: { yourPrice: number; theirPrice: number; openedM: number; final?: boolean };
}


import type { Comp } from "./comps";

/**
 * HOW THE COUPON KEEPS UP WITH THE WORLD.
 *
 * A fixed schedule is predictable for the leasehold lender; CPI indexing keeps
 * the landlord whole in inflation; an FMV reappraisal lets the landlord share
 * land appreciation — and is the structure lessees and their lenders fight,
 * which is why it opens at a lower coupon and takes longer to place.
 */
export type GroundReview = "fixed" | "cpi" | "fmv";

/**
 * A GROUND LEASE ON A FEE.
 *
 * Somebody else's building on the dirt, for a very long time. The fee owner
 * takes a coupon with reviews and no operating risk — and the site is not
 * theirs to build on until the term runs out. The leased fee CAN trade (it is
 * a bond with a deed attached): when it leaves your book the lease moves to
 * `cityGroundLeases` so the encumbrance survives the closing. The lessee
 * builds; the improvement sits in `built` until reversion hands the bones
 * back with the dirt.
 */
export interface GroundLease {
  bbl: string;
  startM: number;
  endM: number;
  rentYr: number;       // today's ground rent, before the next step
  /** Opening rent — FMV cumulative caps compound from this number. */
  openRentYr?: number;
  stepPct: number;      // fixed bump %; unused for cpi/fmv annual path
  stepEveryM: number;
  lastStepM: number;
  tenant: string;
  /** Review structure. Absent on old saves → treated as fixed. */
  review?: GroundReview;
  /** Annualised ceiling on FMV resets from openRentYr (e.g. 3.5). */
  fmvCapPct?: number;
  /** What they are putting up / put up. */
  use?: BuiltClass;
  sf?: number;
  floors?: number;
  /** Month the improvement opened. Absent while the frame is still rising. */
  builtM?: number;
}

/** A tract's rezoning from agriculture to a residential district (landdev.ts). */
export interface EntitlementApplication {
  bbl: string;
  filedM: number;
  decideM: number;
  cost: number;
  odds: number;
  lotSf: number;
  /** the lots the preliminary plat shows, as filed */
  lots: number;
  /** the plat drawn on the design desk, filed with the application (platdesign.ts) */
  design?: PlatDesign;
}

/** What the design desk's palette sets down on a plat (platdesign.ts AMENITIES). */
export type AmenityKind = "pocket" | "park" | "greenway" | "playground" | "pool" | "entry" | "fields";
/**
 * A PLAT AS THE PLAYER DREW IT (the subdivision design desk; geometry
 * citygen/region/platdesign.mjs, economics engine/platdesign.ts). Positions
 * are the region's canonical metres. Lot edits name the BASE plat's lots —
 * the lots the street pattern, mix, turn and shift produce before any claim —
 * so they hold while amenities move.
 */
export interface PlatDesign {
  layout: "grid" | "loops" | "culdesac";
  /** share of 5,000 / 7,500 / 10,000 / 15,000 sf lots */
  mix: Partial<Record<5000 | 7500 | 10000 | 15000, number>>;
  /** degrees the street pattern is turned from the tract's long side, and metres it is slid */
  rot: number;
  shift: [number, number];
  /** where the detention pond sits (absent: the dry ground nearest the water) */
  pond?: [number, number];
  amen: { k: AmenityKind; at: [number, number] | null }[];
  open: number[];
  merge: number[];
  split: number[];
}

/**
 * A SUBDIVISION, AS A RECIPE (landdev.ts). The lots are regenerated from this
 * record on every load — the parent tract, the lot size and each lot's area
 * and frontage — so a three-hundred-lot plat costs one record in a save.
 */
export interface PlatRecord {
  parent: string;
  /** "grid": the land card's plain grid (citygen platTractLots); "design": drawn on the design desk; "industrial": a park's spine road and 2-20 acre lots (products.ts) */
  template: "grid" | "design" | "industrial";
  lotSf: number;
  startM: number;
  doneM: number;
  /** horizontal development: streets, water, sewer, power, and the impact fees (and a design's amenities) */
  cost: number;
  /**
   * each lot: area (sf), frontage and depth (ft) — the geometry is redrawn from the tract by citygen —
   * and `p`, the premium on the price of a house there from the plat's amenities (platdesign.ts lotPremium)
   */
  lots: { a: number; f: number; d: number; p?: number }[];
  /** the design that redraws it (template "design") */
  design?: PlatDesign;
  /** the amenities built, each a deed of the homeowners' association: land (sf) and what it cost */
  amen?: { k: AmenityKind; sf: number; cost: number }[];
  /** the association's other common land: the detention pond's, and lots given to open space (sf) */
  common?: { pond: number; open: number };
  done?: boolean;
}

/**
 * ONE HOUSE ON ONE LOT (homes.ts), a homebuilder's (`by`). Built: `spent`
 * reaches `budget` and the month reaches `doneM`. Sold: a buyer signs
 * (`soldM`, `price`) and closes the month the house is finished (`closedM`);
 * the lot then leaves the market as a family's home.
 */
/**
 * ONE LOT SPLIT (lotsplit.ts). The parent keeps its BBL on the lot that keeps its
 * building (on vacant land, the largest lot): the remainder parcel, as most
 * counties' assessors carry it. The other lots are new deeds (BBL 8e9 + n).
 * `cuts` redraw the rings from the parent's (lotsplitGeom.ts cutPieces); the
 * numbers in `pieces` are what the engine reads, so a reload regenerates the
 * same parcels without any geometry.
 */
export interface SplitRecord {
  id: number;
  parent: string;
  cuts: [[number, number], [number, number]][];
  /** no cuts drawn: N equal lots along the frontage (lotsplitGeom.ts equalCuts), a firm's split */
  n?: number;
  /** in cutPieces order: BBL, area (sf), frontage and depth (ft), centre, corner, and any easement */
  pieces: {
    bbl: string; a: number; f: number; d: number; c: [number, number]; corner?: boolean;
    /** a lot reached by an access easement over another lot (a flag lot): that lot's BBL */
    over?: string;
    /** sf of this lot under another lot's access easement */
    burden?: number;
  }[];
  /** minor: 2-4 lots, no new street, signed off by the planning staff; major: 5+ lots, a plat before the board */
  kind: "minor" | "major";
  filedM: number;
  doneM: number;
  cost: number;
  odds: number;
  /** the mortgage: split across the lots by value (land paper), or the new lots released for a release payment */
  debt?: { mode: "allocate" | "release" };
  /** who filed it: the player, or a rival's id */
  by?: string;
  done?: boolean;
  /** refused by the board (major) or lapsed (the deed changed under it): why */
  lapsed?: string;
}

export interface HomeUnit {
  bbl: string;
  parent: string;
  by: string;
  sf: number;
  startM: number;
  doneM: number;
  /** vertical construction plus the builder's overhead */
  budget: number;
  spent: number;
  /** what the lot cost the builder */
  lotCost: number;
  /** the builder's loan against this house and lot, released at the closing */
  loan?: number;
  price?: number;
  soldM?: number;
  closedM?: number;
  /** the month the house stood finished (value.ts resolveRec reads it as a house on the lot) */
  builtM?: number;
  /** who bought it: a household to live in ("owner"), or a single-family-rental investor ("sfr") */
  tenure?: "owner" | "sfr";
}
/**
 * A homebuilder's offer for your finished lots on one plat. "takedown": it
 * buys `lots` of them a few a month as it starts houses, at a fixed price a
 * square foot of lot. "bulk": it buys them all now, at its residual
 * discounted for the months it will carry them.
 */
export interface LotOffer {
  parent: string;
  builder: string;
  kind: "takedown" | "bulk";
  lots: number;
  psf: number;
  madeM: number;
  expiresM: number;
}
/** An accepted takedown: the builder buys `left` more of your lots on the plat at `psf`, as it starts houses. */
export interface LotContract extends LotOffer {
  left: number;
  taken: number;
}
/** Your plat listed to the homebuilders: the asking price a square foot of lot, and whether you want it sold whole. */
export interface LotListing {
  parent: string;
  askPsf: number;
  bulk: boolean;
  listedM: number;
}
/** Your lot sales on one plat, to date. */
export interface PlatPL {
  lotsSold: number;
  /** gross price, net after closing costs, and the basis of the lots sold */
  lotRevenue: number; lotProceeds: number; lotBasis: number;
}
/**
 * A HOMEBUILDER'S BOOKS (homes.ts). Its own money (`cash`, from `capital` at
 * founding), its acquisition, development and construction loan at a real
 * desk (`debt` at `lender`, on that desk's book through loanbook.ts), and the
 * months it has been unable to pay its way (`stressMs`); three of those and
 * it fails, its lender takes the houses and lots and charges the shortfall.
 */
export interface HomeBuilder {
  name: string; sinceM: number;
  capital: number; cash: number; debt: number; lender?: string;
  interestPaid: number; stressMs?: number; failedM?: number;
  lots: number; lotSpend: number; started: number; closed: number; revenue: number; cost: number;
}
export interface HomesState {
  units: Record<string, HomeUnit>;
  /** lots a builder owns and has not yet started a house on, by BBL: who, what it paid, and what it borrowed on it */
  held?: Record<string, { by: string; cost: number; loan?: number }>;
  builders: Record<string, HomeBuilder>;
  offers?: Record<string, LotOffer>;
  contracts?: Record<string, LotContract>;
  listings?: Record<string, LotListing>;
  pl?: Record<string, PlatPL>;
  /** the town's population, the last thirteen months */
  popHist?: number[];
  /** single-family-rental investors' share of closings owed and not yet taken, in houses (homes.ts sfrShare) */
  sfrAcc?: number;
}

export interface VarianceApplication {
  bbl: string;
  filedM: number;
  decideM: number;
  cost: number;
  /** FAR asked for over the envelope the site had at filing. */
  grant: number;
  /** The envelope asked for; the board's findings are read at it (zoning.ts varianceFindings). Absent on applications filed before 2026-11-28. */
  targetFar?: number;
  /** Old saves: the odds of the coin the board used to toss. Not read. */
  odds?: number;
}

/**
 * One name on a bid list. `credibility` is the thing a seller is actually
 * judging: an aggressive number from a buyer who cannot fund it, or who reads
 * the building harder after they win, is worth less than a slightly lower one
 * that closes. It is what decides whether they retrade you.
 */
/**
 * A PORTFOLIO IN THE MARKET.
 *
 * One process, many deeds. The ask is for the bundle; the indications are for
 * the bundle; and at the closing table the number is allocated across the
 * deeds pro rata to value, because that is what the schedule to a purchase and
 * sale agreement actually looks like.
 */
export interface PortfolioSale {
  bbls: string[];
  ask: number;
  listedM: number;
  /** What the buildings were worth one at a time on the day it was listed. */
  sumOfParts: number;
  bids: {
    name: string; price: number; expiresM: number; countered?: boolean;
    /** The street firm making the indication — it pays and takes the deeds. */
    firmId?: string;
    /**
     * HOW FAR PAST THEIR NUMBER THIS PARTICULAR BUYER WILL GO, as a multiple of
     * their bid. Drawn per bidder rather than shared, because a single figure
     * for every institution in the city makes countering a rule the player
     * learns once instead of a judgement about the counterparty in front of
     * them. See `counterPortfolio`.
     */
    limit?: number;
  }[];
  /** They came to you. Those bids carry a premium and a short fuse. */
  unsolicited?: boolean;
}

export interface Bid {
  name: string;
  /** The street firm bidding — every bidder is one, and it pays from its own book. */
  firmId?: string;
  price: number;
  credibility: number;   // 0-1
  note: string;
  dropped?: boolean;     // walked at best and final
  /** what it means to do with the building, as it priced the bid (plans.ts): "lease up and sell in 2031 at 6.4% · 13.1% levered" */
  plan?: string;
  /** the bidder's walk-away: the lower of its own value (maxPrice) and what it can fund — set when the bid came from the bid round */
  max?: number;
  countered?: boolean;   // you have been back to this one privately
  /**
   * THE FIRM'S LINE (step 5 PR9): the month its bid came in and the number it
   * opened at, from which it concedes on its own line toward its limit
   * (negotiation.ts bidAt), and the month you last countered it — one a month.
   * Absent on an older save: the bid is its opening, the listing its month.
   */
  atM?: number;
  open?: number;
  counterM?: number;
}

/**
 * ONE OFF-MARKET CONVERSATION, and there are exactly three ways it can be
 * standing when the panel reads it. Everything a screen needs is in this
 * comment; nothing downstream should have to open `approachOwner` to find out
 * what state it is in.
 *
 *   1. `refused === true`      — they turned you away. The door is shut until
 *                                `q + 6`; `approachOwner` enforces that itself
 *                                and returns an error before then.
 *   2. `ask !== undefined`     — there is a number on the table. Buy at it, or
 *                                counter once (`countered` says whether that
 *                                shot is spent). This is the old behaviour and
 *                                the only state old saves can be in.
 *   3. neither of those        — MAKE ME AN OFFER. The owner is willing to
 *                                trade and has refused to name a price. There
 *                                is nothing to display, because there is
 *                                nothing they told you. The only move is
 *                                `buyOffMarket(..., bid)` with a real number.
 *
 * `mode` records which kind of conversation it STARTED as and never changes;
 * `ask` records where it is NOW. So `mode === "offer"` with an `ask` present
 * means the owner finally named a figure after the player bid at them, which
 * is worth saying out loud on the panel because it is the only way that number
 * could have got there.
 *
 * Absent `mode` means the record predates this shape: treat it as `"ask"`, and
 * every old save reads exactly as it did before.
 */
export interface Approach {
  q: number;           // when the owner was approached
  refused: boolean;
  /**
   * HOW LONG THIS ONE IS SHUT FOR, and it is not the same for everybody.
   *
   * Every refusal used to expire on the same six-month clock, so a seller who
   * had politely declined and a seller you had insulted were back on the phone
   * in exactly the same month — which is how "you can keep coming back to the
   * same seller" and "sometimes it correctly refuses" ended up being the same
   * mechanism seen at two different points on one timer.
   *
   * The engine already knew how badly each conversation ended — how far under
   * their reserve the bid was, and how many times you had been back — and threw
   * both away at the moment of refusal. This carries it. Absent on saves written
   * before it existed, and on those the old six-month rule still applies.
   */
  coldUntilM?: number;
  ask?: number;        // if willing: their number, good for CLOSE_WINDOW_M from `askM` (acquire.ts approachLive)
  /** The month the number on the table was named or agreed (an accepted counter, a cut ask). Absent: `q`. */
  askM?: number;
  countered?: boolean; // you get one counter per approach
  /**
   * They would not name a price, you bid, and the bid drew the number out of
   * them. You may still counter it — see counterOffMarket, where the cost of
   * having shown your hand is priced — but the room is a few per cent, because
   * the figure they named is already within a whisker of their reserve.
   * Absent on saves written before it existed, where such a conversation was
   * closed with `countered` and stays closed.
   */
  named?: boolean;
  /**
   * A private holder on the register pricing on its own floor (step 5 12d):
   * it took the call with no refusal coin and never ends the talk for a low
   * number — the firm's rule (ownerAnswersCall). Absent: the old path.
   */
  holds?: true;
  inbound?: boolean;   // they called you, not the other way round
  /** How this conversation opened. Absent on saves written before it existed. */
  mode?: "ask" | "offer";
  /**
   * THE RENT ROLL, DISCLOSED WHEN THE CONVERSATION OPENS — the off-market twin
   * of `Listing.roll`, and it exists for exactly the same reason.
   *
   * An off-market deal is not a blind one. You ring the owner, they take the
   * call, and the first thing that crosses the table is the roll and the
   * trailing twelve. Nobody in this business offers on a building without
   * them, and no seller who actually wants to trade refuses to send them.
   *
   * Without this field the panel had to write a roll at PREVIEW time, and
   * `genRentRoll` reads two things that move underneath it: `s.month`, which
   * stamps every lease start and expiry, and `s.econ`, which sets the target
   * occupancy. So the same building previewed in month 40 and closed in month
   * 43 handed over different paper — the same fault the listing path already
   * fixed, measured there at 39 of 200 purchases differing on occupancy and 84
   * on NOI. Stamped once, when the owner agrees to talk, and conveyed verbatim.
   *
   * `occ` is the residential leg, which has no per-lease roll; `cond` is the
   * grade the roll was priced against and the deed will convey. NOT set on a
   * refusal — there is no conversation, and therefore no disclosure.
   */
  roll?: Tenant[];
  occ?: number;
  cond?: Condition;
  /** The condition index the deed conveys — the grade above is a reading of it. */
  condIdx?: number;
  /** The flats' in-place rent the deed conveys — see Holding.resRentPsf. */
  resRentPsf?: number;
  /**
   * WHAT THEY WILL ACTUALLY TAKE, AND THE PLAYER MUST NEVER SEE IT.
   *
   * Only set while `mode === "offer"` and no `ask` has been drawn out yet. It
   * is the whole point of the mechanic that this number is private: an owner
   * who says "make me an offer" is refusing to anchor the negotiation, and a
   * panel that renders their floor — as a figure, a bar, a "you're close"
   * hint, a disabled slider that stops at it, anything — hands back the exact
   * information the refusal withheld. The player learns it by bidding and by
   * nothing else. It lives on state only because a save has to survive being
   * closed mid-negotiation.
   */
  reserve?: number;
  /** Blind bids made against `reserve` so far. Their patience is finite and it
   *  runs down with this — the panel may warn, and should not pretend to know
   *  how much is left. */
  probes?: number;
  /** The last number the player put in, so the panel can show them their own
   *  side of a conversation with no other numbers in it. */
  lastBid?: number;
  /**
   * YOU INSULTED THEM, AND WHEN THEY WILL TAKE YOUR CALL AGAIN.
   *
   * The lowball penalty used to be a news item and nothing else: talks were
   * deleted, the seller "ended it", and the player pressed Offer again in the
   * same month and went under contract at 94. A cost you can undo in one click
   * is not a cost. This is the month the door reopens, and until it does no
   * offer on this building is answered by anybody.
   */
  insultedUntilM?: number;
  /** How much their floor moved because of it, and it does not move back. */
  soured?: number;
}

/** A claim the city makes about you, computed from state, with a date on it. */
export interface Epithet {
  id: string;
  text: string;
  sinceM: number;   // the month it first became true
  weight: number;   // 0-1, how quotable
}

/**
 * WHO YOU ARE, AND HOW WELL THE TOWN KNOWS IT.
 *
 * The player was the string "You" — in the comps sheet, on the league table,
 * in every news item. Twelve rival firms had names and a paper trail; the
 * protagonist had a pronoun, which is why thirty years in the game still
 * sounded like year one.
 */
export interface FirmIdentity {
  name: string;       // "Corbin & Co."
  short: string;      // "Corbin" — for tables and comps
  foundedM: number;
  epithets: Epithet[];
}

export interface BankFailure {
  lender: string;
  /** bank, life company, conduit… — the Lender's kind. */
  kind: string;
  m: number;
  /** The loan book at the closing, and the share of it not paying. */
  book: number;
  delinq: number;
  /** What the desk was lending the player when it went. */
  yours: number;
  /** The cause-ledger event (why.ts) that says what took it down. */
  why?: number;
  reopenedM?: number;
  /** Loans the receiver put on the block, their face, and the summed ask (cents on the dollar × face). */
  sold?: number;
  soldFace?: number;
  soldAsk?: number;
}

export interface TenantMove {
  m: number;
  /** walk: an anchor left a rival's book. leave: a tenant left one of yours. sign: a big lease signed in one of yours. */
  kind: "walk" | "leave" | "sign";
  sf: number;
  /** The rival firm (walk), or the tenant's name (leave, sign). */
  who: string;
  bbl?: string;
  /** Where a departing tenant went, as the engine wrote it. */
  to?: string;
  /** Occupancy points lost across the firm's book (walk). */
  pts?: number;
}

export interface NewsItem {
  q: number;
  kind: "rumor" | "event" | "deal" | "info" | "warn";
  text: string;
  /** A story about a place can put the camera on the place. */
  bbl?: string;
  /** The event in the cause ledger (why.ts) behind this line: its "Why?" chain. */
  why?: number;
  /** A lease your leasing team signed on auto (leasing.ts autoSign): the top-right card reads it. */
  lease?: { name: string; address: string; sf: number; rentPsf: number; termM: number; freeM: number; tiPsf: number; kind?: string };
}

export type PropertyEventKind =
  | "trade"
  | "build-start"
  | "delivered"
  | "demolished"
  | "converted"
  | "default"
  | "major-lease"
  | "planning";

/** Sparse permanent deed history; rolling news remains prose and may expire. */
export interface PropertyEvent {
  m: number;
  kind: PropertyEventKind;
  use?: string;
  sf?: number;
  floors?: number;
  party?: string;
  otherParty?: string;
  amount?: number;
  outcome?: string;
}

/**
 * SOMETHING HAPPENED THAT THE TAPE IS NOT LOUD ENOUGH FOR.
 *
 * The news feed is a hundred and twenty rolling lines and most of them are
 * weather. A few things a century are not weather — a trade leaving town, a
 * bank going down, a book of buildings taken back at once — and a player who
 * scrolls past those has been told nothing. An Alert is the engine saying THIS
 * ONE, at the moment it fires.
 *
 * The engine RAISES and the UI RENDERS: `tone` is the only styling instruction
 * and it is an economic fact rather than a colour, `title` is a headline and
 * not a label, `body` is the two or three sentences a person would actually
 * say, and `detail` is the one number that decides what you do about it. The
 * UI shifts each alert off `game.alerts` as it shows it, so an engine that
 * raises nothing costs the UI nothing.
 */
/** An anonymous merchant's scheme as underwritten at the start (see `merchantBook` in dev.ts). */
/**
 * A NAMED SMALL DEVELOPER — the street's builders (dev.ts, developerLook).
 * They were a fresh anonymous draw every month; now each is somebody: a name,
 * fixed habits, its own money in each deal and a record that ends, for some,
 * in a fold.
 */
export interface Builder {
  id: string;
  name: string;
  founder: string;
  bornM: number;
  /** Habits drawn at its founding (an old save's register). Since step 7 PR 7.22 none is read to decide a start: only `ltc` places it in a kind of money when it becomes a firm (dev.ts). */
  prof: {
    bar: number; minDemand: number; spec: number; maxFloors: number; ltc: number; uses: DevUse[];
    floor?: number; outlook: number; momentum: number; maxShare: number;
  };
  /** The firm's own money, and how much of it is in schemes still building. */
  capital: number;
  committed: number;
  starts: number;
  delivered: number;
  sfDelivered: number;
  /** Delivered worth less than cost / handed back to the lender. */
  underwater: number;
  handedBack: number;
  /** Profit booked to the firm over its life. */
  profit: number;
  lastStartM?: number;
  /** Month one of its looks last found a scheme clearing its bar, funded or not. */
  lastPencilM?: number;
  /** Its best and worst openings: value against cost. */
  best?: number;
  worst?: number;
  failedM?: number;
  endReason?: "folded" | "retired";
}

export interface MerchantBook {
  basis: number; loan: number; lender?: string;
  /** The underwriting the start was decided on: stabilised NOI, exit yield (decimal), lease-up budget. */
  noi: number; yld: number; leaseUp: number;
  /**
   * The market it was decided in: blended effective rent and cap rate, and the
   * lease-up clock at forecast delivery vacancy, months (proforma.ts
   * `leaseUpMonths`). `lum0` is a save's old multiplier against a "natural"
   * vacancy, read by nothing (a book without `lu0` settles at the clock it opens to).
   */
  rent0: number; cap0: number; lu0?: number; lum0?: number;
  mix: UseMix;
}

export interface Alert {
  id: number;
  q: number;                 // the month it fired
  kind: "swan" | "bank" | "portfolio" | "ground" | "sale" | "fed" | "delivered";
  tone: "bad" | "good";      // a black swan or a white one
  title: string;
  body: string;
  detail?: string;
  /** The building it is about, when it is about one — the card can take you there. */
  bbl?: string;
  /** The event in the cause ledger (why.ts) behind it; the news line carries it too. */
  why?: number;
  /** Something the firm already has is at stake (your ground tenant, your lender): it stops Year / Skip like a docket item. */
  stops?: boolean;
}

/**
 * ...AND THE ONE WAY TO RAISE ONE. It lives here, beside the interface, because
 * three files raise alerts and none of them owns the other two. There were two
 * byte-identical copies of this — `lenders.raiseAlert` and a private `raise` in
 * swans.ts — each with a comment saying the other should be deleted. Two copies
 * of one thing is the third kind of fake number by this codebase's own
 * definition, so this is the copy and the others are gone.
 *
 * A runtime function in a types file is not the usual thing. It is safe here
 * for a checkable reason: every import in this file is `import type`, so the
 * module has no runtime dependencies and cannot be part of a cycle.
 */
export function raiseAlert(s: GameState, a: Omit<Alert, "id" | "q">) {
  const id = s.nextAlertId ?? 1;
  s.nextAlertId = id + 1;
  if (!s.alerts) s.alerts = [];
  s.alerts.push({ id, q: s.month, ...a });
  // AND IT GOES IN THE PAPER TOO, WHICH IS WHAT MAKES THE CARD OPTIONAL.
  //
  // The alert card was deliberately exempt from the pop-up switch, and the
  // reason given was exact: the decision cards are safe to silence because
  // every one of them also lives on a page, and these three did not live
  // anywhere, so suppressing one would either lose it outright or queue it to
  // ambush the player later. That reasoning is right, and the answer to it is
  // to give them a page rather than to refuse the switch. A bank going down is
  // news by any definition, so it is filed as news at the moment it fires,
  // whether or not anybody is shown a card. Now silencing the card costs
  // exactly what silencing the others costs: the interruption, and nothing
  // else.
  if (!s.news) s.news = [];
  s.news.unshift({ q: s.month, kind: a.tone === "bad" ? "warn" : "event", text: `${a.title} — ${a.body}`, ...(a.why ? { why: a.why } : {}) });
  // A queue the UI never drained would otherwise grow for a century. Eight is
  // more than anything realistic can raise between two renders.
  if (s.alerts.length > 8) s.alerts.splice(0, s.alerts.length - 8);
}

/**
 * WHICH KINDS OF SPACE EACH TRADE OCCUPIES.
 *
 * This is the same partition `leasing.ts` draws its prospects from — a shed is
 * let to logistics, food and apparel; an office floor to the six trades that
 * sit at desks — and it lives here because BOTH the leasing side and the swan
 * side need it and neither owns the other. `leasing.ts` still holds a private
 * copy called SECTORS_BY_CLASS; the two are identical today and the leasing
 * one should be deleted in favour of this import the next time that file is
 * open. Two lists with one meaning is exactly the third kind of fake number,
 * and this comment is the only thing currently stopping it.
 *
 * Multifamily has no entry on purpose. Flats are let to HOUSEHOLDS, not to
 * trades, so a trade leaving town reaches housing the way it reaches it in
 * life — through the jobs, and then through the people — and not through a
 * rent roll.
 */
export const SECTOR_CLASSES: Partial<Record<BuiltClass, Sector[]>> = {
  office: ["finance", "law", "tech", "media", "insurance", "design"],
  retail: ["apparel", "food", "medical"],
  industrial: ["logistics", "food", "apparel"],
};

/**
 * A LEVEL EVENT, written down so it can be read back.
 *
 * Not for the simulation — the simulation reads `Econ.swanTrade` and
 * `Econ.swanUse` — but for the history panel, for the harnesses that count
 * frequency, and for the player who wants to know what happened to this town
 * in 2038 and why the office market never came back.
 */
export interface SwanRecord {
  m: number;                       // the month it was announced
  family: "trade" | "use";
  key: string;                     // the sector, or the use class
  dir: 1 | -1;                     // white or black
  /** the level multiplier this event applied, once fully arrived */
  mult: number;
  glideM: number;                  // how long it takes to land
  title: string;
}

export interface EconHistoryPoint {
  q: number;
  indexRate: number;
  /** The loan index without the premium's monthly noise. See tickNation. */
  rateRegime?: number;
  /** The central bank's policy rate that month (econ.nat.policy) — the top bar's twelve-month change. */
  policy?: number;
  population?: number;
  jobs?: number;
  unemployment?: number;
  wageIdx?: number;
  /** National unemployment, for the credit window's year-on-year read. */
  natUnemp?: number;
  /** National nominal wage path — the services half of the local CPI is read against it. */
  natWageIdx?: number;
  /** National price level path, so a local/national gap can be read off history. */
  natCpi?: number;
  /** Local prices less shelter — what rents escalate by. */
  cpiXS?: number;
  outputIdx?: number;
  cpi?: number;
  landIdx: number;
  cycleDev: number;
  capOffice: number;
  rentOffice: number;
  creditIdx?: number;
  employIdx?: number;
  vac?: Record<BuiltClass, number>;
  /** Direct vacancy plus sublet/stock — what rent and the Economy tape read. */
  avail?: Record<BuiltClass, number>;
  rent?: Record<BuiltClass, number>;
  /** effective rent — asking net of concessions; the gap to `rent` is the market */
  effRent?: Record<BuiltClass, number>;
  /** construction & operating cost level — the cost-push term reads it */
  costIdx?: number;
  /** expected inflation, annualised — the anchor of the wage-price system */
  inflExp?: number;
  cap?: Record<BuiltClass, number>;
  abs?: Record<BuiltClass, number>;    // net absorption that month, sf
  comp?: Record<BuiltClass, number>;   // completions that month, sf
  /** Standing inventory at month-end, sf — the stock, not the month's flow. */
  stock?: Record<BuiltClass, number>;
  /** Square feet with a tenant in them at month-end. */
  occupied?: Record<BuiltClass, number>;
}

export interface Econ {
  /** The county's assessment roll for the street's buildings, struck each January (value.ts annualAppraisals): the value property tax is levied on all year. */
  assessRoll?: Record<string, number>;
  /** The LOAN INDEX: the expected path of policy over ten years plus a term
   *  premium — a ten-year yield, what fixed paper prices off. See market.ts. */
  indexRate: number;
  /**
   * THE SHORT INDEX: the policy rate plus a money-market spread that widens
   * when credit is frightened (the SOFR/LIBOR leg). Floating paper prices and
   * reprices off this, not off the loan index, because a floater has no term
   * to charge a term premium for — that premium is the price of the fixed
   * rate's certainty, and the gap between the two is the whole fixed-versus-
   * floating decision. See market.ts (set beside indexRate) and debt.ts.
   */
  shortIndex?: number;
  /**
   * THE CITY, NOT THE ASSET CLASSES.
   *
   * The sector breakdowns were good and the thing underneath them was a single
   * `employIdx` nobody could see. A property market is downstream of a real
   * economy — how many people live here, how many of them work, what they earn
   * in real terms, and what the place produces. Those four numbers explain
   * every rent in the game and none of them were on a screen.
   *
   * All of it is derived from the cycle rather than simulated separately: jobs
   * follow the phase, wages follow jobs with a lag and a productivity drift,
   * population follows jobs slowly because people move for work and move back
   * reluctantly, and output is the product of the two. They are honest
   * consequences, not decoration — the demand behind every lease you sign.
   */
  population?: number;        // souls in the city
  jobs?: number;              // filled positions
  unemployment?: number;      // 0-1, of the labour force
  /**
   * NOMINAL average pay, 1.0 at the start. It is nominal because its growth
   * carries `inflExp` (market.ts: `growth = inflExp/12 + productivity/12 +
   * tight*0.012`), and every consumer relies on that — `burden` and the
   * rent-to-income anchor divide the NOMINAL `rentIdx` by it, which is only a
   * ratio of like for like if both carry the price level. Deflate by `cpi`
   * for the real wage. This comment said "real wage" for an unknown number of
   * commits and a probe believed it: it reported 3.6%/yr real wage growth on
   * a 2.7%/yr-inflation world, which is a fifty-year sextupling of pay that
   * nothing in the model actually did. A lying comment is a bug (HANDOFF §8).
   */
  wageIdx?: number;
  outputIdx?: number;         // real output; jobs x productivity
  cpi?: number;               // the price level, for turning nominal into real
  phase: MarketPhase;
  phaseMLeft: number;
  rumoredPhase: MarketPhase | null;
  cycleDev: number;
  landIdx: number;
  capRate: Record<BuiltClass, number>;
  /**
   * Trailing realized crude return per class, EMA'd over ~4 years — rent
   * growth plus yield, the number an allocator actually chases. It exists to
   * drive the capital-flows term in the cap-rate target: a class that has
   * been beating the others attracts money until its pricing no longer beats
   * the others, which is the arbitrage that kept any one class from being the
   * permanent answer in every real market (industrial caps went under 4% by
   * 2021 BECAUSE industrial had won the decade). Measured before it existed:
   * office won the 50-year crude return on every seed, by 3-4 points.
   */
  retExp?: Record<BuiltClass, number>;
  /** Each class's real rent growth as buyers have watched it, four-year memory — the g in cap = r - g. */
  growthExp?: Record<BuiltClass, number>;
  /** THE ASKING INDEX — the sticky face rate landlords quote. See effRentIdx. */
  rentIdx: Record<BuiltClass, number>;
  /**
   * Structural asking at campaign open (density + era). The income anchor
   * measures rent-to-wage against THIS, not the global RENT_BASE table —
   * otherwise a town that opens soft against the table looks "cheap" and
   * the anchor HELPS rents double before it ever pulls down.
   */
  rentAnchor?: Record<BuiltClass, number>;
  /**
   * Morphological density intensity (city FAR / REF_CITY_FAR), updated as
   * built stock grows. Feeds `cityClassFactor` — how much primary-market rent
   * machinery this fabric has earned. Secondary harbour towns stay the rule
   * of thumb; Metropolis fabric can earn the full chronic-tightness channel.
   */
  cityIntensity?: number;
  /** Opening `cityIntensity`, so stock growth can scale the live reading. */
  cityIntensity0?: number;
  /** Sum of opening stock by use — denominator for intensity growth. */
  builtSf0?: number;
  /**
   * THE MARKET REBUILD (ECONOMY.md). Tenants are finite and supply cannot
   * mint them; location has teeth in both rent and pace; asking rents are
   * sticky while effective rents move through concessions.
   */
  /** The finite pool: SF the city's tenants actually want, per use. Supply
   *  never touches it — demand forms from employment, sectors and (slowly)
   *  price, and unhousable demand stops looking within months. */
  pool?: Record<BuiltClass, number>;
  /**
   * Capacity shortage: (desired demand − housable) / stock. Distinct from the
   * absorption queue. Honest rent scarcity reads this; `unmet` is physical
   * unhousable looking demand only.
   */
  structTight?: Record<BuiltClass, number>;
  /**
   * Prior-month `structTight`, so rent scarcity can price the FLOW of a
   * capacity shortfall (worsening unmet demand) rather than a permanent tax
   * on a pinned vacancy rail. See market.ts rent formation / ECONOMY.md §F.
   */
  structTightPrev?: Record<BuiltClass, number>;
  /** Saves from before 2026-11-20: district land heat relative to the town (no longer written or read). */
  districtHeat?: Record<string, number>;
  /**
   * THE COMPARABLE LAND SALES, by district (comps.ts tickLandComps, quarterly):
   * the recency-weighted median of the district's arm's-length land prints,
   * each as its price over the lot's own income approach on the day it closed
   * (`r`), and the evidence behind it in prints (full weight fresh, halving a
   * year). value.ts readLand carries it to a lot through that lot's own
   * income approach and reconciles it with the residual. (An old save's
   * per-envelope `ppb` is not read; the next quarter rewrites the table.)
   */
  landComps?: Record<string, { r: number; w: number; n: number }>;
  /** The opening seed's remaining weight, in prints (the stamp read at the opening survey's level, ageing like a print), and the month it was dated. */
  landSeedW?: number;
  landSeedM?: number;
  /** What a deadline does to a land price, off the tape (comps.ts landForcedRead): the restatement a forced sale gets, its weight against a marketed print, and the prints of each kind it was read on. */
  landForced?: { adj: number; w: number; nF: number; nM: number };
  /** Opening REAL income per worker, frozen at newGame, so the income argument is 1.0 at t=0. */
  wage0?: number;
  /** Opening cost of living against the nation (1 = national), same weights as the local CPI. Display only. */
  col0?: number;
  /**
   * Median buildable-over-legal envelope ratio, published annually by
   * refreshDevelopmentFeasibility. The land residual reads it so dirt is
   * priced for the building the city will permit rather than the one the
   * zoning text allows. Absent on old saves and read as 1.
   */
  infillShare?: number;
  /**
   * The volume construction desk's appetite (lenders.ts, tickLenders), so the
   * land residual borrows on the terms the town's builders actually get.
   * Absent on old saves and read as 1.
   */
  constructionAppetite?: number;
  /**
   * Every desk's live pricing (lenders.ts deskPricing; pricing.ts liveSpread):
   * funding, expected loss, capital, running cost, rationing and the
   * competitive adjustment, published so the pro forma prices construction
   * off the same numbers as the quote desk. Absent on old saves (the sheet stands).
   */
  deskPx?: Record<string, import("./pricing").DeskPx>;
  /** Concession dial 0..1 — how much of the maximum giveaway (free rent +
   *  funded TI) the market currently hands tenants. Moves in months. */
  concIdx?: Record<BuiltClass, number>;
  /** The capitulation clock (market.ts tickCapitulation): months the signed
   *  package (1 − effective / asking) has sat at the deepest it has reached
   *  this episode. Read by the demolition valves (dev.ts). */
  pkgDeepM?: Record<BuiltClass, number>;
  /**
   * LAST MONTH'S RENT MOVE, per class: the log-free month-on-month change in
   * the asking index (`nomCh`, = `drift` now that the index is read off the
   * leases and the blocks' asks) and the flats' escalation. Instrumentation;
   * not a price.
   */
  rentPath?: Record<BuiltClass, { escalation: number; drift: number; nomCh: number }>;
  /** EFFECTIVE rent = asking x (1 - 0.14 x concIdx). Everything that PRICES a
   *  deal or VALUES an asset reads this; everything that reports the market
   *  headline reads rentIdx. */
  effRentIdx?: Record<BuiltClass, number>;
  /** sf-weighted mean demandIdx of the built stock, measured once per city at
   *  init — the pivot that keeps the location curves mean-neutral on any map. */
  locIdxMean?: number;
  /** Per-class location pivots — a shed competes with sheds, not with towers. */
  locIdxMeanBy?: Record<BuiltClass, number>;
  /** The ninth decile of the town's BUILDABLE lots by location — where a city
   *  actually builds, as opposed to where its average building already is.
   *  Set once from the parcel table; see `devPencils`. */
  locIdxDevP90?: number;

  // --- THE CLOSED LOOPS -----------------------------------------------------
  // Everything below is derived state for an economy that pulls on itself.
  // All optional with computed fallbacks, so an old save loads and simply
  // starts keeping these the month it is opened.

  /**
   * THE NATION THIS CITY SITS IN, and the central bank that sets the price of
   * money for all of it. Cities do not set interest rates; countries do — and
   * getting that wrong had a consequence beyond pedantry. With the policy rate
   * keyed to LOCAL unemployment, a player who cheated the money, overbuilt the
   * city and destroyed its labour market was rewarded with a rate cut aimed
   * squarely at his own mistake. A self-inflicted glut has to be a disaster,
   * and it cannot be one while the central bank is underwriting it.
   *
   * So the city is a small open economy inside a national one. It contributes
   * about a percent of national conditions and inherits all of national
   * monetary policy — which is exactly the position a real city is in.
   */
  nat?: {
    /** the nation's spending, as shares of potential output (market.ts spendNation) */
    /** growth of the technology a worker has to hand, a year; the capital stock last month (market.ts wages) */
    tfpG?: number; kSeen?: number;
    /** the technology level, log points since the opening */
    techLn?: number;
    dem?: { C: number; K: number; I: number; Ih: number; N: number; Yp: number; Ye: number; Se: number; f: number; Y: number; sup: number; uH: number[]; rr?: number; ws?: number; cc?: number; kc?: number; cMood?: number; wr?: number; q?: number; unmet?: number };
    /** national inflation, annualised */
    infl: number;
    /** what the nation EXPECTS — the anchor, and what a credible bank defends */
    inflExp: number;
    /** national unemployment */
    unemp: number;
    /** the central bank's policy rate, percent */
    policy: number;
    /** r*, the neutral real rate — slow, secular, and itself a regime */
    neutralReal: number;
    /** months left in a supply shock (an oil embargo is not a demand story) */
    shockM: number;
    /** the size of that shock while it runs, in annual inflation points */
    shockSev: number;
    /**
     * How much the bank's word is worth, 0..1. A bank that has held inflation
     * near target for a decade has anchored expectations and can cut without
     * being disbelieved; one that let the 1970s happen has to break the
     * economy to be taken seriously again. This is the Volcker mechanism.
     */
    credibility: number;
    /** The sitting central-bank chair: term end (game month) and resolve (market.ts). */
    chair?: { untilM: number; resolve: number; name?: string; sinceM?: number };
    /**
     * WHAT THE BANK IS AIMING AT, which is not a constant of nature. The
     * Taylor rule used a hardcoded 0.02 and so every century converged on the
     * same monetary world — measured, twelve of twenty-two never once saw an
     * 11% loan. Before 1990 no central bank published a target at all and the
     * implicit one drifted with the politics. See regime.ts.
     */
    inflTarget?: number;
    /**
     * Where the neutral real rate is heading on a multi-decade clock. r* is
     * not a constant — roughly 3.5% in the 1960s, roughly 0.5% after 2010
     * (Laubach-Williams). Reverting to a fixed 1.2% is what collapsed every
     * century into the same monetary world. See regime.ts.
     */
    neutralAnchor?: number;
    /**
     * Months INTO a national recession, 0 while the country is expanding. Dated
     * from output (market.ts tickNation), not drawn.
     * The nation has its own cycle and it is not the city's: what makes this
     * layer worth having is that tight money CAUSES the downturn that ends the
     * inflation, which is the loop the whole Volcker episode is made of.
     */
    recM?: number;
    /** months the current national expansion has run — the hazard clock */
    expM?: number;
    /** true while this recession is a depression rather than a downturn */
    deep?: boolean;
    /** the worst unemployment rate THIS recession has reached so far */
    uPeak?: number;
    /** unemployment when this recession began */
    uStart?: number;
    /** the national output gap, fraction of potential (this month, last month) */
    gap?: number;
    gap1?: number;
    /** the persistent demand shock (confidence, spending waves) */
    demShock?: number;
    /** the term spread, smoothed over a year — the banks' lending margin */
    curveSm?: number;
    /** private credit against its trend, share of output (BIS gap), and last month's */
    credGap?: number;
    credGapPrev?: number;
    /** real home prices (opening 1), last month, their slow trend, expected growth, and the references */
    hpi?: number; hpiPrev?: number; hpiTrend?: number; hpiG3?: number; hpiPay0?: number; hpiUc0?: number;
    /** what the mortgage stock pays, and its five-year average */
    mortCoupon?: number; mortRef?: number;
    /** ex-ante real policy rate, the last 13 months — the demand equation reads the lagged year */
    rHist?: number[];
    /** what the corporate sector pays on its debt: the fixed ladder, and the blend with floating */
    corpFixed?: number;
    corpRate?: number;
    /** log real output, its last peak and this recession's trough — how a recession is dated */
    lnY?: number;
    yPeak?: number;
    yTrough?: number;
    /** what the bank THINKS trend inflation is: smoothed, and it looks through shocks */
    inflSm?: number;
    /** the supply shock on the same clock as inflSm, which the bank looks through */
    shockSm?: number;
    /** how much easier than neutral money has been, smoothed — the 1970s in one number */
    easeEma?: number;
    /** months of elevated supply-shock hazard: shocks cluster, 1973 and 1979 did */
    shockClusterM?: number;
    /** National unemployment, last 13 months — the credit window's year-on-year read, kept by the nation itself so the pre-history has it too. */
  /** The national credit window (market.ts tickNation): the term premium reads this, never the city's. */
  creditNat?: number;
    uHist?: number[];
    /**
     * The term premium as its own state — what the bond market charges over
     * the policy rate for time and risk, and it WANDERS. The loan index used
     * to be an EMA gliding toward policy-plus-constant, which made the next
     * month's print readable from this one's: once policy pointed somewhere,
     * the index ticked that way every month until it arrived (measured: 66-70%
     * of monthly moves continued the previous direction, sd 7-8bp against
     * ~20-25bp for a real index). A market rate is policy plus a premium that
     * mean-reverts around its structural level while real noise hits it every
     * month — that is where retracements inside a trend come from.
     *
     * It is now the premium over the EXPECTED path of policy, not over
     * today's rate, and its level reads how far the bank is believed: see
     * `termPremBase` and `expectedPolicyAvg` in market.ts.
     */
    termPrem?: number;
    /**
     * How far the bond market has learned that the bank's resting level is
     * above (or below) where the model says it should be, in points — the
     * shifting endpoint (Kozicki & Tinsley 2001). See `expectedPolicyAvg`.
     */
    endShift?: number;
    /**
     * What the bank's own rule prescribes this month, before gradualism —
     * the rate it is walking toward. The bond market reads it to price the
     * path, the way a real one reads the dot plot and the data.
     */
    ruleRate?: number;
    /** Where the committee would be had nothing outside it held the rate (only while a hold is on; `expectedPolicyAvg` prices the gap). */
    ruleShadow?: number;
    /**
     * Where the bank BELIEVES full employment is. Wrong, drifting, and the
     * single largest source of policy error in the historical record — the Fed
     * of the 1970s thought the natural rate was 4% when it was nearly 6%.
     */
    uStarBelief?: number;
    /** The natural rate this economy actually reverts to: the opening year's CBO estimate (opening.ts). */
    uStar?: number;
    /**
     * Months the bank is not free to act. Both of the century's real
     * inflations happened to a central bank under political and fiscal
     * pressure not to raise rates — the Treasury needed cheap money for a war
     * and got it, formally until the 1951 Accord and informally into the
     * seventies. A model of monetary policy with no politics in it cannot
     * produce either of them.
     */
    pressureM?: number;
    /** The committee's last non-zero step, so a card can say when a cycle turns (market.ts). */
    lastStep?: number;
    /** Month the last rate decision stopped the clock (market.ts: a crisis-sized move stops it once a year at most). */
    lastFedStopM?: number;
  };

  /**
   * EXPECTED INFLATION, annualised. The single most important number in a
   * macro model and the one this game did not have: inflation was a scripted
   * constant per phase, so nothing could be persistent, nothing could be
   * anchored, and the central bank had nothing to lean against. Wages, the
   * policy rate and construction costs all read this.
   */
  inflExp?: number;
  /**
   * THE RAISE THAT WAS NOT GIVEN, CARRIED FORWARD.
   *
   * Nominal pay does not get cut, it gets frozen — see the wage block in
   * market.ts. But a floor that simply discards the months when pay "should"
   * have fallen is not rigidity, it is a subsidy: truncating the bottom of a
   * noisy series and keeping the top raises its mean. Measured, that lifted
   * trend real wage growth from 1.18%/yr to 1.71% and pushed industrial real
   * rent to +1.77% against a +1.5 band, purely as an artefact of the clamp.
   *
   * What actually happens is pent-up wage deflation: the adjustment a firm
   * could not make by cutting is made by under-granting the next increase, and
   * it can sit unpaid for years. So the shortfall accumulates here and is
   * worked off against later raises, which gives rigidity its real shape — pay
   * that plateaus for a long time rather than pay that ratchets — without
   * changing where the trend ends up.
   */
  /** The town's firms' prices against the nation's last month (market.ts CPI, economy.ts `postPayAndPrices`). */
  priceRelPrev?: number;
  /** What the region's renters pay for shelter, its change over the last year (households.ts `shelterRead`): the CPI's shelter (market.ts). */
  shelter12?: number;
  /** Labour-force participation, moving with how easy work is to find. */
  participation?: number;
  /** The nation's unemployment last month, for its monthly employment swing. */
  natUnempPrev?: number;
  /** Employment index per trade, its own shock state, and the local-serving index. */
  indIdx?: Record<Sector, number>;
  indShock?: Record<Sector, number>;
  /** Each trade's books in aggregate (market.ts tickFirmBook). */
  firmBooks?: Record<Sector, FirmBook>;
  /** Space handed back on the street by failed firms, cumulative sf by class. */
  failedSf?: Record<BuiltClass, number>;
  /** The street's representative tenants by class (tenantBooks.ts). */
  streetCohorts?: Partial<Record<BuiltClass, import("./tenantBooks").StreetCohort[]>>;
  /** Every standing commercial building the player does not own, and its tenants (streetRolls.ts). */
  streetRolls?: Record<string, import("./streetRolls").StreetRoll>;
  /** Share of the street's let space whose tenants failed beyond the background this month, by class. */
  streetFailShare?: Record<string, number>;
  /** The street's recent move-outs, newest last, capped: tenants that went dark, and tenants that left at lease end. */
  streetFailed?: { m: number; bbl: string; name: string; fid?: number; sf: number; use: BuiltClass; why?: "dark" | "left"; /** a shed tenant that relocated off the map into the region (streetRolls.ts) */ reloc?: boolean; to?: string; credit?: Credit; /** its event in the cause ledger (why.ts) */ whyId?: number }[];
  /** The player's rolls last month, so a building sold carries its tenants to the street. */
  heldTenants?: Record<string, Tenant[]>;
  /**
   * FIRMS LOOKING FOR SPACE (streetRolls.ts): new firms, arrivals, and firms
   * already in town that want to move — to grow, to trade up or down. One
   * pool, toured by the street's buildings and the player's alike.
   */
  seekers?: import("./streetRolls").Seeker[];
  /** Firms whose broker's best option this month is one of the player's buildings: the party the player's desk tours (streetRolls.ts shop → leasing.ts). */
  playerTours?: {
    fid: number; bbl: string; use: BuiltClass; want: number; m: number; done?: boolean;
    /**
     * WHY IT CHOSE THE BUILDING: the option its broker's shortlist ranked
     * first (the player's suite, `joint` the firm's surplus there at the
     * post, `post` the player's posted effective rent, `res` the player's
     * book's reservation, `u` the firm's taste for the suite) and its
     * runner-up (`alt`, the next option on its list). The letter opens where
     * the street's bargain between the two lands (tenantMarket.ts bargain).
     * Absent on a tour from an old save: the letter then reads the street
     * afresh (offerForPlayer).
     */
    opt?: { joint: number; post: number; res: number; u?: number };
    alt?: { joint: number; post: number; res: number; bbl?: string };
  }[];
  /** The region's share of the relocating shed tenants, accrued: one leaves the map each time a whole one has built up (streetRolls.ts). */
  shedOffAcc?: number;
  nextFid?: number;
  /**
   * THE FLATS' COMPS (market.ts recordDeal): every flat let or renewed in
   * the last six months — its rent against the block's market rent (`c`,
   * log), and whether it was a renewal (`r`).
   */
  /** each letting: month, log of signed rent over its block's market rent then, feet, renewal, and the asking index then (`i`, to restate it against today's) */
  deals?: Partial<Record<BuiltClass, { m: number; c: number; sf: number; r?: number; i?: number; n?: number }[]>>;
  /**
   * THE COMMERCIAL COMPS (tenantMarket.ts recordLease, ONE ECONOMY step 4):
   * every office, shop and shed lease signed in the last six months — face
   * and effective rent in index dollars, its quality band — that the rent
   * indices are read off.
   */
  comps?: Partial<Record<BuiltClass, import("./tenantMarket").Comp[]>>;
  /** The rent read's uncertainty (log variance) by class — tenantMarket.ts filteredReadOut — and each quality band's (`bP`, filteredBandReadOut). */
  rentFilt?: Partial<Record<BuiltClass, { P: number; bP?: number[]; lP?: number[] }>>;
  /** THE MARKET'S SWING BY ADDRESS (bands.ts, 2026-12-05): each ten-point band of location score's rent over its static premium, net of the quality bands' swing; `w` is the evidence behind it (feet signed in the window, or flats' rentable feet). */
  locBands?: Partial<Record<BuiltClass, { rent: number[]; w: number[]; read?: number[] }>>;
  /** The concession package on offer, by class: every landlord's book (street and player) weighted by its feet to let (streetRolls.ts). */
  postedPkg?: Partial<Record<BuiltClass, number>>;
  /**
   * THE CAP-RATE READ-OUT (propmarket.ts tickCapRead) — what each class's
   * closed deals say, and how much evidence there is behind it.
   */
  capRead?: Partial<Record<BuiltClass, CapRead>>;
  /** the feet the street's firms lost to closures and departures a month, a twelve-month running mean, by floor: new firms form at that rate (streetRolls.ts) */
  exitAvg?: Partial<Record<"office" | "retail" | "industrial", number>>;
  /** The share of each industry's island target its firms' floors held the first month the target was read (streetRolls.ts): the opening's condition, which the gap new firms form into is measured from. */
  islandHeld0?: number[];
  /** The land texture level's read-out (propmarket.ts tickLandRead): evidence, window (0 = stale), median age. */
  landReadOut?: { n: number; win: number; ageM: number; why?: number; raw?: number };
  /** The land survey's last twelve months: [month, lots tried, lots that drew a bid] (propmarket.ts tickLandSurvey). */
  landSurveyTally?: [number, number, number][];
  /**
   * THE APPRAISER'S ADJUSTMENT GRID, learned from the prints (propmarket.ts):
   * log-cap per unit of location (0-1), condition index (0-1) and build spec
   * (0-1), against the reference building the class read is quoted for.
   */
  capFit?: Partial<Record<BuiltClass, [number, number, number]>>;
  /**
   * THE APPRAISERS' INDICES (propmarket.ts): per class, and for dirt, the
   * hedonic grid's running sums and the appraisers' own estimate of the level
   * at the reference building (log), with its variance. See `ApprIndex`.
   */
  capIdx?: Partial<Record<BuiltClass, ApprIndex>>;
  landIx?: ApprIndex;
  /**
   * WHAT BUYERS HAVE SEEN OF EACH SUBMARKET (propmarket.ts tickLocBeliefs):
   * per class and quality band (`bands` — address and building blended), the
   * last twelve months of each band's income a foot against the class's
   * (`r`, oldest first; null where the band was too thin to be a market), and
   * a ten-year memory of how its income has moved against the class's over a
   * year: the mean annual change (`g`, a symmetric growth rate) and its
   * robust variance about that mean (`v`). `n` months watched, `na` annual
   * changes seen, `nb` per band the annual changes that band has entered (a
   * band too thin to be a market enters none: no record). (A save from
   * before 2026-11-29 carries the monthly record `li`/`lc` instead; it is
   * started afresh. One from before `nb` reads it as `na` where the band
   * has a variance, else none.)
   */
  locSeen?: Partial<Record<BuiltClass, { r: (number | null)[][]; g: number[]; v: number[]; n: number; na: number; nb?: number[] }>>;
  /**
   * THIS MONTH'S PRICE OF EACH BAND'S LOCATION RISK (value.ts locRiskTable,
   * built from `locSeen` each month): per class and band, the premium in
   * points of yield and the income growth against the class, a share a
   * year. Every buyer and the appraiser read it (value.ts locRiskPremium).
   */
  locRisk?: Partial<Record<BuiltClass, { prem: number[]; g: number[] }>>;
  /** Every street block of flats and the flats let in it (streetRolls.ts). */
  flatRolls?: Record<string, import("./streetRolls").FlatRoll>;
  /** The street's flats by quality band, measured off the blocks each month (streetRolls.ts; bands.ts reads it). */
  flatBands?: { stock: number[]; occ: number[]; /** each band's blocks' mean log ask over market (streetRolls.ts measureFlatBands) */ px?: number[]; /** by LOCATION band: the blocks' log ask over market net of their quality band's (`px`), and their rentable feet */ pxL?: number[]; wL?: number[] };
  /** The player's flats' occupancy last month, so a block sold carries its households. */
  heldFlats?: Record<string, number>;
  /** The space a worker takes, by class: its structural level after a swan (remote work; market.ts, swans.ts), and that level at the opening. Every firm's need moves with their ratio. */
  spaceLvl?: Partial<Record<BuiltClass, number>>;
  spaceLvl0?: Partial<Record<BuiltClass, number>>;
  /** Real effective rent by class at the opening: the rent the feet a worker (SF_PER_JOB) are read at (streetRolls.ts SPACE_RENT_ELAST). */
  spwRent0?: Partial<Record<BuiltClass, number>>;
  /** The off-map firms' floor (FORMULA_LEDGER #10): the occupied sf off the map at the opening, and what they want now (that, moved by the class's heads × feet a worker), by class (market.ts). */
  offRef?: Partial<Record<BuiltClass, number>>;
  offWant?: Partial<Record<BuiltClass, number>>;
  /** Where each class's demand stood when its last move was written (why.ts): the feet, and the heads by industry (streetRolls.ts). */
  demandNote?: Partial<Record<BuiltClass, { m: number; sf: number; ind: number[] }>>;
  /** The town's firms' jobs (streetRolls.ts), at the first count, and the employment index then. */
  firmJobs?: number; firmJobs0?: number; firmEmp0?: number;
  /**
   * WHAT THE MONEY LOOP TELLS THE ENGINE (economy.ts `economyToEngine`, ONE
   * ECONOMY step 2), written once a month after the household register has
   * filled the firms' heads and read by the engine the month after.
   */
  eco?: EcoDrive;
  /** Each industry's heads in the island's named firms over the heads they are formed toward (streetRolls.ts): over 1, its firms shed the excess. */
  islandFill?: number[];
  /** The first month's drivers, which the space market's indices are read against. */
  eco0?: { floorSf?: Partial<Record<"office" | "retail" | "industrial", number>>; workSf?: Partial<Record<"office" | "retail" | "industrial", number>>; renters?: number; jobs?: number; islandWant?: number;
    /** a save reopened on step 2b's industries: each class's driver as it stood (economy.ts `migrateEconomy`) */
    mig?: Partial<Record<"office" | "retail" | "industrial", number>> };
  /** Each trade's payroll last month, for the firms' month-on-month change. */
  tradeEmpPrev?: Partial<Record<string, number>>;
  /** each trade's mean firm-specific sales change last month (streetRolls) */
  dzBar?: Partial<Record<string, number>>;
  /** the region's shed demand last month (streetRolls shed movers) */
  shedRefPrev?: number;
  /** the town's jobs, log, five-year memory (market.ts flats per adult) */
  jobsLogRef?: number;
  /** share of store-type sales made online; the factory floor kept against the opening (market.ts ONLINE) */
  online?: number; manufIdx?: number;
  /** each kind of shopping's online share (market.ts ONLINE): `online` is the two weighted by spending */
  onlineCat?: { goods: number; groceries: number };
  /** net migration this month, a share of the population (market.ts); the town's jobs a year ago (streetRolls) */
  migRate?: number; jobsPrevYr?: number;
  /** the share of let space handed back in a year, measured on the street, by class */
  turnMeas?: Partial<Record<string, number>>;
  /** the opening's rent per foot by class and price level: what sales per head are measured from (tenantBooks) */
  revAnchor?: { cpi: number; rent: Partial<Record<string, number>>; eff?: Partial<Record<string, number>>; prod?: Partial<Record<string, number>> };
  /** The street's let space, rentable space and unhoused seekers' wants by class, this month (streetRolls.ts). */
  streetSpace?: Partial<Record<BuiltClass, { let: number; cap: number; seek: number; ratio?: number; byBand?: { stock: number[]; occ: number[] };
    /** the feet the town's firms hold beyond what their heads need (FORMULA_LEDGER #10: the sublet market's source) */
    excess?: number;
    /** proposals the street's landlords turned away this month for want of room (streetRolls.ts, the search) */
    turned?: number }>>;
  /** The street's flats as its households hold them (households.ts, stage 2): feet let, feet on the street, and the feet the households across the water who want a flat here are looking for. */
  flatSpace?: { let: number; cap: number; seek: number };
  /** Saves from before 2026-11-10: the class's occupied feet on the city aggregate, from which the sheds' off-map half (`offMap`) opens (market.ts). */
  aggOcc?: Partial<Record<BuiltClass, number>>;
  /**
   * THE FLOOR OFF THE MAP, AS ITS TENANTS HOLD IT (market.ts): the feet the
   * off-map tenants occupy (`occ`), the feet their heads need (`need`), and
   * the level of their trades last month (`idx`: work x space a worker, or
   * the flats' renters), by class. It moves only by what those tenants do.
   */
  offMap?: Partial<Record<BuiltClass, { occ: number; need: number; idx: number; /** sheds: the street's region movers still looking (fid -> sf) */ pend?: Record<number, number> }>>;
  /** Household spending on goods against the opening, from the cost of consumer credit. */
  hhCredit?: number;
  hhCreditRef?: number;
  /** The opening reference the books measure pay and rent against. */
  firmRef?: { wageRel: number; realNatPay: number; rent: Record<string, number> };
  /** Each trade's slow local trend offset, per year (mean-reverting). */
  indFortune?: Record<Sector, number>;
  /** each trade's national trend this year (it wanders around INDUSTRY_TREND) */
  natTrend?: Record<Sector, number>;
  /** A trade's boom (and usually its bust) in progress — see `tickBoomBust` in market.ts. */
  boomBust?: { sec: Sector; phase: "boom" | "bust" | "hold"; leftM: number; rate: number; startM: number };
  localIdx?: number;
  /** The export-base composite, its monthly change, recent history, last peak and months in phase. */
  cycIdx?: number;
  cycDrift?: number;
  cycHist?: number[];
  /** The highest payroll since the last dated trough: the candidate peak (market.ts derivePhase). */
  cycPeak?: number;
  /** The month `cycPeak` was set. */
  cycPeakM?: number;
  /** The peak the last recession fell from: a recovery ends when payrolls regain it. */
  cycOldPeak?: number;
  /** The lowest payroll since the recession began, and its month: the candidate trough. */
  cycLow?: number;
  cycLowM?: number;
  phaseAge?: number;
  exportIdx?: number;
  /** Business rent against the nation's at this town's opening — the parity `locationCost` measures cost against. */
  regionRent0?: number;
  /** Black swans that have landed (blackswans.ts), for the paper and probes. */
  blackSwans?: { m: number; kind: "fire" | "surge" | "wave" | "panic" | "fiscal" | "campus" | "embargo" | "arrivals" | "anchor" | "pandemic" | "war" | "foreign" | "techboom" | "tradewar"; size: number; sf: number;
    /** What the paper calls it, and for a fire the lots it took (stories.ts). */
    title?: string; bbls?: string[] }[];
  /** A bank panic in progress (blackswans.ts): months of full force left, then its fade. */
  panic?: { leftM: number; force: number };
  /** The property-tax rate as a multiple of the statutory one — what City Hall levies (citygov.ts). */
  taxMult?: number;
  /** City Hall: its budget, its bonds, its policies, its mayor (citygov.ts). */
  gov?: import("./citygov").CityGov;
  /** Bumped whenever a city policy the land memo reads changes (citygov.ts). */
  govStamp?: number;
  /** An anchor employer's campus (blackswans.ts): the hiring still landing, and whether it walks. Old saves; replaced by `anchors`. */
  campus?: { pole: number; leftM: number; pullM: number; jump: number; walkM?: number; name: string };
  /** Anchor employers that chose this city on its costs, and may leave on them (blackswans.ts). */
  anchors?: import("./blackswans").Anchor[];
  anchorSeq?: number;
  /** The national swans in progress (blackswans.ts): a pandemic, a war, a foreign crisis, a tech boom, a trade war. */
  natSwans?: import("./blackswans").NatSwan[];
  /** What they do this month to the nation's spending, the world, the dollar, spreads, inflation and oil (read by tickNation next month). */
  natSw?: import("./blackswans").NatSwanHooks;
  /** Their orders for each trade this month (growth, read by tickIndustryCycle). */
  swanSec?: Partial<Record<Sector, number>>;
  /** Space a national swan has emptied for a while, per class, as a multiple of what is wanted (1 = none). */
  swanSpace?: Partial<Record<BuiltClass, number>>;
  /**
   * What a building's operating costs are made of (inputs.ts tickOpexInputs):
   * site labour at the town's wage, energy at the nation's prices and its oil,
   * each a level in the cost index's units (equal to it on the day this began);
   * and the property-insurance market — its premium rate against normal (log)
   * and its capital against normal (log). Repairs read the cost index itself.
   */
  opexIdx?: { labour: number; energy: number; ins: number; insCap: number };
  opexPrev?: { wage: number; energy: number };
  /** The ten-year at the opening of the insurance cycle: investment income is read against it. */
  opexRate0?: number;
  /** The nation's oil (inputs.ts): real log price from the supply shocks, the swans' premium on top, and $ a barrel. */
  oilBaseLn?: number; oilLn?: number; oil?: number; oilCpi0?: number;
  /** Monthly job pull from the black swans, read beside swanJobDrift in tickEcon. */
  bsJobPull?: number;
  /** A capital wave in progress and its cap-rate effect, points (negative while money floods in). */
  capWave?: { phase: "in" | "hold" | "out" | "fade"; leftM: number; len: number; from: number; to: number;
    /** the share of the street's book the foreign money brings (the swan's draw), the dollars that is, what has been raised, and whether it has been called home */
    share?: number; money?: number; raised?: number; home?: boolean };
  capitalWave?: number;
  /** The yield premium buyers demand for anything a storm surge can reach, after one has, and how far from the shore the worst one reached (m). */
  /** The embargo (blackswans.ts): the materials premium still landing. */
  embargo?: { leftM: number; monthly: number };
  /** Extra construction-cost growth this month from a swan, consumed by the cost index. */
  costShock?: number;
  /** A wave of newcomers (blackswans.ts): months left and the monthly inflow as a share of population. */
  arrivals?: { leftM: number; monthly: number };
  /** Monthly in-migration from the arrivals, read beside migration in tickEcon. */
  bsMigPull?: number;
  /** What the city's services and payroll tax are worth to a household against the opening's, as a ratio of its pay (citygov.ts SERVICE_WTP; households.ts `hereRel`). */
  fiscalRel?: number;
  /** The arrivals swan's part of `bsMigPull` this month, and the share of its households that want an island flat (households.ts, the wave). */
  bsArrivals?: { monthly: number; island: number };
  /** Anonymous merchants' schemes settled at delivery, cumulative (see `settleMerchant` in dev.ts). Display and probes only. */
  merchantTotals?: { delivered: number; underBasis: number; handedBack: number; lossToLenders: number; equityLost: number };
  /** The street's last hundred deliveries: value the day it opened over all-in basis (dev.ts settleMerchant). */
  merchantLog?: { m: number; ratio: number; atStart?: number }[];
  /** The first payroll the labour market filled — the space market's jobs baseline (market.ts). */
  jobsFilled0?: number;
  /** The last month's regional pull on the export base, per year, after the cost brake. */
  regionPull?: number;
  /** Half the town's loan book is at desks too impaired to quote (see tickEcon). */
  debtShut?: boolean;
  /** The population by age: children, working age, over 65. */
  ages?: { kids: number; work: number; old: number };
  /** Adults (working age + over 65) at the opening, for household formation. */
  adults0?: number;
  /** The national wage path (no local tightness), and this town's smoothed premium over it. */
  natWageIdx?: number;
  /** The national price level, compounded from `nat.infl`; the local `cpi` is it plus local shelter and services. */
  natCpi?: number;
  /** This town's real pay over the nation's, two-year average — what movers answer. */
  realPremEma?: number;
  /** Local prices less shelter (goods + local services). Rents escalate by this, not by a CPI that contains them. */
  cpiXS?: number;
  wagePremEma?: number;
  /** Each class's demand driver last month and its five-year average monthly growth. */
  classDrv?: Record<BuiltClass, number>;
  classDrvTrend?: Record<BuiltClass, number>;
  /** Unfilled positions as a share of the labour force — what employers wanted
   *  and could not staff. Zero whenever the market is slack. Together with
   *  `unemployment` this is the tightness the wage curve reads; on its own it is
   *  the half that used to be thrown away when employment was allowed to exceed
   *  the people available to do it. */
  jobVac?: number;
  /**
   * The loan index a developer actually underwrites to — smoothed over about a
   * year, because a groundbreak is a two-year decision and is neither killed
   * by one bad print nor rescued by one good one.
   */
  rateEma?: number;
  /**
   * The property market's slack, stock-weighted across classes and smoothed
   * with roughly an eight-month half-life. This is what the phase machine
   * reads so that it can no longer call a 45%-vacant city an expansion.
   */
  slackEma?: number;
  /** When slack last forced a turn, so one glut cannot rattle the cycle. */
  forcedTurnM?: number;
  /**
   * Share of citywide stock under construction, smoothed. An observable, and
   * no longer the input to anything: it is what the town MANAGED to build,
   * which is the demand for construction after a hard crew ceiling has already
   * rationed it. `crewUtil` is what the trades actually price off.
   */
  buildEma?: number;
  /**
   * HOW BOOKED THE BUILDING TRADES ARE — jobs running plus orders not yet
   * started, over the crews available to take them, smoothed on about a year.
   * One means exactly fully employed, which is why it is the pivot the cost
   * of construction is priced around: unlike an observed equilibrium share it
   * cannot go stale.
   */
  crewUtil?: number;
  /** The deepest signed package this episode, per class (market.ts tickCapitulation). */
  pkgDeepest?: Record<BuiltClass, number>;
  /** Old saves: the retired worst gap over a "natural" vacancy. Never read. */
  vacWorst?: Record<BuiltClass, number>;
  /**
   * The size of the town's construction workforce against what a place this
   * size carries in an ordinary year. Trades migrate to work: this grows while
   * the order book is oversubscribed and shrinks while it is not. It is the
   * reason the crew count is a market rather than a wall.
   */
  crewIdx?: number;
  /** Last month's materials price (the nation's prices and its oil), price level and wage index, read by the construction cost drift. */
  costInputsPrev?: { cpi: number; wage: number; mat?: number };
  /** The construction workforce, its repair and fit-out load and the queued orders, in crew-loads (dev.ts tickCrews; read by the contractors). */
  crewWorkforce?: number; crewSteady?: number; crewOwed?: number;
  /** The town's named general contractors and the index of their winning bids (contractors.ts). */
  gcs?: import("./contractors").ContractorBook;
  /**
   * What a building's inputs cost (materials and site labour) before the
   * contractor's markup; `costIdx` is this times one plus the average winning
   * bid's markup (contractors.ts).
   */
  costInputIdx?: number;
  /**
   * Old saves only: the contractors' margin as an equation of how booked the
   * trades were. Replaced by the named contractors' winning bids (`gcs`).
   */
  bidPremium?: number;
  /**
   * New-build order book (cranes running plus floor area ordered) against
   * what a town this size ordinarily builds, a year's memory. One is a normal
   * year; zero is nobody buying land to build on.
   */
  buildDemand?: number;
  /** `buildDemand` over about a decade: what this town counts as a normal year. */
  buildNorm?: number;
  /**
   * How chronically short of space this city has been, over about a
   * twenty-year memory. A city that has been tight for a generation earns a
   * higher sustainable rent-to-income ratio — this is the Manhattan premium,
   * and it has to be EARNED rather than assumed.
   */
  /** Per class: a decade's memory of how short of space the city has been (-0.3 glut .. 1 fully short). */
  scarcity?: Record<BuiltClass, number>;
  /**
   * What developers believe rents are, as opposed to what they are. Adaptive
   * and lagging, so a run of rising rents gets extrapolated into pro formas —
   * which is what actually causes overbuilding in every real cycle.
   */
  rentExp?: Record<BuiltClass, number>;
  /** The price level `rentExp` was last stated at (market.ts: the belief is formed on real rent). */
  rentExpCpi?: number;
  /**
   * @deprecated Read by nothing and no longer written (2026-11-28): the exit
   * cap a developer underwrites is the market's cap, `capRate` (market.ts,
   * "THE EXIT CAP A DEVELOPER UNDERWRITES IS THE MARKET'S CAP"). It was a
   * four-year memory of the cap; old saves keep the field, and it is ignored.
   */
  capExp?: Record<BuiltClass, number>;
  /** The market's construction advance on a standard scheme this month, the memory of it sponsors are used to, and the month it was read (dev.ts equityStretch). */
  ltcNow?: number;
  ltcUsual?: number;
  ltcUsualM?: number;
  /**
   * THE REDEVELOPMENT QUEUE, per use (value.ts `refreshLandQueue`). A land
   * residual is what the lot is worth if its building could be delivered and
   * absorbed now; a town absorbs only so much space a year, so each lot waits
   * behind every better site. `psf` descending, `ahead` the floor area (sf) of
   * sites with a higher residual, `absYr` the class's measured throughput
   * (sf/yr), `r` the yield the wait is discounted at.
   */
  /**
   * WHAT TENANTS ARE PAYING ACROSS THE ROLL, real (opening dollars): effective
   * rent rolled at the class's lease-turnover speed (AFFORD_ROLL), leases
   * carrying the price level. The rent a firm deciding to relocate is
   * actually paying — not this month's quote on space it does not occupy.
   */
  inPlaceReal?: Record<BuiltClass, number>;
  /** The opening effective rent — the parity the demand side's price argument is measured against. */
  effAnchor?: Record<BuiltClass, number>;
  /** The land market's level, $/sf of land (mean model price over the queue's yearly sample). */
  landMkt?: number;
  /** What owners BELIEVE that level is — it learns the market at appraisal-smoothing speed. */
  landBelief?: number;
  landQueue?: Partial<Record<BuiltClass, { psf: number[]; ahead: number[]; total: number; absYr: number; r: number }>>;
  /** The previous year's queue measurement, and how far the current one has glided in (value.ts queueFactor). */
  landQueuePrev?: Partial<Record<BuiltClass, { psf: number[]; ahead: number[]; total: number; absYr: number; r: number }>>;
  landQueueW?: number;
  /**
   * THE TOWN'S OWN MEASURED PROPERTY VOLATILITY, by class: the standard
   * deviation of the twelve-month change in log value (effective rent over
   * the cap rate) across the trailing ten years of the tape. Measured once a
   * year (market.ts measurePropertyVol); the land option (value.ts) reads it as
   * sigma. Absent until the town has two years of its own record.
   */
  landSigma?: Record<BuiltClass, number>;
  /** The same tape's mean twelve-month log change by class: the measured drift of property values (market.ts measurePropertyVol). */
  landDrift?: Record<BuiltClass, number>;
  /** sf-weighted mean vintage factor, same job for the quality tilt. */
  vintageMean?: number;
  costIdx: number; // construction & operating cost inflation
  /** This town's dollars against the reference table, drawn per seed at the opening (market.ts). */
  priceLevel?: number;
  /** THE FOR-SALE HOUSING MARKET (region map, homes.ts / homeprice.ts): the going new-house $/sf and each plat's sell-out. */
  homes?: import("./homeprice").HomeMarket;
  /** New houses closed on the plats (homes.ts), and the town's occupied flats when the first one closed: each house is a household no longer renting a flat. */
  newHomes?: number;
  newHomesRef?: number;
  /** Population growth over the last twelve months (homes.ts), the household growth the new-house demand reads. */
  homesG12?: number;
  /** Bumped whenever `homes` is rewritten, so the land memo (value.ts LAND_SCALARS) never serves a stale lot price. */
  homesStamp?: number;
  /**
   * THE LAND DEVELOPER'S BID FOR A FARM TRACT, $/sf (growth.ts): what a
   * subdivision on it is worth today net of the board, the streets and the
   * sell-out, at the market's median developer. The land read prices a tract
   * at the larger of this and its farm-use value. Rewritten each quarter.
   */
  tractBid?: Record<string, number>;
  /** The same bids as appraised: re-marked each January, or at a tract's first bid (growth.ts). What a farm is marked and asked at. */
  tractMark?: Record<string, number>;
  /** Bumped whenever `tractBid` is rewritten (value.ts LAND_SCALARS). */
  growthStamp?: number;
  /** Real construction cost at the opening — the mainland's real rent anchor (`locEff`). */
  costAnchorReal?: number;
  /** Island-vs-mainland location choice per class, smoothed at lease rollover (market.ts). */
  locEff?: Record<BuiltClass, number>;
  // Sectors do not move together. Each class carries its own momentum, so
  // office can be in a bear market while sheds are the best trade in town —
  // which is the whole reason to hold more than one kind of building.
  sectorMom: Record<BuiltClass, number>;
  // WHAT THE TENANTS DO FOR A LIVING.
  //
  // The classes have had their own cycles for a while. The INDUSTRIES inside
  // them did not — ten sectors existed and the engine read them exactly twice,
  // both times to copy a name onto a lease. So a rent roll seventy per cent
  // let to finance was not a bet on finance, a tech bust took nobody with it,
  // and concentration was a word with no mechanism behind it.
  //
  // Each industry now runs its own boom / steady / bust clock on its own
  // volatility — tech and media swing hard, insurance and medical barely move
  // — independent of the asset class that houses them. An office building let
  // to five law firms and one let to five startups are different assets, and
  // this is the difference.
  industryMom?: Record<Sector, number>;
  /** Each trade's monthly employment growth rolled over five years: what its momentum is read against (market.ts tickIndustryCycle). */
  indTrend?: Partial<Record<Sector, number>>;
  industryPhase?: Record<Sector, "boom" | "steady" | "bust">;
  industryPhaseM?: Record<Sector, number>;
  // ---------------------------------------------------------------------
  // AND THE LEVEL THE CYCLE RIDES ON. See swans.ts.
  //
  // Everything above this line is a CYCLE: it turns, it comes back, and its
  // long-run mean is the number it started at. A city's actual history is not
  // made of cycles. Kodak leaving Rochester was not a bust in imaging, it was
  // a permanent restatement of how much imaging Rochester holds, and it did
  // not reverse when the next expansion arrived. So the trade level and the
  // use level are separate terms, they only ever move on an event, and they
  // never revert. `swanTradeRef` is a two-year memory of what normal was,
  // which is what turns a moving level into felt distress and — crucially —
  // what lets the distress END while the level stays where the event put it.
  /** how much of each trade this city holds, 1.0 at the opening; never reverts */
  swanTrade?: Record<Sector, number>;
  /** where each trade level is heading, and the months left to get there */
  swanTradeTo?: Record<Sector, number>;
  swanTradeM?: Record<Sector, number>;
  /** a two-year memory of each trade's level: the yardstick distress is felt against */
  swanTradeRef?: Record<Sector, number>;
  /** how much of each kind of space this city wants, 1.0 at the opening; never reverts */
  swanUse?: Record<BuiltClass, number>;
  swanUseTo?: Record<BuiltClass, number>;
  swanUseM?: Record<BuiltClass, number>;
  /** this month's employment consequence of the trade levels moving, as a drift */
  swanJobDrift?: number;
  /**
   * HOW BIG THIS TOWN IS AT MONTH ZERO — jobs and people, derived from the
   * buildings actually standing on the map rather than asserted.
   *
   * These were the constants 132,000 and 240,000, written into `initEcon` and
   * into four other expressions, and they did not move when the map did: a
   * 393-lot Hamlet and a 5,897-lot Great City both told the player they had
   * 240,000 residents. On a Hamlet that works out at about ten square feet of
   * office space per office job.
   *
   * `jobs0` is the stock divided by the same square-feet-per-worker the demand
   * model uses, so the two agree about what an office building is for. `pop0`
   * follows from it through the participation rate and the opening
   * unemployment, which is the relationship the old pair already encoded —
   * 132,000 / 0.948 / 0.58 = 240,069 — except that it was solved by hand once
   * and then frozen. Everything downstream runs on INDEXES against these, so
   * the dynamics are unchanged and only the levels now describe the town.
   */
  /** The year of the US record this town opened in, and its natural rate of unemployment (opening.ts). */
  openYear?: number;
  uStar?: number;
  jobs0?: number;
  pop0?: number;
  /**
   * THE TOWN'S MIX OF TRADED INDUSTRIES (city plan 19): each industry's
   * location quotient against the nation, by INDUSTRY_IDS index (1 for the
   * local-serving ones and for towns cut before plan 19). Firms' industries,
   * new firms and the off-map sample are drawn on it (economy.ts `assign`,
   * streetRolls.ts `indOfTrade`, `openingOffMap`).
   */
  townLQ?: number[];
  /**
   * INDUSTRIAL SHARE OF EMPLOYMENT, indexed to 1.0 at game start.
   *
   * Shed demand used to track total `jobIdx`. That is the wrong wire: total
   * employment rises with the city while manufacturing's SHARE of employment
   * (and of floor space) falls secularly. Measured before this field existed,
   * industrial vacancy sat on its frictional floor most months and
   * `AFFORD_BAND`'s lower rail was load-bearing for the class — CLAUDE.md fake
   * #5. See `INDUST_COMP_MONTH` in market.ts for the historical sizing.
   *
   * Optional so an old save loads at 1.0 and then declines from the month it
   * is opened, which is the least surprising migration.
   */
  industComp?: number;
  /**
   * SECULAR DEMAND ERAS, PER CLASS — the slow tide under the business cycle.
   *
   * `industComp` above was one era of history hardcoded into all of them: the
   * 1970-2010 manufacturing exodus, applied to every seed, always downward —
   * the same cities that lost their factories then saw sheds become the
   * best-performing class in the country from 2015 (e-commerce logistics). A
   * secular share that can only fall is a permanent thumb on one class.
   *
   * Each class now carries a compounding demand-composition index (`idx`, a
   * multiplier on its demand driver) whose annual `drift` re-rolls every one
   * to two decades from a class-specific menu of real eras: deindustrialization
   * and the logistics boom for sheds, the e-commerce erosion and the high-street
   * decades for shopfronts, densification and the telework thinning for desks,
   * household-formation waves for flats. Which eras a half-century gets is the
   * seed's own draw — so which class a RUN favours differs per run, which is
   * the point.
   */
  secular?: Record<BuiltClass, { idx: number; drift: number; leftM: number }>;
  /**
   * WHAT SHARE OF THE CITY'S PAYROLL EACH TRADE IS. Published by the demand
   * model, which is the only thing that knows: a trade's size is its affinity
   * for the classes this particular city actually built, so a warehouse town
   * and a banking town do not have the same ten shares. Shares sum to 1.
   *
   * Two places used to assume a flat tenth each, and one of them said so in a
   * comment that gave the reason as "nothing anywhere weights one trade above
   * another" — which was not true when it was written. `TRADE_AFFINITY` in
   * demand.ts weights every trade by building class and `EMP_CONC` raises the
   * result to the 2.2, so the spread is structural and large.
   */
  sectorShare?: Partial<Record<Sector, number>>;
  // Everything the rest of the market is building, by class, in square feet.
  // Starts respond to profit; deliveries land ~30 months later and take the
  // rent with them. This is the supply half of the cycle, and without it a
  // boom never ends of its own accord.
  pipeline: Record<BuiltClass, number>;
  starts: Record<BuiltClass, number>;
  supplyPress?: Partial<Record<BuiltClass, number>>;
  /**
   * P97 site-level underwriting appetite by class, refreshed annually from
   * actual vacant parcels. P97 is the expected best site in the 36-lot sample
   * the city examines for each crane (36/37 ≈ 97th percentile).
   */
  sitePencil?: Record<BuiltClass, number>;
  /** P97 development hurdle over the vacant sites sampled each year, clearing
   *  or not (dev.ts refreshDevelopmentFeasibility). Missing for a use no
   *  vacant site permits. */
  siteHurdle?: Partial<Record<BuiltClass, number>>;
  /** Loan index at the opening, the reference for tenure choice (market.ts). */
  tenureRef?: number;
  // THE PIPELINE AS A QUEUE, not a number. Every start is a cohort with a
  // month it will deliver in, so the game can answer the question every
  // developer actually asks — "what is coming, and when" — instead of only
  // "how much is out there somewhere". This is what makes the supply side
  // legible: you can see the wave before it lands on you.
  cohorts?: Record<BuiltClass, { m: number; sf: number; bbl?: string }[]>;
  /**
   * THE AUTHORITATIVE CONSTRUCTION QUEUE. One row per physical project, with
   * every use leg and one delivery date. `cohorts` and `pipeline` are derived
   * views retained for charts and old saves; starts write here through
   * engine/supply.ts.
   */
  deliveryQueue?: SupplyProject[];
  /**
   * SQUARE FEET THE SPACE MARKET HAS ASKED FOR AND THE MAP HAS NOT YET BUILT.
   *
   * The economy used to decide how much the city should build and drop it
   * straight into an anonymous cohort queue, while the map placed buildings by
   * a completely separate rule. Over fifty years the market grew the city 60%
   * and the map gained four buildings — twenty-eight times more floor area
   * existed in the rents than on the ground.
   *
   * Now it is a debt the map owes, worked off lot by lot. A burst of demand is
   * followed by a burst of cranes and then a quiet stretch, which is also how
   * a real pipeline behaves.
   */
  startOwed?: Record<BuiltClass, number>;
  /**
   * Working capital for anonymous merchant construction. Named rivals fund
   * jobs from their own cash; unclaimed city jobs draw from this pool and
   * orphan when it cannot carry the month's spend. Replenished each month in
   * `fundJobs` from city employment and credit conditions.
   */
  cityBuildCash?: number;
  /**
   * One-line causal read for the latest material asking-rent move per class —
   * vacancy pressure, income anchor, jobs, or supply. Written by `tickEcon`
   * and shown on the Economy class cards.
   */
  rentWhy?: Partial<Record<BuiltClass, string>>;
  /**
   * WHAT HAS BEEN DECIDED ON BUT CANNOT BE DUG YET.
   *
   * `startOwed` is the order book a crane can actually be pointed at. It used
   * to be written the same month the space market decided it wanted the space,
   * and `tickCityGrowth` spent it that same month — so the entire distance
   * between "this city needs four hundred thousand feet of office" and a hole
   * in the ground was zero. Measured, that is exactly what `pnpm leadlag` saw:
   * `orders -> breaks` came out CONTEMPORANEOUS, and negative once the draining
   * of the book was accounted for, against a leg that should run 0-18 months.
   *
   * A decision to build is not a groundbreak. Site control, design, entitlement
   * and a construction lender take six to eighteen months on a by-right
   * commercial project in the United States, and considerably longer where the
   * approval is discretionary. That is the queue this holds: dated orders that
   * mature into `startOwed` when their pre-development is done. Same idiom as
   * `cohorts`, one stage earlier in the pipeline.
   */
  entitling?: Record<BuiltClass, { m: number; sf: number }[]>;
  /**
   * GROUND BROKEN SINCE THE LAST MONTHLY TICK, by class: every start, whoever
   * decided it, added the day its hole is dug (supply.ts queueSupplyProject).
   * `starts` is this, read and zeroed once a month (market.ts). The
   * `entitling` queue above is no longer written: nothing orders space from
   * the top any more (FORMULA_LEDGER #27).
   */
  brokeMonth?: Record<BuiltClass, number>;
  /** Square feet the town's developers committed to since the last tick (dev.ts developerLook). */
  decidedMonth?: Record<BuiltClass, number>;
  /**
   * THE PLANS ON FILE (step 7 PR 7.06): square feet of schemes decided and
   * not yet started, by lead class, as the month's public record shows them
   * (dev.ts syncFiledPlans: the town's `cityPlans` plus an open offering of
   * the player's). `filedAt` the same by lot, so a study can leave its own
   * scheme out; `planRho` the share of resolved plans that started over the
   * trailing lead window (1 before any resolved); `planOutcomes` that window.
   */
  filed?: Record<BuiltClass, number>;
  filedAt?: Record<string, Partial<Record<BuiltClass, number>>>;
  /** Bumped whenever `filedAt` is rewritten, so a land memo keyed on the market sees a lot's own filing change. */
  filedStamp?: number;
  planRho?: Record<BuiltClass, number>;
  planOutcomes?: { m: number; k: BuiltClass; started: boolean }[];
  /** Last month's committed square feet by class — the order series a report reads. */
  decided?: Record<BuiltClass, number>;
  completions12?: Record<BuiltClass, number>;   // trailing 12-month deliveries
  // THE MONETARY ERA. The loan index used to mean-revert at 0.03/month toward
  // a phase target between 5.0 and 7.0, clamped to 4.2-9.2 — so over a whole
  // century it never left a two-point band and rates were, in practice, a
  // constant. Real money does not behave like that: there are decades of cheap
  // money and decades of dear money, and the cycle rides ON TOP of whichever
  // era you happen to be in. rateRegime is that era; the phase supplies only a
  // deviation from it.
  rateRegime?: number;    // the secular level of money
  rateAimTo?: number;     // where the era is heading
  rateAimM?: number;      // month the era next re-rolls
  // Capital availability, 1 = normal. In a crunch this falls, spreads widen,
  // lenders size smaller, and cap rates gap out — independent of the index.
  // What month it is. The space market needs the calendar to tell a building
  // that opened last year from one that opened in 1928.
  m?: number;
  creditIdx: number;
  /** The credit index averaged over the trailing decade (market.ts, monthly EMA): what lenders read as an ordinary year (debt.ts underwritingStandards). */
  creditIdxMean?: number;
  // The demand driver behind leasing velocity.
  employIdx: number;
  // THE SPACE MARKET, class by class. Stock is every square foot standing;
  // occupied is every square foot with a tenant in it; their ratio is the
  // citywide vacancy that decides which side of the table has the leverage.
  // Employment pulls occupancy up, deliveries push vacancy up, and rents move
  // on the GAP between vacancy and its natural rate — the classic four-
  // quadrant model, run monthly.
  stock: Record<BuiltClass, number>;
  // what was standing on day one — the anchor the demand target is measured
  // against, so a century of building does not drag the target along with it
  baseStock?: Record<BuiltClass, number>;
  /** The regional stock beyond the island's mapped buildings, by class (rentable sf). */
  offMapSf?: Record<BuiltClass, number>;
  occupied: Record<BuiltClass, number>;
  /** The player's own occupied sf by class, as last reconciled into `occupied` — see playerSpace in sim.ts. */
  playerOcc?: Record<BuiltClass, number>;
  /** This month's count, set before tickEcon: occupied and rentable sf in the player's standing buildings. */
  playerNow?: { occ: Record<BuiltClass, number>; sf: Record<BuiltClass, number>; band?: Record<BuiltClass, { sf: number[]; occ: number[] }> };
  /** Vacancy of the space the player does not own — what the market reads a building it does not own against (market.ts). */
  streetVac?: Record<BuiltClass, number>;
  /**
   * THE STREET'S SPACE MARKET BY QUALITY SCORE (TENANT_TIERS_PLAN.md), in ten
   * ten-point bands of `overallScore`: stock and occupied (summing to the
   * street's), the market's rent swing in each band, and `prem` — the band's
   * own average static rent premium (location, plate, condition, spec) over
   * the class, measured off its buildings once a year. Bookkeeping: tenants
   * and buildings carry exact scores and every reader interpolates.
   */
  bands?: Record<BuiltClass, { stock: number[]; occ: number[]; rent: number[]; prem: number[]; m?: number; /** each swing as far as its evidence is believed (bands.ts `believe`); what rents read. Absent: `rent`. */ read?: number[] }>;
  /** Each band's share of the street's stock, and its static premium, measured off the buildings once a year. */
  bandStamp?: Record<BuiltClass, { share: number[]; prem: number[]; mean?: number }>;
  tierCtx?: { month: number; vintage: Partial<Record<BuiltClass, number>> };
  /**
   * New floor that has been delivered but is not yet a suite — marketing,
   * demise, fit-out. Occupied cannot eat it and the looking pool cannot
   * count it as housable. Optional so a save from before this field loads
   * with nothing in lease-up, which is the old picture of standing stock.
   */
  darkSf?: Record<BuiltClass, number>;
  cityVac: Record<BuiltClass, number>;
  /**
   * The pre-history's space market, month by month (regime.ts vacMultOf):
   * vacancy as a multiple of natural on each month's trailing three years of
   * unemployment, oldest first, the last entry month -1. Read once, by the
   * opening pipeline (dev.ts seedOpeningPipeline), so a frame already
   * standing was decided on the market of the month it was decided in; then
   * dropped.
   */
  preVacMult?: number[];
  /**
   * Month the "vacancy up 2pp YoY" broker tell last fired. Debounces the news
   * line so a long soft market does not spam the paper every month.
   */
  vacTellM?: number;
  absorb12: Record<BuiltClass, number>;   // trailing 12-month net absorption, sf
  // EACH CLASS HAS ITS OWN CYCLE. sectorMom was an AR walk with a +/-0.02 cap
  // and noise so small it sat at a tenth of that forever — the classes moved
  // together, as one market wearing four labels. Now every class runs an
  // explicit boom / steady / bust clock of its own, so office can be three
  // years into a bust while apartments are booming, which is the ordinary
  // condition of a real property market.
  sectorPhase?: Record<BuiltClass, "boom" | "steady" | "bust">;
  sectorPhaseM?: Record<BuiltClass, number>;   // months left in it
  history: EconHistoryPoint[];
}

// One year of the ledger: every dollar in or out, bucketed. The Books page
// renders these; actions and the tick both write into the current year.
export interface BooksYear {
  yr: number;       // 0-based game year
  noi: number;      // property NOI collected (pre-debt)
  debtSvc: number;  // interest, scheduled amortisation, fees, prepayment penalties, cap premiums — never a prepayment of principal (that is `borrowed`, signed)
  leasing: number;  // TI and leasing commissions, including the 6% an exclusive takes
  capex: number;    // programs, renovations, make-ready turns
  dev: number;      // development equity, construction interest, overruns
  taxes: number;    // income + capital gains + property (property is inside NOI)
  bought: number;   // equity out the door on acquisitions
  sold: number;     // net proceeds in from dispositions
  ga: number;       // firm overhead — asset management, accounting, legal
  interest: number; // what the bank paid you on idle cash — never property income
  /**
   * NET principal through cash, SIGNED: + new mortgage / facility principal
   * drawn into the account (cash-out refinance, facility proceeds above the
   * mortgages they repay, construction and reserve draws), − principal repaid
   * from it ahead of schedule (covenant cures, paydowns, payoffs, refinance
   * paydowns, facility releases). A balance-sheet move, not income or expense:
   * the Books page showed a $746K covenant cure as "Debt service" on a $1.52M
   * loan before prepayments came here (playtest 2026-11-27, F1). Scheduled
   * amortisation inside the monthly payment stays in `debtSvc`, the P&I
   * presentation. Write it through `logPrincipal`.
   */
  borrowed?: number;
  /**
   * LP capital called into the fund vehicle — equity IN, not income.
   * See fund.ts; conserve tracks this with `lpDistributed` against
   * Δ(cash + fund.cash).
   */
  lpCalled?: number;
  /**
   * Distributions to LPs from the vehicle — equity OUT, not expense.
   */
  lpDistributed?: number;
  /**
   * Fees the sponsor earns from its own syndicates — the development fee over
   * construction and the asset-management fee (syndicate.ts). Income to the
   * firm; the same dollars are a cost on the deal's deed, which its investors
   * fund their share of.
   */
  fees?: number;
}

/**
 * THE INCOME STATEMENT, ON AN ACCRUAL BASIS — what the firm EARNED, as against
 * BooksYear, which is what moved through the bank account. Principal, equity
 * in and out, acquisitions and debt draws are not income or expense and never
 * appear here; interest accrues on what is owed, depreciation is the tax
 * return's own figure, and a sale shows its gain over the depreciated basis
 * rather than its proceeds.
 *
 * Consolidated the way the balance sheet is (`buildBalanceSheet`): deeds the
 * firm holds itself at 100%, with a JV partner's share taken out on its own
 * line, and the fund vehicle's deeds not at all — those are the LPs' income
 * and reach the sponsor through the fund. Ledger lines are fed from the same
 * `logBooks` call as the cash books, so the two statements can never disagree
 * about a cheque; they disagree only where accrual and cash honestly differ.
 */
export interface PnlYear {
  yr: number;
  /** Effective gross income — rent, recoveries and other income actually billed. */
  rev: number;
  /** Booked NOI on the same deeds. Property operating cost is `rev - noi`. */
  noi: number;
  leasing: number;
  capex: number;
  ga: number;
  /** Interest earned on idle cash, and the interest the fund pays on the sponsor's advances to it (types.ts repayAdvance). */
  intInc: number;
  /** Interest accrued on mortgages, mezzanine, the facility and the line. */
  intExp: number;
  /** Straight-line depreciation — accrued at last January's rate, trued to the return at close. */
  depr: number;
  /** True once January has replaced the accrual with the year's actual return figure. */
  deprFinal?: boolean;
  /** JV partners' share of income before depreciation (NOI less interest). */
  jv: number;
  /** Fee income from the sponsor's syndicates (development and asset management). */
  fees?: number;
  /** Income and capital-gains tax paid in the year. */
  taxes: number;
}

/** Same flow buckets as BooksYear, stamped once per game month for the monthly statement. */
export interface BooksMonth {
  m: number;
  noi: number;
  debtSvc: number;
  leasing: number;
  capex: number;
  dev: number;
  taxes: number;
  bought: number;
  sold: number;
  ga: number;
  interest: number;
  borrowed?: number;
  lpCalled?: number;
  lpDistributed?: number;
  fees?: number;
}

/**
 * A December close of the balance sheet. Enough to re-open last year's sheet
 * without keeping every deed's rent roll forever.
 */
export interface BalanceSnapshot {
  m: number;
  cash: number;
  deposits: number;
  propGross: number;
  mortgages: number;
  landOnly: number;
  bldgCount: number;
  landCount: number;
  byClass: Record<string, { n: number; gross: number; debt: number }>;
  cip: number;
  cipDebt: number;
  cipN: number;
  notesVal: number;
  noteCount: number;
  locBal: number;
  locLim: number;
  facility: number;
  /** The sponsor's interest in a live fund (co-invest + promote at NAV); its deeds are not in propGross. */
  fundInterest?: number;
  fundDeeds?: number;
  /** Mezzanine balances — junior paper against the deeds. */
  mezz?: number;
  /** JV partners' share of the equity in deeds you hold with a partner. */
  partners?: number;
  totalAssets: number;
  totalLiab: number;
  equity: number;
  nwEngine: number;
  rate: number;
}

export interface Exit {
  bbl: string;
  address: string;
  boughtM: number;
  soldM: number;
  price: number;
  basis: number;
  gain: number;
  forced?: boolean;
  /**
   * THE EQUITY SIDE OF THE DEED, from its own cash ledger (`GameState.deedCf`).
   * Levered and BEFORE TAX: every dollar the owner put into this building
   * (equity at closing, leasing, capex, development, debt service, paydowns)
   * against every dollar it handed back (NOI, refinance draws, net sale
   * proceeds). Absent when the deed has no complete ledger — a holding bought
   * before the ledger existed, one acquired through a note or a package, or
   * one whose financing was pooled with other deeds — because a partial
   * ledger would print a wrong number rather than no number.
   */
  equityIn?: number;
  equityOut?: number;
  /** Annualised levered pre-tax IRR, (1+r)^12-1 on monthly flows. null = did not solve. */
  irr?: number | null;
  /**
   * What the deal was underwritten to return when it was committed to (the
   * deed ledger's `plan`): the "projected" column of a track-record sheet,
   * which investors judge the realised IRR against (reputation.ts).
   */
  planIrr?: number;
}

/**
 * One deed's equity cash, from the owner's side: positive back to the owner,
 * negative put in. Pre-tax and levered.
 */
export interface DeedLedger {
  /**
   * Flat pairs [month, signedCash, month, signedCash, ...], one pair per month
   * with any flow. Flat rather than [m, v][] because the whole state is
   * deep-cloned on every action and a numeric array clones far cheaper.
   */
  cf: number[];
  /**
   * The month an ACQUISITION cheque (`bought`) first landed on this ledger.
   * A ledger without one never saw the equity that bought the deed — a deed
   * taken through a note, bought before the ledger existed, inherited — and
   * would print an equity multiple on a fraction of the story.
   */
  from?: number;
  /**
   * Part of this deed's cash is not attributable to it alone: financing
   * pooled with other deeds (the crossed facility), or an assemblage lot
   * whose own ledger was incomplete. Reports nothing rather than a wrong number.
   */
  pooled?: 1;
  /**
   * The deal's own underwriting at commitment: the projected levered IRR of
   * a groundbreaking (dev.ts projectedDevIrr), or the going-in yield of a
   * purchase. Copied onto the exit, where the investor reputation reads it.
   */
  plan?: { irr: number };
  /**
   * Opened at a mark, not at a cheque: a firm's deed held before its ledger
   * existed (rivalLedger.ts stampRivalLedgers) starts at −(mark − its loan).
   * Its multiple and IRR are shown; it is never trusted (step 9.14).
   */
  stamp?: 1;
  /**
   * THE DEED'S OPERATING LINES, AS RECEIVED (a firm's ledger; rivalLedger.ts
   * tagLedger): the NOI collected (`ni`, $, after property tax), the months it
   * was collected in (`nn`), and the capital and leasing spent on it (`ox`,
   * $), running totals since the ledger opened. What the building actually
   * paid its owner, unlevered: the post-acquisition review (dealReview.ts)
   * and the firm-IQ yardstick read them, never a model of the building.
   */
  ni?: number;
  nn?: number;
  ox?: number;
  /**
   * WHAT THE BUYER UNDERWROTE at the closing (dealReview.ts): [month,
   * first-year NOI after property tax, $/yr, on its own read, the class's
   * index in BUILT_CLASSES], the number the look-back sets the realised year
   * against; dropped once reviewed.
   */
  uw?: [number, number, number];
}

/**
 * A CLOSED DEED LEDGER, as a record keeps it: `in` every dollar the owner put
 * in, `out` every dollar back, `irr` the annualised levered pre-tax IRR (null
 * when it does not solve), `trusted` when an acquisition cheque opened the
 * ledger at or before the deed was bought and no cash was pooled with
 * another deed or stamped from a mark (closeDeedLedger's rule).
 */
export interface DeedResult { in: number; out: number; irr: number | null; trusted?: 1 }

/**
 * A black mark on the sponsor's record. Real estate is a small business at the
 * top: the same twenty lenders see every deal, and a foreclosure follows a
 * name around for a decade. This is how leverage acquires a memory — without
 * it, maximum leverage was a free option, because handing back a non-recourse
 * asset cost you the asset and nothing else.
 */
export interface SponsorEvent {
  m: number;
  kind: "forced" | "deficiency" | "seized" | "dpo";
  address: string;
  amount: number;      // the hole left behind, if any
}

/**
 * A competing firm. Aggregate balance sheet, real portfolio — enough to bid
 * against you, to overreach, and to fail, without carrying a rent roll and a
 * loan stack for every building in town.
 */
export interface Rival {
  /**
   * THE BOOK'S APPRAISALS (rivals.ts appraiseBooks): each asset's value as of
   * its last appraisal, the month it was struck, and the building it was
   * struck on (`k`: class, size, grade). Struck on January 1st, and the month
   * an asset is bought, delivered or changed; a sale, a refinance, a maturity
   * or a deed in lieu orders a fresh one (markAsset `fresh`). Absent on older
   * saves: the book then marks to market until its first January.
   */
  marks?: Record<string, { v: number; m: number; k: string }>;
  /** When a mandate sale on each deed first fell due and was put off for a dislocated market (rivals.ts sellerCanWait). */
  mandateDueM?: Record<string, number>;
  /**
   * THE FIRM'S SHEET — COMPETITORS_PLAN.md §2. Absent on the legacy roster and
   * on saves written before it: those firms act on their style row exactly as
   * before (`paramsOf` in rivals.ts).
   */
  /**
   * WHAT THE FIRM IS — its mandate, edge, outlook and people
   * (COMPETITORS_DATA_MODEL.md; firmMind.ts). Founded the first time the firm
   * is seen; absent on saves written before it (ensureMinds founds it).
   */
  mind?: import("./firmMind").FirmMind;
  /**
   * WHOSE MONEY IT RUNS ON: the kind of money it was founded as (step 10.25).
   * An old save's is set on load from what it was cast as (save.ts stripOldFirmFields).
   */
  capital?: import("./firmMind").CapitalSource;
  /** The classes its mandate may own, when the opening set them (a REIT's sector, an operator's line). Absent: its kind of money's plans decide. */
  classes?: BuiltClass[];
  /** The district its book is thickest in — home turf. */
  home?: string;
  /** Year-end net equity, [year index, equity] — the race chart's line. */
  eqHist?: [number, number][];
  /** THE FIRM RECORD (firmRecord.ts, step 9): its partners' flows and a chain-linked return net of them. Opened lazily; absent on older saves. */
  record?: import("./firmRecord").FirmRecord;
  /** ITS FORECAST RECORD (forecastRecord.ts, step 9 PR 9.04): its raw own growth views and the street's, scored a year on. Read only; opened when it first holds a class. */
  fc?: import("./forecastRecord").ForecastRecord;
  /** ITS LEASING RECORD (letRecord.ts, step 9 PR 9.07): its own lettings' months dark, rent and flats' pace against the market's, the source of its leasing edge. */
  letRec?: import("./letRecord").LetRecord;
  /** Month the firm stopped being a firm and its family kept the buildings. */
  retiredM?: number;
  /** The competitor that bought this firm whole (COMPETITORS_PLAN.md #25). */
  takenOverBy?: string;
  /**
   * LP CAPITAL COMMITTED AND NOT YET CALLED — the young fund's cushion.
   * Set once at the raise (30-50% of the first close, drawn per fund),
   * burned by capital calls, never refilled. Absent on the opening roster
   * and on saves written before it existed: both mean a fully-invested
   * vehicle, which is what the old model assumed for everybody.
   */
  uncalled?: number;
  /** Commitments of the firm's latest fund (its first close, or its last successor fund). */
  fundSize?: number;
  /** Month the latest successor fund closed; its investment period runs from here (else bornM). */
  fundM?: number;
  /**
   * THE FUND'S DEPLOYMENT LEDGER: the firm's own equity written into
   * buildings since its latest fund closed — purchase equity and closing,
   * a job's day-one equity and its later equity draws, a frame or an auction
   * lot bought — net of any deal partner's share. Reset to 0 at each fund
   * close; never reduced by a sale (`basis` is not a ledger: it falls on
   * every sale, rivals.ts). What the LPs read at their review
   * (fund.ts deploymentPace), as they read the player's fund. Only vehicles
   * raised on this street (`uncalled` set) keep it.
   */
  fundDeployed?: number;
  /** The month the LPs voted the latest fund's investment period off (FUND_LP_REVIEW_M); unset while it runs its course. */
  fundEndM?: number;
  /**
   * THE FUND THAT BOUGHT EACH DEED, by its vintage (firmMind.ts deedVintageM,
   * step 6.05): pinned on the old fund's deeds when a successor fund closes
   * (rivals.ts closeSponsorFund), and on the opening roster's book at its
   * backdated vintage. A deed with no entry is the current fund's. Cleared
   * when the deed leaves (forgetDeed).
   */
  deedFundM?: Record<string, number>;
  /** How many funds the firm has raised on this street (1 when unset). */
  funds?: number;
  /**
   * A SPONSOR'S SUCCESSOR FUND ON THE ROAD (rivals.ts maybeSuccessorFunds):
   * the month it launched and the size it went out for. It closes RAISE_M
   * months after launch, sized by what the pools hold then, or fails; one
   * raise at a time.
   */
  fundRaise?: { m: number; target: number };
  /**
   * THE DEALS ITS ACQUISITION TEAM TOOK ON in the last twelve months (rivals.ts
   * noteDeal, teamLoad): the month of each deed and the month the team is done
   * with it — DEAL_WORK_M for a single deal, longer for a package's deeds
   * (notePackage). A deed sold since still counts: the work was done.
   */
  deals?: { m: number; to: number; bbl: string }[];
  /**
   * THE ACQUISITION TEAM IT HAS (rivals.ts sizeTeam, step 6.08): what its
   * plan called for (teamOf) when it was last staffed — at founding, each
   * January and at a fund close. `acq` professionals, `N` closings a year,
   * `slots` deals at once, `L` opportunities looked at a month, `sizedM` the
   * month it was staffed. Growth between Januarys waits for January: the
   * hiring lag. Sheeted firms only; a save without it is staffed at its next
   * month's tick (ensureTeams) and read as its plan calls for until then.
   */
  team?: { acq: number; N: number; slots: number; L: number; am?: number; sizedM: number };
  /** the surplus, $, of the best tape pursuit it let go at review month `m` for want of a place (firmDeals.ts forgoneOf). Private. */
  forgone?: { m: number; v: number };
  /**
   * ITS TEAM'S LOOKS AT THE TAPE (propmarket.ts tapeLook, step 6.25): the
   * month they were planned, the looks used, the listings planned and not yet
   * looked at (napkin order), and every listing it has underwritten with the
   * ask it saw (sticky until the ask is cut or the listing leaves).
   */
  looks?: { m: number; used: number; plan: string[]; seen: Record<string, number> };
  /**
   * WHEN EACH OF ITS SITES WAS LAST BEFORE ITS COMMITTEE, by BBL (rivals.ts
   * reviewOwnSites, step 6.16): a lot or a building it could clear is
   * reviewed a year after it arrived or was last reviewed. A save without it
   * reads the arrival month (heldSince), or the firm's founding.
   */
  lastReviewM?: Record<string, number>;
  /** The land market's scheme for each of its lots at the last review (siteKey): a new scheme is a review event. */
  siteScheme?: Record<string, string>;
  /**
   * A BUILDING IT REPOSITIONED, by BBL (rivals.ts repositionDeed, step 6.19):
   * the condition the work left it in (`q`, condIdx at completion `m`) and the
   * book's condition then (`c0`), so the deed wears and is kept up with the
   * book from there (q + condIdx - c0); `grade` is that read, refreshed each
   * month (tickAssetManagement). assetGrade reads it before the firm-wide
   * notch; a save without it uses the notch.
   */
  cond?: Record<string, { grade: Condition; m: number; q: number; c0: number }>;
  /** Repositioning work under way, by BBL: the condIdx it delivers and the month it is done (the programmes run one after another, as the player's do). */
  works?: Record<string, { q: number; doneM: number; cost: number }>;
  /** The pool year it last drew its own money in (rivals.ts maybeSuccessorFunds: a core fund's, a REIT's or a family's allocation, once a year). */
  ownYr?: number;
  /** Raised abroad in a capital wave (blackswans.ts); `homeBy` is when its investors called it home and its book goes to the tape. */
  wave?: boolean;
  homeBy?: number;
  /**
   * When each deed arrived, by BBL. The hold clock: a private-equity fund on
   * an IRR mandate and a family office holding for a generation both own
   * buildings, and the only thing that distinguishes them is this number.
   */
  heldSince?: Record<string, number>;
  /** Delivery month of buildings this firm constructed, for merchant exits. */
  deliveredM?: Record<string, number>;
  /**
   * THE DEAL INVESTORS IN A JOB, by BBL — a deal-by-deal sponsor (merchant
   * builder, developer) syndicates each job's equity: the firm writes its
   * co-invest (`SPONSOR_COINVEST`) and outside investors write the rest. `lp`
   * and `gp` are dollars contributed, `m` the month the partnership closed.
   * The investors are paid out of the deed's sale proceeds through the pref
   * and promote (`jvLpTake`, rivals.ts); a deed that leaves any other way
   * (foreclosure, a deed in lieu, an orphaned frame) takes their equity with
   * it, which is what happens to deal equity in life. `mw` is the month the
   * investors' money went in, weighted by the cheques (later draws move it);
   * `pitch` the net IRR the offering promised them, `g` the sponsor's share
   * of each cheque, fixed at the deal's formation (rivals.ts jvFund).
   * `committed` is what the investors signed for at the formation, out of the
   * town's investor pool and the firm's own network (rivals.ts formJv), and
   * `src` who signed it, by source; later cheques call on it and stop there.
   * Both are absent on a deal formed before the pool was read (uncapped).
   */
  jvs?: Record<string, { lp: number; gp: number; m: number; mw?: number; pitch?: number; g?: number; committed?: number; src?: Partial<Record<import("./investors").InvestorSource, number>> }>;
  /**
   * THE FIRM'S OWN NETWORK — the people who know its founders, what they
   * would put into its deals in total (the player's `ffNetwork`, the same
   * rule: rivals.ts firmNetwork). Sized at first use.
   */
  ffNet?: { cap: number };
  /**
   * THE FIRM'S REALISED DEALS, the last thirty years of them (reputation.ts
   * reads them as the firm's record; CAPITAL_RAISING_PLAN.md §3.4 "same
   * formula, same record"). One row a deed that left the book: `eq` the
   * equity in it, `m` the month; `mult` what came back where the street can
   * see it (the deal investors' multiple on a syndicated deed, `lp`; 0 on a
   * deed lost to its lender); `forced` an own-money sale made while the firm
   * was in trouble (rivals.ts noteRealised); on a syndicated deed, `irr` the
   * investors' realised IRR and `pitch` the net IRR they were offered.
   */
  realised?: { m: number; eq: number; mult?: number; lp?: boolean; forced?: boolean; irr?: number; pitch?: number; deedCf?: DeedResult }[];
  /**
   * THE FIRM'S PER-DEED EQUITY LEDGER (competitor rebuild step 9.14): the same
   * `DeedLedger` the player's deeds keep (`GameState.deedCf`), signed by the
   * same `DEED_SIGN`, keyed by bbl. Tagged where the firm's money meets one
   * building (rivalLedger.ts): the purchase, the month's NOI and debt
   * service, its share of the capital plan and the leasing spend, loan draws
   * and repayments, development equity, and the sale. Closed into the
   * realised row when the deed leaves (`realised[].deedCf`). A deed the firm
   * held before the ledger existed opens at the mark less its loan
   * (`stamp`), and is never trusted.
   */
  deedCf?: Record<string, DeedLedger>;
  /** Its post-acquisition look-backs: its deals' collected first-year NOI against its own underwriting (dealReview.ts). */
  lb?: import("./dealReview").LookBack;
  /**
   * THE TEAM'S RECORD, carried out of the parent by a spinout (reputation.ts
   * inheritRecord): part of the parent's positive evidence at the founding,
   * dated as it was. None of the parent's losses or marks come with it.
   */
  heritage?: { m: number; ev: number; size: number }[];
  /**
   * A BUILDER FIRM (GameState.builderFirms): its presence marks the firm as
   * one of the town's builders (dev.ts builderProfOf, its kind of money's
   * record). Since step 7 PR 7.22 no field of it is read to decide a start:
   * a builder firm decides on its own mind (rivals.ts firmHurdle), the same
   * test as every firm. Its founder's name follows.
   */
  builderProf?: Builder["prof"];
  founder?: string;
  /**
   * WHEN THE EXTENDED PAPER ON A BUILDING COMES BACK, by BBL. Present only for
   * a building whose balloon the desk re-papered rather than took the keys on;
   * absent is the ordinary case and means the loan sits on the term ladder.
   *
   * This used to live inside `heldSince` under an `ext|` prefix because this
   * file was not open at the time. It is its own map now for a reason that
   * cost something: the sweep test read "does this firm have ANY key with that
   * prefix", eight sites take a deed off a rival and only three cleared the
   * prefixed key, and a record left behind for a building the firm no longer
   * owned went on stopping its distributions. Measured before the fix: 58.6%
   * of extension records outlived their building, and 54% of all swept
   * firm-months were held up by one of them.
   */
  extendedTo?: Record<string, number>;
  /** Buildings listed to pay a balloon off (rivals.ts maturity ladder, rung 5): the month the sale holdover began. */
  balloonSale?: Record<string, number>;
  id: string;
  name: string;
  /** Month this firm last broke ground on a city job — builders get hungry when idle (the old firmMargin). */
  lastBuildM?: number;
  /** Month one of this builder's own looks last found a scheme clearing its bar, whether or not it could fund it (dev.ts). */
  lastPencilM?: number;
  /**
   * Its development team as last sized (step 7 PR 7.09; devTeam.ts
   * sizeDevTeam): development managers, the schemes they hold at once, the
   * sites they can look at in a month, the months a scheme holds a place and
   * one scheme's equity. Sized at founding, each January and when one of its
   * jobs is taken out or sold; a save without it is sized at the next month.
   */
  devTeam?: { P: number; slots: number; L: number; D: number; E: number; sizedM: number };
  /** Sites its development team looked at since the last January sizing (dev.ts firmDevReview; the exit test, step 7 PR 7.17). */
  devLooks?: number;
  /** The site a builder founder set up for (an opening, step 7 PR 7.17): a lead in its own review for its first year. */
  foundingSite?: string;
  /** Sites that passed its own development test in the last twelve months, funded or not (devTeam.ts notePencil). */
  pencils?: { m: number; bbl: string }[];
  /** Where its development canvass stopped in each district, lots walked (dev.ts canvass, step 7 PR 7.10). */
  canvass?: Record<string, number>;
  /** Off-market calls this firm made: a building it will not ring again before the month given. */
  doors?: Record<string, number>;
  /**
   * The number a private owner named on a call the firm walked from, by BBL
   * (firmDeals.ts endTalk; offmarket.ts, step 6.14): a fact the firm keeps.
   * The door reopens early when the firm's fresh value reaches it.
   */
  namedAsk?: Record<string, number>;
  /** Month this fund rang the player unprompted for a slice of their book (portfolio.ts); it rings once. */
  rangPlayerM?: number;
  cash: number;
  debt: number;
  bbls: string[];        // what they own
  targetLtv: number;
  bornM: number;
  aum?: number;          // marked each month, for display
  /** The firm's career — founding, peaks, distress, foreclosures, mergers, the end. Never trimmed past forty; the founding stays. */
  career?: { m: number; text: string }[];
  /** The high-water mark of its equity, for the career's "new high" lines. */
  peakEq?: number;
  /** Distributions over roughly the last two years (decays monthly) — what a recall clause can reach. */
  distRecent?: number;
  /** Last mark's annual NOI — kept so absorption can size a line without re-walking the book. */
  markNoi?: number;
  /** Last mark's vacant-land value — same reason as markNoi. */
  markLand?: number;
  stressMs?: number;     // consecutive months in trouble
  /**
   * Months with an empty book while solvent. A firm that sells its last
   * building and still has cash used to sit on the leaderboard forever as a
   * husk — half the "alive" firms at year 100 in the century report. The
   * clock retires them once they have had a fair window to redeploy.
   */
  emptyMs?: number;
  /**
   * The month the firm last put an offer to a seller as a buyer (firmDeals.ts
   * postStanding on a firm's side): an evergreen vehicle with an empty book
   * that has made none across a review cycle winds up (rivals.ts, step 9.03).
   */
  lastBidM?: number;
  // Cost basis of the book, in aggregate. Not per building — that is the one
  // thing about a rival's accounts nobody needs to see — but enough to tax a
  // gain honestly when they sell, which is a cost the player has always paid
  // and the street never did.
  basis?: number;
  // WHAT THEIR BUILDINGS ARE ACTUALLY DOING. A rival's assets used to be
  // marked at market occupancy in birth condition forever, which meant the
  // street could only ever be hurt by the macro cycle — no rival ever lost a
  // tenant, ran a building into the ground, or had a bad leasing year, and the
  // player was the only participant in the city exposed to asset management.
  // One occupancy and one condition index across the book is enough to make
  // them mortal without giving twelve firms a rent roll each.
  occ?: number;          // portfolio occupancy, 0-1
  mktOcc?: number;       // what the market says their book should run at
  /** How strongly their buildings draw the street's looking tenants: leasing care, a stretched desk, a leasing push (streetRolls.ts). */
  leaseW?: number;
  condIdx?: number;      // how well they look after the bricks, 0-1
  capexYr?: number;      // what they spent on the buildings this year
  dumped?: number;       // buildings hit the tape in the CURRENT stress episode
  taxPaid?: number;      // lifetime income + gains tax
  distributed?: number;  // lifetime cash sent out to their partners
  failedM?: number;      // the month they stopped existing
  /** WHY they stopped existing (2026-10-14). `failedM` is set by five different
   *  endings and only one of them is a failure: a playthrough counting
   *  `failedM` found 161 "failures" a century, almost all of them takeovers
   *  and solvent wind-ups. */
  endReason?: "failed" | "absorbed" | "takenPrivate" | "retired" | "woundUp";
  /**
   * THE ESTATE'S CREDITORS WHO TOOK LOSSES (rivals.ts chargeSponsorFailure,
   * settleEstate): what each desk charged off when the firm failed and has
   * not yet recovered, by desk name ("(participants out of town)" for the
   * syndicated shares). The receiver's proceeds pay these before partners.
   */
  estate?: Record<string, number>;
  /**
   * The month the player bought the whole firm (takeprivate.ts). Set together
   * with `failedM`, because from the street's point of view the firm has
   * stopped existing — but it did not fail, and the table says so.
   */
  takenPrivateM?: number;
  /** One-shot epilogue news for a failed firm — the street remembering. */
  epilogueM?: number;
  // A CASH SHORTFALL IS NOT A FAILURE WHILE THERE IS ROOM ON THE BOOK.
  // Lifetime draw on their own credit, for the street table — a firm running
  // on its revolver is a firm you should be watching.
  revolver?: number;
  /**
   * WHAT IS DRAWN ON THE LINE TODAY — an outstanding balance at `lineBank`,
   * repaid first out of sale proceeds (rivalDebt.ts). `revolver` is the
   * lifetime tally of draws.
   */
  lineBal?: number;
  /**
   * HEIRS SELLING UP (corporate.ts heirsSellByM, step 6.22): the month by
   * which the book must be sold. A deadline, paced like a fund at term (rivals.ts windDown,
   * exitClock); the firm buys nothing more.
   */
  sellByM?: number;
  /** The loan index at its last annual review — a careful firm notices rates rising. */
  rateYr?: number;
  /** Buys this month (for the news line on a spree) and the year it last made the paper for one. */
  buysM?: { m: number; n: number };
  spreeY?: number;
  /** This year's worst arrears run, in months: read into the firm's line on its year each January and reset (rivals.ts yearOnRecord). */
  yrStressMax?: number;
  /** The month it sold itself to an institution (corporate.ts). */
  soldToM?: number;
  /** The month the current team took the seats: its last succession (corporate.ts). Unset: the founders still run it. */
  genM?: number;
  /**
   * The month it began to run off (corporate.ts succession): its founders
   * left, nobody could raise on their record and nobody took the book. It
   * works no new deals and raises no fund; its book goes out as its holds end.
   */
  runOffM?: number;
  /** The bank that writes this firm's line. */
  lineBank?: string;
  /**
   * ITS FILE WITH EACH DESK, 0-100 by lender name (20 = a stranger): the
   * player's `lenderRel`, moved by the same events and read the same way
   * (rivalDebt.ts rivalRelOf; the price is `creditRec`'s, step 9.08b). Competitor
   * rebuild step 9.08a. Absent on old saves and on a firm that has not yet
   * borrowed: every desk reads 20.
   */
  lenderRel?: Record<string, number>;
  /**
   * ITS CREDIT RECORD: loans closed and loans that defaulted, the player's
   * `creditRec`, priced the same way (debt.ts recordSpread). Competitor
   * rebuild step 9.08b. Absent on old saves and on a firm that has not yet
   * borrowed: a stranger pays the sheet.
   */
  creditRec?: CreditRecord;
  /** The month its people were offered their chance to go out on its end (rivals.ts spinOnEnd, step 9.11): once per end. */
  endSpunM?: number;
  /**
   * Genealogy — who walked out of where to found this shop. Absent on the
   * opening roster and on anonymous capital entry. See HANDOFF_PRINCIPAL.md §5.
   */
  spawnedFrom?: {
    firmId: string;
    firmName: string;
  };
}

/** One firm the player bought whole — the closing statement, kept. */
export interface TakePrivateRecord {
  m: number;
  firmId: string;
  name: string;
  /** The firm's kind of money (its mind's capital source). */
  capital?: import("./firmMind").CapitalSource;
  deeds: number;
  /** Deeds as they convey, at the market's mark. */
  gross: number;
  debtRetired: number;
  cashAcquired: number;
  nav: number;
  /** Paid for the equity, over property equity (cash at par). */
  premium: number;
  equityPrice: number;
  realEstatePrice: number;
  closingCosts: number;
  transferTax: number;
  newLoans: number;
  situation: string;
}

/**
 * A team that left a firm and is trying to raise. Genealogy proposes; the
 * product-gated raise in rivals.ts can still refuse (owner call #7).
 */
export interface FounderBid {
  readyM: number;
  /** Name stem for the new firm. Old saves carry `name` instead. */
  stem?: string;
  /** @deprecated pre-firms-only saves: the departing person's name. */
  name?: string;
  role: "pm" | "leasing" | "construction";
  fromFirmId: string;
  fromFirmName: string;
  /** Months the street was open for a raise while this bid was ready (not calendar wait). */
  openMs?: number;
  /**
   * WHO IS LEAVING (competitor rebuild step 9.11): the principal, by name and
   * birth year; why (`blocked`: a second principal with no seat to rise to
   * during the new fund; `parentEnd`: the parent failed, wound up, was
   * absorbed or sold); and what the person takes — a share of the parent's
   * record and lender file, 1/people [D], its outlook and forecast record.
   * Absent on old saves' bids.
   */
  person?: { name: string; born: number };
  why?: "blocked" | "parentEnd";
  share?: number;
  carry?: {
    outlook?: { optimism: number; extrapolation: number };
    fc?: import("./forecastRecord").ForecastRecord;
    lenderRel?: Record<string, number>;
    creditRec?: CreditRecord;
  };
}

/**
 * WHAT YOU AND A FIRM HAVE ACTUALLY DONE TO EACH OTHER.
 *
 * Measured: in a fifty-year run the player closes with nine distinct named
 * firms and deals with five of them more than once — and none of it was
 * written down anywhere, so every conversation started from nothing and the
 * street stayed a set of strangers who happened to keep appearing.
 *
 * This is the ledger. It moves on actions the player already takes, it is
 * never asked about, and it changes their number and whose buildings the
 * broker rings about.
 */
export interface StreetTie {
  deals: number;      // buildings traded between you, in either direction
  beats: number;      // times they came over the top of you on a live deal
  insults: number;    // times you opened a conversation with a number they refused
  lastM: number;
}

/**
 * A SPECIFIC CORNER A SPECIFIC FIRM TOOK OFF YOU.
 *
 * Kept so that when they finally let it go — ten years later, into strength or
 * out of a receivership — the game can put it in front of you before the tape
 * and say whose it was and what they paid. That is the difference between a
 * rival and a name in a news line.
 */
export interface Beat {
  bbl: string;
  firmId: string;
  firm: string;
  m: number;
  yours: number;      // your last offer
  theirs: number;     // what they paid to end the conversation
}

/** Who is on the other side of the table, and therefore what they want. */
export type SellerKind = "estate" | "institution" | "partnership" | "developer" | "local" | "lender";

/**
 * POSTED LEASING PLAN — LEASING_OVERHAUL_PLAN.md Phase 3.
 *
 * One sheet the desk and the principal clear against. `quotePct` is an ask
 * versus model market and is NOT capped at par; the cost of a high sheet is
 * time-on-market, priced by the same indifference model as a counter.
 */
/**
 * ONE ROW OF THE LEASING SHEET — two dials and some optional guardrails.
 *
 * The sheet used to be seven sliders per asset type (ask, floor, TI cap,
 * free-rent cap, hold, step, lowest ask) plus a term band and a credit
 * floor, and most of them were FILTERS: a tenant who wanted $60 of fit-out
 * against a $40 cap was docketed or chopped, a five-year term against a
 * three-to-fifteen band came back to the principal, whatever it was worth.
 * The owner's read: "it feels like you're cutting out potential prospects".
 * It was. The tenant decides on net effective (`tenantCounterOutcome`), not
 * on the shape of the package, so a mandate written in package caps turned
 * away deals the market would have done.
 *
 * A mandate in life is written in economics: the least you will take, and
 * how long you will wait for it. The desk restructures any letter to get
 * there — more fit-out is paid for in rent, not refused (`planCounterTerms`).
 * Nobody is turned away for the shape of their ask, only for price.
 */
export interface PlanRow {
  /**
   * THE ONE NUMBER: the least net effective the desk signs, as a share of
   * the letter's market (face after free rent, less the allowance amortised
   * over the term, plus what the bump is worth — `loiMandateScore`). The
   * desk asks what the street is signing or this, whichever is higher.
   */
  targetNePct: number;
  /**
   * Months a space may sit dark (`Holding.darkMs`) at the target before the
   * desk meets the market — asks and signs at what the street is signing
   * this month (`marketClearingPct`, the effective/face index), if that is
   * under the target. Zero meets the market as soon as space is dark.
   */
  patienceM: number;
  /**
   * GUARDRAILS, off when absent or zero. Treasury, not pricing: the most
   * cash one signing may take (fit-out + commission + demising) — over it,
   * the desk converts allowance into rent ("they build it") rather than
   * refusing the tenant.
   */
  maxCashPerDeal?: number;
  /** Decline covenants weaker than this… */
  minCredit?: Credit;
  /** …only on deals at least this big (0 or absent: every size). */
  minCreditSf?: number;
  /** Extra on the target by block shape. The market already prices shape via
   *  `blockShapeMult`; this is the player's further hold. */
  bandAdj?: { fullFloor?: number; remnant?: number };
  /** Floors kept whole for a block user. A letter that breaks one dockets. */
  holdBlocks?: { floorLo: number; floorHi: number; untilM?: number }[];
}

export type AutoConcessions = "lean" | "market" | "generous";

/** One letter auto-lease settled. See GameState.autoLeaseLog. */
export interface AutoLeaseEntry {
  m: number;
  bbl: string;
  v: "signed" | "passed" | "walked" | "referred";
  /** Signed: the owner's net effective over the face market (loiMandateScore). */
  ne?: number;
  /** Signed: net effective over the street's own deal for the space (1.0 = a market deal). */
  deal?: number;
  sf?: number;
}

/** Last-closed or in-progress quarter of desk activity. See GameState.deskDigest. */
export interface DeskDigest {
  startM: number;
  signed: number;
  signedNeSum: number;
  walked: number;
  declined: number;
  referred: number;
  vacMonths: number;
  capitalOut: number;
  sheetQuoteSum: number;
  sheetQuoteN: number;
}

export interface LeasingPlan {
  /** Class rows; `byBbl` wins when present. */
  sheet: Partial<Record<BuiltClass, PlanRow>> & { byBbl?: Record<string, PlanRow> };
  /** Total lease value ($) the desk may sign without the principal. */
  authority: number;
  /**
   * HOW MUCH OF THE REVOLVER THE DESK MAY DRAW to fund a signing, $. Absent
   * or zero: cash only, the treasury control `agentCanFund` describes. A
   * desk does not get to lever the firm on its own say-so — but a principal
   * can write that authority into the mandate once, and then a good lease is
   * not referred back for want of a $16K cheque while the line sits undrawn.
   * Measured: 35% of all referrals in the $1M fifty-year playthrough.
   */
  lineForFitOut?: number;
  /**
   * WHEN TWO TENANTS WANT THE SAME SPACE. "best" (default): the desk signs
   * whichever nets more over the sheet, and refers only a genuine dead heat
   * — within two points and on different covenants, which is judgement, not
   * arithmetic. "mine": every competing tour comes to the principal.
   * Measured: 46% of all referrals were competing tours.
   */
  tourRule?: "best" | "mine";
  /**
   * WHERE THE STARTING SHEET CAME FROM, for the one-line note on the
   * Leasing page: the principal's own signings, or the default brief.
   */
  seededFrom?: { m: number; deals: number } | "default";
  /**
   * A STANDING ANSWER TO RENT-RELIEF LETTERS. In the fifty-year playthrough
   * the same rule answered 122 of them by hand: grant when the tenant's own
   * market is soft (re-letting would cost more than the cut), decline when it
   * is tight. An asset manager writes that down once. Applies to relief
   * letters only — a surrender (giveback) is a programming decision and stays
   * with the principal, as does anything the rule does not cover when
   * `otherwise` is "mine".
   */
  reliefRule?: {
    /** Grant when city vacancy for the tenant's use is at or over this share. */
    grantIfVacOver: number;
    /** …and the tenant's covenant is at least this. */
    minCredit: Credit;
    /** …and the cut is no deeper than this share of the rent they pay. */
    maxCutPct: number;
    /** What the rule does with a letter it will not grant. */
    otherwise: "decline" | "mine";
  };
}

/**
 * ONE SYNDICATED DEAL (CAPITAL_RAISING_PLAN.md §4): outside investors in one
 * of the sponsor's deeds, on a pref-and-promote waterfall (waterfall.ts). The
 * deed stays on the sponsor's books — the sponsor is GP and manager and every
 * cheque still moves through `s.cash` — and the investors' side settles each
 * month from the net of what was booked to the deed (syndicate.ts).
 */
export interface Syndication {
  bbl: string;
  investor: string;
  formedM: number;
  /** The investors' share of each capital call, until their commitment is called. */
  lpShare: number;
  lpCommit: number;
  lpCalled: number;
  lpDist: number;
  /** The sponsor's capital in (cash and the land it contributed) and cash out. */
  gpIn: number;
  gpDist: number;
  /** [pref, hurdle 1, …] annual rates; `promotes[k]` applies above `hurdles[k]`. */
  hurdles: number[];
  promotes: number[];
  /** The LPs' balance at each hurdle, and the GP's at the pref. */
  lpBal: number[];
  gpBal: number;
  lpCap: number;
  gpCap: number;
  /** Owner-side flows booked to the deed since the last settlement (+ in, − out). */
  pending: number;
  /** Lifetime owner-side flows booked, and settled — tagged == settled + pending. */
  tagged: number;
  settled: number;
  /** The investors' cash flows, [month, amount, …], + to them. */
  lpFlows: number[];
  /** Month the deed left the book; the record closes at its next settlement. */
  goneM?: number;
  /** The investors' IRR the deal was pitched at (the job's projection), judged at wind-up (reputation.ts). */
  pitchIrr?: number;
  /** Fee rates the deal was signed at (the band's, reputation.ts BAND_TERMS): development, on construction spend; asset management, a year, on the investors' capital out. */
  devFee?: number;
  amFee?: number;
  /** Fees the deal has paid its sponsor. */
  feesPaid?: number;
  /**
   * WHAT WAS PITCHED, for the quarterly investor report (syndicate.ts
   * reviewSyndications): the delivery month, the stabilised NOI, the cash the
   * job needed and the site the sponsor put in. The flags the reports raised.
   * `building` is whether the job was still in the ground at the last look —
   * a deed lost while it was is a broken completion guarantee.
   */
  pitchDeliverM?: number;
  pitchNoi?: number;
  cashNeed?: number;
  landIn?: number;
  flags?: string[];
  building?: boolean;
  /** Who committed the investors' money (investors.ts sources): friends and family, local private money, … */
  sources?: Partial<Record<import("./investors").InvestorSource, number>>;
}

/** A closed syndication, as its investors remember it. */
export interface SynRecord {
  bbl: string;
  address: string;
  investor: string;
  formedM: number;
  closedM: number;
  lpIn: number;
  lpOut: number;
  lpIrr: number | null;
  gpIn: number;
  gpOut: number;
  pitchIrr?: number;
  /** The sponsor bought the investors out and kept the building (recap.ts). */
  recap?: boolean;
  /** The deed was lost while the job was still in the ground: the completion guarantee broke. */
  misconduct?: boolean;
  /** Who wrote the investors' cheques, as on the live deal. */
  sources?: Partial<Record<import("./investors").InvestorSource, number>>;
}

export interface GameState {
  /**
   * The principal's own recent signings — month, use, net effective as a
   * share of market. Read once, when a desk first takes the pen, to write the
   * desk's sheet from what the principal has actually been signing
   * (`seedPlanFromRecord`). Two years, at most sixty rows.
   */
  principalSigned?: { m: number; use: BuiltClass; ne: number }[];
  /** Which desk the firm banks with. See bankOf in lenders.ts. */
  bankId?: string;
  /**
   * Cash management: whether idle cash is swept into Treasury bills (on unless
   * turned off) and the operating balance kept at the bank. See cashSplit.
   */
  cashMgmt?: { sweep?: boolean; keep?: number };
  /**
   * THE TREASURY'S STANDING INSTRUCTIONS ON DEBT. A balloon any desk will
   * renew rolls on its own at maturity (debt.ts tickLoan) and only sits on the
   * docket; `rollMaxJumpBp` is the one condition a treasurer attaches to that
   * instruction — "roll it, unless the coupon jumps more than this" — and a
   * roll past it stops the clock so the principal can refinance, pay down or
   * sell instead. Absent: every renewal that clears rolls without a stop.
   */
  debtPolicy?: { rollMaxJumpBp?: number };
  /** The deposit insurance limit as a multiple of its opening $100K (lenders.ts maybeRaiseInsurance). */
  depositCover?: number;
  /**
   * Money owed to you by the receiver of a failed bank — uninsured deposits
   * that will come back at 60-90c, in a year or two. It is not cash and it is
   * not net worth you can spend; it is a certificate and a wait.
   */
  /** Claims on a failed bank's receiver: what it is expected to pay back, and when. `seizedM` and `lost` are set on claims booked as an asset (see seizeDeposits). */
  receivership?: { from: string; amount: number; payM: number; seizedM?: number; lost?: number }[];
  /**
   * The months a desk in this town was seized, most recent last, trimmed to
   * the last three years. What the funding market prices contagion off — see
   * the panic block in lenders.ts. It is a list of EVENTS rather than a count
   * of desks currently in receivership, because a receivership lasts one to
   * three years and a panic does not.
   */
  seizures?: number[];
  /** how many buildings the wrecking ball has taken — the stock turns over */
  demolished?: number;
  /** books on the market as one ticket — see engine/portfoliosale.ts */
  portfolios?: PortfolioListing[];
  nextPortfolioId?: number;
  v: 40;
  seed: number;
  /**
   * WHICH TOWN THIS WAS PLAYED IN.
   *
   * The island is fixed and the town on it is generated from this number:
   * every block, every lot line, every building. A save without it refers to
   * deeds in a city that no longer exists, so it travels with the game and
   * the city is rebuilt from it on load — six digits instead of two megabytes
   * of parcel table.
   */
  citySeed?: number;
  /**
   * Which island the town was cut on. Named saves need this to Continue after
   * a reload — the seed alone is not an address without the coast it was
   * rolled against. Absent on older saves; those fall back to this browser's
   * last island choice.
   */
  cityIsland?: string;
  /**
   * How big the island was built. The seed alone does not identify a town any
   * more — the same seed at Hamlet and at Great City are different places with
   * different deeds — so this travels with the game for the same reason the
   * seed does. Absent on saves written before sizes existed, which means the
   * standard island, which is what they were.
   */
  citySize?: string;
  /**
   * HOW MANY LOTS THE TOWN ACTUALLY HAS, for the cities that do not have a
   * size. A generated island declares its scale by the preset the player chose;
   * a written-down one — Manhattan — is a traced coastline at true scale and
   * declares nothing, so the only honest measure of how big its market is comes
   * from counting the plat. See `cityscale.ts`. Absent on every save written
   * before Manhattan existed, and absent means "read the preset", which is what
   * those towns have.
   */
  cityLots?: number;
  /**
   * How built-up the town was generated. Third half of the address: the same
   * island, seed and size at Frontier and at Metropolis are different towns
   * with different deeds. Absent means the standard opening.
   */
  cityDev?: string;
  /**
   * Which street plan the generator cut this town with (citygen CITY_PLAN).
   * Fourth part of the address. Absent on every save made before plan 2, and
   * absent means plan 1 — so an old campaign rebuilds the exact streets and
   * deeds it was played on.
   */
  cityPlan?: number;
  /**
   * How much of the town is park, as chosen on the setup page (citygen
   * PARK_AMOUNTS). Part of the town's identity: absent is the usual amount,
   * which is every town cut before the option existed.
   */
  cityParks?: "low" | "medium" | "high";
  /**
   * Which street generator cut the town (citygen STREET_PLANS): absent is
   * "classic", which is every town cut before the option existed, so an old
   * save rebuilds the streets it was played on.
   */
  cityStreets?: "classic" | "natural";
  rng: number;
  /**
   * Named RNG streams so a change in how often leasing rolls the dice does not
   * re-roll the century's rival bids, sales, and construction. Absent on old
   * saves — those keep the single `rng` stream. Keys are RngChannel strings
   * from market.ts (`econ` | `leasing` | `rivals` | `sales` | `dev` | …).
   */
  streams?: Partial<Record<string, number>>;
  /** THE HOUSEHOLD REGISTER (households.ts): every island renter household and a sample of the region's. Stage 1 is a shadow — nothing reads it. */
  households?: import("./households").HouseholdRegister;
  /** THE CITY'S FIRM BOOKS AND LEDGER (economy.ts, sfc.ts): every named firm and a sample of the off-map ones, by industry. Step 1 is a shadow — nothing reads it. */
  economy?: import("./economy").EconomyState;
  month: number;
  cash: number;
  econ: Econ;
  holdings: Record<string, Holding>;
  listings: Listing[];
  lois: LOI[];
  /**
   * LEASING COMMISSIONS STILL OWED (owner, Oct 2026: "you can pay the broker's
   * fee after you get enough cash or LOC again"). A lease signs whether or not
   * the commission can be paid that day; what could not is owed to the broker
   * and settled in full the first month the account or the line can cover it
   * (leasing.ts settleLeasingPayables). A liability until then.
   * `accrued`: the building has left the book and the commission was accrued
   * onto its deed at the exit (leasing.ts settleDeedPayablesAtExit) — the firm
   * still owes the broker, and the cheque settles that accrual.
   */
  leasingPayables?: { bbl: string; amount: number; m: number; accrued?: boolean }[];
  /** Tenants asking mid-lease — see TenantAsk. Optional so old saves load. */
  asks?: TenantAsk[];
  nextAskId?: number;
  leaseReplies?: LeaseReply[];               // the last few answers to your counters
  nextLoiId: number;
  /** Source of tour ids — see LOI.tourId. Letters on one tour share a number. */
  nextTourId?: number;
  /**
   * Player fund vehicle — second cash account. Absent = balance-sheet path
   * (the default). See fund.ts / PRINCIPAL_CALLS.md.
   */
  fund?: import("./fund").PlayerFund | null;
  /** The sponsor's claim on a wound-down fund's liquidating trust — see fund.ts TrustNote. */
  trustNote?: import("./fund").TrustNote | null;
  /**
   * DEAL-BY-DEAL SYNDICATIONS, keyed by deed (syndicate.ts). Kept off the
   * holding on purpose: a deed can leave the book by a dozen paths (sale,
   * foreclosure, the courthouse steps, a package), and the investors' final
   * settlement has to reach every one of them. The record outlives its deed
   * until that settlement is done.
   */
  syndications?: Record<string, Syndication>;
  /** Closed syndications: what each deal paid its investors (the record investors read). */
  synClosed?: SynRecord[];
  /**
   * The friends-and-family network: what people who know the sponsor would
   * put into its deals in total. Sized at first use; see syndicate.ts.
   */
  ffNetwork?: { cap: number };
  /** The sponsor's ordinary income from its vehicles this tax year — syndicate and fund fees, and the interest the fund pays on GP advances (sim.ts taxes it, then resets it). */
  feeIncomeYr?: number;
  /**
   * THE YEAR'S INVESTOR MONEY in this city (investors.ts): what each investor
   * type will put to work here this year, and what has been raised from it.
   */
  investorPool?: { yr: number; cap: Record<string, number>; used: Record<string, number>; rivals: number; attract: number;
    /** This year's commitments by firms' deal investors (rivals.ts formJv), the town's money only. */
    jv?: number;
    /** Starts this year no firm could fund because its deal investors were not there to be had (rivals.ts poolHeld). */
    held?: number;
    /** The town's built stock at its appraisal, struck once a pool year (rivals.ts poolStock): what the year's institutional allocation is spread over. */
    stock?: number };
  /** Wound-up funds, as their LPs remember them (fund.ts settleFund; reputation.ts reads them). */
  fundHistory?: { raisedM: number; closedM: number; size: number; called: number; distributed: number; gpCommit: number }[];
  /** Recap buyouts: the deed, the month, and the appraisal the investors were paid on (recap.ts; reputation.ts reads a quick flip). */
  recaps?: { bbl: string; m: number; value: number }[];
  /**
   * Rival firm entry waits on the city's investor pool (rivals.ts,
   * CAPITAL_RAISING_PLAN.md §0.5 5.5). On for new games (a setup choice can
   * turn it off); a save written before it existed runs without it.
   */
  poolEntry?: boolean;
  /**
   * Rivals raise on their record: a spinout carries its team's record into a
   * larger first close (rivals.ts maybeNewFirm;
   * CAPITAL_RAISING_PLAN.md §3.4 "rival ratings then gate rival raising"). On
   * for new games; a save written before it existed runs without it.
   */
  rivalReputation?: boolean;
  /**
   * Deal-by-deal rivals raise each job on the player's terms table for their
   * band (rivals.ts sponsorShareOf). Off unless the setup turns it on: it
   * shrinks the city (measured there).
   */
  rivalDealTerms?: boolean;
  /**
   * THE TOWN'S BUILDERS ARE COMPETITORS (dev.ts tickBuilderFirms). Every
   * developer that starts a scheme is a firm on the street — a balance sheet,
   * the deed to what it builds, its lenders, its stress and its failure —
   * instead of a name on a register that never owns what it built. Nothing is
   * built anonymously except the frames already standing when the game opens.
   * On for new games (a setup choice can turn it off); a save written before
   * it existed keeps the builder register.
   */
  builderFirms?: boolean;
  /** Months a rival's first close was slowed by a thin investor pool (rivals.ts; measured, display only). */
  poolBindMs?: number;
  /**
   * THE STREET'S FIRST CLOSE IN PROGRESS (rivals.ts maybeNewFirm): the
   * expected progress of the sponsors pitching the town's LPs, accrued each
   * open month at the entry hazard (pitch x slots / RAISE_M x pool). A fund
   * closes when it reaches one; a window that shuts loses it.
   */
  entryProgress?: number;
  /** Deal-by-deal raises in progress, keyed by the lot (raise.ts). */
  raises?: Record<string, import("./investors").Raise>;
  /**
   * How investors read the player, as of the last quarterly read
   * (reputation.ts updateReputation). `band` is the one terms are set by;
   * `pending` a higher band waiting out its second quarter.
   */
  reputation?: {
    band: import("./reputation").Band; pending?: import("./reputation").Band; pendingQ?: number; score: number; rank: number; of: number; m: number;
    /** The player's place on the street by equity at the last quarterly ranking (reputation.ts scaleMult reads it). */
    sizeRank?: number;
    /** Deeds still held, at the mark, at the last quarterly ranking (standing.ts returnsToDate) — the unrealised record. */
    held?: { bbl: string; eqIn: number; mult: number; years: number }[];
    /** Every living rival's band at the last quarterly ranking, by firm id — what investors read when a rival raises (reputation.ts rivalBand). */
    street?: Record<string, import("./reputation").Band>;
    /** Every living rival's place on the street by equity at the last quarterly ranking, by firm id (reputation.ts rivalScaleMult). */
    streetSize?: Record<string, number>;
  };
  /**
   * RETIRED (coinvest, 2026-12) — replaced by `fundSplit`. Read only on a
   * save written before it, where `true` means a 100% fund split.
   */
  fundPay?: boolean;
  /**
   * THE FUND'S SHARE OF THE NEXT PURCHASE'S EQUITY, 0-1 (coinvest, 2026-12):
   * the split the player set on the buy screen. 1 is a whole fund deed (the
   * old `fundPay` on), 0 a balance-sheet deed, anything between a deed the
   * fund co-owns (`Holding.fundShare`). Read through fund.ts `fundSplitOf`,
   * which falls back to the retired `fundPay` flag on a save written before.
   */
  fundSplit?: number;
  /**
   * ALLOCATION CONFLICTS the LPs have seen (fund.ts recordAllocation): a deal
   * inside the fund's mandate, bought in its investment period, that gave
   * the fund less than it was entitled to. Kept on the firm rather than the
   * vehicle because the LPs' memory outlives it — the next raise is pitched
   * to the same investors. Evidence on the record (reputation.ts).
   */
  fundConflicts?: { m: number; bbl: string; address: string; fundShare: number; entitled: number; equity: number }[];
  /**
   * THE ENTITY DESK — buying a competitor whole. See takeprivate.ts.
   * `cool` is the month each board will take a call again after refusing one;
   * `offer` is a board that has come to you; `done` is the record of closings.
   */
  /** Firms sold as platforms to an institution so far (corporate.ts salesToInstitutions): the buyer's name goes round-robin on it. */
  platformSales?: number;
  takePrivate?: {
    cool?: Record<string, number>;
    lastApproachM?: number;
    offer?: { firmId: string; name: string; m: number; expiresM: number; ask: number; why: string };
    done?: TakePrivateRecord[];
  };
  /**
   * Month the last vehicle failed LPs. Permanent: nobody in this game dies or
   * is succeeded, so there is no new name to clear it (owner decision — see
   * ECONOMY.md "No age, no mortality").
   */
  fundFailedM?: number;
  /**
   * Teams that left a firm and are waiting to raise. Consumed by maybeNewFirm
   * — the raise can still refuse. See FounderBid.
   */
  founderBids?: FounderBid[];
  /**
   * THE BRIDGE (COMPETITORS_PLAN.md §5a): firms that wound up and left their
   * buildings with the family, now holders that do not bid, and the deeds
   * pinned to them (`m` is the month — a later trade on the deed releases it).
   */
  retiredHolders?: import("./owners").Holder[];
  deedHolder?: Record<string, { id: string; m: number }>;
  /**
   * HOW MANY MONTHS RUNNING NOBODY HAS BEEN AT THE DOOR.
   *
   * Measured over six fifty-year runs of competent play, 69.8% of months had
   * nothing new arrive, the first decade ran at 87%, and the longest silence
   * was 41 consecutive months — because every inbound channel in this engine
   * is gated on the SIZE of your book. This is the counter that lets one
   * channel be gated on the opposite: a broker rings the principal who has
   * money and an empty afternoon. Reset by a letter, an offer, a bid list, an
   * off-market call or a live negotiation — not by a balloon you have known
   * about since spring, which is your own book, not somebody at the door.
   */
  quietMs?: number;
  approaches: Record<string, Approach>;
  /**
   * THE HOUSE POLICY. Applied to every building on the day you close, so a
   * principal with thirty deeds decides how they run buildings ONCE rather
   * than thirty times. Per-building overrides live on the Holding, and are
   * what you reach for when one asset needs different treatment.
   */
  /**
   * `stance` is optional because saves written before it existed do not carry
   * one, and a missing house posture means "market" — which is what every
   * building in those saves is already doing. Widening it is free; defaulting
   * it to anything else would silently reprice somebody's whole book on load.
   */
  opsPolicy?: { service: -1 | 0 | 1; plan: 0 | 1 | 2; stance?: number };
  /**
   * The house minimum new lease, sf (leasing.ts setMinLeaseSfAll): written to
   * every deed when set, and the floor a building bought or delivered later
   * opens on. Undefined: no house floor.
   */
  minLeaseDefault?: number;
  /**
   * WHEN EACH BUILDING LAST CHANGED HANDS.
   *
   * refreshListings picked a random parcel with no memory of what had just
   * traded, so a building absorbed by the market came straight back onto the
   * tape. Instrumented over fifty years: 68 E 10th St was "sold to a buyer
   * from out of town" THIRTY-ONE TIMES, 116 W 4th St twenty-nine — the same
   * addresses, sold by nobody to nobody, forever. That is the single loudest
   * reason the news tape reads as a generator rather than as a city.
   *
   * Buildings are held for years. This is the month one last traded, and
   * refreshListings will not put it back on the market until somebody could
   * plausibly have owned it and moved on.
   */
  lastTradeM?: Record<string, number>;
  /** The town's built floor area when the street's firm ceiling was first read (rivals.ts firmCeiling). */
  firmStock0?: number;
  /** The street's dry-powder ratio at each month's close since the game began (rivals.ts recordDryPowder); marketAppetite reads the latest over its median. */
  dryHist?: number[];
  /** The firms and builders living once the opening pipeline was seeded: the base of the street's firm ceiling (rivals.ts firmCeiling, noteFirmLive0). Absent on older saves (base 100). */
  firmLive0?: number;
  /** The register's mix of holder kinds by tier, read at the opening's economy (owners.ts registerMix, step 8 8.23). Absent on older saves (read at the loaded economy, then frozen at the next month). */
  registerMix?: Record<string, number[]>;
  /** Each register institution's liquid book at its last allocation review: the equity index then, its size, and its deeds at their appraisals (holderAlloc.ts, step 8 8.24). */
  holderAlloc?: Record<string, { eq: number; other: number; book: Record<string, number> }>;
  /**
   * Deeds the player sold to an anonymous buyer, keyed to the month they
   * changed hands. `holderOf` salts its draw with it so the register names a
   * different holder from then on, instead of the one the player bought from.
   */
  deedSalt?: Record<string, number>;
  /** The opening construction pipeline has been seeded (seedOpeningPipeline); once per game. */
  openingPipelineSeeded?: boolean;
  /**
   * The largest building PLANNED in each class so far this campaign — seeded
   * from the standing stock, so the first two-storey shop of the run does not
   * make the tape. When a groundbreaking beats it, that is a record and the
   * city says so.
   */
  recordPlan?: Record<string, number>;
  /**
   * THE STREET KEEPS ONE SCORE, NOT ONE PER BUILDING. Every broker in a town
   * this size drinks at the same two bars, and a buyer who opens at sixty per
   * cent three times in two years is a story everybody has heard. Insults are
   * stamped with the month they happened and roll off after three years —
   * reputations heal, slowly, the way they do.
   *
   * Retired by the step-5 negotiation: no offer is an insult (PR5), and the
   * street's memory of you is your record of closing (buyerRecord, PR8).
   * Kept so an old save still loads; nothing writes or reads it.
   */
  lowballMs?: number[];
  developments: Record<string, Development>;
  /** Signed build-to-suit terms waiting for groundbreak on owned land. */
  btsProspects?: Record<string, BtsCommitment>;
  built: Record<string, BuiltOverride>;      // delivered buildings, yours and the city's
  cityBuilt: string[];                       // bbls the market built, not you
  lastUnsolicitedM?: number;                 // when somebody last rang unbidden
  // A LIVE NEGOTIATION TO BUY. One at a time, like escrow, because that is how
  // many deals a principal is actually working at this size.
  /**
   * EVERY CONVERSATION YOU ARE IN, keyed by BBL.
   *
   * This was one Talks, singular, and negotiate() opened with a hard refusal:
   * "You are mid-negotiation at 42 Pearl St. Finish it or walk away first."
   * Nobody buys buildings that way. A principal is in four conversations at
   * once, drops the two that will not move, and takes whichever of the rest
   * comes back at a number worth funding — the CHOOSING is the job, and the
   * old model deleted it by only ever offering one option.
   */
  talks?: Record<string, Talks>;
  /**
   * EVERY NEGOTIATION ON THE ONE RULEBOOK (negotiation.ts), by
   * `${bbl}|${party}`. Optional: nothing writes it until step 5 wires the
   * talks onto the protocol; `talks` stays the screen's mirror.
   */
  negs?: Record<string, Negotiation>;
  // THE CITY'S OWN SITES. Other people's buildings used to appear finished,
  // the month they were decided, adding their square feet to the market on the
  // spot. Nothing in a city works that way: the decision to build is taken in
  // one market and the building arrives in a different one, and that lag is
  // the entire reason property cycles overshoot. A city job is a hole in the
  // ground with a delivery date, and its space is in the pipeline from the day
  // it starts — visible on the Economy page long before it competes with you.
  // EVERY CRANE IN THE CITY, INCLUDING THE ONES WITH A NAME ON THEM.
  //
  // This was the anonymous city's pipeline. It still is — most jobs belong to
  // nobody in particular — but a developer on the street can now claim one:
  // they buy the dirt, write the equity, carry the construction loan, and own
  // the building on the day it opens. `firmId` is the difference between "a
  // building went up" and "Alden Development Co. got to that corner first".
  /**
   * SCHEMES A DEVELOPER HAS COMMITTED TO AND NOT YET STARTED — the site tied
   * up, the design and the financing in hand, the hole not yet dug. Nobody
   * else counts them: a pipeline report lists starts. See `developerLook`.
   */
  /** The street's named developers, living and gone (dev.ts). */
  builders?: Builder[];
  nextBuilderId?: number;
  /**
   * WORK NOBODY ON THE STREET COULD CARRY (dev.ts developerLook): schemes a
   * developer's look found clearing its own bar, on terms a construction desk
   * would lend on, that the looking shop could not put its own cheque into —
   * or that nobody looked at because no builder was left. What a new shop
   * sets up for; read and cleared by the roster tick.
   */
  builderOpenings?: { bbl: string; basis: number; ltc: number; m: number;
    /** The price of the ground the scheme was priced on (its land basis, or a withdrawn listing's last ask), when known (7.17). */
    land?: number }[];
  /** What first-time sponsors raised this calendar year (rivals.ts noteFirstClose): the room left under firstCloseOf. */
  firstCloseYr?: { y: number; amt: number };
  cityPlans?: {
    bbl: string; use: string; floors: number; plate: number; spec: number; ltc: number; decidedM: number; breakM: number;
    /** The scheme's lead class and its square feet in that class, as decided (the order book counts them). */
    lead?: BuiltClass; sf?: number;
    /** The named developer who committed to it (see Builder). */
    builderId?: string;
    /** ...or the builder firm, when the town's builders are firms (GameState.builderFirms). */
    firmId?: string;
    /** Empty lots next door the firm will buy into the site at the start (dev.ts assemblyKids). */
    assemble?: string[];
    /** A standing building bought to clear (step 7 PR 7.14): it stands, let, until the start, and comes down then. */
    redev?: boolean;
    /**
     * THE LAND CONTRACT (step 7 PR 7.12): the firm's PSA with the lot's private
     * holder, closing at breakM. `price` the agreed price, `deposit` paid to the
     * holder at signing (credited at the closing, forfeit on a walk), `holder`
     * the register id it was paid to, `limit` the most the firm would have paid
     * (its residual at its own bar), read by a rival proposal in the same month.
     * Absent on a plan from before 7.12 or on a lot with no holder on the record:
     * a deposit-0 contract at today's land.
     */
    contract?: { price: number; deposit: number; holder?: string; limit: number };
  }[];
  cityJobs?: {
    bbl: string; use: string; sf: number; floors: number; startM: number; deliverM: number;
    /** A product type (products.ts) and its anchor's trade-area demand, when the firm built one. */
    product?: string; draw?: number;
    /** The spec the developer built to (0..1, 0.5 = market) — see `developerLook`. */
    spec?: number;
    /** The yield on cost its own pro forma showed the day it broke ground, % (dev.ts breakCityGround): what the Markets card reads as "starts at". */
    yoc?: number;
    /**
     * The programme, settled at groundbreak. Shops at grade depend on the final
     * floor count and on the demand score of the day, and the pipeline books
     * square feet by class the month the hole is dug — so the answer is decided
     * once and carried, rather than recomputed at delivery against a city that
     * has moved. Absent on jobs from older saves, which had no ground floor.
     */
    mix?: UseMix;
    /**
     * A ground lessee's frame on YOUR deed. Ordinary city jobs refuse to
     * deliver onto a holding; this one must, because the fee is yours and the
     * leasehold improvement is theirs until reversion.
     */
    groundLease?: boolean;
    firmId?: string;      // whose job it is; absent means the street's developer below
    /** The named small developer building it, when no firm has claimed it (see Builder). */
    builderId?: string;
    /** That developer's own money in the scheme. */
    coInvest?: number;
    /**
     * THE ANONYMOUS MERCHANT'S OWN BOOK: what the scheme cost all in, the
     * construction loan against it and the desk that wrote it. Settled at
     * delivery against what the building is worth (`settleMerchant`).
     */
    merchant?: MerchantBook;
    cost?: number;        // the budget, for a firm's job
    spent?: number;       // work in place to date
    /** The site's price inside `cost` and `spent`, on a job whose budget carries the land it bought (rivals.ts claimJob); the book marks that dirt as the deed (markRival's construction in progress is the rest). */
    site?: number;
    equityLeft?: number;  // their equity still to go in
    /** The budget's contingency an overrun has not yet called on (contractors.ts awardFirm, as the player's awardPlayer). */
    contingency?: number;
    debt?: number;        // construction balance, drawn plus capitalised interest
    commitment?: number;  // hard construction-loan ceiling
    /** The firm's cash the last month it could not meet a draw or the interest: the lender lets the job slip only while the sponsor is catching up (rivals.ts `cureOrStop`). Cleared when a draw is met. */
    slipCash?: number;
    /** The month of that first missed draw: the cure period runs from it (rivals.ts cureOrStop). */
    slipM?: number;
    ratePct?: number;
    /** Which desk wrote it. See pickConstructionDesk — they borrow where you do. */
    lender?: string;
    /**
     * Their bank was seized and their draws stopped, same as yours. A rival
     * carries it out of their own account or the contractor walks off, and a
     * frame that stops is a frame that goes on the tape — which is why a bank
     * failure is the best buying window in the game and always was.
     */
    repudiatedM?: number;
    replaceM?: number;
    orphaned?: boolean;   // the sponsor died and the frame is standing there
    /** The general contractor building it (contractors.ts), and its bid's markup over direct cost. */
    gc?: number; gcBid?: number;
    listedM?: number;     // when the receiver put the frame on the tape
  }[];
  // Named starts owed back against the city's calibrated build rate — see
  // tickCityGrowth. A month with two rival groundbreakings is followed by
  // quiet ones, so the town grows at the pace its vacancy supports.
  startDebt?: number;
  // ASSEMBLAGE. Child parcel -> the lot it has been merged into. The child
  // keeps its deed and its shape on the map; its land area, its value and its
  // buildable envelope have all moved to the parent, which is what assembling
  // a site actually does. See actions.assembleLots.
  merged?: Record<string, string>;
  // GROUND LEASES you have granted on your own dirt, by parcel.
  groundLeases?: Record<string, GroundLease>;
  /**
   * GROUND LEASES ON FEES YOU NO LONGER OWN.
   *
   * Selling (or losing) a leased fee does not cancel the lease — the buyer
   * takes the coupon and the reversion. We do not simulate the NPC fee owner's
   * cash, but the encumbrance stays here so the site cannot reappear as
   * freehold inventory or get torn down under the lessee until the term ends.
   */
  cityGroundLeases?: Record<string, GroundLease>;
  // ZONING MOVES. A district's envelope multiplier, an extra FAR you won at a
  // hearing on one site, an application waiting on the board, and the
  // buildings nobody is allowed to knock down. See engine/zoning.ts.
  zoneAdj?: Record<string, number>;          // district -> FAR multiplier
  /**
   * USE REZONING, lot by lot. The plat ships zero M districts; when
   * industrial is chronically short the board maps leftover fringe C to M
   * so a shed is the permitted use and the residual stops pricing the dirt
   * as housing. Absent on old saves — those lots stay C.
   */
  zoneUse?: Record<string, string>;          // bbl -> zoneDist overlay
  /** the last rezoning each district saw — month, direction, and where the envelope landed. A value event you can read, not just a news line that scrolled away. */
  zoneLog?: Record<string, { m: number; dir: 1 | -1; adj: number }>;
  variance?: Record<string, number>;         // bbl -> extra FAR granted
  /**
   * THE SPECIFICATION A GUT RENOVATION LIFTED A BUILDING TO, by bbl. Ground-up
   * work records its spec on `built`; a gut of a building the city put up has
   * no `built` record (and must not get one — that would cap its zoning at
   * what stands), so its lifted spec lives here. Both used to be written onto
   * the static parcel table, which is rebuilt on every load and is not part
   * of the state the sim worker hands back — the spec silently reset to 0.5.
   */
  specOf?: Record<string, number>;
  /**
   * THE CITY'S STOCK BY VINTAGE — sf-weighted mean year built, per use.
   * Restamped each January by sim.ts (stampStockVintage) so the building
   * score can read "how new is this against what tenants could take instead"
   * without being handed the parcel table. BUILD_CLASS_PLAN.md.
   */
  stockVintage?: Partial<Record<BuiltClass, number>>;
  /** Month the last foreclosure-wave headline ran (sim.ts) — one a year at most. */
  distressWaveM?: number;
  /**
   * WHAT THE BOARD SAID, and when.
   *
   * A hearing is a year of your life and several hundred thousand dollars, and
   * the answer used to arrive as one line of news that scrolled away in a
   * quarter. It is a fact about the site now: recorded on the parcel and shown
   * on the land panel for years afterwards, the way a refusal actually sits
   * over a property while everybody waits for the board to change its mind.
   */
  varianceLog?: Record<string, { m: number; granted: boolean; far: number; cost: number; asked?: number; why?: import("./zoning").VarianceWhy }>;
  /** Pending hearings keyed by property; separate sites may run concurrently. */
  varianceApps?: Record<string, VarianceApplication>;
  // ---- LAND DEVELOPMENT (landdev.ts; the region map, Phase 2) ----
  /** Rezoning applications in front of the board, keyed by tract. */
  entitlementApps?: Record<string, EntitlementApplication>;
  /** Tracts the board rezoned: their new district and envelope (resolveRec applies it). */
  rezoned?: Record<string, { zone: string; far: number; lotSf: number; m: number; lots?: number; design?: PlatDesign }>;
  /** When the board last refused a rezoning on each tract: a substantially similar application waits a year (landdev.ts REFILE_BAR_M). */
  rezoneRefusedM?: Record<string, number>;
  /** Subdivisions, keyed by the parent tract: the recipe that regenerates the lots, and when they finish. */
  plats?: Record<string, PlatRecord>;
  /** Parent tracts retired into their lots (a deed with no land left; resolveRec). */
  platted?: Record<string, number>;
  // ---- LOT SPLITS (lotsplit.ts): any deed cut by straight lines ----
  /** Every split filed, in the order filed: the recipe (the cuts and each lot's numbers) that regenerates the lots on load. */
  splits?: SplitRecord[];
  /** The last split lot number handed out (lot BBLs are 8e9 + this). */
  splitSeq?: number;
  /**
   * THE ORDER THE TABLE WAS CUT IN (sim.ts restoreCuts): one entry per finished
   * plat ("p:<tract>"), recorded split ("s:<id>") and unpacked neighbourhood
   * ("u:<id>"), in the order each put its deeds into the parcel table. The BBL
   * list's order is the order every loop in the engine walks the town, so a
   * save rebuilt in any other order is a different game. Region only in
   * practice; one short string per cut.
   */
  cutOrder?: string[];
  /** When the board last refused a major subdivision on each deed (the twelve-month resubmittal bar, landdev.ts REFILE_BAR_M). */
  splitRefusedM?: Record<string, number>;
  /** ---- HOMEBUILDING (homes.ts; the region map, Phase 3) ---- the houses going up and sold on the plats, yours and the builders'. */
  homes?: HomesState;
  /** ---- THE REGION GROWING (growth.ts, roads.ts; the region map, Phase 4) ---- */
  growth?: import("./growth").GrowthState;
  /** @deprecated legacy single-application save; migrated on the next filing/tick. */
  varianceApp?: VarianceApplication;
  landmarks?: Record<string, number>;        // bbl -> month designated
  landAdj: Record<string, number>;           // per-parcel land value multiplier
  // THE DEMAND SURFACE. `blockD` is the live offset every economic reader uses;
  // it is the SUM of the two things below and is the only one anybody outside
  // engine/demand.ts should touch.
  blockD: Record<string, number>;            // per-block demand offset, in points off the generated score
  /** the day-one reconciliation between what is standing and what gravity said. PERMANENT. */
  blockA?: Record<string, number>;
  /** the emergent drift since 2000: what has been built, who is hiring, what opened. */
  blockE?: Record<string, number>;
  /** the people within a walk of each block, working or living there (demand.ts) — a shop's catchment (streetRolls.ts) */
  blockFoot?: Record<string, number>;
  /** a block's employment advantage in demand points — its trades against the city's */
  blockJ?: Record<string, number>;
  /** a block's drive-time access to the households added since the first count, in demand points (towngrowth.ts tickRooftops; region only) */
  blockR?: Record<string, number>;
  /**
   * Civic works. A station, a park, a bridge — rumoured first, argued over,
   * funded, opened; the ground reprices at each step, and buying on the rumour
   * is the oldest trade in the business. `kind`/`rumorM`/`sigma` are absent on
   * saves from before the rumour stage existed: those events load as already-
   * announced stations and behave exactly as they always did.
   */
  lines?: { id: string; cx: number; cy: number; name: string; annM: number; openM: number; pts: number;
    kind?: "station" | "park" | "bridge"; rumorM?: number; sigma?: number;
    /** Host parcel — news and the camera go here. Missing on old saves. */
    bbl?: string;
    /** The vacant lot the city bought for a park. Set when the work is funded. */
    siteBbl?: string }[];
  /**
   * Lots the city has taken for civic works. Off the tape, off the skyline,
   * painted as a park. Keyed by BBL.
   */
  civicLand?: Record<string, { kind: "park" | "station"; fromM: number }>;
  /**
   * THE FORTUNES OF THE NEIGHBOURHOODS.
   *
   * A polycentric town starts with three or four centres of roughly equal
   * standing and does not end that way. One of them becomes the address and
   * the others become somewhere you used to be able to buy — and which one it
   * is was not knowable at the start, only guessable, and then only by
   * somebody paying attention early.
   *
   * `drift` is that centre's hidden long-run trajectory, drawn once at the
   * start of the campaign and never shown. `level` is where it has actually
   * got to, which is drift plus everything that has happened since. Early on
   * the noise is larger than the drift, so a centre that is up in year five
   * tells you very little; by year twenty-five the drift has accumulated and
   * the noise has not, and the answer is obvious to everybody — which is far
   * too late to buy it.
   */
  poles?: { cx: number; cy: number; r: number; drift: number; level: number; name: string }[];
  // What the lending market remembers about you. A sponsor who hands back keys
  // does not get to walk into the next credit committee unrecognised.
  sponsor: { events: SponsorEvent[] };
  rivals: Rival[];                           // the other firms on the street
  /** What has passed between you and each firm. See StreetTie. */
  street?: Record<string, StreetTie>;
  /** Corners the street took off you, newest first, capped at 24. */
  beaten?: Beat[];
  /**
   * THE STREET'S SIGNED CONTRACTS AND HOW THEY ENDED (step 5 PR7): every
   * purchase contract signed and then closed or failed — yours under a
   * handshake (acquire.ts strikeDeal), a firm's that beat your best and final
   * (actions.ts buyListing). Trailing 60 months. A seller weighs a buyer's
   * chance of failing to close against it (PR8); a contract the SELLER could
   * not deliver is not a buyer's failure and is not counted.
   */
  psaTape?: { m: number; by: "player" | "firm"; who?: string; failed: boolean }[];
  /**
   * WHAT THE STREET REMEMBERS OF EACH BUYER (step 5 PR8): contracts signed
   * and contracts failed, by party ("player", "firm:<id>"; negotiation.ts
   * partyKey). Brokers talk: the record is the market's, not one seller's.
   * A seller reads a buyer's chance of failing to close from it (acquire.ts
   * pFail) and uses it only to rank competing offers.
   */
  buyerRecord?: Record<string, {
    signed: number; failed: number;
    /**
     * AS A SELLER (step 9.09): its concessions on deals struck, each
     * ln(opening ask / price), kept as a count, a sum and a sum of squares
     * (acquire.ts noteConcession). A buyer reads them only for its opening
     * read of this seller's floor (acquire.ts concessionRead).
     */
    cN?: number; cSum?: number; cSq?: number;
  }>;
  /** The desks, with books you can open. See engine/lenders.ts. */
  lenders?: Lender[];
  /**
   * THE MORTGAGE RECORD — every loan a desk holds against a deed in this
   * town, keyed by BBL. Built and reconciled by engine/ledger.ts; the note
   * desk sells out of it and the bank statement on Research is a view of it.
   */
  cityLoans?: Record<string, CityLoan>;
  /**
   * THE PRIVATE OWNERS' MORTGAGES (streetLoans.ts), keyed by BBL — the paper
   * the desks wrote to the named families, partnerships and institutions in
   * the deed register. They used to be an anonymous book in lenders.ts.
   */
  streetLoans?: Record<string, StreetLoan>;
  /**
   * Listings that came off the tape unsold, by BBL: the month and the last
   * ask (sim.ts at expiry, firmDeals.ts reviewTape at a withdrawal). An
   * off-market lead for WITHDRAWN_LEAD_M (offmarket.ts, step 6.14), and a
   * would-be builder's public opening the month after (dev.ts
   * publicOpenings, step 7 PR 7.17).
   */
  withdrawn?: Record<string, { m: number; ask: number }>;
  /** The month each public off-market lead was first a lead (offmarket.ts publicLeads): who hears first. */
  leadSeen?: Record<string, number>;
  /** Each private holder's working cash, by holder id — what carries a building that does not carry itself. */
  holderCash?: Record<string, number>;
  /** Each private holder's cash flow before debt service, a year, at the last quarterly read. */
  holderCfads?: Record<string, { cfads: number; cap: number }>;
  /** Who held each private deed at the last read, so a change of hands is seen. */
  streetDeedHolder?: Record<string, string>;
  /**
   * A deed sold to the private market since the last read: the price and who
   * was paid it (streetLoans.ts noteRegisterBuy). The register's new holder
   * pays that price at the read, out of its new mortgage and its own equity.
   */
  registerBuys?: Record<string, { px: number; from: string }>;
  /** Each private deed's appraisal at the last annual read (streetLoans.ts). */
  streetDeedValue?: Record<string, number>;
  /**
   * New term loans each desk wrote, by month, trailing twelve — the share of
   * the town's new lending it is winning (lenders.ts, the competitive part).
   */
  loanTape?: { m: number; by: Record<string, number>; cmp?: Record<string, LoanCompete> }[];
  /**
   * THIS MONTH'S CONTESTS FOR NEW LOANS, so far (rivalDebt.ts
   * noteCompetition): folded into the month's loanTape row when the desks
   * close their books, then cleared. A record only; nothing prices off it
   * yet (BANKING_COMPETITION_PLAN.md step 2).
   */
  loanCompete?: Record<string, LoanCompete>;
  /** What each competitor did, in order (firmLog.ts). Display only. */
  firmLog?: import("./firmLog").FirmLogEntry[];
  /** Book-weighted appetite of the live desks — the banking system in one number. */
  bankApp?: number;
  /** The credit window as last written to the cause ledger (lenders.ts). */
  creditNoted?: number;
  /**
   * THE SIZE OF A LOAN IN THIS TOWN. Every desk's minimum cheque was a number
   * written for a city of $4M buildings; in a city whose median building is
   * worth $1M the regional's $2.5M minimum quoted 9% of the tape and the
   * conduit's $10M none of it. Median built value over the reference,
   * clamped 0.25-4, recomputed yearly — see cityLoanScale.
   */
  loanScale?: number;
  /** Loans in default and what is being done about them. See engine/workout.ts. */
  workouts?: Record<string, Workout>;
  /**
   * WHAT THE NAMED PRIVATE HOLDERS THINK OF YOU. An insult is filed against the
   * HOLDER, not the building, so a family with four corners closes all four.
   * This is the half that must be saved, because it is the only part of the
   * register that is not a pure function of the deeds.
   */
  holderRel?: Record<string, import("./owners").HolderRel>;
  /**
   * The month a named holder left the market, so nobody's estate is settled
   * twice. See tickHolders.
   */
  holderExit?: Record<string, number>;
  /**
   * THE PREMIUM A PURCHASE REVEALED (step 8 8.04, holderFloor.ts
   * revealPremium): by deed, the holder that bought it, the premium its keep
   * reads on it from then on, the month and price, and whether it overpaid.
   */
  holderPrem?: Record<string, import("./holderFloor").RevealedPremium>;
  /**
   * A STREET DEED'S CONDITION WHERE WORK SET ONE (step 8 8.20, value.ts
   * streetCondIdx): the index left (`q`) and the month (`m`). Written by a
   * holder's repositioning and by a firm's sale of a building it repositioned
   * (step 6.19); read by gradeOf for any deed no live firm holds.
   */
  deedCond?: Record<string, { q: number; m: number }>;
  /** A holder's repositioning under way, by deed: the index it delivers, the month it is done, its cost and whose (step 8 8.20). */
  deedWorks?: Record<string, { q: number; doneM: number; cost: number; holderId: string }>;
  /** The month the register's holdings were read for what holding them reveals (step 8 8.05, holderFloor.ts revealHolding): once, at the opening or an older save's first month. */
  holdRevealM?: number;
  /**
   * THE ANCHOR OF THE HOLDERS' LIVES (step 8, holderLife.ts): the month every
   * principal on the register is known alive at. 0 for a game begun since
   * lives existed; the load month for an older save (no backlog of deaths).
   */
  lifeAnchorM?: number;
  /** What events have changed on a holder's line (its generation, the events applied). Absent until one does (8.08 on). */
  holderLife?: Record<string, import("./holderLife").HolderLifeState>;
  /**
   * Exits the street has heard about but the executors have not filed yet —
   * the rumor runs ahead of the listings by a few months, and a player who
   * acts on street talk gets the first look. One entry per holder, flushed by
   * tickHolders when its month arrives.
   */
  holderPend?: { id: string; m: number; bbls: string[]; distress: boolean; kind: string }[];
  /**
   * ONE LOAN, MANY DEEDS. Absent until the player papers one, and there is at
   * most one at a time — a second facility would be a second first lien on the
   * same collateral, which is not a thing. See engine/facility.ts.
   */
  facility?: Facility;
  /** Loans you have bought. Servicing is automatic. See engine/notes.ts. */
  notes?: Note[];
  /** Paper on the market this month. Three at most, and they expire. */
  noteOffers?: NoteOffer[];
  nextNoteId?: number;
  /**
   * RIVALS ASKING YOU FOR HARD MONEY. Shortlist, expires — same choreography
   * as note offers. See engine/privateCredit.ts and PRIVATE_CREDIT.md.
   */
  privateAsks?: PrivateCreditAsk[];
  nextPrivateAskId?: number;
  /**
   * HARD-MONEY OFFERS TO YOU. Shortlist, expires — when banks refuse or
   * hold-cap a takeout. See engine/privateCredit.ts Phase B.
   */
  privateBorrowQuotes?: PrivateBorrowQuote[];
  /**
   * A private lender told no stays told for a while: bbl → the month the street
   * will quote that building again. Without it a lapsed or declined quote was
   * eligible the very next month — 24 calls on one building from five lenders
   * in one measured run.
   */
  privateQuoteCool?: Record<string, number>;
  /** Player preference: whether broker first looks / off-market files may stop the clock. */
  brokerStops?: "affordable" | "never";
  /**
   * WHAT STOPS THE CLOCK, chosen on the setup page and editable in Settings.
   * Absent is "decisions" — items where not answering costs the firm
   * something it already has; OPPORTUNITY_KEYS wait on the docket.
   * "opportunities" lets those stop it too; "everything" also stops on the
   * soft notices. "money" is the retired name of the default, kept so an old
   * save still reads. See stopRule in sim.ts.
   */
  clockStops?: "everything" | "opportunities" | "money";
  /**
   * THE WORLD THIS RUN WAS DEALT, as chosen on the setup page (setup.ts).
   * Recorded so the Saves page and the run record can say which world it was;
   * the engine reads `era`, `credit`, `field`, `inherit`, `home` and `sandbox`
   * once, in newGame, and nothing reads it after that except `sandbox`.
   */
  setup?: import("./setup").GameSetup;
  /** The run's chosen ambition, if any (see goals.ts). */
  goal?: import("./goals").Goal;
  /** Goals met or run out earlier in the run, oldest first. */
  pastGoals?: import("./goals").Goal[];
  /** Standing acquisition criteria (see buybox.ts). */
  buyBox?: import("./buybox").BuyBox;
  /** Spectator run: the player's own firm sits out; the clock never stops for it. */
  spectator?: boolean;
  /** How many funds this firm has raised — Fund I, II, III. */
  fundsRaised?: number;
  /**
   * THE PLAYER'S FUND ON THE ROAD (fund.ts raiseFund, tickFundRaise): the
   * month it launched and the size it went out for. It closes RAISE_M months
   * on, sized by what the open sources hold then, or fails — the same road a
   * competitor's successor fund travels (Rival.fundRaise).
   */
  fundRaise?: { m: number; target: number };
  nextPrivateBorrowId?: number;
  /**
   * PAPER YOU PASSED ON.
   *
   * An offer that expires unbought is taken by somebody with money, and
   * fourteen months later the deed moves. Three fields, one line of news at
   * each end, and the expiry window on an offer suddenly means something.
   */
  rivalNotes?: { bbl: string; firmId: string; firm: string; takeM: number; face: number }[];
  /**
   * YOUR LOANS A COMPETITOR OWNS (COMPETITORS_PLAN.md, loan-to-own on you).
   * `paid` is what it paid the bank; `bal` the balance it is owed, read each
   * month; `payoff`, when set, is what the paper settled at (a discounted
   * payoff, or the auction's net) — absent means par.
   */
  firmHeldLoans?: { bbl: string; firmId: string; paid: number; bal: number; m: number; payoff?: number }[];
  /**
   * THE JULY AUCTION. Docket published when the tick lands on July; the hammer
   * falls on the August tick, so the player holds the flyer for exactly one
   * month — long enough to register bids, never long enough to become a chore.
   * See engine/auction.ts.
   */
  auction?: { m: number; lots: AuctionLot[]; deposit: number };
  /** Sales the banks have noticed on the street — the pipeline into July. */
  bankFcls?: BankForeclosure[];
  /** A bundle of buildings in the market as one trade. See engine/portfolio.ts. */
  portfolioSale?: PortfolioSale;
  /** Your firm's name, and what the city has worked out about it. See engine/firm.ts. */
  firm?: FirmIdentity;
  /** Buildings you have put up. Drives the "builder" epithet. */
  delivered?: number;
  lenderRel: Record<string, number>;         // lender name -> relationship 0-100; earns advance and a desk's patience (debt.ts relAdvance)
  /** Your credit record: loans closed, loans that defaulted (debt.ts recordSpread; step 9.08b). Absent until your first loan. */
  creditRec?: CreditRecord;
  /**
   * THE TOWN'S LOAN BOOK, COUNTED (step 9.08b): every named borrower's loans
   * closed (and their terms at closing, months), the loans that defaulted,
   * and the defaults resolved — what was owed and what the desks lost. The
   * average borrower a desk's sheet prices (debt.ts recordSpread).
   */
  creditBook?: { loans: number; termM: number; defaults: number; resolved: number; ead: number; loss: number };
  totalLots: number;
  builtAtStart: number;
  // a 1031 exchange in flight: sale gain rolled, tax deferred until the clock runs out.
  // `minPrice` is the owner's relinquished price (its share, on a JV deed);
  // `replaced` the replacement bought so far and `rolled` the gain deferred
  // into it (actions.ts applyExchangeReplacement). Missing on older saves: 0.
  exchange: { deferredTax: number; rolledGain: number; minPrice: number; deadlineM: number; replaced?: number; rolled?: number } | null;
  taxesPaid: number;
  /**
   * THE LOSS THAT SHELTERS NEXT YEAR. Depreciation exists to make a paper loss
   * out of a property that pays cash, and the whole point of the loss is that
   * it carries: a development year or a bad year banks it and it shelters the
   * income that follows. January used to take `max(0, taxable)` and throw the
   * negative away, so a sheltered year silently became a wasted one and the
   * next bill arrived at full freight. Carried forward here, in dollars of
   * unused loss. Absent on older saves and read as zero.
   */
  taxLossCarry?: number;
  /**
   * Deposit interest earned since the last January, in dollars. Money-fund
   * interest is ordinary income; it joins the taxable base when the taxman
   * makes his rounds and resets. Its own accumulator because the `interest`
   * books bucket also carries note coupons and returned principal, which are
   * not the same animal on a return. Absent on older saves and read as zero.
   */
  depositInterestYr?: number;
  /** Promote received from the live fund this calendar year — taxed in January with the sponsor's income (fund.ts applyDistribute). */
  promoteIncomeYr?: number;
  // Leasing agent on retainer: signs every LOI for you at a 6% commission
  // instead of the 4%/2% you'd pay doing it yourself.
  agent: boolean;
  /**
   * WHAT THE DESK DID THIS MONTH while you were quiet.
   *
   * When the firm agent, your team, or renewal management holds the pen,
   * letters stop interrupting you — only referrals do. A listing exclusive
   * does not hold the pen. Without a scorecard a quiet month looks identical
   * to a desk that is turning everyone away. Counts roll with `m`; readers
   * treat a stale month as empty.
   */
  deskMonth?: {
    m: number;
    signed: number;
    passed: number;
    referred: number;
    walked: number;
    countered: number;
  };
  /**
   * HOW MUCH THE TEAM MAY GIVE AWAY ON AUTO-LEASE — the firm's one standing
   * instruction on concessions, for every building on auto. Measured against
   * the street's package for the letter in hand (`streetPackage`): "lean"
   * gives at most the typical fit-out and free rent, "market" anything inside
   * the range the market asks, "generous" whatever the tenant asks (priced
   * through net effective, the old behaviour). Absent reads as "market".
   */
  autoConcessions?: AutoConcessions;
  /**
   * NEVER BELOW MARKET RENT on auto-lease: no lease, renewal or rent relief
   * the team signs carries a face rent under the space's market rent
   * (`autoMarketRentPsf`). Lowballs are countered up to it; a tenant who will
   * not pay it is passed. The owner's instruction, not a market rule — what it
   * costs is the tenants who walk. Absent reads as off; the app deals a new
   * campaign with it on (state/townWorker.ts).
   */
  autoRentFloor?: boolean;
  /**
   * NEW BUILDINGS JOIN AUTO-LEASE: a building you buy (off the tape, off
   * market, at auction or by taking a note's collateral) closes on auto-lease.
   * Absent reads from the book: on when any building you own is on auto
   * (`autoLeaseOnClose`). Built buildings already open on auto at delivery.
   */
  autoLeaseNew?: boolean;
  /** NO UNSOLICITED OFFERS: rivals do not ring to buy your buildings (Deals page). */
  noUnsolicited?: boolean;
  /**
   * NO AUTOMATIC EQUITY CURE: when a loan's covenant breaks, the firm does not
   * write the cure cheque by itself (debt.ts tickLoan). The breach stands, the
   * lender traps the building's cash flow, and after two years the file goes
   * to the workout desk; the owner can pay the loan down by hand at any time
   * (paydownLoan). A cure is the sponsor's right, not its obligation. Absent
   * reads as off: the firm cures out of cash, as it always has.
   */
  noAutoCure?: boolean;
  /**
   * WHAT AUTO-LEASE DID, last twelve months — the team's scorecard on the
   * Leasing page. One row per letter it settled; trimmed as it is written.
   */
  autoLeaseLog?: AutoLeaseEntry[];
  /**
   * QUARTERLY DESK DIGEST — Phase 4. Accumulates while a plan is live;
   * rolled into `deskDigestPrev` every three months so Leasing can show
   * the last closed quarter. Absent on older saves.
   */
  deskDigest?: DeskDigest;
  deskDigestPrev?: DeskDigest;
  /**
   * PROPERTY MANAGEMENT HAS THE RENEWALS, at the 2% the roll already pays.
   *
   * Narrower than `agent` above and deliberately so. The agent takes the whole
   * book at 6% and signs everything, including the new leases — which is the
   * interesting half, where you trade term for allowance and decide whether a
   * covenant is worth a discount. This hands over only the RENEWALS: the sitting
   * tenant, the paper that rolls whether you are paying attention or not.
   *
   * The 2% is not a new number. `leaseCosts` has always priced a renewal at 2%
   * against a new lease's 4%, because a renewal is genuinely less work — no
   * fit-out to negotiate, no tour, no covenant to underwrite. Engaging the desk
   * does not change the commission; it changes who does the signing.
   *
   * The trade is a real one: a manager signs AT the market and never above it,
   * so an owner who works their own renewals still beats one who does not — they
   * just have to be there when the letter arrives.
   */
  renewalMgmt?: boolean;
  /**
   * THE POSTED LEASING PLAN — see LEASING_OVERHAUL_PLAN.md Phase 3.
   *
   * Asking sheet + hold-out + dollar authority. When this is present and a
   * desk holds the pen, `clearAgainstPlan` is the one clearing engine for
   * desk and (via the same tenant reaction) the principal. A save that loads
   * with `agent` / `renewalMgmt` and no plan gets a starter
   * sheet (`quotePct` 0.90, the old default sign line).
   */
  leasingPlan?: LeasingPlan;
  /**
   * SIGNING AUTHORITY, IN SQUARE FEET. A leasing manager's mandate in life is
   * bounded by the size of the deal, not only by its price: under the limit
   * the desk signs, over it the letter goes to the principal whatever the
   * sheet says. Applies to EVERY delegation — the firm agent, a building's
   * covering exclusive, renewal management — because it is an authority limit
   * on the firm, not a setting on one channel. Undefined = no size limit,
   * which is how every save before it behaved.
   */
  deskMaxSf?: number;
  /**
   * NOBODY SIGNS BUT YOU. One switch that overrides every delegation, for a
   * principal who wants the whole rent roll in their own hand. The desks still
   * tour space and still charge their fee for the ones they bring in; what
   * they lose is the pen.
   */
  signOwnAll?: boolean;
  /** The player told the brokers to stop ringing. Nothing else changes. */
  brokersOff?: boolean;
  /**
   * THE HOUSE BROKERS' MEMORY. Three named shops per campaign; every closing
   * pays a fee through the shop that had the seller's ear, and a shop that has
   * earned enough of your fees starts ringing you before the tape. Looks you
   * let lapse count against you; going quiet for years fades the score.
   */
  brokerRel?: Record<string, { name: string; fees: number; lastFeeM: number; ignores: number }>;
  /**
   * WHAT EACH FIRM BELIEVES (beliefs.ts, ONE_ECONOMY_PLAN.md §6c-C): its own
   * forecast of rent growth, vacancy, demand and cap rates per class, formed
   * from what it has seen — its broker's comps, its own buildings and the
   * lagged survey. Keyed by rival id, plus "street" for the anonymous trade.
   */
  beliefs?: Record<string, AgentBelief>;
  /**
   * THE TOWN'S CREDIBILITY CONSTANTS, struck each quarter (beliefs.ts
   * credTable; step 9.06): per class, `comp` the broker's leases that weigh
   * as much as the survey (σ² of a lease / τ² of the survey's lag) and `own`
   * the rentable feet of its own floors that weigh as much as the market's
   * vacancy (Bühlmann-Straub across the firms). null: infinite (no weight).
   */
  credK?: { m: number; c: Partial<Record<BuiltClass, { comp: number | null; own: number | null }>> };
  /**
   * The player does not want the July docket thrown in their face. The auction
   * still happens, on the same day, with the same lots — this only stops the
   * card. The docket is on Marketplace either way, and so is the switch.
   */
  auctionQuiet?: boolean;
  /** Last docket's outcomes on lots you bid on. Cleared once read. */
  auctionResults?: { m: number; rows: AuctionResultRow[] };
  // Revolving line against the portfolio — see credit.ts for its size and price.
  loc: {
    balance: number; drawnTotal: number; interestPaid: number;
    /**
     * The bank that writes the line. A revolver is a bank's product, on a
     * bank's balance sheet, and it carries that bank's appetite and fails with
     * it. Absent on old saves: the firm's deposit bank (loanbook.lineHolder).
     */
    lender?: string;
    /**
     * The firm's own cash sitting on the line: every dollar repaid out of
     * cash, less every dollar drawn since, never more than the balance.
     * Redrawing it borrows nothing new — it is the treasury reserve held as
     * headroom instead of as a deposit (credit.ts parkedOnLine).
     */
    parked?: number;
    /**
     * Set the month the line first has to carry debt service because operating
     * cash ran dry, cleared the first month it does not. One notice per run of
     * it, not one per month — see sim.ts.
     */
    payingNotes?: boolean;
    /**
     * Each deed's value at the bank's last annual review, and when (credit.ts
     * locLimit): the line's covenant tests total debt against these, not this
     * month's marks. `reviewNw` is the retired net-worth review, kept so old
     * saves load; nothing reads it.
     */
    reviewVals?: Record<string, number>; reviewNw?: number; reviewM?: number;
  };
  books: BooksYear[];                        // the ledger, one entry per year
  /** Monthly flow buckets for the income statement's month view. Optional for old saves. */
  booksMonthly?: BooksMonth[];
  /** December balance-sheet stamps — one per game year. Optional for old saves. */
  balanceHistory?: BalanceSnapshot[];
  /** The firm's accrual income statement, one entry per year. See PnlYear. Optional for old saves. */
  pnl?: PnlYear[];
  nwHistory: number[];                       // net worth at each month, for the chart
  /** Last month's gross asset value — overhead sizes off this so the tick does not appraise twice. */
  prevGav?: number;
  exits: Exit[];                             // every disposition, forced or chosen
  /**
   * PER-DEED EQUITY CASH LEDGER, keyed by bbl. See DeedLedger. Written by
   * `logBooks` whenever a call site names the deed, so it is the same dollars
   * as the firm's books and cannot drift from them. Closed into the Exit
   * record when the deed leaves (`closeDeedLedger`).
   */
  deedCf?: Record<string, DeedLedger>;
  milestones: Record<string, number>;        // milestone id -> month achieved
  /** Permanent per-deed events, capped per BBL by engine/history.ts. */
  propertyLog?: Record<string, PropertyEvent[]>;
  // Every deed that has moved in this city, with the price. See comps.ts —
  // an appraisal is an opinion and a closed sale is a fact.
  comps?: Comp[];
  /**
   * THE CAP PRINTS (propmarket.ts): every building that closed, and the best
   * bid on every round that did not, as the cap rate it implies on the
   * appraiser's own income. Cap rates are statistics of this tape.
   */
  capTape?: CapPrint[];
  /** What the market paid against the appraisal, by class: each listing's best buyer (or the trade) over the unadjusted appraisal, a year of them (value.ts marketAdj). */
  apprCheck?: Partial<Record<BuiltClass, { m: number; r: number }[]>>;
  /** The appraisers' opinion by class, carried month to month (value.ts tickApprLag): the appraisal over the raw income figure, and the class index it was struck at. */
  apprLag?: Partial<Record<BuiltClass, { z: number; i: number }>>;
  /**
   * THE LAND PRINTS (propmarket.ts): every lot whose appraisal rested on the
   * map's texture (no builder or holder bid above it) that sold, was bid on,
   * or was surveyed, as the texture level it implies (`L`, in units of
   * econ.landIdx). The texture level is a statistic of this tape.
   */
  landTape?: { m: number; L: number; w: number; kind: "t" | "b" | "s"; x?: [number, number] }[];
  /**
   * Lifetime closed-print count. The rolling `comps` buffer is capped for the
   * sheet UI; this counter is not, so a century report can tell cumulative
   * trade volume from the last 240 stamps.
   */
  compsTotal?: number;
  /** Lifetime closed consideration (nominal $). Same reason as `compsTotal`. */
  compsVolume?: number;
  /** Every building that closed in the last 24 months, kept by age (comps.ts recordComp, salesYear): the twelve-month sales read Markets shows. */
  salesTape?: { m: number; k: string; price: number; sf: number; d?: 1 }[];
  /** The month `salesTape` began (a save from before it starts it at load); undefined is month 0. */
  salesTapeFrom?: number;
  news: NewsItem[];
  /** THE CAUSE LEDGER (why.ts): what happened and why, for the player's "Why?" chains. Records only; nothing reads it to decide. */
  why?: import("./why").WhyLedger;
  /** Buildings the player has starred to follow (UI only — nothing in the economy reads it). */
  watch?: string[];
  /**
   * UNREAD interruptions. The engine pushes; the UI shifts them off as it
   * shows them. Optional because a save written before any of this existed has
   * to keep loading, and because a run in which nothing extraordinary happens
   * should carry no field at all.
   */
  alerts?: Alert[];
  nextAlertId?: number;
  /** Every level event this city has had, oldest first. See SwanRecord. */
  swanLog?: SwanRecord[];
  /**
   * EVERY LENDER THAT WAS CLOSED, KEPT. A failed desk carries `failedM` only
   * until the receiver sells the franchise, and then it is deleted — so the
   * one fact the city should remember for decades was gone in eighteen
   * months. Written at the closing (lenders.ts), stamped at the reopening,
   * and counted as the receiver puts loans on the block (notes.ts). Display
   * only: the paper reads it (stories.ts); nothing in the economy does.
   */
  bankFails?: BankFailure[];
  /**
   * BIG TENANT MOVES THE STREET KNOWS ABOUT. The player's buildings carry
   * named tenants; a rival's book carries one occupancy figure, so a rival's
   * anchor walking is recorded as the firm and the square feet its own
   * occupancy drop implies — never a made-up name. Display only, capped.
   */
  tenantMoves?: TenantMove[];
  gameOver: { cause: string; complete?: boolean } | null;
  /** Each December close: net worth and your place on the street. See standing.ts. */
  yearMarks?: import("./standing").YearMark[];
  insolventMs: number;
  /** Months with cash below zero this run — never reset by a seizure. */
  underwaterMs?: number;
  locOverMs?: number;
}

// Write a cash flow into the current year's ledger bucket — and the month's.
// Name the deed (`bbl`) when the cheque belongs to one building, and the same
// dollars also land on that deed's equity ledger (see GameState.deedCf).
/**
 * PRINCIPAL IS NOT AN EXPENSE. Signed: + new principal drawn into cash, −
 * principal repaid from cash ahead of schedule (cures, paydowns, payoffs,
 * refinance paydowns, releases). Scheduled amortisation inside the monthly
 * payment stays in `debtSvc`, the P&I presentation. It books to `borrowed`, so
 * the conserve identity, the deed ledger (DEED_SIGN.borrowed = +1 is the same
 * owner-side flow as debtSvc's −1 on a repayment), the fund purse and a
 * syndicate's netting all see exactly the dollars they saw when a prepayment
 * was booked as debt service.
 */
export function logPrincipal(s: GameState, delta: number, bbl?: string, vehicleDirect = false) {
  if (delta && Number.isFinite(delta)) logBooks(s, "borrowed", delta, bbl, vehicleDirect);
}

export function logBooks(
  s: GameState, key: keyof Omit<BooksYear, "yr">, amt: number, bbl?: string,
  /** The caller already moved this dollar through `s.fund.cash` — do not settle it again. */
  vehicleDirect = false,
  /** The cheque settles a cost already accrued onto a closed deed (`accrueToDeed`): it names no deed, by design. */
  settlesAccrual = false,
) {
  if (bbl) {
    tagDeed(s, key, amt, bbl);
    // The right-purse identity's left side: what was booked to a live fund
    // deed, owner-side and signed. A JV partner's flows are not the vehicle's.
    const fv = s.fund;
    const sgn = DEED_SIGN[key];
    // A vehicle purchase or sale is booked while the deed is not on the books
    // (before it exists, or after it has gone), so there `vehicleDirect` is
    // what marks it as the vehicle's. On a deed that IS on the books the flag
    // only means "the cash is already in the purse that held it" (a forfeited
    // deposit), which may be the sponsor's: the deed's own flag decides.
    const held = s.holdings[bbl];
    // A deed the fund CO-OWNS (Holding.fundShare): the vehicle's share of
    // every owner-side dollar is the vehicle's, the rest the sponsor's. Its
    // cheques always run through the sponsor's account, so the vehicle's part
    // settles whatever `vehicleDirect` says (the purse that held the cash is
    // the sponsor's). One rounding per booking, read by tag and settlement.
    const co = held ? coShareOn(s, held) : 0;
    const part = co > 0 ? Math.round(amt * co) : amt;
    if (fv && !fv.settled && sgn && key !== "lpCalled" && key !== "lpDistributed" && Number.isFinite(amt)
      && (held ? (held.fundOwned || co > 0) : vehicleDirect)) fv.deedTagged = (fv.deedTagged ?? 0) + sgn * part;
    if (co > 0) settleVehicleDeedFlow(s, key, part, bbl);
    else if (!vehicleDirect) settleVehicleDeedFlow(s, key, amt, bbl);
    // A SYNDICATED DEED'S OWNER-SIDE FLOWS ARE THE DEAL'S. They net here and
    // settle with the investors at the month's close (syndicate.ts). The
    // settlement's own lpCalled / lpDistributed are not deal flows.
    const syn = s.syndications?.[bbl];
    if (syn && sgn && key !== "lpCalled" && key !== "lpDistributed" && Number.isFinite(amt)) {
      syn.pending += sgn * amt;
      syn.tagged += sgn * amt;
    }
  } else if (deedCfProbe.on && DEED_SIGN[key] && amt) {
    if (settlesAccrual) { const a = (probeOf(s).accruedPaid ??= {}); a[key] = (a[key] ?? 0) + amt; }
    else probeUntagged(s, key, amt);
  }
  if (!s.books) s.books = [];
  const yr = Math.floor(s.month / 12);
  let e = s.books[s.books.length - 1];
  if (!e || e.yr !== yr) {
    e = {
      yr, noi: 0, debtSvc: 0, leasing: 0, capex: 0, dev: 0, taxes: 0,
      bought: 0, sold: 0, ga: 0, interest: 0, borrowed: 0, lpCalled: 0, lpDistributed: 0, fees: 0,
    };
    s.books.push(e);
  }
  e[key] = ((e[key] as number) ?? 0) + amt;
  // MONTHLY TOO. The year bucket answers "how did the firm do this year"; the
  // month bucket answers "what just happened". Dual-write keeps them on the
  // same dollars without a second call site at every cheque.
  if (!s.booksMonthly) s.booksMonthly = [];
  let me = s.booksMonthly[s.booksMonthly.length - 1];
  if (!me || me.m !== s.month) {
    me = {
      m: s.month, noi: 0, debtSvc: 0, leasing: 0, capex: 0, dev: 0, taxes: 0,
      bought: 0, sold: 0, ga: 0, interest: 0, borrowed: 0, lpCalled: 0, lpDistributed: 0, fees: 0,
    };
    s.booksMonthly.push(me);
    while (s.booksMonthly.length > 48) s.booksMonthly.shift();
  }
  me[key] = ((me[key] as number) ?? 0) + amt;
  // THE INCOME STATEMENT READS THE SAME CHEQUE. Only the lines that are income
  // or expense; a vehicle deed's flows are the fund's, not the firm's.
  const pk = PNL_FROM_BOOKS[key];
  // A co-owned deed reports whole, with the fund's share on the minority
  // line, as a JV deed does (books.ts outsideShare).
  if (pk && !(bbl && s.holdings[bbl]?.fundOwned && s.fund && !s.fund.settled)) pnlAdd(s, pk, amt);
}

/**
 * The live fund's share of a deed it CO-OWNS (Holding.fundShare), 0 on any
 * other deed — whole fund deeds included, which take the `fundOwned` path.
 * vehicles.ts `vehicleOf` reads the same test; this copy keeps the ledger
 * free of that module (types.ts sits under it).
 */
export function coShareOn(s: GameState, h: Holding | undefined): number {
  const f = h?.fundShare;
  return f !== undefined && f > 0 && f < 1 && !h!.fundOwned && s.fund && !s.fund.settled ? f : 0;
}

const PNL_FROM_BOOKS: Partial<Record<keyof Omit<BooksYear, "yr">, keyof Omit<PnlYear, "yr" | "deprFinal">>> = {
  noi: "noi", leasing: "leasing", capex: "capex", ga: "ga", interest: "intInc", taxes: "taxes", fees: "fees",
};

/** The income-statement year the current month belongs to, opened on first write. */
export function pnlYear(s: GameState, yr = Math.floor(s.month / 12)): PnlYear {
  if (!s.pnl) s.pnl = [];
  let e = s.pnl.find((x) => x.yr === yr);
  if (!e) {
    e = { yr, rev: 0, noi: 0, leasing: 0, capex: 0, ga: 0, intInc: 0, intExp: 0, depr: 0, jv: 0, taxes: 0 };
    s.pnl.push(e);
    s.pnl.sort((a, b) => a.yr - b.yr);
    while (s.pnl.length > 120) s.pnl.shift();
  }
  return e;
}

export function pnlAdd(s: GameState, key: keyof Omit<PnlYear, "yr" | "deprFinal">, amt: number) {
  if (!amt || !Number.isFinite(amt)) return;
  const e = pnlYear(s);
  e[key] = (e[key] ?? 0) + amt;
}


/**
 * THE SIGN OF A BOOKS CATEGORY FROM THE DEED OWNER'S EQUITY. Cash coming back
 * to the owner is positive; cash the owner puts in is negative. `taxes` is
 * absent on purpose — the deed ledger is PRE-TAX — and `ga` and `interest` are
 * firm-level by definition and never belong to one building.
 * [M: accounting signs, not quantities.]
 */
export const DEED_SIGN: Partial<Record<keyof Omit<BooksYear, "yr">, 1 | -1>> = {
  noi: 1, sold: 1, borrowed: 1, lpCalled: 1,
  debtSvc: -1, leasing: -1, capex: -1, dev: -1, bought: -1, lpDistributed: -1,
};

/**
 * A VEHICLE DEED'S CASH IS THE VEHICLE'S. Every property cheque in the engine
 * is written from (or paid into) the sponsor's operating account — `s.cash` —
 * and booked against the deed it is for. On a deed the fund owns that is the
 * wrong purse: the sponsor was paying the LPs' leasing commissions, TI, capex,
 * balloon gaps and cures out of its own money (measured ~20% of the vehicle's
 * NOI), which flattered the fund's DPI and the promote on it, and a cash-out
 * refi on a fund deed paid the loan proceeds to the GP.
 *
 * So the deed ledger is the settlement instruction. When a dollar is booked to
 * a live fund deed and the caller did not move it through `fund.cash` itself
 * (`vehicleDirect`), it settles between the two accounts at once, the way a
 * manager's advances on behalf of a fund are reimbursed at cost:
 *
 *   - money OUT of the building (a cost): the vehicle reimburses the sponsor
 *     from `fund.cash`; short, it calls uncalled commitments (LPAs allow calls
 *     for the expenses of existing investments after the investment period);
 *     still short, what the sponsor paid stays a GP ADVANCE to the fund
 *     (`fund.gpAdvance`) — repaid before any distribution, and carried as the
 *     sponsor's receivable in net worth (`gpInterestInFund`).
 *   - money INTO the building (NOI, sale proceeds, loan proceeds): it goes to
 *     the vehicle, after first repaying any outstanding GP advance.
 *
 * `lpCalled` / `lpDistributed` on a deed are a JV partner's flows, never the
 * vehicle's (a fund deed cannot take a JV partner — jv.ts), so they stay put.
 * A transfer between `cash` and `fund.cash` is inside the firm: conserve
 * reconciles their sum and sees only the `lpCalled` a call books.
 */
function settleVehicleDeedFlow(s: GameState, key: keyof Omit<BooksYear, "yr">, amt: number, bbl: string) {
  const f = s.fund;
  if (!f || f.settled || !amt || !Number.isFinite(amt)) return;
  if (key === "lpCalled" || key === "lpDistributed") return;
  const sign = DEED_SIGN[key];
  if (!sign) return;
  if (!s.holdings[bbl]?.fundOwned && !(coShareOn(s, s.holdings[bbl]) > 0)) return;
  const signed = sign * amt; // + into the owner's account, − out of it
  if (signed > 0) vehicleCollect(s, signed);
  else {
    vehicleReimburse(s, -signed);
    // Equity into the building — a construction draw, or consideration the
    // sponsor's account paid — is the vehicle's money at work (fund.ts
    // fundDeployment), however it was funded.
    if (key === "dev" || key === "bought") f.deedInvested = (f.deedInvested ?? 0) - signed;
  }
}

/**
 * THE DEPOSITS SIT WHERE THE DEED DOES. A tenant's security deposit is held by
 * the landlord of record, and on a fund deed that is the vehicle: collected
 * into `fund.cash` at signing, returned from it at expiry, true-down or
 * clearance, and handed over from it when the deed leaves (sale, foreclosure,
 * in kind to the liquidating trust). Every deposit cash movement on a deed
 * goes through here; `amt` > 0 is collected, < 0 returned. No books entry — a
 * deposit is a liability moving with its cash, which conserve sees as
 * Δdeposits against Δ(cash + fund.cash).
 */
export function moveDeposit(s: GameState, h: Holding | undefined, amt: number) {
  if (!amt) return;
  // A deposit handed back from a vehicle with no cash is a bill like any
  // other: called, or advanced by the sponsor (vehiclePay) — never an overdraft.
  if (h?.fundOwned && s.fund && !s.fund.settled) {
    if (amt > 0) moveFundCash(s.fund, amt, "deposit");
    else vehiclePay(s, -amt, "deposit");
  } else s.cash += amt;
}

/**
 * Why a dollar moved through the fund vehicle's `cash`. One kind per real
 * movement: capital called, distributed, a GP advance repaid, a deed's own
 * flow settled, a purchase, sale or construction closing the caller moved directly, a tenant
 * deposit, the sponsor's buy-in at the wind-down, a GP advance paid into the
 * purse (only an old save's overdraft, converted on load — save.ts).
 */
export type FundFlowKind = "call" | "dist" | "advRepay" | "deed" | "purchase" | "sale" | "build" | "deposit" | "buyIn" | "fee" | "advance";

/**
 * THE ONE WRITE TO A VEHICLE'S CASH. Moves `amt` (signed) and records it on
 * the vehicle's own ledger by kind, so `invariants.ts` can hold the purse to
 * the sum of its flows. Mutates `f`.
 */
export function moveFundCash(f: import("./fund").PlayerFund, amt: number, kind: FundFlowKind) {
  if (!amt) return;
  f.cash += amt;
  if (moneyProbe.on) {
    // test/money-audit.mjs: the vehicle's own account (the sponsor's side of
    // a transfer is conserve's, which reconciles cash and fund cash together)
    mleg(f, "fund", "cash", amt, kind, kind === "call" || kind === "dist" || kind === "buyIn" ? "x:lp"
      : kind === "purchase" || kind === "sale" || kind === "build" ? "x:market"
      : kind === "deposit" ? "x:tenants" : "x:sponsor");
    // every call draws the LPs' commitment down by what it brings in
    if (kind === "call") mleg(f, "fund", "uncalled", -amt, "call", "x:lp");
  }
  const fl = (f.flows ??= {});
  fl[kind] = (fl[kind] ?? 0) + amt;
  if (kind === "purchase" || kind === "sale" || kind === "build") f.deedSettled = (f.deedSettled ?? 0) + amt;
}

/** Deposits the vehicle holds — on the live fund's deeds. */
export function fundDepositsHeld(s: GameState): number {
  if (!s.fund || s.fund.settled) return 0;
  let n = 0;
  for (const h of Object.values(s.holdings)) if (h.fundOwned) for (const t of h.tenants) n += t.deposit ?? 0;
  return n;
}

/** The sponsor's account holds `amt` of the vehicle's money: repay any GP advance, send the rest to `fund.cash`. Mutates `s`. */
export function vehicleCollect(s: GameState, amt: number) {
  const f = s.fund;
  if (!f || f.settled || !(amt > 0)) return;
  const repay = Math.min(amt, Math.max(0, f.gpAdvance ?? 0));
  repayAdvance(s, f, repay); // the sponsor keeps it: its loan back, interest first
  const rest = amt - repay;
  s.cash -= rest;
  moveFundCash(f, rest, "deed");
  // The whole booking is settled: `rest` into the purse, `repay` against the advance.
  f.deedSettled = (f.deedSettled ?? 0) + amt;
}

/**
 * The sponsor's account paid `amt` of the vehicle's cost: the vehicle pays it
 * back from its cash, then from a capital call, and whatever it still cannot
 * pay is a GP advance. Mutates `s`. Returns the advance this created.
 */
export function vehicleReimburse(s: GameState, amt: number): number {
  const f = s.fund;
  if (!f || f.settled || !(amt > 0)) return 0;
  const short = amt - Math.max(0, f.cash);
  if (short > 0 && f.uncalled > 0) {
    const call = Math.min(short, f.uncalled);
    f.uncalled -= call;
    f.called += call;
    moveFundCash(f, call, "call");
    logBooks(s, "lpCalled", call); // LP equity in for the vehicle's own costs — not income
  }
  const pay = Math.min(amt, Math.max(0, f.cash));
  moveFundCash(f, -pay, "deed");
  s.cash += pay;
  const adv = amt - pay;
  if (adv > 0) f.gpAdvance = (f.gpAdvance ?? 0) + adv;
  // The whole cost is settled: `pay` from the purse, `adv` as a GP advance.
  f.deedSettled = (f.deedSettled ?? 0) - amt;
  return adv;
}

/**
 * THE VEHICLE PAYS A BILL THAT LEAVES THE FIRM — a tenant's deposit handed
 * back, a builder's closing cheque. From its cash; short, from a call on
 * uncalled commitments (LPAs allow calls for existing investments' expenses);
 * still short, the sponsor writes the cheque as a GP protective advance
 * (`fund.gpAdvance`: interest at the sponsor's line rate, repaid before any
 * distribution — fund.ts). The same order `vehicleReimburse` settles a cost
 * the sponsor's account already paid, for a cost nobody has paid yet. So
 * `fund.cash` never goes below zero. It used to, for years, on deposits handed
 * back from a vehicle that held no cash (−$46K on seed 12007's levered fund:
 * an interest-free overdraft nothing funded). The sponsor's own shortfall
 * then meets its line at the month's close and, past that, the insolvency
 * clock — the failure path every firm in town walks. Mutates `s`. Returns
 * the advance created. The caller books the bill (for a deposit, the
 * liability falls with it); a call books its own `lpCalled`.
 */
export function vehiclePay(s: GameState, amt: number, kind: FundFlowKind): number {
  const f = s.fund;
  if (!f || f.settled || !(amt > 0)) return 0;
  const short = amt - Math.max(0, f.cash);
  if (short > 0 && f.uncalled > 0) {
    const call = Math.min(short, f.uncalled);
    f.uncalled -= call;
    f.called += call;
    moveFundCash(f, call, "call");
    logBooks(s, "lpCalled", call); // LP equity in for the vehicle's own bill — not income
  }
  const pay = Math.min(amt, Math.max(0, f.cash));
  moveFundCash(f, -pay, kind);
  const adv = amt - pay;
  if (adv > 0) {
    s.cash -= adv; // the sponsor writes the rest of the cheque
    f.gpAdvance = (f.gpAdvance ?? 0) + adv;
    // A closing the vehicle settles directly is settled in full: `pay` from the
    // purse (moveFundCash counted it), `adv` by the sponsor on its behalf.
    if (kind === "purchase" || kind === "sale" || kind === "build") f.deedSettled = (f.deedSettled ?? 0) - adv;
  }
  return adv;
}

/**
 * THE VEHICLE PAYS ITS GP BACK, interest before principal (the order every
 * loan is repaid in). `amt` has already reached the sponsor's account (or its
 * note on the liquidating trust); this writes the advance down and recognises
 * the interest as the sponsor's income: the LPs' share of it, since the
 * co-invest bears its own share of the vehicle's cost — the same treatment as
 * the management fee (fund.ts tickFund). Recognised when paid, so an advance
 * written off never booked income nobody collected. Inside the firm, so
 * nothing on the cash books. The co-invest share is `gpCapitalShare`
 * (fund.ts), inlined because fund.ts imports this module. Mutates `s`, `f`.
 */
export function repayAdvance(s: GameState, f: import("./fund").PlayerFund, amt: number): void {
  if (!(amt > 0)) return;
  f.gpAdvance = (f.gpAdvance ?? 0) - amt;
  const ip = Math.min(amt, Math.max(0, f.advInterest ?? 0));
  if (ip > 0) {
    f.advInterest = (f.advInterest ?? 0) - ip;
    const gpShare = f.called > 0 ? Math.min(1, f.gpCommit / f.called) : 0;
    const lp = ip * (1 - gpShare);
    pnlAdd(s, "intInc", lp);
    s.feeIncomeYr = (s.feeIncomeYr ?? 0) + lp;
  }
}

/**
 * TEST HOOK. Off in the game. When `on`, every booking also writes to a probe
 * object carried ON THE STATE (`_deedProbe`), so a clone an action threw away
 * throws its probe away with it and the totals always describe the state the
 * test is holding:
 *   tot       tagged dollars by category (unsigned — what the books got)
 *   untagged  "category caller" -> dollars booked with no deed named
 *   closed    signed ledgers folded into exits
 *   dropped   signed ledgers of deeds that left the book with no exit
 * `test/deedledger.mjs` switches it on to prove the tagging reconciles to the
 * books. The caller is found by walking the stack, which is why it is test-only.
 */
export const deedCfProbe: { on: boolean } = { on: false };

export interface DeedProbe {
  tot: Record<string, number>;
  untagged: Record<string, number>;
  closed: number;
  dropped: number;
  /** Costs put on a deed's ledger at its exit with no cash yet (`accrueToDeed`), and the cheques that later settled them. */
  accrued?: Record<string, number>;
  accruedPaid?: Record<string, number>;
}

function probeOf(s: GameState): DeedProbe {
  const t = s as GameState & { _deedProbe?: DeedProbe };
  return (t._deedProbe ??= { tot: {}, untagged: {}, closed: 0, dropped: 0 });
}

function probeUntagged(s: GameState, key: string, amt: number) {
  // The first frame that is not the booking plumbing names the call site.
  const frames = (new Error().stack ?? "").split("\n").slice(1);
  let who = "?";
  for (const f of frames) {
    // "at Module.refinance (" / "at Object.foo (" / "at tickLoc (" -> the bare name
    const m = /at ([\w$.]+) /.exec(f);
    const name = (m?.[1] ?? "?").split(".").pop()!;
    // logPrincipal is booking plumbing too (a signed `borrowed` wrapper):
    // the call site is whoever called it.
    if (name === "logBooks" || name === "logPrincipal" || name === "probeUntagged" || name === "fundAndBook") continue;
    who = name;
    break;
  }
  const u = probeOf(s).untagged;
  const k = `${key} ${who}`;
  u[k] = (u[k] ?? 0) + amt;
}

/**
 * TEST HOOK — THE MONTH'S EXACT MEMOS, CHECKED (test/memo-purity.mjs
 * MEMO_CHECK=1; competitor rebuild step 6.01). A memo that remembers a value
 * for the month (rivals.ts lineRoom) keys it on every number it reads, so a
 * hit is the value the work would give. With `on`, every hit does the work
 * again and throws on any difference, so a missed input is an error in the
 * harness, not a stale read in the game. The two short cuts in the bid rounds
 * are checked the same way: a room's count of deals in hand (rivals.ts
 * inHandCounts) against each firm's own, and a firm the mandate screen turns
 * away (plans.ts boxAdmits) against its priced plans. `hits` and `misses`
 * count the memo's reads. `fresh` is set while a hit is worked out again:
 * the street's own quote memo (debt.ts streetQuote) is not read then, so the
 * street's part really is worked out again, not read back from a memo keyed
 * the same way. Off in the game. Nothing here touches the RNG or any number
 * the game reads.
 */
export const memoCheck: { on: boolean; fresh: boolean; hits: number; misses: number } = { on: false, fresh: false, hits: 0, misses: 0 };
/**
 * Two plain-data values are the same read (perf memos keyed on a record a
 * caller copies afresh, value.ts resolveRec): the same keys in the same order
 * and every value the same (Object.is), objects and arrays compared the same
 * way all the way down. Shared references short-cut.
 */
/**
 * THE CITY'S SUPPLY AS A MONTH'S MEMOS READ IT (perf memos, 2026-12-07). A
 * firm that breaks ground or tears down inside the firms' window moves the
 * stock, the starts and the queue, and every value that reads vacancy moves
 * with it. The window's memos (leasing.ts conveyedValue, rivals.ts markAsset
 * and positionOf) keep this stamp beside each entry and miss when it differs.
 * Found by MEMO_CHECK: a remembered conveyed value 0.17 dollars off a fresh
 * one after a rival's start in the window (seed 12007, month 35).
 */
const SUPPLY_CLASSES = ["office", "retail", "multifamily", "industrial"] as const;
export type SupplyStamp = unknown[];
export function supplyStamp(e: Econ): SupplyStamp {
  const o: unknown[] = [e.cohorts, e.pipeline, e.deliveryQueue, e.deliveryQueue?.length];
  for (const k of SUPPLY_CLASSES) o.push(e.stock?.[k], e.darkSf?.[k], e.brokeMonth?.[k]);
  return o;
}
export function sameSupply(a: SupplyStamp, e: Econ): boolean {
  if (a[0] !== e.cohorts || a[1] !== e.pipeline || a[2] !== e.deliveryQueue || a[3] !== e.deliveryQueue?.length) return false;
  let i = 4;
  for (const k of SUPPLY_CLASSES) {
    if (!Object.is(a[i++], e.stock?.[k]) || !Object.is(a[i++], e.darkSf?.[k]) || !Object.is(a[i++], e.brokeMonth?.[k])) return false;
  }
  return true;
}
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b) || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i] || !sameData((a as Record<string, unknown>)[ka[i]], (b as Record<string, unknown>)[ka[i]])) return false;
  }
  return true;
}
/** Two memo keys are the same read: equal length, and every entry the same value (Object.is: -0 is not 0). */
export function sameKey(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/**
 * TEST HOOK — THE CITY'S MONEY, LEG BY LEG (test/money-audit.mjs). Off in the
 * game: every call below is one branch on `on` and returns. `conserve`
 * reconciles the player's cash against `logBooks`; nothing did the same for
 * anybody else's money — the firms' cash, their partners' undrawn
 * commitments, the banks' capital, the builders' and the private owners'
 * cash, the fund vehicle. A write to one of those balances calls `mleg` with
 * what it was for and who was on the other side, and the audit asserts each
 * month that every balance moved by exactly the legs booked against it, and
 * that every payment between two agents the audit tracks left one and reached
 * the other in the same amount.
 *
 *   a    the account's owner: "rival:<id>", "bank:<name>", "holder:<id>",
 *        "landdev:<name>", "homebuilder:<name>", "builder:<id>", "gc:<id>",
 *        "city", "fund", "player"
 *   f    which balance: "cash", "uncalled", "line", "capital", "debt"
 *   d    signed: what the balance moved by
 *   cat  what the money was for (purchase, sale, noi, debtSvc, draw, repay…)
 *   cp   who was on the other side: another owner key, or "x:<who>" for
 *        money that enters or leaves the city (tenants, outside partners,
 *        brokers, the tax man, the bond market)
 *
 * Legs remember the state they were booked on, so a clone an action threw
 * away throws its legs away with it (the audit keeps only the legs of the
 * state it is holding). Nothing here touches the RNG or any number the game
 * reads.
 */
export interface MoneyLeg { s: object; a: string; f: string; d: number; cat: string; cp: string; seq: number }
export const moneyProbe: {
  on: boolean;
  seq: number;
  legs: MoneyLeg[];
  /** Called by advanceMonth on the month's fresh clone, before the tick runs. */
  onMonth?: (s: GameState) => void;
} = { on: false, seq: 0, legs: [] };
/** Book one leg (no-op unless the audit is running). */
export function mleg(s: object, a: string, f: string, d: number, cat: string, cp: string): void {
  if (!moneyProbe.on || !d) return;
  moneyProbe.legs.push({ s, a, f, d, cat, cp, seq: moneyProbe.seq++ });
}
/** A rival's account key. */
export const rk = (r: { id: string }): string => `rival:${r.id}`;
/**
 * WHICH COPIES' LEGS COUNT. An action works on a clone and either hands it
 * back (it becomes the state) or throws it away (a quote, a trial); a few
 * paths copy a finished clone back over the state (`Object.assign(s, work)`).
 * The audit keeps the legs of the state it ends up holding and of every copy
 * that state descends from or absorbed, so it records each clone's parent
 * here and each absorption with `madopt`. WeakMap: nothing is kept alive.
 */
const PROBE_PARENTS = new WeakMap<object, object[]>();
function mlineage(child: object, parent: object): void {
  const a = PROBE_PARENTS.get(child);
  if (a) a.push(parent); else PROBE_PARENTS.set(child, [parent]);
}
/** `into` has just absorbed `from` (Object.assign): `from`'s legs are `into`'s. No-op unless the audit is running. */
export function madopt(into: object, from: object): void {
  if (moneyProbe.on && into !== from) mlineage(into, from);
}
/** Forget where `s` came from (the audit's month starts here; the chain behind it would keep every old state alive). */
export function mcut(s: object): void { PROBE_PARENTS.delete(s); }
/** The copies whose legs belong to `s`: itself and everything it descends from or absorbed (test/money-audit.mjs). */
export function mancestry(s: object): Set<object> {
  const seen = new Set<object>([s]);
  const stack = [s];
  while (stack.length) {
    for (const p of PROBE_PARENTS.get(stack.pop()!) ?? []) if (!seen.has(p)) { seen.add(p); stack.push(p); }
  }
  return seen;
}

const ledgerSum = (l: DeedLedger) => {
  let v = 0;
  for (let i = 1; i < l.cf.length; i += 2) v += l.cf[i];
  return v;
};

function tagDeed(s: GameState, key: keyof Omit<BooksYear, "yr">, amt: number, bbl: string) {
  const sign = DEED_SIGN[key];
  if (!sign || !amt || !Number.isFinite(amt)) return;
  if (deedCfProbe.on) { const t = probeOf(s).tot; t[key] = (t[key] ?? 0) + amt; }
  const l = ((s.deedCf ??= {})[bbl] ??= { cf: [] });
  if (key === "bought" && amt > 0 && l.from === undefined) l.from = s.month;
  const cf = l.cf;
  const n = cf.length;
  // Cents, so a century-long ledger stays small in the save.
  if (n >= 2 && cf[n - 2] === s.month) cf[n - 1] = Math.round((cf[n - 1] + sign * amt) * 100) / 100;
  else cf.push(s.month, Math.round(sign * amt * 100) / 100);
}

/**
 * A COST THE DEED LEAVES BEHIND, put on its ledger at its exit with no cash
 * yet: a leasing commission still owed when a foreclosure took the building
 * (leasing.ts settleDeedPayablesAtExit). The firm pays it later, through the
 * books (`logBooks(..., settlesAccrual)`), and that cheque names no deed — its
 * cost is already here, dated the exit, so the exit's equity carries it.
 */
export function accrueToDeed(s: GameState, key: keyof Omit<BooksYear, "yr">, amt: number, bbl: string): void {
  if (!(amt > 0)) return;
  tagDeed(s, key, amt, bbl);
  if (deedCfProbe.on) { const a = (probeOf(s).accrued ??= {}); a[key] = (a[key] ?? 0) + amt; }
}

/**
 * MONTHLY IRR of dated flows, annualised (1+r)^12-1.
 *
 * The rate must be UNIQUE to be reported. Flows that change sign more than
 * once — a deed that paid out, then needed a capital call or a recourse
 * shortfall, then sold — can have two rates or none, and picking one of them
 * would be a number with nothing behind it. So the NPV is scanned over the
 * whole plausible range of monthly rates (-99% to +100%) and a rate is only
 * solved (by bisection) when the NPV crosses zero exactly once. Otherwise:
 * null, and the multiple speaks alone.
 */
export function deedIrr(cf: number[]): number | null {
  if (cf.length < 4) return null;
  let pos = false, neg = false;
  for (let i = 1; i < cf.length; i += 2) { if (cf[i] > 0) pos = true; if (cf[i] < 0) neg = true; }
  if (!pos || !neg) return null;
  const m0 = cf[0];
  const npv = (r: number) => {
    const lg = Math.log1p(r);
    let v = 0;
    for (let i = 0; i < cf.length; i += 2) v += cf[i + 1] * Math.exp(-(cf[i] - m0) * lg);
    return v;
  };
  // The scan: dense near zero where real buildings live, sparse at the ends.
  const grid: number[] = [];
  for (let k = -60; k <= 60; k++) {
    const x = k / 60;                       // -1..1
    grid.push(x < 0 ? -0.99 * x * x : 1.0 * x * x);
  }
  grid.sort((a, b) => a - b);
  let bracket: [number, number] | null = null, crossings = 0;
  let prevR = grid[0], prevF = npv(prevR);
  if (!Number.isFinite(prevF)) return null;
  for (let k = 1; k < grid.length; k++) {
    const r = grid[k];
    if (r === prevR) continue;
    const f = npv(r);
    if (!Number.isFinite(f)) return null;
    if (f === 0 || (f > 0) !== (prevF > 0)) { crossings++; bracket = [prevR, r]; }
    prevR = r; prevF = f;
  }
  if (crossings !== 1 || !bracket) return null;
  let [lo, hi] = bracket;
  let flo = npv(lo);
  // ...and only when the flows are an INVESTMENT: value falling as the rate
  // rises. A deed whose cash came out first and went in later (distributions,
  // then a call or a shortfall) is a loan from the deal to its owner, and
  // the rate that zeroes it is what that borrowing cost — its sign reads the
  // opposite way to a return (a 1.04x deed showed -1.7%). The multiple speaks.
  if (flo < 0) return null;
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) {
    const mid = (lo + hi) / 2;
    const f = npv(mid);
    if (f === 0) { lo = hi = mid; break; }
    if ((f > 0) === (flo > 0)) { lo = mid; flo = f; } else hi = mid;
  }
  const ann = Math.pow(1 + (lo + hi) / 2, 12) - 1;
  return Number.isFinite(ann) ? ann : null;
}

/**
 * CLOSE A DEED'S LEDGER INTO ITS EXIT. Call AFTER every cheque of the
 * disposition has been booked with the deed's bbl. The ledger is deleted
 * either way, so a deed bought back later starts clean.
 *
 * The ledger is trusted only when an acquisition cheque opened it at or
 * before the deed's `boughtM` and nothing pooled its cash with another deed.
 * Otherwise the exit carries no equity fields and the UI says nothing.
 */
export function closeDeedLedger(s: GameState, e: Exit): void {
  const l = s.deedCf?.[e.bbl];
  if (!l) return;
  delete s.deedCf![e.bbl];
  if (deedCfProbe.on) probeOf(s).closed += ledgerSum(l);
  if (!ledgerTrusted(l, e.boughtM)) return;
  const r = ledgerResult(l, e.boughtM);
  if (!r) return;
  e.equityIn = r.in;
  e.equityOut = r.out;
  e.irr = r.irr;
  if (l.plan && Number.isFinite(l.plan.irr)) e.planIrr = l.plan.irr;
}

/** closeDeedLedger's trust rule: opened by an acquisition cheque at or before `boughtM`, nothing pooled, not stamped. */
export function ledgerTrusted(l: DeedLedger, boughtM: number): boolean {
  return !l.pooled && !l.stamp && l.from !== undefined && l.from <= boughtM;
}

/** A ledger's totals and IRR — one rule for the player's exits and the firms' realised rows (step 9.14). Null when nothing went in. */
export function ledgerResult(l: DeedLedger, boughtM: number): DeedResult | null {
  let inn = 0, out = 0;
  for (let i = 1; i < l.cf.length; i += 2) { if (l.cf[i] < 0) inn -= l.cf[i]; else out += l.cf[i]; }
  if (inn <= 0) return null;
  return { in: Math.round(inn), out: Math.round(out), irr: deedIrr(l.cf), ...(ledgerTrusted(l, boughtM) ? { trusted: 1 as const } : {}) };
}

/** Mark a deed's ledger as not attributable to the deed alone. */
export function poolDeedLedger(s: GameState, bbl: string): void {
  ((s.deedCf ??= {})[bbl] ??= { cf: [] }).pooled = 1;
}

/**
 * FOLD ONE DEED'S LEDGER INTO ANOTHER'S — an assemblage makes several deeds
 * one site, and the site's equity is all of their equity. A lot with no
 * complete ledger of its own makes the site's ledger incomplete.
 */
export function mergeDeedLedger(s: GameState, from: string, into: string, fromBoughtM: number): void {
  foldDeedLedger((s.deedCf ??= {}), from, into, fromBoughtM);
}
/** mergeDeedLedger on any owner's ledger map (the player's, or a firm's: rivalLedger.ts). */
export function foldDeedLedger(map: Record<string, DeedLedger>, from: string, into: string, fromBoughtM: number): void {
  const a = map[from];
  const dst = (map[into] ??= { cf: [] });
  if (!a || a.pooled || a.from === undefined || a.from > fromBoughtM) dst.pooled = 1;
  if (!a) return;
  if (a.from !== undefined && (dst.from === undefined || a.from < dst.from)) dst.from = a.from;
  const byM = new Map<number, number>();
  for (const cf of [dst.cf, a.cf]) for (let i = 0; i < cf.length; i += 2) byM.set(cf[i], (byM.get(cf[i]) ?? 0) + cf[i + 1]);
  const out: number[] = [];
  for (const m of [...byM.keys()].sort((x, y) => x - y)) out.push(m, Math.round(byM.get(m)! * 100) / 100);
  dst.cf = out;
  if (a.stamp) dst.stamp = 1;
  delete map[from];
}

/**
 * A deed that left the book by a route with no exit record (a receiver's sale
 * of a crossed pool, an assemblage child) takes its ledger with it. Run once a
 * month; a no-op in the ordinary case.
 */
export function sweepDeedLedgers(s: GameState): void {
  if (!s.deedCf) return;
  for (const bbl of Object.keys(s.deedCf)) {
    if (s.holdings[bbl]) continue;
    if (deedCfProbe.on) probeOf(s).dropped += ledgerSum(s.deedCf[bbl]);
    delete s.deedCf[bbl];
  }
}

/**
 * DEEP-CLONE GAME STATE. Prefer `structuredClone` (same semantics, faster than
 * JSON round-trip). Falls back so older hosts still work. Every action path
 * that used to say `JSON.parse(JSON.stringify(s))` should call this instead —
 * one quantity, one implementation.
 */
export function cloneState<T>(s: T): T {
  if (moneyProbe.on) { const c = cloneStateRaw(s); mlineage(c as object, s as object); return c; }
  return cloneStateRaw(s);
}
/** cloneState without the money probe's lineage: a plain deep copy (structuredClone's result on plain data). */
export function clonePlain<T>(s: T): T { return cloneStateRaw(s); }
function cloneStateRaw<T>(s: T): T {
  if (typeof structuredClone === "function") {
    // The state is plain data — objects, arrays, primitives — and a plain
    // recursive copy of it is about twice as fast as structuredClone, which
    // the tick pays once a month on the whole state. It keeps
    // structuredClone's result on plain data exactly: shared references stay
    // shared, array holes stay holes, undefined-valued keys are kept, key
    // order is kept. Anything that is not plain data (a Map, a Date, a class
    // instance, a function) sends the whole clone back to
    // structuredClone.
    try {
      return plainClone(s);
    } catch (e) {
      if (e !== NOT_PLAIN) throw e;
      return structuredClone(s);
    }
  }
  return JSON.parse(JSON.stringify(s)) as T;
}

const NOT_PLAIN = new Error("not plain data");
function plainClone<T>(root: T): T {
  if (typeof root !== "object" || root === null) {
    if (typeof root === "function" || typeof root === "symbol") throw NOT_PLAIN;
    return root;
  }
  const seen = new Map<object, unknown>();
  const copy = (x: object): unknown => {
    const hit = seen.get(x);
    if (hit !== undefined) return hit;
    // A typed array (the household register's columns, households.ts) is
    // plain data too: copied whole, as structuredClone would.
    if (ArrayBuffer.isView(x) && !(x instanceof DataView)) {
      const out = (x as unknown as Uint8Array).slice();
      seen.set(x, out);
      return out;
    }
    if (Array.isArray(x)) {
      if (Object.getPrototypeOf(x) !== Array.prototype) throw NOT_PLAIN;
      const n = x.length;
      const out = new Array(n);
      seen.set(x, out);
      for (let i = 0; i < n; i++) {
        if (!(i in x)) continue;
        const v = x[i];
        if (typeof v === "object" && v !== null) out[i] = copy(v);
        else if (typeof v === "function" || typeof v === "symbol") throw NOT_PLAIN;
        else out[i] = v;
      }
      return out;
    }
    const proto = Object.getPrototypeOf(x);
    if (proto !== Object.prototype && proto !== null) throw NOT_PLAIN;
    const out: Record<string, unknown> = {};
    seen.set(x, out);
    for (const k of Object.keys(x)) {
      if (k === "__proto__") throw NOT_PLAIN;
      const v = (x as Record<string, unknown>)[k];
      if (typeof v === "object" && v !== null) out[k] = copy(v);
      else if (typeof v === "function" || typeof v === "symbol") throw NOT_PLAIN;
      else out[k] = v;
    }
    return out;
  };
  return copy(root as object) as T;
}

/**
 * A NEGOTIATION IN PROGRESS.
 *
 * Buying used to be one roll of a die: you named a number, an invisible seller
 * rolled against it, and a refusal told you nothing and left you nothing to do
 * except name another number and roll again. There was no counterparty in the
 * room and no way to read one.
 *
 * A negotiation is a conversation with a state: their number, your number, how
 * many times you have been round, and how much patience is left. You can see
 * the gap closing or not closing, which is the whole skill.
 */
/**
 * ONE NEGOTIATION, ON THE ONE RULEBOOK (negotiation.ts; the step-5 design,
 * COMPETITORS_STEP5_NEGOTIATION.md §1). Who is on each side: the player, a
 * firm (Rival.id), a private holder (owners.ts Holder.id) or a lender selling
 * what it took back.
 */
export type PartyRef =
  | { k: "player" }
  | { k: "firm"; id: string }
  | { k: "holder"; id: string }
  | { k: "lender"; id: string };

/** One offer, by one side, in one month. The last offer of each side is the one that stands (Restatement §39). */
export interface NegOffer {
  /** the month it was made */
  m: number;
  by: "buyer" | "seller";
  /** whole dollars, on the price tick */
  price: number;
  /** the seller's offer for its last month, or the firm buyer's at its horizon */
  final?: true;
  /** the buyer's terms (step 5 PR7) */
  terms?: { deposit: number; closeByM: number };
}

export interface Negotiation {
  /** `${bbl}|${partyKey(buyer)}`: one live talk per buyer per deed */
  id: string;
  bbl: string;
  via: "listing" | "approach" | "sale" | "quiet";
  buyer: PartyRef;
  seller: PartyRef;
  openedM: number;
  /** the month the seller's line starts: the listing's month, not the month this buyer turned up */
  t0: number;
  /** the seller's last month (Infinity: an owner who was approached, with no deadline) */
  T: number;
  /** what sets T: a listing's term, an executor's due date, a fund's end, a court, or none */
  clock: "listing" | "estate" | "fund" | "receiver" | "owner";
  /** the posted opening ask */
  A0: number;
  /** a talk with the player on a side: append-only. A firm's talk: each side's standing offer only (§39; firmDeals.ts postStanding). */
  offers: NegOffer[];
  state: "open" | "psa" | "closed" | "sold-elsewhere" | "expired" | "walked";
  /**
   * PUBLIC: why a talk ended other than by sale or expiry: a firm's walk
   * ("past-limit" at its horizon, "pursuit" when deals with more surplus took
   * its places or its cash), or the seller's situation (the deed listed, an
   * estate opened).
   */
  why?: "past-limit" | "pursuit" | "situation";
  psa?: { price: number; deposit: number; signedM: number; closeByM: number; consentByM?: number };
  /**
   * PRIVATE: the seller's floor, walk-away and target, and a firm buyer's
   * limit and horizon. Recomputed every month; kept only for the audit tests.
   * negotiation.ts negView never shows it.
   */
  priv?: { F: number; L: number; G: number; W?: number; Tb?: number; rho?: number; /** a firm buyer's opening */ b0?: number };
  /** a quiet firm-to-firm sale (via "quiet"): why the seller must sell, and its cause-ledger event, for the listing if the talk falls through (rivals.ts listForcedExit) */
  exit?: { reason: Listing["reason"]; whyId?: number };
}

export interface Talks {
  bbl: string;
  sellerKind: SellerKind;
  sellerName: string;
  yourPrice: number;       // your last offer
  theirPrice: number;      // their last counter — their ask, until they move
  round: number;           // how many times you have been back
  maxRounds: number;       // what this seller will tolerate
  openedM: number;
  final?: boolean;         // they have said take it or leave it
  /**
   * HOW MANY TIMES YOU HAVE COME BACK WITH THE SAME NUMBER.
   *
   * `round` counts the conversation; this counts the part of it where you said
   * nothing new. A seller reads a repeated offer as what it is — a buyer who is
   * not negotiating but waiting to be worn down — and the concession machinery
   * has no way to notice that without it. See `stallRisk` in acquire.ts.
   */
  stalls?: number;
  note: string;            // what they said, in words
  // UNDER CONTRACT. A price is agreed and nothing has moved yet: the deed is
  // reserved, the property is off everybody else's tape, and you have until
  // `closeByM` to place the debt and fund the equity. This is the whole reason
  // the negotiation no longer asks for a lender — you do not arrange financing
  // to make an offer, you arrange it because you have a deal.
  agreed?: boolean;
  agreedPrice?: number;
  closeByM?: number;
  /**
   * EARNEST MONEY, AND IT IS HARD.
   *
   * The expiry notice already said the seller "kept the deposit's worth of
   * goodwill" — describing a deposit that did not exist. Nothing was ever
   * posted, so signing a contract cost nothing and failing to fund one cost
   * nothing either, which is the whole reason you could not be trusted with
   * more than one at a time: the game had to stop you at the door because it
   * had no way to make the consequence real once you were through it.
   *
   * Post it and both problems go away. You can chase four buildings at once,
   * as anybody in this business does — and you can only sign what you can put
   * money behind, and only fund what you can actually fund. It is credited at
   * closing and gone if the clock runs out.
   */
  deposit?: number;
  /** Struck on an off-market approach, not a listing — there is no tape entry to keep alive. */
  offMarket?: boolean;
}

/**
 * WHAT YOU START WITH, AND IT IS A CHOICE NOW.
 *
 * The game shipped one number, $6M, which made the opening the same opening
 * every time. These three are different games rather than three difficulty
 * settings, which is the distinction CLAUDE.md draws: the money does not scale
 * anything, it decides how many mistakes you get before overhead eats you.
 *
 * The scale that makes them mean something: firm overhead measured $57K/yr at
 * the start and $131K by year seventeen, and a small building trades around
 * $0.5-2.5M. So $1M is one building outright or two levered with almost no
 * reserve; $5M is a real first fund with room to be wrong once. $10M and $20M
 * are institutional openings: enough to begin with a diversified book, but
 * still finite capital rather than a sandbox. An idle firm with $6M went
 * insolvent in year fifteen on overhead alone — at $1M it has closer to five,
 * which is why this is a starting choice and not a slider.
 *
 * [K: judgement, no source found — the player's opening bankroll is a game
 * setup choice, not a fact about the world.]
 */
export const START_CASH_CHOICES = [
  1_000_000,
  2_500_000,
  5_000_000,
  10_000_000,
  20_000_000,
] as const;
export type StartCash = (typeof START_CASH_CHOICES)[number];
/** [K: judgement, no source found — the default of the game setup choice above.] */
export const DEFAULT_START_CASH: StartCash = 2_500_000;
/** @deprecated the opening bankroll is chosen — see START_CASH_CHOICES. */
export const START_CASH = DEFAULT_START_CASH;
/**
 * THE CALENDAR HAS TO AGREE WITH THE PRICE TABLE.
 *
 * Reported: office rents reaching $2,000/sf by 2060. Measured over five seeds
 * at year 60 the quoted office rent runs $258-721 median and $386-1,122 at the
 * top — so $2,000 is the tail rather than the middle, but the direction of the
 * complaint is right and the reason is not the rent model.
 *
 * IN REAL TERMS THE MODEL IS CORRECT. Deflated by the engine's own CPI, the
 * dearest office in town at year 60 runs $111-220/sf across those seeds, which
 * is exactly where prime office sits in life. Real growth is about 1.2% a year
 * and inflation is 2-3%. Neither is aggressive; sixty years of compounding is.
 *
 * Every constant in this engine is calibrated against OBSERVED 2024 data and
 * says so — RENT_BASE cites JLL 2024 and Providence Class A asks, HARD_COST
 * cites current build costs. The campaign clock nevertheless opens in January
 * 2000: that is the fiction the game is written in (a century from the
 * millennium, the package README, the century harnesses). Nominal dollars are
 * therefore today's market wearing a 2000 date — a known labelling tension,
 * kept because the owner wants the century to read 2000→2100 and every stray
 * `2000 + month/12` copy in the tree agrees. Age maths and the month label
 * both read this single constant.
 *
 * Saved games carry a month index, not a year, so they reopen fine — the same
 * month simply prints against whatever START_YEAR is now.
 */
export const START_YEAR = 2000;
/**
 * WHAT A BANK BALANCE EARNS — the sweep rate, and it reads the policy rate.
 *
 * This was a flat one per cent, held there "because cash is a place to stand
 * between decisions, not a position." That is a balance decision wearing a
 * monetary label — CLAUDE.md's fake number #4, in so many words: a treasury
 * desk sweeps idle balances into money funds and T-bills nightly, and those
 * earn the short rate. In this engine's own Volcker-style eras the policy rate
 * runs double digits while deposits paid one per cent; in its ZIRP eras one
 * per cent was a gift. Neither is a market.
 *
 * The spread under the policy rate is two measured facts, kept apart because
 * they are two different things: what a Treasury bill yields under fed funds
 * (BILL_FUNDS_GAP_PCT — the same number a bank's own liquid assets earn in
 * lenders.ts bankFunding), and what the money fund holding the bills charges
 * for doing it (MMF_EXPENSE_PCT). Bills less the fee, floored at zero —
 * nobody pays you to hold your cash outside a deflation regime this engine
 * does not model at the deposit desk. This used to be one uncited 40bp that
 * mixed the two, while bankFunding priced the same bills at policy less 10bp:
 * one quantity, two answers.
 *
 * WHAT IT IS NOT KEYED TO: the engine's short index (regime.ts shortIndexFor).
 * That is a bank-credit benchmark — SOFR/LIBOR plus a credit term that blows
 * out when the banks are frightened — and bills do the opposite in a panic:
 * they trade UNDER fed funds as money runs to them (TB3SMFFM averaged -0.39pp
 * over Sep-Dec 2008). A money fund keyed to the short index would pay more the
 * more frightened the banks were. The gap is a constant here, a sourced
 * average; the flight-to-quality widening is a mechanism not yet modelled.
 *
 * If T-bills at 8% then read "too strong", that is 1981 being 1981 — and the
 * honest counterweights already exist: the CPI eating the real value, the
 * deals not done, the office (firm overhead runs whether or not the firm owns
 * a building, sim.ts), and the taxman — deposit interest is ordinary income
 * and joins January's taxable base in sim.ts, which a flat shelter-free 1%
 * never did. A cash-only firm at a 2.5M start nets about 1.3% a year after
 * both (seed 12007, 2026-11-27 playtest F6): that is the cost of carrying an
 * idle balance sheet, not a missing product.
 */
/** 3-month Treasury bill less effective fed funds: FRED TB3SMFFM monthly mean -0.11pp over 2000-2026 (median -0.14pp over 1954-2026; the 1954-2026 mean, -0.38pp, carries the Volcker-era gaps), computed 2026-11-27 [S]. */
export const BILL_FUNDS_GAP_PCT = 0.10;
/** Money-market fund expense ratio: 0.22%, the asset-weighted average for 2023 (ICI Research Perspective vol. 30 no. 2, "Trends in the Expenses and Fees of Funds, 2023", March 2024; 10th-90th percentile 0.12-0.70%) [S]. */
export const MMF_EXPENSE_PCT = 0.22;
/** What a 3-month Treasury bill yields, % a year, given the policy rate (floored at zero: no negative bill yields in this engine). */
export function billYield(policyPct: number): number {
  return Math.max(0, policyPct - BILL_FUNDS_GAP_PCT);
}
/** What swept cash earns, as a fraction a year: the bill yield less the money fund's fee. */
export function sweepApy(econ: { nat?: { policy?: number } } | undefined): number {
  const pol = econ?.nat?.policy;
  if (!Number.isFinite(pol)) return 0.01; // no national block yet (turn 0 / old save mid-load)
  // Floored at zero: near the zero bound funds waive their fees rather than
  // pay a negative yield (97% of money funds were waiving at year-end 2021,
  // ICI Research Perspective 30-2) — the waiver is the floor.
  return Math.max(0, (billYield(pol as number) - MMF_EXPENSE_PCT) / 100);
}

/**
 * THE OFFICE, BY THE YEAR: a fixed base plus ~28bps of gross asset value. One
 * formula for every firm — the player's tick charges it as G&A (sim.ts
 * firmOverheadMonthly, which the top bar also subtracts) and every
 * competitor's tick charges it out of the account (rivals.ts). It used to be
 * the same two literals typed in both places.
 *
 * Charged against what a firm is RESPONSIBLE for, not how many doors it has:
 * a firm running fifty million needs one analyst, a firm running five billion
 * needs a department, and the second is cheaper per dollar. A per-asset charge
 * looked reasonable and was not — it billed a small operator more overhead
 * than their building earned in NOI.
 *
 * THE WHOLE OFFICE IS IN THIS NUMBER: asset and property management, leasing
 * coordination, accounting, legal, insurance, the rent on the office. There
 * is no payroll to hire into, so nothing comes out of it — buildings are
 * professionally run at the market standard and this is what that costs.
 * And the fixed base is charged whether or not the firm owns anything: an
 * office with no buildings in it is a cost, not a strategy.
 */
export function firmOverheadAnnual(costIdx: number, gav: number): number {
  return 60_000 * costIdx + 0.0028 * gav;
}

/**
 * THE CAPITAL PLAN, as a share of gross asset value a year.
 *
 * Roofs, lifts, plant, the things that do not appear in an operating statement
 * and do not stop needing doing. It is charged automatically, every month, on
 * every building, because no owner writes this cheque one line item at a time
 * and asking the player to would be a chore rather than a decision. It lands on
 * the existing `capex` line in the Books.
 *
 * It is deliberately NOT enough on its own to hold an old building level. It
 * buys you time; the programmes in dev.ts buy you a grade. That is the whole
 * shape of the decision — the plan is the floor, the programme is the choice.
 *
 * SIZED TO WHAT OWNERS SPEND (2026-12-04). It was 0.34%, set to match what
 * the old automatic plan cost, and on the town's standing stock that came to
 * 3.0-3.4% of NOI (two seeds, opening). Building improvements on NCREIF
 * properties run $0.91/sf a year, 12.0% of NOI, with leasing capital (TI and
 * commissions) another 15.9% on top (He et al., "Economic Fundamentals,
 * Capital Expenditures and Asset Dispositions", AEA 2018, NCREIF data); all
 * capex runs 1.2-2.7% of market value by class (NMHC, "Explaining the Puzzle
 * of High Apartment Returns", NCREIF 1987-2016). 1.2% of value a year puts the
 * Fund plan on the opening stock at 12.0% (seed 12007) and 10.5% (550991) of
 * NOI. Every tier's wear multiplier (specWearMult) scales this bill, so cheap
 * plant was being under-charged in proportion — the main reason a Value box
 * cost nothing to own (BUILD_CLASS_PLAN.md §10).
 * [S~: the 12.0% includes discretionary renovation, so with the programmes
 * on top this is the high end of honest; Fannie Mae's $250/unit/yr
 * multifamily minimum (~0.125% of value) is a lender floor, not a spend.]
 */
export const CAP_PLAN_RATE = 0.012;

/**
 * THE SERVICE LEVEL, and why it is a decision rather than a chore.
 *
 * One choice per building, never asked about again. `opex` multiplies the
 * CONTROLLABLE half of the operating bill only — the fixed half (insurance,
 * the rates, the lift contract) does not care how well you run the place.
 * Measured against the actual owned book that is -1.2% of NOI at Lean and
 * +2.1% at Institutional: almost nothing.
 *
 * `aim` is where svcIdx settles, and svcIdx is where the money actually goes —
 * into whether tenants renew. A landlord who takes a point of NOI back off the
 * cleaning contract and loses a floor to it has made the oldest mistake in
 * this business, and until now the game could not represent it.
 *
 * [K: judgement, no source found — the opex multipliers and the service aims
 * are set by eye; Market at 1.00 is the definition of the sheet.]
 */
export const OPS_SERVICE = [
  { key: -1 as const, label: "Lean", opex: 0.90, aim: 0.22,
    blurb: "the lease minimum and no more — a point of NOI back, and the tenants notice within three years" },
  { key: 0 as const, label: "Market", opex: 1.00, aim: 0.55,
    blurb: "what a competent third-party manager delivers" },
  { key: 1 as const, label: "Institutional", opex: 1.12, aim: 0.90,
    blurb: "staffed, answered and immaculate — two points of NOI, and it keeps the covenants you want" },
];
export function serviceSpec(v?: -1 | 0 | 1) { return OPS_SERVICE[(v ?? 0) + 1]; }

/**
 * THE CAPITAL PLAN, ON A DIAL.
 *
 * `mult` is what you spend against CAP_PLAN_RATE; `lift` is what it buys,
 * in multiples of the month's wear. Fund at 1.15 is a shade ahead of decay,
 * which is what a properly funded reserve does and what this engine already
 * did before there was a choice — so the default changes nothing. Reposition
 * costs 1.8x and lifts 1.75x, deliberately sub-linear: the first dollar of
 * capital buys the most, and turning a building round through the reserve is
 * the slow, expensive way to do it. The sharp instrument is a programme.
 *
 * Deferring is free and it is sometimes right — for a three-year flip, for a
 * building you are emptying for demolition, for a month when the bank is on
 * you. It is ruinous over a twenty-year hold. That is the entire decision, and
 * it is the first time hold period has been a strategic variable.
 *
 * [K: judgement, no source found — spend multiples and lifts set by eye.]
 */
export const OPS_PLAN = [
  { key: 0 as const, label: "Defer", mult: 0, lift: 0,
    blurb: "nothing goes back in — free today, and the building goes off" },
  { key: 1 as const, label: "Fund", mult: 1, lift: 1.15,
    blurb: "roofs, lifts and plant on schedule — holds the line" },
  { key: 2 as const, label: "Reposition", mult: 1.8, lift: 1.75,
    blurb: "ahead of the wear — a grade back over a decade, at nearly twice the money" },
];
export function planSpec(v?: 0 | 1 | 2) { return OPS_PLAN[v ?? 1]; }

/** How fast tenants notice a change of service. 0.022/month is a 31-month half-life. [K: judgement, no source found for the half-life.] */
export const SVC_SPEED = 0.022;
/** Where a building's service index starts: OPS_SERVICE's Market aim. [K: judgement — equal to that aim, itself a judgement.] */
export const SVC_START = 0.55;
// The century is a MILESTONE, not a wall. A hundred years used to end the run
// on the spot, which turned the back half of a good campaign into a countdown
// and threw away the most interesting book in the game the moment it was
// finished being built. The clock keeps running; the century is something you
// pass, and the ledger closes when you lose it or choose to stop.
export const CENTURY_MONTHS = 1200; // Jan 2000 to Jan 2100

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(m: number): string {
  return `${MONTH_NAMES[((m % 12) + 12) % 12]} ${START_YEAR + Math.floor(m / 12)}`;
}

/**
 * The first July at least `minGap` months after `m`. Foreclosure sales do not
 * happen when the process finishes; they happen when the county holds its
 * sale, and the county holds one sale a year. (July is month index 6.)
 */
export function nextJulyAfter(m: number, minGap: number): number {
  const earliest = m + minGap;
  const intoYear = ((earliest % 12) + 12) % 12;
  return intoYear <= 6 ? earliest + (6 - intoYear) : earliest + (18 - intoYear);
}

/**
 * A LOAN THAT HAS STOPPED WORKING, and the conversation that follows.
 *
 * A default used to be an event: the balloon came due, you could not pay, the
 * building was sold at a distress price in the same tick and it went on your
 * record. That is the ENDING of a foreclosure, not a foreclosure — everything
 * interesting about being in trouble happens in the eighteen months before it,
 * across a table, with a lender who has their own problems.
 */
/**
 * A LOAN SOMEBODY IS SELLING, and the reason they are selling it.
 *
 * Nothing here is generated for the player's benefit. A desk brings paper to
 * market because it has stopped paying, or because the desk needs the capital
 * more than it needs the asset — and both of those are numbers you could have
 * read on the Research page a year earlier. See engine/notes.ts.
 */
export interface NoteOffer {
  id: string;
  bbl: string;
  address: string;
  lender: string;          // the desk selling it, and whose problem this is
  obligorId: string;       // whose loan it is
  obligor: string;
  face: number;            // unpaid principal
  ratePct: number;
  maturityM: number;
  perf: "performing" | "nonperforming";
  askPct: number;          // of face — the whole trade is in this number
  cure: number;            // the desk's own read on whether it gets repaid, 0-1
  offeredM: number;
  expiresM: number;
  why: string;             // why this desk is selling, in words
}

/**
 * PAPER YOU OWN.
 *
 * A claim on somebody else's rent, secured by a building you do not own and
 * cannot manage. It pays a coupon into your cash every month with no screen
 * and no button; it speaks to you exactly twice, when it stops paying and when
 * it resolves.
 */
export interface Note {
  id: string;
  bbl: string;
  address: string;
  originator: string;      // whose book it came off
  obligorId: string;
  obligor: string;
  face: number;
  ratePct: number;
  maturityM: number;
  perf: "performing" | "nonperforming";
  boughtM: number;
  basis: number;           // what you paid, which is what it carries at
  collected: number;       // coupon received to date
  mods: number;            // times you have modified it; one is the limit
  /**
   * YOU WROTE THIS PAPER. Not bought off a bank — originated from the private
   * credit sleeve. Maturity / sale payoff must clear the rival's debt and the
   * cityLoans row; purchased notes already left the bank ledger at buy.
   */
  privateOriginated?: boolean;
  /**
   * MISSED COUPON, ACCUMULATING. From the month it stops paying, the coupon it
   * is not paying piles up here — and it is a real claim: a borrower who
   * reinstates pays it all, with a penalty, and a sale that clears above the
   * principal owes you this on top before the borrower sees a cent.
   */
  arrears?: number;
  filedM?: number;         // you have filed to foreclose
  saleM?: number;          // the July it crosses the block — see engine/auction.ts
  /** The month it last told you something, so it cannot tell you twice. */
  toldM?: number;
}

/**
 * A RIVAL WANTS YOUR MONEY. Hard-money bridge — not a permanent bank product.
 * See PRIVATE_CREDIT.md.
 */
export interface PrivateCreditAsk {
  id: string;
  rivalId: string;
  rivalName: string;
  bbl: string;
  address: string;
  face: number;
  ratePct: number;
  /** Origination fee as a share of face — cash to you at close. */
  points: number;
  termM: number;
  ltv: number;
  asIs: number;
  why: string;
  offeredM: number;
  expiresM: number;
}

/**
 * A RIVAL (OR CORDAGE-LIKE DESK) WILL LEND TO YOU. Mirror of PrivateCreditAsk
 * with the obligor flipped — closes into Holding.loan so tickLoan / workouts
 * already apply. See PRIVATE_CREDIT.md Phase B.
 */
export interface PrivateBorrowQuote {
  id: string;
  lenderId: string;
  lenderName: string;
  bbl: string;
  address: string;
  principal: number;
  ratePct: number;
  /** Origination fee as a share of principal — keeps with the lender. */
  points: number;
  termM: number;
  ltv: number;
  asIs: number;
  why: string;
  offeredM: number;
  expiresM: number;
}

/**
 * A LOAN ON THE PUBLIC RECORD. Not yours — the street's. One row per
 * mortgaged rival building: who wrote it, what is owed, what the collateral
 * appraised for the day it was written. The balance is reconciled monthly
 * against the borrower's aggregate debt, so the record and the street table
 * cannot disagree. See engine/ledger.ts.
 */
export interface CityLoan {
  /** Counted on the borrower's credit record as a default and not yet cured (debt.ts noteLoanDefault; step 9.08b). */
  dflt?: true;
  bbl: string;
  lender: string;
  obligorId: string;
  balance: number;
  ratePct: number;
  originM: number;
  maturityM: number;
  /** The appraisal at origination — LTV-then against LTV-now is the statement's whole story. */
  origValue: number;
  /** Asset class at origination, for the concentration ledger. */
  klass: string;
  status: "current" | "watch" | "workout";
  /** The sheet the desk wrote it off (debt.ts PRODUCTS id). Absent on rows written before loans were originated. */
  product?: string;
  /** Consecutive months this loan's payment was not made (rivalDebt.markPayments). */
  arrearsMs?: number;
  /**
   * WHO HOLDS THE PAPER WHEN IT IS NO LONGER A DESK'S: "player" when you bought
   * the note, or the id of the firm that did. The borrower still owes it, so the
   * row stays on the record; it is off every desk's book (loanbook.ts).
   */
  heldBy?: string;
  /**
   * FLOATING PAPER FLOATS (2026-10-15). The margin over the short index the
   * desk wrote it at, and the cap the borrower bought at the closing. Absent
   * on fixed paper. See rivalDebt.repriceFloating.
   */
  spread?: number;
  cap?: { strike: number; expiresM: number };
  /** The cause-ledger event of its most recent default (why.ts). */
  whyId?: number;
  /**
   * THE DESK'S COVENANT FILE ON THIS LOAN, the player's `loan.sweep` and
   * `cleanQs` (debt.ts tickLoan): tripped at a quarter-end test the row
   * failed (on watch: its building short of its coupon, or living on an
   * extension), lifted after two clean quarter-end tests. Read only by the
   * borrower's lender file (rivalDebt.ts markPayments). Step 9.08a.
   */
  covTrip?: true;
  cleanQs?: number;
  /**
   * THE SHARE THE NAMED DESK HOLDS. A loan bigger than any desk in town can
   * carry is syndicated: the lead keeps what its capital and single-name room
   * allow and sells the rest to banks out of town, which take their share of
   * any loss. Absent = all of it.
   */
  share?: number;
}

/** A private owner's mortgage (streetLoans.ts). */
export interface StreetLoan {
  /** Counted on the borrower's credit record as a default and not yet cured (debt.ts noteLoanDefault; step 9.08b). */
  dflt?: true;
  bbl: string;
  lender: string;
  /** The register's holder id, and the name the Banks page prints. */
  holderId: string;
  holder: string;
  balance: number;
  ratePct: number;
  /** Floating paper: the margin over the short index. */
  spread?: number;
  product: string;
  originM: number;
  maturityM: number;
  klass: string;
  status: "current" | "watch" | "default";
  /** Consecutive months the payment was not made. */
  arrearsMs: number;
  /** The building's net operating income after tax at the last read, a year. */
  noiYr: number;
  /** Its appraisal at the last read. */
  value: number;
  /** Times the desk has extended the balloon rather than file. */
  extensions?: number;
  /** The month the balloon fell due and was not repaid — a maturity default, until refinanced. */
  balloonM?: number;
  /** The cause-ledger event of its default (why.ts). */
  whyId?: number;
  /** The share the named desk holds; the rest is participated out of town (see CityLoan.share). */
  share?: number;
  /** The month its owner read the takeout in the maturity window (streetLoans.ts maturityReviews, step 8 8.13), once a term. */
  leadM?: number;
  /** The takeout gap that read found (balance less the most a desk with room would write), kept in the holder's reserve until the balloon. */
  gap?: number;
}

export interface Workout {
  bbl: string;
  lender: string;
  startM: number;
  /** notice -> the clock is running; forbearance -> you bought time; foreclosure -> they have filed. */
  stage: "notice" | "forbearance" | "foreclosure";
  cause: "balloon" | "covenant" | "arrears";
  /**
   * THE JUNIOR'S FILE. Missed mezz coupons with the senior still current: the
   * mezz holder opened it, the cure is the junior's own missed coupons, and
   * the senior bank is not a party to it.
   */
  junior?: boolean;
  /** What has to be paid, or the loan balance if it is the whole thing. */
  cure: number;
  /** The month it is decided one way or the other. */
  decideM: number;
  /** How many times you have been to them about this building. */
  asks: number;
  /**
   * KEEPING IT CURRENT OUT OF THE OTHER BUILDINGS.
   *
   * A maturity default where the borrower keeps paying is the commonest
   * situation in commercial real estate and it almost never goes to the steps:
   * the lender has a performing loan they would rather not own, the borrower
   * has income elsewhere, and the two of them let it run month to month while
   * a refinancing or a sale is arranged. That is what this flag is. It costs
   * the ordinary payment plus default-rate interest, it holds the clock only
   * while the cheque actually clears, and it stops working the moment they
   * file — once it is with the court a payment is not a cure, the arrears are.
   */
  servicing?: boolean;
  /** Months the player has held it off this way, for the news and the panel. */
  servicedMs?: number;
  missedMs: number;
  /** They have noticed the sale: the July your building crosses the block. */
  saleM?: number;
  /**
   * DEFAULT-RATE INTEREST, ACCRUING. An accelerated loan is not serviced — the
   * cheque stops and the meter runs against the collateral instead, which is
   * why the credit bid in July is bigger than the balance you remember.
   */
  accrued?: number;
}

/**
 * ONE LOT ON THE JULY DOCKET.
 *
 * A completed foreclosure does not hand anybody a deed. It produces a sale —
 * once a year, in July, on the courthouse steps, everything in the county that
 * has finished the process crosses the block together. The noteholder credit-
 * bids up to what it is owed; cash bids above that pay the noteholder off in
 * full and take the building; anything above the debt goes to the borrower who
 * just lost it, because that is the law.
 */
/** One line of what the hammer did to a number you registered. */
export interface AuctionResultRow {
  bbl: string;
  address: string;
  /** won · outbid · paidoff (your debt cleared) · nocash · pulled · lostyours */
  outcome: "won" | "outbid" | "paidoff" | "nocash" | "pulled" | "lostyours";
  yourBid: number;
  price: number;
  winner?: string;
  note?: string;
}

export interface AuctionLot {
  id: string;
  bbl: string;
  address: string;
  /**
   * note        — you hold the mortgage; your debt is the credit bid.
   * bank        — a lender foreclosing on somebody on the street.
   * receiver    — a dead firm's building, sold for whatever it brings.
   * yours       — YOUR building; your lender is the one credit-bidding.
   */
  kind: "note" | "bank" | "receiver" | "yours";
  /** Everything owed: principal, arrears, legal. The credit-bid ceiling. */
  debt: number;
  /** Who is foreclosing — a lender name, a receiver, or your own shop. */
  holder: string;
  borrowerId?: string;
  borrower?: string;
  noteId?: string;          // kind "note": which of your notes this settles
  /** The referee's minimum. Below this the lot is struck to the foreclosing party. */
  upset: number;
  /** What the flyer says it might be worth, as-is. No diligence, no warranty. */
  est: number;
  /** Your registered bid, if any. Ten per cent is down the day you register. */
  yourBid?: number;
}

/**
 * A LENDER'S FILE ON SOMEBODY ELSE. A bank that has run out of patience with a
 * firm on the street notices a sale; the borrower has until the July auction
 * to catch up, and most of the ones who recover do — which is why watching
 * this list is not the same as owning it.
 */
export interface BankForeclosure {
  bbl: string;
  lender: string;
  firmId: string;
  firm: string;
  debt: number;
  noticedM: number;
  saleM: number;
}

/**
 * Does a building closing today join auto-lease? The firm's explicit choice
 * (GameState.autoLeaseNew) when it has made one; otherwise yes if any building
 * already in the book is on auto — an owner running the book on auto wants the
 * next deed run the same way, and one who answers their own letters does not.
 */
export function autoLeaseOnClose(s: GameState): boolean {
  if (s.autoLeaseNew !== undefined) return s.autoLeaseNew;
  return Object.values(s.holdings ?? {}).some((h) => !!h.autoLease && !h.groundLeased);
}

/** One print on the cap tape (propmarket.ts). */
/** One class as one firm sees it (beliefs.ts). */
export interface ClassBelief {
  /** real effective rent as the firm has seen it, one point a quarter, oldest first (ten years) */
  seen: number[];
  /** the real rent growth it expects, a share a year (extrapolated from `seen`) */
  g: number;
  /** today's rent as it sees it against its own ten-year memory */
  dev: number;
  /** the vacancy it believes the class runs at */
  vac: number;
  /** the growth in occupied space it believes, a share a month */
  dg: number;
  /** the cap rate its broker quotes, % (the class read as of the shop's last trade) */
  cap: number;
  /** what this quarter's read was built from: leases its broker showed it, its own feet, the survey's age in months */
  nC: number; ownSf: number; lagM: number;
}
export interface AgentBelief {
  /** month of the last update */
  m: number;
  /** its brokerage (broker.ts house shops: "b0".."b2") */
  shop: string;
  c: Record<BuiltClass, ClassBelief>;
}

export interface CapPrint {
  m: number;
  k: BuiltClass;
  bbl: string;
  /** "t" a closed trade; "b" a round that did not close (bid-ask midpoint); "s" a broker's survey indication */
  kind: "t" | "b" | "s";
  /** the cap rate the price (or bid) implies on the appraiser's own income, % */
  c: number;
  /** the same at the ask, where there was one, % */
  ca?: number;
  /** location 0-1, condition index 0-1, build spec 0-1 */
  x: [number, number, number];
  /** evidence weight: 1 marketed; 0.5 distress, never exposed, or a bid that did not close */
  w: number;
  /** the winning bidder's debt rate, %, where a named bidder priced it */
  rd?: number;
  /** named bidders in the round */
  nb?: number;
  /** the trade's cause-ledger event */
  why?: number;
  /** the seller was under compulsion: a fund at the end of its life, a merchant builder's exit, a non-core trim, an estate, a receiver, a book over its covenant, a balloon it cannot refinance or pay (Listing.reason) */
  f?: 1;
  /** the location risk premium the market charged this building when it printed, points (value.ts locRiskPremium): the appraiser takes it out before the print enters the grid; absent on prints from before 2026-11-29 (read as none) */
  lp?: number;
}

/**
 * A TIME-DUMMY HEDONIC GRID AND THE APPRAISER WHO READS IT (propmarket.ts).
 * `S*` are the within-calendar-year (demeaned) weighted cross-products of
 * the closed years — the sufficient statistics of a regression with a free
 * level every year; `cur` is the open year's raw sums; `yrs` each closed
 * year's totals (its mean, for the market's own volatility). `x`/`P` are the
 * appraiser's current log level at the reference and its variance; `s0`/`n0`
 * the opening survey's dispersion, a prior on the residual variance.
 */
export interface ApprIndex {
  nYr: number; W: number; Szz: number[]; Szy: number[]; Syy: number;
  cur?: { yr: number; W: number; sz: number[]; sy: number; szz: number[]; szy: number[]; syy: number };
  yrs: { yr: number; W: number; sz: number[]; sy: number }[];
  x: number; P: number; s0: number; n0: number;
  /** the land index's reference evidence: "s", the broker's panel (propmarket.ts zLand); absent on a grid kept before it */
  ref?: "s";
}

/** A class's cap read-out (propmarket.ts tickCapRead). */
export interface CapRead {
  /** weighted prints in the window, and the window in months (0 = none in three years: the read is stale) */
  n: number; win: number;
  /** the appraisers' read at the reference building (the index), and the window's quartiles restated to it, % */
  med: number; p25: number; p75: number;
  /** the window's own weighted median restated to the reference — what the deals alone say, before the appraisers weigh it against what they knew; and the index's standard error, % */
  raw?: number; se?: number;
  /** the grid the read restated its window through: location, condition, spec, and an unclosed bid, a broker's indication, a distress sale, a compelled seller (log cap per unit) */
  adj?: number[];
  /** median age of the evidence, months */
  ageM: number;
  /** median best-bid cap less ask cap on rounds bid on, points (wide = a thin market) */
  bidAsk?: number;
  /** buyers' median debt rate on the prints, %, and its move on the year before */
  debt?: number; dDebt?: number;
  /** rounds that drew no qualified bid; closed trades in the window */
  noBid: number; trades: number;
  /** the cause-ledger event for this read */
  why?: number;
}

/**
 * One month's contests for new term loans in one segment (income, junior,
 * land), by count and sums in points a year: how far under the best other
 * desk's quote the winner was (`gapSum`, over `n - sole` contests with a
 * rival quote), and what the winner charged over its own economic cost on
 * that loan (`marginSum`: funding, the loan's loss, running cost, capital).
 * `sole` counts loans only one desk would write.
 */
export interface LoanCompete { n: number; sole: number; gapSum: number; marginSum: number; }
