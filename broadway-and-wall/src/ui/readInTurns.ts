/**
 * A READING OF EVERY LOT IN THE CITY, A FEW MS AT A TIME. Some pages ask each of the city's lots for its record and its
 * land price, 200 to 500 ms at once in the largest city (cloud machine, 2026-12-22): done before the page is drawn, the
 * click that opened it shows nothing meanwhile, and the next click waits behind it.
 *
 * So the page is painted first and the lots are read after it, a click being answered between two turns. Until this
 * state's reading is in, `late` is true and `got` is the last one read, with the month it is of: the page shows it dimmed
 * and dated, or "…" where there is none. (Under Play on a slow PC a month can go before its lots are all read: the
 * figures then stay dated.)
 */
import { useEffect, useState } from "react";
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { ifaceAhead, nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { afterPaint } from "@/ui/afterPaint";

/** [K] One turn's work, ms: well inside a frame at 60 a second. */
const TURN_MS = 8;

export interface Reading<T> { got: T | null; late: boolean; asOf: number | null }

/** Each reading, kept as long as the first thing it was read from. */
const kept = new WeakMap<object, Map<string, { deps: readonly unknown[]; got: unknown }>>();
/** The newest of each, for the months after it. (Only its figures: what it was read from may be a whole state.) */
const last = new Map<string, { seed: number; month: number; got: unknown }>();
/** A save opened in the middle of a run (the store then holds no month before it): what was read last is another run's. */
useStore.subscribe((s, was) => { if (s.game !== was.game && !s.prevForDigest) last.clear(); });
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/** `read` yields between two lots and returns its figures; `deps` is what they are read from, where that is less than the
 *  whole state (a decision that changes none of it asks for no new reading). */
export function useReadInTurns<T>(name: string, game: GameState, read: () => Generator<void, T>, deps: readonly [object, ...unknown[]] = [game]): Reading<T> {
  const all = [...deps, nativeReadsVersion()];
  const [, drawAgain] = useState(0);
  const hit = kept.get(deps[0])?.get(name);
  const done = hit !== undefined && same(hit.deps, all);
  useEffect(() => {
    if (done) return;
    const work = read();
    let timer = 0, waits = 0;
    const turn = () => {
      // the engine answers for the game on the page and no other: this reading is dropped, and the next draw starts one on
      // the new game (a star leaves every one of `deps` as it was)
      if (useStore.getState().game !== game) return;
      // the next month's answers are already on the page and this month is about to go: reading it would bring it back whole
      if (ifaceAhead(game) && waits++ < 40) { timer = window.setTimeout(turn, 50); return; }
      const until = performance.now() + TURN_MS;
      do {
        const r = work.next();
        if (!r.done) continue;
        let m = kept.get(deps[0]);
        if (!m) kept.set(deps[0], m = new Map());
        m.set(name, { deps: all, got: r.value });
        last.set(name, { seed: game.seed, month: game.month, got: r.value });
        drawAgain((n) => n + 1);
        return;
      } while (performance.now() < until);
      timer = window.setTimeout(turn, 0);
    };
    const cancel = afterPaint(turn);
    return () => { cancel(); window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, name, done ? null : game, ...all]);
  if (done) return { got: hit.got as T, late: false, asOf: game.month };
  const newest = last.get(name);
  const was = newest && newest.seed === game.seed && newest.month <= game.month ? newest : null;
  return { got: (was?.got as T | undefined) ?? null, late: true, asOf: was?.month ?? null };
}
/** What a late reading says on hover. `what` in the plural: "land prices". */
export const lateTitle = (r: Reading<unknown>, what: string): string | undefined =>
  !r.late ? undefined : r.asOf !== null ? `As of ${monthLabel(r.asOf)}: this month's ${what} are being read.` : `${what[0].toUpperCase()}${what.slice(1)} are being read.`;
