// THE LETTER ON THE DESK — one counter UI, used by the interrupt modal and
// the Deals page. Two copies of the same sliders drifted the last time the
// engine grew a knob the player could not see on both surfaces; this file is
// the single desk.
import { useState, type ReactNode } from "react";
import Slider from "@/ui/Slider";
import type { GameState, LOI } from "@/shared/engineTypes";
import { CREDIT_LABEL, monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { marketRentFor } from "@/iface/gen/leasing";
import type { RentBasis } from "@/shared/types/engine/leasing";
import { dominantUse } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { bumpOf, loiSigningBill, loiSigningCash, netEffectivePsf, ownerEffectivePsf, termBandM, termPushBands, letterView } from "@/iface/gen/leasing";
import { locAvailable } from "@/iface/gen/credit";
import { DEFAULT_BUMP_PCT } from "@/shared/leasing";
import { freeCeilM } from "@/iface/gen/tenantMarket";
import { usd, sf, pctSigned } from "@/ui/format";
import { Row } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
import { CREDIT_WORDS } from "@/ui/advisor";
import { useNativeReads } from "@/state/nativeReads";

export function loiMarketPsf(
  game: GameState, parcels: ParcelTable, loi: LOI, basis: RentBasis = "face",
): number {
  // a pre-lease is priced as the building it will be (the lot is still a frame)
  const view = loi.kind === "prelease" ? letterView(game, parcels, loi) : null;
  const rec = view?.rec ?? resolveRec(parcels, game, loi.bbl);
  const h = view?.h ?? game.holdings[loi.bbl];
  if (!rec || !h) return loi.rentPsf;
  // A letter is written at a face rent, so its market is face by default;
  // its net effective is read against the effective market (playtest M7).
  return marketRentFor(game.econ, rec, h, loi.use ?? dominantUse(rec), basis);
}

/**
 * ONE READ OF A LETTER for every screen that prints one (card, pop-up, counter, desk list, rent roll): its rent after
 * free months and fit-out, the market measured the same way, and the cash that signing it takes.
 */
export function letterRead(game: GameState, parcels: ParcelTable, loi: LOI) {
  const market = loiMarketPsf(game, parcels, loi, "effective");
  const ne = ownerEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bumpOf(loi));
  return { market, ne, vsMkt: market > 0 ? ne / market - 1 : 0, bill: loiSigningBill(game, loi) };
}

/** "7% over market", "at market", "5% under market". */
export function vsMarketWords(vs: number): string {
  const n = Math.round(vs * 100);
  return n === 0 ? "at market" : `${Math.abs(n)}% ${n > 0 ? "over" : "under"} market`;
}

/** What signing takes today, in words: "$6,935 to sign", "$0 to sign, $10K commission later". */
export function signingWords(loi: LOI, bill: ReturnType<typeof loiSigningBill>): string {
  if (loi.kind === "prelease") return `${usd(bill.fitOut + bill.commission)} when it opens${loi.deliverM !== undefined ? `, ${monthLabel(loi.deliverM)}` : ""}`;
  if (bill.fund) return "the fund pays to sign";
  return `${bill.now <= -0.5 ? `you receive ${usd(-bill.now)} at signing` : `${usd(Math.max(0, bill.now))} to sign`}${bill.later > 0 ? `, ${usd(bill.later)} commission later` : ""}`;
}

/** The lines that add up to what signing takes today, name and amount; money that comes in is below zero. */
function billLines(loi: LOI, bill: ReturnType<typeof loiSigningBill>): [string, number][] {
  const yours = loi.kind !== "prelease" && !bill.fund;
  const lines: [string, number][] = [
    ["Fit-out", bill.fitOut],
    ["Dividing wall", bill.wall],
    ["Commission", bill.commission - bill.later],
    [bill.deposit < 0 ? "Deposit returned" : "Deposit received", yours ? -bill.deposit : 0],
    ["Paid by others", yours ? -bill.others : 0],
  ];
  return lines.filter(([, n]) => n !== 0);
}

