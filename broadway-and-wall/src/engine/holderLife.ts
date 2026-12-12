/**
 * WHO A PRIVATE HOLDER IS (competitor rebuild step 8, design D3, PR 8.03).
 *
 * A holder on the register is people, or money that answers to people: a
 * family and its children, a partnership of a few owners, a builder who kept
 * what he built, an estate in the hands of its executors, a pension board.
 * This file founds them, once, from sourced distributions:
 *
 *   PRINCIPALS  the head's age at the anchor (SCF 2022 owners of investment
 *               real estate; ABS 2020 construction owners for builders), sex,
 *               whether a couple (SCF), the spouse two years younger (CPS);
 *   PARTNERS    two where the name is two surnames (owners.ts nameFor), else
 *               the SOI spread of partners per partnership; a general
 *               partnership or an LLC by the SOI entity shares;
 *   HEIRS       children ever born (CPS Fertility Supplement), at the
 *               mother's age by the birth rates households.ts uses (ASFR);
 *               collateral heirs where there is no issue (EPTL 4-1.1);
 *   BASIS       a backward walk of the line: the basis steps up at the latest
 *               death after the family came in (§1014); a widow(er) holding
 *               jointly gets half (§2040(b));
 *   MIND        the holder's kind of money (firmMind.ts CAPITAL) with its
 *               own place in the row (r_h, ltvTarget_h), and its plans;
 *   SITUATION   its dated needs: an estate's statutory clock, a balloon
 *               inside REFI_LEAD_M.
 *
 * Founding values come from firmMind.ts `founding` (a holder's own
 * character, namespaced `hmind:`) and deaths from life.ts (nature). No RNG
 * stream is read or advanced (test/rng-discipline.mjs RNG_FREE): a life is a
 * pure function of the seed, the holder, its generation and the anchor, so
 * it is memoized here like the register and never stored. Only what is not
 * derivable goes on the state: s.lifeAnchorM, and s.holderLife for events
 * that later PRs apply (8.08 on).
 *
 * From 8.06 the floor reads it: the lock-in on a taxed holder's deferred
 * gain is priced on its principals' lives (lockInShare). The exit dice
 * (owners.ts EXIT_HAZARD) still run the register until 8.12. Holders'
 * principals are the one exception to ECONOMY.md "NO AGE, NO MORTALITY"
 * (decided by realism in step 8: a family's basis steps up when its people
 * die, and no model of what a family will sell for is right without it).
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { START_YEAR } from "./types";
import { founding, capitalRow, holderPremiumPp, institutionSource, type CapitalSource, type PlanKind } from "./firmMind";
import { deathAgeAfter, deathAgeBetween, lifeU, annuity, survival, type Life, type Sex } from "./life";
import { ASFR } from "./households";
import { taxStatusOf, revealedPremium, ESTATE_DUE_M, type TaxStatus } from "./holderFloor";
import { INCOME_PLANS, holderPlanValues, type PlanValue } from "./plans";
import type { Holder } from "./owners";
import { register, holdingsOf } from "./owners";
import { REFI_LEAD_M } from "./rivals";
import type { DealView } from "./propmarket";

// ------------------------------------------------------------------ sources

/**
 * The age of the head of a family that owns investment real estate, bands
 * [from, to) and shares [S~: SCF 2022, the share of families in each age band
 * owning other residential or nonresidential property, times the share of
 * families in the band; normalised].
 */
const OWNER_AGE: [number, number, number][] = [[25, 35, 0.09], [35, 45, 0.14], [45, 55, 0.175], [55, 65, 0.235], [65, 75, 0.23], [75, 90, 0.13]];
/** The owner of a construction firm, by age [S~: Census ABS 2020, owners of NAICS 23 employer firms by age]. */
const BUILDER_AGE: [number, number, number][] = [[25, 35, 0.08], [35, 45, 0.19], [45, 55, 0.28], [55, 65, 0.30], [65, 80, 0.15]];
/** Families owning investment real estate headed by a married or cohabiting couple [S~: SCF 2022]. */
const COUPLE_SHARE = 0.75;
/** A family head without a partner who is a woman [S~: SCF 2022 / CPS 2022 ASEC, single-headed families]. */
const SINGLE_FEMALE = 0.55;
/** Widowed among people 65 and over, men and women [S~: CPS 2022 ASEC, marital status]. */
const WIDOWED_65: Record<Sex, number> = { m: 0.11, f: 0.31 };
/** A husband's age over his wife's, years [S~: CPS 2022, mean age difference of married couples about two years]. */
const SPOUSE_GAP_Y = 2;
/** Children ever born to women aged 40-50 [S~: CPS June 2022 Fertility Supplement]; the last row is five or more. */
const CHILDREN: [number, number][] = [[0, 0.16], [1, 0.19], [2, 0.35], [3, 0.18], [4, 0.08], [5, 0.04]];
/** A birth that is a boy [D: about 105 boys per 100 girls at birth, CDC NVSS]. */
const BOY_SHARE = 105 / 205;
/** Partners beyond two in a real-estate partnership: geometric, most have two or three [S~: SOI partnership returns, real estate]. */
const PARTNER_GEOM = 0.5;
/** Partnerships in real estate filed as general partnerships; the rest are LLCs and LPs [S~: SOI 2019 partnership returns by entity type]. */
const GENERAL_SHARE = 0.12;
/** Employer firms majority-owned by women [S~: Census ABS 2020, 21%]; in construction, 9% [S~: ABS 2020, NAICS 23]. */
const OWNER_FEMALE = 0.21;
const BUILDER_FEMALE = 0.09;
/**
 * The age a self-employed owner stops working, bands [from, to) and shares
 * [S~: Health and Retirement Study, exits from self-employment by age —
 * Cahill, Giandrea & Quinn, "Are Gender Differences Emerging in the
 * Retirement Patterns of the Self-Employed?" (BLS WP 2013) and "Retirement
 * Patterns and the Macroeconomy" (2015): the self-employed retire later than
 * wage earners, a median near 67-68 and a long tail past 75].
 */
