// THE LETTER ON THE DESK — one counter UI, used by the interrupt modal and
// the Deals page. Two copies of the same sliders drifted the last time the
// engine grew a knob the player could not see on both surfaces; this file is
// the single desk.
import { useEffect, useState, type ReactNode } from "react";
import Slider from "@/ui/Slider";
import type { GameState, LOI } from "@/shared/engineTypes";
import { CREDIT_LABEL, monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { resolveRec, useRentableSf } from "@/iface/gen/value";
import { askNetFor, marketRentFor, minLettableSf, moveOutCost, useVacantSf } from "@/iface/gen/leasing";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { dominantUse } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { bumpOf, loiSigningBill, netEffectivePsf, ownerEffectivePsf, renewalChoices, termBandM, termPushBands, letterView } from "@/iface/gen/leasing";
import { locAvailable } from "@/iface/gen/credit";
import { DEFAULT_BUMP_PCT } from "@/shared/leasing";
import { freeCeilM } from "@/iface/gen/tenantMarket";
import { usd, sf, pctSigned } from "@/ui/format";
import { Row } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
import { CREDIT_WORDS } from "@/ui/advisor";
import { readThen, useNativeReads } from "@/state/nativeReads";

/** The building a letter is for, and its deed: a pre-lease is priced as the building it will be (the lot is still a frame). */
function loiDeed(game: GameState, parcels: ParcelTable, loi: LOI) {
  const view = loi.kind === "prelease" ? letterView(game, parcels, loi) : null;
  const rec = view?.rec ?? resolveRec(parcels, game, loi.bbl), h = view?.h ?? game.holdings[loi.bbl];
  return rec && h ? { rec, h, use: loi.use ?? dominantUse(rec) } : null;
}
/** What the space's market pays, net effective: what others sign at, whatever this building asks. */
export function loiMarketPsf(game: GameState, parcels: ParcelTable, loi: LOI): number {
  const d = loiDeed(game, parcels, loi);
  return d ? marketRentFor(game.econ, d.rec, d.h, d.use, "effective") : loi.rentPsf;
}
/** YOUR ASKING RENT for the letter's space, as the building's page posts it: `face` the rent on it, `net` after the package it posts. */
export function loiAskPsf(game: GameState, parcels: ParcelTable, loi: LOI): { face: number; net: number } {
  const d = loiDeed(game, parcels, loi);
  return d ? { face: currentAskPsfYr(d.rec, game.econ, d.h, d.use), net: askNetFor(game.econ, d.rec, d.h, d.use) } : { face: loi.rentPsf, net: loi.rentPsf };
}

/** Feet a suite can be off by with nothing changed: its size and the letter's are each rounded to a whole foot. */
export const SAME_SPACE = 2;
/** A renewal's tenant today: its space, what of it the letter gives back (below 0: takes more), and what its leaving takes from your cash. */
export function renewalRead(game: GameState, parcels: ParcelTable, loi: LOI) {
  const t = loi.kind === "renewal" && loi.tenantIdx !== undefined ? game.holdings[loi.bbl]?.tenants[loi.tenantIdx] : undefined;
  if (!t) return null;
  const feet = Math.round(t.sf - loi.sf), back = Math.abs(feet) < SAME_SPACE ? 0 : feet;
  return {
    t, back,
    size: Math.abs(back) < 1 ? null : `${sf(t.sf)}, ${back > 0 ? `gives back ${sf(back)}` : `takes ${sf(-back)} more`}`,
    leaves: `~${usd(moveOutCost(game, parcels, t))} make-ready${t.deposit && !loiSigningBill(game, loi).fund ? `, ${usd(t.deposit)} deposit returned` : ""}, ${monthLabel(t.endM)}`,
  };
}

/** THE OTHER BIDDERS' CLOCK: a counter to one letter makes the rest for the same space answerable this month only (respond.rs). */
function rivalsCut(game: GameState, loi: LOI): string | null {
  if (loi.tourId === undefined) return null;
  const cut = game.lois.filter((l) => l.tourId === loi.tourId && l.id !== loi.id && l.awaitM === undefined && l.expiresM - 1 > game.month);
  return cut.length ? `${cut.map((l) => l.name).join(" and ")} must then be answered this month, before this reply.` : null;
}
/** What sending a counter does, before it is sent. */
export function CounterNote({ game, loi }: { game: GameState; loi: LOI }) {
  const cut = rivalsCut(game, loi);
  return <>One counter. If accepted, the lease is signed at once. They may send a final offer or walk.{cut && <b className="warn"> {cut}</b>}</>;
}

/**
 * ONE READ OF A LETTER for every screen that prints one (card, pop-up, counter, desk list, rent roll): its rent after
 * free months and fit-out, the market measured the same way, and the cash that signing it takes.
 */
export function letterRead(game: GameState, parcels: ParcelTable, loi: LOI) {
  const market = loiMarketPsf(game, parcels, loi);
  const ne = ownerEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bumpOf(loi));
  return { market, ne, vsMkt: market > 0 ? ne / market - 1 : 0, bill: loiSigningBill(game, loi) };
}

