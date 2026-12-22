// THE EQUITY SPLIT ON A DEAL (coinvest, 2026-12). One control for every desk
// that buys or builds: the fund's share of the equity, the cheque each source
// writes, and the LPs' view of the allocation. The engine reads the same
// numbers (fund.ts fundSplitOf / splitCheques / fundEntitlement), so the
// desk cannot show a split the closing would refuse.
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import { fundSplitOf, splitCheques } from "@/iface/gen/fund";
import { fundableNow } from "@/iface/gen/credit";
import { usd } from "@/ui/format";
import { withReadStatus } from "@/iface/runtime";
import { useNativeReads } from "@/state/nativeReads";

/** True when the fund can take a share of a new deal: live and investing. */
export function splitOffered(game: GameState): boolean {
  const f = game.fund;
  return !!f && !f.settled && game.month <= f.investEndM;
}

export function FundSplit({ game: shown, parcels, equity, posted = 0, what = "deal" }: { game: GameState; parcels: ParcelTable; equity: number; posted?: number; what?: string }) {
  useNativeReads();
  // the buy page redraws only when its building changes, so the split listens for itself or the slider looks dead
  const game = useStore((s) => s.game) ?? shown;
  if (!splitOffered(game) || !(equity > 0)) return null;
  const split = fundSplitOf(game);
  const pct = Math.round(split * 100);
  const { value: sq, pending, placeholder } = withReadStatus(() => splitCheques(game, equity, split, fundableNow(game, parcels) + posted));
  const conflict = sq.entitled > 0 && split * equity < sq.entitled * equity - 1;
  const set = (v: number) => useStore.getState().setFundSplit(v);
  return (
    <div className="fund-split" style={{ margin: "6px 0" }}>
      <div className="btn-row" style={{ alignItems: "center", gap: 8 }}>
        <span className="hint" style={{ margin: 0, whiteSpace: "nowrap" }}>Fund {pct}% · You {100 - pct}%</span>
        <input type="range" min={0} max={100} step={5} value={pct} aria-label="Fund share of the equity"
          style={{ flex: 1, minWidth: 0 }}
          onChange={(e) => set(Number(e.target.value) / 100)} />
        <button type="button" className={"btn" + (pct === 100 ? " primary" : "")} onClick={() => set(1)}>All fund</button>
        <button type="button" className={"btn" + (pct === 0 ? " primary" : "")} onClick={() => set(0)}>All mine</button>
      </div>
      {pending || placeholder ? <div className="hint">Updating split…</div> : <div className="hint" style={{ margin: "2px 0" }}>
        {sq.fundPart > 0 && (
          <span style={sq.fundShort ? { color: "var(--bad, #c33)" } : undefined}>
            Fund {usd(sq.fundPart)}: {usd(sq.fromFundCash)} cash{sq.fundCall > 0 ? ` and ${usd(sq.fundCall)} called from investors` : ""}
            {sq.fundShort ? ", more than it has" : ""}
          </span>
        )}
        {sq.fundPart > 0 && sq.sponsorPart > 0 && " · "}
        {sq.sponsorPart > 0 && (
          <span style={sq.sponsorShort ? { color: "var(--bad, #c33)" } : undefined}>
            You {usd(Math.max(0, sq.sponsorPart - posted))} from cash and line{posted > 0 ? ", after your deposit" : ""}{sq.sponsorShort ? ", more than you have" : ""}
          </span>
        )}
        {posted > sq.sponsorPart && <span> · {usd(posted - sq.sponsorPart)} deposit returned to you</span>}
      </div>}
      {!pending && !placeholder && conflict && (
        <div className="hint" style={{ margin: "2px 0", color: "var(--warn, #b80)" }}>
          Your fund was raised to buy deals like this one and can pay for {Math.round(sq.entitled * 100)}% of this {what}.
          If it pays only {pct}%, investors see that you kept the deal for yourself, and your record with them falls.
        </div>
      )}
    </div>
  );
}