const RETIRE_AGE: [number, number, number][] = [[55, 62, 0.17], [62, 66, 0.25], [66, 70, 0.24], [70, 75, 0.18], [75, 85, 0.16]];
/**
 * Divorces a year per married woman, by her age [S~: ACS 2022 one-year
 * estimates via NCFMR (Bowling Green), refined divorce rate by age — about
 * 34, 21, 17, 14, 9 and 4 per 1,000 married women under 25, 25-34, 35-44,
 * 45-54, 55-64 and 65 and over; the overall 14.6]. Rows: [age below, rate].
 */
const DIVORCE_RATE: [number, number][] = [[25, 0.034], [35, 0.021], [45, 0.017], [55, 0.014], [65, 0.009], [Infinity, 0.004]];
/** Letters testamentary issue about three months after a death [S~: NY Surrogate's Court practice]. */
export const LETTERS_M = 3;
/** Distribution waits seven months after letters for creditors [S: SCPA 1802]. */
export const CREDITORS_M = 7;

// ------------------------------------------------------------------ records

export type HolderForm =
  | "family" | "developer" | "general_partnership" | "llc"
  | "estate"      // in administration on its own clock
  | "trust"       // a day-one estate whose life beneficiary is alive (A/B clause, 8.10)
  | "settled"     // a day-one estate long since distributed to its heirs
  | "institution" | "lender";

export interface LifePerson {
  role: "head" | "spouse" | "partner" | "decedent" | "child" | "parent";
  sex: Sex;
  bornM: number;
  /** The game month this person dies (history if before the anchor). */
  diedM: number;
}

export interface HolderLives {
  id: string; gen: number; anchorM: number; form: HolderForm;
  principals: LifePerson[];
  /** The principals' children, in birth order. */
  heirs: LifePerson[];
  /** No issue: the estate goes to collateral relatives (EPTL 4-1.1). */
  collateral: boolean;
  /** The month the basis was set and how (§1014 at a death; §2040(b) half at a joint holder's). */
  basis: { m: number; how: "purchase" | "stepped_up" | "half_stepped_up" };
  /** A day-one estate's statutory clock (from the last death). */
  estate?: { diedM: number; lettersM: number; taxDueM: number; distM: number };
}

/** A sum the holder owes on a date (a co-heir's or a late partner's share, 8.10-8.11; an estate's tax, 8.09). */
export interface DatedNeed {
  dueM: number;
  /** what is owed, before interest */
  usd: number;
  /** interest a year on what is unpaid past `sinceM` (CPLR 5004's 9% on a §73 payout) */
  ratePct: number; sinceM: number;
  /** "buyout": a share bought from co-owners or a late partner's estate; "estateTax" (to the treasury); "commission" (the executors', SCPA 2307) */
  what: "buyout" | "estateTax" | "commission";
  /** whose: the estate or heirs being paid (for the news and the report) */
  to: string;
}

/** What an event writes when it changes a holder (8.08 on). Absent for a holder nothing has happened to. */
export interface HolderLifeState {
  gen: number;
  /** event ids applied, so a month replayed (the opening's back-dated turns) applies nothing twice */
  applied?: string[];
  /** sums falling due (the reserve, 8.07, keeps them; payMonth's sweep leaves them in the account) */
  needs?: DatedNeed[];
  /** deeds whose basis stepped up at a death (§1014, §2040(b), §743(b)), holderEvents.ts stepUp */
  stepped?: Record<string, import("./holderEvents").SteppedBasis>;
  /** the exclusion a first-dying spouse left unused, ported to the survivor (§2010(c)(4)), in this town's dollars then */
  dsue?: number;
  /** the month an event put the holder's book under review (sim.ts refreshListings) */
  reviewM?: number;
  /** why, where it is not a death: the managing owner retired (8.19), a divorce (8.21) — the listing's reason */
  reviewWhy?: "retire" | "divorce";
  /** the month the last managing owner retired and the book went to a paid manager (8.19) */
  retiredM?: number;
  /** principals (by index in this generation) who left the holding alive — a general partner bought out at retirement (8.19), a spouse at a divorce (8.21) */
  left?: number[];
  /** a divorce (8.21): the month, and how the marital share was settled */
  divorce?: { m: number; how: "buyout" | "sale" };
  /**
   * FROM GENERATION 1 (8.10): who holds it now — the heirs who kept it, the
   * successor first — their children, the month they took it, and the form
   * they hold in. livesOf reads these in place of a founding.
   */
  people?: LifePerson[];
  heirs?: LifePerson[];
  anchorM?: number;
  form?: HolderForm;
  /** an estate opened at the last death on the record (8.10's minimal clock; 8.09 adds its tax), or a trust ended at its life beneficiary's */
  estate?: { diedM: number; lettersM: number; taxDueM: number; distM: number; reason: "estate" | "trust"; doneM?: number };
  /** a day-one A/B trust (8.10): the bypass (B) share, which does not step up at the second death */
  trust?: { bShare: number };
  /** an heir family office seated as a firm (8.10): its id */
  firmId?: string;
  /** a general partnership dissolved at a partner's death (§62(4)) and continued by the survivors (8.11) */
  dissolvedM?: number;
  /** the estate's bill as its executors assessed it (8.09, holderEvents.ts levyEstate): the tax, the commission, what the Graegin rung raised, what went to market, and the month the §6161 extension runs to */
  levy?: { m: number; taxUsd: number; nyUsd: number; commissionUsd: number; borrowed: number; sold: number; extendedM?: number };
}

// ------------------------------------------------------------------ founding

const fd = (s: Pick<GameState, "seed">, id: string, what: string) => founding(s, `hmind:${id}`, what);
const monthOfYear = (y: number) => Math.round((y - START_YEAR) * 12);

