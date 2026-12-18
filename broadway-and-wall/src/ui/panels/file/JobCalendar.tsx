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

interface Mark { m: number; label: string; detail: string; tone: "work" | "debt" | "late" }

export function jobMarks(j: JobRead): Mark[] {
  const out: Mark[] = [{ m: j.startM, label: "Ground broke", detail: `Ground broke ${monthLabel(j.startM)}.`, tone: "work" }];
  if (j.slipM > 0) out.push({ m: j.promisedM, label: "First promised", detail: `Delivery was promised for ${monthLabel(j.promisedM)} when ground broke. It has slipped ${j.slipM} month${j.slipM === 1 ? "" : "s"}.`, tone: "late" });
  out.push({ m: j.deliverM, label: "Delivers", tone: "work",
    detail: `The building delivers ${monthLabel(j.deliverM)}.${j.loan ? " That day the construction loan becomes a five-year loan on the building, interest-only until " + monthLabel(j.ioEndsM!) + "." : ""}` });
  if (j.loan && j.dueM !== null) out.push({ m: j.dueM, label: "Loan due", detail: `The loan that takes the construction loan out falls due ${monthLabel(j.dueM)}: by then the building has to be let well enough to refinance, or the balance is repaid.`, tone: "debt" });
  return out;
}

export function JobCalendar({ j, month }: { j: JobRead; month: number }) {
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
      const x = at(p.m), w = (p.label.length + 12) * 0.0078, right = x > 0.72;
      const lo = right ? x - w : x - 0.01, hi = right ? x + 0.01 : x + w;
      let r = ends.findIndex((e) => e <= lo);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = hi;
      return r;
    });
  }, [marks, from, span]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Math.max(1, ...rows.map((r) => r + 1));
  const left = j.deliverM - month;
  return (
    <div className="pf-cal pf-jobcal">
      <div className="pf-cal-head">
        <div className="pf-h">The job's calendar</div>
        <div className="pf-cal-read">
          {left > 0 ? <><b>{left} month{left === 1 ? "" : "s"}</b> to delivery</> : <b>Delivering</b>}
          {j.slipM > 0 && <> · <b className="pf-warn">{j.slipM} month{j.slipM === 1 ? "" : "s"} late</b></>}
          {j.loan && j.dueM !== null && <> · the loan falls due {j.dueM - j.deliverM} months after it opens</>}
        </div>
      </div>
      <div className="pf-cal-grid">
        <div className="pf-cal-k">Today · {monthLabel(month)}</div>
        <div className="pf-cal-lane pf-axis pf-jobcal-axis">
          <div className="pf-jobcal-done" style={{ width: pct(month) }} />
          {years.map(({ y, m }, i) => (
            <div key={y} className="pf-tick" style={{ left: pct(m) }}>{i % every === 0 && <span>{y}</span>}</div>
          ))}
          <div className="pf-jobcal-now" style={{ left: pct(month) }} title={`Today, ${monthLabel(month)}`} />
        </div>
        <div className="pf-cal-k">The job &amp; its loan</div>
        <div className="pf-cal-lane pf-pins" style={{ height: 4 + n * 18 }}>
          {marks.map((p, i) => {
            const right = at(p.m) > 0.72;
            return (
              <div key={p.label} className={`pf-pin pf-pin-${p.tone}` + (right ? " pf-pin-right" : "") + (p.m < month ? " pf-pin-past" : "")}
                style={{ left: pct(p.m), top: 3 + rows[i] * 18 }} title={p.detail}>
                <i />
                <span>{p.label} · {monthLabel(p.m)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
