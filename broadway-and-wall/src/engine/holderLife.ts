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
 * READ ONLY in 8.03: nothing in the month reads any of this. The exit dice
 * (owners.ts EXIT_HAZARD) still run the register. A principal's death first
 * changes play in 8.06, and only after the owner's answer to the step-8 gate
 * (ECONOMY.md "NO AGE, NO MORTALITY"; on a no, the hazard is 0).
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { START_YEAR } from "./types";
import { founding, capitalRow, holderPremiumPp, SMA_NAME, type CapitalSource, type PlanKind } from "./firmMind";
import { deathAgeAfter, deathAgeBetween, lifeU, type Sex } from "./life";
import { ASFR } from "./households";
import { taxStatusOf, revealedPremium, ESTATE_DUE_M, type TaxStatus } from "./holderFloor";
import { INCOME_PLANS, holderPlanValues, type PlanValue } from "./plans";
import type { Holder } from "./owners";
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
/** Letters testamentary issue about three months after a death [S~: NY Surrogate's Court practice]. */
const LETTERS_M = 3;
/** Distribution waits seven months after letters for creditors [S: SCPA 1802]. */
const CREDITORS_M = 7;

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

/** What a later PR writes when an event changes a holder (8.08 on): the generation and the events applied. */
export interface HolderLifeState { gen: number; applied?: string[] }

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
  const key = `${s.seed}|${anchorM}|${h.id}|${gen}`;
  const got = LIVES.get(key);
  if (got) return got;
  const c: Ctx = { s, id: h.id, gen, anchorM };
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
 * WHAT KIND OF MONEY A HOLDER IS (design §2.1). An insurer's or a pension
 * board's direct holding is a separate account; an investment trust is a
 * non-traded REIT; an endowment's is core money. An old family with a major
 * book is a family office; a smaller family, a partnership and settled heirs
 * are owner-operators. A trust's trustee and an executor run family money.
 * A builder that keeps what it built is a developer that holds.
 */
export function holderCapitalOf(h: Pick<Holder, "kind" | "name" | "tier">, form: HolderForm): CapitalSource {
  switch (h.kind) {
    case "institution": return /Investment Trust/.test(h.name) ? "reit_nontraded" : SMA_NAME.test(h.name) ? "pension_sma" : "core_open_end";
    case "lender": return "core_open_end";
    case "developer": return "developer_owner";
    case "partnership": return "private_operator";
    case "estate": return form === "settled" ? "private_operator" : "family_office";
    default: return h.tier === "major" || /Family Holdings$/.test(h.name) ? "family_office" : "private_operator";
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** The holder's mind: its row, its own place in the row (founded, [taste]), its plans and its tax status. */
export function holderMind(s: GameState, h: Holder): HolderMind {
  const capital = holderCapitalOf(h, livesOf(s, h).form);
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

// ------------------------------------------------------------- the situation

export interface Situation {
  /** An estate in administration: its statutory dates. */
  estate?: HolderLives["estate"] & { inAdministration: boolean };
  /** Balloons falling due within REFI_LEAD_M. */
  maturities: { bbl: string; maturityM: number; balance: number }[];
}
/** A holder's dated needs this month (the reserve, 8.07, and the review events, 8.13, read them). */
export function situationOf(s: GameState, h: Holder): Situation {
  const L = livesOf(s, h);
  const out: Situation = { maturities: [] };
  if (L.estate && L.form === "estate" && s.month < L.estate.distM) out.estate = { ...L.estate, inAdministration: true };
  for (const k in s.streetLoans ?? {}) {
    const x = s.streetLoans![k];
    if (x.holderId === h.id && x.maturityM - s.month <= REFI_LEAD_M) out.maturities.push({ bbl: x.bbl, maturityM: x.maturityM, balance: x.balance });
  }
  return out;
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