/** "7% over market", "at market", "5% under market". */
export function vsMarketWords(vs: number): string {
  const n = Math.round(vs * 100);
  return n === 0 ? "at market" : `${Math.abs(n)}% ${n > 0 ? "over" : "under"} market`;
}

/** One step of the rent dial: a round figure near 1% of the offer, so $3 space and $50 space are bargained as finely. */
export const rentStep = (offer: number): number => [0.5, 0.25, 0.1, 0.05, 0.02].find((x) => x <= offer * 0.015) ?? 0.01;

/** What signing takes today, in words: "$6,935 to sign", "$0 to sign, $10K commission later". */
export function signingWords(loi: LOI, bill: ReturnType<typeof loiSigningBill>): string {
  if (loi.kind === "prelease") return `${usd(bill.fitOut + bill.commission)} when it opens${loi.deliverM !== undefined ? `, ${monthLabel(loi.deliverM)}` : ""}`;
  if (bill.fund) return "paid by the fund";
  return `${bill.now <= -0.5 ? `${usd(-bill.now)} received at signing` : `${usd(Math.max(0, bill.now))} to sign`}${bill.later > 0 ? `, ${usd(bill.later)} commission later` : ""}`;
}

/** The lines that add up to what signing takes today, name and amount; money that comes in is below zero. */
function billLines(loi: LOI, bill: ReturnType<typeof loiSigningBill>): [string, number][] {
  const yours = loi.kind !== "prelease" && !bill.fund;
  const lines: [string, number][] = [
    ["TI", bill.fitOut],
    ["Demising wall", bill.wall],
    ["Commission", bill.commission - bill.later],
    [bill.deposit < 0 ? "Deposit returned" : "Deposit received", yours ? -bill.deposit : 0],
    ["Paid by the fund", yours ? -bill.fundPart : 0],
    ["Paid by others", yours ? bill.fundPart - bill.others : 0],
  ];
  return lines.filter(([, n]) => n !== 0);
}

/** Defines each line of the bill, on hover. */
const BILL_HELP: Record<string, string> = {
  TI: "Tenant Improvements. Landlord's cost to build out the space.",
  "Demising wall": "Wall that divides this suite from the rest of the floor.",
  Commission: "Leasing Commission (LC). Share of the rent over the term, paid once.",
  "Deposit received": "Security deposit. Returned at lease end.",
  "Deposit returned": "Deposit above what the new rent requires.",
  "Paid by the fund": "The fund's share of the TI, wall and commission.",
  "Paid by others": "Lender's lease-up reserve or your partner in the building.",
};

interface SigningFunds { short: number; line: number; ok: boolean; belowZero: boolean; counterHelps: boolean }
/**
 * CAN YOU SIGN THIS LETTER TODAY, by the engine's own test (month/signing.rs
 * `signing_need`): the fit-out and the wall less the deposit and what a lender,
 * a partner or the fund pays, from cash and then from the line of credit. The broker's commission never stops a signing; it is owed.
 */
export function signingFunds(game: GameState, parcels: ParcelTable, loi: LOI): SigningFunds {
  if (loi.kind === "prelease") return { short: 0, line: 0, ok: true, belowZero: false, counterHelps: false };
  const need = loiSigningBill(game, loi).need;
  const short = Math.max(0, Math.ceil((need - game.cash) / 1000) * 1000);
  const line = short > 0 ? locAvailable(game, parcels) : 0;
  const canCounter = !loi.countered && loi.stage !== "countered";
  return { short, line, ok: short <= line, belowZero: game.cash < 0,
    counterHelps: canCounter && loi.tiPsf > 0 && short > 0 && loiSigningBill(game, { ...loi, tiPsf: 0 }).need - game.cash <= line };
}
/** Why a letter cannot be signed, and the way round it that needs no cash. */
export function cannotSign(f: SigningFunds): string {
  return `${f.belowZero ? `Cash below zero, ${usd(f.short)} short.` : `Short ${usd(f.short)}.`} Available credit ${usd(f.line)}.${f.counterHelps ? " A counter with no TI is affordable." : ""}`;
}

export function loiTiCap(loi: LOI, ask: number): number {
  const years = Math.max(1, loi.termM / 12);
  // Always room to offer some fit-out — even on a letter that asked for none —
  // because buying face rent with capital is a real landlord move.
  const floor = Math.round(ask * 0.35 * years);
  return Math.max(loi.tiPsf, Math.round(loi.tiPsf * 1.4), floor);
}

export function loiFreeCap(loi: LOI): number {
  const byTerm = Math.min(Math.round(loi.termM * 0.2), loi.kind === "renewal" ? 6 : 12);
  // Even a letter with zero free months can be answered with some — that is
  // how you buy a higher face rent without looking greedy on the rent dial.
  return Math.max(loi.freeM, byTerm, loi.kind === "renewal" ? 3 : 4);
}

