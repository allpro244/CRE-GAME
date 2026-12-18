// THE PANELS OPENED ON THE NATIVE CACHE (test/native-reads.mjs --panels; TS_RETIRE_PLAN.md step 2b, reads). Each
// Classic panel listed in test/native-panels/*.tsx is rendered three ways on one game: with every read answered by
// TypeScript (the wrappers bypassed), then as the page first opens it with the flag on (misses, noted), and after the
// fills land (as many as the page would run, each asked by a render that missed). The last markup must be the first's
// byte for byte, and the reads it served from the cache and still answered in TypeScript are counted per panel. The
// typed WebAssembly build (BW_TYPED) stands in for the native engine behind the same async call.
import type { ReactElement } from "react";
import React from "react";
import { renderToString } from "react-dom/server";
import { createRequire } from "node:module";
import { useStore } from "@/state/store";
import { ifaceBypass, ifaceReport, ifaceState, ifaceTotals, nativeReadsFill, nativeReadsOn, nativeReadsReset, nativeReadsStats, nativeReadsTown } from "@/iface/runtime";
import { newGame, advanceMonth, firstListings } from "@/engine/sim";
import { executePurchase } from "@/engine/actions";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec } from "@/engine/value";
import type { GameState, ParcelTable } from "@/shared/engineTypes";
// @ts-expect-error the harness's city (plain JS)
import { loadCity, appWhere, seedFor } from "../city.mjs";

export type Ctx = { g: GameState; parcels: ParcelTable; bbls: string[]; adjacency: Record<string, string[]> | null; own: string[]; listed: string[]; land: string | null; house: string | null };
/** A panel drawn on the game: `store` sets what it reads from the store besides the game; `known` names a difference
 *  between the cache and TypeScript already found and owned elsewhere (printed, not failed; fails once it is gone). */
export type PanelCase = { name: string; el: (c: Ctx) => ReactElement | null; store?: (c: Ctx) => Record<string, unknown>; known?: string };