/** What each line of the bill is, on hover. */
const BILL_HELP: Record<string, string> = {
  "Fit-out": "Work on the tenant's space that you pay for (tenant improvements, TI).",
  "Dividing wall": "They take part of an empty floor, so a wall has to be built to divide it off.",
  Commission: "The brokers' fee for this lease, a share of the rent over its whole term. Paid once.",
  "Deposit received": "The tenant leaves this with you as security. You give it back when the lease ends.",
  "Deposit returned": "The rent is lower than before, so part of the deposit you hold goes back to the tenant.",
  "Paid by others": "Paid by the lender's lease-up reserve or by your partner in the building.",
};

interface SigningFunds { short: number; line: number; ok: boolean; belowZero: boolean; counterHelps: boolean }
/**
 * CAN YOU SIGN THIS LETTER TODAY, by the engine's own test (month/respond.rs
 * `sign`): the fit-out and the wall less the deposit, from cash and then from
 * the line of credit. The broker's commission never stops a signing; it is owed.
 */
export function signingFunds(game: GameState, parcels: ParcelTable, loi: LOI): SigningFunds {
  const h = game.holdings[loi.bbl];
  if (loi.kind === "prelease" || h?.fundOwned) return { short: 0, line: 0, ok: true, belowZero: false, counterHelps: false };
  const need = Math.max(0, loiSigningCash(loi) - Math.max(0, h?.loan?.leaseUpRoom ?? 0));
  const short = Math.max(0, Math.ceil((need - game.cash) / 1000) * 1000);
  const line = short > 0 ? locAvailable(game, parcels) : 0;
  const canCounter = !loi.countered && loi.stage !== "countered";
  return { short, line, ok: short <= line, belowZero: game.cash < 0,
    counterHelps: canCounter && loi.tiPsf > 0 && short - loi.tiPsf * loi.sf <= line };
}
/** Why a letter cannot be signed, and the way round it that needs no cash. */
export function cannotSign(f: SigningFunds): string {
  return `${f.belowZero ? `Your cash is below zero: you need ${usd(f.short)} more to sign.` : `Short ${usd(f.short)}.`} Your line of credit has ${usd(f.line)}. ${f.counterHelps ? "Counter with no fit-out and the tenant pays for it." : "Raise cash first."}`;
}

export function loiTiCap(loi: LOI, market: number): number {
  const years = Math.max(1, loi.termM / 12);
  // Always room to offer some fit-out — even on a letter that asked for none —
  // because buying face rent with capital is a real landlord move.
  const floor = Math.round(market * 0.35 * years);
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
  // Build a view of the opener so TI delta is zeroed (open vs open).
  const view = { ...loi, tiPsf: ti, openTiPsf: ti, freeM: free, bumpPct: bump, openBumpPct: bump };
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
      <span className="loi-hero-term">{yrLabel}-year term</span>
      {moved && <span className="loi-hero-sep dim"> · they asked {(openTerm / 12).toFixed(openTerm % 12 ? 1 : 0)}</span>}
      {children}
    </div>
  );
}

/** The firm behind a letter: the letter's own, or the sitting tenant's on a renewal or an expansion. A pre-lease's
 *  company has no books in the town until it moves in. */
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
          title={fid === undefined ? "This company has no books in town yet" : `See ${loi.name}'s sales, costs and debts`}
          onClick={() => useStore.getState().openBiz(fid!, true)}>
          See financials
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

/** "8 years", "7.9 years", "1 year". */
const yearsWord = (m: number) => { const y = m % 12 ? (m / 12).toFixed(1) : String(m / 12); return `${y} year${y === "1" ? "" : "s"}`; };
const bumpWord = (p: number) => `${+p.toFixed(2)}%${Math.abs(p - DEFAULT_BUMP_PCT) < 0.01 ? " · the usual" : ` · the usual is ${DEFAULT_BUMP_PCT}%`}`;
const monthsFree = (m: number) => (m > 0 ? `${m} month${m === 1 ? "" : "s"}` : "none");

type Mark = { at: number; label: string };
/** The first mark, and the second only where the two labels do not print over each other (a letter is about 1% of the dial). */
const marksApart = (marks: Mark[], min: number, max: number): Mark[] => marks.filter((m, i) => i === 0
  || Math.abs(m.at - marks[0].at) / Math.max(1e-9, max - min) * 100 > (m.label.length + marks[0].label.length) + 4);