/** Their opening letter's net effective — what is already on the table. */
export function openingNe(loi: LOI): number {
  const rent = loi.openRentPsf ?? loi.rentPsf;
  const ti = loi.openTiPsf ?? loi.tiPsf;
  const free = loi.openFreeM ?? loi.freeM;
  const bump = loi.openBumpPct ?? bumpOf(loi);
  // Build a view of the opener so TI delta is zeroed (open vs open), over the term it opened at (respond.rs ne_open).
  const view = { ...loi, termM: loi.openTermM ?? loi.termM, tiPsf: ti, openTiPsf: ti, freeM: free, bumpPct: bump, openBumpPct: bump };
  return netEffectivePsf(view, rent, ti, free, bump);
}

/**
 * TERM AND SIZE FIRST. When a letter lands, those two facts decide whether
 * you even care about the rent — everything else is secondary ink.
 */
export function LoiHero({ loi, children }: { loi: LOI; children?: ReactNode }) {
  const yrs = loi.termM / 12;
  const yrLabel = Number.isInteger(yrs) ? String(yrs) : yrs.toFixed(1);
  // Once the term itself has been negotiated, the number on the paper is not
  // what they walked in wanting — and which is which decides how the rest of
  // the card reads. Absent on any letter nobody has countered.
  const openTerm = loi.openTermM ?? loi.termM;
  const moved = Math.abs(openTerm - loi.termM) >= 1;
  return (
    <div className="loi-hero" aria-label={`${sf(loi.sf)}, ${yrLabel} years`}>
      <span className="loi-hero-sf">{sf(loi.sf)}</span>
      <span className="loi-hero-sep">·</span>
      <span className="loi-hero-term">{yrLabel} yr</span>
      {moved && <span className="loi-hero-sep dim">, asked {(openTerm / 12).toFixed(openTerm % 12 ? 1 : 0)}</span>}
      {children}
    </div>
  );
}

/** The firm behind a letter: the letter's own, or the sitting tenant's on a renewal or an expansion. An older
 *  save's pre-lease letters name no company of the town's. */
function loiFirm(game: GameState, loi: LOI): number | undefined {
  if (loi.fid !== undefined) return loi.fid;
  const t = loi.tenantIdx !== undefined ? game.holdings[loi.bbl]?.tenants[loi.tenantIdx] : undefined;
  return t?.name === loi.name ? t.fid : undefined;
}

/** The letter card's credit rating and the way to the company's books, after the term. */
function LoiCredit({ loi, game }: { loi: LOI; game: GameState }) {
  const fid = loiFirm(game, loi);
  return (
    <>
      <span className="loi-hero-sep">·</span>
      <span className="loi-hero-credit">
        <span title={CREDIT_WORDS}>Credit {CREDIT_LABEL[loi.credit]}</span>
        <button type="button" className="btn btn-sm" disabled={fid === undefined}
          title={fid === undefined ? "No financials until the lease starts" : undefined}
          onClick={() => useStore.getState().openBiz(fid!, true)}>
          Financials
        </button>
      </span>
    </>
  );
}

type Counter = {
  rentPsf: number; tiPsf: number; freeM: number; bumpPct: number;
  /** Months. The term is negotiable like the rest of it. */
  termM: number;
  bestFinal?: boolean;
};

/** "8 yr", "7.9 yr". */
const yearsWord = (m: number) => { const y = m % 12 ? (m / 12).toFixed(1) : String(m / 12); return `${y} yr`; };
const bumpWord = (p: number) => `${+p.toFixed(2)}%${Math.abs(p - DEFAULT_BUMP_PCT) < 0.01 ? "" : `, typical ${DEFAULT_BUMP_PCT}%`}`;
const monthsFree = (m: number) => (m > 0 ? `${m} mo` : "None");

type Mark = { at: number; label: string };
/** The first mark, and the second only where the two labels do not print over each other (a letter is about 1% of the dial). */
const marksApart = (marks: Mark[], min: number, max: number): Mark[] => marks.filter((m, i) => i === 0
  || Math.abs(m.at - marks[0].at) / Math.max(1e-9, max - min) * 100 > (m.label.length + marks[0].label.length) + 4);

/**
 * THE COUNTER MOST LETTERS GET, IN ONE PRESS: their own terms at the rent that makes the letter worth the market, the
 * figure its net effective is read against. Null when it is worth that already, cannot be countered, or cannot be paid
 * for from cash (a counter the tenant takes is signed at once, and the sliders say what it borrows).
 */
