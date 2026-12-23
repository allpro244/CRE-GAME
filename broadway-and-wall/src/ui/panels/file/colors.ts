/**
 * THE LENSES. One building, four ways to colour it. The building and the
 * lease calendar share these, so a lease is the same colour in both.
 *
 * Use: the map's own class colours (data/types CLASS_COLOR), so an office floor
 * here is the colour an office is on the map.
 * Expiry and credit: ordered steps of one scale. Rent against market: two
 * poles around a neutral middle (under the market is income still to come,
 * over it is income at risk when the lease ends).
 */
import { CLASS_COLOR } from "@/data/types";
import { CREDIT_LABEL } from "@/shared/types";
import type { Lens, TenantRead } from "./read";

export const LENSES: { key: Lens; label: string; hint: string }[] = [
  { key: "use", label: "Space", hint: "What is let and what is empty, by use" },
  { key: "expiry", label: "Expiry", hint: "How long each lease has left" },
  { key: "rent", label: "Rent vs market", hint: "Contract rent against today's market for the same space" },
  { key: "credit", label: "Credit", hint: "Each tenant's credit grade" },
];

const EXPIRY: { max: number; color: string; label: string }[] = [
  { max: 12, color: "#b23a2a", label: "under 1 yr" },
  { max: 24, color: "#d0762c", label: "1 to 2 yr" },
  { max: 48, color: "#d9b24c", label: "2 to 4 yr" },
  { max: 84, color: "#7fb0a0", label: "4 to 7 yr" },
  { max: Infinity, color: "#2f7a72", label: "7+ yr" },
];
const RENT: { max: number; color: string; label: string }[] = [
  { max: -0.10, color: "#2b6c99", label: "10%+ under" },
  { max: -0.03, color: "#8bb6d0", label: "3 to 10% under" },
  { max: 0.03, color: "#c8c3b6", label: "at market" },
  { max: 0.10, color: "#e2a56c", label: "3 to 10% over" },
  { max: Infinity, color: "#c2562a", label: "10%+ over" },
];
// C, B, A (types.ts Credit): one hue, deeper as the covenant strengthens
const CREDIT = ["#cfe0dc", "#7fb0a6", "#2f7a72"];

export const FLAT_LET = CLASS_COLOR.multifamily;

/** The fill for a lease under a lens. */
export function tenantFill(lens: Lens, x: TenantRead): string {
  if (lens === "expiry") return (EXPIRY.find((e) => x.monthsLeft <= e.max) ?? EXPIRY[EXPIRY.length - 1]).color;
  if (lens === "rent") return (RENT.find((e) => x.vs <= e.max) ?? RENT[RENT.length - 1]).color;
  if (lens === "credit") return CREDIT[x.t.credit] ?? CREDIT[1];
  return CLASS_COLOR[x.use as "office"] ?? CLASS_COLOR.office;
}

/** Dark ink on the light fills, light on the deep ones. */
export function inkOn(fill: string): string {
  const n = parseInt(fill.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#2b251a" : "#ffffff";
}

export function legendFor(lens: Lens, uses: string[]): { color: string; label: string }[] {
  if (lens === "expiry") return EXPIRY.map(({ color, label }) => ({ color, label }));
  if (lens === "rent") return RENT.map(({ color, label }) => ({ color, label }));
  if (lens === "credit") return CREDIT.map((color, i) => ({ color, label: `${CREDIT_LABEL[i]} credit` })).reverse();
  return uses.map((u) => ({ color: CLASS_COLOR[u as "office"] ?? CLASS_COLOR.office, label: u === "multifamily" ? "apartments" : u }));
}