export async function run(groups: Record<string, PanelCase[]>): Promise<number> {
  if (!nativeReadsOn()) { console.error("native-reads --panels: the bundle did not read BW_NATIVE_READS"); return 1; }
  const rs = createRequire(import.meta.url)(`${process.env.BW_TYPED}/engine_rs.js`);
  const call = async (c: string, a = "", b = "", _n = 0, read = false): Promise<string> => {
    switch (c) {
      case "state_hold": return rs.state_hold(a);
      case "iface_call": return rs.iface_call(a, b, read);
      case "parcels_load": return rs.parcels_load(a);
      case "adjacency_load": return rs.adjacency_load(a);
      default: throw new Error(`no ${c}`);
    }
  };
  let townAt: { p: unknown; adj: unknown; cuts: number } | null = null, held: GameState | null = null;
  const lane = {
    async town(p: ParcelTable, adj: Record<string, string[]> | null, cuts: number) {
      if (townAt && townAt.p === p && townAt.adj === adj && townAt.cuts === cuts) return;
      await call("parcels_load", JSON.stringify(p)); await call("adjacency_load", JSON.stringify(adj ?? null));
      townAt = { p, adj, cuts }; held = null;
    },
    held: () => held,
    setHeld: (s: GameState | null) => { held = s; },
  };

  // a game with a book: three deeds bought off the tape (one financed), a few months run on them
  const city = loadCity(0, normalizeParcels);
  const { parcels, bbls, adjacency } = city as { parcels: ParcelTable; bbls: string[]; adjacency: Record<string, string[]> | null };
  let g = firstListings(newGame(550991, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m < 3; m++) g = advanceMonth(g, parcels, bbls, adjacency as never);
  let bought = 0;
  for (let m = 0; m < 24 && bought < 3; m++) {
    for (const li of [...g.listings]) {
      const rec = resolveRec(parcels, g, li.bbl);
      if (!rec || g.holdings[li.bbl] || !rec.bldgArea || li.ask > g.cash * 0.6) continue;
      const r = executePurchase(g, parcels, li.bbl, li.ask, bought === 1 ? "bank" : "cash", false, 1);
      if (!r.err) { g = r.s; bought++; if (bought >= 3) break; }
    }
    g = advanceMonth(g, parcels, bbls, adjacency as never);
  }
  for (let m = 0; m < 4; m++) g = advanceMonth(g, parcels, bbls, adjacency as never);
  if (g.gameOver) g = { ...g, gameOver: null };
  // the town's seed on the state, as a game the page made carries it (else the top bar draws a new one each render)
  g = { ...g, citySeed: g.citySeed ?? seedFor(0) };
  const own = Object.keys(g.holdings);
  const listed = g.listings.map((l) => l.bbl).filter((b) => !g.holdings[b]);
  const land = bbls.find((b) => parcels[b].class === "land" && !g.holdings[b]) ?? null;
  const house = bbls.find((b) => (parcels[b] as { class?: string }).class === "house") ?? null;
  const ctx: Ctx = { g, parcels, bbls, adjacency, own, listed, land, house };
  console.log(`      month ${g.month}: ${own.length} deeds, ${listed.length} listings`);

  // react-dom/server answers useSyncExternalStore with the server snapshot (zustand's initial state): hand it the live one
  const orig = React.useSyncExternalStore;
  (React as { useSyncExternalStore: unknown }).useSyncExternalStore = (sub: never, get: never) => orig(sub, get, get);
  nativeReadsTown(parcels, adjacency, () => g.cutOrder?.length ?? 0);

  let bad = 0, hits = 0, misses = 0, knownSeen = 0;
  const fellBy: Record<string, number> = {};
  for (const [group, cases] of Object.entries(groups)) {
    for (const p of cases) {
      useStore.setState({ game: g, parcels, bbls, adjacency, ...(p.store?.(ctx) ?? {}) } as never);
      // the state on screen: the game, or the one a case draws on instead
      const on = useStore.getState().game as GameState;
      ifaceState(on);
      const draw = () => { const el = p.el(ctx); return el ? renderToString(el) : ""; };
      let want: string;
      ifaceBypass(true);
      try { want = draw(); } catch (e) { ifaceBypass(false); console.log(`skip  ${group}/${p.name}: threw in TypeScript (${String(e).slice(0, 80)})`); if (process.env.BW_PANEL_STACK) console.log(String((e as Error).stack).split("\n").slice(1, 6).join("\n")); continue; }
      ifaceBypass(false);
      nativeReadsReset();
      let got = "", served = 0, inTs = 0, fills = 0, why: Record<string, number> = {};
      try {
        // the first look misses; each render that missed asks for a fill, as the page does (at most four)
        for (;;) {
          const s0 = nativeReadsStats(), t0 = ifaceTotals(), r0 = ifaceReport();
          got = draw();
          const s1 = nativeReadsStats(), t1 = ifaceTotals();
          served = t1.rs - t0.rs; inTs = t1.calls - t1.rs - (t0.calls - t0.rs);
          why = {};
          for (const [k, c] of Object.entries(ifaceReport())) {
            const n = c.calls - c.rs - ((r0[k]?.calls ?? 0) - (r0[k]?.rs ?? 0));
            if (n > 0) for (const [w, m] of Object.entries(c.fell)) { const d = m - (r0[k]?.fell[w] ?? 0); if (d > 0) why[`${k}: ${w}`] = d; }
          }
          if (s1.misses === s0.misses || fills >= 4) break;
          const n = await nativeReadsFill(on, parcels, adjacency, call as never, lane as never);
          fills++;
          if (!n && fills > 1) break;
        }
      } catch (e) {
        if (p.known) { console.log(`KNOWN ${group}/${p.name}: threw on the cache (${p.known})`); knownSeen++; continue; }
        bad++;
        console.error(`FAIL  ${group}/${p.name}: threw on the cache: ${String(e).slice(0, 120)}`);
        console.error(String((e as Error).stack ?? "").split("\n").slice(1, 5).join("\n"));
        continue;
      }
      hits += served; misses += inTs;
      for (const [k, n] of Object.entries(why)) fellBy[k] = (fellBy[k] ?? 0) + n;
      const counted = `${served} reads from the cache, ${inTs} in TypeScript${want ? "" : " (drew nothing)"}`;
      if (got !== want) {
        let i = 0; while (i < want.length && want[i] === got[i]) i++;
        const where = `markup differs at ${i}: TS …${want.slice(Math.max(0, i - 60), i + 60)}… cache …${got.slice(Math.max(0, i - 60), i + 60)}…`;
        if (p.known) { console.log(`KNOWN ${group}/${p.name}: ${p.known}`); knownSeen++; continue; }
        bad++;
        console.error(`FAIL  ${group}/${p.name}: ${where}`);
      } else if (p.known) { bad++; console.error(`FAIL  ${group}/${p.name}: drew the same (${counted}); the known difference is gone, drop its note`); }
      else console.log(`ok    ${group}/${p.name}: ${counted}`);
    }
  }
  const top = Object.entries(fellBy).sort((x, y) => y[1] - x[1]);
  if (top.length) console.log(`      answered in TypeScript, by read and reason: ${top.slice(0, 25).map(([k, n]) => `${k} ×${n}`).join("; ")}${top.length > 25 ? "; ..." : ""}`);
  if (!hits) { bad++; console.error("FAIL  the cache served no panel read: the run proves nothing"); }
  console.log(bad ? `native-reads --panels: ${bad} panel(s) differ` : `native-reads --panels: every panel drew the same from the native cache (${hits} reads served, ${misses} answered in TypeScript${knownSeen ? `, ${knownSeen} known difference(s)` : ""})`);
  return bad ? 1 : 0;
}
