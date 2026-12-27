/**
 * A NEW GAME MADE BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b). On the desktop, with the native engine on and the
 * flag set (`?native-newgame=1`, or localStorage `bw.nativeNewGame` = "1"), the opening state is made in Rust
 * (engine-rs creation/mod.rs new_game, then first_listings: the same chain test/rs-newgame.mjs proves equal to
 * TypeScript's newGame and firstListings) rather than in the town worker. Off by default; any failure answers null
 * and the caller deals the game in TypeScript as before.
 */
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { nativeEngine } from "@/godot/engineClient";
import { decodeNativeState } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown, type EngineCall } from "@/state/nativeMonth";

export function nativeNewGameOn(): boolean {
  if (typeof window === "undefined" || !nativeEngine.ready()) return false;
  try {
    // on by default (owner, 2026-12-18); `?native-newgame=0` or localStorage "0" turns it off
    if (new URLSearchParams(window.location.search).get("native-newgame") === "0") return false;
    return window.localStorage?.getItem("bw.nativeNewGame") !== "0";
  } catch { return false; }
}

/** creation_json's answer: the state text before \u0001 and the returned value after it. */
function split(out: string): [string, string] {
  if (out.startsWith("error: ")) throw new Error(out.slice(7));
  const i = out.indexOf("\u0001");
  return [out.slice(0, i), out.slice(i + 1)];
}

/** Setup is visible before there is a held state for the regular read cache. */
export async function setupRead<T>(name: "generateFirmName" | "competitorOpeningTable" | "stockFromParcels", args: unknown[]): Promise<T> {
  const [, value] = split(await nativeEngine.call("creation_json", name + "\u0001" + JSON.stringify(args), "null"));
  return JSON.parse(value) as T;
}

/**
 * newGame(runSeed, parcels, money, setup, where) then firstListings, in the native engine, which holds the town and the
 * game from then on; null when it cannot.
 */
export async function nativeNewGame(parcels: ParcelTable, adjacency: Record<string, string[]> | null, runSeed: number, money: number, setup: unknown, where: { citySize?: string; cityLots?: number }): Promise<GameState | null> {
  try {
    const call: EngineCall = (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read);
    nativeHeld.set(null);
    const mine = nativeHeld.revision();
    // all sent at once: the engine takes its calls in order, so it need not wait for the page between them
    const [, dealt] = await Promise.all([
      nativeLaneTown(parcels, adjacency, 0, call),
      call("state_deal", JSON.stringify([runSeed, money, setup ?? null, where ?? null])),
    ]);
    if (dealt.startsWith("error: ")) throw new Error(dealt.slice(7));
    const game = decodeNativeState(dealt);
    if (nativeHeld.revision() === mine) nativeHeld.set(game);
    return game;
  } catch (e) {
    console.warn(`The native engine could not deal the game. ${String((e as Error)?.message ?? e).slice(0, 120)}`);
    return null;
  }
}
