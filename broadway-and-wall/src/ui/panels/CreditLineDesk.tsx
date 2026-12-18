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
 * with the figure that bound. Shared by the line's header and the top bar.
 */
export function lineBasis(game: GameState, parcels: ParcelTable): { short: string; long: string } {
  const c = lineCovenant(game, parcels);
  const z = c.sizes;
  const cutWord = c.cut < 0.995 ? `, ${(c.cut * 100).toFixed(0)}% of it extended in today's credit` : "";
  if (c.binding === "receiver" || !z) return { short: "the bank is in receivership", long: "The bank that wrote the line is in receivership: no new draws until the line is repaid and rewritten elsewhere." };
  if (c.binding === "leverage") return {
    short: `total debt ≤ ${(c.lev * 100).toFixed(0)}% of assets${c.cut < 0.995 ? ` · ${(c.cut * 100).toFixed(0)}% of the room extended` : ""}`,
    long: `Set by the leverage test: all debt may be ${(c.lev * 100).toFixed(0)}% of ${usd(c.gav)} of assets at the bank's annual review, less ${usd(c.debt)} of mortgages ahead of the line${cutWord}: ${usd(z.room)}. Income would carry ${usd(z.serviceable)}.`,
  };
  if (c.binding === "coverage") return {
    short: "what your income after the mortgages carries",
    long: `Set by the coverage test: the larger of what income after the mortgages carries at 1.25 times the line's interest and a third of the equity in your buildings, plus a third of your dirt: ${usd(z.serviceable)}. The leverage test alone would allow ${usd(z.room)}.`,
  };
  return {
    short: `the floor: ${(z.floorShare * 100).toFixed(0)}% of the equity in your deeds`,
    long: `Set by the bank's floor: ${(z.floorShare * 100).toFixed(0)}% of the equity in your deeds and dirt (${usd(z.floor)}), more than the coverage test's ${usd(z.serviceable)}. The floor is 30% when credit is open and 10% in the deepest crunch.`,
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
  const room = Math.max(avail, balance);
  return (
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="The line covers a shortfall automatically before it can sink the run. Idle cash above a month of debt service pays it back down the same month, and the moment a sale, refinance or portfolio close puts cash in the account.">
        Line of credit
      </div>
      <div className="stat-strip">
        <Big
          label={`Limit · ${basis.short}`}
          title={basis.long}
          value={usd(limit)}
          bad={limit <= 0}
        />
        <Big label="Leverage · all debt ÷ assets at review" title="The line's own covenant figure: every mortgage, mezz note, the facility and the line as drawn, over each deed's value at the bank's last annual review (a deed bought since counts at its mark). Capital's LTV reads this month's values of record."  value={Number.isFinite(cov.leverage) ? pct(cov.leverage * 100) : "—"} bad={cov.leverage > cov.lev} />
        <Big label="Drawn" value={usd(balance)} bad={balance > limit * 0.8} />
        <Big label="Available" value={usd(avail)} />
        {/* WHAT THE FIRM CAN ACTUALLY WRITE A CHEQUE FOR. Cash on its own was
            never the answer to "can I afford this" — the engine funds a need
            from cash and then the line, and the desks quote the same total. */}
        <Big label="Spending power · cash + line" value={usd(power.total)} />
        <Big label={`Rate · ${lineBank ? `${lineBank.name}${lineBank.failedM !== undefined ? " (receiver)" : ""}` : "the line"}`} value={pct(rate)} />
        <Big label="Interest paid" value={usd(game.loc?.interestPaid ?? 0)} />
      </div>
      <SponsorRecord />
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
              ? `${usd((Math.min(amt, room) * rate) / 100 / 12)}/mo interest`
              : undefined}
          />
          <div className="btn-row">
            {/* "Draw $0" read as a bug. With nothing set the buttons name the
                action and wait; the amount joins the label once there is one. */}
            <button className="btn btn-buy" disabled={amt <= 0 || amt > avail} title={amt > avail ? `The line has ${usd(avail)} undrawn` : amt <= 0 ? "Enter an amount" : undefined} onClick={() => drawCredit(amt)}>
              {amt > 0 ? `Draw ${usd(Math.min(amt, avail))}` : "Draw"}
            </button>
            <button className="btn" disabled={balance <= 0 || amt <= 0} title={balance <= 0 ? "Nothing drawn on the line" : amt <= 0 ? "Enter an amount" : undefined} onClick={() => repayCredit(amt)}>
              {amt > 0 && balance > 0 ? `Repay ${usd(Math.min(amt, balance))}` : "Repay"}
            </button>
          </div>
        </>
      ) : (
        <div className="dim" title={`No room under the covenant: every mortgage, mezz note and the facility already come to ${Number.isFinite(cov.leverage) ? pct(cov.leverage * 100) : "all"} of your assets against a ${(cov.lev * 100).toFixed(0)}% ceiling, or your income after the mortgages carries no more. Pay debt down or add equity and the bank will open the line.`}>None</div>
      )}
    </div>
  );
}
