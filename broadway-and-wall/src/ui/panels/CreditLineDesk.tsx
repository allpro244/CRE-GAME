import { useState } from "react";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { lineCovenant, locRate, locAvailable, spendable, lineLender } from "@/iface/gen/credit";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { usd, pct } from "@/ui/format";
import { Big } from "@/ui/panels/shared";
import { SponsorRecord } from "@/ui/panels/SponsorRecord";
import { useNativeReads } from "@/state/nativeReads";

// The revolving line: what is left under the total-leverage covenant — every
// mortgage, the facility and the line within 60% of gross asset value
// (LOC_LTV) — and what income after the mortgages will carry; written by the
// firm's bank, priced off the short index and moving with that bank's appetite
// and the credit cycle (the label states today's ceiling, not a fixed share).
// It draws before a shortfall becomes insolvency, and idle cash sweeps against it.
/**
 * WHICH TEST SETS THE LINE (playtest M4): the header said "total debt ≤ 60% of
 * assets" whatever bound, so a line cut by its coverage test read as a
 * leverage figure that had not moved. The engine's own `binding`, in words,
 * with the figure that bound: `short` finishes "Limited by", `long` is a sentence. Shared with the top bar.
 */
export function lineBasis(game: GameState, parcels: ParcelTable): { short: string; long: string } {
  const c = lineCovenant(game, parcels);
  const z = c.sizes;
  const cutWord = c.cut < 0.995 ? ` The bank lends ${(c.cut * 100).toFixed(0)}% of that today because credit is tight.` : "";
  if (c.binding === "receiver" || !z) return { short: "your bank's failure", long: "Your bank has failed. You cannot draw until the line is repaid and another bank writes a new one." };
  if (c.binding === "leverage") return {
    short: `your debt: all of it must stay under ${(c.lev * 100).toFixed(0)}% of what you own`,
    long: `All your debt may be ${(c.lev * 100).toFixed(0)}% of what you own, ${usd(c.gav)} at the bank's yearly review. You already owe ${usd(c.debt)} on other loans.${cutWord} That leaves ${usd(z.room)}. Your income would carry ${usd(z.serviceable)}.`,
  };
  if (c.binding === "coverage") return {
    short: "your income after mortgage payments",
    long: `The bank lends what your income after mortgage payments can carry, 1.25 times the line's interest, or a third of what you own free of debt if that is more: ${usd(z.serviceable)}. Your debt alone would allow ${usd(z.room)}.`,
  };
  return {
    short: `your equity: ${(z.floorShare * 100).toFixed(0)}% of it`,
    long: `The bank lends at least ${(z.floorShare * 100).toFixed(0)}% of what your buildings and land are worth above their debt: ${usd(z.floor)}. Your income alone would carry ${usd(z.serviceable)}. This share is 30% when lending is easy and 10% in the worst slump.`,
  };
}