export function marketCounter(game: GameState, parcels: ParcelTable, loi: LOI): Counter | null {
  if (loi.countered || loi.stage === "countered") return null;
  const r = letterRead(game, parcels, loi), bumpPct = bumpOf(loi);
  if (!(r.market > 0) || r.vsMkt > -0.005) return null;
  // what a dollar of rent adds to the net effective is the same at any rent
  const worth = (rent: number) => ownerEffectivePsf(loi, rent, loi.tiPsf, loi.freeM, bumpPct);
  const at0 = worth(0), slope = worth(1) - at0;
  if (!(slope > 1e-9)) return null;
  const rentPsf = Math.ceil(((r.market - at0) / slope) * 100) / 100;
  const asked: LOI = { ...loi, rentPsf }, funds = signingFunds(game, parcels, asked);
  return rentPsf > loi.rentPsf && funds.ok && !(funds.short > 0) ? { rentPsf, tiPsf: loi.tiPsf, freeM: loi.freeM, bumpPct, termM: loi.termM } : null;
}

/**
 * Sliders and what they come to. Parent owns Sign / Decline / Decide later;
 * this owns the counter draft and Send counter / Best & final / Back. Until a
 * dial moves the draft is their own letter, so the button is Sign, not a dead
 * Send counter.
 */