/** An age from bands [from, to, share]: one uniform picks the band, a second the age inside it. */
function ageFrom(u: number, v: number, bands: [number, number, number][]): number {
  const tot = bands.reduce((a, b) => a + b[2], 0);
  let x = u * tot;
  for (const [a0, a1, w] of bands) {
    if (x < w) return a0 + v * (a1 - a0);
    x -= w;
  }
  const last = bands[bands.length - 1];
  return last[0] + v * (last[1] - last[0]);
}
/** A mother's age at a birth, by the birth rates households.ts uses [S: CDC NVSS 2023, ASFR by five-year band]. */
function birthAge(u: number, v: number): number {
  return ageFrom(u, v, ASFR.map((w, i) => [15 + 5 * i, 20 + 5 * i, w] as [number, number, number]));
}
function pick<T>(u: number, rows: [T, number][]): T {
  const tot = rows.reduce((a, r) => a + r[1], 0);
  let x = u * tot;
  for (const [v, w] of rows) { if (x < w) return v; x -= w; }
  return rows[rows.length - 1][0];
}

interface Ctx { s: Pick<GameState, "seed">; id: string; gen: number; anchorM: number }

/** A person alive at the anchor at `age`: born then, dying by the table (conditional on being alive). */
function living(c: Ctx, role: LifePerson["role"], sex: Sex, age: number, i: number | string): LifePerson {
  const bornM = c.anchorM - Math.round(12 * age);
  const T = deathAgeAfter(sex, age, lifeU(c.s.seed, c.id, c.gen, i));
  return { role, sex, bornM, diedM: Math.max(c.anchorM + 1, bornM + Math.round(12 * T)) };
}

/** The children of a mother born at `motherBornM`, in birth order, each with its own life. */
function childrenOf(c: Ctx, motherBornM: number): LifePerson[] {
  const n = pick(fd(c.s, c.id, `g${c.gen}:kids`), CHILDREN);
  const out: LifePerson[] = [];
  for (let j = 0; j < n; j++) {
    const b = birthAge(fd(c.s, c.id, `g${c.gen}:kid${j}`), fd(c.s, c.id, `g${c.gen}:kidAge${j}`));
    const sex: Sex = fd(c.s, c.id, `g${c.gen}:kidSex${j}`) < BOY_SHARE ? "m" : "f";
    const bornM = motherBornM + Math.round(12 * b);
    const T = deathAgeAfter(sex, 0, lifeU(c.s.seed, c.id, c.gen, `c${j}`));
    out.push({ role: "child", sex, bornM, diedM: bornM + Math.max(1, Math.round(12 * T)) });
  }
  return out.sort((a, b) => a.bornM - b.bornM);
}

/**
 * A FAMILY AT THE ANCHOR: the head (and spouse), their children, and the
 * line behind them for the basis. The previous generation (the head's
 * parents) must have died before the anchor, or they would hold it: each
 * parent's death is drawn inside the window from the head's birth to the
 * anchor, and the later of the two is the line's last death [D].
 */
function family(c: Ctx, bands: [number, number, number][], femaleSingle: number, sinceM: number) {
  const { s, id, gen } = c;
  const age = ageFrom(fd(s, id, `g${gen}:age`), fd(s, id, `g${gen}:ageIn`), bands);
  const couple = fd(s, id, `g${gen}:couple`) < COUPLE_SHARE;
  const headSex: Sex = couple ? "m" : fd(s, id, `g${gen}:sex`) < femaleSingle ? "f" : "m";
  const head = living(c, "head", headSex, age, 0);
  const principals = [head];
  // the children's mother: the wife, a woman head, or (a man alone) a mother the gap younger
  const motherAge = headSex === "f" ? age : Math.max(18, age - SPOUSE_GAP_Y);
  if (couple) principals.push(living(c, "spouse", "f", motherAge, 1));
  const heirs = childrenOf(c, c.anchorM - Math.round(12 * motherAge));
  // the line behind: both parents dead before the anchor, the later death the step-up (§1014)
  const pb = birthAge(fd(s, id, `g${gen}:pb`), fd(s, id, `g${gen}:pbIn`));
  const mAge = age + pb, fAge = mAge + SPOUSE_GAP_Y;
  const mT = deathAgeBetween("f", pb, mAge, lifeU(s.seed, id, gen, "pm"));
  const fT = deathAgeBetween("m", pb + SPOUSE_GAP_Y, fAge, lifeU(s.seed, id, gen, "pf"));
  const parentDiedM = Math.max(c.anchorM - Math.round(12 * (mAge - mT)), c.anchorM - Math.round(12 * (fAge - fT)));
  let basis: HolderLives["basis"] = parentDiedM > sinceM ? { m: parentDiedM, how: "stepped_up" } : { m: sinceM, how: "purchase" };
  // a widow(er) who held jointly: the spouse's half stepped up at that death (§2040(b)) [K: joint form]
  if (!couple && age >= 65 && fd(s, id, `g${gen}:widow`) < WIDOWED_65[headSex]) {
    const spSex: Sex = headSex === "m" ? "f" : "m";
    const spAge = headSex === "m" ? age - SPOUSE_GAP_Y : age + SPOUSE_GAP_Y;
    const T = deathAgeBetween(spSex, Math.max(18, spAge - (age - 18)), spAge, lifeU(s.seed, id, gen, "sp"));
    const diedM = c.anchorM - Math.round(12 * (spAge - T));
    if (diedM > basis.m) basis = { m: diedM, how: "half_stepped_up" };
  }
  return { principals, heirs, basis };
}

/**
 * A DAY-ONE ESTATE: the register calls it an estate, so its head is dead.
 * The death is drawn inside the window the family has held (since `since`)
 * by the table, conditional on it falling there [D]. A spouse who survived
 * is the life beneficiary of a trust (8.10) while alive; the estate's clock
 * runs from the last death: letters, the §6075 return, SCPA 1802's
 * creditors' period. Past distribution it is settled heirs.
 */
