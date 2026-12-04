// FIRMS AS COMPANIES — the ways a firm changes hands that are not a raid or
// a failure. Once a year, each on a hashed clock (no RNG stream):
//
//   A MERGER. Two mid-size firms on the same kind of money that own the same
//   things in the same places combine: the bigger takes the smaller's book,
//   paper and partners, and keeps its own mind — its mandate must admit every
//   building it takes. Mid-market shops do this when scale is the only way to
//   win the next deal — and it is one more name off the tape.
//
//   A SALE TO AN INSTITUTION. A firm that has at least doubled its equity
//   over a decade is bought, as a platform, by a pension fund or an insurer
//   when its book is worth more to the institution, less the cost of moving
//   the entity, than to its founders to keep. It keeps its book, its people
//   and its name, and runs on the institution's money from then on.
//
//   SUCCESSION. A family firm passes to the next generation every twenty-
//   five years or so, and what the heirs do is in the sheet: a patient family
//   carries on (a little bolder — the young always are); a family with a
//   grudge in it splits the book between two branches that then bid against
//   each other; a family that never loved the business sells.
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { START_YEAR, mleg, rk } from "./types";
import { hash01 } from "./hash";
import { foundMind, mindOf, poolOf, sourceOf, type CapitalSource } from "./firmMind";
import { boxAdmits, firmLimit } from "./plans";
import { takePrivateQuote } from "./takeprivate";
import { transferTaxRate } from "./citygov";
import { holderView } from "./holderFloor";
import { resolveRec } from "./value";
import { logFirm, milestone } from "./firmLog";
import { firmSeats, livingRivals, markRival, transferDeed } from "./rivals";
import { assumeBook, loanBookTouched, rowOn, syncDebt } from "./rivalDebt";

const year = (s: GameState) => START_YEAR + Math.floor(s.month / 12);

/** Everything the absorbed firm had in motion goes with the company. */
function absorb(s: GameState, from: Rival, into: Rival) {
  milestone(s, into, `Absorbed ${from.name} and its ${from.bbls.length} building${from.bbls.length === 1 ? "" : "s"}`);
  milestone(s, from, `Absorbed into ${into.name}`);
  for (const li of s.listings) if (li.sellerId === from.id) li.sellerId = into.id;
  for (const rn of s.rivalNotes ?? []) if (rn.firmId === from.id) { rn.firmId = into.id; rn.firm = into.name; }
  if (s.portfolios) s.portfolios = s.portfolios.filter((p) => !p.bbls.some((b) => from.bbls.includes(b)));
  assumeBook(s, from, into);
  for (const j of s.cityJobs ?? []) if (j.firmId === from.id && !j.orphaned) {
    mleg(s, rk(from), "debt", -(j.debt ?? 0), "assumed", rk(into));
    mleg(s, rk(into), "debt", j.debt ?? 0, "assumed", rk(from));
    j.firmId = into.id;
  }
  for (const bbl of [...from.bbls]) transferDeed(s, bbl, into, 0, false);
  into.cash += from.cash;
  mleg(s, rk(into), "cash", from.cash, "absorbed", rk(from));
  mleg(s, rk(from), "cash", -from.cash, "absorbed", rk(into));
  if (from.uncalled !== undefined) {
    into.uncalled = (into.uncalled ?? 0) + from.uncalled;
    mleg(s, rk(into), "uncalled", from.uncalled, "absorbed", rk(from));
    mleg(s, rk(from), "uncalled", -from.uncalled, "absorbed", rk(into));
  }
  into.basis = (into.basis ?? 0) + (from.basis ?? 0);
  syncDebt(s, into);
  from.bbls = []; from.debt = 0; from.cash = 0; from.uncalled = 0; from.aum = 0; from.stressMs = 0;
  from.heldSince = {};
  delete from.extendedTo; delete from.balloonSale; delete from.deliveredM;
  from.failedM = s.month;
  from.endReason = "absorbed";
  from.takenOverBy = into.id;
  from.epilogueM = -1;
}

