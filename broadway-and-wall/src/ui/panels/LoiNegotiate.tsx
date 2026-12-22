// THE LETTER ON THE DESK — one counter UI, used by the interrupt modal and
// the Deals page. Two copies of the same sliders drifted the last time the
// engine grew a knob the player could not see on both surfaces; this file is
// the single desk.
import { useState } from "react";
import Slider from "@/ui/Slider";
import type { GameState, LOI } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { marketRentFor } from "@/iface/gen/leasing";
import type { RentBasis } from "@/shared/types/engine/leasing";
import { dominantUse } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { bumpOf, loiSigningBill, loiSigningCost, loiSigningCash, depositAtSigning, netEffectivePsf, ownerEffectivePsf, termBandM, termPushBands, letterView } from "@/iface/gen/leasing";
import { DEFAULT_BUMP_PCT } from "@/shared/leasing";
import { freeCeilM } from "@/iface/gen/tenantMarket";
import { usd, sf, pctSigned } from "@/ui/format";
import { Row } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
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
export function LoiHero({ loi }: { loi: LOI }) {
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
      {moved && <span className="loi-hero-sep dim"> · asked {(openTerm / 12).toFixed(1)}</span>}
    </div>
  );
}

type Counter = {
  rentPsf: number; tiPsf: number; freeM: number; bumpPct: number;
  /** Months. The term is negotiable like the rest of it. */
  termM: number;
  bestFinal?: boolean;
};

/**
 * Sliders + the live NE readout. Parent owns Accept / Pass / Decide later;
 * this owns the counter draft and Send / Best&final / Back.
 */