function dayOneEstate(c: Ctx, sinceM: number): Pick<HolderLives, "form" | "principals" | "heirs" | "basis" | "estate"> {
  const { s, id, gen } = c;
  const age = ageFrom(fd(s, id, `g${gen}:age`), fd(s, id, `g${gen}:ageIn`), OWNER_AGE);
  const couple = fd(s, id, `g${gen}:couple`) < COUPLE_SHARE;
  const sex: Sex = couple ? "m" : fd(s, id, `g${gen}:sex`) < SINGLE_FEMALE ? "f" : "m";
  const a0 = Math.max(18, age - (c.anchorM - sinceM) / 12);
  const T = deathAgeBetween(sex, a0, age, lifeU(s.seed, id, gen, 0));
  const bornM = c.anchorM - Math.round(12 * age);
  const decedent: LifePerson = { role: "decedent", sex, bornM, diedM: Math.min(c.anchorM - 1, bornM + Math.round(12 * T)) };
  const principals = [decedent];
  const motherAge = sex === "f" ? age : Math.max(18, age - SPOUSE_GAP_Y);
  let lastM = decedent.diedM;
  let alive = false;
  if (couple) {
    const atD = motherAge - (c.anchorM - decedent.diedM) / 12;
    const sT = deathAgeAfter("f", atD, lifeU(s.seed, id, gen, 1));
    const spBorn = c.anchorM - Math.round(12 * motherAge);
    const sp: LifePerson = { role: "spouse", sex: "f", bornM: spBorn, diedM: Math.max(decedent.diedM + 1, spBorn + Math.round(12 * sT)) };
    principals.push(sp);
    if (sp.diedM > c.anchorM) alive = true; else lastM = sp.diedM;
  }
  const heirs = childrenOf(c, c.anchorM - Math.round(12 * motherAge));
  const lettersM = lastM + LETTERS_M, taxDueM = lastM + ESTATE_DUE_M;
  const estate = { diedM: lastM, lettersM, taxDueM, distM: Math.max(lettersM + CREDITORS_M, taxDueM) };
  const form: HolderForm = alive ? "trust" : c.anchorM < estate.distM ? "estate" : "settled";
  return { form, principals, heirs, basis: { m: decedent.diedM, how: "stepped_up" }, estate: alive ? undefined : estate };
}

/** Partners in a partnership: two for a two-surname name ("Holloway & Tarrant"), else the SOI spread. */
function partnersOf(c: Ctx, h: Holder): LifePerson[] {
  const two = /^[^&]+ & [^&\s]+$/.test(h.name) && !/(Sons|Daughters)$/.test(h.name);
  let n = 2;
  if (!two) {
    // geometric beyond two: P(n) = (1-p)^(n-2) p, read at the founding uniform, at most six
    const u = fd(c.s, c.id, `g${c.gen}:partners`);
    n = Math.min(6, 2 + Math.floor(Math.log(Math.max(1e-9, 1 - u)) / Math.log(1 - PARTNER_GEOM)));
  }
  const out: LifePerson[] = [];
  for (let i = 0; i < n; i++) {
    const age = ageFrom(fd(c.s, c.id, `g${c.gen}:p${i}age`), fd(c.s, c.id, `g${c.gen}:p${i}in`), OWNER_AGE);
    const sex: Sex = fd(c.s, c.id, `g${c.gen}:p${i}sex`) < OWNER_FEMALE ? "f" : "m";
    out.push(living(c, "partner", sex, age, i));
  }
  return out;
}

const LIVES = new Map<string, HolderLives>();

/** The anchor of every life in this game: the opening (0) or, for an old save, the month it was first loaded. */
export const lifeAnchorOf = (s: Pick<GameState, "lifeAnchorM">) => s.lifeAnchorM ?? 0;

/**
 * THE HOLDER'S PEOPLE. Pure in (seed, holder, generation, anchor), memoized.
 * A family that used to be a firm (rivals.ts tickRivalRetirements) takes its
 * people from the firm's mind, anchored at the month it wound up.
 */
export function livesOf(s: GameState, h: Holder): HolderLives {
  const gen = s.holderLife?.[h.id]?.gen ?? 0;
  let anchorM = lifeAnchorOf(s);
  const firm = h.id.startsWith("x") ? s.rivals?.find((r) => `x${r.id}` === h.id) : undefined;
  if (firm) {
    let pinM = Infinity;
    for (const k in s.deedHolder ?? {}) { const p = s.deedHolder![k]; if (p.id === h.id && p.m < pinM) pinM = p.m; }
    if (Number.isFinite(pinM)) anchorM = Math.max(anchorM, pinM);
  }
  const st = s.holderLife?.[h.id];
  if (st?.people && st.anchorM !== undefined) anchorM = st.anchorM;
  // KEYED ON WHO THE HOLDER IS, NOT ITS ID ALONE (2026-12-12). The register's
  // ids are `${tier[0]}${i}` (owners.ts buildRegister), so a major holder and a
  // middle one share "m0", "m1", ... Keyed on the id, whichever of the two an
  // instance read first answered for both, and what a month read depended on
  // what that instance had read before: the opening read major m1 (a
  // partnership since 1897) and month 1, in the same instance, handed middle
  // m1 (a local owner since 1954) the partnership's people, where the sim
  // worker, which never ran the opening, worked out its own (seed 550991: the
  // month after the opening listed 109 deeds where the town was opened, 107 in
  // the worker; test/worker-determinism.mjs, test/memo-purity.mjs). Everything
  // the lives are drawn from besides the id and generation (tier, kind, since)
  // is in the key, so two holders never share an entry. The ids themselves
  // still collide (s.holderLife, holderEvents.ts deathsAt's byId); that is
  // deterministic, not a memo fault, and is left to its own change.
  const key = `${s.seed}|${anchorM}|${h.id}|${gen}|${h.tier}|${h.kind}|${h.since}`;
  const got = LIVES.get(key);
  if (got) return got;
  const c: Ctx = { s, id: h.id, gen, anchorM };
  if (st?.people) {
    // A LATER GENERATION (8.10): the heirs who kept it, on their own lives
    // (drawn at their birth in the generation before), stepped up when they took it.
    const out: HolderLives = {
      id: h.id, gen, anchorM, form: st.form ?? "family", principals: st.people, heirs: st.heirs ?? [],
      collateral: !(st.heirs?.length), basis: { m: anchorM, how: "stepped_up" },
    };
    LIVES.set(key, out);
    return out;
  }
  const sinceM = monthOfYear(h.since);
  let out: HolderLives;
  const base = { id: h.id, gen, anchorM, collateral: false };
  if (h.kind === "institution" || h.kind === "lender") {
    out = { ...base, form: h.kind, principals: [], heirs: [], basis: { m: sinceM, how: "purchase" } };
  } else if (firm) {
    const people = firm.mind?.people ?? [];
    const principals = people.map((p, i) => {
      const bornM = monthOfYear(p.born) + Math.floor(12 * fd(s, h.id, `g${gen}:p${i}month`));
      const sex: Sex = fd(s, h.id, `g${gen}:p${i}sex`) < OWNER_FEMALE ? "f" : "m";
      return living(c, i === 0 ? "head" : "partner", sex, Math.max(18, (anchorM - bornM) / 12), i);
    });
    const head = principals[0];
    const heirs = head ? childrenOf(c, head.sex === "f" ? head.bornM : head.bornM + 12 * SPOUSE_GAP_Y) : [];
    out = { ...base, form: "family", principals, heirs, basis: { m: sinceM, how: "purchase" } };
  } else if (h.kind === "estate") {
    out = { ...base, ...dayOneEstate(c, sinceM) };
  } else if (h.kind === "partnership") {
    const form = fd(s, h.id, `g${gen}:entity`) < GENERAL_SHARE ? "general_partnership" : "llc";
    out = { ...base, form, principals: partnersOf(c, h), heirs: [], basis: { m: sinceM, how: "purchase" } };
  } else {
    const dev = h.kind === "developer";
    const f = family(c, dev ? BUILDER_AGE : OWNER_AGE, dev ? BUILDER_FEMALE : SINGLE_FEMALE, sinceM);
    out = { ...base, form: dev ? "developer" : "family", ...f };
  }
  out.collateral = out.form !== "institution" && out.form !== "lender" && out.form !== "general_partnership" && out.form !== "llc" && out.heirs.length === 0;
  if (LIVES.size > 200_000) LIVES.clear();
  LIVES.set(key, out);
  return out;
}

