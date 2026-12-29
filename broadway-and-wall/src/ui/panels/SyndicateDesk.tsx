import { useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel, START_YEAR } from "@/shared/types";
import { ffAvailable, syndicateView } from "@/iface/gen/syndicate";
import { reputationNow, rankStreet, playerTerms, bandIdx, nextBandNeeds } from "@/iface/gen/reputation";
import { BANDS } from "@/shared/reputation";
import { cityAttractiveness, committedTotal } from "@/iface/gen/investors";
import { INVESTOR_TYPES, EQUITY_PER_HEAD } from "@/shared/investors";
import { resolveRec } from "@/iface/gen/value";
import { usd } from "@/ui/format";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import "@/ui/cleanup-capital.css";
import { fundName } from "@/ui/kit/Owner";

/** A fraction as a whole percent. */
const pts = (x: number) => `${x > 0 ? "+" : ""}${x.toFixed(1).replace("-", "−")}`;
const pc = (x: number) => `${Math.round(x * 100)}%`;

/** The engine's name for a record its own growth implies (engine-rs reputation.rs). */
const GROWTH = "Track record implied by the firm's growth";

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st. */
export function ordinal(n: number): string {
  const v = Math.abs(Math.round(n));
  const t = v % 100;
  if (t >= 11 && t <= 13) return `${v}th`;
  return `${v}${v % 10 === 1 ? "st" : v % 10 === 2 ? "nd" : v % 10 === 3 ? "rd" : "th"}`;
}

import { Row } from "@/ui/panels/shared";
import { useNativeReads } from "@/state/nativeReads";

/**
 * OUTSIDE EQUITY, DEAL BY DEAL (syndicate.ts). The friends-and-family network:
 * how much it holds, what is in your live deals, and what every deal it was in
 * paid it back — the record anyone you ask for money next will read.
 */
