// The desktop's two Three.js viewers have their own painters. Keep the saved
// Godot key intact and use the generated swatch for each named elevation.
import { FACADE_STYLES } from "@/godot/facades";
import { brickWall, brownWallC, type FamilySpec } from "@/design/facades";

type Elevation = Partial<FamilySpec> & { base: string };
type Paint = (rgb: [number, number, number], alternate: boolean) => Elevation;

const painters: Record<string, Paint> = {
  italianate: (rgb, alt) => ({
    base: "brownstone", wall: brownWallC(rgb), bayW: 2.72, winStyle: "segment", lintel: "hood",
    frameCol: alt ? "#423b32" : "#392721",
  }),
  queenanne: (rgb, alt) => ({
    base: "romanesque", wall: brickWall(rgb), bayW: 2.75, winStyle: "arch", lintel: "none",
    win: { x0: 0.215, x1: 0.785, y0: 0.20, y1: 0.84 }, frameCol: alt ? "#213446" : "#426960",
  }),
  federal: (rgb, alt) => ({
    base: "georgian", wall: brickWall(rgb), bayW: 2.6, lintel: "flat", mullions: [3, 4],
    shutter: alt ? "#658275" : "#1d2927", frameCol: alt ? "#f1ebdd" : "#f5e9cf",
  }),
  brick: (rgb, alt) => ({
    base: "brick", wall: brickWall(rgb), bayW: 2.8, lintel: "keystone", mullions: [2, 3],
    frameCol: alt ? "#614137" : "#35403c",
  }),
};

export const deskFacades = new Map<string, Elevation>();
for (const style of FACADE_STYLES) {
  const paint = painters[style.key];
  if (!paint) continue;
  for (const v of style.variants) {
    const hex = parseInt(v.wall.slice(1), 16);
    const elevation = paint([hex >> 16, (hex >> 8) & 255, hex & 255], v.key !== style.key);
    deskFacades.set(v.key, { ...elevation, key: elevation.base + "#desk-" + v.key.replace("#", "-"), trim: v.trim, floorH: 3.55 });
  }
}
