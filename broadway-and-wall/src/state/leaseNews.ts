/**
 * WHO SIGNED AND WHO LEFT between two states of one game, for the cards in the corner (LeaseToasts.tsx). Read off the
 * states, so a lease you signed yourself, one your team signed and one a tenant took after thinking over your counter are
 * all told the same way, and a tenant that leaves is told at all.
 */
import type { GameState, LOI, PropertyEvent, Tenant } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { heldOccupancy, resolveRec, useRentableSf } from "@/iface/gen/value";
import { monthLabel } from "@/shared/types";
import { placeName } from "@/ui/placeName";
import { usdShort } from "@/ui/format";

export interface LeaseRow {
  key: string;
  /** The month it was told in. */
  m: number;
  bbl: string;
  /** Who: a tenant, or "1 of 4 apartments". */
  name: string;
  place: string;
  /** The kind of space, for the mark before the name (ui/kit/Mark.tsx). Apartments have none. */
  use?: string;
  /** What a card headed by this row alone is called. */
  head: string;
  /** Leases this row stands for: an apartment is one each. */
  n: number;
  rentYr: number;
  /** The terms, in the order the card lists them, and the same in one line for a card with several rows. */
  facts: [string, string][];
  line: string;
  why?: string;
}
export interface LeaseNews { signed: LeaseRow[]; left: LeaseRow[] }

const sfOf = (n: number) => `${Math.round(n).toLocaleString("en-US")} sf`;
const psf = (n: number) => `$${n.toFixed(2)}/sf`;
const term = (mo: number) => (mo % 12 === 0 ? `${mo / 12} yr` : `${mo} mo`);

/** The lease a letter turned into, or changed. One firm can have two suites in a building, so a name alone does not find it. */
function leaseOf(a: GameState, b: GameState, l: LOI): Tenant | undefined {
  const named = (s: GameState) => (s.holdings[l.bbl]?.tenants ?? []).filter((t) => t.name === l.name);
  const old = named(a), now = named(b), sat = l.tenantIdx === undefined ? undefined : a.holdings[l.bbl]?.tenants[l.tenantIdx];
  if (l.kind === "new") return now.find((t) => !old.some((o) => o.startM === t.startM));
  const was = sat?.name === l.name ? sat : old[0];
  return was && now.find((t) => t.startM === was.startM && (l.kind === "renewal" ? t.endM > was.endM : t.sf > was.sf));
}

/** Did this letter become a lease (or a commitment, in a building still going up) between the two states? */
export function letterSigned(a: GameState, b: GameState, l: LOI): boolean {
  if (b.lois.some((x) => x.id === l.id)) return false;
  if (l.kind === "prelease") {
    const has = (s: GameState) => (s.developments?.[l.bbl]?.signed ?? []).filter((x) => x.name === l.name).length;
    return has(b) > has(a);
  }
  return !!leaseOf(a, b, l);
}

type Terms = { kind: LOI["kind"]; name: string; bbl: string; use?: string; sf: number; rentPsf: number; termM: number; freeM: number; tiPsf?: number; opensM?: number };

/** The terms a letter was signed on: the lease itself where it has them, and what was agreed over a counter for the rest. */
function termsOf(a: GameState, b: GameState, l: LOI): Terms {
  const took = [...(b.leaseReplies ?? [])].reverse().find((r) => r.bbl === l.bbl && r.name === l.name && r.outcome === "took");
  const t = leaseOf(a, b, l);
  const out: Terms = { kind: l.kind, name: l.name, bbl: l.bbl, use: l.use, sf: l.sf, rentPsf: took?.askedRentPsf ?? l.rentPsf, termM: l.termM, freeM: took?.askedFreeM ?? l.freeM, tiPsf: took?.askedTiPsf ?? l.tiPsf };
  if (l.kind === "prelease") return { ...out, opensM: l.deliverM };
  if (!t || l.kind === "expansion") return out;
  // (a renewal starts when the lease it follows ends: until then its terms stand beside the old ones)
  const r = l.kind === "renewal" ? t.renewal : undefined;
  const from = r?.fromM ?? t.rentM ?? t.startM, freeM = r?.freeM ?? out.freeM;
  return { ...out, sf: r?.sf ?? t.sf, rentPsf: r?.rentPsf ?? t.rentPsf, freeM, termM: t.endM - from - freeM };
}

