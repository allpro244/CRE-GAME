/**
 * WHO A COMPETITOR IS, WHAT IT IS DOING AND WHAT IT HAS DONE TO YOU, read off the state alone: the deeds' own history, the
 * jobs under way, the deals you lost and each January's net worth. Nothing here is worked out for the page's sake, so a line
 * is there because it happened. panels/CompetitorCards.tsx draws it; state/moneyCards.ts says the new ones as they come.
 */
import type { GameState, Rival } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { usd, usdExact } from "@/ui/format";

type Addr = (bbl: string) => string;
export interface StoryRow { m: number; text: string; bbl?: string; px?: number }
/** Lots with one block number share a block. */
const block = (bbl: string) => bbl.slice(0, 6);
const WORD: Record<string, string> = { multifamily: "apartments", office: "offices", retail: "retail", industrial: "industrial", mixed: "mixed use" };
export const useWord = (u?: string) => WORD[u ?? ""] ?? "building";
const floors = (n: number | undefined) => (n ? `${n} ${n === 1 ? "floor" : "floors"} of ` : "");

/** The spans you held each lot, sold or still yours. */
function yourSpans(g: GameState): Map<string, { bbl: string; a: number; b: number }[]> {
  const by = new Map<string, { bbl: string; a: number; b: number }[]>();
  const add = (bbl: string, a: number, b: number) => { const k = block(bbl); (by.get(k) ?? by.set(k, []).get(k)!).push({ bbl, a, b }); };
  for (const h of Object.values(g.holdings)) add(h.bbl, h.boughtM, Infinity);
  for (const e of g.exits ?? []) add(e.bbl, e.boughtM, e.soldM);
  return by;
}

/** How a firm ended, in a word: only one of the ways is a failure. Null while it trades. */
export function endWord(g: Pick<GameState, "rivals">, r: Rival): string | null {
  if (r.failedM === undefined) return null;
  if (r.takenPrivateM !== undefined) return "Acquired by you";
  const by = r.takenOverBy && g.rivals.find((x) => x.id === r.takenOverBy)?.name;
  if (r.endReason === "absorbed") return `${r.record?.end?.why === "takeover" ? "Bought by" : "Merged into"} ${by || "a competitor"}`;
  return r.endReason === "failed" ? "Failed" : r.endReason === "retired" ? "Retired" : "Closed";
}

/** A firm's last deals and buildings off the deeds' own history, newest first: the log of every firm's moves keeps only the latest few hundred. */
export function dealsOnRecord(g: Pick<GameState, "propertyLog">, name: string, addr: Addr): StoryRow[] {
  const out: StoryRow[] = [];
  for (const [bbl, log] of Object.entries(g.propertyLog ?? {})) for (const e of log) {
    if (e.kind === "trade" && e.party === name) out.push({ m: e.m, bbl, px: e.amount, text: `Bought ${addr(bbl)}${e.otherParty ? ` from ${e.otherParty}` : ""}` });
    else if (e.kind === "trade" && e.otherParty === name) out.push({ m: e.m, bbl, px: e.amount, text: `Sold ${addr(bbl)}${e.party ? ` to ${e.party}` : ""}` });
    else if (e.kind === "delivered" && e.party === name) out.push({ m: e.m, bbl, text: `Completed ${addr(bbl)}: ${floors(e.floors)}${useWord(e.use)}` });
  }
  return out.sort((a, b) => b.m - a.m);
}

