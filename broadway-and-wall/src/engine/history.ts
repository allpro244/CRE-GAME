import { PROPERTY_HISTORY_CAP } from "../shared/history";
export { PROPERTY_HISTORY_CAP };
// THE DEED REMEMBERS.
//
// News is intentionally a short rolling wire. Property history is sparse,
// structured and permanent: the handful of events that changed what a site
// was, who owned it, or who occupied a material share of it.
import type { GameState, PropertyEvent, TenantMove } from "./types";
import { monthLabel } from "./types";
import { money } from "./money";

export function recordPropertyEvent(
  s: GameState, bbl: string, event: Omit<PropertyEvent, "m"> & { m?: number },
): void {
  if (!bbl) return;
  if (!s.propertyLog) s.propertyLog = {};
  const row: PropertyEvent = { ...event, m: event.m ?? s.month };
  const log = s.propertyLog[bbl] ?? [];
  // One engine path may report the same transfer through settlement and a
  // wrapper. Deduplicate exact event identities, not separate events in a busy
  // month (two major leases signed together are both history).
  const duplicate = log.some((x) =>
    x.m === row.m && x.kind === row.kind && x.party === row.party
    && x.otherParty === row.otherParty && x.amount === row.amount
    && x.outcome === row.outcome);
  if (!duplicate) log.push(row);
  // A busy building's departures must not push its trades and its
  // groundbreaking off the record: over the cap, the oldest departure goes
  // first, then the oldest of anything.
  while (log.length > PROPERTY_HISTORY_CAP) {
    const i = log.findIndex((x) => x.kind === "tenant-out" && x !== row);
    log.splice(i >= 0 ? i : 0, 1);
  }
  s.propertyLog[bbl] = log;
}

/**
 * A big tenant move, for the paper (stories.ts). Display only — a record of
 * something the engine already decided, written after the fact, drawing no
 * random numbers. Capped so a century of churn stays small.
 */
export function noteTenantMove(s: GameState, mv: Omit<TenantMove, "m">): void {
  (s.tenantMoves ??= []).push({ m: s.month, ...mv });
  if (s.tenantMoves.length > 80) s.tenantMoves.shift();
}

export function propertyTimeline(s: GameState, bbl: string): PropertyEvent[] {
  const out = [...(s.propertyLog?.[bbl] ?? [])];
  // Old saves have no propertyLog, but recent deed transfers already live in
  // the comps tape. Fold those facts in at read time without duplicating new
  // transfers that recordComp stamped into both structures.
  for (const c of s.comps ?? []) {
    if (c.bbl !== bbl) continue;
    if (out.some((e) => e.kind === "trade" && e.m === c.m && e.amount === c.price)) continue;
    out.push({
      m: c.m,
      kind: "trade",
      party: c.buyer,
      otherParty: c.seller,
      amount: c.price,
      outcome: c.distress ? "distress sale" : c.offMarket ? "off-market" : "marketed",
    });
  }
  return out.sort((a, b) => b.m - a.m);
}


export function describePropertyEvent(e: PropertyEvent): { when: string; title: string; detail: string } {
  const when = monthLabel(e.m);
  switch (e.kind) {
    case "trade":
      return {
        when,
        title: `Deed transferred${e.amount ? ` · ${money(e.amount)}` : ""}`,
        detail: `${e.otherParty ?? "Seller"} → ${e.party ?? "Buyer"}${e.outcome ? ` · ${e.outcome}` : ""}`,
      };
    case "build-start":
      return {
        when,
        title: `Ground broken · ${e.floors ?? "?"} floors`,
        detail: `${e.sf ? `${Math.round(e.sf).toLocaleString()} sf` : "Project"} of ${e.use ?? "mixed use"}${e.party ? ` · ${e.party}` : ""}`,
      };
    case "delivered":
      return {
        when,
        title: `Building opened · ${e.floors ?? "?"} floors`,
        detail: `${e.sf ? `${Math.round(e.sf).toLocaleString()} sf` : "New building"} of ${e.use ?? "mixed use"}${e.party ? ` · ${e.party}` : ""}`,
      };
    case "demolished":
      return { when, title: "Building demolished", detail: e.outcome ?? "The site was cleared for redevelopment." };
    case "converted":
      return { when, title: "Conversion begun", detail: e.outcome ?? "The shell is being converted to a new use." };
    case "default":
      return { when, title: "Default / enforcement", detail: e.outcome ?? e.party ?? "The secured party took control." };
    case "major-lease":
      return {
        when,
        title: `Major lease · ${e.party ?? "Tenant"}`,
        detail: `${e.sf ? `${Math.round(e.sf).toLocaleString()} sf` : "Material space"}${e.amount ? ` · ${money(e.amount)} annual rent` : ""}`,
      };
    case "planning":
      return { when, title: "Planning decision", detail: e.outcome ?? "The legal envelope changed." };
    case "tenant-out":
      return {
        when,
        title: `Tenant out · ${e.party ?? "Tenant"}`,
        detail: `${e.sf ? `${Math.round(e.sf).toLocaleString()} sf` : "Space"}${e.use ? ` of ${e.use}` : ""}${e.amount ? ` at $${e.amount.toFixed(2)}/sf` : ""} · ${e.outcome ?? "left"}`,
      };
  }
}

/**
 * THE STREET'S DISTRESS OVER A WINDOW (2026-10-15). The distress board showed
 * only the moment — who is behind today, which receiver is selling today —
 * so a year in which a hundred buildings went back to their lenders left no
 * trace once the sales had cleared, and the owner's read of a 20%-rate glut
 * was "nothing happened". This is the tally behind it: buildings that went
 * back to a lender (deed in lieu or foreclosure, `default` in the property
 * log), firms that went under, banks that closed.
 */
export function distressTally(s: GameState, months = 12): { defaults: number; firms: number; banks: number } {
  const since = s.month - months;
  let defaults = 0;
  for (const log of Object.values(s.propertyLog ?? {})) for (const e of log) if (e.kind === "default" && e.m > since) defaults++;
  const firms = (s.rivals ?? []).filter((r) => r.failedM !== undefined && r.failedM > since && r.endReason === "failed").length;
  const banks = (s.bankFails ?? []).filter((b) => b.m > since).length;
  return { defaults, firms, banks };
}
