import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { gauge, showBigMap, walk } from "@/godot/walk";
import { godotWalk } from "@/godot/bridge";
import { where, type Town } from "@/godot/walkMap";
import { ownedMessage } from "@/godot/ownedMessage";
import { useStore } from "@/state/store";

const SMALL = 172;          // px across
const REACH = 170;          // metres from the player to the small map's edge
const INK = { sea: "#a9c8d8", street: "#f8f6f0", block: "#e2ddd1", lot: "#cbc4b4", park: "#b5d29b", mine: "#e39b16", me: "#1769d2" };

/** The town drawn once, north up: what moves is laid over it. */
interface Plan { town: Town; canvas: HTMLCanvasElement; k: number }
let plan: Plan | null = null;
function planOf(town: Town): Plan {
  if (plan?.town === town) return plan;
  const [w, s, e, n] = town.box;
  const k = Math.min(1.6, 3000 / Math.max(e - w, n - s));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((e - w) * k); canvas.height = Math.ceil((n - s) * k);
  const g = canvas.getContext("2d")!;
  const fill = (polys: number[][][], ink: string) => {
    g.fillStyle = ink;
    for (const rings of polys) {
      g.beginPath();
      for (const r of rings) {
        for (let i = 0; i < r.length; i += 2) g[i ? "lineTo" : "moveTo"]((r[i] - w) * k, (n - r[i + 1]) * k);
        g.closePath();
      }
      g.fill("evenodd");
    }
  };
  fill(town.land, INK.street);
  fill(town.blocks, INK.block);
  fill(town.parks, INK.park);
  fill(town.water, INK.sea);
  fill([...town.lots.values()].filter((l) => l.built).map((l) => [l.ring.flat()]), INK.lot);
  return (plan = { town, canvas, k });
}

/** The plan under a view of `m` px a metre with (cx, cy) in the middle of a w by h picture. */
function draw(g: CanvasRenderingContext2D, p: Plan, w: number, h: number, cx: number, cy: number, m: number, mine: readonly string[]) {
  const [west, , , north] = p.town.box;
  const X = (x: number) => w / 2 + (x - cx) * m, Y = (y: number) => h / 2 - (y - cy) * m;
  g.fillStyle = INK.sea;
  g.fillRect(0, 0, w, h);
  g.drawImage(p.canvas, X(west), Y(north), (p.canvas.width / p.k) * m, (p.canvas.height / p.k) * m);
  g.fillStyle = INK.mine; g.strokeStyle = "#7a4e00"; g.lineWidth = 1;
  for (const bbl of mine) {
    const ring = p.town.lots.get(bbl)?.ring;
    if (!ring) continue;
    g.beginPath();
    ring.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](X(x), Y(y)));
    g.closePath(); g.fill(); g.stroke();
  }
  return { X, Y };
}

/** The player: a dot, and the way they face spread out ahead of it. */
function me(g: CanvasRenderingContext2D, x: number, y: number, yaw: number, size: number) {
  g.save();
  g.translate(x, y); g.rotate(-yaw);
  const ahead = g.createRadialGradient(0, 0, 0, 0, 0, size * 5);
  ahead.addColorStop(0, "rgb(23 105 210 / 0.5)"); ahead.addColorStop(1, "rgb(23 105 210 / 0)");
  g.fillStyle = ahead;
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, size * 5, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.fill();
  g.fillStyle = INK.me; g.strokeStyle = "#fff"; g.lineWidth = size * 0.35;
  g.beginPath(); g.moveTo(0, -size * 1.5); g.lineTo(size, size); g.lineTo(0, size * 0.5); g.lineTo(-size, size); g.closePath();
  g.stroke(); g.fill();
  g.restore();
}