/**
 * WHERE A BOOK IS, as shares of its deeds by class and district (land is its
 * own class). A merger's case is scale where both firms already compete, so
 * the overlap of two books is the share they have in the same cells:
 * Σ min(shareA, shareB), 0 (nothing in common) .. 1 (the same mix) — the
 * Czekanowski/Bray-Curtis similarity of two compositions [M]. Weighted by
 * deed, not value: what a merged team manages is buildings [D].
 */
function bookMix(s: GameState, parcels: ParcelTable, r: Rival): Map<string, number> {
  const m = new Map<string, number>();
  const n = r.bbls.length;
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const k = `${rec.class === "land" || !(rec.bldgArea > 0) ? "land" : rec.class}|${rec.district ?? ""}`;
    m.set(k, (m.get(k) ?? 0) + 1 / n);
  }
  return m;
}
function overlap(a: Map<string, number>, b: Map<string, number>): number {
  let o = 0;
  for (const [k, x] of a) { const y = b.get(k); if (y) o += Math.min(x, y); }
  return o;
}

/**
 * WHICH KINDS OF MONEY MERGE (step 10.21). Firms with company form: pooled
 * funds and REITs (fund and REIT mergers, e.g. the open-end fund and listed
 * REIT consolidations NAREIT tracks), deal-by-deal sponsors and builders, and
 * a private owner-operator company. Not a separate account (pension_sma, a
 * mandate is not merged — it is re-awarded), not a cross-border investor (a
 * foreign principal's own money), not a family office (a family is not
 * merged) and not an occupier (its buildings are its premises) [D].
 */
const MERGES = (c: CapitalSource): boolean => {
  if (c === "family_office" || c === "owner_user" || c === "pension_sma" || c === "cross_border") return false;
  const p = poolOf(c);
  return p === "pooled" || p === "deal" || c === "private_operator";
};

/** Equity multiple over the last `yrs` year-ends on the race chart; -Infinity when the chart is shorter. */
function growthOver(r: Rival, yrs: number): number {
  const h = r.eqHist ?? [];
  if (yrs < 1 || h.length < yrs + 1) return -Infinity;
  const e0 = h[h.length - 1 - yrs][1], e1 = h[h.length - 1][1];
  return e0 > 0 ? e1 / e0 : -Infinity;
}

