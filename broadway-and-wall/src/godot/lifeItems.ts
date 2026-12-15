// PROTOTYPE: the city's life as Godot draws it (godot/life.gd): the names over
// the shopfronts and the buildings on the market. Read from the game's own
// leases (the player's rent rolls and the street rolls) and its listings.
import type { GameState, Tenant } from "@/engine/types";

/** A building's signs: its tenants' names, shops first (those go over the shopfronts). */
export interface SignItem { bbl: string; names: string[]; shops: number }

const MAX_NAMES = 4;

function signOf(bbl: string, roll: Tenant[] | undefined): SignItem | null {
  if (!roll?.length) return null;
  const live = roll.filter((t) => t.name && !t.defaulted);
  // biggest first: the anchor's name goes over the door
  const shops = live.filter((t) => t.use === "retail" || (t.use === undefined && (t.sector === "food" || t.sector === "apparel"))).sort((a, b) => b.sf - a.sf);
  const rest = live.filter((t) => !shops.includes(t)).sort((a, b) => b.sf - a.sf);
  const names = [...new Set([...shops, ...rest].map((t) => t.name))].slice(0, MAX_NAMES);
  if (!names.length) return null;
  return { bbl, names, shops: Math.min(names.length, new Set(shops.map((t) => t.name)).size) };
}

export function signItems(game: GameState): SignItem[] {
  const out: SignItem[] = [];
  const seen = new Set<string>();
  for (const [bbl, h] of Object.entries(game.holdings ?? {})) {
    const s = signOf(bbl, h.tenants);
    if (s) { out.push(s); seen.add(bbl); }
  }
  for (const [bbl, r] of Object.entries(game.econ?.streetRolls ?? {})) {
    if (seen.has(bbl)) continue;
    const s = signOf(bbl, r.t);
    if (s) out.push(s);
  }
  return out;
}

/** Every building on the market today: the tape's listings and the player's own. */
export function saleItems(game: GameState): string[] {
  const out = new Set<string>();
  for (const l of game.listings ?? []) out.add(l.bbl);
  for (const [bbl, h] of Object.entries(game.holdings ?? {})) if (h.sale && !h.sale.unsolicited) out.add(bbl);
  return [...out].sort();
}

/** How busy the streets are: the people at work (the economy's own jobs and
 *  unemployment) and the phase of the cycle. Godot scales traffic and footfall
 *  by `busy`: the share of the labour force at work against the long-run US
 *  norm (BLS 1948-2024 average unemployment, 5.7%), so a recession with 12%
 *  out of work has about 7% fewer people going to work than a normal year. */
export interface MarketItem { phase: string; unemployment: number; jobs: number; population: number; busy: number }

export function marketItem(game: GameState): MarketItem {
  const e = game.econ;
  const u = e?.unemployment ?? 0.057;
  const busy = (1 - u) / (1 - 0.057);
  return { phase: e?.phase ?? "expansion", unemployment: u, jobs: e?.jobs ?? 0, population: e?.population ?? 0, busy };
}

let signKey = "";
let marketKey = "";
let saleKey = "";
/** The bridge's hook: send the signs and the market when they change (cheap keys; only on a new game state). */
export function lifeSync(game: GameState | null | undefined, prev: GameState | null | undefined, send: (m: object) => void) {
  if (!game || game === prev) return;
  const items = signItems(game);
  const sk = JSON.stringify(items);
  if (sk !== signKey) { signKey = sk; send({ t: "signs", items }); }
  const sale = saleItems(game);
  const k = sale.join(",");
  if (k !== saleKey) { saleKey = k; send({ t: "sale", bbls: sale }); }
  const mk = marketItem(game);
  const mkk = `${mk.phase}|${mk.unemployment.toFixed(3)}`;
  if (mkk !== marketKey) { marketKey = mkk; send({ t: "market", ...mk }); }
}