/** One turn of a talk with a firm, as the engine kept it (month/talklog.rs). */
function talkText(x: NonNullable<GameState["firmTalks"]>[number], addr: Addr): string {
  const at = x.bbl ? addr(x.bbl) : "the firm", yours = x.yours !== undefined ? usdExact(x.yours) : "", theirs = x.theirs !== undefined ? usdExact(x.theirs) : "";
  switch (x.k) {
    case "no": return `Not selling ${at}`;
    case "open": return `Takes offers for ${at}, named no price`;
    case "ask": return `Asked ${theirs} for ${at}`;
    case "counter": return `Answered your ${yours} for ${at} with ${theirs}`;
    case "took": return `You took its ${theirs} for ${at}`;
    case "offer": return `Offered you ${at} for ${theirs}`;
    case "outbid": return `${x.who} bid ${theirs} for the firm, over your ${yours}`;
    case "lapsed": return `${x.who} withdrew its ${theirs} bid for the firm`;
    case "lost": return `${x.who} bought the firm for ${theirs}`;
    case "overbid": return `Bid ${theirs} for ${x.who}, over your ${yours}`;
    case "withdrew": return `Withdrew its ${theirs} bid for ${x.who}`;
    case "won": return `Bought ${x.who} for ${theirs}`;
    case "loan": return `Bought your defaulted loan on ${at} for ${theirs}`;
    case "deal": return `Took your ${yours} for ${at}`;
    default: return `Refused your ${yours} for ${at}${theirs ? `, asking ${theirs}` : ""}${x.untilM !== undefined ? `. No talks until ${monthLabel(x.untilM)}` : ""}`;
  }
}

/** What has passed between you and this firm, newest first: talks and prices, deals it beat you to, buildings traded, your loans it bought, what it built on your blocks. */
export function withYou(g: GameState, r: Pick<Rival, "id" | "name">, addr: Addr): StoryRow[] {
  const out: StoryRow[] = [], me = g.firm?.short, spans = yourSpans(g);
  for (const b of g.beaten ?? []) if (b.firmId === r.id) out.push({ m: b.m, bbl: b.bbl, px: b.theirs, text: `Outbid you on ${addr(b.bbl)}` });
  // (the last thing said comes first within a month)
  for (const x of [...(g.firmTalks ?? [])].reverse()) if (x.firmId === r.id) out.push({ m: x.m, bbl: x.bbl, text: talkText(x, addr) });
  for (const d of g.takePrivate?.done ?? []) if (d.firmId === r.id) out.push({ m: d.m, px: d.equityPrice, text: "You bought the firm" });
  // (one offered before offers were kept is known from the firm's own log)
  for (const x of g.firmLog ?? []) if (x.firmId === r.id && x.bbl && x.text.endsWith(" to you off market") && !(g.firmTalks ?? []).some((t) => t.k === "offer" && t.bbl === x.bbl && t.m === x.m))
    out.push({ m: x.m, bbl: x.bbl, px: x.px, text: `Offered you ${addr(x.bbl)}` });
  // (one bought before talks were kept is known only while the firm still holds it)
  for (const x of g.firmHeldLoans ?? []) if (x.firmId === r.id && !(g.firmTalks ?? []).some((t) => t.k === "loan" && t.bbl === x.bbl && t.m === x.m)) out.push({ m: x.m, bbl: x.bbl, px: x.paid, text: `Bought your defaulted loan on ${addr(x.bbl)}` });
  for (const [bbl, log] of Object.entries(g.propertyLog ?? {})) for (const e of log) {
    if (e.kind === "trade" && me) {
      if (e.party === r.name && e.otherParty === me) out.push({ m: e.m, bbl, px: e.amount, text: `Bought ${addr(bbl)} from you` });
      else if (e.party === me && e.otherParty === r.name) out.push({ m: e.m, bbl, px: e.amount, text: `Sold you ${addr(bbl)}` });
    } else if (e.kind === "build-start" && e.party === r.name) {
      const by = (spans.get(block(bbl)) ?? []).find((x) => x.bbl !== bbl && e.m >= x.a && e.m <= x.b);
      if (by) out.push({ m: e.m, bbl, text: `Broke ground at ${addr(bbl)}, same block as ${addr(by.bbl)}: ${floors(e.floors)}${useWord(e.use)}` });
    }
  }
  return out.sort((a, b) => b.m - a.m);
}

