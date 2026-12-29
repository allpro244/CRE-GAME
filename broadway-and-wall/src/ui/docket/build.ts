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
import { balloonOf } from "@/ui/loanCharges";
import type { GameState, Loan } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { attentionItems } from "@/iface/gen/sim";
import { cannotSign, letterRead, SAME_SPACE, signingFunds, signingWords, strandedSf, vsMarketWords } from "@/ui/panels/LoiNegotiate";
import { ownedHoldingValue, rentableSf, resolveRec, useRentableSf } from "@/iface/gen/value";
import { withReadStatus } from "@/iface/runtime";
import { dominantUse } from "@/iface/gen/mix";
import { farUnder } from "@/ui/panels/file/read";
import { contractLastM, loanName, loanTests, POOL, ratioOf, testLine, worthSaying } from "@/state/moneyAhead";
import { noteShows, type MonthNote } from "@/state/moneyCards";
import { buyBoxSet, suggestBuyBox } from "@/iface/gen/buybox";
import { fundableNow, locAvailable } from "@/iface/gen/credit";
import { loanTestAhead } from "@/iface/gen/debt";
import { loseWords, usd } from "@/ui/format";
import { askRead } from "@/iface/gen/leasing";
import { moneyLasts } from "@/ui/advisor";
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
  /** Several buildings on one row: it opens the first, and Next goes through the rest. */
  bbls?: string[];
  /** Tail row only: how many rows the cap folded away. */
  more?: number;
  /** Plan-desk exception — Sign / Counter / Decline on the rail. */
  leaseId?: number;
  /** What the Sign button takes from cash, on the button; and why it cannot be pressed today. */
  signCost?: string;
  signOff?: string;
  /** A tenant for a building still going up: nothing is signed until it opens. */
  prelease?: boolean;
  /** Their last word: sign or decline, no second counter. */
  final?: boolean;
  /** The year-one nudge: the next rung, first on the desk under its own tag. */
  nudge?: boolean;
  /** The last month to answer (the engine's `lastM`): the row sits under "Answer by". */
  due?: number;
  /** A tenant's relief or give-back letter: Grant / Decline on the row (store answerAsk). */
  askId?: number;
  /** The building a tenant is leaving, with no broker to let the space again: Hire broker on the row. */
  hire?: string;
  /** Why Grant cannot be pressed today. */
  askOff?: string;
  /**
   * A letter far under market because the building's own ask is (playtest
   * M5): no one-click Sign; the row opens the ask instead.
   */
  askFix?: string;
  /** A letter far under market: the row opens it, and does not sign it in one click. */
  viewLoi?: boolean;
  /** A one-click fix the row offers — the rail's Apply button. */
  apply?: { label: string; buyBox?: import("@/shared/types/engine/buybox").BuyBox };
}

/** How far under its appraisal your own asking price is worth a row. A display threshold. */
const LOW_ASK = 0.2;
/** How much of a building's commercial space stands empty before it is worth a row. A display threshold. */
const EMPTY_SHARE = 0.25;
/** How many rows the rail shows before folding the rest into a tail line. */
const DOCKET_CAP = 10;
/** A snooze is a season, not a dismissal — the item comes back in three months. */
const SNOOZE_MONTHS = 3;
/**
 * The month a row put off comes back: in three months, or a month before its answer is due if that is sooner. None for
 * a row that is due this month: hidden, it would run out unseen.
 */
export function snoozeUntil(it: DocketItem, month: number): number | undefined {
  if (it.due === undefined) return month + SNOOZE_MONTHS;
  if (it.due <= month) return undefined;
  return Math.max(month + 1, Math.min(month + SNOOZE_MONTHS, it.due - 1));
}
const USE_WORD: Record<string, string> = { office: "office", retail: "retail", industrial: "industrial", multifamily: "apartments", mixed: "mixed use" };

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
    head === "renewed" || head === "bank-seized" || head.startsWith("fund-") ||
    // A construction capital call is the firm's own money being demanded,
    // not a deal being negotiated — it reads as capital or it reads wrong.
    head === "capital-call" || head.startsWith("job-") || head === "taken" || head.startsWith("exchange")
  ) return "capital";
  if (
    head === "lease-roll" || head === "nonrenew" || head === "leaving" || head === "bts" || head === "tenant-ask" ||
    head === "capital-plan" || head === "parts-due" || head === "ti-book" || head === "ti-book-fund" ||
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
  if (head === "facility-sweep" || head === "workout") return true;
  if (head === "cash" || head === "cash-runway" || head === "line-over" || head === "fund-short") return true;
  // A loan that will roll on its own is a notice, not an emergency.
  if (head === "balloon") return !key.includes(":far") && !key.endsWith(":rolls");
  if (head === "facility-balloon" || head === "fund-close" || head === "fund-barred") return key.endsWith(":near");
  return false;
}

