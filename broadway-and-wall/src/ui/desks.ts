import { debtBook } from "@/ui/kit/derive";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { Page } from "@/state/store";
import { loiNeedsPrincipal } from "@/iface/gen/leasing";
import { bidsForYou, offerWithBroker } from "@/ui/bidsSeen";
import { liveBrokerCalls } from "@/ui/panels/broker";
import type { ParcelTable } from "@/data/types";
import { attentionItems } from "@/iface/gen/sim";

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
  page: Page; label: string;
  /** Words the palette finds the tab by; not printed. */
  find: string;
  /** Shown only while this holds — a tab with nothing on it is not a room yet. */
  when?: (g: GameState) => boolean;
};
export type Desk = {
  id: DeskId; label: string; key: string; tabs: readonly DeskTab[];
  /** Always open on the first tab — neither a badge elsewhere nor the tab
   *  last visited moves it. City opens on Markets (owner, Oct 2026). */
  home?: boolean;
};

export const DESKS: readonly Desk[] = [
  {
    id: "portfolio", label: "Portfolio", key: "1",
    tabs: [
      { page: "portfolio", label: "Portfolio", find: "my buildings owned income value debt" },
      { page: "orders", label: "Standing orders", find: "automatic renewals parts repairs sweep cash" },
    ],
  },
  {
    // ITS OWN DESK (UI clean-up, 2026-11): leasing is a third of the engine's
    // work on a building and the player's most frequent decision.
    id: "leasing", label: "Leasing", key: "2",
    tabs: [{ page: "leasing", label: "Leasing", find: "occupancy vacancy expirations renewals brokers auto-lease" }],
  },
  {
    id: "deals", label: "Deals", key: "3",
    tabs: [{ page: "deals", label: "Deals", find: "LOI letters bids offers contracts construction" }],
  },
  {
    id: "market", label: "Market", key: "4",
    tabs: [
      { page: "market", label: "For sale", find: "buildings packages foreclosure auction listings" },
      // LAND AND BROKERS ARE THEIR OWN TABS (owner, Nov 2026: "instead of all
      // the headers dragging you down the page"): For sale is the tape alone.
      { page: "land", label: "Land", find: "lots sites development price" },
      { page: "brokers", label: "Brokers", find: "off-market offers buying criteria buy box" },
      // Every standing building in town, sortable — the list you shop from
      // when nothing on the tape fits.
      { page: "buildings", label: "All buildings", find: "every building owner size value" },
      // Distressed paper exists only when a bank is selling it, a rival is
      // asking for a bridge, or you hold some. Until then the tab is noise —
      // ⌘K still finds the desk, and it appears the month there is a file.
      {
        page: "notes", label: "Loans", find: "loans for sale notes private lending",
        when: (g) => (g.noteOffers?.length ?? 0) + (g.privateAsks?.length ?? 0) + (g.notes?.length ?? 0) > 0,
      },
    ],
  },
  {
    id: "capital", label: "Capital", key: "5",
    tabs: [
      { page: "debt", label: "Debt", find: "loans refinance mortgage line of credit" },
      { page: "banks", label: "Lenders", find: "banks terms limits" },
      { page: "investors", label: "Investors", find: "fund equity syndicate raise" },
      { page: "books", label: "Books", find: "cash flow income statement balance sheet taxes sales" },
    ],
  },
  {
    // Markets, the other firms and your own record: everything you
    // read rather than act on. Pulse is gone (UI clean-up, 2026-11): every
    // figure on it was on Markets. The Tape (headlines, a front page) was
    // removed on the owner's word, 2026-12-12; its closed sales are under
    // Books, All sales.
    id: "city", label: "City", key: "6", home: true,
    tabs: [
      { page: "economy", label: "Markets", find: "rents vacancy interest rates economy city budget" },
      { page: "industries", label: "Industries", find: "jobs employers sales tenants" },
      { page: "players", label: "Competitors", find: "other firms owners rivals" },
      { page: "rankings", label: "Rankings", find: "city comparison US" },
      { page: "firm", label: "Record", find: "history purchases sales" },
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
  /** "now": something about the firm's borrowing needs an answer; "wall": a loan falls due within a year, or a private lender has offered */
  debtWarn?: "now" | "wall" | null; bcallSoon?: number; debtBal?: number; debtWall?: number;
};

/** A buyer waits for your answer on this building: an offer you have not signed, or one reopened, or bids still in. */
export const buyerWaits = (g: GameState, h: Holding): boolean =>
  (!!h.sale?.offer && !(h.sale.offer.contract && !h.sale.offer.held) && !offerWithBroker(g, h.sale)) || bidsForYou(g, h.sale).length > 0;

export function tabCounts(g: GameState, parcels: ParcelTable | null): TabCounts {
  const loisOnDesk = g.lois.filter((l) => loiNeedsPrincipal(g, l)).length;
  const asksOnDesk = (g.asks ?? []).filter((a) => !g.holdings[a.bbl]?.groundLeased).length;
  // Count every decision that actually lives on Deals — tenant relief,
  // purchase counters, contracts and portfolio bids as well as LOIs.
  const deals = loisOnDesk
    + asksOnDesk
    + Object.keys(g.talks ?? {}).length
    + (g.portfolioSale?.bids?.filter((b) => b.signedM === undefined).length ?? 0)
    + Object.values(g.holdings).filter((h) => buyerWaits(g, h)).length;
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
  // a loan due within a year that does not renew by itself, or a mezzanine loan your cash does not cover (attention.rs);
  // the facility always, its row does not say which it will do
  const f12 = g.facility, dueSoon = (!!f12 && f12.balance > 0 && f12.maturityM - g.month <= 12)
    || ([...Object.values(g.holdings).flatMap((h) => [h.loan, h.mezz])].some((l) => !!l && l.balance > 0 && l.maturityM - g.month <= 12)
      && attentionItems(g, parcels).some((a) => /^balloon:.*:(gap|jump)$|^mezz-balloon:.*:short$/.test(a.key)));
  // the alarms the Debt page lists first (DebtPage debtAlarms)
  const f = g.facility;
  const debtWarn = g.cash < 0 || (g.fund && !g.fund.settled && g.fund.cash < -1) || Object.keys(g.workouts ?? {}).length > 0
    || f?.breachedSince !== undefined || f?.noticedM !== undefined || f?.accelM !== undefined
    || Object.values(g.holdings).some((h) => h.loan?.sweep) ? "now"
    : privateBorrowLive > 0 || dueSoon ? "wall" : null;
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
