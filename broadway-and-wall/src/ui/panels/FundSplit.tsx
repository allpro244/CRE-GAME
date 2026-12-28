// WHO PAYS: one control on every deal (FUND_SYSTEM_PLAN.md part 6). On a purchase you pick your fund, both of you at
// the same price, or yourself; on a building somebody already owns its owner pays, and the control is locked. The
// engine reads the same numbers (fund.ts fundSplitOf / splitCheques), so the page cannot show a split the closing refuses.
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import { fundSplitOf, fundState, splitCheques } from "@/iface/gen/fund";
import { ownedHoldingValue } from "@/iface/gen/value";
import { spendable } from "@/iface/gen/credit";
import { usd } from "@/ui/format";
import { cashToClose } from "@/ui/afford";
import { monthLabel } from "@/shared/types";
import { withReadStatus } from "@/iface/runtime";
import { useNativeReads } from "@/state/nativeReads";
import { OwnerShape, fundLive, fundName, fundPart, ownerOf, type OwnerKind } from "@/ui/kit/Owner";
import { Gloss } from "@/ui/Glossary";

/** True when the fund can take a share of a new deal: live and still buying. */
export function splitOffered(game: GameState): boolean {
  return fundLive(game) && game.month <= game.fund!.investEndM;
}

/** What each side pays and has left. `due` is the money still to find, `fund` the part of it that is the fund's. */
function PayTable({ game, parcels, due, fund, share }: { game: GameState; parcels: ParcelTable; due: number; fund: number; share: number }) {
  const f = game.fund!, own = due - fund, sp = spendable(game, parcels);
  const cash = Math.max(0, f.cash), fromCash = Math.min(cash, Math.max(0, fund)), called = Math.max(0, fund - fromCash);
  const mine = Math.max(0, own), fromMine = Math.min(Math.max(0, sp.cash), mine), line = Math.max(0, mine - fromMine);
  // one side paying: its own words. Both: each row names the fund's source, then yours
  const word = (a: string, b: string) => (share >= 1 ? a : share > 0 ? `${a}, ${b.toLowerCase()}` : b);
  const rows: [string, number, number][] = [
    ["Pays now", fund, own],
    ["From cash", fromCash, fromMine],
    [word("Called from investors", "Credit line"), called, line],
    ["Cash left", cash - fromCash - Math.min(0, fund), Math.max(0, sp.cash) - fromMine - Math.min(0, own)],
    [word("Uncalled left", "Line left"), Math.max(0, f.uncalled) - called, sp.line - line],
  ];
  const cell = (v: number, k: string) => <td className={"n" + (v < 0 && k !== "Pays now" ? " pf-bad" : "")}>{usd(v)}</td>;
  return (
    <table className="tb who-pays">
      <thead><tr><th />
        {share > 0 && <th className="n"><OwnerShape kind="fund" /> {fundName(game)} {Math.round(share * 100)}%</th>}
        {share < 1 && <th className="n"><OwnerShape kind="you" /> You {100 - Math.round(share * 100)}%</th>}</tr></thead>
      <tbody>{rows.filter(([k, a, b]) => k === "Pays now" || k.endsWith("left") || (share > 0 && a > 0) || (share < 1 && b > 0)).map(([k, a, b]) => (
        <tr key={k}><td>{k}</td>{share > 0 && cell(a, k)}{share < 1 && cell(b, k)}</tr>
      ))}</tbody>
    </table>
  );
}

/**
 * WHY THE FUND MAY NOT CLOSE THIS, before the button is pressed. Its limits (engine-rs month/fundlimits.rs) were first said
 * by the refusal, with the deposit already paid: one deal's share of the fund, and its loans against its buildings.
 * `equity` is the whole deal's, `principal` its loan. Null when it may, and on a deal that is all yours.
 */
