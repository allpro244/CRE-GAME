// WHO GETS A PAYOUT, step by step (FUND_SYSTEM_PLAN.md step 5): the fund's cash through its waterfall, then the two
// sides. The same table on the sell screen, for a sale not made yet, and on the card of one that closed.
import type { ReactNode } from "react";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { waterfall, fundCanBuy } from "@/iface/gen/fund";
import { monthLabel } from "@/shared/types";
import { INCOME_TAX_RATE } from "@/shared/tax";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { closing } from "@/ui/saleClose";
import { usd } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import { OwnerShape, fundLive, fundName } from "@/ui/kit/Owner";

const pc = (x: number) => `${Math.round(x * 100)}%`;

/** What a payout of `amount` gives you: what the fund owes you, your part of the capital, and the promote. */
function sides(game: GameState, amount: number) {
  const f = game.fund!, back = Math.min(amount, Math.round(f.gpAdvance ?? 0)), w = waterfall(f, amount - back);
  return { back, w, you: back + w.toGpCoinvest + w.promote };
}

export function FundPayout({ game, sale = 0 }: { game: GameState; sale?: number }) {
  useNativeReads();
  const f = game.fund;
  if (!f || !fundLive(game)) return null;
  const amount = Math.round(Math.max(0, f.cash + sale));
  if (!(amount > 0)) return null;
  const { back, w, you } = sides(game, amount), rest = w.split + w.promote;
  const rows: [ReactNode, number][] = [
    ["Owed to you first", back],
    [<><Gloss term="preferred return">Pref</Gloss>, {pc(f.pref)}/yr</>, w.pref],
    ["Capital back", w.capital],
    [`${pc(1 - f.promote)} of profit, to the capital`, rest > 0 ? w.split : 0],
    [<>{pc(f.promote)} of profit, your <Gloss term="promote">promote</Gloss></>, w.promote],
  ];
  return (<>
    <table className="tb fund-payout">
      <thead><tr><th>{sale ? `If ${fundName(game)} distributes all cash` : `${fundName(game)} distribution`}</th><th className="n">{usd(amount)}</th></tr></thead>
      <tbody>
        {sale !== 0 && Math.abs(f.cash) >= 1 && <tr><td>Cash it holds now, included</td><td className="n">{usd(f.cash)}</td></tr>}
        {rows.filter(([, v]) => v >= 1).map(([k, v], i) => <tr key={i}><td>{k}</td><td className="n">{usd(v)}</td></tr>)}
      </tbody>
      <tfoot>
        <tr><td><OwnerShape kind="fund" /> Investors get</td><td className="n">{usd(amount - you)}</td></tr>
        <tr><td><OwnerShape kind="you" /> You get</td><td className="n">{usd(you)}</td></tr>
        {w.promote >= 1 && <tr><td>Your tax on the promote, {pc(INCOME_TAX_RATE)}, at year end</td><td className="n">{usd(-w.promote * INCOME_TAX_RATE)}</td></tr>}
      </tfoot>
    </table>
    {fundCanBuy(game) && <div className="pf-buy-small">{fundName(game)} can buy again with it until {monthLabel(f.investEndM)}.</div>}
  </>);
}

/** The same, for a building not sold yet. */
export function SalePayout({ game, parcels, h, price }: { game: GameState; parcels: ParcelTable; h: Holding; price: number }) {
  useNativeReads();
  const c = closing(game, parcels, h, price);
  return c.share > 0 ? <FundPayout game={game} sale={c.fund} /> : null;
}

export function PayoutButton({ game, done }: { game: GameState; done: () => void }) {
  useNativeReads();
  const x = Math.floor(game.fund?.cash ?? 0);
  if (!fundLive(game) || x < 1) return null;
  return <button type="button" className="btn" onClick={() => { useStore.getState().distributeFund(x); done(); }}>Distribute {usd(x)}, {usd(sides(game, x).you)} to you</button>;
}
