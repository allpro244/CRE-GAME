// THE REGISTER'S IDS IN A SAVE FROM BEFORE THE TIERS HAD THEIR OWN LETTERS.
//
// A register holder's id was its tier's first letter and its place in the
// tier, so major holder i and middle holder i were both m{i} (owners.ts
// holderIdOf; found 2026-12-13 by the Rust port's replay on seed 12007, where
// m0 was a local family in the major tier and another in the middle tier).
// The major tier is M{i} now. A save written before keeps everything the two
// holders did under one key: one working account, one family's events, one
// relationship with the player. This splits each such key back into the two
// holders, once, where the town's parcel table is at hand (advanceMonth and
// the store's load: the register is a function of the deeds, and a save does
// not carry them).
//
// HOW A RECORD UNDER m{i} IS GIVEN TO ONE OF THEM, in this order:
//
//  1. ITS DEED. A record about a deed (a street loan, the deed's holder at the
//     last read, a revealed premium, a repositioning, a listing, a
//     negotiation, a default in the cause ledger or a lender's loss log, a
//     pending exit's deeds, an institution's allocation book, the deeds a
//     family's events stepped up) goes to the holder the deed's own draw
//     names (owners.ts drawnHolder: the tier by size and the pick inside it,
//     whoever holds the deed today), when that is one of the two. A record
//     with several deeds goes with most of them, a tie to the major holder.
//  2. ITS KIND. A family's events (holderLife, holderExit) happen only to a
//     holder with people: not an institution or a lender (holderEvents.ts
//     deathsAt). An allocation review (holderAlloc) is only an institution's.
//     When exactly one of the two is of the kind, it is that one.
//  3. ITS BOOK. Otherwise the record goes to the holder with the larger book
//     today (the deeds holderOf gives it, at their last annual appraisal,
//     s.streetDeedValue), which is the one the street, the player and the
//     deaths were most likely dealing with; a tie to the major holder.
//
// THE MONEY IS SPLIT, NOT GIVEN. The quarterly read (streetLoans.ts
// readHolders) grouped both books under the one id, so holderCash is the two
// holders' accounts summed and holderCfads their two books' flows summed. Each
// is split by the two books' shares (rule 3's values), the account to the
// dollar (the sum is unchanged), and the next quarterly read writes each
// holder's flow afresh. What the record cannot say is lost honestly rather
// than invented: the holder a merged family record is not given to starts
// from its own drawn lives again (its past events were the other's record's),
// and the concessions and relationship filed under the merged key stay with
// one holder.
//
// A firm founded by an estate's heirs keeps its id (`h:m{i}:<month>`): it is
// a firm's id, and the firms' records are keyed on it.
import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { register, holderOf, drawnHolder, HOLDER_IDS_V, type Holder } from "./owners";
import { resolveRec } from "./value";

