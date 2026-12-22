/**
 * THE LEASE CALENDAR. Every lease a bar from today to the day it ends, the
 * loan's dates pinned on the same line, and above them the share of the rent
 * that ends in each year.
 *
 * Drag the date: the building above shows what is still under lease on that
 * day, and the strip says how much of the rent has ended by then. That is the
 * leases as signed and nothing else. It does not guess who renews.
 */
import { memo, useMemo, useRef, type PointerEvent as RPointerEvent } from "react";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { usd, sf } from "@/ui/format";
import { longFor, type FileRead, type Lens, type Pick } from "./read";
import { tenantFill, inkOn } from "./colors";
import { pickKey } from "./Cutaway";
import { useNativeReads } from "@/state/nativeReads";

/** How far the calendar runs: past the last lease and the loan, within five to fifteen years. */
export function calendarSpan(f: FileRead): number {
  const last = Math.max(0, ...f.tenants.map((x) => x.monthsLeft), ...f.pins.map((p) => p.m - f.month));
  return Math.max(60, Math.min(180, Math.ceil((last + 6) / 12) * 12));
}

export const Calendar = memo(function Calendar({ f, lens, asOf, setAsOf, pick, ghosts }: {
  f: FileRead; lens: Lens; asOf: number | null; setAsOf: (m: number | null) => void; pick: Pick | null;
  /** leases sketched out to a later end (tenant index → month): an extension on offer, not yet signed */
  ghosts?: Map<number, number> | null;
}) {
  useNativeReads();
  const span = calendarSpan(f);
  const now = f.month;
  const track = useRef<HTMLDivElement | null>(null);
  const pct = (m: number) => `${Math.max(0, Math.min(100, ((m - now) / span) * 100)).toFixed(2)}%`;
  const sel = pickKey(pick);
  // year ticks: each January inside the span
  const y0 = START_YEAR + Math.floor(now / 12);
  const years: { y: number; m: number }[] = [];
  for (let y = y0 + 1; (y - START_YEAR) * 12 <= now + span; y++) years.push({ y, m: (y - START_YEAR) * 12 });
  const every = years.length > 11 ? 2 : 1;
  // the rent ending in each calendar year, as a share of the roll
  const ladder = [{ y: y0, m: now }, ...years].map(({ y, m }) => {
    const end = Math.min(now + span, (y + 1 - START_YEAR) * 12);
    const rent = f.tenants.filter((x) => x.t.endM >= m && x.t.endM < end).reduce((a, x) => a + x.rentYr, 0);
    return { y, m, end, rent, share: f.rollRentYr > 0 ? rent / f.rollRentYr : 0 };
  });
  const peak = Math.max(0.0001, ...ladder.map((l) => l.share));
  const rows = [...f.tenants].sort((a, b) => a.t.endM - b.t.endM || b.rentYr - a.rentYr);

  const at = (e: RPointerEvent | PointerEvent): number => {
    const r = track.current!.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    return now + Math.round(frac * span);
  };
  const startScrub = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    const m0 = at(e);
    setAsOf(m0 <= now ? null : m0);
    const move = (ev: PointerEvent) => { const m = at(ev); setAsOf(m <= now ? null : m); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // dated facts that would print over one another take a line each
  const pinRows = useMemo(() => {
    const ends: number[] = [];
    const row = f.pins.map(() => 0);
    const order = f.pins.map((_, i) => i).sort((a, b) => f.pins[a].m - f.pins[b].m);
    for (const i of order) {
      const p = f.pins[i];
      const x = Math.max(0, Math.min(1, (p.m - now) / span));
      const w = (p.label.length + 14) * 0.0078;            // the label's share of the lane, at this type size
      const right = x > 0.72;
      const lo = right ? x - w : x - 0.01, hi = right ? x + 0.01 : x + w;
      let r = ends.findIndex((e) => e <= lo);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = hi;
      row[i] = r;
    }
    return { row, n: Math.max(1, ends.length) };
  }, [f, now, span]);

  const gone = asOf !== null ? f.tenants.filter((x) => x.t.endM <= asOf) : [];
  const goneRent = gone.reduce((a, x) => a + x.rentYr, 0);
  const loanDue = f.debt.maturityM;

  return (
    <div className="pf-cal">
      <div className="pf-cal-head">
        <div className="pf-h">Lease calendar</div>
        <div className="pf-cal-read">
          {asOf === null ? (
            <span className="pf-dim">Drag along the dates to see the building on any day.</span>
          ) : (
            <>
              <b>By {monthLabel(asOf)}</b>
              {f.tenants.length > 0 && <> · {gone.length} of {f.tenants.length} lease{f.tenants.length === 1 ? "" : "s"} ended
                · <b className={goneRent > f.rollRentYr * 0.35 ? "pf-warn" : ""}>{f.rollRentYr > 0 ? Math.round((goneRent / f.rollRentYr) * 100) : 0}% of the rent{f.flats ? ", flats aside" : ""}</b> ({usd(goneRent)} a year)</>}
              {loanDue !== null && <> · loan {loanDue <= asOf ? <b className="pf-bad">already due</b> : `due ${longFor(loanDue - asOf)} later`}</>}
              <button type="button" className="pf-link" onClick={() => setAsOf(null)}>Back to today</button>
            </>
          )}
        </div>
      </div>

      <div className="pf-cal-grid">
        {/* rent ending per year */}
        {f.tenants.length > 0 && (
          <>
            <div className="pf-cal-k" title={`How much of today's rent${f.flats ? ", flats aside," : ""} is on leases that end in each year.`}>Rent ending{f.flats ? ", flats aside" : ""}</div>
            <div className="pf-cal-lane pf-ladder">
              {ladder.map((l) => (
                <div key={l.y} className="pf-ladder-col" style={{ left: pct(l.m), width: `${(((l.end - l.m) / span) * 100).toFixed(2)}%` }}
                  title={`${l.y}: leases worth ${usd(l.rent)} a year end, ${Math.round(l.share * 100)}% of the rent`}>
                  {l.share > 0 && <div className={"pf-ladder-bar" + (l.share > 0.25 ? " pf-ladder-hot" : "")} style={{ height: `${Math.max(8, (l.share / peak) * 100)}%` }} />}
                  {l.share >= 0.005 && <span className="pf-ladder-n">{Math.round(l.share * 100)}%</span>}
                </div>
              ))}
            </div>
          </>
        )}

        {/* the axis: the scrub track */}
        <div className="pf-cal-k">{monthLabel(now)}</div>
        <div className="pf-cal-lane pf-axis" ref={track} onPointerDown={startScrub} title="Drag to move the date">
          {years.map(({ y, m }, i) => (
            <div key={y} className="pf-tick" style={{ left: pct(m) }}>{i % every === 0 && <span>{y}</span>}</div>
          ))}
          {asOf !== null && <div className="pf-scrub-knob" style={{ left: pct(asOf) }}><span>{monthLabel(asOf)}</span></div>}
        </div>

        {/* the loan and the works */}
        {f.pins.length > 0 && (
          <>
            <div className="pf-cal-k">Other dates</div>
            <div className="pf-cal-lane pf-pins" style={{ height: 4 + pinRows.n * 18 }}>
              {f.pins.map((p, i) => {
                const off = p.m > now + span;
                const right = (p.m - now) / span > 0.72;
                return (
                  <div key={i} className={`pf-pin pf-pin-${p.tone}` + (right ? " pf-pin-right" : "") + (asOf !== null && p.m <= asOf ? " pf-pin-past" : "")}
                    style={{ left: pct(p.m), top: 3 + pinRows.row[i] * 18 }} title={p.detail}>
                    <i />
                    <span>{p.label} · {off ? "after " : ""}{monthLabel(p.m)}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* one row a lease */}
      <div className={"pf-cal-rows" + (rows.length > 9 ? " pf-cal-dense" : "")}>
        {rows.map((x) => {
          const fill = tenantFill(lens, x);
          const k = `t${x.idx}`;
          const ended = asOf !== null && x.t.endM <= asOf;
          const off = x.t.endM > now + span;
          const w = Math.max(0.6, Math.min(100, (x.monthsLeft / span) * 100));
          const freeW = x.free ? Math.min(100, ((x.t.freeUntilM! - now) / Math.max(1, x.monthsLeft)) * 100) : 0;
          const to = ghosts?.get(x.idx);
          const ghostW = to !== undefined && to > x.t.endM ? Math.max(0, Math.min(100 - w, ((to - x.t.endM) / span) * 100)) : 0;
          return (
            <div key={x.idx} data-k={k} className={"pf-cal-row" + (k === sel ? " pf-on" : "") + (ended ? " pf-row-gone" : "")}>
              <div className="pf-cal-k pf-cal-name" title={x.t.name}>{x.t.name}</div>
              <div className="pf-cal-lane">
                <div className="pf-bar" style={{ width: `${w.toFixed(2)}%`, background: fill, color: inkOn(fill) }}
                  title={`${x.t.name} · ${sf(Math.round(x.t.sf))} at $${x.t.rentPsf.toFixed(2)} · ends ${monthLabel(x.t.endM)}`}>
                  {freeW > 0 && <i className="pf-bar-free" style={{ width: `${freeW.toFixed(1)}%` }} title={`Free rent to ${monthLabel(x.t.freeUntilM!)}`} />}
                  {w > 16 && <span>{sf(Math.round(x.t.sf))} · ${x.t.rentPsf.toFixed(2)}</span>}
                  {off && <em>▸</em>}
                </div>
                {ghostW > 0 && <i className="pf-bar-ghost" style={{ left: `${w.toFixed(2)}%`, width: `${ghostW.toFixed(2)}%` }} title={`Extended, it would run to ${monthLabel(to!)}`} />}
                <span className="pf-bar-end" style={{ left: `calc(${(w + ghostW).toFixed(2)}% + 6px)` }}>
                  {ghostW > 0 ? `${monthLabel(x.t.endM)} → ${monthLabel(to!)}` : <>{monthLabel(x.t.endM)}{x.t.nonRenewM !== undefined || x.t.leavingFor ? " · leaving" : ""}</>}
                </span>
              </div>
            </div>
          );
        })}
        {f.flats && (
          <div data-k="flats" className={"pf-cal-row" + (sel === "flats" ? " pf-on" : "")}>
            <div className="pf-cal-k pf-cal-name">Flats</div>
            <div className="pf-cal-lane">
              <div className="pf-bar pf-bar-flats" style={{ width: "100%" }}>
                <span>{f.flats.leased} of {f.flats.total} let · yearly leases, ending all through the year</span>
              </div>
            </div>
          </div>
        )}
        {rows.length === 0 && !f.flats && <div className="pf-dim pf-cal-none">No leases.</div>}
        {/* the date line runs through every row */}
        {asOf !== null && (
          <div className="pf-cal-row pf-scrub-row" aria-hidden>
            <div className="pf-cal-k" />
            <div className="pf-cal-lane"><div className="pf-scrub-line" style={{ left: pct(asOf) }} /></div>
          </div>
        )}
      </div>
    </div>
  );
});
