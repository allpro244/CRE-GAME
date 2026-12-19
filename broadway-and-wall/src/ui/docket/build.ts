/**
 * THE MONTH-CLOSE DOCKET, ASSEMBLED. One pure builder that gathers everything
 * non-blocking that wants the player this month — the standing attention
 * conditions, the watchlist the attention list is not carrying yet, this
 * month's tape — into a single stream, ordered the way the money actually
 * flows: capital first, then deals, then the assets, then the city. A balloon
 * decides whether you can answer a letter of intent; the letter decides what
 * the rent roll looks like; the rent roll is what the city is reacting to.
 *
 * Pure on purpose: (game, parcels, snooze) in, rows out, no store, no clock.
 * Every label is either the engine's own attention label or a date and a
 * balance read straight off the loan — nothing here re-derives a number a
 * desk would quote differently.
 */
import type { GameState, Loan } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { attentionItems } from "@/iface/gen/sim";
import { loiSigningCost } from "@/iface/gen/leasing";
import { loiMarketPsf } from "@/ui/panels/LoiNegotiate";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { dominantUse } from "@/iface/gen/mix";
import { ASK_GAP_BAD } from "@/ui/panels/file/read";
import { equityCureNeed, dscr } from "@/iface/gen/debt";
import { nextCovenantTestMonth } from "@/shared/debt";
import { buyBoxSet, suggestBuyBox } from "@/iface/gen/buybox";
import { usd } from "@/ui/format";
import type { Page } from "@/state/store";

export type DocketCat = "capital" | "deals" | "assets" | "world";

export interface DocketItem {
  key: string;
  cat: DocketCat;
  /** Cannot be pushed to later — a balloon inside six months does not go away because you asked. */
  urgent?: boolean;
  title: string;
  sub?: string;
  bbl?: string;
  /** An attentionItems key: Open routes through the store's openAttention. */
  attnKey?: string;
  page?: Page;
  /** Tail row only: how many rows the cap folded away. */
  more?: number;
  /** Plan-desk exception — Sign / Counter / Decline on the rail. */
  leaseId?: number;
  /** The year-one nudge: the next rung, first on the desk under its own tag. */
  nudge?: boolean;
  /** The last month to answer (the engine's `lastM`): the row sits under "Answer by". */
  due?: number;
  /** A tenant's relief or give-back letter: Grant / Decline on the row (store answerAsk). */
  askId?: number;
  /**
   * A letter far under market because the building's own ask is (playtest
   * M5): no one-click Sign; the row opens the ask instead.
   */
  askFix?: string;
  /** A one-click fix the row offers — the rail's Apply button. */
  apply?: { label: string; buyBox?: import("@/shared/types/engine/buybox").BuyBox };
}

/** How many rows the rail shows before folding the rest into a tail line. */
const DOCKET_CAP = 10;
/** A snooze is a season, not a dismissal — the item comes back in three months. */
export const SNOOZE_MONTHS = 3;

const CAT_ORDER: Record<DocketCat, number> = { capital: 0, deals: 1, assets: 2, world: 3 };

/**
 * Category from the attention key's head. The heads are the engine's own
 * vocabulary (sim.ts attentionItems); anything unrecognized is deal flow,
 * matching routeAttention's own fallback.
 */
function catForKey(key: string): DocketCat {
  const head = key.split(":")[0];
  if (
    head === "balloon" || head === "sweep" || head.startsWith("facility") ||
    head === "line-over" || head.startsWith("cash") || head === "workout" ||
    // Missed payments, a junior balloon, a renewal and your bank failing are
    // debt business, not deal flow.
    head === "arrears" || head === "mezz-arrears" || head === "mezz-balloon" ||
    head === "renewed" || head === "bank-seized" || head === "fund-idle" || head === "fund-review" ||
    // A construction capital call is the firm's own money being demanded,
    // not a deal being negotiated — it reads as capital or it reads wrong.
    head === "capital-call"
  ) return "capital";
  if (
    head === "lease-roll" || head === "nonrenew" || head === "tenant-ask" ||
    head === "capital-plan" || head === "ti-book" || head === "ti-book-fund" ||
    head === "delivered" || head === "tenant-dark"
  ) return "assets";
  return "deals";
}