function mergers(s: GameState, parcels: ParcelTable) {
  const live = livingRivals(s).filter((r) => !r.stressMs && r.bbls.length >= 2);
  if (live.length < 6) return;
  // THE MID-MARKET: the 20th-75th percentile of the street by size. The big
  // shops buy; the small ones are bought by the deed, not as companies.
  const sizes = live.map((r) => r.aum ?? 0).sort((a, b) => a - b);
  const lo = sizes[Math.floor(sizes.length * 0.2)], hi = sizes[Math.floor(sizes.length * 0.75)];
  const mid = live.filter((r) => (r.aum ?? 0) >= lo && (r.aum ?? 0) <= hi && MERGES(mindOf(s, r).capital));
  // SAME CAPITAL ON BOTH SIDES: a merger combines two vehicles of one kind
  // (one fund's LPs into another's, one REIT's shareholders into another's).
  const mixes = new Map(mid.map((r) => [r.id, bookMix(s, parcels, r)] as const));
  const pairs: { into: Rival; from: Rival; o: number }[] = [];
  for (let i = 0; i < mid.length; i++) for (let j = i + 1; j < mid.length; j++) {
    const a = mid[i], b = mid[j];
    if (mindOf(s, a).capital !== mindOf(s, b).capital) continue;
    const o = overlap(mixes.get(a.id)!, mixes.get(b.id)!);
    // no cell in common: no scale where they compete, so no case to merge
    if (!(o > 0)) continue;
    const [into, from] = (a.aum ?? 0) > (b.aum ?? 0) || ((a.aum ?? 0) === (b.aum ?? 0) && a.id < b.id) ? [a, b] : [b, a];
    pairs.push({ into, from, o });
  }
  // THE HIGHEST OVERLAP WINS (ties by the survivor's id, then the target's).
  pairs.sort((x, y) => y.o - x.o || (x.into.id < y.into.id ? -1 : x.into.id > y.into.id ? 1 : x.from.id < y.from.id ? -1 : x.from.id > y.from.id ? 1 : 0));
  let pick: { into: Rival; from: Rival } | null = null;
  for (const { into, from } of pairs) {
    // THE SMALLER FIRM HAS TO WANT IT. No die: its partners fold their book
    // into the larger one's only when their own equity has grown more slowly
    // on the race chart (eqHist) — a firm out-compounding its would-be partner
    // keeps its name. The record is the last ten year-ends, or as many as both
    // firms have (rivals.ts fiveYearReturn reads a short chart the same way).
    // A firm with no year-end yet still has no case to make.
    const yrs = Math.min(10, (from.eqHist?.length ?? 0) - 1, (into.eqHist?.length ?? 0) - 1);
    if (yrs >= 1 && growthOver(from, yrs) > growthOver(into, yrs)) continue;
    // The combined book has to sit inside the survivor's own leverage ceiling.
    const im = mindOf(s, into);
    const aum = (into.aum ?? 0) + (from.aum ?? 0);
    if (aum <= 0 || (into.debt + from.debt) / aum > im.ltvMax) continue;
    // EVERY BUILDING IT TAKES MUST BE ITS BUSINESS: the survivor's mandate
    // has a plan for each deed (plans.ts boxAdmits), or the LPs' agreement
    // would not let it own the book.
    let fits = true;
    for (const bbl of from.bbls) {
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || !boxAdmits(s, parcels, into, rec, holderView(s, rec, bbl)?.view)) { fits = false; break; }
    }
    if (!fits) continue;
    pick = { into, from };
    break;
  }
  if (!pick) return;
  const { into, from } = pick;
  const n = from.bbls.length;
  absorb(s, from, into);
  into.aum = Math.round(markRival(s, parcels, into).aum);
  ((into.lessons ??= []).push({ y: year(s), text: `Merged with ${from.name} in ${year(s)}` }), logFirm(s, into, "event", `Merged with ${from.name} in ${year(s)}`));
  s.news.unshift({
    q: s.month, kind: "event",
    text: `Merger · ${into.name} and ${from.name}. `
      + `${into.name} now owns ${into.bbls.length} buildings, ${n} from ${from.name}. `
      + `One fewer competing bidder.`,
  });
}

const INSTITUTIONS = [
  "Commonwealth Teachers' Pension", "Hanover Mutual", "Northern Assurance", "the State Employees' Fund",
  "Laurentian Life", "Merchant Navy Pension Trust",
];

/**
 * A SALE TO AN INSTITUTION (step 10.22): a platform sale happens on gain from
 * trade, not on a clock. The institution — a separate account (or an
 * open-end fund, by its name: firmMind.ts sourceOf), founded off the firm's
 * own id so the same firm meets the same buyer's numbers every time — values
 * the book deed by deed at its own plans (plans.ts firmLimit: a deed its
 * mandate has no plan for is worth nothing to it), less what moving the
 * entity costs. The founders value it at what keeping it is worth to them
 * (takeprivate.ts takePrivateQuote's keep: each deed at the least the firm
 * would sell it for on its own terms). The debt is assumed and the cash
 * comes across on both sides, so the two sums compare the real estate.
 *
 * THE ENTITY TRANSFER COST: the transfer tax on the real estate, which a
 * controlling-interest transfer pays as a deed would (NY Tax Law §1401(b);
 * citygov.ts transferTaxRate) [S]; the street's 2% closing (advisers, lawyers,
 * title) and the lenders' 1% assumption fee on the paper, as a raider pays
 * (takeprivate.ts tickRivalTakeovers) [S~].
 *
 * The facts gates stay: five deeds or more, equity at least doubled over ten
 * year-ends, the credit window open (creditIdx at or above par: the
 * institutions that buy platforms are buying), and fifteen years in business
 * (a platform has a record to buy). No money moves between the firm and the
 * institution here: the buyer pays the founders, who are outside the game.
 */
