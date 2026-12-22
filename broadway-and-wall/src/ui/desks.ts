import { debtBook } from "@/ui/kit/derive";
import type { GameState } from "@/shared/engineTypes";
import type { Page } from "@/state/store";
import { loiNeedsPrincipal } from "@/iface/gen/leasing";
import { liveBrokerCalls } from "@/ui/panels/broker";

/**
 * SIX DESKS, NOT FOURTEEN DOORS.
 *
 * The rail used to list every room the firm owns — fourteen of them, three of
 * which (Debt, Refinance, Fund) opened the same page — plus six lenses, four
 * city readouts and a campaign menu. A player looking for "where do I borrow"
 * had to know that the answer was any of three rows. The rooms have not gone
 * anywhere: they are tabs inside the desk whose JOB they serve, and this one
 * table is what the rail, the page header, the digit keys, the palette and the
 * Back button all read, so no two of them can drift apart again.
 */
export type DeskId = "portfolio" | "leasing" | "deals" | "market" | "capital" | "city";

export type DeskTab = {
  page: Page; label: string; note: string;
  /** Shown only while this holds — a tab with nothing on it is not a room yet. */
  when?: (g: GameState) => boolean;
};
export type Desk = {
  id: DeskId; label: string; icon: string; key: string; note: string; tabs: readonly DeskTab[];
  /** Always open on the first tab — neither a badge elsewhere nor the tab
   *  last visited moves it. City opens on Markets (owner, Oct 2026). */
  home?: boolean;
};

export const DESKS: readonly Desk[] = [
  {
    id: "portfolio", label: "Portfolio", icon: "▦", key: "1",
    note: "What you own and what it earns",
    tabs: [
      { page: "portfolio", label: "Portfolio", note: "Your buildings: what they earn, what they are worth and what they owe" },
    ],
  },
  {
    // ITS OWN DESK (UI clean-up, 2026-11): leasing is a third of the engine's
    // work on a building and the player's most frequent decision.
    id: "leasing", label: "Leasing", icon: "⊟", key: "2",
    note: "How full your buildings are, leases that end soon, and tenants' letters",
    tabs: [{ page: "leasing", label: "Leasing", note: "How full your buildings are, leases that end soon, and who leases them for you" }],
  },
  {
    id: "deals", label: "Deals", icon: "✎", key: "3",
    note: "Everything waiting on an answer: letters, bids, contracts and building jobs",
    tabs: [{ page: "deals", label: "Deals", note: "Tenants' letters, bids, contracts and building jobs" }],
  },
  {
    id: "market", label: "Market", icon: "◎", key: "4",
    note: "What is for sale: buildings, land and loans",
    tabs: [
      { page: "market", label: "For sale", note: "Buildings and packages for sale, and buildings lenders are taking back" },
      // LAND AND BROKERS ARE THEIR OWN TABS (owner, Nov 2026: "instead of all
      // the headers dragging you down the page"): For sale is the tape alone.
      { page: "land", label: "Land", note: "Land worth building on, for sale or not, and what land costs" },
      { page: "brokers", label: "Brokers", note: "Off-market offers, what you ask brokers to look for, and how each brokerage sees you" },
      // Every standing building in town, sortable — the list you shop from
      // when nothing on the tape fits.
      { page: "buildings", label: "All buildings", note: "Every standing building: size, income, value and owner" },
      // Distressed paper exists only when a bank is selling it, a rival is
      // asking for a bridge, or you hold some. Until then the tab is noise —
      // ⌘K still finds the desk, and it appears the month there is a file.
      {
        page: "notes", label: "Loans", note: "Loans for sale: you buy what a building owes, not the building",
        when: (g) => (g.noteOffers?.length ?? 0) + (g.privateAsks?.length ?? 0) + (g.notes?.length ?? 0) > 0,
      },
    ],
  },
  {
    id: "capital", label: "Capital", icon: "⚖", key: "5",
    note: "Loans, lenders, investors and the books",
    tabs: [
      { page: "debt", label: "Debt", note: "Your loans, refinancing and the line of credit" },
      { page: "banks", label: "Lenders", note: "Every lender: its money, losses, terms, limits and loans" },
      { page: "investors", label: "Investors", note: "How investors see you, money raised deal by deal, and your fund" },
      { page: "books", label: "Books", note: "Cash in and out, profit and loss, and what you own and owe" },
    ],
  },
  {
    // Markets, the other firms and your own record: everything you
    // read rather than act on. Pulse is gone (UI clean-up, 2026-11): every
    // figure on it was on Markets. The Tape (headlines, a front page) was
    // removed on the owner's word, 2026-12-12; its closed sales are under
    // Books, All sales.
    id: "city", label: "City", icon: "∿", key: "6", home: true,
    note: "The markets, your competitors and your record",
    tabs: [
      { page: "economy", label: "Markets", note: "Each space market, rates, the city's economy and its budget" },
      { page: "industries", label: "Industries", note: "Every industry in town: jobs, sales, margins, its firms, your tenants and its supply chain" },
      { page: "players", label: "Competitors", note: "Other property firms, and every owner in town" },
      { page: "rankings", label: "Rankings", note: "How this town ranks against real US cities" },
      { page: "firm", label: "Record", note: "Every purchase, finished building, sale and refinancing since you started" },
    ],
  },
];