export function fundRefusal(game: GameState, parcels: ParcelTable, bbl: string, price: number, equity: number, principal: number): string | null {
  if (!splitOffered(game)) return null;
  const split = fundSplitOf(game, parcels, bbl, price);
  if (!(split > 0)) return null;
  const { room } = splitCheques(game, equity, split, 0, bbl), part = equity * split;
  if (room !== undefined && room !== null && part > room + 1) return `${fundName(game)} may put ${usd(room)} into this deal, not ${usd(part)}. Borrow more, or pay part yourself.`;
  const l = principal > 0 ? fundLoans(game, parcels, price, split) : null;
  if (!l) return null;
  const owed = l.owed + principal * split;
  return owed > l.most * l.worth + 1 ? `${fundName(game)}'s loans would be ${Math.round((100 * owed) / Math.max(1, l.worth))}% of its buildings' value, limit ${Math.round(l.most * 100)}%. Borrow less.` : null;
}
/** The fund's loans and its buildings' value with this one in, and the most the first may be of the second. */
function fundLoans(game: GameState, parcels: ParcelTable, price: number, split: number) {
  const most = fundState(game)?.limits?.find(([k]) => k === "loans")?.[2];
  if (!most) return null;
  let owed = 0, worth = price * split;
  for (const h of Object.values(game.holdings)) {
    const k = game.developments?.[h.bbl] ? 0 : fundPart(game, h);
    if (k > 0) { owed += k * ((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0)); worth += k * ownedHoldingValue(game, parcels, h); }
  }
  return { most, owed, worth };
}
/** The largest loan the fund's limit leaves for this deal; no limit on one that is all yours. */
export function fundLoanRoom(game: GameState, parcels: ParcelTable, bbl: string, price: number): number {
  const split = splitOffered(game) ? fundSplitOf(game, parcels, bbl, price) : 0, l = split > 0 ? fundLoans(game, parcels, price, split) : null;
  return l ? Math.max(0, l.most * l.worth - l.owed) / split : Infinity;
}

/** The share of the largest loan a page opens on: all of it, or what `room` leaves, by the slider's own steps. */
export const loanWithin = (full: number, room: number): number => (full > room ? Math.floor((room / full) * 50) / 50 : 1);

/** The choice on a purchase. `posted` is the deposit already paid, `fundPosted` the fund's part of it. */
export function FundChoice({ game: shown, parcels, bbl, price, equity, posted = 0, fundPosted = 0, brief }: { game: GameState; parcels: ParcelTable; bbl: string; price: number; equity: number; posted?: number; fundPosted?: number; brief?: boolean }) {
  useNativeReads();
  // the buy page redraws only when its building changes, so the choice listens for itself or the slider looks dead
  const game = useStore((s) => s.game) ?? shown;
  if (!fundLive(game) || !(equity > 0)) return null;
  const name = fundName(game), open = splitOffered(game);
  const split = open ? fundSplitOf(game, parcels, bbl, price) : 0;
  const pct = Math.round(split * 100);
  const { value: sq, pending, placeholder } = withReadStatus(() => splitCheques(game, equity, split, spendable(game, parcels).total + posted - fundPosted, bbl));
  const waiting = pending || placeholder;
  const have = Math.max(0, game.fund!.cash) + Math.max(0, game.fund!.uncalled) + fundPosted;
  const shut = !open ? `${name} stopped buying in ${monthLabel(game.fund!.investEndM)}` : null;
  const room = Math.min(have, sq.room ?? Infinity);   // its money, and what its limits leave this deal
  const noAll = shut ?? (sq.limit ? sq.limit.replace(/\.$/, "") : have < equity ? `${name} has ${usd(have)} of ${usd(equity)}` : null);
  const noPart = shut ?? (room < equity * 0.05 ? noAll : null);
  const set = (v: number) => useStore.getState().setFundPick(bbl, v);
  const kind: OwnerKind = pct >= 100 ? "fund" : pct > 0 ? "both" : "you";
  // the largest whole 5% the fund can pay for
  const most = Math.max(5, Math.min(95, Math.floor((room / equity) * 20) * 5));
  const lost = waiting ? 0 : sq.kept;
  const Pick = ({ k, label, off, v }: { k: OwnerKind; label: string; off: string | null; v: number }) => (
    <button type="button" className={"seg-btn" + (kind === k ? " on" : "")} aria-pressed={kind === k} disabled={!!off && kind !== k} title={off ?? undefined} onClick={() => set(v)}><OwnerShape kind={k} /> {label}</button>
  );
  return (
    <div className="who">
      <div className="tb-h">Who pays</div>
      <div className="seg who-seg" role="group" aria-label="Who pays">
        <Pick k="fund" label={name} off={noAll} v={1} />
        <Pick k="both" label="Both, same terms" off={noPart} v={Math.min(most, 50) / 100} />
        <Pick k="you" label="You" off={null} v={0} />
      </div>
      {shut && <div className="pf-buy-small">{shut}.</div>}
      {!shut && noAll && kind !== "fund" && <div className="pf-buy-small">{noAll}.</div>}
      {kind === "both" && (
        <input className="pf-range" type="range" min={5} max={most} step={5} value={pct} aria-label={`${name}'s share`} onChange={(e) => set(Number(e.target.value) / 100)} />
      )}
      {brief ? null : waiting ? <div className="pf-buy-small">Updating</div> : <>
        <PayTable game={game} parcels={parcels} due={equity - posted} fund={sq.fundPart - fundPosted} share={split} />
        {kind === "both" && <div className="pf-buy-small">Fixed at closing. Every later cost and dollar splits {pct}/{100 - pct}.</div>}
        {split >= 1 && posted > fundPosted && <div className="pf-buy-small">{name} repays your {usd(posted - fundPosted)} deposit.</div>}
      </>}
      {lost > 0 && <div className="pf-buy-small pf-warn">{name} could pay {Math.round(sq.entitled * 100)}%. Record with investors -{lost} {lost === 1 ? "point" : "points"}.</div>}
      {brief && kind === "both" && <div className="pf-buy-small">{name} {pct}% · You {100 - pct}%</div>}
      {!brief && kind !== "you" && <div className="pf-buy-small"><Gloss term="promote">Promote</Gloss> {Math.round(game.fund!.promote * 100)}% after {Math.round(game.fund!.pref * 100)}% <Gloss term="preferred return">pref</Gloss>.</div>}
    </div>
  );
}

