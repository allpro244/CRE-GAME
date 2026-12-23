// WHO OWNS IT, SAID ONE WAY EVERYWHERE (FUND_SYSTEM_PLAN.md part 6): ● you, ◆ your fund, ◐ both. The shape carries it
// as well as the color, so it reads without color. Lists show the mark alone while everything you own is wholly
// yours, so a player with no fund never sees it.
import type { GameState, Holding } from "@/shared/engineTypes";

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
/** "Fund II": the live fund, counted after those already closed. */
export function fundName(game: GameState): string {
  const n = (game.fundHistory?.length ?? 0) + (game.fund && !game.fund.settled ? 1 : 0);
  return `Fund ${ROMAN[n] ?? n}`;
}
/** The name the next fund would raise under. */
export const nextFundName = (game: GameState): string => {
  const n = (game.fundHistory?.length ?? 0) + (game.fund && !game.fund.settled ? 1 : 0) + 1;
  return `Fund ${ROMAN[n] ?? n}`;
};
export const fundLive = (game: GameState): boolean => !!game.fund && !game.fund.settled;

export type OwnerKind = "you" | "fund" | "both";
export interface OwnerRead { kind: OwnerKind; /** the part that is not yours, 0 to 1 */ other: number; label: string; title: string }

/** Your fund's part of a building, 0 to 1. */
export const fundPart = (game: GameState, h: Holding): number => (fundLive(game) ? (h.fundOwned ? 1 : h.fundShare ?? 0) : 0);

/** Whose a building is. Undefined for one you have no part of. */
export function ownerOf(game: GameState, h: Holding | undefined | null): OwnerRead | undefined {
  if (!h) return undefined;
  const share = fundPart(game, h);
  const name = fundName(game);
  if (share >= 1) return { kind: "fund", other: 1, label: name, title: `${name} owns this building. Its costs come out of the fund and its income goes to it` };
  if (share > 0) return both(name, share, `${name} owns ${pc(share)} and you own ${pc(1 - share)}. Each pays and gets its own part`);
  if (game.syndications?.[h.bbl]) return { kind: "both", other: 0, label: "You and investors", title: "You own this building with outside investors" };
  if (h.jv) return both(h.jv.partner, h.jv.share, `${h.jv.partner} owns ${pc(h.jv.share)} and you own ${pc(1 - h.jv.share)}`);
  return { kind: "you", other: 0, label: "You", title: "You own this building" };
}
const pc = (x: number) => `${Math.round(x * 100)}%`;
const both = (name: string, share: number, title: string): OwnerRead =>
  ({ kind: "both", other: share, label: `${name} ${pc(share)} · You ${100 - Math.round(share * 100)}%`, title });

/** A figure on the whole building, said as whose it is: "your equity $4M", "Fund I's equity $4M", "equity $4M, yours $1.6M". */
export function ownedFigure(game: GameState, h: Holding, word: string, value: number, usd: (x: number) => string): string {
  const o = ownerOf(game, h);
  if (o?.kind === "fund") return `${o.label} ${word.toLowerCase()} ${usd(value)}`;
  if (o?.kind === "both" && o.other > 0) return `${word} ${usd(value)}, yours ${usd(value * (1 - o.other))}`;
  return `${word} ${usd(value)}`;
}

/** What a bill on this building is paid from, for a line that says what there is to pay it with. */
export function purseWords(game: GameState, bbl: string): string {
  const k = ownerOf(game, game.holdings[bbl]);
  return k?.kind === "fund" ? `${fundName(game)}, cash and uncalled` : k?.kind === "both" && k.other > 0 && fundLive(game) && !game.holdings[bbl]?.jv ? `${fundName(game)} and your cash and line` : "Cash and line of credit";
}

/** Whether the marks say anything yet: a live fund, or a building someone owns part of. */
export const ownersDiffer = (game: GameState): boolean =>
  fundLive(game) || Object.keys(game.syndications ?? {}).length > 0 || Object.values(game.holdings).some((h) => !!h.jv);

/** The mark itself. */
export function OwnerShape({ kind }: { kind: OwnerKind }) {
  return <i className={`own-i own-${kind}`} aria-hidden />;
}
/** The mark with its name, for a building's own page or card. */
export function OwnerName({ game, bbl }: { game: GameState; bbl: string }) {
  const o = ownerOf(game, game.holdings[bbl]);
  return o ? <span className="own-name" title={o.title}><OwnerShape kind={o.kind} />{o.label}</span> : null;
}
/** A list's mark on one building: the shape, its name on hover. Nothing while everything you own is wholly yours. */
export function OwnerMark({ game, bbl }: { game: GameState; bbl: string }) {
  const o = ownerOf(game, game.holdings[bbl]);
  return o && ownersDiffer(game) ? <span className="own-mark" title={o.title} aria-label={o.label}><OwnerShape kind={o.kind} /></span> : null;
}
