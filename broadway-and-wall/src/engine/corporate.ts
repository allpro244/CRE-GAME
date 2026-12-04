// FIRMS AS COMPANIES — the ways a firm changes hands that are not a raid or
// a failure. Once a year, each on a hashed clock (no RNG stream):
//
//   A MERGER. Two mid-size firms that buy the same things in the same places
//   combine: the bigger takes the smaller's book, paper and partners, and the
//   two sheets blend 70/30. Mid-market shops do this when scale is the only
//   way to win the next deal — and it is one more name off the tape.
//
//   A SALE TO AN INSTITUTION. A firm that has at least doubled its equity
//   over a decade and runs on a sell-it-eventually clock gets bought, as a
//   platform, by a pension fund or an insurer. It keeps its book and its
//   people and acquires an institution's temperament: less leverage, a
//   longer hold, a slower committee.
//
//   SUCCESSION. A family firm passes to the next generation every twenty-
//   five years or so, and what the heirs do is in the sheet: a patient family
//   carries on (a little bolder — the young always are); a family with a
//   grudge in it splits the book between two branches that then bid against
//   each other; a family that never loved the business sells.
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { START_YEAR, mleg, rk } from "./types";
import { hash01 } from "./competitorTraits";
import { sourceOf } from "./firmMind";
import { logFirm, milestone } from "./firmLog";
import { DEAL_WORK_M, execSellM, firmSeats, livingRivals, ltvCeiling, markRival, staffOf, transferDeed } from "./rivals";
import { FUND_EXTENSION_M } from "./fund";
import { assumeBook, loanBookTouched, rowOn, syncDebt } from "./rivalDebt";

const year = (s: GameState) => START_YEAR + Math.floor(s.month / 12);
/**
 * THE DATE HEIRS SELLING UP GIVE THEMSELVES [D]: the time the firm's own team
 * needs to sell the book (execSellM for the last deal, DEAL_WORK_M for each
 * batch of `slots` before it, as windDown paces a fund), plus the allowance
 * a fund's investors grant for an orderly sale (FUND_EXTENSION_M [S: two
 * one-year extensions, ILPA / Preqin fund terms]). No constant of its own.
 */
export function heirsSellByM(s: GameState, r: Rival): number {
  const slots = Math.max(1, staffOf(s, r).slots);
  return s.month + execSellM() + DEAL_WORK_M * Math.floor(Math.max(0, r.bbls.length - 1) / slots) + FUND_EXTENSION_M;
}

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

/** Shared appetite between two sheets: classes and where. 0..1. */
function overlap(a: Rival, b: Rival): number {
  const ks = ["office", "residential", "retail", "industrial", "land", "prime", "edge"] as const;
  let d = 0;
  for (const k of ks) d += Math.abs(a.sheet![k] - b.sheet![k]);
  return 1 - d / (ks.length * 100);
}

/** Equity multiple over the last `yrs` year-ends on the race chart; -Infinity when the chart is shorter. */
function growthOver(r: Rival, yrs: number): number {
  const h = r.eqHist ?? [];
  if (yrs < 1 || h.length < yrs + 1) return -Infinity;
  const e0 = h[h.length - 1 - yrs][1], e1 = h[h.length - 1][1];
  return e0 > 0 ? e1 / e0 : -Infinity;
}