/**
 * THE CHILDREN OF A PERSON WHO TAKES A BOOK (8.10), founded once for the
 * generation `gen`: their mother is the person, or (a man) a wife the CPS gap
 * younger [K: the successor's household as the register's families are].
 */
export function foundHeirs(s: GameState, id: string, gen: number, anchorM: number, head: LifePerson): LifePerson[] {
  const c: Ctx = { s, id, gen, anchorM };
  return childrenOf(c, head.sex === "f" ? head.bornM : head.bornM + 12 * SPOUSE_GAP_Y);
}

// ------------------------------------------------------------------ the mind

export interface HolderMind {
  capital: CapitalSource;
  /** r_h: its required return over the loan index, points, inside its row's range. */
  premiumPp: number;
  /** ltvTarget_h: the leverage it runs at, inside its row's [lo, max]; and the ceiling. */
  ltvTarget: number; ltvMax: number;
  plans: PlanKind[];
  tax: TaxStatus;
}

/**
 * WHAT KIND OF MONEY A HOLDER IS (design §2.1; firmMind.ts CAPITAL) — the one
 * reading, for its floor (holderFloor.ts holderKeep, revealPremium) and its
 * mind (holderMind, selfManaged) alike, so the premium a holder sells on is
 * the premium it borrows, plans and manages on.
 *
 * An investment trust is a non-traded REIT. Any other institution is read by
 * its name as the firms' are (firmMind.ts institutionSource): an insurer's or
 * a pension board's direct holding is a separate account; an endowment's or
 * a fund's is core money. An old family with a major book (or a firm's
 * family wound up into one, "Family Holdings") is a family office; a smaller
 * family is a private owner-operator. A partnership or LLC of named partners
 * holding indefinitely and managing its own buildings (selfManaged) is an
 * owner-operator, not a syndicator: a syndicator raises LP money deal by deal
 * on a 5-7 year hold and pays out at the sale (the CAPITAL row), and nothing
 * in the register's partnerships does either [D: their form and principals,
 * livesOf, founded from SOI partnership counts]. A trust's trustee and an
 * executor run family money; heirs who have settled the estate are owners
 * like any family. A builder that keeps what it built is a developer that
 * holds. A lender's own book is not a holder's keep (its floor is
 * holderFloor.ts recoveryFloor); its row is core money only where something
 * reads one. No RNG.
 */
export function holderCapital(s: GameState, h: Holder): CapitalSource {
  switch (h.kind) {
    case "institution": return /Investment Trust/.test(h.name) ? "reit_nontraded" : institutionSource(h.name);
    case "lender": return "core_open_end";
    case "developer": return "developer_owner";
    case "partnership": return "private_operator";
    case "estate": return livesOf(s, h).form === "settled" ? "private_operator" : "family_office";
    default: return h.tier === "major" || /Family Holdings$/.test(h.name) ? "family_office" : "private_operator";
  }
}

/**
 * THE MONTH A HOLDER'S BASIS IN A DEED WAS SET (step 8 8.05, 8.22): the month
 * the deed last traded, else its holder's basis (livesOf basis.m). A basis set
 * by a purchase in the year the register records (Holder.since) has no month
 * on the record: the deed's own place in that year stands in for it, off a
 * hash of the parcel (a scheduler with no decision in it), or every such deed
 * would review in January [D]. Read by the review calendar (sim.ts
 * deedBasisMonth, cached there) and the opening note (streetLoans.ts
 * openingNote). No RNG.
 */