export function CreditLine() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const lineBank = lineLender(game);
  const { drawCredit, repayCredit } = useStore.getState();
  const cov = lineCovenant(game, parcels);
  const basis = lineBasis(game, parcels);
  const limit = cov.limit;
  const balance = game.loc?.balance ?? 0;
  // The engine's number, not a second copy of the subtraction: `locAvailable`
  // is what every refusal and every automatic draw is measured against, so a
  // panel that recomputes it can disagree with the button it is describing.
  const avail = locAvailable(game, parcels);
  const power = spendable(game, parcels);
  const rate = locRate(game);
  const [amt, setAmt] = useState(0);
  const cash = Math.max(0, Math.floor(game.cash));
  const canRepay = Math.min(balance, cash);
  const room = Math.max(avail, canRepay);
  const over = balance > 0 ? balance - limit : 0;
  // At month end the engine pays the line down with the cash above one month of loan payments (month/loc.rs
  // sweep_loc_idle_cash), and says nothing. Only a warning hangs on this sum, no figure.
  const month1 = Object.values(game.holdings).reduce((a, h) => a + (h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0), 0)
    + (((game.facility?.balance ?? 0) * (game.facility?.ratePct ?? 0)) + (balance + Math.min(amt, avail)) * rate) / 1200;
  const swept = game.cash + Math.min(amt, avail) > month1;
  return (
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="Money your bank lets you draw and repay at any time. If cash runs out, the line is drawn by itself. At month end, cash above one month of loan payments pays it back.">
        Line of credit
      </div>
      <div className="stat-strip">
        <Big
          label="Limit"
          title={basis.long}
          value={usd(limit)}
          bad={limit <= 0}
        />
        <Big label="Debt to assets" title={`All your debt over your buildings plus cash, at the bank's yearly review. It must stay under ${(cov.lev * 100).toFixed(0)}%.`} value={Number.isFinite(cov.leverage) ? `${(cov.leverage * 100).toFixed(0)}%` : "—"} bad={cov.leverage > cov.lev} />
        <Big label="Drawn" value={usd(balance)} bad={balance > limit * 0.8} />
        <Big label="Available" value={usd(avail)} />
        {/* WHAT THE FIRM CAN ACTUALLY WRITE A CHEQUE FOR. Cash on its own was
            never the answer to "can I afford this" — the engine funds a need
            from cash and then the line, and the desks quote the same total. */}
        <Big label="Cash and line" title="The most you can spend today." value={usd(power.total)} />
        <Big label="Rate" title={`A floating rate: it moves with short-term interest rates.${lineBank ? ` Your bank is ${lineBank.name}${lineBank.failedM !== undefined ? ", which has failed" : ""}.` : ""}`} value={pct(rate)} />
        <Big label="Interest paid" title="Since the start of the game." value={usd(game.loc?.interestPaid ?? 0)} />
      </div>
      {over > 1000
        ? <div className="hint neg">{usd(Math.round(over))} over the limit.{Object.keys(game.holdings).length ? " Sell a building or refinance one to repay it." : ""}</div>
        : <div className="hint" title={basis.long}>Limited by {basis.short}.</div>}
      {room > 0 ? (
        <>
          <Slider
            label="Amount"
            value={Math.min(amt, room)}
            min={0}
            max={Math.max(1, room)}
            step={Math.max(10_000, Math.round(room / 200))}
            onChange={setAmt}
            format={(v) => usd(v)}
            marks={[
              { at: Math.round(room * 0.25), label: "25%" },
              { at: Math.round(room * 0.5), label: "50%" },
              { at: room, label: "all" },
            ]}
            hint={amt > 0
              ? `${avail > 0 ? `Interest on ${usd(Math.min(amt, avail))}: ${usd((Math.min(amt, avail) * rate) / 100 / 12)} a month.` : ""}${swept ? " Spare cash repays the line at month end." : ""}`.trim() || undefined
              : undefined}
          />
          <div className="btn-row">
            {/* "Draw $0" read as a bug. With nothing set the buttons name the
                action and wait; the amount joins the label once there is one. */}
            <button className="btn btn-buy" disabled={amt <= 0 || amt > avail} title={avail <= 0 ? undefined : amt > avail ? `You can draw ${usd(avail)} more.` : amt <= 0 ? "Choose an amount first." : undefined} onClick={() => drawCredit(amt)}>
              {avail <= 0 ? "Nothing left to draw" : amt > 0 ? `Draw ${usd(Math.min(amt, avail))}` : "Draw"}
            </button>
            <button className="btn" disabled={canRepay <= 0 || amt <= 0} title={canRepay > 0 && amt <= 0 ? "Choose an amount first." : undefined} onClick={() => repayCredit(Math.min(amt, canRepay))}>
              {balance <= 0 ? "Nothing to repay" : cash <= 0 ? "No cash to repay with" : amt > 0 ? `Repay ${usd(Math.min(amt, canRepay))}` : "Repay"}
            </button>
          </div>
        </>
      ) : (
        <div className="dim">{balance > 0 ? "Nothing left to draw, and no cash to repay with." : "Nothing to draw today. Your bank lends more as your buildings earn more and owe less."}</div>
      )}
      <SponsorRecord />
    </div>
  );
}