/** The property file belongs to the Portfolio desk even though it is not a tab. */
export function deskOf(page: Page): Desk | null {
  if (page === "property") return DESKS[0];
  return DESKS.find((d) => d.tabs.some((t) => t.page === page)) ?? null;
}

export function tabLabel(page: Page): string | null {
  for (const d of DESKS) for (const t of d.tabs) if (t.page === page) return t.label;
  return null;
}

/** The tabs a desk shows right now. The open page always keeps its tab. */
export function visibleTabs(d: Desk, g: GameState | null, page?: Page): readonly DeskTab[] {
  return d.tabs.filter((t) => !t.when || t.page === page || (g ? t.when(g) : false));
}

// The tab a desk opens on: wherever the player last was in it, this session.
const lastTab: Partial<Record<DeskId, Page>> = {};
export function rememberTab(page: Page) {
  const d = deskOf(page);
  if (d && page !== "property") lastTab[d.id] = page;
}
export function deskLanding(d: Desk, counts?: TabCounts, g?: GameState | null): Page {
  const tabs = visibleTabs(d, g ?? null);
  if (d.home) return tabs[0].page;
  // Something waiting on a tab outranks habit — the badge is why they clicked.
  if (counts) {
    const hot = tabs.find((t) => (counts[t.page] ?? 0) > 0);
    if (hot) return hot.page;
  }
  const last = lastTab[d.id];
  return last && tabs.some((t) => t.page === last) ? last : tabs[0].page;
}

/**
 * WHAT WANTS AN ANSWER, PER TAB. Moved here from the top bar so the rail badge
 * and the tab badge inside the desk count the same thing.
 */
export type TabCounts = Partial<Record<Page, number>> & {
  /** "now": something about the firm's borrowing needs an answer; "wall": much of it falls due within three years, or a private lender has offered */
  debtWarn?: "now" | "wall" | null; bcallSoon?: number; debtBal?: number; debtWall?: number;
};

export function tabCounts(g: GameState): TabCounts {
  const loisOnDesk = g.lois.filter((l) => loiNeedsPrincipal(g, l)).length;
  const asksOnDesk = (g.asks ?? []).filter((a) => !g.holdings[a.bbl]?.groundLeased).length;
  // Count every decision that actually lives on Deals — tenant relief,
  // purchase counters, contracts and portfolio bids as well as LOIs.
  const deals = loisOnDesk
    + asksOnDesk
    + Object.keys(g.talks ?? {}).length
    + (g.portfolioSale?.bids?.length ?? 0)
    + Object.values(g.holdings).filter((h) => h.sale?.offer || (h.sale?.bids ?? []).some((b) => !b.dropped)).length;
  // What happened THIS MONTH that was not routine.
  // Off-market files lapse when their number does (approachLastM) whether or not
  // anybody read them, so they are counted like News: what wants an answer.
  const bcalls = liveBrokerCalls(g);
  const booksLive = (g.portfolios ?? []).filter((p) => !p.player).length;
  const notes = (g.noteOffers?.length ?? 0)
    + (g.privateAsks?.length ?? 0)
    + (g.notes ?? []).filter((n) => n.perf === "nonperforming" && n.filedM === undefined).length;
  // One debt list for the whole UI (ui/kit/derive.ts debtBook), so the badge
  // and the new HUD cannot disagree about what is owed.
  const book = debtBook(g);
  const debtBal = book.secured, debtWall = book.wall;
  const privateBorrowLive = g.privateBorrowQuotes?.length ?? 0;
  // the alarms the Debt page lists first (DebtPage debtAlarms)
  const f = g.facility;
  const debtWarn = g.cash < 0 || (g.locOverMs ?? 0) > 0 || Object.keys(g.workouts ?? {}).length > 0
    || f?.breachedSince !== undefined || f?.noticedM !== undefined || f?.accelM !== undefined
    || Object.values(g.holdings).some((h) => h.loan?.sweep) ? "now"
    : privateBorrowLive > 0 || (debtBal > 0 && debtWall / debtBal > 0.35) ? "wall" : null;
  return {
    market: booksLive,
    brokers: bcalls.length,
    deals,
    notes,
    debtWarn,
    bcallSoon: bcalls.length ? Math.max(0, bcalls[0].lapseM - g.month) : 0,
    debtBal, debtWall,
  };
}

export function deskCount(d: Desk, c: TabCounts): number {
  return d.tabs.reduce((n, t) => n + (c[t.page] ?? 0), 0);
}
