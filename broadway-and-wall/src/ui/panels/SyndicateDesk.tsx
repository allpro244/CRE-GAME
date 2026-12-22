import { useStore } from "@/state/store";
import { monthLabel, START_YEAR } from "@/shared/types";
import { ffAvailable, syndicateView } from "@/iface/gen/syndicate";
import { reputationNow, rankStreet, playerTerms, bandIdx, nextBandNeeds } from "@/iface/gen/reputation";
import { BANDS } from "@/shared/reputation";
import { cityAttractiveness, committedTotal } from "@/iface/gen/investors";
import { INVESTOR_TYPES, EQUITY_PER_HEAD } from "@/shared/investors";
import { resolveRec } from "@/iface/gen/value";
import { usd } from "@/ui/format";

/** A fraction as a whole percent. */
const pc = (x: number) => `${Math.round(x * 100)}%`;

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
export function SyndicateDesk() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cap = game.ffNetwork?.cap ?? Math.max(0, Math.round(game.nwHistory?.[0] ?? 0));
  const avail = ffAvailable(game);
  const live = Object.keys(game.syndications ?? {});
  const closed = [...(game.synClosed ?? [])].reverse();
  const rep = reputationNow(game);
  const terms = playerTerms(game);
  const street = rankStreet(game).slice(0, 5);
  const pending = game.reputation?.pending;
  // OUTSIDE MONEY RAISED: a syndicate live or wound up, a raise open, or a
  // fund (live or in the history). Until then the deal-by-deal record is the
  // firm's own deals scored for a pitch nobody has heard yet.
  const raisedOutside = live.length > 0 || closed.length > 0 || Object.keys(game.raises ?? {}).length > 0
    || !!game.fund || (game.fundHistory ?? []).length > 0;
  // "0.62x held, at the mark" is the engine's label for a held deed's quarterly
  // mark; it pushes them in `reputation.held` order, so the nth such label is
  // the nth held entry with that multiple. Name the building.
  const heldQ = [...(game.reputation?.held ?? [])];
  const evRows = rep.evidence.map((e) => {
    const i = heldQ.findIndex((d) => `${d.mult.toFixed(2)}x held, at the mark` === e.label);
    if (i < 0) return { e, name: e.kind === "derived" ? "Your firm's growth" : e.label, note: "" };
    const d = heldQ.splice(i, 1)[0];
    return { e, name: resolveRec(parcels, game, d.bbl)?.address ?? d.bbl, note: `${pc(d.mult)} of your money back if sold today` };
  });
  const hurts = evRows.some(({ e }) => e.ev < 0);
  const closedOut = terms.perOwn <= 0;
  // what the investors' agreement pays, said in full: they come first, then the player's share of the profit
  const cuts = terms.promotes.map((p, i) => ({ p, over: terms.hurdles[i] })).filter((x) => x.p > 0);
  const deal = closedOut ? "None while your record is this poor"
    : `Investors get ${pc(terms.hurdles[0])} a year first. ${cuts.length ? `You get ${cuts.map((x) => `${pc(x.p)} of the profit above ${pc(x.over)} a year`).join(", ")}` : "You get no extra share of the profit"}`;
  const place = rep.rank === 1 ? ", the best" : rep.rank === rep.of ? ", the lowest" : rep.percentile <= 10 ? ", near the bottom" : rep.percentile >= 90 ? ", near the top" : "";
  return (
    <>
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="How investors see you. It decides who will put money into your deals and on what terms. Buildings you sold, and those you have held for two years or more, count for you when they make money and against you when they lose it.">
        Reputation
      </div>
      <div className="grid">
        <Row k="Your record" v={`${terms.band}${pending ? ` · ${pending} next quarter if this lasts` : ""}`} strong bad={closedOut} />
        <Row k="Investor rank" v={`${ordinal(rep.rank)} of ${rep.of}${place}`} />
        <Row k="Score" v={`${rep.score.toFixed(1)} · ${rep.deals} good deal${rep.deals === 1 ? "" : "s"}`} title="From -100 to 100. Good deals add to it, losses take from it and fade over ten years." bad={rep.score < 0} />
        <Row k="Terms" v={deal} bad={closedOut} />
        <Row k="They match" v={closedOut ? "Nothing: no investor will join you" : `Up to $${terms.perOwn} for every $1 of yours`} bad={closedOut} />
        {(() => {
          const me = street.length ? rankStreet(game).find((f) => f.id === "you") : undefined;
          return me ? <Row k="Size rank" v={`${ordinal(me.sizeRank)} of ${rep.of}`} title="By net worth, among all firms in town. A larger firm can raise more from investors, and faster." /> : null;
        })()}
      </div>
      {hurts && <div className="hint">A building you have held for two years or more counts against you if selling it today would not give your money back. Profitable sales raise your record.</div>}
      {bandIdx(terms.band) < BANDS.length - 1 && (() => {
        const nb = nextBandNeeds(game);
        if (!nb) return null;
        return (
          <table className="tbl" style={{ marginTop: 8 }}>
            <thead><tr><th>To become {nb.next}</th><th>You have</th><th>You need</th></tr></thead>
            <tbody>
              {nb.rows.map((r) => (
                <tr key={r.label}>
                  <td>{r.ok ? "✓ " : ""}{r.label}</td><td>{r.have}</td>
                  <td style={{ color: r.ok ? undefined : "var(--neg, #a33)" }}>{r.need}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })()}
      {(raisedOutside || hurts) && evRows.length > 0 && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead><tr><th>What counts</th><th>Date</th><th>Type</th><th title="Points it adds to your score or takes from it, before older ones fade">Points</th></tr></thead>
          <tbody>
            {(hurts ? [...evRows].sort((a, b) => a.e.ev - b.e.ev) : [...evRows].reverse()).slice(0, 10).map(({ e, name, note }, i) => (
              <tr key={i}>
                <td>{name}{note ? <span className="dim"> · {note}</span> : null}</td>
                <td>{monthLabel(e.m)}</td>
                <td>{e.kind === "investor" ? "With investors" : e.kind === "own" ? "Your own money" : e.kind === "derived" ? "Growth" : e.kind === "misconduct" ? "Broken promise" : "Loan or fund trouble"}</td>
                <td style={{ color: e.ev < 0 ? "var(--neg, #a33)" : undefined }}>{e.ev > 0 ? "+" : ""}{e.ev.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table className="tbl" style={{ marginTop: 8 }}>
        <thead><tr><th>Best records in town</th><th>Score</th><th>Record</th></tr></thead>
        <tbody>
          {street.map((f) => (
            <tr key={f.id} style={{ fontWeight: f.id === "you" ? 600 : undefined }}>
              <td>{f.rank}. {f.name}</td><td>{f.score.toFixed(1)}</td><td>{f.band}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="What the town's investors have to put into real estate this year. You share it with your competitors, and the better your record, the more kinds of investor will meet you.">
        Money investors have · {START_YEAR + Math.floor(game.month / 12)}
      </div>
      {(() => {
        const p = game.investorPool;
        const yr = Math.floor(game.month / 12);
        const live = p && p.yr === yr ? p : null;
        const scale = Math.max(0, (game.econ.population ?? 0) * EQUITY_PER_HEAD * (game.econ.priceLevel ?? 1) * (game.econ.cpi ?? 1) * cityAttractiveness(game.econ));
        return (
          <table className="tbl" style={{ marginTop: 8 }}>
            <thead><tr><th>Investors</th><th>This year</th><th>Already placed</th><th>Open to you</th></tr></thead>
            <tbody>
              {INVESTOR_TYPES.map((t) => {
                const cap = live ? live.cap[t.id] ?? 0 : Math.round(scale * t.share);
                const used = live ? live.used[t.id] ?? 0 : 0;
                const open = bandIdx(terms.band) >= bandIdx(t.band);
                return (
                  <tr key={t.id}>
                    <td>{t.label}</td><td>{usd(cap)}</td><td>{usd(used)}</td>
                    <td style={{ color: open ? undefined : "var(--muted, #888)" }}>{open ? usd(Math.max(0, cap - used)) : `Opens at ${t.band}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })()}
      {Object.values(game.raises ?? {}).map((r) => (
        <div key={r.bbl} className="dim" style={{ marginTop: 6 }}>
          Raising money for {resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}: {usd(committedTotal(r))} of {usd(r.target)} promised · closes in {Math.max(0, r.deadlineM - game.month)} month{r.deadlineM - game.month === 1 ? "" : "s"}
        </div>
      ))}
    </div>
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="People you know who put money into your deals before professional investors do. If a deal loses their money, they have less for the next one.">
        Friends and family money
      </div>
      <div className="grid">
        <Row k="In all" v={usd(cap)} />
        <Row k="In your deals" v={usd(Math.max(0, cap - avail))} />
        <Row k="Available" v={closedOut ? `$0 while your record is ${terms.band}` : usd(avail)} bad={closedOut || avail <= 0} />
      </div>
      {live.length > 0 && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead><tr><th>Deals with investors</th><th>They promised</th><th>Paid in</th><th>Paid out</th><th>Worth to you · to them</th></tr></thead>
          <tbody>
            {live.map((b) => {
              const v = syndicateView(game, parcels, b);
              if (!v) return null;
              return (
                <tr key={b}>
                  <td>{resolveRec(parcels, game, b)?.address ?? b}</td>
                  <td>{usd(v.lpCommit)}</td>
                  <td>{usd(v.lpCalled)}</td>
                  <td>{usd(v.lpDist)}</td>
                  <td>{usd(v.yours)} · {usd(v.theirs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {closed.length > 0 && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead><tr><th>Finished deals</th><th>Period</th><th>They put in</th><th>They got back</th><th title="Their yearly return (IRR)">Return a year</th></tr></thead>
          <tbody>
            {closed.slice(0, 12).map((r) => (
              <tr key={`${r.bbl}-${r.closedM}`}>
                <td>{r.address}</td>
                <td>{monthLabel(r.formedM)} to {monthLabel(r.closedM)}</td>
                <td>{usd(r.lpIn)}</td>
                <td style={{ color: r.lpOut < r.lpIn ? "var(--neg, #a33)" : undefined }}>{usd(r.lpOut)} · {(r.lpIn > 0 ? r.lpOut / r.lpIn : 0).toFixed(2)}×</td>
                <td>{r.lpIrr === null ? "—" : pc(r.lpIrr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
    </>
  );
}