export function LoiCounterDraft({
  loi, ask, sign, onSend, onBack, initial,
}: {
  loi: LOI;
  /** Your asking rent for this space (loiAskPsf): the rent dial reads against it, face against face. */
  ask: number;
  /** Signs the letter as it stands: the same words and the same act as the card's own Sign. */
  sign: { label: string; title?: string; go: () => void };
  onSend: (c: Counter) => void;
  onBack: () => void;
  /** Open the dials somewhere other than the default — "Counter to my terms". */
  initial?: { rentPsf?: number; tiPsf?: number; freeM?: number; bumpPct?: number; termM?: number };
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  // THE DIALS OPEN ON WHAT THE TENANT OFFERED (owner, 2026-12-01: "the sliders
  // should start on what the tenant offered"). Rent opened 5% over their number,
  // a counter the card made for you; every dial now starts on their paper.
  // One you were writing waits for you, and the marks on each dial still show the tenant's own terms beside it.
  const from = useStore.getState().loiDrafts[loi.id] ?? initial;
  const [cRent, setCRent] = useState(+(from?.rentPsf ?? loi.rentPsf).toFixed(2));
  const [cTi, setCTi] = useState(from?.tiPsf ?? loi.tiPsf);
  const [cFree, setCFree] = useState(from?.freeM ?? loi.freeM);
  const [cBump, setCBump] = useState(from?.bumpPct ?? loi.bumpPct ?? DEFAULT_BUMP_PCT);
  const [cTerm, setCTerm] = useState(from?.termM ?? loi.termM);
  const openTerm = loi.openTermM ?? loi.termM;
  // EVERYTHING ON THIS CARD IS STRUCK OVER THE TERM ON THE DIAL, not the term
  // they walked in with. The allowance cap, the free-rent cap, net effective and
  // the cash to sign all read `termM`: the commission scales with it, so pushing
  // a three-year tenant to ten roughly triples it.
  const view: LOI = { ...loi, termM: cTerm };
  const tiCap = loiTiCap(view, ask);
  const freeCap = loiFreeCap(view);
  // Both caps are functions of the term, so shortening the paper can put a dial
  // above its own ceiling. Read the clamped value everywhere — including what
  // Send hands over — rather than letting the card price a counter it would not
  // let you set.
  const cTiC = Math.min(cTi, tiCap);
  const cFreeC = Math.min(cFree, freeCap);
  const openBump = loi.openBumpPct ?? bumpOf(loi);
  // the letter as it stands and the letter on the dials, read the same way (letterRead)
  const asked: LOI = { ...view, rentPsf: cRent, tiPsf: cTiC, freeM: cFreeC, bumpPct: cBump };
  const theirs = letterRead(game, parcels, loi);
  const yours = letterRead(game, parcels, asked);
  const same = cRent === +loi.rentPsf.toFixed(2) && cTiC === loi.tiPsf && cFreeC === loi.freeM && cBump === bumpOf(loi) && cTerm === loi.termM;
  useEffect(() => { useStore.getState().keepLoiDraft(loi.id, same ? null : { rentPsf: cRent, tiPsf: cTi, freeM: cFree, bumpPct: cBump, termM: cTerm }); },
    [loi.id, same, cRent, cTi, cFree, cBump, cTerm]);
  const funds = signingFunds(game, parcels, asked);
  // The tenant's own band — the same one the letter's term was drawn from, and
  // the same unit the engine scores the push in.
  const band = termBandM(loi.credit);
  const termMin = Math.max(12, Math.floor(Math.min(openTerm, band.loM) / 12) * 12 - 12);
  const termMax = Math.min(180, Math.max(Math.ceil(Math.max(openTerm, band.hiM) / 12) * 12 + 24, 120));
  const push = termPushBands(loi, cTerm);
  // the scale is counted in steps from their offer, so the offer sits on one
  const step = rentStep(loi.rentPsf), onScale = (rent: number) => +(loi.rentPsf + Math.round((rent - loi.rentPsf) / step) * step).toFixed(2);
  const rentMin = onScale(Math.min(loi.rentPsf, ask) * 0.70);
  const rentMax = onScale(Math.max(loi.rentPsf * 1.3, ask * 1.2));
  const draft: Counter = { rentPsf: cRent, tiPsf: cTiC, freeM: cFreeC, bumpPct: cBump, termM: cTerm };
  const cost = signingWords(asked, yours.bill);
  // why no button but Back can be pressed
  const off = !funds.ok ? cannotSign(funds) : undefined;
  const costParts = billLines(asked, yours.bill).map(([k, n]) => `${k === "TI" ? k : k.toLowerCase()} ${usd(n)}`).join(", ");

  return (
    <div className="loi-counter">
      <Slider
        label="Rent"
        value={cRent}
        min={rentMin}
        max={rentMax}
        step={step}
        onChange={setCRent}
        editable="psf"
        typedMin={0.01}
        typedMax={+(rentMax * 2).toFixed(2)}
        format={(v) => `/sf, ${pctSigned(v / ask - 1, 0)} vs asking`}
        marks={marksApart([
          { at: loi.rentPsf, label: "offer" },
          { at: +ask.toFixed(2), label: "asking" },
        ], rentMin, rentMax)}
      />
      {/* THE TERM IS A DIAL, NOT INK. WALT, when the space rolls, and the size
          of the commission cheque are all this number — and it was the one term
          on the letter the landlord could not answer. The band is the tenant's
          own: past about one band-width they stop being able to sign at any
          rent, because the length of the lease is a fact about their business
          and not about the price of the space. */}
      <Slider
        label="Term"
        value={cTerm}
        min={termMin}
        max={termMax}
        step={12}
        onChange={setCTerm}
        format={(v) => yearsWord(v) + (v === openTerm ? "" : `, asked ${yearsWord(openTerm)}`)}
        marks={marksApart([
          { at: openTerm, label: "asked" },
          ...(band.hiM !== openTerm ? [{ at: band.hiM, label: "tenant max" }] : []),
        ], termMin, termMax)}
        hint={push > 1
          ? "Well over the tenant's maximum. Likely declined at any rent."
          : cTerm > Math.max(band.hiM, openTerm)
            ? "Over the tenant's maximum. Less likely to sign."
            : `Tenant range ${band.loM / 12} to ${band.hiM / 12} yr`}
      />
      <Slider
        label="TI"
        value={cTiC}
        min={0}
        max={tiCap}
        step={1}
        onChange={setCTi}
        format={(v) => v > 0 ? `$${v}/sf, ${usd(v * loi.sf)}` : "None"}
        marks={marksApart([
          ...(loi.tiPsf > 0 ? [{ at: loi.tiPsf, label: "asked" }] : [{ at: 0, label: "none" }]),
          ...(loi.tiPsf > 4 ? [{ at: Math.round(loi.tiPsf / 2), label: "half" }] : []),
        ], 0, tiCap)}
      />
      <Slider
        label="Free rent"
        value={cFreeC}
        min={0}
        max={freeCap}
        step={1}
        onChange={setCFree}
        format={monthsFree}
        marks={[
          { at: loi.freeM, label: loi.freeM > 0 ? "asked" : "none" },
        ]}
      />
      <Slider
        label="Annual increase"
        value={cBump}
        min={0}
        max={5}
        step={0.25}
        onChange={setCBump}
        format={bumpWord}
        marks={marksApart([
          { at: openBump, label: "offer" },
          { at: DEFAULT_BUMP_PCT, label: "typical" },
        ], 0, 5)}
      />
      {/* THE TENANT BUILDS IT. A landlord short of the fit-out cheque does not
          lend it to the tenant; he lets them build their own space and takes
          it back in the rent. The preset sets the allowance to nothing and
          solves for the rent that leaves the tenant exactly where their own
          letter put them (the same netEffectivePsf the tenant is scored on,
          so the odds of a yes do not move); the cash to sign falls to the
          commission. What it costs is the rent: TI_VALUE says a tenant values
          a dollar of fit-out at 75 cents, spread over the term. */}
      {(loi.openTiPsf ?? loi.tiPsf) > 0 && (
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={() => {
              // net effective rent moves in a straight line with the rent, so two readings of it give the rent that matches
              const lo = 0.3 * cRent, hi = 2 * Math.max(cRent, ask);
              readThen(() => ({ ne: openingNe(loi), a: netEffectivePsf(view, lo, 0, cFreeC, cBump), b: netEffectivePsf(view, hi, 0, cFreeC, cBump) }), ({ ne, a, b }) => {
                const rent = b > a ? lo + ((ne - a) / (b - a)) * (hi - lo) : cRent;
                setCTi(0);
                setCRent(Math.floor(Math.min(hi, Math.max(lo, rent)) * 100) / 100);
              });
            }}
          >
            No TI, lower rent
          </button>
        </div>
      )}
      <div className="loi-ne">
        <div>
          <Gloss term="net effective">Net effective</Gloss> ${yours.ne.toFixed(2)}/sf, {vsMarketWords(yours.vsMkt)}
          {Math.abs(theirs.ne - yours.ne) > 0.005 ? `. LOI $${theirs.ne.toFixed(2)}` : ""}
        </div>
        <div>
          {cost}{costParts ? ` (${costParts})` : ""}
          {signingWords(loi, theirs.bill) !== cost ? `. LOI ${signingWords(loi, theirs.bill)}` : ""}
        </div>
      </div>
      {/* Sticky inside a card: the draft runs to ~970px, and Send sat below
          the card's fold behind five sliders. What a press does, or why it
          cannot be pressed, stays in view with it. */}
      <div className="btn-row counter-actions">
        <div className={"counter-note" + (funds.ok ? "" : " neg")}>
          {!funds.ok ? cannotSign(funds)
            : same ? "Terms match the LOI."
              : <><CounterNote game={game} loi={loi} /> Ask for more than your posted rent and far more than they can pay, and their first offer stands.{funds.short > 0 ? ` Draws ${usd(funds.short)} of credit.` : ""} Best and final: accept or walk.</>}
        </div>
        {same ? (
          <button type="button" className="btn btn-buy" disabled={!!off} title={off ?? sign.title} onClick={sign.go}>{sign.label}</button>
        ) : (<>
        <button
          type="button"
          className="btn btn-buy"
          disabled={!!off}
          title={off}
          onClick={() => onSend(draft)}
        >
          Send counter
        </button>
        <button
          type="button"
          className="btn"
          disabled={!!off}
          title={off}
          onClick={() => onSend({ ...draft, bestFinal: true })}
        >
          Best and final
        </button>
        </>)}
        <button type="button" className="btn" data-esc onClick={onBack}>Back</button>
      </div>
    </div>
  );
}

/** Summary grid for the letter — opening terms, or the final conversation. */
/** Signing a letter can leave less space than the building's smallest suite, which nobody can ever lease. */
export function strandedSf(game: GameState, parcels: ParcelTable, loi: LOI): { left: number; rentable: number } {
  const h = game.holdings[loi.bbl], rec = resolveRec(parcels, game, loi.bbl);
  if (!h || !rec || loi.kind === "renewal" || loi.kind === "prelease") return { left: 0, rentable: 1 };
  const use = loi.use ?? dominantUse(rec);
  const left = useVacantSf(rec, h, use) - loi.sf;
  return { left: left >= 100 && left < minLettableSf(rec, use) ? Math.round(left) : 0, rentable: Math.max(1, useRentableSf(rec, use)) };
}

export function LoiTermsGrid({
  loi, game, ask, feeRate,
}: {
  loi: LOI;
  game: GameState;
  /** Your asking rent for this space, face (loiAskPsf). */
  ask: number;
  feeRate?: number;
}) {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[loi.bbl];
  const annual = loi.rentPsf * loi.sf;
  const r = letterRead(game, parcels, loi);
  const funds = signingFunds(game, parcels, loi);
  const { left, rentable } = strandedSf(game, parcels, loi);
  const now = renewalRead(game, parcels, loi), prevRent = now?.t.rentPsf;
  // a renewal starts when the lease it follows ends (month/signing.rs sign_loi)
  const starts = loi.kind === "renewal" && loi.tenantIdx !== undefined ? Math.max(game.month, h?.tenants[loi.tenantIdx]?.endM ?? 0) : game.month;
  const offer = loi.openRentPsf ?? loi.rentPsf;
  const isFinal = loi.stage === "countered";
  // what the rent paid today is set against: their last word once they have given it, not the letter they opened with
  const said = isFinal ? loi.counterRentPsf ?? loi.rentPsf : offer;
  const rivals = loi.blockId === undefined ? [] : game.lois.filter((l) => l.id !== loi.id && l.bbl === loi.bbl && l.blockId === loi.blockId);
  const bump = bumpOf(loi);
  const recov = loi.recovery ?? (loi.net ? "nnn" : "gross");
  // what their first letter was worth on the same scale, once either side has moved
  const opener: LOI = { ...loi, termM: loi.openTermM ?? loi.termM };
  const firstNe = ownerEffectivePsf(opener, offer, loi.openTiPsf ?? loi.tiPsf, loi.openFreeM ?? loi.freeM, loi.openBumpPct ?? bump);
  const rises = (p: number) => `${+p.toFixed(2)}%/yr increases`;
  const free = (m: number) => (m > 0 ? `${monthsFree(m)} free` : "no free rent");
  // a final offer worth no more than the first: that was the most they would pay (respond.rs tenant_answer)
  const held = isFinal && ownerEffectivePsf(loi, said, loi.counterTiPsf ?? loi.tiPsf, loi.counterFreeM ?? loi.freeM, loi.counterBumpPct ?? bump) <= firstNe + 0.05;
  const termAsked = loi.askedTermM !== undefined && loi.askedTermM !== (loi.openTermM ?? loi.termM);

  // WHAT CAPS A RENEWAL'S RENT: like space at the market and the move to it. The tenant knows its own limit; this is what its landlord can see.
  const deed = loi.kind === "renewal" ? resolveRec(parcels, game, loi.bbl) : undefined;
  const could = deed && h && loi.tenantIdx !== undefined ? renewalChoices(game, deed, h, loi.tenantIdx) : null;

  return (
    <div className="grid">
      <div className="loi-hero-block">
        <LoiHero loi={loi}><LoiCredit loi={loi} game={game} /></LoiHero>
        <div className="loi-hero-sub mono dim">
          {starts > game.month && `starts ${monthLabel(starts)}, when the current lease ends, `}to {monthLabel(starts + loi.termM + (loi.freeM ?? 0))}{(loi.freeM ?? 0) > 0 ? `, ${monthsFree(loi.freeM)} free` : ""}, {usd(annual)}/yr
          {loi.kind === "expansion" && (
            <>, <Gloss term="coterminous">coterminous with current lease</Gloss></>
          )}
        </div>
      </div>
      {now?.size && <Row k="Current space" v={now.size} strong bad={now.back > 0} />}
      {prevRent !== undefined && (
        <Row
          k="Current rent"
          v={`$${prevRent.toFixed(2)}/sf, ${isFinal ? "final offer" : "offer"} $${said.toFixed(2)} (${pctSigned(said / prevRent - 1, 0)})`}
          strong
          bad={said < prevRent}
        />
      )}
      {isFinal && loi.askedRentPsf !== undefined && (
        <>
          <Row
            k="Your counter"
            v={[`$${loi.askedRentPsf.toFixed(2)}/sf`,
              loi.askedTiPsf !== undefined ? `TI $${loi.askedTiPsf}/sf` : "",
              loi.askedFreeM ? free(loi.askedFreeM) : "",
              loi.askedBumpPct !== undefined ? rises(loi.askedBumpPct) : "",
              /* Only when the term was on the table. A save taken mid-
                 negotiation can carry no opener at all, hence the fallback. */
              termAsked ? yearsWord(loi.askedTermM!) : ""].filter(Boolean).join(", ")}
            strong
          />
          <Row
            k="Final offer"
            v={[`$${(loi.counterRentPsf ?? loi.rentPsf).toFixed(2)}/sf`,
              loi.counterTiPsf !== undefined ? `TI $${loi.counterTiPsf}/sf` : "",
              (loi.counterFreeM ?? 0) > 0 ? free(loi.counterFreeM!) : "",
              rises(loi.counterBumpPct ?? bump),
              termAsked ? yearsWord(loi.termM) : ""].filter(Boolean).join(", ")}
            strong
          />
          {held && <Row k="Against their first offer" v="Worth no more to you. They will not go higher." />}
          {loi.counterWhy && <Row k="Why" v={loi.counterWhy} />}
        </>
      )}
      {/* THE DECISION FIRST, THE TERMS FOLDED. This is the card the game shows
          most — 29 of 34 cards in a measured eight-year run — and it printed
          nine rows of terms every time. What decides a letter is the rent,
          what it nets against the market, the cheque, and the clock; those
          lead. The rest folds under a line that still says the gist, and a
          gross lease — every expense yours — never folds. */}
      {!isFinal && prevRent === undefined && <Row k="Rent" v={`$${loi.rentPsf.toFixed(2)}/sf`} strong />}
      <Row
        k={<Gloss term="net effective">Net effective</Gloss>}
        v={`$${r.ne.toFixed(2)}/sf, ${vsMarketWords(r.vsMkt)} net effective ($${r.market.toFixed(2)})`}
        strong
        bad={r.vsMkt < -0.1}
      />
      {left > 0 && <Row k="Leaves unleasable" v={`${sf(left)}, ${Math.round((left / rentable) * 100)}% of the space`} title="Under the building's smallest suite, so no tenant can take it." bad />}
      {/* THE CHEQUE; the lines that add up to it are in the fold. */}
      <Row
        k={loi.kind === "prelease" ? "Cost" : "Cash to sign"}
        v={loi.kind === "prelease" ? `${signingWords(loi, r.bill)}`
          : r.bill.fund ? "$0, paid by the fund"
            : r.bill.now < 0 ? `$0, you receive ${usd(-r.bill.now)}`
              : usd(r.bill.now) + (funds.ok ? "" : ` · short ${usd(funds.short)}`)}
        bad={!funds.ok} strong
      />
      {r.bill.later > 0 && <Row k="Commission later" v={`${usd(r.bill.later)}, owed`} title={BILL_HELP.Commission} />}
      {could && (<>
        {/* A RANGE, for a landlord cannot see its books: the top alone read as what a counter would get, and five of six came back at the first
            offer. Counted in engine-rs tests/renewal_bargaining.rs. */}
        {!isFinal && (could.market + could.moving > r.ne
          ? <Row k="What they might pay" v={`$${r.ne.toFixed(2)} to ~$${(could.market + could.moving).toFixed(2)}/sf net effective. 4 in 10 pay no more than their offer, 1 in 5 pays the top`}
            title="From this offer to market rent plus the usual cost of a move in their trade. Ask a little over what they can pay and they come back with their most. Ask far over it and their first offer comes back, or they leave." />
          : <Row k="What they might pay" v="This offer is already over market rent plus the cost of a move" />)}
      </>)}
      {now && <Row k="If they leave" v={now.leaves} title="Work on the space before it can be leased again, at today's costs. Paid when the lease ends." />}
      {/* TWO LETTERS, ONE SPACE: only one can sign, and a counter to one brings the other's answer forward. */}
      {rivals.length > 0 && <Row k="Same space wanted by" v={rivals.map((l) => `${l.name}${l.awaitM !== undefined ? ", has your counter" : ""}`).join("; ")} strong />}
      {/* "Answer by Jan 2008" in January read like a date, not a deadline. */}
      <Row k="Answer by" v={monthLabel(loi.expiresM - 1) + (loi.expiresM - 1 <= game.month ? ", this month" : loi.expiresM - 2 === game.month ? ", next month" : "")} bad={loi.expiresM - 1 <= game.month} />
      {recov === "gross" && <Row k="OpEx" v="Full gross, landlord pays all" bad />}
      <details className="loi-terms-fold">
        <summary>
          <span className="loi-terms-label">Terms</span>
          <span className="mono">{[
            !isFinal ? rises(bump) : null,
            recov === "nnn" ? "NNN" : recov === "base" ? "base-year stop" : "full gross",
            loi.tiPsf > 0 ? `$${loi.tiPsf}/sf TI` : "no TI",
            free(loi.freeM),
          ].filter(Boolean).join(", ")}</span>
        </summary>
        <div className="grid">
      {billLines(loi, r.bill).map(([k, n]) => (
        <Row key={k} k={k} title={BILL_HELP[k]}
          v={usd(n) + (k === "Commission" && feeRate ? `, ${Math.round(feeRate * 100)}% of rent` : "")} />
      ))}
      {/* What the leasing broker's 6% bought on this letter: the terms before and after its bargaining (leasingmonth.rs). */}
      {loi.tourRead?.bid != null && loi.tourRead.firstBid != null && loi.tourRead.bid > loi.tourRead.firstBid && (
        <Row k="Gained by broker" v={`+$${((loi.tourRead.bid - loi.tourRead.firstBid) * loi.tourRead.post).toFixed(2)}/sf net effective, included`} />
      )}
        {could && <>
        <Row k="Other space their size" v={could.places > 0 ? `${could.places} building${could.places === 1 ? "" : "s"}, from $${(could.from ?? 0).toFixed(2)}/sf net` : "None in this city"} />
        <Row k="Moving would cost them" v={`~$${could.moving.toFixed(2)}/sf a year`} title="Usual for their trade: build-out before the old one wears out, and the removal or lost sales, over the lease." />
        </>}
        {!isFinal && <Row k="Annual increase" v={bumpWord(bump)} />}
        {recov !== "gross" && (
          <Row
            k="OpEx"
            v={recov === "nnn" ? "NNN, tenant pays all" : "Base-year stop, tenant pays increases"}
          />
        )}
        {!isFinal && Math.abs(firstNe - r.ne) > 0.01 && (
          <Row k="First offer, net effective" v={`$${firstNe.toFixed(2)}/sf`} />
        )}
        {/* A deep package past the most free rent a lease carries comes off
            the face (engine tenantMarket.ts leaseShape): a face under the
            market with free rent at that ceiling is the package, not a
            lowball — the net effective line above is what it is worth. */}
        {(() => {
          const ceil = freeCeilM(loi.termM, loi.use ?? "office");
          const faceCut = loi.freeM > 0 && loi.freeM >= ceil && loi.rentPsf < ask;
          return (
            <Row
              k="Rent vs asking"
              v={`${pctSigned(loi.rentPsf / ask - 1, 0)}${faceCut ? `, free rent at its ${ceil} mo limit` : ""}`}
              bad={!faceCut && loi.rentPsf < ask * 0.9}
            />
          );
        })()}
        <Row k="TI" v={loi.tiPsf > 0 ? `$${loi.tiPsf}/sf, ${usd(loi.tiPsf * loi.sf)}` : "None"} title={BILL_HELP.TI} />
        <Row k="Free rent" v={monthsFree(loi.freeM)} />
        </div>
      </details>
    </div>
  );
}
