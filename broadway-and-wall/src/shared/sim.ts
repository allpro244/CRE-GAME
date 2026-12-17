// Moved from src/engine/sim.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { GameState } from "@/shared/engineTypes";

/** Shards the helpers have answered in this thread (display and checks only: state/simWorker.ts reports it). */
export const helperShards = { answered: 0 };

// ---- milestones: the century needs chapter markers -------------------------
export const MILESTONES: { id: string; label: string; test: (s: GameState, nw: number) => boolean }[] = [
  { id: "deed1", label: "First deed recorded", test: (s) => Object.keys(s.holdings).length + s.exits.length >= 1 },
  { id: "lease1", label: "First lease signed", test: (s) => Object.values(s.holdings).some((h) => h.tenants.some((t) => t.startM > h.boughtM)) },
  // YOUR delivery, counted where deliver() counts it. `built` also records
  // every demolition in town (a lot set back to land), the city's and the
  // rivals' included, so "anything in built the city did not build" fired on
  // somebody else's wrecking ball — measured on two first years in eight.
  { id: "tower1", label: "First development delivered", test: (s) => (s.delivered ?? 0) >= 1 },
  { id: "exit1", label: "First profitable exit", test: (s) => s.exits.some((e) => !e.forced && e.gain > 0) },
  // An exit whose own equity ledger (s.deedCf, closed into the Exit) earned a
  // fifth a year — the sponsor's number, levered and before tax.
  { id: "irr20", label: "An exit at a 20% IRR", test: (s) => s.exits.some((e) => !e.forced && (e.irr ?? -1) >= 0.2) },
  { id: "nw25", label: "Net worth $25M", test: (_s, nw) => nw >= 25e6 },
  { id: "nw100", label: "Net worth $100M", test: (_s, nw) => nw >= 100e6 },
  { id: "fund1", label: "A fund raised and returned", test: (s) => !!(s.fund?.settled && !s.fund.failed && !s.fund.inKind) || (s.fundsRaised ?? 0) >= 2 },
  { id: "nw500", label: "Net worth $500M", test: (_s, nw) => nw >= 500e6 },
  { id: "street1", label: "Top of the league", test: (s) => (s.yearMarks ?? []).some((m) => m.y >= 0 && m.rank === 1) },
  { id: "nw1b", label: "The billion-dollar book", test: (_s, nw) => nw >= 1e9 },
  { id: "ten", label: "Ten buildings under management", test: (s) => Object.keys(s.holdings).length >= 10 },
  { id: "twentyfive", label: "A quarter-hundred holdings", test: (s) => Object.keys(s.holdings).length >= 25 },
  { id: "half", label: "Fifty years in town", test: (s) => s.month >= 600 },
  // PAST THE HALF CENTURY.
  //
  // The ladder used to stop here: eleven rungs, the last of them at month 600,
  // in a campaign that starts in January 2000 and has no end date. Everything
  // after year fifty was unmarked — which is a strange thing to do to the back
  // half of a hundred-year game and a stranger one when the game does not stop
  // at a hundred either.
  //
  // These are deliberately not all about the number at the bottom of the page.
  // A big book is one way to matter; owning a recognisable share of the city,
  // or having built a quarter-hundred of the buildings standing in it, is
  // another, and it is the one a hundred-year town would actually remember.
  { id: "nw5b", label: "Five billion under management", test: (_s, nw) => nw >= 5e9 },
  { id: "fifty", label: "Fifty buildings under management", test: (s) => Object.keys(s.holdings).length >= 50 },
  { id: "hundred", label: "A hundred deeds recorded", test: (s) => Object.keys(s.holdings).length + s.exits.length >= 100 },
  { id: "builder", label: "Twenty-five buildings of your own making", test: (s) => (s.delivered ?? 0) >= 25 },
  { id: "share", label: "A twentieth of the city's built stock", test: (s) =>
      Object.keys(s.holdings).length >= Math.max(12, 0.05 * (s.builtAtStart + Object.keys(s.built).length)) },
  { id: "diamond", label: "Seventy-five years in town", test: (s) => s.month >= 900 },
  { id: "sesqui", label: "A hundred and fifty years in town", test: (s) => s.month >= 1800 },
  { id: "bicent", label: "Two centuries in town", test: (s) => s.month >= 2400 },
];