const HEAD: Record<LOI["kind"], string> = { new: "Lease signed", renewal: "Renewed", expansion: "Expanded", prelease: "Pre-lease signed" };

function signedRow(x: Terms, place: string, month: number): LeaseRow {
  const free = x.freeM > 0 ? `${x.freeM} mo` : "None", ti = x.tiPsf === undefined ? null : x.tiPsf > 0 ? psf(x.tiPsf).replace(/\.\d+/, "") : "None";
  return {
    key: `in:${x.bbl}:${x.name}:${x.kind}:${x.sf}`, m: month, bbl: x.bbl, name: x.name, place, head: HEAD[x.kind], n: 1, rentYr: x.rentPsf * x.sf,
    facts: [["Size", sfOf(x.sf)], ["Rent", psf(x.rentPsf)], ["Term", term(x.termM)], ["Free rent", free], ...(ti ? [["TI", ti] as [string, string]] : []),
      ...(x.opensM ? [["Opens", monthLabel(x.opensM)] as [string, string]] : [])],
    line: `${sfOf(x.sf)}, ${psf(x.rentPsf)}, ${term(x.termM)}${x.freeM > 0 ? `, ${free} free` : ""}${ti && ti !== "None" ? `, TI ${ti}` : ""}`,
  };
}

/** Why a tenant left, off the building's record: the engine's words without what the card already says. */
export function whyLeft(outcome: string | undefined): string | undefined {
  if (!outcome) return undefined;
  const dark = /^went dark \(.*?\) with (\d+) months? left · deposit kept (.+)$/.exec(outcome);
  if (dark) return `Bankrupt with ${dark[1]} mo left.${dark[2] === "none" ? "" : ` You keep the ${dark[2]} deposit.`}`;
  if (outcome.startsWith("lease expired")) return "Lease ended";
  const x = outcome.replace(/^did not renew: /, "");
  return x.charAt(0).toUpperCase() + x.slice(1);
}

/** The record says you turned a renewal down where your leasing team did it for you. */
export const declinedBy = (g: GameState, bbl: string | undefined, words: string): string =>
  (bbl && (g.autoLeaseLog ?? []).some((x) => x.bbl === bbl && x.v === "passed")
    ? words.replace("you declined the renewal", "your leasing team declined its renewal offer") : words);

const sameEvent = (a: PropertyEvent) => (b: PropertyEvent) => a.m === b.m && a.kind === b.kind && a.party === b.party && a.sf === b.sf;
/** Apartments change hands all the time: a move is told where it is this much of the building's apartments... */
const FLATS_OF_BUILDING = 0.05;
/** ...and this much of all the rent you collect. One of four is the whole month to a first building, and nothing to a firm with forty. */
const FLATS_OF_RENT = 0.02;

/** A year of all the rent you collect, shops and offices and apartments (engine: leasingmonth.rs `rent_collected`). */
function rentCollected(g: GameState, parcels: ParcelTable): number {
  let sum = 0;
  for (const [bbl, h] of Object.entries(g.holdings)) {
    for (const t of h.tenants) sum += t.rentPsf * t.sf;
    const rec = h.occ && h.resRentPsf ? resolveRec(parcels, g, bbl) : null;
    if (rec) sum += h.occ! * h.resRentPsf! * useRentableSf(rec, "multifamily");
  }
  return sum;
}

