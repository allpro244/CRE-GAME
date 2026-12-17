// PROTOTYPE: the city's life as Godot draws it (godot/life.gd): the names over
// the shopfronts and the buildings on the market. Read from the game's own
// leases (the player's rent rolls and the street rolls) and its listings.
import type { GameState, Tenant } from "@/shared/engineTypes";

/** A building's signs: its tenants' names, shops first (those go over the shopfronts), and
 *  `let`: the share of its shop floor under lease (let retail feet against let + empty ones,
 *  from the same rolls; absent = all let). Godot letters only the let bays, and the
 *  buildings step draws the rest as empty shops (signs.gd shop_let). */
export interface SignItem { bbl: string; names: string[]; shops: number; let?: number }

const MAX_NAMES = 4;

function signOf(bbl: string, roll: Tenant[] | undefined, emptyShopSf = 0): SignItem | null {
  const live = (roll ?? []).filter((t) => t.name && !t.defaulted);
  // biggest first: the anchor's name goes over the door
  const shops = live.filter((t) => t.use === "retail" || (t.use === undefined && (t.sector === "food" || t.sector === "apparel"))).sort((a, b) => b.sf - a.sf);
  const rest = live.filter((t) => !shops.includes(t)).sort((a, b) => b.sf - a.sf);
  const names = [...new Set([...shops, ...rest].map((t) => t.name))].slice(0, MAX_NAMES);
  if (!names.length && emptyShopSf <= 0) return null;
  const it: SignItem = { bbl, names, shops: Math.min(names.length, new Set(shops.map((t) => t.name)).size) };
  const letSf = shops.reduce((a, t) => a + t.sf, 0);
  if (emptyShopSf > 0) it.let = Math.round((letSf / (letSf + emptyShopSf)) * 100) / 100;
  return it;
}

export function signItems(game: GameState): SignItem[] {
  const out: SignItem[] = [];
  const seen = new Set<string>();
  for (const [bbl, h] of Object.entries(game.holdings ?? {})) {
    // the player's empty shop floor: on the market, or being made ready
    const empty = (h.mktSince?.retail?.sf ?? 0) + (h.makeReady ?? []).filter((m) => m.use === "retail").reduce((a, m) => a + m.sf, 0);
    const s = signOf(bbl, h.tenants, empty);
    if (s) { out.push(s); seen.add(bbl); }
  }
  for (const [bbl, r] of Object.entries(game.econ?.streetRolls ?? {})) {
    if (seen.has(bbl)) continue;
    const empty = (r.vsf?.retail ?? 0) + (r.ready ?? []).filter((m) => m.use === "retail").reduce((a, m) => a + m.sf, 0);
    const s = signOf(bbl, r.t, empty);
    if (s) out.push(s);
  }
  return out;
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

/** Empty shop floor by building, for the buildings step's empty shopfronts (world.gd
 *  set_shop_vacancy): vacant = the share of its retail feet with no tenant, from the same
 *  rolls as the signs. Unlisted = fully let. */
export function vacancyItems(game: GameState): { bbl: string; vacant: number }[] {
  const out: { bbl: string; vacant: number }[] = [];
  for (const it of signItems(game)) {
    if (it.let !== undefined && it.let < 1) out.push({ bbl: it.bbl, vacant: Math.round((1 - it.let) * 100) / 100 });
  }
  return out;
}

let signKey = "";
let vacKey = "";
let marketKey = "";
/** The bridge's hook: send the signs and the market when they change (cheap keys; only on a new game state). */
export function lifeSync(game: GameState | null | undefined, prev: GameState | null | undefined, send: (m: object) => void) {
  if (!game || game === prev) return;
  const items = signItems(game);
  const sk = JSON.stringify(items);
  if (sk !== signKey) { signKey = sk; send({ t: "signs", items }); }
  const vac = vacancyItems(game);
  const vk = JSON.stringify(vac);
  if (vk !== vacKey) { vacKey = vk; send({ t: "vacancy", items: vac }); }
  const mk = marketItem(game);
  const mkk = `${mk.phase}|${mk.unemployment.toFixed(3)}`;
  if (mkk !== marketKey) { marketKey = mkk; send({ t: "market", ...mk }); }
}
