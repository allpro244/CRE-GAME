// RE-PAPERING OLD MINDS (competitor rebuild step 10.03; step 10 design §3).
//
// A firm's mind is what it is: its kind of money (firmMind.ts CAPITAL). Minds
// founded before step 10 (`v: 1`), and firms saved with no mind at all, were
// read off the old cast — a profile or a style — and step 10 deletes those
// tables. Before they go, every load checks each such firm once against the
// HARD FACTS of its own record, and re-papers it only when a fact contradicts
// the kind of money it was read as. Nothing here reads a trait sheet: a firm
// whose old sheet disagreed with its capital but broke no fact keeps its
// capital (step 10 design §9, decision 2, decided here: a 1-100 trait is not
// evidence about whose money a firm runs; a building delivered is).
//
// Pure: no RNG, no clock, idempotent (a re-papered or checked mind is stamped
// `v: 2` and never looked at again). SAVE_VERSION does not move for it: like
// migrateFirmsOnly it is a shape migration that runs on every load.
import type { GameState, Rival } from "./types";
import { capitalRow, capitalLabel, foundMind, type CapitalSource } from "./firmMind";

/**
 * WHAT THE OLD CAST READ AS — a frozen copy of firmMind.ts's PROFILE_SOURCE,
 * STYLE_SOURCE and SMA_NAME rule as they stood at step 10.03 [D: frozen from
 * firmMind.ts at the s10-a branch, 2026-12-04], keyed on the raw strings a
 * save carries, so step 10 can delete the originals and an old save still
 * reads as what it was.
 */
const LEGACY_PROFILE: Readonly<Record<string, CapitalSource>> = Object.freeze({
  trophy: "developer_owner", ego: "developer_owner", merchant: "merchant_builder", industrialEdge: "developer_owner",
  rentalBuilder: "developer_owner", placemaker: "developer_owner", assembler: "merchant_builder", bts: "developer_owner",
  converter: "opportunity_fund", core: "core_open_end", officeReit: "reit_listed", retailReit: "reit_listed",
  residentialReit: "reit_listed", industrialReit: "reit_listed", dynasty: "family_office", foreignTrophy: "cross_border",
  ownerUser: "owner_user", highStreet: "core_open_end", netLease: "core_open_end", neighbourhood: "family_office",
  expander: "owner_user", vulture: "opportunity_fund", loanToOwn: "opportunity_fund", flipper: "value_add_fund",
  valueAdd: "value_add_fund", contrarian: "core_open_end", landBanker: "land_fund", raider: "opportunity_fund",
  slumlord: "private_operator", preservationist: "family_office", spinout: "value_add_fund",
} as Record<string, CapitalSource>);
const LEGACY_STYLE: Readonly<Record<LegacyStyle | string, CapitalSource>> = Object.freeze({
  core: "core_open_end", opportunistic: "opportunity_fund", developer: "developer_owner", family: "family_office",
  merchant: "merchant_builder", pe: "value_add_fund", reit: "reit_listed", vulture: "opportunity_fund",
  owneruser: "owner_user", foreign: "cross_border", slumlord: "private_operator",
} as Record<string, CapitalSource>);
/**
 * THE ELEVEN STYLE WORDS a firm was cast under before step 10 — kept only as
 * the key LEGACY_STYLE reads an old save (and the opening roster's rows) by.
 * No live record carries one (step 10.26).
 */
export type LegacyStyle =
  | "core" | "opportunistic" | "developer" | "family" | "merchant" | "pe"
  | "reit" | "vulture" | "owneruser" | "foreign" | "slumlord";
/** An insurer or a pension fund by name is a separate account, not a commingled fund. */
const SMA_NAME = /\b(Mutual|Life|Assurance|Pension|Insurance|Employees)\b/;

/** The capital an old record reads as, from the raw save (its profile, then its style). */
export function legacySource(raw: { profile?: unknown; style?: unknown; name?: unknown }): CapitalSource {
  const name = typeof raw.name === "string" ? raw.name : "";
  const sma = (c: CapitalSource): CapitalSource => c === "core_open_end" && SMA_NAME.test(name) ? "pension_sma" : c;
  if (typeof raw.profile === "string" && LEGACY_PROFILE[raw.profile]) return sma(LEGACY_PROFILE[raw.profile]);
  return sma((typeof raw.style === "string" && LEGACY_STYLE[raw.style]) || "private_operator");
}

/** Every kind of money, in the CAPITAL table's own order (the last tie-break). */
const ORDER: CapitalSource[] = [
  "pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund",
  "family_office", "syndicator", "private_operator", "owner_user", "merchant_builder", "developer_owner",
  "land_fund", "cross_border",
];

/** A condition index under this reads as a worn book (rivals.ts condGrade's "worn" cut) [D]. */
const WORN_IDX = 0.52;

interface Fact { why: string; admits: (c: CapitalSource) => boolean }