function mergers(s: GameState, parcels: ParcelTable) {
  // A firm under an ONLY rule does not merge: the other book would break it.
  const live = livingRivals(s).filter((r) => r.sheet && !r.stressMs && r.bbls.length >= 2 && !r.rules?.includes("neverSells")
    && !(r.rules ?? []).some((x) => x.startsWith("only")));
  if (live.length < 6) return;
  const sizes = live.map((r) => r.aum ?? 0).sort((a, b) => a - b);
  const lo = sizes[Math.floor(sizes.length * 0.2)], hi = sizes[Math.floor(sizes.length * 0.75)];
  const mid = live.filter((r) => (r.aum ?? 0) >= lo && (r.aum ?? 0) <= hi);
  let best: { a: Rival; b: Rival; o: number } | null = null;
  for (let i = 0; i < mid.length; i++) for (let j = i + 1; j < mid.length; j++) {
    const o = overlap(mid[i], mid[j]);
    if (o > 0.82 && (!best || o > best.o)) best = { a: mid[i], b: mid[j], o };
  }
  if (!best) return;
  const [into, from] = (best.a.aum ?? 0) >= (best.b.aum ?? 0) ? [best.a, best.b] : [best.b, best.a];
  // THE SMALLER FIRM HAS TO WANT IT. No die: its partners fold their book
  // into the larger one's only when their own equity has grown more slowly
  // on the race chart (eqHist) — a firm out-compounding its would-be partner
  // keeps its name. The record is the last ten year-ends, or as many as both
  // firms have (rivals.ts fiveYearReturn reads a short chart the same way).
  // It was ten or nothing, so through a town's first decade no firm had a
  // record and the smaller always agreed: measured over ten years on seeds
  // 12007 / 31337 / 550991, 15 / 9 / 16 firms were merged away against 2 / 4
  // / 3 that failed. A firm with no year-end yet still has no case to make.
  const yrs = Math.min(10, (from.eqHist?.length ?? 0) - 1, (into.eqHist?.length ?? 0) - 1);
  if (yrs >= 1 && growthOver(from, yrs) > growthOver(into, yrs)) return;
  // The combined book has to sit inside the survivor's own covenant.
  const aum = (into.aum ?? 0) + (from.aum ?? 0);
  if (aum <= 0 || (into.debt + from.debt) / aum > ltvCeiling(s, into)) return;   // its mandate's ceiling (step 6.13)
  const n = from.bbls.length;
  for (const k of Object.keys(into.sheet!) as (keyof NonNullable<Rival["sheet"]>)[]) {
    into.sheet![k] = Math.round(into.sheet![k] * 0.7 + from.sheet![k] * 0.3);
  }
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

function salesToInstitutions(s: GameState) {
  for (const r of livingRivals(s)) {
    if (!r.sheet || r.stressMs || r.soldToM !== undefined || r.bbls.length < 5) continue;
    if (r.sheet.hold > 60 || s.month - (r.bornM ?? 0) < 180) continue;
    const h = r.eqHist ?? [];
    if (h.length < 11) continue;
    const e0 = h[h.length - 11][1], e1 = h[h.length - 1][1];
    if (!(e0 > 0) || e1 / e0 < 2) continue;
    // THE FOUNDERS' DECISION. No die: they sell when two things hold — they
    // have reached their own exit horizon (fifteen to thirty-four years in,
    // staggered by a hash of the firm), and the credit window is open, so the
    // institutions that buy platforms are buying (creditIdx at or above par).
    const horizon = 180 + 12 * Math.floor(hash01(`${s.seed}:inst:${r.id}`) * 20);
    if (s.month - (r.bornM ?? 0) < horizon || (s.econ.creditIdx ?? 1) < 1) continue;
    const buyer = INSTITUTIONS[Math.floor(hash01(`${s.seed}:instname:${r.id}`) * INSTITUTIONS.length)];
    const was = r.name;
    r.soldToM = s.month;
    // AN INSTITUTION'S TEMPERAMENT: lower leverage, a longer hold, a slower,
    // more careful committee and no appetite for trouble.
    const sh = r.sheet;
    sh.leverage = Math.min(sh.leverage, 35);
    sh.hold = Math.max(sh.hold, 85);
    sh.discipline = Math.max(sh.discipline, 75);
    sh.distress = Math.min(sh.distress, 35);
    sh.cashOut = Math.min(sh.cashOut, 25);
    sh.capacity = Math.min(100, sh.capacity + 10);
    r.rules = (r.rules ?? []).filter((x) => x !== "alwaysCourthouse");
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
        rules: [...(r.rules ?? [])], quirks: [...new Set([...(r.quirks ?? []), "feuding" as const])], profile: r.profile,
        home: r.home, feud: r.id, spawnedFrom: { firmId: r.id, firmName: r.name }, genM: s.month,
      };
      s.rivals.push(twin);
      r.cash -= cash;
      mleg(s, rk(r), "cash", -cash, "split", rk(twin));
      mleg(s, rk(twin), "cash", cash, "split", rk(r));
      r.feud = id;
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
      // A deadline, not a mood: the estate sells against it at its team's
      // pace (rivals.ts windDown via exitClock), like a fund at term.
      r.sellByM = heirsSellByM(s, r);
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
  salesToInstitutions(s);
  successions(s, parcels);
}