/** Mutates `s`. Idempotent: a state already on the current scheme (every new game) is left as it is. */
export function migrateHolderIds(s: GameState, parcels: ParcelTable): void {
  if (s.holderIds === HOLDER_IDS_V) return;
  s.holderIds = HOLDER_IDS_V;
  const reg = register(s, parcels);
  const byId = new Map<string, Holder>(reg.map((h) => [h.id, h]));
  // m{i} → the two holders it may have meant (only i in the major tier)
  const pair = new Map<string, { M: Holder; m: Holder | null }>();
  for (const h of reg) {
    if (h.tier !== "major") continue;
    const old = `m${h.id.slice(1)}`;
    pair.set(old, { M: h, m: byId.get(old) ?? null });
  }
  if (!pair.size) return;
  // rule 3: each holder's book today
  const book = new Map<string, number>();
  for (const bbl of Object.keys(parcels)) {
    const h = holderOf(s, parcels, bbl);
    if (h && (h.tier === "major" || h.tier === "middle")) book.set(h.id, (book.get(h.id) ?? 0) + (s.streetDeedValue?.[bbl] ?? 1));
  }
  const bookOf = (h: Holder | null) => (h ? book.get(h.id) ?? 0 : 0);
  const byBook = (p: { M: Holder; m: Holder | null }) => (!p.m || bookOf(p.M) >= bookOf(p.m) ? p.M.id : p.m.id);
  // rule 1: the holder a deed's draw names, when it is one of the pair
  const drawn = new Map<string, string | null>();
  const drawnOf = (bbl: string): string | null => {
    if (!drawn.has(bbl)) {
      const rec = resolveRec(parcels, s, bbl);
      drawn.set(bbl, rec ? drawnHolder(s, parcels, rec, bbl)?.id ?? null : null);
    }
    return drawn.get(bbl)!;
  };
  /** The id an old id means, read off its deeds, else `fall`. Unambiguous ids pass through. */
  const resolve = (old: string, bbls: Iterable<string>, fall?: (p: { M: Holder; m: Holder | null }) => string): string => {
    const p = pair.get(old);
    if (!p) return old;
    if (!p.m) return p.M.id;
    let nM = 0, nm = 0;
    for (const b of bbls) { const d = drawnOf(b); if (d === p.M.id) nM++; else if (d === p.m.id) nm++; }
    if (nM || nm) return nM >= nm ? p.M.id : p.m.id;
    return (fall ?? byBook)(p);
  };
  // rule 2
  const peopled = (h: Holder) => h.kind !== "institution" && h.kind !== "lender";
  const byKind = (ok: (h: Holder) => boolean) => (p: { M: Holder; m: Holder | null }) =>
    p.m && ok(p.M) !== ok(p.m) ? (ok(p.M) ? p.M.id : p.m.id) : byBook(p);
  const one = (b: string | undefined) => (b ? [b] : []);
  const hPrefixed = (v: string | undefined, bbl: string | undefined) =>
    v?.startsWith("h:") ? `h:${resolve(v.slice(2), one(bbl))}` : v;

  // ---- records about a deed (rule 1)
  for (const [bbl, id] of Object.entries(s.streetDeedHolder ?? {})) s.streetDeedHolder![bbl] = resolve(id, [bbl]);
  for (const [bbl, x] of Object.entries(s.streetLoans ?? {})) x.holderId = resolve(x.holderId, [x.bbl ?? bbl]);
  for (const [bbl, x] of Object.entries(s.holderPrem ?? {})) x.holderId = resolve(x.holderId, [bbl]);
  for (const [bbl, x] of Object.entries(s.deedWorks ?? {})) x.holderId = resolve(x.holderId, [bbl]);
  for (const l of s.listings ?? []) if (l.holder) l.holder = resolve(l.holder, [l.bbl]);
  for (const n of Object.values(s.negs ?? {})) if (n.seller.k === "holder") n.seller.id = resolve(n.seller.id, [n.bbl]);
  for (const e of s.why?.ev ?? []) if (e.aid) e.aid = hPrefixed(e.aid, e.bbl);
  for (const l of s.lenders ?? []) for (const x of l.lossLog ?? []) x.id = hPrefixed(x.id, x.bbl) ?? x.id;
  for (const p of s.holderPend ?? []) p.id = resolve(p.id, p.bbls);

  // ---- records about a holder (rules 1-3); the old key's entry, decided once
  const life = s.holderLife ?? {};
  const lifeTo = new Map<string, string>();
  for (const old of Object.keys(life)) {
    if (!pair.has(old)) continue;
    const bbls: string[] = [];
    const walk = (o: unknown) => {
      if (typeof o === "string") { if (parcels[o]) bbls.push(o); return; }
      if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) { if (parcels[k]) bbls.push(k); walk(v); }
    };
    walk(life[old]);
    lifeTo.set(old, resolve(old, bbls, byKind(peopled)));
  }
  const rekey = <T>(rec: Record<string, T> | undefined, to: (old: string, v: T) => string, pre = "") => {
    if (!rec) return;
    const moved: [string, T][] = [];
    for (const k of Object.keys(rec)) {
      if (!k.startsWith(pre) || !pair.has(k.slice(pre.length))) continue;
      const nk = pre + to(k.slice(pre.length), rec[k]);
      if (nk !== k) { moved.push([nk, rec[k]]); delete rec[k]; }
    }
    for (const [k, v] of moved) rec[k] = v;
  };
  rekey(s.holderLife, (old) => lifeTo.get(old)!);
  // an exit is a family's event: with the family's record where there is one
  rekey(s.holderExit, (old) => lifeTo.get(old) ?? resolve(old, [], byKind(peopled)));
  rekey(s.holderAlloc, (old, v) => resolve(old, Object.keys(v.book ?? {}), byKind((h) => h.kind === "institution")));
  rekey(s.holderRel, (old) => resolve(old, []));
  rekey(s.buyerRecord, (old) => resolve(old, []), "holder:");

  // ---- the money (split by the two books)
  const share = (p: { M: Holder; m: Holder | null }) => {
    const a = bookOf(p.M), b = bookOf(p.m);
    return a + b > 0 ? a / (a + b) : 1;
  };
  for (const [old, p] of pair) {
    if (!p.m) {
      for (const rec of [s.holderCash, s.holderCfads] as (Record<string, unknown> | undefined)[]) {
        if (rec && rec[old] !== undefined) { rec[p.M.id] = rec[old]; delete rec[old]; }
      }
      continue;
    }
    const w = share(p);
    const cash = s.holderCash?.[old];
    if (cash !== undefined && s.holderCash) {
      const toM = Math.round(cash * w);
      if (w > 0) s.holderCash[p.M.id] = toM;
      if (w < 1) s.holderCash[p.m.id] = cash - toM; else delete s.holderCash[old];
    }
    const cf = s.holderCfads?.[old];
    if (cf !== undefined && s.holderCfads) {
      if (w > 0) s.holderCfads[p.M.id] = { cfads: cf.cfads * w, cap: cf.cap * w };
      if (w < 1) s.holderCfads[p.m.id] = { cfads: cf.cfads * (1 - w), cap: cf.cap * (1 - w) }; else delete s.holderCfads[old];
    }
  }
}