export function LoiCounterDraft({
  loi, market, feeRate, fundShort,
  onSend, onBack, initial,
}: {
  loi: LOI;
  market: number;
  feeRate?: number;
  /** Whether signing draws the line — passed through to Send. */
  fundShort: boolean;
  onSend: (c: Counter) => void;
  onBack: () => void;
  /** Open the dials somewhere other than the default — "Counter to my terms". */
  initial?: { rentPsf?: number; tiPsf?: number; freeM?: number; bumpPct?: number; termM?: number };
}) {
  useNativeReads();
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
  // the cash to sign all read `termM` — `loiSigningCost` scales the commission
  // by termM/12, so pushing a three-year tenant to ten roughly triples the
  // cheque. Without this view the card would quote a deal the player cannot fund.
  const view: LOI = { ...loi, termM: cTerm };
  const tiCap = loiTiCap(view, market);
  const freeCap = loiFreeCap(view);
  // Both caps are functions of the term, so shortening the paper can put a dial
  // above its own ceiling. Read the clamped value everywhere — including what
  // Send hands over — rather than letting the card price a counter it would not
  // let you set.
  const cTiC = Math.min(cTi, tiCap);
  const cFreeC = Math.min(cFree, freeCap);
  const theirNe = openingNe(loi);
  const yourNe = netEffectivePsf(view, cRent, cTiC, cFreeC, cBump);
  const vsMkt = (yourNe / market - 1) * 100;
  // Signing cost follows the TI and the term on the dials — cutting fit-out or
  // stretching the paper has to show up in the cash line before you send, or
  // the player cannot learn the trade.
  const costNow = loiSigningCash({ ...view, tiPsf: cTiC, rentPsf: cRent, freeM: cFreeC }, feeRate);
  const pushy = vsMkt > 8;
  const soft = vsMkt < -2;
  const openBump = loi.openBumpPct ?? bumpOf(loi);
  // The tenant's own band — the same one the letter's term was drawn from, and
  // the same unit the engine scores the push in.
  const band = termBandM(loi.credit);
  const termMin = Math.max(12, Math.floor(Math.min(openTerm, band.loM) / 12) * 12 - 12);
  const termMax = Math.min(180, Math.max(Math.ceil(Math.max(openTerm, band.hiM) / 12) * 12 + 24, 120));
  const push = termPushBands(loi, cTerm);
  const draft: Counter = { rentPsf: cRent, tiPsf: cTiC, freeM: cFreeC, bumpPct: cBump, termM: cTerm };

  return (
    <div className="loi-counter">
      <Slider
        label="Your rent"
        value={cRent}
        min={+(Math.min(loi.rentPsf, market) * 0.70).toFixed(2)}
        max={+(Math.max(loi.rentPsf * 1.3, market * 1.2)).toFixed(2)}
        step={0.25}
        onChange={setCRent}
        format={(v) => `$${v.toFixed(2)}/sf · ${((v / market - 1) * 100).toFixed(0)}% vs market`}
        marks={[
          { at: loi.rentPsf, label: "their offer" },
          { at: +market.toFixed(2), label: "market" },
        ]}
        hint={loi.kind === "renewal"
          ? "Renewals tolerate more above market."
          : "Judged against market rent."}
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
        format={(v) => `${(v / 12).toFixed(0)} years`
          + (Math.abs(v - openTerm) < 6
            ? " · as asked"
            : ` · ${push > 0 ? "+" : ""}${push.toFixed(1)}× their band`)}
        marks={[
          { at: openTerm, label: "asked" },
          ...(band.hiM !== openTerm ? [{ at: band.hiM, label: "band max" }] : []),
        ]}
        hint={Math.abs(push) < 0.35
          ? `${CREDIT_LABEL[loi.credit]} credit band: ${(band.loM / 12).toFixed(0)}–${(band.hiM / 12).toFixed(0)} yrs · commission scales with term`
          : push > 0
            ? `${push.toFixed(1)} bands over · commission on ${(cTerm / 12).toFixed(0)} yrs`
            : `Shorter than asked · TI amortizes over fewer years`}
      />
      <Slider
        label="TI allowance"
        value={cTiC}
        min={0}
        max={tiCap}
        step={1}
        onChange={setCTi}
        format={(v) => v > 0 ? `$${v}/sf · ${usd(v * loi.sf)}` : "none"}
        marks={[
          ...(loi.tiPsf > 0 ? [{ at: loi.tiPsf, label: "asked" }] : [{ at: 0, label: "none" }]),
          ...(loi.tiPsf > 4 ? [{ at: Math.round(loi.tiPsf / 2), label: "half" }] : []),
        ]}
        hint="Less TI raises net effective"
      />
      <Slider
        label="Free rent"
        value={cFreeC}
        min={0}
        max={freeCap}
        step={1}
        onChange={setCFree}
        format={(v) => v > 0 ? `${v} months` : "none"}
        marks={[
          { at: loi.freeM, label: loi.freeM > 0 ? "asked" : "none" },
        ]}
        hint="Reduces net effective · no cash at signing"
      />
      <Slider
        label="Annual bump"
        value={cBump}
        min={0}
        max={5}
        step={0.25}
        onChange={setCBump}
        format={(v) => `${v.toFixed(2)}%/yr${Math.abs(v - DEFAULT_BUMP_PCT) < 0.01 ? " · market standard" : v > DEFAULT_BUMP_PCT ? " · steeper" : " · flatter"}`}
        marks={[
          { at: openBump, label: "offered" },
          { at: DEFAULT_BUMP_PCT, label: "2.5%" },
        ]}
        hint="Compounded annually · above 2.5% raises net effective"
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
            title="TI to zero · rent lowered to hold their net effective · cash = commission only"
            onClick={() => {
              let lo = 0.3 * cRent, hi = 2 * Math.max(cRent, market);
              for (let i = 0; i < 40; i++) {
                const mid = (lo + hi) / 2;
                if (netEffectivePsf(view, mid, 0, cFreeC, cBump) < theirNe) lo = mid; else hi = mid;
              }
              setCTi(0);
              setCRent(Math.floor(((lo + hi) / 2) * 4) / 4);
            }}
          >
            No TI · rent adjusted
          </button>
        </div>
      )}
      <div className={"loi-ne" + (pushy ? " neg" : soft ? "" : "")}>
        Your NE ${yourNe.toFixed(2)}/sf
        {" · "}
        {vsMkt >= 0 ? "+" : ""}{vsMkt.toFixed(0)}% vs market
        {Math.abs(theirNe - yourNe) > 0.05 ? ` · opening $${theirNe.toFixed(2)}` : ""}
        {" · "}
        cash to sign {usd(costNow)}
        {cTiC !== loi.tiPsf || cTerm !== loi.termM
          ? ` (was ${usd(loiSigningCost(loi, feeRate))})`
          : ""}
      </div>
      {/* Sticky inside a card: the draft runs to ~970px, and Send sat below
          the card's fold behind five sliders. */}
      <div className="btn-row counter-actions">
        <button
          type="button"
          className="btn btn-buy"
          onClick={() => onSend(draft)}
        >
          Send counter
        </button>
        <button
          type="button"
          className="btn"
          title="Final offer · they accept or walk"
          onClick={() => onSend({ ...draft, bestFinal: true })}
        >
          Best &amp; final
        </button>
        <button type="button" className="btn" data-esc onClick={onBack}>Back</button>
      </div>
      {fundShort && (
        <div className="hint dim">Shortfall drawn on the line.</div>
      )}
    </div>
  );
}