function salesToInstitutions(s: GameState, parcels: ParcelTable) {
  for (const r of livingRivals(s)) {
    if (r.stressMs || r.soldToM !== undefined || r.bbls.length < 5) continue;
    if (s.month - (r.bornM ?? 0) < 180 || (s.econ.creditIdx ?? 1) < 1) continue;
    const h = r.eqHist ?? [];
    if (h.length < 11) continue;
    const e0 = h[h.length - 11][1], e1 = h[h.length - 1][1];
    if (!(e0 > 0) || e1 / e0 < 2) continue;
    const cur = mindOf(s, r).capital;
    // an institution already, or an occupier (its buildings are its premises)
    if (cur === "pension_sma" || cur === "core_open_end" || cur === "owner_user") continue;
    const q = takePrivateQuote(s, parcels, r.id);
    if (!q || !q.deeds.length || q.propertyEquity <= 0) continue;
    const buyer = INSTITUTIONS[(s.platformSales ?? 0) % INSTITUTIONS.length];
    // THE INSTITUTION'S MIND: its kind of money read off its name, its own
    // place in each range off the firm's id, and the platform's sector.
    const capital = sourceOf({ style: "core", profile: "core", name: buyer });
    // (no dealt leverage: the institution's target is its own draw in its row's band)
    const inst = { ...r, capital, targetLtv: undefined, mind: undefined } as unknown as Rival;
    inst.mind = foundMind(s, inst);
    let worth = 0;
    for (const d of q.deeds) {
      const rec = resolveRec(parcels, s, d.bbl);
      worth += (rec ? firmLimit(s, parcels, inst, rec)?.max : 0) ?? 0;
    }
    const cost = q.gross * (transferTaxRate(s) + 0.02) + q.debt * 0.01;
    const keep = q.keep + q.debt - q.cash;   // Σ of the deeds' keep values
    if (!(worth - cost > keep)) continue;
    const was = r.name;
    r.soldToM = s.month;
    s.platformSales = (s.platformSales ?? 0) + 1;
    // THE NEW OWNERS' MIND: the firm keeps its book, its people and its name,
    // and now runs on the institution's money and mandate.
    r.capital = capital;
    r.mind = { ...inst.mind, foundedM: s.month };
    r.targetLtv = r.mind.ltvTarget;
    r.rules = (r.rules ?? []).filter((x) => x !== "alwaysCourthouse");
    r.thesis = undefined;   // the new owners set the plan at the next review
    ((r.lessons ??= []).push({ y: year(s), text: `Sold to ${buyer} in ${year(s)} — an institution's money now` }), logFirm(s, r, "event", `Sold to ${buyer} in ${year(s)} — an institution's money now`));
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${was} sold itself to ${buyer} after a decade of strong returns. `
        + `Founders out; name retained; expect a more conservative strategy.`,
    });
  }
}

/** A family firm hands over to the next generation (successions): family money, or a dynasty or preservationist profile. */
export const familyFirm = (r: Rival) => sourceOf(r) === "family_office" || r.profile === "dynasty" || r.profile === "preservationist";

function successions(s: GameState, parcels: ParcelTable) {
  for (const r of livingRivals(s)) {
    if (!r.sheet || r.stressMs || r.bbls.length < 2) continue;
    if (!familyFirm(r)) continue;
    const since = r.genM ?? r.bornM ?? 0;
    // A GENERATION. Not a decision anybody takes and not a die: twenty-five
    // years and then up to seven more, staggered by a hash of the firm and the
    // generation, so families do not all hand over in the same September.
    const generation = 300 + 12 * Math.floor(hash01(`${s.seed}:heir:${r.id}:${since}`) * 8);
    if (s.month - since < generation) continue;
    r.genM = s.month;
    const sh = r.sheet;
    if (sh.grudge >= 70 && r.bbls.length >= 4 && firmSeats(s) > 0) {
      // THE SPLIT. Half the book, its loans and a share of the cash go to the
      // other branch, which carries the same sheet and the old argument.
      const id = `r${s.rivals.length}`;
      const base = r.name.replace(/\s+(Co\.|Partners|Holdings|Capital|Group|Realty|Trust|Investments|Estate Co\.|Property Co\.|Development Co\.|Brothers|& Sons)$/i, "");
      const name = `${base} Brothers`;
      const half = r.bbls.filter((_, i) => i % 2 === 1);
      const cash = Math.round(Math.max(0, r.cash) * 0.45);
      const twin: Rival = {
        id, name, style: r.style, cash, debt: 0, bbls: [], targetLtv: r.targetLtv, bornM: s.month, basis: 0,
        sheet: { ...sh, leverage: Math.min(100, sh.leverage + 8), discipline: Math.max(1, sh.discipline - 8) },
        rules: [...(r.rules ?? [])], quirks: [...(r.quirks ?? [])], profile: r.profile,
        home: r.home, spawnedFrom: { firmId: r.id, firmName: r.name }, genM: s.month,
      };
      s.rivals.push(twin);
      r.cash -= cash;
      mleg(s, rk(r), "cash", -cash, "split", rk(twin));
      mleg(s, rk(twin), "cash", cash, "split", rk(r));
      for (const b of half) {
        const row = rowOn(s, r, b);
        if (row) {    // the mortgage goes with its building
          mleg(s, rk(r), "debt", -row.balance, "split", rk(twin));
          mleg(s, rk(twin), "debt", row.balance, "split", rk(r));
          row.obligorId = id; loanBookTouched();
        }
        transferDeed(s, b, twin, 0, false);
      }
      twin.basis = Math.round((r.basis ?? 0) * half.length / Math.max(1, half.length + r.bbls.length));
      r.basis = Math.max(0, (r.basis ?? 0) - twin.basis);
      syncDebt(s, r); syncDebt(s, twin);
      twin.aum = Math.round(markRival(s, parcels, twin).aum);
      ((r.lessons ??= []).push({ y: year(s), text: `Split between the heirs in ${year(s)} — the other half is ${name}` }), logFirm(s, r, "event", `Split between the heirs in ${year(s)} — the other half is ${name}`));
      s.news.unshift({
        q: s.month, kind: "event",
        text: `${base} family split the firm: ${half.length} buildings `
          + `go to ${name}. Two competing bidders now.`,
      });
    } else if (sh.hold >= 75) {
      // CARRYING ON, a little bolder: the next generation always is.
      sh.leverage = Math.min(100, sh.leverage + 6);
      sh.capacity = Math.min(100, sh.capacity + 6);
      sh.hold = Math.max(1, sh.hold - 5);
      ((r.lessons ??= []).push({ y: year(s), text: `A new generation took over in ${year(s)}` }), logFirm(s, r, "event", `A new generation took over in ${year(s)}`));
      s.news.unshift({
        q: s.month, kind: "info",
        text: `${r.name} passed to the next generation; keeping the buildings and looking to grow.`,
      });
    } else {
      // SELLING UP: the heirs never loved it. The book goes out over a few years.
      r.thesis = { kind: "harvest", fromM: s.month, untilM: s.month + 48, why: "heirs selling" };
      sh.hold = Math.min(sh.hold, 20);
      ((r.lessons ??= []).push({ y: year(s), text: `The heirs decided to sell, in ${year(s)}` }), logFirm(s, r, "event", `The heirs decided to sell, in ${year(s)}`));
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `${r.name} heirs are exiting: ${r.bbls.length} buildings to be sold `
          + `over the next few years.`,
      });
    }
  }
}

/** Once a year, in September: mergers, sales to institutions, family successions. */
export function tickCorporate(s: GameState, parcels: ParcelTable) {
  if (s.month % 12 !== 8 || !s.rivals?.length) return;
  mergers(s, parcels);
  salesToInstitutions(s, parcels);
  successions(s, parcels);
}
