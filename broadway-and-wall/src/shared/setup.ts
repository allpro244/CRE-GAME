// Moved from src/engine/setup.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { RivalCapital, GameSetup, FieldChoice, HomeChoice } from "@/shared/engineTypes";
import type { CapitalSource } from "@/shared/engineTypes";

export const RIVAL_CAPITAL: { id: RivalCapital; label: string; mult: number; note: string }[] = [
  { id: "vlow", label: "Very low", mult: 0.35, note: "Their dry powder: very little cash beside their books. Who owns what is the same." },
  { id: "low", label: "Low", mult: 0.6, note: "Their dry powder: thin cash reserves. Who owns what is the same." },
  { id: "medium", label: "Medium", mult: 1, note: "Their dry powder: the usual cash beside their books." },
  { id: "high", label: "High", mult: 1.6, note: "Their dry powder: well-stocked reserves to buy with. Who owns what is the same." },
  { id: "vhigh", label: "Very high", mult: 2.5, note: "Their dry powder: deep reserves; they outbid you for a while. Who owns what is the same." },
];

export const DEFAULT_SETUP: GameSetup = {
  v: 1, field: "standard", inherit: 0, home: "any", sandbox: false,
};

/** Sandbox bankroll: large enough to be unconstrained, and labelled as such. */
export const SANDBOX_CASH = 1_000_000_000;

/** Custom opening capital bounds: the smallest cheque that buys a building, the largest institutional opening. */
export const CASH_MIN = 500_000;

export const CASH_MAX = 20_000_000;

/**
 * WHICH GENERATION OF CAPITAL OWNS THE TOWN.
 *
 * "prefunds" removes the two kinds of money that did not exist as a class
 * before the Resolution Trust Corporation sold the S&L books in 1989-95: the
 * opportunity fund (today's "opportunistic" and "vulture" styles) and the
 * closed-end value-add fund on an IRR clock (the "pe" style). A land fund
 * stays, though its land banker is cast as "pe": maybeLandFund opens one
 * under either field. Blackstone's first real estate fund, Starwood's and
 * Colony's opportunity funds and Lone Star were all born of those sales.
 * Before them the street was families, insurers and pensions (core), REITs
 * (listed since 1960), developers, merchant builders, owner-users, syndicated
 * partnerships and foreign capital — which is exactly what remains. Keyed on
 * the firm's kind of money (firmMind.ts sourceOf).
 */
export const FIELDS: { id: FieldChoice; label: string; note: string; drop: CapitalSource[] }[] = [
  { id: "standard", label: "Today's street", note: "The whole roster: families, institutions, builders, funds on an IRR clock and the distressed specialists.", drop: [] },
  { id: "prefunds", label: "Before the opportunity funds", note: "The street before the RTC sales of 1989-95 created the opportunity fund: no PE, no opportunistic or vulture capital at the start.", drop: ["value_add_fund", "opportunity_fund"] },
];

export const HOME_OPTIONS: { id: HomeChoice; label: string; note: string }[] = [
  { id: "any", label: "Anywhere in town", note: "Wherever the family happened to buy." },
  { id: "core", label: "The core", note: "The best-located third of the built stock." },
  { id: "middle", label: "The middle ring", note: "The middle third by location." },
  { id: "edge", label: "The edge", note: "The least-located third — cheaper buildings, thinner demand." },
];

export const CLOCK_OPTIONS: { id: NonNullable<GameSetup["clock"]>; label: string; note: string }[] = [
  { id: "decisions", label: "What you own", note: "Stops only when not answering costs something you already own — a lender filing, a missed payment, a balloon, a lapsing tenant, a capital call. Broker calls, first looks, bids, books for sale and the auction wait on the docket. The standard game." },
  { id: "opportunities", label: "Opportunities too", note: "Also stops for things offered to you — a broker's call, a first look, another firm's repossessed book, a loan for sale, the county auction." },
  { id: "everything", label: "Everything", note: "Also stops for notices with nothing to decide — a tenant giving notice, a quiet letter." },
];

/** One line for a save row or a run record. */
export function describeSetup(s: GameSetup | undefined): string {
  if (!s) return "";
  const bits: string[] = [];
  if (s.field !== "standard") bits.push(FIELDS.find((f) => f.id === s.field)?.label.toLowerCase() ?? s.field);
  if (s.inherit) bits.push(`${s.inherit} family buildings`);
  if (s.rivalCapital) bits.push(`competitors' money ${RIVAL_CAPITAL.find((c) => c.id === s.rivalCapital)?.label.toLowerCase()}`);
  if (s.sandbox) bits.push("SANDBOX");
  if (s.ironman) bits.push("ironman");
  return bits.join(" · ");
}

/** An ironman campaign (one save, no past), unless it is a sandbox (moved from engine/setup.ts: no game state read). */
export const isIronman = (g: { setup?: Partial<GameSetup> | null } | null | undefined): boolean => !!g?.setup?.ironman && !g.setup.sandbox;