function names(g: CanvasRenderingContext2D, town: Town, X: (x: number) => number, Y: (y: number) => number, w: number, h: number) {
  g.font = '600 12px "Inter Variable", system-ui, sans-serif'; g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 3; g.lineJoin = "round";
  const taken: [number, number, number][] = [];
  for (const s of town.streets) {
    const x = X(s.x), y = Y(s.y), half = g.measureText(s.name).width / 2;
    if (x < half || y < 10 || x > w - half || y > h - 10) continue;
    if (taken.some(([a, b, r]) => Math.hypot(a - x, b - y) < (r + half) * 0.75)) continue;
    taken.push([x, y, half]);
    let a = -s.angle;
    if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
    g.save(); g.translate(x, y); g.rotate(a);
    g.strokeStyle = "rgb(255 255 255 / 0.95)"; g.strokeText(s.name, 0, 0);
    g.fillStyle = "#3a3630"; g.fillText(s.name, 0, 0);
    g.restore();
  }
}

/** A canvas as sharp as the screen, drawn again whenever the player moves. */
function usePicture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef(paint);
  last.current = paint;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const r = window.devicePixelRatio || 1;
    c.width = Math.round(w * r); c.height = Math.round(h * r);
    const g = c.getContext("2d")!;
    const go = () => { g.setTransform(r, 0, 0, r, 0, 0); last.current(g); };
    go();
    return where.subscribe(go);
  }, [w, h]);
  useEffect(() => { where.touch(); });
  return ref;
}

const useMine = () => {
  const game = useStore((s) => s.game);
  return ownedMessage(game, true).bbls;
};

/** The small round map in the corner, with the street or the address under it; M opens the big one. */
export default function WalkMap() {
  const s = useSyncExternalStore(walk.subscribe, walk.get);
  const label = useSyncExternalStore(where.subscribe, () => where.get().label);
  const panel = useStore((g) => !!g.selectedBBL || (g.page !== "none" && !g.mapOnly));   // (it has that corner)
  const town = where.town();
  if (!s.on || !town) return null;
  return (
    <>
      {!panel && (
        <div className="walk-map">
          {s.driving && <Speed />}
          <Corner town={town} />
          {label && <div className="walk-where">{label}</div>}
        </div>
      )}
      {s.map && <BigMap town={town} />}
    </>
  );
}

function Speed() {
  return <div className="walk-speed">{useSyncExternalStore(gauge.subscribe, gauge.get)} mph</div>;
}

function Corner({ town }: { town: Town }) {
  const mine = useMine();
  const ref = usePicture(SMALL, SMALL, (g) => {
    const at = where.get(), m = SMALL / 2 / REACH;
    draw(g, planOf(town), SMALL, SMALL, at.x, at.y, m, mine);
    me(g, SMALL / 2, SMALL / 2, at.yaw, 6);
  });
  return (
    <button type="button" className="walk-map-round" aria-label="Large map (M)" onClick={() => showBigMap(true)}>
      <canvas ref={ref} style={{ width: SMALL, height: SMALL }} />
      <span className="walk-map-n" aria-hidden="true">N</span>
      <kbd aria-hidden="true">M</kbd>
    </button>
  );
}

function BigMap({ town }: { town: Town }) {
  const mine = useMine();
  const [size, setSize] = useState(() => fit(town));
  useEffect(() => {
    const f = () => setSize(fit(town));
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [town]);
  const { w, h, m, cx, cy } = size;
  const ref = usePicture(w, h, (g) => {
    const { X, Y } = draw(g, planOf(town), w, h, cx, cy, m, mine);
    names(g, town, X, Y, w, h);
    const at = where.get();
    me(g, X(at.x), Y(at.y), at.yaw, 9);
  });
  return (
    <div className="walk-big" role="dialog" aria-label="Map">
      <canvas ref={ref} style={{ width: w, height: h }} aria-label="Map. Click to go there"
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          godotWalk.toPlace(cx + (e.clientX - b.left - w / 2) / m, cy - (e.clientY - b.top - h / 2) / m);
        }} />
      <button type="button" className="walk-big-x" aria-label="Close map" onClick={() => showBigMap(false)}>×</button>
    </div>
  );
}

function fit(town: Town) {
  const [w, s, e, n] = town.box, pad = 40;
  const m = Math.min((window.innerWidth * 0.8) / (e - w + pad * 2), (window.innerHeight * 0.82) / (n - s + pad * 2));
  return { w: Math.round((e - w + pad * 2) * m), h: Math.round((n - s + pad * 2) * m), m, cx: (w + e) / 2, cy: (s + n) / 2 };
}