/**
 * THE HARD FACTS ON A FIRM'S RECORD: each one a thing the firm has done that
 * a kind of money cannot do.
 *   · It has BUILT (a delivery stamped, a ground-up job of its own, a last
 *     build month): only a mandate that builds (row.build ≠ none).
 *   · It was RAISED ABROAD in a capital wave (blackswans.ts `wave`):
 *     cross-border money and nothing else.
 *   · Its book is mostly DIRT it has never built on (the last mark's land
 *     value over half the book [D: a majority of the book's value]): a mandate
 *     that may hold land (box.land ≠ never).
 * The LP fields (fundSize, fundM, fundEndM) are NOT facts of closed-end
 * money here: every vehicle raised on this street carries commitments and an
 * LP review (rivals.ts newFirm, the review in tickRivals), open-end or not, so
 * reading them as "closed-end" would re-paper every young core fund.
 */
function factsOf(s: Pick<GameState, "cityJobs">, r: Rival): Fact[] {
  const out: Fact[] = [];
  const built = Object.keys(r.deliveredM ?? {}).length > 0 || r.lastBuildM !== undefined
    || (s.cityJobs ?? []).some((j) => j.firmId === r.id);
  if (built) out.push({ why: "it has built", admits: (c) => capitalRow(c).build !== "none" });
  if (r.wave) out.push({ why: "its money was raised abroad", admits: (c) => c === "cross_border" });
  const aum = r.aum ?? 0, land = r.markLand ?? 0;
  if (!built && aum > 0 && land > aum / 2) out.push({ why: "its book is mostly unbuilt land", admits: (c) => capitalRow(c).land !== "never" });
  return out;
}

/** How far the firm's own leverage sits outside a row's band (0 inside it). */
const levGap = (ltv: number, c: CapitalSource) => {
  const [lo, , hi] = capitalRow(c).ltv;
  return ltv < lo ? lo - ltv : ltv > hi ? ltv - hi : 0;
};

/**
 * The nearest admissible kind of money, by a lexicographic key: the leverage
 * band's gap, then the prior's basis, then a worn book against the row's
 * worn flag, then the legacy read, then CAPITAL order. No weights: each key
 * only breaks the previous one's ties [M].
 */
function nearest(r: Rival, prior: CapitalSource, legacy: CapitalSource, admissible: CapitalSource[]): CapitalSource {
  const ltv = r.targetLtv ?? 0;
  const worn = (r.condIdx ?? 1) < WORN_IDX;
  const basis = capitalRow(prior).basis;
  const key = (c: CapitalSource): number[] => [
    Math.round(levGap(ltv, c) * 1e6),
    capitalRow(c).basis === basis ? 0 : 1,
    worn && !capitalRow(c).worn ? 1 : 0,
    c === legacy ? 0 : 1,
    ORDER.indexOf(c),
  ];
  let best = admissible[0], bk = key(best);
  for (const c of admissible.slice(1)) {
    const k = key(c);
    for (let i = 0; i < k.length; i++) { if (k[i] !== bk[i]) { if (k[i] < bk[i]) { best = c; bk = k; } break; } }
  }
  return best;
}

/**
 * RE-PAPER THE FIRMS WHOSE RECORD CONTRADICTS THEIR MONEY. Touches only a
 * firm with no mind or a v1 mind; a builder firm (builderProf) is a building
 * company, not a kind of money, and is skipped. The prior is kept whenever
 * every fact admits it, whatever its leverage (the opening core FIRMS rows
 * run 0.46-0.52 against the core fund's 0.35 ceiling and stay core: over-band
 * leverage is the deleverage review's business, not a different kind of
 * money). Returns the firms it re-papered.
 */
export function migrateFirmMinds(s: GameState): { id: string; from: CapitalSource; to: CapitalSource; why: string }[] {
  const out: { id: string; from: CapitalSource; to: CapitalSource; why: string }[] = [];
  for (const r of s.rivals ?? []) {
    if (r.builderProf) continue;
    if (r.mind && r.mind.v !== 1) continue;
    const raw = r as unknown as { profile?: unknown; style?: unknown; name?: unknown };
    const legacy = legacySource(raw);
    const prior: CapitalSource = r.mind?.capital ?? r.capital ?? legacy;
    const facts = factsOf(s, r);
    const admissible = ORDER.filter((c) => facts.every((f) => f.admits(c)));
    const broken = facts.find((f) => !f.admits(prior));
    if (!broken || admissible.length === 0) {
      // the prior stands (or nothing admits every fact: keep it, say so)
      if (broken) (r.career ??= []).push({ m: s.month, text: `kept as ${capitalLabel(prior)}: no kind of money fits every fact on its record` });
      if (r.mind) r.mind.v = 2;
      continue;
    }
    const to = nearest(r, prior, legacy, admissible);
    r.capital = to;
    const old = r.mind;
    const mind = foundMind(s, r);
    // a re-paper is a record correction, not a new firm: it keeps its founding month and its people
    if (old) { mind.foundedM = old.foundedM; mind.people = old.people; }
    r.mind = mind;
    (r.career ??= []).push({ m: s.month, text: `re-papered as ${capitalLabel(to)} (was ${capitalLabel(prior)}): ${broken.why}` });
    out.push({ id: r.id, from: prior, to, why: broken.why });
  }
  return out;
}