export function buildDocket(
  game: GameState,
  parcels: ParcelTable | null,
  snooze: Record<string, number>,
  /** The tail row expands the docket: nothing is capped once asked for. */
  all = false,
  /** What the month brought that no state field keeps (state/moneyCards.ts). */
  notes: readonly MonthNote[] = [],
): DocketItem[] {
  const items: DocketItem[] = [];
  const month = game.month;
  const addr = (bbl: string) => parcels?.[bbl]?.address ?? bbl;
  // Which building, what they pay, how that sits against the market, what signing takes. A renewal leads with the
  // change from the rent paid today: "at market" on its own hid a cut of a quarter.
  const names = (bbls: string[]) => bbls.slice(0, 3).map(addr).join(", ") + (bbls.length > 3 ? `, ${bbls.length - 3} more` : "");
  const letterTerms = (l: (typeof game.lois)[number]) => {
    const r = parcels ? letterRead(game, parcels, l) : null;
    const left = parcels ? strandedSf(game, parcels, l).left : 0;
    const sitting = l.kind === "renewal" && l.tenantIdx !== undefined ? game.holdings[l.bbl]?.tenants[l.tenantIdx] : undefined;
    const now = sitting?.rentPsf, feet = sitting ? Math.round(sitting.sf - l.sf) : 0, back = sitting && Math.abs(feet) < SAME_SPACE ? 0 : feet;
    const move = now ? Math.round((l.rentPsf / now - 1) * 100) : 0;
    const rent = now
      ? `$${now.toFixed(2)} to $${l.rentPsf.toFixed(2)}/sf (${move === 0 ? "flat" : `${move < 0 ? "−" : "+"}${Math.abs(move)}%`})`
      : `$${l.rentPsf.toFixed(2)}/sf`;
    return [
      l.stage === "countered" ? "Best and final" : "",
      addr(l.bbl),
      `${Math.round(l.sf).toLocaleString()} sf${back > 0 ? ` (gives back ${back.toLocaleString()})` : ""}`,
      `${(l.termM / 12).toFixed(l.termM % 12 ? 1 : 0)} yr`,
      rent + (r && r.market > 0 ? `, ${vsMarketWords(r.vsMkt)}` : ""),
      l.freeM ? `${l.freeM}\u00a0mo\u00a0free` : "",
      left > 0 ? `leaves ${left.toLocaleString()} sf unleasable` : "",
      r ? signingWords(l, r.bill) : "",
    ].filter(Boolean).join(", ");
  };

  // A TENANT'S REQUEST, IN FULL: Grant answers it in one click, so the row says what it gives away.
  const askTerms = (a: NonNullable<typeof game.asks>[number]) => {
    const n = (x: number) => Math.round(x).toLocaleString();
    const read = askRead(game, a.id);
    const lost = a.kind === "giveback" ? a.currentPsf * (a.giveSf ?? 0) : (a.currentPsf - a.askPsf) * a.sf;
    return [
      addr(a.bbl),
      a.kind === "giveback" ? `gives back ${n(a.giveSf ?? 0)} of ${n(a.sf)} sf` : `rent $${a.currentPsf.toFixed(2)} to $${a.askPsf.toFixed(2)}/sf on ${n(a.sf)} sf`,
      `about ${usd(lost)}/yr less rent`,
      a.kind !== "giveback" && a.addM > 0 ? `+${+(a.addM / 12).toFixed(1)} yr term` : "",
      read ? `legal fee ${usd(read.legal)}` : "",
      read ? `tenant's money, est.: ${moneyLasts(a, read)}` : "",
      "if declined, full rent stays due",
    ].filter(Boolean).join(", ");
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
  const rolls: { bbl: string; label: string; key: string }[] = [];
  // FIRST LOOKS FOLD (first time player 11). Five brokers' first looks, all "this month" and all in red, pushed a
  // building's only tenant leaving off the list. Two or more are one row.
  const looks: { label: string; due?: number; attnKey: string }[] = [];
  // WORN PARTS FOLD TOO: a firm of 17 buildings taken over put a dozen rows on the list and pushed the rest under "Show more".
  const unpaid: { bbl: string; label: string; key: string }[] = [];
  const worn: { bbl: string; label: string; key: string; cost: number; lose: number }[] = [];
  // BANK-OWNED LISTINGS FOLD: six came up in one month and pushed the player's own buildings under "Show more"
  const reo: { bbl: string; label: string; key: string }[] = [];
  // YOUR LEASING TEAM'S ANSWER IS NOT YOURS: it turned down the renewal of a building's only tenant, and the row said "you declined"
  const declined = (bbl: string | undefined, words: string) => (bbl && (game.autoLeaseLog ?? []).some((x) => x.bbl === bbl && x.v === "passed")
    ? words.replace("you declined the renewal", "your leasing team declined its renewal offer") : words);
  const attn = attentionItems(game, parcels);
  const have = () => fundableNow(game, parcels!);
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
    if (head === "sweep") continue;   // (a row a loan, below)
    if (head === "balloon" && a.key.endsWith(":rolls")) { rolls.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key }); continue; }
    if (head === "parts-due") { worn.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key, cost: a.cost ?? 0, lose: a.lose ?? 0 }); continue; }
    if (head === "capital-plan") { unpaid.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key }); continue; }
    if (head === "reo") { reo.push({ bbl: a.key.split(":")[1], label: a.label, key: a.key }); continue; }
    if (head === "early-look") { looks.push({ label: a.label, due: a.lastM, attnKey: a.key }); continue; }
    // A CONTRACT HAS A LAST MONTH (click count 1): with none on its row it sat under Notices and could be put off past
    // the closing, and the deposit went.
    const deal = head === "contract" ? game.talks?.[a.key.slice(9)] : undefined;
    const leaseId = a.key.startsWith("loi:") ? Number(a.key.slice(4)) : undefined;
    const letter = leaseId !== undefined ? game.lois.find((l) => l.id === leaseId) : undefined;
    // A LETTER FAR UNDER MARKET (playtest M5): signing it in one click locks
    // that rent in for the term, so the row has no Sign. Where the building's
    // own ask is the cause, the row says so and opens the ask.
    const low = letter && parcels ? farUnder(game, parcels, letter) : undefined;
    const bill = letter && parcels ? letterRead(game, parcels, letter).bill : undefined;
    const funds = letter && parcels ? signingFunds(game, parcels, letter) : undefined;
    const ask = a.key.startsWith("tenant-ask:") ? game.asks?.find((x) => x.id === Number(a.key.split(":")[1])) : undefined;
    const legal = ask ? askRead(game, ask.id)?.legal ?? 0 : 0;
    items.push({
      key: a.key,
      cat: catForKey(a.key),
      // A critical item (missed payments, an accelerated facility, a seized
      // bank) cannot be snoozed: "Later" on it hid a three-month receiver window.
      urgent: urgentKey(a.key) || a.critical || (letter?.referred || (deal && contractLastM(deal) <= month) ? true : undefined),
      title: head === "nonrenew" ? declined(a.key.split(":")[1], a.label)
        : a.label,
      // THE TERMS ON THE ROW. Sign / Counter / Decline sat on a line that
      // said only "LOI from X" — a blind decision. The letter's own size,
      // term, rent against the market the Deals desk quotes, and the cheque
      // to sign it, in one line; the leasing desk's reason after it.
      sub: letter ? letterTerms(letter) + (low?.why ? `. ${low.why.replace(/\.$/, "")}` : "")
        : ask ? askTerms(ask) : deal?.deposit ? `Deposit at risk ${usd(deal.deposit)}` : undefined,
      attnKey: a.key,
      // THE VERBS ON THE ROW (UI_IMPROVEMENTS_PLAN §2): a letter is answered
      // from the map, plan or no plan; Counter still opens its own box on Deals.
      leaseId: letter && !low?.far ? leaseId : undefined,
      signCost: bill && letter!.kind !== "prelease" && !bill.fund ? usd(Math.max(0, bill.now)) : undefined,
      signOff: funds && !funds.ok ? cannotSign(funds) : undefined,
      prelease: letter?.kind === "prelease" || undefined,
      final: letter?.stage === "countered" || letter?.countered || undefined,
      askFix: low?.askLow ? letter!.bbl : undefined,
      viewLoi: low?.far || undefined,
      due: a.lastM ?? (deal && contractLastM(deal)),
      askId: ask?.id,
      hire: (head === "leaving" || head === "nonrenew") && !game.holdings[a.key.split(":")[1]]?.broker ? a.key.split(":")[1] : undefined,
      askOff: ask && parcels && have() < legal
        ? `Legal fee ${usd(legal)}. Cash and credit ${usd(Math.max(0, have()))}.` : undefined,
      bbl: letter?.bbl ?? ask?.bbl,   // (the news of the same request then yields to this row)
      page: letter ? "deals" : undefined,
    });
  }

  if (reo.length === 1) items.push({ key: reo[0].key, attnKey: reo[0].key, cat: "deals", title: reo[0].label });
  else if (reo.length) items.push({ key: `reo:${reo.map((r) => r.bbl).sort().join(",")}`, cat: "deals", title: `${reo.length} bank-owned buildings for sale`, sub: names(reo.map((r) => r.bbl)), bbls: reo.map((r) => r.bbl) });

  if (looks.length === 1) items.push({ key: looks[0].attnKey, attnKey: looks[0].attnKey, cat: "deals", title: looks[0].label, due: looks[0].due });
  else if (looks.length) {
    const first = Math.min(...looks.map((l) => l.due ?? month));
    items.push({ key: `early-looks:${looks.map((l) => l.attnKey.split(":")[1]).sort().join(",")}`, cat: "deals", title: `${looks.length} brokers' first looks, the first ends ${monthLabel(first)}`, sub: names(looks.map((l) => l.attnKey.split(":")[1])), due: first,
      bbls: [...looks].sort((a, b) => (a.due ?? month) - (b.due ?? month)).map((l) => l.attnKey.split(":")[1]) });
  }

  for (const ls of letterGroups.values()) {
    if (ls.length < 3) continue;
    const l0 = ls[0];
    const rents = ls.map((l) => l.rentPsf);
    const lo = Math.min(...rents), hi = Math.max(...rents);
    const gaps = parcels ? ls.map((l) => letterRead(game, parcels, l)).filter((r) => r.market > 0).map((r) => r.vsMkt) : [];
    const gLo = gaps.length ? vsMarketWords(Math.min(...gaps)) : "", gHi = gaps.length ? vsMarketWords(Math.max(...gaps)) : "";
    // "4% to 20% over market" where both are on the same side of it
    const side = (w: string) => w.replace(/^\d+% /, "");
    const gapWord = !gaps.length ? "" : gLo === gHi ? `, ${gLo}` : `, ${side(gLo) === side(gHi) ? gLo.split(" ")[0] : gLo} to ${gHi}`;
    const rec = parcels?.[l0.bbl];
    const use = l0.use ?? (rec ? dominantUse(rec) : undefined);
    const askLow = !!parcels && ls.some((l) => farUnder(game, parcels, l).askLow);
    items.push({
      key: `lois:${l0.bbl}:${use ?? ""}:${ls.map((l) => l.id).sort((a, b) => a - b).join(",")}`,
      cat: "deals",
      title: `${addr(l0.bbl)}: ${ls.length} LOIs${use ? `, ${USE_WORD[use] ?? use}` : ""}`,
      sub: `$${lo.toFixed(2)}${hi - lo >= 0.005 ? ` to $${hi.toFixed(2)}` : ""}/sf${gapWord}${askLow ? ". Your asking rent is below market" : ""}`,
      // the last month to answer, as a single letter's row counts it (the engine's `lastM`), not the month it is gone
      due: Math.min(...ls.map((l) => l.expiresM)) - 1,
      bbl: l0.bbl,
      page: "deals",
      askFix: askLow ? l0.bbl : undefined,
    });
  }

  // THE NEXT PAYDOWN, WHEN IT IS LARGE (playtest I2; first time player 1). A failed loan test takes principal out of
  // cash. The row is up from the first month the building fails, in the loan's free first year too, for coverage and
  // for loan to value (moneyAhead.ts), and is red: it cannot be put off, because the test will not be.
  if (parcels) {
    const said = loanTests(game, parcels).filter(worthSaying), line = locAvailable(game, parcels);
    for (const t of said) {
      const pool = t.bbl === POOL, paid = pool ? 0 : game.holdings[t.bbl].loan!.curedPaid, key = `loan-test:${t.bbl}`;
      // THREE TESTS IN ONE MONTH: each row alone said it would take $600K of $1.91M, and no row that the three took all of it
      const same = said.filter((x) => x.testM === t.testM), all = same.reduce((n, x) => n + x.need, 0);
      const gap = t.need - t.have, drawn = gap > 0 && line >= gap ? `Draw ${usd(gap)} on your credit line, or nothing is paid and the lender sweeps cash flow` : "";
      items.push({
        key, attnKey: key, cat: "capital", bbl: pool ? undefined : t.bbl,
        urgent: game.noAutoCure ? undefined : true,
        due: t.testM - 1,
        title: testLine(t, loanName(t.bbl, addr), !game.noAutoCure),
        sub: `${t.kind} ${ratioOf(t.kind, t.at)}, ${t.kind === "DSCR" ? "min" : "max"} ${ratioOf(t.kind, t.limit)}. ${game.noAutoCure ? "Automatic paydown is off" : gap > 0 ? drawn || "If short, nothing is paid and the lender sweeps cash flow" : "Paid automatically. Pay down, refinance or sell first"}${(paid ?? 0) >= 1000 ? `. ${usd(paid!)} paid so far` : ""}${!game.noAutoCure && same.length > 1 ? `. ${same.length} tests that month, ${usd(all)} in all` : ""}`,
      });
    }
  }
  for (const n of notes) if (noteShows(n, month)) items.push({ key: n.key, attnKey: n.bbl ? undefined : n.key, cat: n.bbl ? "assets" : "capital", title: n.title, sub: n.sub, bbl: n.bbl });

  // A TENANT WHO LEFT, FOR ONE MONTH (playtest I1). A departure at term was
  // a news line and nothing else; the deed's record keeps it (history.ts
  // "tenant-out"), and the docket carries it the month it happens, one row
  // a building, with the reason the engine recorded.
  for (const [bbl, h] of Object.entries(game.holdings)) {
    const outs = (game.propertyLog?.[bbl] ?? []).filter((e) => e.kind === "tenant-out" && e.m >= month - 1
      && !(h.wentDark?.q === month && h.wentDark.name === e.party));   // (a bankruptcy has its own row the month it comes)
    if (!outs.length) continue;
    const sfOut = outs.reduce((a, e) => a + (e.sf ?? 0), 0);
    const first = outs[0];
    // what their leaving took from your cash, off the engine's own line for the month (leasingmonth.rs "Lease expiry")
    const paid = (game.news ?? []).filter((n) => outs.some((e) => e.m === n.q) && n.text.startsWith(`Lease expiry · ${addr(bbl)} · `))
      .flatMap((n) => { const x = /\$(\d+)K make-ready · (\d+) month/.exec(n.text); return x ? [{ k: Number(x[1]), mo: Number(x[2]) }] : []; });
    // (a partner in the building has paid its share of it)
    const paidK = Math.round(paid.reduce((a, x) => a + x.k, 0) * (1 - Math.max(0, h.jv?.share ?? 0)));
    const bill = !paid.length ? "" : `. ${paidK > 0 ? `Make-ready $${paidK.toLocaleString()}K paid` : "Make-ready"}, ${Math.max(...paid.map((x) => x.mo))} mo until it can be leased`;
    items.push({
      key: `out:${bbl}:${first.m}`,
      cat: "assets",
      title: outs.length === 1
        ? `${first.party ?? "A tenant"} left ${addr(bbl)}`
        : `${outs.length} tenants left ${addr(bbl)}`,
      sub: outs.length === 1
        ? `${Math.round(sfOut).toLocaleString()} sf${first.amount ? ` at $${first.amount.toFixed(2)}/sf` : ""}${first.outcome ? `, ${declined(bbl, first.outcome)}` : ""}${bill}`
        : `${Math.round(sfOut).toLocaleString()} sf: ${outs.map((e) => e.party).join(", ")}${bill}`,
      bbl: h.bbl,
    });
  }

  // A PRICE LEFT BEHIND: a listing keeps the price it was given, and one stood at $173K for three years while the lot rose to
  // $337K. Every offer over it read as a good one.
  if (parcels) for (const h of Object.values(game.holdings)) {
    const sale = h.sale;
    if (!sale || sale.unsolicited || sale.offer?.contract) continue;
    const { value, pending } = withReadStatus(() => ownedHoldingValue(game, parcels, h));
    if (pending || !(sale.ask < value * (1 - LOW_ASK))) continue;
    items.push({ key: `low-ask:${h.bbl}`, cat: "deals", title: `${addr(h.bbl)}: asking ${usd(sale.ask)}, ${Math.round((1 - sale.ask / value) * 100)}% under its appraisal`, sub: `Listed ${monthLabel(sale.listedM)}. Appraised at ${usd(value)}. Change the price or delist`, bbl: h.bbl });
  }

  // YOUR FUND'S LAST YEAR: the engine says it in five single months, and the clock need not stop in any of them. What is
  // unsold on the day goes to its investors.
  if (game.fund && !game.fund.settled) {
    const f = game.fund, end = f.extendedTo ?? f.lifeEndM, left = Object.values(game.holdings).filter((h) => h.fundOwned || (h.fundShare ?? 0) > 0).length;
    if (left > 0 && end >= month && end - month <= 12 && !items.some((it) => it.key.startsWith("fund-end:")))
      items.push({ key: `fund-last:${f.raisedM}`, cat: "capital", due: end, title: `Fund ends ${monthLabel(end)}, ${left} building${left === 1 ? "" : "s"} to sell`, sub: f.extendedTo === undefined ? "What is not sold then has 2 yr more" : "What is not sold goes to its investors", page: "investors" });
  }

  // APARTMENTS EMPTYING (first time player 28: three flats of four went over a skipped year, and the first word was the
  // lender's). They write no letters, so a building under 75% leased that was over it within the year has a row.
  for (const [bbl, h] of Object.entries(game.holdings)) {
    const rec = parcels ? resolveRec(parcels, game, bbl) : null;
    if (!rec || !(useRentableSf(rec, "multifamily") > 0) || h.occ === undefined || h.occ >= 0.75) continue;
    if (h.renovatingUntilM !== undefined && month < h.renovatingUntilM) continue;
    // (the building's own quarterly record, shops and all: month, occupancy in thousandths)
    const was = (h.hist ?? []).filter((r) => r[0] >= month - 12 && r[0] > h.boughtM).reduce<number[] | null>((a, r) => (!a || r[1] > a[1] ? r : a), null);
    if (!was || was[1] < 750) continue;
    items.push({ key: `flats-empty:${bbl}`, cat: "assets", title: `${addr(bbl)}: apartments ${Math.round(h.occ * 100)}% leased`, sub: `${Math.round(was[1] / 10)}% in ${monthLabel(was[0])}`, bbl, page: "leasing" });
  }

  // SPACE STANDING EMPTY: a tenant that left had a row for two months and the space it left had none. A building with a
  // quarter or more of its commercial space vacant has a row until it is let; two or more are one row.
  const empty: { bbl: string; vacant: number; of: number }[] = [];
  for (const [bbl, h] of Object.entries(game.holdings)) {
    if (h.groundLeased || game.developments?.[bbl] || (h.renovatingUntilM !== undefined && month < h.renovatingUntilM)) continue;
    const rec = parcels ? resolveRec(parcels, game, bbl) : null;
    if (!rec || rec.class === "land") continue;
    const of = Math.max(0, rentableSf(rec) - useRentableSf(rec, "multifamily")), vacant = of - h.tenants.reduce((n, t) => n + t.sf, 0);
    if (of > 0 && vacant >= EMPTY_SHARE * of) empty.push({ bbl, vacant, of });
  }
  empty.sort((a, b) => b.vacant - a.vacant);
  const sfOf = (n: number) => Math.round(n).toLocaleString();
  if (empty.length === 1) items.push({ key: `vacant:${empty[0].bbl}`, cat: "assets", title: `${addr(empty[0].bbl)}: ${sfOf(empty[0].vacant)} sf vacant`, sub: `${Math.round((1 - empty[0].vacant / empty[0].of) * 100)}% of its commercial space leased`, bbl: empty[0].bbl, page: "leasing" });
  else if (empty.length) items.push({ key: `vacant-fold:${empty.map((x) => x.bbl).sort().join(",")}`, cat: "assets", title: `${sfOf(empty.reduce((n, x) => n + x.vacant, 0))} sf vacant at ${empty.length} buildings`, sub: names(empty.map((x) => x.bbl)), bbls: empty.map((x) => x.bbl) });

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
        sub: rows.map((r) => addr(r.bbl)).join(", "),
        page: "debt",
      });
    }
  };
  // A CASH SWEEP wants you the month it starts; after that it is a notice, with what ends it. Those going on fold into one row.
  const going: { bbl: string; ends: string }[] = [];
  for (const [bbl, h] of Object.entries(game.holdings)) {
    const l = h.loan, rec = parcels?.[bbl];
    if (!l?.sweep) continue;
    // (a bond loan's sweep ends a little over its test: playerloans.rs sweep_ends_at)
    const pay = rec && !l.trap ? loanTestAhead(rec, game, h, parcels)?.fails?.need ?? 0 : 0;
    const ends = `${pay > 0 ? `Pay about ${usd(pay)} to end it, or pass` : "Ends after"} 2 quarter-end tests in a row`;
    if ((l.breachMs ?? 0) <= 1) items.push({ key: `sweep:${bbl}`, attnKey: `sweep:${bbl}`, cat: "capital", urgent: true, title: `${addr(bbl)}: loan covenant breach. Lender is sweeping cash flow`, sub: ends, bbl });
    else going.push({ bbl, ends });
  }
  if (going.length === 1) items.push({ key: `sweep:${going[0].bbl}`, attnKey: `sweep:${going[0].bbl}`, cat: "capital", title: `${addr(going[0].bbl)}: cash sweep`, sub: going[0].ends, bbl: going[0].bbl });
  else if (going.length) items.push({ key: `sweep-fold:${going.map((x) => x.bbl).sort().join(",")}`, cat: "capital", title: `Cash sweep at ${going.length} buildings`, sub: names(going.map((x) => x.bbl)), page: "debt" });
  if (worn.length === 1) items.push({ key: worn[0].key, cat: "assets", title: worn[0].label, attnKey: worn[0].key, bbl: worn[0].bbl });
  else if (worn.length) items.push({
    // (the key names the parts, so a row put off comes back when another wears out)
    key: `parts-fold:${worn.map((w) => w.key.slice(10)).sort().join(",")}`, cat: "assets",
    title: `Parts due at ${worn.length} buildings, ${usd(worn.reduce((n, w) => n + w.cost, 0))} to replace, ${loseWords(worn.reduce((n, w) => n + w.lose, 0), worn.reduce((n, w) => n + w.cost, 0))}`, sub: names(worn.map((w) => w.bbl)), bbls: worn.map((w) => w.bbl),
  });
  if (unpaid.length === 1) items.push({ key: unpaid[0].key, cat: "assets", title: unpaid[0].label, attnKey: unpaid[0].key, bbl: unpaid[0].bbl });
  else if (unpaid.length) items.push({
    key: `repairs-fold:${unpaid.map((w) => w.key.slice(13)).sort().join(",")}`, cat: "assets",
    title: `No cash for planned repairs at ${unpaid.length} buildings. Condition will decline`, sub: names(unpaid.map((w) => w.bbl)), bbls: unpaid.map((w) => w.bbl),
  });
  fold(rolls, "rolls-fold", (n) => `${n} loans due within 12 mo, renewing automatically`, false);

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
        title: `${addr(bbl)}: ${suffix ? "mezzanine loan" : "loan"} due in ${left} mo`,
        sub: `${usd(balloonOf(ln, month))} due ${monthLabel(ln.maturityM)}`,
        bbl,
        page: "debt",
      });
    }
  };
  const hasRow = (bbl: string, name: string) => attn.some((a) => ["lease-roll", "leaving", "nonrenew"].some((k) => a.key.startsWith(`${k}:${bbl}:${name}:`)))
    || game.lois.some((l) => l.kind === "renewal" && l.bbl === bbl && l.name === name);
  for (const [bbl, h] of Object.entries(game.holdings)) {
    horizon(bbl, h.loan, "");
    horizon(bbl, h.mezz, ":mezz");

    // A third of the rent roll rolling inside a year is one negotiation
    // pretending to be several — the leasing desk should see it as one file.
    if (!h.groundLeased && h.tenants.length > 0) {
      let leased = 0;
      let rolling = 0, first = Infinity, unsaid = false;   // (nothing to add where every one of them has a row of its own)
      for (const t of h.tenants) {
        leased += t.sf;
        if (t.endM - month <= 12) { rolling += t.sf; first = Math.min(first, t.endM); if (!hasRow(bbl, t.name)) unsaid = true; }
      }
      if (unsaid && leased > 0 && rolling / leased > 0.35) {
        items.push({
          key: `roll-cluster:${bbl}`,
          cat: "assets",
          title: `${addr(bbl)}: ${Math.round((rolling / leased) * 100)}% of commercial leases expire within 12 mo`,
          sub: `${Math.round(rolling).toLocaleString()} of ${Math.round(leased).toLocaleString()} sf, the first in ${monthLabel(Math.max(month, first))}`,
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
        title: `Portfolio facility with ${game.facility.lender} due in ${left} mo`,
        sub: `${usd(balloonOf(game.facility, month))} due ${monthLabel(game.facility.maturityM)}`,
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
        title: `${addr(bbl)} opens ${left === 0 ? "this month" : `in ${left} mo`}`,
        sub: `${Math.round(d.sf).toLocaleString()} sf, delivers ${monthLabel(d.deliverM)}`,
        bbl,
      });
    }
  }

  // (c) This month's tape — the news the tick just wrote, warnings and events
  // ahead of gossip, four lines at most, once what is not yours is out: the town's own four took every place, and six of
  // ten of the player's own news were never on the list.
  const rank = (k: string) => (k === "warn" ? 0 : k === "event" ? 1 : 2);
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
  const tape = (game.news ?? []).filter((n) => n.q === month).map((n) => ({ n, subject: n.bbl ?? bblIn(n.text) }))
    .filter((x) => !!x.subject && !!game.holdings[x.subject])
    .sort((a, b) => rank(a.n.kind) - rank(b.n.kind));
  let told = 0;
  tape.forEach(({ n, subject }, i) => {
    if (!subject || told >= 4) return;
    let key = `news:${n.q}:${n.text.replace(/\s+/g, " ").slice(0, 48)}`;
    if (used.has(key)) key = `${key}:${i}`;
    used.add(key);
    // THE DESK IS FOR WHAT IS YOURS OR WANTS AN ANSWER (UI clean-up, 2026-11).
    // The city's own news, other firms' trades included, is not a desk item
    // (the Tape page that carried it was removed, 2026-12-12; the closed
    // sales are under Books, All sales); a first look you are offered has
    // its own row above.
    // (you pressed Close yourself: the deed and its loan are no news to you, and each stood here as an open item)
    if (n.kind === "deal" && game.holdings[subject].boughtM === month) return;
    // (nor is a lease you have just signed, or the letter auto-lease passed to you once it is answered: "needs your approval" came up
    // after the signature)
    if (n.text.startsWith("Signed: ") || (/ referred .+ to you: /.test(n.text) && !game.lois.some((l) => l.bbl === subject))) return;
    told++;
    items.push({
      key,
      cat: n.kind === "deal" ? "deals" : "assets",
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
  if (parcels && !buyBoxSet(game.buyBox) && live.some((it) => it.key.startsWith("early-look") || it.key.startsWith("broker:"))) {
    const box = suggestBuyBox(game, parcels);
    const key = `buybox-offer:${Math.floor(month / 12)}`;
    if (box && !((snooze[key] ?? -1) > month)) {
      live.push({
        key,
        cat: "deals",
        title: "No buying criteria: brokers call about every building you can afford",
        sub: `Suggested: ${(box.uses ?? []).map((u) => USE_WORD[u] ?? u).join(", ")}, up to ${usd(box.maxAsk ?? 0)}${box.minCap ? `, going-in cap ${box.minCap}% or more` : ""}`,
        apply: { label: "Set buying criteria", buyBox: box },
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
  // (a row that stands for months is the same news only in the month it began)
  const old = (it: DocketItem) => /^(vacant|leaving):/.test(it.key) || (/^(nonrenew|job-setback|plans|bts):/.test(it.key) && !new RegExp(`:${month}(:|$)`).test(it.key));
  const covered = new Set(live.filter((it) => !it.key.startsWith("news:") && it.bbl && !old(it)).map((it) => it.bbl!));
  for (const it of live) if (!it.bbl && it.attnKey && !old(it)) {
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
  // Your own buildings and contracts before what is only offered to you, whatever its date (first time player 11).
  const offered = (it: DocketItem) => /^(early-looks?|firm-offer|broker|watch|reo|note|private-ask|private-borrow|street-book|take-private|buybox-offer)\b/.test(it.key);
  const owed = (it: DocketItem) => it.urgent ? 0 : (it.due !== undefined ? 1 : 3) + (offered(it) ? 1 : 0);
  live.sort((a, b) => (b.nudge ? 1 : 0) - (a.nudge ? 1 : 0) || owed(a) - owed(b)
    || (a.due !== undefined && b.due !== undefined ? a.due - b.due : 0) || CAT_ORDER[a.cat] - CAT_ORDER[b.cat]);

  if (!all && live.length > DOCKET_CAP) {
    const folded = live.length - DOCKET_CAP;
    const shown = live.slice(0, DOCKET_CAP);
    shown.push({
      key: "docket-more",
      cat: "world",
      title: `Show ${folded} more`,
      more: folded,
    });
    return shown;
  }
  return live;
}