/** The choice while a price is still being argued: it decides who pays the deposit the day a price is agreed. */
export function OfferPayer({ game, parcels, bbl, price }: { game: GameState; parcels: ParcelTable; bbl: string; price: number }) {
  useNativeReads();
  if (!splitOffered(game) || !(price > 0)) return null;
  const c = cashToClose(game, parcels, bbl, price);
  return <FundChoice game={game} parcels={parcels} bbl={bbl} price={price} equity={Math.max(0, Math.min(c.cash, c.loan ?? c.cash))} brief />;
}

/** The closing button's money, by who pays it. */
export function closeWords(game: GameState, split: number, equity: number, posted: number, fundPosted: number): string {
  const part = split >= 1 ? equity : Math.round(equity * split), fund = part - fundPosted, own = equity - part - (posted - fundPosted);
  return split >= 1 ? `${fundName(game)} pays ${usd(fund)}` : split > 0 ? `${fundName(game)} ${usd(fund)} + you ${usd(own)}` : `${usd(Math.max(0, equity - posted))} due`;
}

/** Who pays on a building somebody already owns: its owner, in the shares they own it. Nothing before you have a fund. */
export function OwnerPays({ game, parcels, bbl, due, what }: { game: GameState; parcels: ParcelTable; bbl: string; due: number; what: string }) {
  useNativeReads();
  const h = game.holdings[bbl], o = ownerOf(game, h);
  if (!h || !o || !fundLive(game) || h.jv || game.syndications?.[bbl] || !(due > 0)) return null;
  const share = fundPart(game, h);
  return (
    <div className="who">
      <div className="tb-h">Who pays</div>
      <div className="seg who-seg" role="group" aria-label="Who pays">
        {(["fund", "both", "you"] as const).map((k) => <button key={k} type="button" className={"seg-btn" + (o.kind === k ? " on" : "")} aria-pressed={o.kind === k} disabled={o.kind !== k}><OwnerShape kind={k} /> {k === "fund" ? fundName(game) : k === "both" ? "Both" : "You"}</button>)}
      </div>
      <div className="pf-buy-small">{o.kind === "you" ? "You own" : o.kind === "fund" ? `${o.label} owns` : "You both own"} this {what}.</div>
      <PayTable game={game} parcels={parcels} due={due} fund={share >= 1 ? due : Math.round(due * share)} share={share} />
    </div>
  );
}