/**
 * Sliders and what they come to. Parent owns Sign / Decline / Decide later;
 * this owns the counter draft and Send counter / Best & final / Back. Until a
 * dial moves the draft is their own letter, so the button is Sign, not a dead
 * Send counter.
 */
export function LoiCounterDraft({
  loi, market, sign, onSend, onBack, initial,
}: {
  loi: LOI;
  /** The market's asking rent for this space: the rent dial reads against it, face against face. */
  market: number;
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
  const [cRent, setCRent] = useState(+(initial?.rentPsf ?? loi.rentPsf).toFixed(2));
  const [cTi, setCTi] = useState(initial?.tiPsf ?? loi.tiPsf);
  const [cFree, setCFree] = useState(initial?.freeM ?? loi.freeM);
  const [cBump, setCBump] = useState(initial?.bumpPct ?? bumpOf(loi));
  const [cTerm, setCTerm] = useState(initial?.termM ?? loi.termM);
  const openTerm = loi.openTermM ?? loi.termM;
  // EVERYTHING ON THIS CARD IS STRUCK OVER THE TERM ON THE DIAL, not the term
  // they walked in with. The allowance cap, the free-rent cap, net effective and
  // the cash to sign all read `termM`: the commission scales with it, so pushing
  // a three-year tenant to ten roughly triples it.
  const view: LOI = { ...loi, termM: cTerm };
  const tiCap = loiTiCap(view, market);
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
  const funds = signingFunds(game, parcels, asked);
  // The tenant's own band — the same one the letter's term was drawn from, and
  // the same unit the engine scores the push in.
  const band = termBandM(loi.credit);
  const termMin = Math.max(12, Math.floor(Math.min(openTerm, band.loM) / 12) * 12 - 12);
  const termMax = Math.min(180, Math.max(Math.ceil(Math.max(openTerm, band.hiM) / 12) * 12 + 24, 120));
  const push = termPushBands(loi, cTerm);
  const rentMin = +(Math.min(loi.rentPsf, market) * 0.70).toFixed(2);
  const rentMax = +(Math.max(loi.rentPsf * 1.3, market * 1.2)).toFixed(2);
  const draft: Counter = { rentPsf: cRent, tiPsf: cTiC, freeM: cFreeC, bumpPct: cBump, termM: cTerm };
  const cost = signingWords(asked, yours.bill);
  // why no button but Back can be pressed
  const off = !funds.ok ? cannotSign(funds) : undefined;
  const costParts = billLines(asked, yours.bill).map(([k, n]) => `${k.toLowerCase()} ${usd(n)}`).join(", ");

  return (
    <div className="loi-counter">
      <Slider
        label="Your rent"
        value={cRent}
        min={rentMin}
        max={rentMax}
        step={0.25}
        onChange={setCRent}
        format={(v) => `$${v.toFixed(2)}/sf a year · ${pctSigned(v / market - 1, 0)} vs asking rents`}
        marks={marksApart([
          { at: loi.rentPsf, label: "their offer" },
          { at: +market.toFixed(2), label: "market ask" },
        ], rentMin, rentMax)}
        hint={loi.kind === "renewal"
          ? "A tenant who is already there accepts more over market than a new one."
          : "The further over market you ask, the less likely they are to accept."}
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
        format={(v) => yearsWord(v) + (v === openTerm ? " · as they asked" : v > openTerm ? " · longer than they asked" : " · shorter than they asked")}
        marks={marksApart([
          { at: openTerm, label: "they asked" },
          ...(band.hiM !== openTerm ? [{ at: band.hiM, label: "longest they want" }] : []),
        ], termMin, termMax)}
        hint={push > 1
          ? "Much longer than they want: they will probably not accept at any rent."
          : cTerm > band.hiM
            ? "Longer than they want: less likely to accept. Commission is paid on every year."
            : cTerm < openTerm
              ? "Shorter than they asked: fewer years to earn back your fit-out."
              : `Tenants like this want ${band.loM / 12} to ${band.hiM / 12} years. A longer lease costs more commission.`}
      />
      <Slider
        label="Fit-out you pay"
        value={cTiC}
        min={0}
        max={tiCap}
        step={1}
        onChange={setCTi}
        format={(v) => v > 0 ? `$${v}/sf · ${usd(v * loi.sf)} in all` : "none"}
        marks={marksApart([
          ...(loi.tiPsf > 0 ? [{ at: loi.tiPsf, label: "they asked" }] : [{ at: 0, label: "none" }]),
          ...(loi.tiPsf > 4 ? [{ at: Math.round(loi.tiPsf / 2), label: "half" }] : []),
        ], 0, tiCap)}
        hint="Work on their space, paid the day they sign. The less you pay, the more of the rent you keep."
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
          { at: loi.freeM, label: loi.freeM > 0 ? "they asked" : "none" },
        ]}
        hint="Months they pay no rent. Costs nothing on the day you sign."
      />
      <Slider
        label="Yearly rent increase"
        value={cBump}
        min={0}
        max={5}
        step={0.25}
        onChange={setCBump}
        format={bumpWord}
        marks={marksApart([
          { at: openBump, label: "their offer" },
          { at: DEFAULT_BUMP_PCT, label: "usual" },
        ], 0, 5)}
        hint="The rent goes up by this much every year, on top of the year before."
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
            title="The tenant pays for its own fit-out and the rent drops to make up for it. The deal is worth the same to them, so they are as likely to accept, and you pay less to sign."
            onClick={() => {
              const theirNe = openingNe(loi);
              let lo = 0.3 * cRent, hi = 2 * Math.max(cRent, market);
              for (let i = 0; i < 40; i++) {
                const mid = (lo + hi) / 2;
                if (netEffectivePsf(view, mid, 0, cFreeC, cBump) < theirNe) lo = mid; else hi = mid;
              }
              setCTi(0);
              setCRent(Math.floor(((lo + hi) / 2) * 4) / 4);
            }}
          >
            No fit-out, lower rent
          </button>
        </div>
      )}
      <div className="loi-ne">
        <div>
          You keep ${yours.ne.toFixed(2)}/sf a year after free rent and fit-out, {vsMarketWords(yours.vsMkt)}
          {Math.abs(theirs.ne - yours.ne) > 0.005 ? ` · their letter: $${theirs.ne.toFixed(2)}` : ""}
        </div>
        <div title={costParts ? `Made up of ${costParts}` : undefined}>
          {cost}
          {signingWords(loi, theirs.bill) !== cost ? ` · their letter: ${signingWords(loi, theirs.bill)}` : ""}
        </div>
      </div>
      {/* Sticky inside a card: the draft runs to ~970px, and Send sat below
          the card's fold behind five sliders. What a press does, or why it
          cannot be pressed, stays in view with it. */}
      <div className="btn-row counter-actions">
        <div className={"counter-note" + (funds.ok ? "" : " neg")}>
          {!funds.ok ? cannotSign(funds)
            : same ? "This is their offer. Sign it, or move a slider to counter."
              : <>One counter only. They may accept, make a final offer or walk away.{funds.short > 0 ? ` If they accept, ${usd(funds.short)} is drawn on your line of credit.` : ""}</>}
        </div>
        {same ? (
          <button type="button" className="btn btn-buy" disabled={!!off} title={off ?? sign.title} onClick={sign.go}>{sign.label}</button>
        ) : (<>
        <button
          type="button"
          className="btn btn-buy"
          disabled={!!off}
          title={off ?? `If they accept, the lease is signed at once: ${cost}. If not, they may send a final offer for you to sign or decline.`}
          onClick={() => onSend(draft)}
        >
          Send counter
        </button>
        <button
          type="button"
          className="btn"
          disabled={!!off}
          title={off ?? `Your last word: they accept or walk away, with no offer back. If they accept, the lease is signed at once: ${cost}.`}
          onClick={() => onSend({ ...draft, bestFinal: true })}
        >
          Best &amp; final
        </button>
        </>)}
        <button type="button" className="btn" data-esc onClick={onBack}>Back</button>
      </div>
    </div>
  );
}