/** Reads the engine: ask through `settleReads`. `cards`: a tenant bankruptcy comes up as a card (not muted, nor alerts off). */
export function leaseNews(a: GameState, b: GameState, parcels: ParcelTable, cards = true): LeaseNews {
  const signed: LeaseRow[] = [], left: LeaseRow[] = [], ran = b.month > a.month;
  const place = (bbl: string) => placeName(resolveRec(parcels, b, bbl)?.address ?? parcels[bbl]?.address, bbl);
  const told = new Set<string>();
  const use = (bbl: string, own?: string) => own ?? resolveRec(parcels, b, bbl)?.class;
  let rents: number | undefined;
  const add = (x: Terms) => { told.add(`${x.bbl}:${x.name}:${x.kind}`); signed.push({ ...signedRow(x, place(x.bbl), b.month), use: use(x.bbl, x.use) }); };

  // what your leasing team signed says its own terms
  if (ran) for (const n of b.news ?? []) {
    if (n.q <= a.month) break;
    if (n.lease && n.bbl) add({ ...n.lease, kind: (n.lease.kind ?? "new") as LOI["kind"], bbl: n.bbl });
  }
  for (const l of a.lois) if (!told.has(`${l.bbl}:${l.name}:${l.kind}`) && letterSigned(a, b, l)) add(termsOf(a, b, l));

  const shareNow = (bbl: string): string | null => {
    const rec = resolveRec(parcels, b, bbl), h = b.holdings[bbl];
    return rec && h ? `${Math.round(heldOccupancy(rec, b.econ, h) * 100)}% leased` : null;
  };
  if (ran) for (const [bbl, h] of Object.entries(b.holdings)) {
    const was = a.holdings[bbl];
    if (!was) continue;

    const log = b.propertyLog?.[bbl] ?? [], old = a.propertyLog?.[bbl] ?? [];
    for (const e of log) {
      if (e.kind !== "tenant-out" || old.some(sameEvent(e))) continue;
      const name = e.party ?? "A tenant";
      // (one large enough to stop the clock has its own card)
      if (cards && (b.alerts ?? []).some((x) => x.q > a.month && x.bbl === bbl && x.title.startsWith(name))) continue;
      const sf = e.sf ?? 0, rentYr = sf * (e.amount ?? 0), now = shareNow(bbl), why = whyLeft(e.outcome && declinedBy(b, bbl, e.outcome));
      left.push({
        key: `out:${bbl}:${name}:${e.m}`, m: b.month, bbl, name, place: place(bbl), use: use(bbl, e.use), head: "Tenant left", n: 1, rentYr,
        facts: [["Size", sfOf(sf)], ...(e.amount ? [["Rent", psf(e.amount)] as [string, string]] : []), ...(now ? [["Building", now] as [string, string]] : [])],
        line: `${sfOf(sf)}${now ? `, building now ${now}` : ""}`, why,
      });
    }

    // APARTMENTS WRITE NO LETTERS and leave no record: the count of them leased, against the last look
    if (h.occ === undefined || was.occ === undefined || h.occ === was.occ || h.boughtM > a.month) continue;
    if (b.developments?.[bbl] || a.developments?.[bbl] || (h.renovatingUntilM !== undefined && a.month < h.renovatingUntilM)) continue;
    const rec = resolveRec(parcels, b, bbl), units = rec?.unitsRes ?? 0;
    if (!rec || !(units > 0)) continue;
    const n = Math.round(h.occ * units) - Math.round(was.occ * units), many = Math.abs(n);
    if (many < Math.max(1, units * FLATS_OF_BUILDING)) continue;
    const rentYr = (many / units) * useRentableSf(rec, "multifamily") * (h.resRentPsf ?? was.resRentPsf ?? 0), now = `${Math.round(h.occ * units)} of ${units} leased`;
    if (rentYr < FLATS_OF_RENT * (rents ??= rentCollected(b, parcels))) continue;
    (n > 0 ? signed : left).push({
      key: `flats:${bbl}`, m: b.month, bbl, name: `${many} of ${units} apartments`, place: place(bbl), head: n > 0 ? "Lease signed" : "Tenant left", n: many, rentYr,
      facts: [["Now", now]], line: `Now ${now}`,
    });
  }
  const byRent = (x: LeaseRow, y: LeaseRow) => y.rentYr - x.rentYr;
  return { signed: signed.sort(byRent), left: left.sort(byRent) };
}

/** What a card's rows come to: "$381K/yr". */
export const rentOf = (rows: LeaseRow[]): number => rows.reduce((n, r) => n + r.rentYr, 0);
export const headOf = (rows: LeaseRow[], good: boolean): string => {
  const n = rows.reduce((k, r) => k + r.n, 0);
  return rows.length === 1 && n === 1 ? rows[0].head : `${n} ${good ? "leases signed" : "tenants left"}`;
};
export const rentWords = (rows: LeaseRow[], good: boolean): string => `${usdShort(good ? rentOf(rows) : -rentOf(rows))}/yr`;
