/**
 * THE JOB'S STAGE (ui-revamp/BUILD_DESK_PLAN.md row 4.3). Once ground breaks
 * the stage shows the building that was designed, not a box: the same section
 * the studio drew it in, every storey as wide as the form and the steps make
 * it there (the 3D city's own measure, StackEditor measureStack), filled from
 * the ground up to the share of the schedule that is behind it, the rest in
 * outline. Beside it stands the finished building as the map will draw it the
 * day it delivers.
 *
 * The fill is the schedule, as a share of the height: the engine keeps a
 * start month and a delivery month for a job and no count of floors poured,
 * so the drawing names the share and no storey.
 */
import { useMemo, type ReactNode } from "react";
import type { Development } from "@/shared/types/engine/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelRecord } from "@/data/types";
import { CLASS_COLOR } from "@/data/types";
import { mainUse } from "@/godot/dynItems";
import { fitStack } from "@/citygen/forms.mjs";
import { measureStack } from "@/ui/kit/StackEditor";
import { devUseLabel } from "@/ui/panels/shared";
import { sf } from "@/ui/format";
import type { DesignPreview } from "@/state/store";
import { floorUsesOf, UseKey, useCityUp } from "./Build";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

// the studio's own drawing (Build.tsx Section): same box, same ground line
const H = 380, G = 340, CX = 320, HALF = 150, VX = 150, VW = 420;

/** The job as the scheme the 3D model draws: the building the engine will record at delivery. */
export function jobScheme(dev: Development, rec: ParcelRecord): DesignPreview {
  return {
    bbl: dev.bbl, product: dev.product, use: dev.use, floors: dev.floors, spec: dev.spec, grades: dev.grades,
    cov: dev.coverage ?? Math.max(0.05, Math.min(1, dev.sf / Math.max(1, dev.floors) / Math.max(1, rec.lotArea))),
    design: dev.design ?? {}, cls: mainUse(dev.mix), shops: (dev.mix.retail ?? 0) > 0.001,
    year: START_YEAR + Math.floor(dev.deliverM / 12),
    // (a firm's stalled conversion, taken over: the building it is in is what will stand)
    ...(dev.shell !== undefined && { stands: true }),
  };
}

export function JobStage({ dev, rec, done, model, room, head, under }: {
  dev: Development; rec: ParcelRecord;
  /** share of the schedule behind it, 0-1 (job.ts jobRead) */
  done: number;
  /** the finished building in 3D, stood beside the section */
  model?: ReactNode;
  /** on the Build desk's page: the drawing in its left column, with `head` over it and `under` below */
  room?: boolean; head?: ReactNode; under?: ReactNode;
}) {
  useNativeReads();
  const cityUp = useCityUp();
  const p = useMemo(() => jobScheme(dev, rec), [nativeReadsVersion(), dev, rec]);
  const floors = Math.max(1, dev.floors);
  const stack = useMemo(() => fitStack(p.design.stack ?? [{ floors, insetFt: 0 }], floors), [nativeReadsVersion(), p.design.stack, floors]);
  const shaped = stack.length > 1 || !!p.design.form || !!p.design.signature;
  const m = useMemo(() => (cityUp && shaped ? measureStack({ bbl: p.bbl, floors, cov: p.cov, year: p.year!, cls: p.cls! }, p.design, stack) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cityUp, shaped, p, stack]);
  const per = (G - 52) / Math.max(floors, 4);
  const y = (f: number) => G - f * per;
  const bw = HALF * p.cov;
  const ftPx = m && m.wFt > 0 ? (2 * bw) / m.wFt : 0;
  const uses = floorUsesOf(dev.mix, floors);
  const spans = uses.map((_, i): [number, number] | null => {
    const q = m?.floors[i];
    if (!q || !ftPx) return [CX - bw, CX + bw];
    return q.wFt > 0 ? [CX + q.lo * ftPx, CX + (q.lo + q.wFt) * ftPx] : null;
  });
  const cut = y(floors * Math.max(0, Math.min(1, done)));   // everything below this line is up
  const pct = Math.round(done * 100);
  const drawing = (
        <svg viewBox={`${VX} 0 ${VW} ${H}`} className="pf-studio-svg" role="img"
          aria-label={`${floors} floors of ${devUseLabel(dev.use).toLowerCase()} under construction: ${pct}% of the build time has passed`}>
          <defs><clipPath id="pf-job-up"><rect x={VX} y={cut} width={VW} height={Math.max(0, G - cut)} /></clipPath></defs>
          <rect x={CX - HALF - 10} y={G} width={2 * HALF + 20} height={10} className="pf-lot-dirt" />
          <line x1={VX + 4} x2={VX + VW - 4} y1={G} y2={G} className="pf-st-ground" />
          <text x={CX} y={G + 26} className="pf-st-cap" textAnchor="middle">{sf(rec.lotArea)} lot</text>
          {/* still to rise: the designed building in outline */}
          {spans.map((s, i) => s && (
            <rect key={"o" + i} x={s[0]} y={y(i + 1)} width={Math.max(0.6, s[1] - s[0])} height={Math.max(0.6, per - (per > 5 ? 1 : 0))} className="pf-job-ghost" />
          ))}
          {/* up: the same storeys in their uses' colours, as far as the schedule has run */}
          <g clipPath="url(#pf-job-up)">
            {uses.map((u, i) => {
              const s = spans[i];
              return s && (
                <rect key={"u" + i} x={s[0]} y={y(i + 1)} width={Math.max(0.6, s[1] - s[0])} height={Math.max(0.6, per - (per > 5 ? 1 : 0))}
                  fill={CLASS_COLOR[u as keyof typeof CLASS_COLOR] ?? "#999"} className="pf-st-floor" />
              );
            })}
          </g>
          {done > 0 && done < 1 && <line x1={CX - HALF - 6} x2={CX + HALF + 6} y1={cut} y2={cut} className="pf-job-cut" />}
          {done > 0 && done < 1 && <text x={CX + HALF + 6} y={cut - 5} textAnchor="end" className="pf-st-cap">{pct}% of the time gone</text>}
          <text x={CX} y={y(floors) - 14} textAnchor="middle" className="pf-st-big">{floors} {floors === 1 ? "floor" : "floors"} · {sf(dev.sf)}</text>
        </svg>
  );
  const foot = (
      <div className="pf-studio-foot">
        <div className="pf-studio-read">The building as designed. The filled part is how much of the build time has passed. The outline is still to come.</div>
        <div className="pf-legend">
          <UseKey mix={dev.mix} drawn={uses} />
          <span><i className="pf-lg-ghost" />still to come</span>
        </div>
      </div>
  );
  return room ? (
    <div className="pf-studio pf-jobstage">
      <div className="pf-room-left">{head}<div className="pf-room-draw">{drawing}{foot}</div>{under}</div>
      {model && <div className="pf-studio-model">{model}</div>}
    </div>
  ) : (
    <div className="pf-studio pf-jobstage">
      <div className={"pf-studio-pair" + (model ? "" : " solo")}>
        {drawing}
        {model && <div className="pf-studio-model">{model}</div>}
      </div>
      {foot}
    </div>
  );
}
