import { useState } from "react";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { lineCovenant, locRate, locAvailable, spendable, lineLender } from "@/iface/gen/credit";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { usd, usdExact, pct } from "@/ui/format";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { YourCash } from "@/ui/panels/BanksDesk";
import { Facts } from "@/ui/panels/BankProfile";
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
 * with the figure that bound.
 */
function lineBasis(game: GameState, parcels: ParcelTable): string {
  const c = lineCovenant(game, parcels);
  const z = c.sizes;
  if (c.binding === "receiver" || !z) return "Bank failure";
  if (c.binding === "bank") return "What the lender has left to lend you";
  if (c.binding === "leverage") return `Total debt: ${(c.lev * 100).toFixed(0)}% of ${usd(c.gav)} of assets, less ${usd(c.debt)} owed`;
  const more = `${z.land > 0 ? `, plus one third of ${usd(z.land)} of land` : ""}${Math.abs(z.appetite - 1) >= 0.005 ? `. The bank lends ${(z.appetite * 100).toFixed(0)}% of that` : ""}`;
  if (c.binding === "cash flow") return `Cash flow: ${usd(z.free)}/yr after debt service carries ${usd(z.free / (1.25 * z.rate))} at 1.25x interest${more}`;
  if (c.binding === "property equity") return `Property equity: one third of ${usd(z.equity)}${more}`;
  return `${(z.floorShare * 100).toFixed(0)}% of ${usd(z.equity + z.land)} of property equity`;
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
  // (the last December's, off the year end balance sheet)
  const was = (game.balanceHistory ?? []).filter((b) => b.m < game.month).at(-1);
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
  // sweep_loc_idle_cash), or above what a standing order keeps, and says nothing. Only a warning hangs on this sum, no figure.
  const month1 = Object.values(game.holdings).reduce((a, h) => a + (h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0), 0)
    + (((game.facility?.balance ?? 0) * (game.facility?.ratePct ?? 0)) + (balance + Math.min(amt, avail)) * rate) / 1200;
  const swept = game.cash + Math.min(amt, avail) > Math.max(month1, game.standing?.keep ?? 0);
  return (
    <div>
      <KeyFigures items={[
        { label: "Available", value: usd(avail), exact: usdExact(avail), note: `Limit ${usd(limit)}`, tone: limit <= 0 && "bad" },
        { label: "Drawn", value: usd(balance), exact: usdExact(balance), note: balance > 0 && `${usd((balance * rate) / 1200)}/mo interest`, tone: over > 1000 ? "bad" : balance > limit * 0.8 && balance > 0 && "warn" },
        { label: "Rate, floating", value: pct(rate) },
        // WHAT THE FIRM CAN ACTUALLY WRITE A CHEQUE FOR: the engine funds a need from cash and then the line
        { label: "Cash and line", value: usd(power.total), exact: usdExact(power.total) },
      ]} />
      {cov.binding === "receiver" && <div className="cap-note neg">Bank failed. No draws until the line is repaid and another bank writes a new one.</div>}
      {over > 1000 && <div className="cap-note neg">{usd(Math.round(over))} over the limit.{Object.keys(game.holdings).length ? " Repay from a sale or refinance." : ""}</div>}
      <div className="cap-note">Drawn automatically if cash runs out. Repaid at month end from cash above 1 mo of debt service.</div>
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
              { at: room, label: "Max" },
            ]}
            hint={amt > 0
              ? `${avail > 0 ? `Interest on ${usd(Math.min(amt, avail))}: ${usd((Math.min(amt, avail) * rate) / 100 / 12)}/mo.` : ""}${swept ? " Swept at month end." : ""}`.trim() || undefined
              : undefined}
          />
          <div className="btn-row">
            {/* "Draw $0" read as a bug. With nothing set the buttons name the
                action and wait; the amount joins the label once there is one. */}
            <button className="btn btn-buy" disabled={amt <= 0 || amt > avail} title={avail <= 0 ? undefined : amt > avail ? `Max draw ${usd(avail)}` : amt <= 0 ? "No amount set" : undefined} onClick={() => drawCredit(amt)}>
              {avail <= 0 ? "None available" : amt > 0 ? `Draw ${usd(Math.min(amt, avail))}` : "Draw"}
            </button>
            <button className="btn" disabled={canRepay <= 0 || amt <= 0} title={canRepay > 0 && amt <= 0 ? "No amount set" : undefined} onClick={() => repayCredit(Math.min(amt, canRepay))}>
              {balance <= 0 ? "Nothing to repay" : cash <= 0 ? "No cash to repay" : amt > 0 ? `Repay ${usd(Math.min(amt, canRepay))}` : "Repay"}
            </button>
          </div>
        </>
      ) : (
        <div className="dim">{balance > 0 ? "Fully drawn. No cash to repay." : "None available"}</div>
      )}
      <div className="cap-cols cap-gap">
        <Facts head="Terms" rows={[
          lineBank && ["Bank", `${lineBank.name}${lineBank.failedM !== undefined ? ", failed" : ""}`, lineBank.failedM !== undefined ? "neg" : ""],
          ["Total debt to assets", Number.isFinite(cov.leverage) ? `${(cov.leverage * 100).toFixed(0)}%, max ${(cov.lev * 100).toFixed(0)}%` : `Max ${(cov.lev * 100).toFixed(0)}%`, cov.leverage > cov.lev ? "neg" : ""],
          ["Limit set by", basis, "cap-wrap"],
          was && usd(was.locLim) !== usd(limit) && [`Limit, ${monthLabel(was.m)}`, usd(was.locLim)],
          cov.cut < 0.995 && cov.binding === "leverage" && ["Credit conditions", `Limit at ${(cov.cut * 100).toFixed(0)}% of normal`, "warn"],
          ["Interest paid to date", usd(game.loc?.interestPaid ?? 0)],
        ]} />
        <YourCash />
      </div>
      <SponsorRecord />
    </div>
  );
}