/** Summary grid for the letter — opening terms, or the final conversation. */
export function LoiTermsGrid({
  loi, game, market, feeRate,
}: {
  loi: LOI;
  game: GameState;
  /** The market's asking rent for this space, face. */
  market: number;
  feeRate?: number;
}) {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[loi.bbl];
  const annual = loi.rentPsf * loi.sf;
  const r = letterRead(game, parcels, loi);
  const funds = signingFunds(game, parcels, loi);
  const prevRent = loi.kind === "renewal" && loi.tenantIdx !== undefined
    ? h?.tenants[loi.tenantIdx]?.rentPsf : undefined;
  const offer = loi.openRentPsf ?? loi.rentPsf;
  const isFinal = loi.stage === "countered";
  const bump = bumpOf(loi);
  const recov = loi.recovery ?? (loi.net ? "nnn" : "gross");
  // what their first letter was worth on the same scale, once either side has moved
  const opener: LOI = { ...loi, termM: loi.openTermM ?? loi.termM };
  const firstNe = ownerEffectivePsf(opener, offer, loi.openTiPsf ?? loi.tiPsf, loi.openFreeM ?? loi.freeM, loi.openBumpPct ?? bump);
  const rises = (p: number) => `rent rises ${+p.toFixed(2)}% a year`;
  const free = (m: number) => (m > 0 ? `${monthsFree(m)} free` : "no free rent");
  const termAsked = loi.askedTermM !== undefined && loi.askedTermM !== (loi.openTermM ?? loi.termM);

  return (
    <div className="grid">
      <div className="loi-hero-block">
        <LoiHero loi={loi}><LoiCredit loi={loi} game={game} /></LoiHero>
        <div className="loi-hero-sub mono dim">
          to {monthLabel(game.month + loi.termM + (loi.freeM ?? 0))}{(loi.freeM ?? 0) > 0 ? `, first ${loi.freeM === 1 ? "month" : monthsFree(loi.freeM)} free` : ""} · {usd(annual)} a year in rent
          {loi.kind === "expansion" && (
            <> · <Gloss term="coterminous">ends with their current lease</Gloss></>
          )}
        </div>
      </div>
      {prevRent !== undefined && (
        <Row
          k="Current rent"
          v={`$${prevRent.toFixed(2)}/sf now, they offer $${offer.toFixed(2)} (${pctSigned(offer / prevRent - 1, 0)})`}
          strong
          bad={offer < prevRent}
        />
      )}
      {isFinal && loi.askedRentPsf !== undefined && (
        <>
          <Row
            k="Your counter"
            v={[`$${loi.askedRentPsf.toFixed(2)}/sf`,
              loi.askedTiPsf !== undefined ? `fit-out $${loi.askedTiPsf}/sf` : "",
              loi.askedFreeM ? free(loi.askedFreeM) : "",
              loi.askedBumpPct !== undefined ? rises(loi.askedBumpPct) : "",
              /* Only when the term was on the table. A save taken mid-
                 negotiation can carry no opener at all, hence the fallback. */
              termAsked ? yearsWord(loi.askedTermM!) : ""].filter(Boolean).join(" · ")}
            strong
          />
          <Row
            k="Their final offer"
            v={[`$${(loi.counterRentPsf ?? loi.rentPsf).toFixed(2)}/sf`,
              loi.counterTiPsf !== undefined ? `fit-out $${loi.counterTiPsf}/sf` : "",
              (loi.counterFreeM ?? 0) > 0 ? free(loi.counterFreeM!) : "",
              rises(loi.counterBumpPct ?? bump),
              termAsked ? yearsWord(loi.termM) : ""].filter(Boolean).join(" · ")}
            strong
          />
        </>
      )}
      {/* THE DECISION FIRST, THE TERMS FOLDED. This is the card the game shows
          most — 29 of 34 cards in a measured eight-year run — and it printed
          nine rows of terms every time. What decides a letter is the rent,
          what it nets against the market, the cheque, and the clock; those
          lead. The rest folds under a line that still says the gist, and a
          gross lease — every expense yours — never folds. */}
      {!isFinal && <Row k="Rent" v={`$${loi.rentPsf.toFixed(2)}/sf a year`} strong />}
      <Row
        k={<Gloss term="net effective">Net effective</Gloss>}
        v={`$${r.ne.toFixed(2)}/sf, ${vsMarketWords(r.vsMkt)} ($${r.market.toFixed(2)})`}
        strong
        bad={r.vsMkt < -0.1}
      />
      {/* What the leasing broker's 6% bought on this letter: the terms before and after its bargaining (leasingmonth.rs). */}
      {loi.tourRead?.bid != null && loi.tourRead.firstBid != null && loi.tourRead.bid > loi.tourRead.firstBid && (
        <Row k="Your broker's bargaining" v={`+$${((loi.tourRead.bid - loi.tourRead.firstBid) * loi.tourRead.post).toFixed(2)}/sf a year over their first offer`}
          title="Worth this much a year after free rent and fit-out. It is already in these terms." />
      )}
      {/* THE CHEQUE, AND WHAT IT IS MADE OF: the lines under it add up to it. */}
      <Row
        k={loi.kind === "prelease" ? "To pay" : "Cash to sign"}
        v={loi.kind === "prelease" ? `nothing today, ${signingWords(loi, r.bill)}`
          : r.bill.fund ? "$0 from you, the fund pays"
            : r.bill.now < 0 ? `$0, you receive ${usd(-r.bill.now)}`
              : usd(r.bill.now) + (funds.ok ? "" : ` · short ${usd(funds.short)}`)}
        bad={!funds.ok} strong
      />
      {billLines(loi, r.bill).map(([k, n]) => (
        <Row key={k} k={k} title={BILL_HELP[k]}
          v={usd(n) + (k === "Commission" && feeRate ? ` · ${Math.round(feeRate * 100)}% of the rent, your leasing broker's fee` : "")} />
      ))}
      {r.bill.later > 0 && <Row k="Commission later" v={`${usd(r.bill.later)} · you are short of cash, so it is owed`} title={BILL_HELP.Commission} />}
      {/* "Answer by Jan 2008" in January read like a date, not a deadline. */}
      <Row k="Answer by" v={monthLabel(loi.expiresM - 1) + (loi.expiresM - 1 <= game.month ? " · this month" : loi.expiresM - 2 === game.month ? " · next month" : "")} bad={loi.expiresM - 1 <= game.month} />
      {recov === "gross" && <Row k="Running costs" v="you pay all of them (full gross)" bad />}
      <details className="loi-terms-fold">
        <summary>
          <span className="loi-terms-label">Terms</span>
          <span className="mono">{[
            !isFinal ? rises(bump) : null,
            recov === "nnn" ? "tenant pays running costs" : recov === "base" ? "tenant pays cost increases" : "you pay running costs",
            loi.tiPsf > 0 ? `$${loi.tiPsf}/sf fit-out` : "no fit-out",
            free(loi.freeM),
          ].filter(Boolean).join(" · ")}</span>
        </summary>
        <div className="grid">
        {!isFinal && <Row k="Yearly rent increase" v={bumpWord(bump)} />}
        {recov !== "gross" && (
          <Row
            k="Running costs"
            v={recov === "nnn" ? "tenant pays them, taxes too (triple net)" : "you pay the first year's level, the tenant pays any increase (base-year stop)"}
          />
        )}
        {!isFinal && Math.abs(firstNe - r.ne) > 0.01 && (
          <Row k="Net effective at first" v={`$${firstNe.toFixed(2)}/sf`} title="What their first letter was worth after free rent and fit-out." />
        )}
        {/* A deep package past the most free rent a lease carries comes off
            the face (engine tenantMarket.ts leaseShape): a face under the
            market with free rent at that ceiling is the package, not a
            lowball — the net effective line above is what it is worth. */}
        {(() => {
          const ceil = freeCeilM(loi.termM, loi.use ?? "office");
          const faceCut = loi.freeM > 0 && loi.freeM >= ceil && loi.rentPsf < market;
          return (
            <Row
              k="Rent vs asking rents"
              v={`${pctSigned(loi.rentPsf / market - 1, 0)}${faceCut ? ` · free rent is already at its ${ceil} month limit, so the rest of the deal comes off the rent` : ""}`}
              title="This rent against what other landlords ask for space like this, both before free rent and fit-out."
              bad={!faceCut && loi.rentPsf < market * 0.9}
            />
          );
        })()}
        <Row k="Fit-out you pay" v={loi.tiPsf > 0 ? `$${loi.tiPsf}/sf · ${usd(loi.tiPsf * loi.sf)}` : "none"} title={BILL_HELP["Fit-out"]} />
        <Row k="Free rent" v={monthsFree(loi.freeM)} />
        </div>
      </details>
    </div>
  );
}