export function holderBasisMonth(s: GameState, h: Holder, bbl: string): number {
  const traded = s.lastTradeM?.[bbl];
  if (traded !== undefined) return traded;
  const b = livesOf(s, h).basis;
  let m = b.m;
  if (b.how === "purchase") {
    let x = 2166136261;
    for (let i = 0; i < bbl.length; i++) { x ^= bbl.charCodeAt(i); x = Math.imul(x, 16777619); }
    m += (x >>> 0) % 12;
  }
  return m;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** The holder's mind: its row, its own place in the row (founded, [taste]), its plans and its tax status. */
export function holderMind(s: GameState, h: Holder): HolderMind {
  const capital = holderCapital(s, h);
  const row = capitalRow(capital);
  return {
    capital,
    // the same founded premium step 5's floor reads (one character per holder)
    premiumPp: holderPremiumPp(s, h.id, capital),
    ltvTarget: r2(row.ltv[0] + (row.ltv[2] - row.ltv[0]) * fd(s, h.id, "ltv")),
    ltvMax: row.ltv[2],
    plans: row.plans.filter((p) => INCOME_PLANS.has(p) || p === "reposition"),
    tax: taxStatusOf(h),
  };
}

/** K_h: the holder's best plan for a deed it holds, on its own mind (plans.ts holderPlanValues). Null for a lender's book. */
export function holderKeepPlan(s: GameState, parcels: ParcelTable | undefined, h: Holder, rec: ParcelRecord, view?: DealView | null, bbl?: string): PlanValue | null {
  if (h.kind === "lender") return null;
  const hm = holderMind(s, h);
  // a premium it revealed by buying this deed (8.04) is its return on it
  const rev = bbl !== undefined ? revealedPremium(s, h.id, bbl) : undefined;
  if (rev !== undefined) hm.premiumPp = rev;
  return holderPlanValues(s, parcels, h.id, hm, rec, view)[0] ?? null;
}

// ------------------------------------------------------------- the lock-in

/**
 * A DIRECT HOLDER'S EXPECTED HOLD: twelve years [S: Ghent, "What's Driving
 * the Hold?", Real Estate Economics 2021 (NCREIF/RCA direct holdings; private
 * owners hold longer than funds, a median near a decade and more)]. A sale
 * arrives at the constant hazard with that median: λs = ln 2 / 12 [D].
 */
export const DIRECT_HOLD_Y = 12;
export const lambdaSale = () => Math.LN2 / DIRECT_HOLD_Y;

/**
 * THE SHARE OF AN INDIVIDUAL'S BUILDINGS HELD BY HEIRS (step 8 8.23), in the
 * steady state of two ways a building leaves an owner: a sale, at λs (the
 * direct hold above), and a death, at λd. The last transfer of a deed was a
 * death with probability λd / (λd + λs) [D]. λd is the constant hazard with
 * the same expected wait: one over the owner's remaining lifetime, averaged
 * over the owners' ages (OWNER_AGE, SCF), a couple's last survivor
 * (COUPLE_SHARE, SPOUSE_GAP_Y) or a single head (SINGLE_FEMALE), on the
 * table (life.ts survival) [D]. No RNG.
 */
let INHERITED: number | undefined;
export function inheritedShare(): number {
  if (INHERITED !== undefined) return INHERITED;
  const ahead = (S: (t: number) => number) => { let e = 0; for (let t = 0; t < 80; t++) e += (S(t) + S(t + 1)) / 2; return e; };
  const one = (sex: Sex, a: number) => (t: number) => survival(sex, a + t) / Math.max(1e-12, survival(sex, a));
  let e = 0, w = 0;
  for (const [a0, a1, share] of OWNER_AGE) {
    const a = (a0 + a1) / 2;
    const m = one("m", a), f = one("f", Math.max(18, a - SPOUSE_GAP_Y));
    const last = ahead((t) => 1 - (1 - m(t)) * (1 - f(t)));
    const single = SINGLE_FEMALE * ahead(one("f", a)) + (1 - SINGLE_FEMALE) * ahead(m);
    e += share * (COUPLE_SHARE * last + (1 - COUPLE_SHARE) * single);
    w += share;
  }
  const ld = w / e, ls = lambdaSale();
  return (INHERITED = ld / (ld + ls));
}

/** One slice of the deferred gain: its share ω and the lives whose deaths step it up, with how (single, joint, last survivor). */
export interface LockSlice { w: number; lives: Life[]; mode: "single" | "joint" | "last" }

/**
 * WHOSE DEATHS STEP THE BASIS UP (§1014), slice by slice (design D6). The
 * tax a holder defers on a sale it has not made is wiped at a death; who
 * dies and how much that wipes depends on the form it holds in:
 *
 *  - a couple holding jointly: the first death steps up the decedent's half
 *    [S: §2040(b)], the second the survivor's — half on the joint life, half
 *    on the last survivor [K: spousal joint form];
 *  - one person: the single life;
 *  - a partnership or an LLC: each member's share steps up at that member's
 *    death [S: §743(b), with the §754 election made, K; a general
 *    partnership dissolves at a partner's death, §62(4) NY Partnership Law,
 *    which reaches the same step-up], equal shares [K];
 *  - nobody alive on the line (a death the month has not yet processed):
 *    the heirs, equal shares in common [S: EPTL 4-1.1].
 *
 * Empty for a holder that is not people (an institution, a lender, an
 * estate, which holds on its stepped-up basis already).
 */
export function lockSlices(s: GameState, h: Holder): LockSlice[] {
  if (h.kind === "institution" || h.kind === "lender" || h.kind === "estate") return [];
  const L = livesOf(s, h);
  const lifeOf = (p: LifePerson): Life => ({ age: Math.max(0, (s.month - p.bornM) / 12), sex: p.sex });
  // a partner bought out at retirement or a spouse at a divorce (8.19, 8.21) holds none of it
  const gone = new Set(s.holderLife?.[h.id]?.left ?? []);
  const alive = L.principals.filter((p, j) => !gone.has(j) && p.diedM > s.month && p.bornM <= s.month);
  const couple = alive.length === 2 && alive.some((p) => p.role === "head") && alive.some((p) => p.role === "spouse");
  if (couple) {
    const lives = alive.map(lifeOf);
    return [{ w: 0.5, lives, mode: "joint" }, { w: 0.5, lives, mode: "last" }];
  }
  const who = alive.length ? alive : L.heirs.filter((p) => p.diedM > s.month && p.bornM <= s.month);
  return who.map((p) => ({ w: 1 / who.length, lives: [lifeOf(p)], mode: "single" as const }));
}

/**
 * THE PRESENT VALUE OF THE TAX A KEEPER EXPECTS TO PAY (design D6), per
 * dollar of tax a sale today would owe: a sale arrives at hazard λs and the
 * tax is paid only if it comes before the death that steps the slice up, at
 * the holder's own rate r: E[e^{−r τs} 1{τs < τd}] = λs · ā(r + λs) on the
 * slice's lives [D: ∫ λs e^{−(λs + r) t} S(t) dt]. Null where there are no
 * lives to read (the caller uses the sale-only form λs/(λs + r)).
 */
export function lockInShare(s: GameState, h: Holder, r: number): number | null {
  const sl = lockSlices(s, h);
  if (!sl.length) return null;
  const ls = lambdaSale(), d = Math.max(1e-6, r + ls);
  let x = 0;
  for (const k of sl) x += k.w * ls * annuity(k.lives, d, k.mode);
  return Math.min(1, Math.max(0, x));
}

// ------------------------------------------------------------- retirement

/**
 * WHO MANAGES ITS OWN BUILDINGS (step 8 8.19, design D19): an owner-operator
 * (firmMind.ts CAPITAL private_operator) in the small and middle tiers — a
 * family whose head runs the book, a partnership or LLC whose members do.
 * Such an owner pays no manager: the street's NOI pays MGMT_FEE (value.ts),
 * and it keeps that fee for its own work while it works [S: the fee is what
 * the market charges for the job, CORE Advisors 2026; IREM]. A major family's
 * office, an estate's executors, a builder and an institution pay one.
 */
export function selfManaged(s: GameState, h: Holder): boolean {
  if (h.tier === "major" || (h.kind !== "local" && h.kind !== "partnership")) return false;
  const L = livesOf(s, h);
  if (L.form !== "family" && L.form !== "general_partnership" && L.form !== "llc") return false;
  return holderCapital(s, h) === "private_operator";
}
/** Which principals manage: a family's head [K: the head runs the book, the spouse does not], every partner or member. */
export function managers(L: HolderLives): number[] {
  if (L.form === "family") { const j = L.principals.findIndex((p) => p.role === "head"); return j >= 0 ? [j] : []; }
  return L.principals.map((_, j) => j);
}
/** The month principal `j` retires, founded once on the self-employed exit curve (RETIRE_AGE); never before the anchor's age bands allow. */
export function retireMOf(s: GameState, h: Holder, L: HolderLives, j: number): number {
  const p = L.principals[j];
  const R = ageFrom(fd(s, h.id, `g${L.gen}:ret${j}`), fd(s, h.id, `g${L.gen}:retIn${j}`), RETIRE_AGE);
  return p.bornM + Math.round(12 * R);
}
/**
 * THE MONTH THE HOLDER STOPS MANAGING ITS OWN BOOK: the last of its managers
 * to retire or die (a member who has left is out of it). Null for a holder
 * that does not manage itself; a month already behind for one retired.
 */
export function managesUntilM(s: GameState, h: Holder): number | null {
  if (!selfManaged(s, h)) return null;
  const L = livesOf(s, h);
  const gone = new Set(s.holderLife?.[h.id]?.left ?? []);
  let end = -Infinity;
  for (const j of managers(L)) {
    if (gone.has(j)) continue;
    const p = L.principals[j];
    end = Math.max(end, Math.min(p.diedM, retireMOf(s, h, L, j)));
  }
  return Number.isFinite(end) ? end : null;
}
/**
 * WHAT MANAGING IT ITSELF IS WORTH TO THE HOLDER on one building: the fee it
 * does not pay (`mgmtYr`, MGMT_FEE of the building's income) for as long as
 * it still manages, discounted at its own rate r — an annuity certain to the
 * month it stops: fee · (1 − e^{−rT}) / r [D]. Past that month its keep pays
 * the manager like anyone's, and the deed is reviewed (holderEvents.ts).
 */
export function selfManagementPV(s: GameState, h: Holder, mgmtYr: number, r: number): number {
  if (!(mgmtYr > 0)) return 0;
  const end = managesUntilM(s, h);
  if (end === null || end <= s.month) return 0;
  const T = (end - s.month) / 12;
  return r > 1e-9 ? mgmtYr * (1 - Math.exp(-r * T)) / r : mgmtYr * T;
}

// ------------------------------------------------------------- divorce

/**
 * THE MONTH A COUPLE ON THE REGISTER DIVORCES, or null (step 8 8.21, design
 * D21): the wife's age-specific divorce hazard (DIVORCE_RATE) from the
 * anchor, read against one founded uniform as an exponential clock —
 * the first month the hazard accumulated since the anchor reaches −ln(1 − u)
 * [D: inverse of a piecewise-constant hazard] — and only while both live.
 * The marriage's duration is not on the record; age carries it [S~].
 */
export function divorceMOf(s: GameState, h: Holder, L: HolderLives): number | null {
  if (L.form !== "family" && L.form !== "developer") return null;
  const head = L.principals.find((p) => p.role === "head");
  const wife = L.principals.find((p) => p.role === "spouse");
  if (!head || !wife) return null;
  const end = Math.min(head.diedM, wife.diedM);
  let need = -Math.log(Math.max(1e-12, 1 - fd(s, h.id, `g${L.gen}:divorce`)));
  let m = L.anchorM;
  for (const [below, rate] of DIVORCE_RATE) {
    const bandEnd = Number.isFinite(below) ? wife.bornM + 12 * below : end;
    if (bandEnd <= m) continue;
    const to = Math.min(bandEnd, end);
    const H = rate * (to - m) / 12;
    if (need <= H) return m + Math.max(1, Math.ceil(12 * need / rate));
    need -= H;
    m = to;
    if (m >= end) break;
  }
  return null;
}

// ------------------------------------------------------------- the situation

export interface Situation {
  /** An estate in administration: its statutory dates. */
  estate?: HolderLives["estate"] & { inAdministration: boolean };
  /** Balloons falling due within REFI_LEAD_M. */
  maturities: { bbl: string; maturityM: number; balance: number }[];
  /** The month its managing owner retired (8.19). */
  retiredM?: number;
  /** A divorce in the family (8.21). */
  divorce?: { m: number; how: "buyout" | "sale" };
}
/** A holder's dated needs this month (the reserve, 8.07, and the review events, 8.13, read them). */
export function situationOf(s: GameState, h: Holder): Situation {
  const L = livesOf(s, h);
  const out: Situation = { maturities: [] };
  if (L.estate && L.form === "estate" && s.month < L.estate.distM) out.estate = { ...L.estate, inAdministration: true };
  const e = s.holderLife?.[h.id]?.estate;
  if (e && e.doneM === undefined) out.estate = { diedM: e.diedM, lettersM: e.lettersM, taxDueM: e.taxDueM, distM: e.distM, inAdministration: true };
  for (const k in s.streetLoans ?? {}) {
    const x = s.streetLoans![k];
    if (x.holderId === h.id && x.maturityM - s.month <= REFI_LEAD_M) out.maturities.push({ bbl: x.bbl, maturityM: x.maturityM, balance: x.balance });
  }
  const st = s.holderLife?.[h.id];
  if (st?.retiredM !== undefined) out.retiredM = st.retiredM;
  if (st?.divorce) out.divorce = st.divorce;
  return out;
}

/**
 * THE HOLDER'S DATED NEEDS INSIDE `horizonM` (design D7): what it owes on a
 * date and has not paid (with the interest running on it), plus the gap a
 * balloon falling due inside the horizon leaves over what its kind of money
 * would borrow against the building (holderMind ltvMax × the deed's value) [D].
 * `maturing` is the holder's notes, when the caller has them grouped.
 */
export function datedNeeds(
  s: GameState, h: Holder, horizonM = 12, maturing?: { balance: number; value: number; maturityM: number; gap?: number }[],
): number {
  let usd = 0;
  for (const n of s.holderLife?.[h.id]?.needs ?? []) {
    // an estate's bills are kept whatever their date: an executor distributes nothing before the estate's debts and taxes are paid [S: SCPA 1802; EPTL 11-1.5]
    if (n.dueM - s.month > horizonM && n.what === "buyout") continue;
    usd += n.usd * (1 + n.ratePct / 100 * Math.max(0, s.month - n.sinceM) / 12);
  }
  if (maturing?.length) {
    let ltvMax = -1;
    for (const x of maturing) {
      if (x.maturityM - s.month > horizonM) continue;
      if (ltvMax < 0) ltvMax = h.kind === "lender" ? 0 : holderMind(s, h).ltvMax;
      // the gap over what its kind of money borrows, or the takeout gap its maturity window read (8.13), the larger
      usd += Math.max(0, x.balance - ltvMax * x.value, x.gap ?? 0);
    }
  }
  return usd;
}

/**
 * THE DEATH AN ESTATE IN ADMINISTRATION RUNS FROM (the floor's §6075 clock):
 * one opened at a death on the record (holderEvents.ts), or a day-one
 * estate's own, until it distributes. Undefined once settled.
 */
export function estateDeathM(s: GameState, h: Holder): number | undefined {
  const e = s.holderLife?.[h.id]?.estate;
  if (e) return e.doneM === undefined ? e.diedM : undefined;
  if (h.kind !== "estate" || s.holderLife?.[h.id]?.people) return undefined;
  const L = livesOf(s, h);
  return L.form === "estate" && L.estate && s.month < L.estate.distM ? L.estate.diedM : undefined;
}

// ------------------------------------------------------------------ the state

/**
 * EVERY LIFE HAS AN ANCHOR. A new game anchors at its opening; a save from
 * before lives existed anchors at the month it is first loaded, so the
 * people on it are drawn alive then and no backlog of deaths falls due at
 * once. Idempotent: a second load is a no-op. The lives themselves are
 * derived (livesOf), so nothing else is written.
 */
export function ensureHolderLives(s: GameState): void {
  if (s.lifeAnchorM === undefined) s.lifeAnchorM = s.month ?? 0;
}

// ------------------------------------------------------------------ the tell

/** Why a holder is under pressure: what the record shows has a date on it. */
export type PressureWhy = "estate" | "buyout" | "maturity" | "dissolved" | "retired" | "divorce";
/**
 * THE HOLDERS UNDER PRESSURE (step 8 8.18, design D18): the private holders
 * whose situation has a date on it that the market can read off the public
 * record — an estate in administration (letters testamentary and the
 * probate file are public, SCPA 1401 ff.), a buyout owed to co-heirs or a
 * late partner's estate, a balloon falling due within REFI_LEAD_M that
 * the takeout will not cover (the recorded mortgage, its maturity and what
 * the building now borrows), a partnership dissolved at a
 * partner's death (§62(4)). It replaced holdersLikelyToSell, a hashed
 * "readiness" past READY_TELL: a tell is what a broker reads, not a die.
 * A retirement (8.19) and a divorce (8.21) are dated too. The biggest
 * books first.
 */
export function holdersUnderPressure(s: GameState, parcels: ParcelTable): { h: Holder; n: number; why: PressureWhy[] }[] {
  const due = new Set<string>();
  for (const k in s.streetLoans ?? {}) {
    const x = s.streetLoans![k];
    // a balloon inside the year that its takeout will not cover (the gap its
    // maturity window read, streetLoans.ts maturityReviews), or one already
    // in default: a balloon a desk will simply roll is no pressure on anyone
    if (x.maturityM - s.month <= REFI_LEAD_M && ((x.gap ?? 0) > 0 || x.status === "default")) due.add(x.holderId);
  }
  const out: { h: Holder; n: number; why: PressureWhy[] }[] = [];
  for (const h of register(s, parcels)) {
    if (h.kind === "lender") continue;
    const why: PressureWhy[] = [];
    const st = s.holderLife?.[h.id];
    if (estateDeathM(s, h) !== undefined) why.push("estate");
    if (st?.needs?.some((n) => n.what === "buyout")) why.push("buyout");
    if (due.has(h.id)) why.push("maturity");
    if (st?.dissolvedM !== undefined && s.month - st.dissolvedM <= REFI_LEAD_M) why.push("dissolved");
    // a retirement or a divorce is on the record too (an owner's notice to its tenants and manager; a matrimonial action's filing)
    if (st?.retiredM !== undefined && s.month - st.retiredM <= REFI_LEAD_M) why.push("retired");
    if (st?.divorce && s.month - st.divorce.m <= REFI_LEAD_M) why.push("divorce");
    if (!why.length) continue;
    const n = holdingsOf(s, parcels, h.id).length;
    if (n) out.push({ h, n, why });
  }
  return out.sort((a, b) => b.n - a.n || (a.h.id < b.h.id ? -1 : a.h.id > b.h.id ? 1 : 0));
}
