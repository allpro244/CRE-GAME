/**
 * A PAGE THAT DIED IS NOT THE END OF THE GAME. The panels run in the browser's own process and can die alone (out of
 * memory, 2026-12-21): Godot still draws the city and the native engine still holds the game. The shell notices
 * (page_watch.gd) and opens the page again with `?back=1`; this puts the game back.
 *
 * While the game is played the shell keeps a short mark of it (`Mark`): what the state on the engine's lane 0 is worth,
 * told before anything is sent there. After a death the page takes that state, or the newest save where the save is
 * newer, down the Continue path, and says what happened. Half of a decision made in two steps is never taken.
 */
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { backFromShell, engineLog, nativeEngine, tellWrites } from "@/godot/engineClient";
import { decodeNativeState } from "@/iface/runtime";
import { nativeHeld } from "@/state/nativeMonth";
import { withoutNewsAway } from "@/state/newsAway";
import { listSaves, type SaveMeta } from "@/state/saves";
import { bootMenu, resumeOf, useStore } from "@/state/store";

/** The game on screen (nothing: none is open), and what lane 0 holds of it. */
export interface Mark {
  month?: number; seed?: number;
  /** When the game on screen last changed. */
  at?: number;
  /** Lane 0 holds that very game, and nothing is out. */
  whole?: boolean;
  /** It holds a game to play on, or will once it has done what it was sent: a month or a decision was out (the engine
   *  finishes it, page or no page), or it is a moment behind the screen. */
  good?: boolean;
  /** Good, and it came from the game on screen by whole months and whole decisions: nothing is newer. */
  ahead?: boolean;
  /** Good only if it is at this month: a state was on its way there, this game's or a save being opened. */
  only?: number;
  /** The news put away since: the engine's state still has it (state/newsAway.ts). */
  away?: readonly number[];
}

let out = 0;
let lane: Pick<Mark, "good" | "ahead" | "only"> = {};
/** The game on screen that lane 0's state is, or came from. */
let base: GameState | null = null;
let at = 0;
let said = "";
function tell(): void {
  const { game, phase, newsAway: away } = useStore.getState(), playing = phase === "playing" && !!game;
  const whole = playing && !out && nativeHeld.get() === game;
  if (whole) { base = game; lane = { good: true }; }
  const mark: Mark = playing ? { month: game.month, seed: game.seed, at, whole, ...lane, away } : {}, text = JSON.stringify(mark);
  if (text !== said) engineLog({ t: "game", ...mark });
  said = text;
}
/** Keep the shell told, from here on. */
function noteGame(): void {
  useStore.subscribe((s, p) => {
    if (s.game !== p.game) at = Date.now();
    if (s.game !== p.game || s.phase !== p.phase || s.newsAway !== p.newsAway) tell();
  });
  tellWrites((call) => {
    const { game } = useStore.getState();
    out++;
    if (call === "state_release") { base = null; lane = {}; }
    // (left for it by the other lane: the screen's own game, or months already played on from it)
    else if (call === "state_take") { base = game; lane = { good: true, ahead: true }; }
    // (a state is put there, whole or as what changed: the engine keeps nothing of one it refuses)
    else if (call.startsWith("state_")) { base = game; lane = { good: true, only: game?.month }; }
    else lane = { good: true, ahead: base === game };   // (it moves on)
    tell();
    return (failed) => {
      out--;
      if (failed) { base = null; lane = {}; }
      setTimeout(tell, 0);   // (once the page has taken the answer in)
    };
  });
  // the page opened again by itself (another town's save) is not a death, and has no game until it says so
  addEventListener("pagehide", () => engineLog({ t: "game" }));
  if (useStore.getState().game) at = Date.now();   // (put back from the engine: newer than any save there is)
  tell();
}

/** Whether the state the engine holds is the one to go on with: the same game, whole, and newer than the save. */
export function engineIsNewest(m: Mark, s: Pick<GameState, "month" | "seed">, save?: Pick<SaveMeta, "month" | "savedAt">): boolean {
  if (!m.good || s.seed !== m.seed || (m.only !== undefined && s.month !== m.only)) return false;
  if (m.whole || m.ahead) return s.month >= m.month!;
  return !save || s.month > save.month || (s.month === save.month && save.savedAt <= m.at!);
}

/** The page opens (App.tsx, once): on the menu, or, when the page before it died, on the game it had. */
export async function openPage(): Promise<void> {
  if (new URLSearchParams(location.search).has("back")) {
    for (let i = 0; i < 100 && !nativeEngine.ready(); i++) await new Promise((r) => setTimeout(r, 50));
    const m = backFromShell();
    // (none: this page opened itself again, later on)
    if (m) {
      const how = await gameBack(JSON.parse(m) as Mark);
      if (!how) await bootMenu();
      useStore.setState({ toast: { text: `The panels stopped and were opened again.${how ? ` ${how.text}` : ""}`, kind: how?.lost ? "critical" : "ok", at: Date.now() } });
      return;
    }
  }
  noteGame();
  await bootMenu();
}
/** The game of `m` on screen again, and what to tell the player. Null: none was open, or it would not open. */
async function gameBack(m: Mark): Promise<{ text: string; lost: boolean } | null> {
  const { getState } = useStore, back = () => getState().phase === "playing";
  if (m.month !== undefined) useStore.setState({ phase: "generating" });
  const saves = m.month === undefined ? [] : (await listSaves().catch(() => [])).filter((x) => x.seed === m.seed);
  const save = saves.sort((a, b) => b.savedAt - a.savedAt)[0] as SaveMeta | undefined;
  // (the engine answers in turn: whatever was out when the page died is finished first)
  const held = m.good ? await nativeEngine.call("state_held").then((t) => (t.startsWith("error") ? null : decodeNativeState(t))).catch(() => null) : null;
  const s = held && withoutNewsAway(held, m.away ?? []);
  const run = s && engineIsNewest(m, s, save) ? resumeOf(s, "auto") : null;
  if (s && run) {
    await getState().continueRun({ ...run, state: s });
    if (back()) {
      if (getState().game === held) nativeHeld.set(held);   // (it never left lane 0)
      noteGame();
      return m.whole ? { text: `The game is at ${monthLabel(s.month)} and nothing was lost.`, lost: false }
        : { text: `The game goes on from ${monthLabel(s.month)}. If your last click is not there, make it again.`, lost: true };
    }
  }
  noteGame();
  if (save) await getState().openSlot(save.slot);
  return save && back() ? { text: `The game goes on from its save of ${monthLabel(save.month)}. Anything you did after that is not in it.`, lost: true } : null;
}
