/**
 * WHAT THE CITY'S VACANT LOTS SAY, BY CLASS: land's price per foot of building, and how much of it pencils. Every lot
 * in the city is asked for its record and every vacant one for its price, ~500 ms at once in the largest city (cloud
 * machine, 2026-12-22), and the City desk did it before it drew each month that landed on it: a click waited behind it.
 *
 * So the lots are read once the desk is painted, a few ms at a time, and a click is answered between two turns. Until
 * this month's are in, `late` is true: the desk shows the last ones read, dimmed and with their month, or "…" where
 * there are none. (Under Play on a slow PC a month can go before its lots are all read: the figures then stay dated.)
 */
import { useEffect, useState } from "react";
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { BUY_CLOSING } from "@/shared/propmarket";
import { landRead, resolveRec } from "@/iface/gen/value";
import { ifaceAhead, nativeReadsVersion } from "@/iface/runtime";
import { afterPaint } from "@/ui/afterPaint";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

/** $ per buildable sf of the class's best scheme: the median over the lots that have one, and the middle half. */
export type LandByClass = Record<BuiltClass, { psf: number; n: number; lo: number; hi: number } | null>;
export interface VacantLots {
  psf: LandByClass;
  /** Per class: vacant lots the class has a scheme on, and those whose residual covers the price plus closing. */
  pencil: Record<BuiltClass, { lots: number; pencil: number }>;
  vacant: number;
}

/** [K] One turn's work, ms: well inside a frame at 60 a second. */
const TURN_MS = 8;

function* read(game: GameState, parcels: ParcelTable, bbls: readonly string[]): Generator<void, VacantLots> {
  const acc: Record<string, number[]> = {};
  const pencil = Object.fromEntries(CLASSES.map((k) => [k, { lots: 0, pencil: 0 }])) as VacantLots["pencil"];
  let vacant = 0;
  for (const b of bbls) {
    yield;
    const rec = resolveRec(parcels, game, b);
    if (!rec || rec.class !== "land" || !(rec.lotArea > 0)) continue;
    const lot = landRead(rec, game.econ);
    if (!(lot.psf > 0)) continue;
    vacant++;
    for (const u of lot.scheme?.all ?? []) {
      const far = u.scheme?.usable ?? 0;
      if (far > 0) (acc[u.use] ??= []).push(lot.psf / far);
      const o = pencil[u.use as BuiltClass];
      if (!o || !far) continue;
      o.lots++;
      if (u.psf > 0 && lot.psf * (1 + BUY_CLOSING) <= u.psf) o.pencil++;
    }
  }
  const psf = {} as LandByClass;
  for (const k of CLASSES) {
    const a = (acc[k] ?? []).sort((x, y) => x - y);
    const q = (p: number) => a[Math.min(a.length - 1, Math.floor((a.length - 1) * p))];
    psf[k] = a.length ? { psf: a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2, n: a.length, lo: q(0.25), hi: q(0.75) } : null;
  }
  return { psf, pencil, vacant };
}

type Kept = { parcels: ParcelTable; bbls: readonly string[]; version: number; lots: VacantLots };
const kept = new WeakMap<GameState, Kept>();
/** The newest reading, for the months after it. */
let last: { seed: number; month: number; lots: VacantLots } | null = null;

export function useVacantLots(game: GameState, parcels: ParcelTable, bbls: readonly string[]): { lots: VacantLots | null; late: boolean; title?: string } {
  const version = nativeReadsVersion();
  const [, drawAgain] = useState(0);
  const k = kept.get(game);
  const now = k && k.parcels === parcels && k.bbls === bbls && k.version === version ? k.lots : null;
  useEffect(() => {
    if (now) return;
    const work = read(game, parcels, bbls);
    let timer = 0, waits = 0;
    const turn = () => {
      // the next month's answers are already on the page and this month is about to go: reading it would bring it back whole
      if (ifaceAhead(game) && waits++ < 40) { timer = window.setTimeout(turn, 50); return; }
      const until = performance.now() + TURN_MS;
      do {
        const r = work.next();
        if (!r.done) continue;
        kept.set(game, { parcels, bbls, version, lots: r.value });
        last = { seed: game.seed, month: game.month, lots: r.value };
        drawAgain((n) => n + 1);
        return;
      } while (performance.now() < until);
      timer = window.setTimeout(turn, 0);
    };
    const cancel = afterPaint(turn);
    return () => { cancel(); window.clearTimeout(timer); };
  }, [now, game, parcels, bbls, version]);
  if (now) return { lots: now, late: false };
  const was = last && last.seed === game.seed && last.month <= game.month ? last : null;
  return { lots: was?.lots ?? null, late: true, title: was ? `As of ${monthLabel(was.month)}: this month's land prices are being read.` : "Land prices are being read." };
}