export function SyndicateDesk({ part }: { part: "record" | "capital" }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cap = game.ffNetwork?.cap ?? Math.max(0, Math.round(game.nwHistory?.[0] ?? 0));
  const avail = ffAvailable(game);
  const live = Object.keys(game.syndications ?? {});
  const closed = [...(game.synClosed ?? [])].reverse();
  const rep = reputationNow(game);
  const terms = playerTerms(game);
  const everyone = rankStreet(game), me = everyone.find((f) => f.id === "you");
  // the five at the top, and you
  const street = [...everyone.slice(0, 5), ...(me && me.rank > 5 ? [me] : [])];
  const [allRows, setAllRows] = useState(false);
  const FEW = 5;
  const pending = game.reputation?.pending;
  // OUTSIDE MONEY RAISED: a syndicate live or wound up, a raise open, or a
  // fund (live or in the history). Until then the deal-by-deal record is the
  // firm's own deals scored for a pitch nobody has heard yet.
  const oneDeal = live.length > 0 || Object.keys(game.raises ?? {}).length > 0;
  const raisedOutside = live.length > 0 || closed.length > 0 || Object.keys(game.raises ?? {}).length > 0
    || !!game.fund || (game.fundHistory ?? []).length > 0;
  const evRows = rep.evidence.map((e) => {
    if (e.kind === "fund") return { e, name: fundName(game), note: game.reputation?.fund ? `${game.reputation.fund.mult.toFixed(2)}x if wound up today${e.ev < 0 ? ", counts while under 0.90x" : ""}` : "" };
    const d = e.bbl ? game.reputation?.held?.find((x) => x.bbl === e.bbl) : undefined;
    if (!d) return { e, name: e.kind === "derived" ? "Firm growth" : e.label, note: e.offM ? `off the record ${monthLabel(e.offM)}` : "" };
    return { e, name: resolveRec(parcels, game, d.bbl)?.address ?? d.bbl, note: `${d.mult.toFixed(2)}x if sold today${e.ev < 0 ? ", counts while under 0.90x" : ""}` };
  });
  // growth is written once for each size reached, all in the month of the last: five rows of one name, and a loss that has gone
  // off the record says nothing
  const growth = evRows.filter(({ e }) => e.kind === "derived"), rest = evRows.filter(({ e }) => e.kind !== "derived" && !(e.offM && e.offM <= game.month));
  const history = [...rest, ...(growth.length ? [{ ...growth[growth.length - 1], e: { ...growth[growth.length - 1].e, now: growth.reduce((a, x) => a + x.e.now, 0) } }] : [])];
  const hurts = evRows.some(({ e }) => e.now < 0);
  // what weighs most first, for or against you
  const rows = history.filter(({ e }) => e.now !== 0).sort((a, b) => Math.abs(b.e.now) - Math.abs(a.e.now));
  const closedOut = terms.perOwn <= 0;
  // what the investors' agreement pays, said in full: they come first, then the player's share of the profit
  const cuts = terms.promotes.map((p, i) => ({ p, over: terms.hurdles[i] })).filter((x) => x.p > 0);
  const deal = closedOut ? "None, record too weak"
    : `${pc(terms.hurdles[0])} pref. ${cuts.length ? `Promote ${cuts.map((x) => `${pc(x.p)} above ${pc(x.over)}`).join(", ")}` : "No promote"}`;
  const place = rep.rank === 1 ? ", the best" : rep.rank === rep.of ? ", the lowest" : rep.percentile <= 10 ? ", near the bottom" : rep.percentile >= 90 ? ", near the top" : "";
  if (!terms.investor) return <div className="dim">Loading</div>;   // not answered yet: every figure here would read as nothing raised
  return (
    <>
    {part === "record" && <div>
      <KeyFigures items={[
        { label: "Investor record", value: terms.band, tone: closedOut && "bad", note: pending ? `${pending} next quarter at this pace` : `${ordinal(rep.rank)} of ${rep.of}${place}` },
        { label: "Score", value: rep.score.toFixed(1).replace("-", "−"), exact: "−100 to 100. Losses fade over 10 yr.", tone: rep.score < 0 && "bad", note: `${rep.deals} gain${rep.deals === 1 ? "" : "s"} on record` },
        rep.mend?.fades && { label: `${rep.mend.fades.band} again`, value: monthLabel(rep.mend.fades.m), note: "if nothing else changes" },
        rep.mend?.deal && { label: "One profitable deal", value: pts(rep.mend.deal.by), note: `at your usual ${usd(rep.mend.deal.equity)} of equity` },
      ]} />
      <div className="grid">
        {pending && <Row k="Investor rank" v={`${ordinal(rep.rank)} of ${rep.of}${place}`} />}
        {/* the terms of money raised for one building; a fund's own terms are on the fund above */}
        {oneDeal && <Row k="Terms" v={deal} bad={closedOut} />}
        {oneDeal && <Row k="Investor match" v={closedOut ? "None" : `Up to $${terms.perOwn} per $1 of yours`} bad={closedOut} />}
        {(() => {
          return me ? <Row k="Size rank" v={`${ordinal(me.sizeRank)} of ${rep.of}`} title="By net worth" /> : null;
        })()}
      </div>
      {(game.reputation?.moved ?? []).length > 0 && (
        <table className="tb cap-gap">
          <thead><tr><th>Last quarter</th><th className="n">Score</th></tr></thead>
          <tbody>{game.reputation!.moved!.map((x, i) => (
            <tr key={i}><td className="cap-wrap">{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : x.label === GROWTH ? "Firm growth" : x.label}</td><td className={"n" + (x.by < 0 ? " neg" : "")}>{pts(x.by)}</td></tr>
          ))}</tbody>
        </table>
      )}
      {bandIdx(terms.band) < BANDS.length - 1 && (() => {
        const nb = nextBandNeeds(game);
        if (!nb) return null;
        return (
          <table className="tb cap-gap">
            <thead><tr><th>Next tier, {nb.next}</th><th className="n">Current</th><th className="n">Required</th></tr></thead>
            <tbody>
              {nb.rows.map((r) => (
                <tr key={r.label}>
                  <td>{r.label}{r.ok ? ", met" : ""}</td><td className="n">{r.have.replace(/^-/, "−")}</td>
                  <td className={"n" + (r.ok ? "" : " neg")}>{r.need.replace(/^-/, "−").replace("#1 or better", "#1")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })()}
      {(raisedOutside || hurts) && evRows.length > 0 && (
        <table className="tb cap-gap">
          <thead><tr><th>Score history</th><th>Date</th><th>Type</th><th className="n" title="Adds up to the score">Points now</th></tr></thead>
          <tbody>
            {(allRows ? rows : rows.slice(0, FEW)).map(({ e, name, note }, i) => (
              <tr key={i}>
                <td className="cap-wrap">{name}{note ? <span className="dim">, {note}</span> : null}</td>
                <td>{monthLabel(e.m)}</td>
                <td>{e.kind === "investor" ? "Investor deal" : e.kind === "own" ? "Own equity" : e.kind === "derived" ? "Growth" : e.kind === "misconduct" ? "Misconduct" : e.kind === "fund" ? "Running fund" : "Loan or fund default"}</td>
                <td className={"n" + (e.now < 0 ? " neg" : "")}>{pts(e.now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(raisedOutside || hurts) && rows.length > FEW && (
        <button type="button" className="btn btn-sm cap-gap" onClick={() => setAllRows(!allRows)}>{allRows ? `Show ${FEW} largest` : `Show all ${rows.length}`}</button>
      )}
      <table className="tb cap-gap">
        <thead><tr><th>Top investor records</th><th className="n">Score</th><th className="n">Experience, ranks equal scores</th><th>Record</th></tr></thead>
        <tbody>
          {street.map((f) => (
            <tr key={f.id} className={f.id === "you" ? "cap-on" : undefined}>
              <td>{f.rank}. {f.name}</td><td className="n">{f.score.toFixed(1).replace("-", "−")}</td><td className="n">{f.n.toFixed(1)}</td><td>{f.band}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>}
    {part === "capital" && <>
    <div>
      {(() => {
        const p = game.investorPool;
        const yr = Math.floor(game.month / 12);
        const live = p && p.yr === yr ? p : null;
        const scale = Math.max(0, (game.econ.population ?? 0) * EQUITY_PER_HEAD * (game.econ.priceLevel ?? 1) * (game.econ.cpi ?? 1) * cityAttractiveness(game.econ));
        return (
          <table className="tb cap-gap">
            <thead><tr><th>Investors</th><th className="n">{START_YEAR + Math.floor(game.month / 12)}</th><th className="n">Committed</th><th className="n">Open to you</th></tr></thead>
            <tbody>
              {INVESTOR_TYPES.map((t) => {
                const cap = live ? live.cap[t.id] ?? 0 : Math.round(scale * t.share);
                const used = live ? live.used[t.id] ?? 0 : 0;
                const open = bandIdx(terms.band) >= bandIdx(t.band);
                return (
                  <tr key={t.id}>
                    <td>{t.label}</td><td className="n">{usd(cap)}</td><td className="n">{usd(used)}</td>
                    <td className={"n" + (open ? "" : " dim")}>{open ? usd(Math.max(0, cap - used) * terms.reach) : `Opens at ${t.band}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })()}
      {Object.values(game.raises ?? {}).map((r) => (
        <div key={r.bbl} className="cap-note">
          Raising for {resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}: {usd(committedTotal(r))} of {usd(r.target)} committed, closes in {Math.max(0, r.deadlineM - game.month)} mo
        </div>
      ))}
    </div>
    <div className="page-section">
      <div className="page-section-head has-gloss" title="A loss on their money lowers what they have for the next deal.">
        Friends and family money
      </div>
      <div className="grid">
        <Row k="Total" v={usd(cap)} />
        <Row k="In your deals" v={usd(Math.max(0, cap - avail))} />
        <Row k="Available" v={closedOut ? `$0, record ${terms.band}` : usd(avail)} bad={closedOut || avail <= 0} />
      </div>
      {live.length > 0 && (
        <table className="tb cap-gap">
          <thead><tr><th>Deals with investors</th><th className="n">Committed</th><th className="n">Called</th><th className="n">Distributed</th><th className="n">Equity, you / investors</th></tr></thead>
          <tbody>
            {live.map((b) => {
              const v = syndicateView(game, parcels, b);
              if (!v) return null;
              return (
                <tr key={b}>
                  <td>{resolveRec(parcels, game, b)?.address ?? b}</td>
                  <td className="n">{usd(v.lpCommit)}</td>
                  <td className="n">{usd(v.lpCalled)}</td>
                  <td className="n">{usd(v.lpDist)}</td>
                  <td className="n">{usd(v.yours)} / {usd(v.theirs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {closed.length > 0 && (
        <table className="tb cap-gap">
          <thead><tr><th>Finished deals</th><th>Period</th><th className="n">Invested</th><th className="n">Returned</th><th className="n" title="Internal Rate of Return, to investors">IRR</th></tr></thead>
          <tbody>
            {closed.slice(0, 12).map((r) => (
              <tr key={`${r.bbl}-${r.closedM}`}>
                <td>{r.address}</td>
                <td>{monthLabel(r.formedM)} to {monthLabel(r.closedM)}</td>
                <td className="n">{usd(r.lpIn)}</td>
                <td className={"n" + (r.lpOut < r.lpIn ? " neg" : "")}>{usd(r.lpOut)}, {(r.lpIn > 0 ? r.lpOut / r.lpIn : 0).toFixed(2)}x</td>
                <td className="n">{r.lpIrr === null ? "" : pc(r.lpIrr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
    </>}
    </>
  );
}
