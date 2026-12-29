// WHICH LEDGER EVENT STANDS BEHIND A NUMBER ON A SCREEN (ONE_ECONOMY_PLAN §6e).
// The engine marks the latest move of every market-wide number (whyReads.ts,
// market.ts `market.rent`, propmarket.ts `market.cap`, citygov.ts); these read
// the marks, and write the one line a screen puts on top of the chain: how
// its own number is made from the market's. Pure reads.
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import { whyAt, whyGet, whyLatest } from "@/iface/gen/why";
import { lenderByName } from "@/iface/gen/lenders";
import { usd } from "@/ui/format";

const pc = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
const WORD: Record<BuiltClass, string> = { office: "office", retail: "retail", multifamily: "apartment", industrial: "industrial" };

/** A class's cap rate: the read off its trades. */
export const capWhy = (g: GameState, k: BuiltClass) => g.econ.capRead?.[k]?.why ?? whyAt(g, `cap:${k}`);
/** A class's market rent: the leases signed (apartments: the flats' own rent). */
export const rentWhy = (g: GameState, k: BuiltClass) => whyAt(g, `rent:${k}`);
/** A class's availability. */
export const vacWhy = (g: GameState, k: BuiltClass) => whyAt(g, `vac:${k}`);
export const landWhy = (g: GameState) => whyAt(g, "land");
export const costWhy = (g: GameState) => whyAt(g, "cost");
export const wageWhy = (g: GameState) => whyAt(g, "wage");
export const taxWhy = (g: GameState) => whyAt(g, "tax");
export const rateWhy = (g: GameState) => whyAt(g, "rate");
/** The town's own month: its firms' jobs and what its households spend (why_econ.rs why_town), within a year. */
export const townWhy = (g: GameState) => whyLatest(g, "town", 12);
/** An industry's latest month in the ledger (economy.ts `whyIndustry`), within a year. */
export const industryWhy = (g: GameState, id: string) => whyLatest(g, `industry:${id}`, 12);

/** "Appraisal $4.10M, NOI $270K, cap rate 6.59%. Market cap rate, office: 6.50%" */
export function valueLead(g: GameState, k: BuiltClass, value: number, noi: number): string {
  const cap = g.econ.capRate[k];
  return `Appraisal ${usd(value)}, NOI ${usd(noi)}${value > 0 ? `, cap rate ${pc(noi / value)}` : ""}. Market cap rate, ${WORD[k]}: ${cap.toFixed(2)}%`;
}

/** "Market rent $48/sf = office effective rent $42.10 x 1.14 for location, floorplate and quality" (value.ts marketLegRent) */
export function rentLead(g: GameState, k: BuiltClass, here: number): string {
  const idx = g.econ.effRentIdx?.[k] ?? g.econ.rentIdx[k];
  return `Market rent $${here.toFixed(0)}/sf = ${WORD[k]} effective rent $${idx.toFixed(2)}${idx > 0 ? ` x ${(here / idx).toFixed(2)}` : ""} for location, floorplate and quality`;
}

/** A desk's loan price: its own last repricing (lenders.ts `bank.widen`/`bank.sharpen`), else the base rate's move. */
export function loanWhy(g: GameState, lender: string): number | undefined {
  const l = lenderByName(g, lender);
  return (l?.pitchWhy && whyGet(g, l.pitchWhy) ? l.pitchWhy : undefined) ?? rateWhy(g);
}
/** "Rate 6.80% = base rate 4.58% + 2.22 pts First Harbor spread" */
export function loanLead(g: GameState, lender: string, ratePct: number): string {
  const base = g.econ.indexRate, d = ratePct - base;
  return `Rate ${ratePct.toFixed(2)}% = base rate ${base.toFixed(2)}% ${d >= 0 ? "+" : "−"} ${Math.abs(d).toFixed(2)} pts ${lender} spread`;
}
