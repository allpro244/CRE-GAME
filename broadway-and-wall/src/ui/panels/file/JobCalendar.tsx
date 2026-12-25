/**
 * THE JOB'S CALENDAR (ui-revamp/BUILD_DESK_PLAN.md row 4.4). One line from
 * the month ground broke to the month the loan that takes the construction
 * loan out falls due, with today on it: the part behind is filled. The marks
 * are dates the engine holds (file/job.ts jobRead): the groundbreak, the
 * delivery, the delivery first promised when the job has slipped, and with a
 * loan the day the takeout falls due (dev.ts deliver: the construction loan
 * becomes a five-year loan on delivery, interest-only for its first two).
 *
 * A lot has no leases to show, so this stands where a building's lease
 * calendar does. It reads; nothing on it can be moved.
 */
import { useMemo } from "react";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { JobRead } from "./job";
import { useNativeReads } from "@/state/nativeReads";

interface Mark { m: number; label: string; tone: "work" | "debt" | "late" }

export function jobMarks(j: JobRead): Mark[] {
  const out: Mark[] = [{ m: j.startM, label: "Ground broke", tone: "work" }];
  if (j.slipM > 0) out.push({ m: j.promisedM, label: "First promised", tone: "late" });
  out.push({ m: j.deliverM, label: "Delivers", tone: "work" });
  if (j.leasedM !== null) out.push({ m: j.leasedM, label: "95% leased, your study", tone: "work" });
  if (j.loan && j.dueM !== null) out.push({ m: j.dueM, label: "Loan due", tone: "debt" });
  return out.sort((a, b) => a.m - b.m);
}

export function JobCalendar({ j, month, narrow }: { j: JobRead; month: number; /** in a column of the job page: the labels take more of the line */ narrow?: boolean }) {
  useNativeReads();
  const marks = useMemo(() => jobMarks(j), [j]);
  const from = j.startM, to = Math.max(month, ...marks.map((x) => x.m)) + 6;
  const span = Math.max(1, to - from);
  const at = (m: number) => Math.max(0, Math.min(1, (m - from) / span));
  const pct = (m: number) => `${(at(m) * 100).toFixed(2)}%`;
  // each January on the line
  const years: { y: number; m: number }[] = [];
  for (let y = START_YEAR + Math.floor(from / 12) + 1; (y - START_YEAR) * 12 <= to; y++) years.push({ y, m: (y - START_YEAR) * 12 });
  const every = years.length > 11 ? 2 : 1;
  // marks that would print over one another take a line each
  const rows = useMemo(() => {
    const ends: number[] = [];
    return marks.map((p) => {
      const x = at(p.m), w = (p.label.length + 12) * (narrow ? 0.0145 : 0.0078), right = x > 0.72;
      const lo = right ? x - w : x - 0.01, hi = right ? x + 0.01 : x + w;
      let r = ends.findIndex((e) => e <= lo);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = hi;
      return r;
    });
  }, [marks, from, span, narrow]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Math.max(1, ...rows.map((r) => r + 1));
  const left = j.deliverM - month;
  return (
    <div className="pf-cal pf-jobcal">
      <div className="pf-cal-head">
        <div className="pf-h">Schedule</div>
        <div className="pf-cal-read">
          {left > 0 ? <>Delivers in <b>{left} mo</b></> : <b>Delivers this month</b>}
          {j.slipM > 0 && <>, <b className="pf-warn">{j.slipM} mo late</b></>}
          {j.loan && j.dueM !== null && <>. Takeout loan: {(j.dueM - j.deliverM) / 12} yr, IO to {monthLabel(j.ioEndsM!)}. Refinance or repay when due.</>}
        </div>
      </div>
      <div className="pf-cal-grid">
        <div className="pf-cal-k">Today, {monthLabel(month)}</div>
        <div className="pf-cal-lane pf-axis pf-jobcal-axis">
          <div className="pf-jobcal-done" style={{ width: pct(month) }} />
          {years.map(({ y, m }, i) => (
            <div key={y} className="pf-tick" style={{ left: pct(m) }}>{i % every === 0 && at(m) < 0.95 && <span>{y}</span>}</div>
          ))}
          <div className="pf-jobcal-now" style={{ left: pct(month) }} />
        </div>
        <div className="pf-cal-k">Milestones</div>
        <div className="pf-cal-lane pf-pins" style={{ height: 4 + n * 18 }}>
          {marks.map((p, i) => {
            const right = at(p.m) > 0.72;
            return (
              <div key={p.label} className={`pf-pin pf-pin-${p.tone}` + (right ? " pf-pin-right" : "") + (p.m < month ? " pf-pin-past" : "")}
                style={{ left: pct(p.m), top: 3 + rows[i] * 18 }}>
                <i />
                <span>{p.label} {monthLabel(p.m)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