/**
 * What refuses to wait. `near` on a balloon key is the engine saying six
 * months or less (sim.ts), which is barely time to market a refinancing;
 * a sweep, an open workout file and a cash or line problem are already
 * costing money today.
 */
function urgentKey(key: string): boolean {
  const head = key.split(":")[0];
  if (head === "sweep" || head === "facility-sweep" || head === "workout") return true;
  if (head === "cash" || head === "cash-runway" || head === "line-over") return true;
  // A loan that will roll on its own is a notice, not an emergency.
  if (head === "balloon") return key.includes(":near") && key.endsWith(":gap");
  if (head === "facility-balloon") return key.endsWith(":near");
  return false;
}

export function buildDocket(
  game: GameState,
  parcels: ParcelTable | null,
  snooze: Record<string, number>,
  /** The tail row expands the docket: nothing is capped once asked for. */
  all = false,
): DocketItem[] {
  const items: DocketItem[] = [];
  const month = game.month;
  const addr = (bbl: string) => parcels?.[bbl]?.address ?? bbl;
  const letterTerms = (l: (typeof game.lois)[number]) => {
    const mkt = parcels ? loiMarketPsf(game, parcels, l) : 0;
    const vs = mkt > 0 ? ` (${l.rentPsf >= mkt ? "+" : "−"}${Math.abs(Math.round((l.rentPsf / mkt - 1) * 100))}% vs market, face)` : "";
    // The row title already says "LOI from …"; the terms start with the numbers.
    return `${Math.round(l.sf).toLocaleString()} sf · ${(l.termM / 12).toFixed(l.termM % 12 ? 1 : 0)} yrs · $${l.rentPsf.toFixed(2)}/sf${vs}${l.freeM ? ` · ${l.freeM}\u00a0mo\u00a0free` : ""} · ${usd(loiSigningCost(l))} ${l.kind === "prelease" ? `at delivery, ${monthLabel(l.deliverM ?? month)}` : "to sign"}`;
  };

  // (a) The standing conditions — everything the engine itself says needs the
  // principal. The label is the engine's, verbatim; Open routes through the
  // same key openAttention already understands.
  // FOLDED ROWS. A covenant sweep sits on the desk for as long as the breach
  // lasts, and a loan that renews on its own sits there for a year — measured
  // over fifty years of a hundred-deed book, sweep rows appeared 1,454 times
  // at clock stops, one per building per stop. Each is still a fact worth
  // seeing; a dozen copies of the same fact is a wall. Two or more fold into
  // one line that names them. A NEW sweep still stops the clock on its own
  // (attentionItems keys it per deed) — folding is only what the desk shows.
  const sweeps: { bbl: string; label: string; key: string }[] = [];
  const rolls: { bbl: string; label: string; key: string }[] = [];
  const attn = attentionItems(game, parcels);
  // LETTERS FOLD BY BUILDING AND USE (playtest F4). Nine letters for the same
  // shed, every one the same tenant pool answering the same ask, were nine
  // rows with nine Sign buttons. Three or more for one building's use fold
  // into one row that gives the count, the rent range and the gap to market,
  // and opens the side-by-side on Deals. A referral or a renewal keeps its
  // own row: each is a decision about one named tenant.
  const letterGroups = new Map<string, (typeof game.lois)[number][]>();
  for (const a of attn) {
    if (!a.key.startsWith("loi:")) continue;
    const l = game.lois.find((x) => x.id === Number(a.key.slice(4)));
    if (!l || l.referred || l.kind === "renewal") continue;
    const k = `${l.bbl}|${l.use ?? ""}`;
    letterGroups.set(k, [...(letterGroups.get(k) ?? []), l]);
  }
  const folded = new Set<number>();
  for (const ls of letterGroups.values()) if (ls.length >= 3) for (const l of ls) folded.add(l.id);
  for (const a of attn) {
    const head = a.key.split(":")[0];
    if (head === "loi" && folded.has(Number(a.key.slice(4)))) continue;
    if (head === "sweep") { sweeps.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key }); continue; }
    if (head === "balloon" && a.key.endsWith(":rolls")) { rolls.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key }); continue; }
    const leaseId = a.key.startsWith("loi:") ? Number(a.key.slice(4)) : undefined;
    const letter = leaseId !== undefined ? game.lois.find((l) => l.id === leaseId) : undefined;
    // A LETTER FAR UNDER MARKET (playtest M5): a tenant offers what the
    // building asks, so a letter 40% or more under market is the ask's doing.
    // Signing it in one click locks that rent in for the term; the row
    // names the cause and opens the ask. Counter and Decline stay on Deals.
    const lMkt = letter && parcels ? loiMarketPsf(game, parcels, letter) : 0;
    const farUnder = !!letter && lMkt > 0 && letter.rentPsf < lMkt * (1 - ASK_GAP_BAD);
    const lH = farUnder ? game.holdings[letter!.bbl] : undefined;
    const lRec = lH && parcels ? parcels[letter!.bbl] : undefined;
    const askLow = !!(lH && lRec && currentAskPsfYr(lRec, game.econ, lH, letter!.use ?? dominantUse(lRec)) < lMkt * (1 - ASK_GAP_BAD));
    items.push({
      key: a.key,
      cat: catForKey(a.key),
      // A critical item (missed payments, an accelerated facility, a seized
      // bank) cannot be snoozed: "Later" on it hid a three-month receiver window.
      urgent: urgentKey(a.key) || a.critical || (letter?.referred ? true : undefined),
      title: a.label,
      // THE TERMS ON THE ROW. Sign / Counter / Decline sat on a line that
      // said only "LOI from X" — a blind decision. The letter's own size,
      // term, rent against the market the Deals desk quotes, and the cheque
      // to sign it, in one line; the leasing desk's reason after it.
      sub: letter ? letterTerms(letter) + (farUnder ? (askLow ? " · your ask is the cause" : " · far under market") : "") : undefined,
      attnKey: a.key,
      // THE VERBS ON THE ROW (UI_IMPROVEMENTS_PLAN §2): a letter is answered
      // from the map, plan or no plan; Counter still opens its own box on Deals.
      leaseId: letter && !farUnder ? leaseId : undefined,
      askFix: farUnder ? letter!.bbl : undefined,
      due: a.lastM,
      askId: a.key.startsWith("tenant-ask:") ? Number(a.key.split(":")[1]) : undefined,
      bbl: letter?.bbl,
      page: letter ? "deals" : undefined,
    });
  }

  for (const ls of letterGroups.values()) {
    if (ls.length < 3) continue;
    const l0 = ls[0];
    const mkt = parcels ? loiMarketPsf(game, parcels, l0) : 0;
    const rents = ls.map((l) => l.rentPsf);
    const lo = Math.min(...rents), hi = Math.max(...rents);
    const gaps = mkt > 0 ? ls.map((l) => l.rentPsf / mkt - 1) : [];
    const gLo = gaps.length ? Math.min(...gaps) : 0, gHi = gaps.length ? Math.max(...gaps) : 0;
    const pctS = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}%`;
    const gapWord = !gaps.length ? "" : Math.round(gLo * 100) === Math.round(gHi * 100)
      ? ` · all ${gLo >= 0 ? "+" : "−"}${Math.abs(Math.round(gLo * 100))}% vs market, face`
      : ` · ${pctS(gLo)} to ${pctS(gHi)} vs market, face`;
    const h = game.holdings[l0.bbl];
    const rec = parcels?.[l0.bbl];
    const use = l0.use ?? (rec ? dominantUse(rec) : undefined);
    const askLow = !!(h && rec && use && mkt > 0 && currentAskPsfYr(rec, game.econ, h, use) < mkt * (1 - ASK_GAP_BAD));
    items.push({
      key: `lois:${l0.bbl}:${use ?? ""}:${ls.map((l) => l.id).sort((a, b) => a - b).join(",")}`,
      cat: "deals",
      title: `${addr(l0.bbl)}${use ? ` · ${use}` : ""}: ${ls.length} letters`,
      sub: `$${lo.toFixed(2)}${hi - lo >= 0.005 ? `–${hi.toFixed(2)}` : ""}/sf${gapWord}${askLow ? " · your ask is the cause" : ""}`,
      due: Math.min(...ls.map((l) => l.expiresM ?? Infinity).filter(Number.isFinite)) || undefined,
      bbl: l0.bbl,
      page: "deals",
      askFix: askLow ? l0.bbl : undefined,
    });
  }

  // THE NEXT CURE CHEQUE, WHEN IT IS LARGE (playtest I2). A failed coverage
  // test takes principal out of cash in silence until the month it lands.
  // When the cheque the next test would write (same sizing, equityCureNeed)
  // is more than 5% of cash, the docket says so ahead of time. 5% is a
  // display threshold: a cheque a principal would want to hear about first.
  if (parcels && !game.noAutoCure) {
    const testM = nextCovenantTestMonth(month);
    for (const [bbl, h] of Object.entries(game.holdings)) {
      const loan = h.loan;
      const rec = loan ? parcels[bbl] : undefined;
      if (!loan || !rec || loan.minDSCR <= 0 || month < (loan.holidayUntilM ?? loan.originM + 12)) continue;
      const d = dscr(rec, game, h);
      if (d === null || d <= 0 || d >= loan.minDSCR) continue;
      const need = equityCureNeed(rec, game, h, parcels);
      if (need <= 0.05 * Math.max(1, game.cash)) continue;
      items.push({
        key: `cure:${bbl}:${testM}`,
        cat: "capital",
        title: `${addr(bbl)}: the ${monthLabel(testM)} covenant test will take about ${usd(need)}`,
        sub: `DSCR ${d.toFixed(2)}× against ${loan.minDSCR.toFixed(2)}× · paid by automatic cure from cash${loan.curedPaid ? ` · ${usd(loan.curedPaid)} cured here so far` : ""}`,
        bbl,
      });
    }
  }

  // A TENANT WHO LEFT, FOR ONE MONTH (playtest I1). A departure at term was
  // a news line and nothing else; the deed's record keeps it (history.ts
  // "tenant-out"), and the docket carries it the month it happens, one row
  // a building, with the reason the engine recorded.
  for (const [bbl, h] of Object.entries(game.holdings)) {
    const outs = (game.propertyLog?.[bbl] ?? []).filter((e) => e.kind === "tenant-out" && e.m >= month - 1);
    if (!outs.length) continue;
    const sfOut = outs.reduce((a, e) => a + (e.sf ?? 0), 0);
    const first = outs[0];
    items.push({
      key: `out:${bbl}:${first.m}`,
      cat: "assets",
      title: outs.length === 1
        ? `${first.party ?? "A tenant"} left ${addr(bbl)}`
        : `${outs.length} tenants left ${addr(bbl)}`,
      sub: outs.length === 1
        ? `${Math.round(sfOut).toLocaleString()} sf${first.amount ? ` at $${first.amount.toFixed(2)}/sf` : ""} · ${first.outcome ?? "left"}`
        : `${Math.round(sfOut).toLocaleString()} sf · ${outs.map((e) => e.party).join(" · ")}`,
      bbl: h.bbl,
    });
  }

  const fold = (
    rows: { bbl: string; label: string; key: string }[], key: string, title: (n: number) => string, urgent: boolean,
  ) => {
    if (rows.length === 1) {
      const r = rows[0];
      items.push({ key: r.key, cat: "capital", urgent: urgentKey(r.key) || undefined, title: r.label, attnKey: r.key, bbl: r.bbl });
    } else if (rows.length > 1) {
      items.push({
        key: `${key}:${rows.map((r) => r.bbl).sort().join(",")}`,
        cat: "capital",
        urgent: urgent || undefined,
        title: title(rows.length),
        sub: rows.map((r) => addr(r.bbl)).join(" · "),
        page: "debt",
      });
    }
  };
  fold(sweeps, "sweep-fold", (n) => `${n} buildings in covenant sweep — cash flow is going to the lenders`, true);
  fold(rolls, "rolls-fold", (n) => `${n} loans come due this year and renew on their own — refinance or sell only if you want to`, false);

  // (b) The watchlist the attention list does not carry yet. Attention starts
  // shouting at twelve months; a borrower who starts working a refinancing a
  // year ahead needed to see it coming before that.
  const horizon = (bbl: string, ln: Loan | null | undefined, suffix: string) => {
    if (!ln) return;
    const left = ln.maturityM - month;
    if (left > 12 && left <= 18) {
      items.push({
        key: `watch-balloon:${bbl}${suffix}`,
        cat: "capital",
        title: `Balloon on the horizon — ${addr(bbl)}`,
        sub: `${monthLabel(ln.maturityM)} · ${usd(ln.balance)}`,
        bbl,
        page: "debt",
      });
    }
  };
  for (const [bbl, h] of Object.entries(game.holdings)) {
    horizon(bbl, h.loan, "");
    horizon(bbl, h.mezz, ":mezz");

    // A third of the rent roll rolling inside a year is one negotiation
    // pretending to be several — the leasing desk should see it as one file.
    if (!h.groundLeased && h.tenants.length > 0) {
      let leased = 0;
      let rolling = 0;
      for (const t of h.tenants) {
        leased += t.sf;
        if (t.endM - month <= 12) rolling += t.sf;
      }
      if (leased > 0 && rolling / leased > 0.35) {
        items.push({
          key: `roll-cluster:${bbl}`,
          cat: "assets",
          title: `Rollover cluster — ${addr(bbl)}`,
          sub: `${Math.round((rolling / leased) * 100)}% of ${Math.round(leased).toLocaleString()} sf rolls by ${monthLabel(month + 12)}`,
          bbl,
          page: "leasing",
        });
      }
    }
  }
  // The facility is one balloon against many deeds — the same eighteen-month
  // horizon applies, for the same reason attention watches it at twelve.
  if (game.facility) {
    const left = game.facility.maturityM - month;
    if (left > 12 && left <= 18) {
      items.push({
        key: "watch-balloon:facility",
        cat: "capital",
        title: `Balloon on the horizon — ${game.facility.lender} facility`,
        sub: `${monthLabel(game.facility.maturityM)} · ${usd(game.facility.balance)}`,
        page: "debt",
      });
    }
  }
  // A delivery is a lease-up campaign with a start date. Three months out is
  // when the signage goes up and the broker gets briefed, not the day the
  // certificate of occupancy arrives.
  for (const [bbl, d] of Object.entries(game.developments ?? {})) {
    const left = d.deliverM - month;
    if (left >= 0 && left <= 3) {
      items.push({
        key: `deliver:${bbl}`,
        cat: "assets",
        title: `${addr(bbl)} — ${Math.round(d.sf).toLocaleString()} sf coming out of the ground`,
        sub: `delivers ${monthLabel(d.deliverM)}`,
        bbl,
      });
    }
  }

  // (c) This month's tape — the news the tick just wrote, warnings and events
  // ahead of gossip, four lines at most. The full record is on the News desk.
  const rank = (k: string) => (k === "warn" ? 0 : k === "event" ? 1 : 2);
  const tape = (game.news ?? [])
    .filter((n) => n.q === month)
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .slice(0, 4);
  const used = new Set(items.map((i) => i.key));
  // Most tape lines carry no parcel id ("Covenant breach at 222 E 10th St
  // (DSCR 0.16)…"), so the building is found by its address in the text —
  // bounded on the left, so 22 E 10th St does not match 222 E 10th St.
  // Owned buildings, and any building a standing row is already about (a
  // contract's tape line names a deed that is not yours yet).
  const subjectBbls = new Set([...Object.keys(game.holdings), ...items.map((it) => it.bbl ?? it.attnKey?.split(":")[1]).filter((b): b is string => !!b && /^\d{6,}$/.test(b))]);
  const ownedAddr = [...subjectBbls]
    .map((b) => ({ b, a: parcels?.[b]?.address }))
    .filter((x): x is { b: string; a: string } => !!x.a)
    .sort((x, y) => y.a.length - x.a.length);
  const bblIn = (text: string): string | undefined => {
    for (const { b, a } of ownedAddr) {
      const i = text.indexOf(a);
      if (i >= 0 && (i === 0 || !/[0-9A-Za-z-]/.test(text[i - 1]))) return b;
    }
    return undefined;
  };
  tape.forEach((n, i) => {
    let key = `news:${n.q}:${n.text.replace(/\s+/g, " ").slice(0, 48)}`;
    if (used.has(key)) key = `${key}:${i}`;
    used.add(key);
    // A line about YOUR building is about your book, not the city — it used
    // to sit under a CITY tag beside the CAP row for the very same breach.
    const subject = n.bbl ?? bblIn(n.text);
    const mine = !!subject && !!game.holdings[subject];
    // THE DESK IS FOR WHAT IS YOURS OR WANTS AN ANSWER (UI clean-up, 2026-11).
    // The city's own news, other firms' trades included, is not a desk item
    // (the Tape page that carried it was removed, 2026-12-12; the closed
    // sales are under Books, All sales); a first look you are offered has
    // its own row above.
    if (!mine) return;
    items.push({
      key,
      cat: n.kind === "deal" ? "deals" : mine ? "assets" : "world",
      title: n.text,
      bbl: subject,
    });
  });

  // Snoozes are honored before the milestone check: a quiet docket after
  // three snoozes is a quiet docket, and the nudge may take the empty seat.
  // An urgent item ignores a snooze set before it was urgent.
  const live = items.filter((it) => it.urgent || !((snooze[it.key] ?? -1) > month));

  // The year-one "Start here" nudge and the idle-capital coaching line were
  // advice, not answers owed; both went in the UI clean-up (2026-11).

  // (e2) FIRST LOOKS WITH NO BOX. Every broker's first look you could
  // afford stops the clock as it lapses until you say what you buy. Offer
  // the box your own book implies, one click, instead of a blank form.
  if (parcels && !buyBoxSet(game.buyBox) && live.some((it) => it.key.startsWith("early-look:") || it.key.startsWith("broker:"))) {
    const box = suggestBuyBox(game, parcels);
    const key = `buybox-offer:${Math.floor(month / 12)}`;
    if (box && !((snooze[key] ?? -1) > month)) {
      live.push({
        key,
        cat: "deals",
        title: "Brokers are ringing with first looks on anything you can afford — tell them what you buy",
        sub: `from your book: ${(box.uses ?? []).join(", ")} · up to ${usd(box.maxAsk ?? 0)} · ${box.minCap ?? 0}%+ going-in`,
        apply: { label: "Set box", buyBox: box },
        page: "market",
      });
    }
  }

  // ONE ROW PER SUBJECT. The tape re-announced what a standing row already
  // said: "222 E 10th St: covenant breach — cash flow swept" (the engine's
  // condition) sat two rows above "Covenant breach at 222 E 10th St (DSCR
  // 0.16)" (the news of it), and "Motivated seller: 390 E 16th St" above
  // "Start here: 390 E 16th St". The standing row is the one with an action,
  // so the tape's line about the same building yields to it.
  const covered = new Set(live.filter((it) => !it.key.startsWith("news:") && it.bbl).map((it) => it.bbl!));
  for (const it of live) if (!it.bbl && it.attnKey) {
    const b = it.attnKey.split(":")[1];
    if (b && /^\d{6,}$/.test(b)) covered.add(b);
  }
  for (let i = live.length - 1; i >= 0; i--) {
    const it = live[i];
    if (it.key.startsWith("news:") && it.bbl && covered.has(it.bbl)) live.splice(i, 1);
  }

  // Causality order: capital decides deals, deals decide assets, assets are
  // what the city sees. Stable within a category, so the engine's own order
  // (which puts the letters before the gossip) survives.
  // The year-one nudge leads: it is only offered when nothing is urgent, and
  // for a first-time player it is the one row that says what to do. It sat
  // last, under a CITY tag, below the weather.
  // WHAT WANTS AN ANSWER COMES FIRST (UI_IMPROVEMENTS_PLAN §2): anything
  // urgent, then anything with a deadline, soonest first; the rest after, in
  // the causal order. The rail draws the two groups from this order.
  const owed = (it: DocketItem) => (it.urgent ? 0 : it.due !== undefined ? 1 : 2);
  live.sort((a, b) => (b.nudge ? 1 : 0) - (a.nudge ? 1 : 0) || owed(a) - owed(b)
    || (a.due !== undefined && b.due !== undefined ? a.due - b.due : 0) || CAT_ORDER[a.cat] - CAT_ORDER[b.cat]);

  if (!all && live.length > DOCKET_CAP) {
    const folded = live.length - DOCKET_CAP;
    const shown = live.slice(0, DOCKET_CAP);
    shown.push({
      key: "docket-more",
      cat: "world",
      title: `+${folded} more — show all`,
      more: folded,
    });
    return shown;
  }
  return live;
}