/** A firm's place by net worth on a January's record, yours among them. */
export function rankAt(g: Pick<GameState, "rivals" | "yearMarks">, id: string, y: number): { rank: number; of: number } | null {
  const eq = new Map<string, number>();
  for (const r of g.rivals) { const p = r.eqHist?.find((x) => x[0] === y); if (p && !(r.failedM !== undefined && r.failedM <= y * 12)) eq.set(r.id, p[1]); }
  const you = (g.yearMarks ?? []).find((x) => x.y + 1 === y);
  if (you) eq.set("you", you.nw);
  const own = eq.get(id);
  return own === undefined ? null : { rank: 1 + [...eq.values()].filter((x) => x > own).length, of: eq.size };
}
/** The largest firm on a January's record, yours included ("you"). */
export function leaderAt(g: Pick<GameState, "rivals" | "yearMarks">, y: number): string | null {
  let best: [string, number] | null = null;
  for (const r of g.rivals) { const p = r.eqHist?.find((x) => x[0] === y); if (p && r.failedM === undefined && (!best || p[1] > best[1])) best = [r.id, p[1]]; }
  const you = (g.yearMarks ?? []).find((x) => x.y + 1 === y);
  return you && (!best || you.nw > best[1]) ? "you" : best?.[0] ?? null;
}

/** The commonest of a list and its share. */
export function mostly<T>(xs: readonly T[]): { it: T; share: number } | null {
  const n = new Map<T, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1])[0];
  return top ? { it: top[0], share: top[1] / xs.length } : null;
}

/** The firms behind on their loans now. */
export const lateFirms = (g: Pick<GameState, "rivals">): Set<string> => new Set((g.rivals ?? []).filter((r) => r.failedM === undefined && (r.stressMs ?? 0) > 0).map((r) => r.id));

/** News of competitors since month `from` that touches you: a job on your block, a firm you have dealt with gone or in default, a new largest firm. `wasLate`: the firms
 *  already in arrears at `from` (lateFirms), so that a spell is told once: a firm can begin one two months deep, so its count cannot say when. */
export function rivalNews(from: number, g: GameState, addr: Addr, wasLate: ReadonlySet<string> = new Set()): (StoryRow & { key: string; sub?: string; firm: string })[] {
  const out: (StoryRow & { key: string; sub?: string; firm: string })[] = [], name = new Map(g.rivals.map((r) => [r.id, r.name]));
  const mine = new Map(Object.keys(g.holdings).map((b) => [block(b), b]));
  for (const j of g.cityJobs ?? []) {
    const by = mine.get(block(j.bbl)), who = j.firmId && name.get(j.firmId);
    if (by && who && !j.orphaned && j.startM > from && j.startM <= g.month && !g.holdings[j.bbl])
      out.push({ key: `rival-job:${j.bbl}:${j.startM}`, firm: j.firmId!, m: j.startM, bbl: j.bbl, text: `${who} broke ground on the block of ${addr(by)}`, sub: `${addr(j.bbl)}, ${floors(j.floors)}${useWord(j.use)}` });
  }
  const late = lateFirms(g), count = (n: number) => `${n} ${n === 1 ? "building" : "buildings"}`;
  for (const r of g.rivals) if (g.street?.[r.id]) {
    if (r.failedM !== undefined && r.failedM > from && r.failedM <= g.month && !r.takenOverBy)
      out.push({ key: `rival-gone:${r.id}`, firm: r.id, m: r.failedM, text: `${r.name} ${endWord(g, r)!.toLowerCase()}`,
        sub: [r.distributed ? `Paid investors ${usd(r.distributed)}` : "", r.bbls.length ? `${count(r.bbls.length)} to sell` : ""].filter(Boolean).join(", ") || undefined });
    if (late.has(r.id) && !wasLate.has(r.id)) out.push({ key: `rival-behind:${r.id}:${g.month}`, firm: r.id, m: g.month, text: `${r.name} is in default`, sub: r.bbls.length ? `Owns ${count(r.bbls.length)}` : undefined });
  }
  const y = Math.floor(g.month / 12);
  if (y > 1 && y * 12 > from) {
    const was = leaderAt(g, y - 1), now = leaderAt(g, y);
    if (now && was && now !== was) out.push({ key: `rival-first:${now}:${y}`, firm: now, m: g.month, text: now === "you" ? "You are now the largest firm" : `${name.get(now)} is now the largest firm`, sub: was === "you" ? "You were" : `${name.get(was) ?? "The last"} was` });
  }
  return out;
}
