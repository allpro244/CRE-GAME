/**
 * THE BUILD DESK'S MEASURES AND FACADE CARDS, read off the game itself (no map). The desk used to
 * ask the old map's 3D layer (window.__three: stackOn, formsOn, facadeThumb), so with no layer
 * standing (the Godot city) it could measure nothing; these are the same answers from pure
 * functions of the town's lots and seed (src/map/deskShapes.ts; RealCity facadeThumb, which
 * paints the town's elevations alone).
 *
 * window.__desk is the test's handle (test/desk-shapes.mjs): the same calls, on the game's sites
 * or on a given set of them.
 */
import { useStore } from "@/state/store";
import { deskLots, formsOn, lotsFrom, previewFits, stackOn, type DeskLots, type PreviewItem } from "@/map/deskShapes";
import { START_YEAR } from "@/shared/types";
import { facadeThumb } from "@/map/real/RealCity";
import type { StackTier } from "@/citygen/forms.mjs";

/** The town's lots as the game has them now; null before there is a town. */
export function lotsNow(): DeskLots | null {
  const s = useStore.getState();
  return deskLots(s.city, s.game);
}

/** The facade card of an elevation, in this town's paint. */
export function deskFacadeThumb(key: string): string | null {
  return facadeThumb((useStore.getState().game?.citySeed ?? 1) >>> 0, key);
}

/** The scheme on the desk as the layer is handed it (MapView's designPreview effect, line for line). */
export function previewItem(): PreviewItem | null {
  const s = useStore.getState();
  const p = s.designPreview;
  if (!p) return null;
  const month = s.game?.month ?? 0;
  return { bbl: p.bbl, product: p.product, floors: p.floors, cls: p.cls ?? p.use, heightM: p.floors * 3.55, cov: p.cov, year: p.year ?? START_YEAR + Math.floor(month / 12), design: p.design };
}

/** What the lot under the desk's scheme can take (deskShapes previewFits), into designSigFits. */
function fitsNow(): void {
  const it = previewItem(), L = lotsNow();
  if (!it || !L) return;
  const keys = previewFits(L, it);
  if (!keys) return;
  const cur = useStore.getState().designSigFits;
  if (!cur || cur.join() !== keys.join()) useStore.setState({ designSigFits: keys });
}
let watching = false;
/**
 * Keep designSigFits in step with the desk's scheme where no map layer draws the preview (the
 * Godot city). In the browser game the layer tells the desk as it draws (MapView); call this
 * only where it does not.
 */
export function watchDeskFits(): void {
  if (watching) return;
  watching = true;
  fitsNow();
  useStore.subscribe((s, p) => { if (s.designPreview !== p.designPreview || s.city !== p.city || s.game?.merged !== p.game?.merged) fitsNow(); });
}

type Api = {
  formsOn: (b: string, f: number, c: number, k: string, y: number) => ReturnType<typeof formsOn>;
  stackOn: (b: string, f: number, c: number, s: StackTier[], o?: Parameters<typeof stackOn>[5]) => ReturnType<typeof stackOn>;
};
const apiOn = (L: () => DeskLots | null): Api => ({
  formsOn: (b, f, c, k, y) => { const l = L(); return l ? formsOn(l, b, f, c, k, y) : []; },
  stackOn: (b, f, c, s, o) => { const l = L(); return l ? stackOn(l, b, f, c, s, o) : null; },
});

if (typeof window !== "undefined") {
  (window as unknown as { __desk?: unknown }).__desk = {
    ...apiOn(lotsNow),
    facadeThumb: deskFacadeThumb,
    /** what the lot under the desk's scheme can take, now */
    fits: () => { const it = previewItem(), L = lotsNow(); return it && L ? previewFits(L, it) : null; },
    /** the same, as if these lots were assembled (child -> parent) */
    on(merged: Record<string, string>): Api {
      return apiOn(() => {
        const s = useStore.getState();
        const core = (s.city?.manifest as unknown as { core?: [number, number] } | undefined)?.core;
        if (!s.city || !core) return null;
        const lots: Record<string, [number, number][]> = {};
        for (const f of (s.city.parcelFeatures as GeoJSON.FeatureCollection | undefined)?.features ?? []) {
          const bbl = f.properties?.bbl as string | undefined;
          if (!bbl || f.geometry?.type !== "Polygon") continue;
          const ring = (f.geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
          if (ring?.length >= 4) lots[bbl] = ring.slice(0, -1);
        }
        return lotsFrom(core, lots, merged, (s.game?.citySeed ?? 1) >>> 0);
      });
    },
  };
}