/** Summary grid for the letter — opening terms, or the final conversation. */
export function LoiTermsGrid({
  loi, game, market, feeRate,
}: {
  loi: LOI;
  game: GameState;
  market: number;
  feeRate?: number;
}) {
  useNativeReads();
  const h = game.holdings[loi.bbl];
  const annual = loi.rentPsf * loi.sf;
  const cost = loiSigningCash(loi, feeRate);
  const dep = depositAtSigning(loi);
  const prevRent = loi.kind === "renewal" && loi.tenantIdx !== undefined
    ? h?.tenants[loi.tenantIdx]?.rentPsf : undefined;
  const isFinal = loi.stage === "countered";
  const theirNe = openingNe(loi);
  const nowNe = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bumpOf(loi));
  // the face market over the face-to-effective gross-up of this letter's use: the same effective market the building reads
  const parcelsNow = useStore.getState().parcels;
  const effMkt = parcelsNow ? loiMarketPsf(game, parcelsNow, loi, "effective") : market;
  const bump = bumpOf(loi);
  const recov = loi.recovery ?? (loi.net ? "nnn" : "gross");

  return (
    <div className="grid">
      <div className="loi-hero-block">
        <LoiHero loi={loi} />
        <div className="loi-hero-sub mono dim">
          through {monthLabel(game.month + loi.termM + (loi.freeM ?? 0))}{(loi.freeM ?? 0) > 0 ? ` (incl. ${loi.freeM} mo free)` : ""} · {usd(annual)}/yr face rent
          {loi.kind === "expansion" && (
            <> · <Gloss term="coterminous">coterminous</Gloss> with current lease</>
          )}
        </div>
      </div>
      {prevRent !== undefined && (
        <Row
          k="Current rent"
          v={`$${prevRent.toFixed(2)}/sf → offer $${(loi.openRentPsf ?? loi.rentPsf).toFixed(2)} (${pctSigned(((loi.openRentPsf ?? loi.rentPsf) / prevRent) - 1)})`}
          strong
          bad={(loi.openRentPsf ?? loi.rentPsf) < prevRent}
        />
      )}
      {isFinal && loi.askedRentPsf !== undefined && (
        <>
          <Row
            k="Your counter"
            v={`$${loi.askedRentPsf.toFixed(2)}/sf`
              + (loi.askedTiPsf !== undefined ? ` · TI $${loi.askedTiPsf}` : "")
              + (loi.askedFreeM ? ` · ${loi.askedFreeM}\u00a0mo\u00a0free` : "")
              + (loi.askedBumpPct !== undefined ? ` · ${loi.askedBumpPct.toFixed(2)}%/yr` : "")
              /* Only when the term was on the table. A save taken mid-
                 negotiation can carry no opener at all, hence the fallback. */
              + (loi.askedTermM !== undefined && loi.askedTermM !== (loi.openTermM ?? loi.termM)
                ? ` · ${(loi.askedTermM / 12).toFixed(1)} yrs`
                : "")}
            strong
          />
          <Row
            k="Final"
            v={`$${(loi.counterRentPsf ?? loi.rentPsf).toFixed(2)}/sf`
              + (loi.counterTiPsf !== undefined ? ` · TI $${loi.counterTiPsf}` : "")
              + ((loi.counterFreeM ?? 0) > 0 ? ` · ${loi.counterFreeM}\u00a0mo\u00a0free` : "")
              + (loi.counterBumpPct !== undefined ? ` · ${loi.counterBumpPct.toFixed(2)}%/yr` : ` · ${bump.toFixed(2)}%/yr`)
              + (loi.askedTermM !== undefined && loi.askedTermM !== (loi.openTermM ?? loi.termM)
                ? ` · ${(loi.termM / 12).toFixed(1)} yrs`
                : "")}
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
      {!isFinal && <Row k="Rent" v={`$${loi.rentPsf.toFixed(2)}/sf`} strong />}
      <Row
        k={<Gloss term="net effective">Net effective</Gloss>}
        v={`$${nowNe.toFixed(2)}/sf · ${pctSigned(nowNe / effMkt - 1, 0)} vs market, effective ~$${effMkt.toFixed(2)}`}
        strong
        bad={nowNe < effMkt * 0.9}
      />
      <Row k="Cash to sign" v={usd(cost) + (dep > 0 ? ` · net of ${usd(dep)} deposit` : "")} bad={cost > game.cash} strong />
      <Row k="Leasing commission" v={`${usd(Math.max(0, loiSigningCost(loi, feeRate) - Math.round(loi.tiPsf * loi.sf)))}${cost > game.cash ? " · deferred: cash is short" : ""}`} />
      {/* "Answer by Jan 2008" in January read like a date, not a deadline. */}
      <Row k="Expires" v={monthLabel(loi.expiresM - 1) + (loi.expiresM - 1 <= game.month ? " · this month" : loi.expiresM - 2 === game.month ? " · next month" : "")} bad={loi.expiresM - 1 <= game.month} />
      {recov === "gross" && <Row k="Recovery" v="full gross (landlord pays all opex)" bad />}
      <details className="loi-terms-fold">
        <summary>
          <span className="loi-terms-label">Terms</span>
          <span className="mono">{[
            !isFinal ? `${bump.toFixed(2)}%/yr bump` : null,
            recov === "nnn" ? "triple net" : recov === "base" ? "base-year stop" : "gross",
            loi.tiPsf > 0 ? `TI $${loi.tiPsf}/sf` : "no TI",
            loi.freeM > 0 ? `${loi.freeM}\u00a0mo\u00a0free` : "no free rent",
          ].filter(Boolean).join(" · ")}</span>
        </summary>
        <div className="grid">
        {!isFinal && (
          <Row
            k="Annual bump"
            v={`${bump.toFixed(2)}%/yr${Math.abs(bump - DEFAULT_BUMP_PCT) < 0.01 ? " · market standard" : bump > DEFAULT_BUMP_PCT ? " · above standard" : " · below standard"}`}
          />
        )}
        <Row
          k="Recovery"
          v={(loi.recovery ?? (loi.net ? "nnn" : "gross")) === "nnn" ? "triple net (tenant pays opex and taxes)"
            : (loi.recovery ?? "gross") === "base" ? "base-year stop (landlord pays base-year opex)"
            : "full gross (landlord pays all opex)"}
          bad={(loi.recovery ?? (loi.net ? "nnn" : "gross")) === "gross"}
        />
        {!isFinal && Math.abs(theirNe - nowNe) > 0.01 && (
          <Row k="Opening NE" v={`$${theirNe.toFixed(2)}/sf`} />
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
              k="Face rent vs market, face"
              v={`${pctSigned(loi.rentPsf / market - 1)}${faceCut ? ` · face cut: free rent is at the ${ceil}-month most for a ${Math.round(loi.termM / 12 * 10) / 10}-year lease, so the rest of the package comes off the face` : ""}`}
              bad={!faceCut && loi.rentPsf < market * 0.9}
            />
          );
        })()}
        <Row k={<Gloss term="TI">TI allowance</Gloss>} v={loi.tiPsf > 0 ? `$${loi.tiPsf}/sf · ${usd(loi.tiPsf * loi.sf)}` : "none"} />
        <Row k="Free rent" v={loi.freeM > 0 ? `${loi.freeM} months` : "none"} />
        {h?.broker && (loi.kind === "new" || loi.kind === "prelease") && (
          <Row
            k="Exclusive broker fee"
            v={`6% of ${usd(annual * (loi.termM / 12))} base rent · ${usd(Math.round(annual * (loi.termM / 12) * 0.06))} (included above)`}
            /* An exclusive right to lease is paid on every lease signed while it
               holds the file. Signing it yourself moves who decides, not who is
               paid. */
            title="Owed on a new lease regardless of signer · replaces the tenant's broker's 4%; the house pays the tenant rep"
          />
        )}
        </div>
      </details>
    </div>
  );
}
